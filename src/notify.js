'use strict';
// إرسال التأكيدات والتذكيرات عبر SMS (تقنيات/يونيفونك) أو البريد (SMTP) عند إعدادها فقط.
// كل رسالة تُسجَّل مع مفتاح منع التكرار، ولا تُرسل الرسالة نفسها مرتين.
const { run, all } = require('./db');
const ar = require('./ar');
const S = require('./settings');
const B = require('./bookings');
const A = require('./availability');
const time = require('./time');

async function sendSms(to, body, s = S.getAll()) {
  if (s.sms_provider === 'taqnyat') {
    const r = await fetch('https://api.taqnyat.sa/v1/messages', {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.taqnyat_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipients: [to], body, sender: s.taqnyat_sender }),
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`Taqnyat ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return;
  }
  if (s.sms_provider === 'unifonic') {
    const r = await fetch('https://el.cloud.unifonic.com/rest/SMS/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ AppSid: s.unifonic_app_sid, SenderID: s.unifonic_sender, Body: body, Recipient: to }),
      signal: AbortSignal.timeout(15000),
    });
    const t = await r.text();
    if (!r.ok || /"success"\s*:\s*"?false/.test(t)) throw new Error(`Unifonic ${r.status}: ${t.slice(0, 200)}`);
    return;
  }
  throw new Error('not_configured');
}

let transporter = null;
let transporterKey = '';
async function sendEmail(to, subject, body, s = S.getAll()) {
  if (!s.smtp_host || !s.smtp_from) throw new Error('not_configured');
  const key = [s.smtp_host, s.smtp_port, s.smtp_user, s.smtp_secure].join('|');
  if (!transporter || key !== transporterKey) {
    const nodemailer = require('nodemailer');
    transporter = nodemailer.createTransport({
      host: s.smtp_host,
      port: Number(s.smtp_port) || 587,
      secure: !!s.smtp_secure,
      auth: s.smtp_user ? { user: s.smtp_user, pass: s.smtp_pass } : undefined,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    transporterKey = key;
  }
  await transporter.sendMail({ from: s.smtp_from, to, subject, text: body });
}

/** يسجل محاولة الإرسال مرة واحدة فقط لكل مفتاح */
async function deliver({ bookingId, dedupeKey, channel, recipient, template, subject, body }) {
  const ins = run(
    "INSERT OR IGNORE INTO notifications (booking_id, dedupe_key, channel, recipient, template, status, created_at) VALUES (?, ?, ?, ?, ?, 'skipped', ?)",
    bookingId ?? null, dedupeKey, channel, recipient, template, Date.now(),
  );
  if (ins.changes === 0) return 'duplicate';
  try {
    if (channel === 'sms') await sendSms(recipient, body);
    else await sendEmail(recipient, subject, body);
    run("UPDATE notifications SET status = 'sent' WHERE dedupe_key = ?", dedupeKey);
    return 'sent';
  } catch (e) {
    const notConfigured = e.message === 'not_configured';
    run('UPDATE notifications SET status = ?, error = ? WHERE dedupe_key = ?', notConfigured ? 'skipped' : 'failed', notConfigured ? 'وسيلة الإرسال غير مُعدّة' : String(e.message).slice(0, 300), dedupeKey);
    if (!notConfigured) console.error('[notify]', template, e.message);
    return notConfigured ? 'skipped' : 'failed';
  }
}

function sign() {
  return 'مكتب المحامي محمد إبراهيم الشهراني';
}

function messageFor(template, b, s = S.getAll()) {
  const link = B.bookingLink(b, S.siteUrl());
  const linkLine = link ? `\nرابط حجزك الخاص: ${link}` : '';
  const period = b.free_period ? A.PERIOD_NAME[b.free_period] : '';
  const win = b.free_date ? A.periodWindow(b.free_date, b.free_period, s).label : '';
  const when = b.start_at ? time.fmtDateTime(b.start_at) : '';
  switch (template) {
    case 'free_confirmed':
      return {
        subject: `تأكيد حجز الاستشارة المجانية ${b.ref}`,
        body: `${sign(s)}: تم تأكيد حجزك (${b.ref}) في الفترة ${period} يوم ${time.fmtDate(b.free_date)} (${win}). سنتصل بك على الرقم المسجل خلال الفترة الموضحة.${linkLine}`,
      };
    case 'free_waitlist':
      return {
        subject: `طلب انتظار ${b.ref}`,
        body: `${sign(s)}: تم تسجيل طلبك (${b.ref}) في قائمة انتظار الفترة ${period} يوم ${time.fmtDate(b.free_date)}. الانضمام لا يعني تأكيد الاتصال، وسيظهر أي تحديث في صفحة حجزك.${linkLine}`,
      };
    case 'free_promoted':
      return {
        subject: `تأكيد حجزك ${b.ref}`,
        body: `${sign(s)}: توفر مقعد وتم تأكيد حجزك (${b.ref}) في الفترة ${period} يوم ${time.fmtDate(b.free_date)} (${win}). سنتصل بك خلال الفترة.${linkLine}`,
      };
    case 'free_reminder':
      return {
        subject: `تذكير بموعد الاتصال ${b.ref}`,
        body: `${sign(s)}: تذكير — سنتصل بك اليوم خلال الفترة ${period} (${win}) بحسب ترتيب الحجوزات.${linkLine}`,
      };
    case 'paid_confirmed':
      return {
        subject: `تأكيد حجز الاستشارة الموسعة ${b.ref}`,
        body:
          b.mode === 'instant'
            ? `${sign(s)}: تم الدفع وتأكيد استشارتك الفورية (${b.ref}). ادخل إلى المكالمة الآن من رابط حجزك.${linkLine}`
            : `${sign(s)}: تم الدفع وتأكيد استشارتك الموسعة (${b.ref}) يوم ${when}. يظهر رابط الاجتماع في صفحة حجزك قبل الموعد.${linkLine}`,
      };
    case 'paid_reminder':
      return {
        subject: `تذكير بموعد الاستشارة ${b.ref}`,
        body: `${sign(s)}: تذكير بموعد استشارتك الموسعة (${b.ref}) يوم ${when}. الدخول للاجتماع من رابط حجزك.${linkLine}`,
      };
    case 'opinion_delivered':
      return {
        subject: `الرأي القانوني المكتوب ${b.ref}`,
        body: `${sign(s)}: أصبح الرأي القانوني المكتوب لاستشارتك (${b.ref}) متاحًا في صفحة حجزك. يمكنك إرسال سؤال توضيحي واحد خلال ${ar.hours(s.followup_hours)}.${linkLine}`,
      };
    case 'followup_answered':
      return { subject: `الرد على سؤالك ${b.ref}`, body: `${sign(s)}: تم الرد على سؤالك التوضيحي (${b.ref}).${linkLine}` };
    case 'payment_issue':
      return {
        subject: `بخصوص حجزك ${b.ref}`,
        body: `${sign(s)}: تم استلام دفعتك للحجز (${b.ref})، لكن الموعد لم يعد متاحًا. سيتواصل معك المكتب لتحديد موعد بديل أو استرداد المبلغ كاملًا.${linkLine}`,
      };
    case 'staff_paid':
      return { subject: `حجز موسع جديد ${b.ref}`, body: `حجز استشارة موسعة مؤكد ${b.ref} — ${when}. التفاصيل في لوحة الإدارة.` };
    case 'staff_instant':
      return { subject: `استشارة فورية ${b.ref}`, body: `استشارة فورية مدفوعة ${b.ref}: العميل بانتظارك الآن. ادخل من لوحة الإدارة.` };
    default:
      return null;
  }
}

/** إرسال رسالة للعميل (SMS، وبريد إن وُجد) */
async function client(template, bookingId, keySuffix = '') {
  const b = B.byId(bookingId);
  if (!b) return;
  const s = S.getAll();
  const m = messageFor(template, b, s);
  if (!m) return;
  const out = [];
  if (S.smsConfigured(s)) {
    out.push(await deliver({ bookingId, dedupeKey: `${template}:${b.id}:sms${keySuffix}`, channel: 'sms', recipient: b.client_phone, template, body: m.body }));
  } else {
    run(
      "INSERT OR IGNORE INTO notifications (booking_id, dedupe_key, channel, recipient, template, status, error, created_at) VALUES (?, ?, 'sms', ?, ?, 'skipped', 'وسيلة الإرسال غير مُعدّة', ?)",
      b.id, `${template}:${b.id}:sms${keySuffix}`, b.client_phone, template, Date.now(),
    );
  }
  if (b.client_email && s.smtp_host) {
    out.push(await deliver({ bookingId, dedupeKey: `${template}:${b.id}:email${keySuffix}`, channel: 'email', recipient: b.client_email, template, subject: m.subject, body: m.body }));
  }
  return out;
}

/** تنبيه أعضاء المكتب المعيّنين */
async function staff(template, bookingId) {
  const s = S.getAll();
  if (!s.notify_staff_sms) return;
  const b = B.byId(bookingId);
  const m = messageFor(template, b, s);
  for (const u of B.members(bookingId)) {
    if (u.phone && S.smsConfigured(s)) {
      await deliver({ bookingId, dedupeKey: `${template}:${b.id}:u${u.id}:sms`, channel: 'sms', recipient: u.phone, template, body: m.body });
    }
    if (u.email && s.smtp_host) {
      await deliver({ bookingId, dedupeKey: `${template}:${b.id}:u${u.id}:email`, channel: 'email', recipient: u.email, template, subject: m.subject, body: m.body });
    }
  }
}

/** التذكيرات المجدولة */
async function runReminders() {
  const s = S.getAll();
  if (!S.smsConfigured(s) && !s.smtp_host) return;
  const nowMs = time.now();
  for (const h of s.reminder_hours || []) {
    const ms = h * 3600000;
    const rows = all(
      "SELECT id FROM bookings WHERE kind = 'paid' AND status = 'confirmed' AND start_at > ? AND start_at <= ? AND confirmed_at <= start_at - ?",
      nowMs, nowMs + ms, ms,
    );
    for (const r of rows) await client('paid_reminder', r.id, `:${h}h`);
  }
  // تذكير المجانية قبل بداية الفترة بساعة
  const today = time.dateStr(nowMs);
  for (const p of A.PERIODS) {
    const w = A.periodWindow(today, p, s);
    if (nowMs < w.startMs - 3600000 || nowMs >= w.startMs) continue;
    const rows = all(
      "SELECT id FROM bookings WHERE kind = 'free' AND status = 'confirmed' AND free_date = ? AND free_period = ? AND confirmed_at < ?",
      today, p, w.startMs - 3600000,
    );
    for (const r of rows) await client('free_reminder', r.id);
  }
}

function lastNotifications(bookingId) {
  return all('SELECT * FROM notifications WHERE booking_id = ? ORDER BY id DESC LIMIT 20', bookingId);
}

module.exports = { client, staff, runReminders, lastNotifications, sendSms, sendEmail, messageFor };
