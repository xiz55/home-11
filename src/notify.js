'use strict';
// إرسال التأكيدات والتذكيرات عبر SMS (تقنيات/يونيفونك) أو البريد (SMTP) عند إعدادها فقط.
// كل رسالة تُسجَّل مع مفتاح منع التكرار، ولا تُرسل الرسالة نفسها مرتين.
const { run, all } = require('./db');
const ar = require('./ar');
const S = require('./settings');
const B = require('./bookings');
const A = require('./availability');
const time = require('./time');
const config = require('./config');
const V = require('./validate');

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
  if (config.MAIL_TRANSPORT === 'json') {
    sentEmails.push({ to, subject, body });
    return;
  }
  await transporter.sendMail({ from: s.smtp_from, to, subject, text: body });
}
const sentEmails = []; // للاختبارات فقط

/** واتساب الرسمي (WhatsApp Cloud API من Meta): رسالة قالب معتمد بأربعة متغيرات */
async function sendWhatsApp(to, params, s = S.getAll()) {
  if (!S.whatsappConfigured(s)) throw new Error('not_configured');
  // متغيرات القالب لا تقبل الأسطر الجديدة أو المسافات المتتالية
  const clean = (t) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, 300) || '-';
  const r = await fetch(`${config.WHATSAPP_API_BASE}/${encodeURIComponent(s.whatsapp_phone_number_id)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.whatsapp_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: s.whatsapp_template,
        language: { code: s.whatsapp_template_lang || 'ar' },
        components: [{ type: 'body', parameters: params.map((p) => ({ type: 'text', text: clean(p) })) }],
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) {
    const t = await r.text();
    let msg = t.slice(0, 200);
    try {
      msg = JSON.parse(t).error?.message || msg;
    } catch {
      /* */
    }
    throw new Error(`WhatsApp ${r.status}: ${msg}`);
  }
}

/** يسجل محاولة الإرسال مرة واحدة فقط لكل مفتاح */
async function deliver({ bookingId, dedupeKey, channel, recipient, template, subject, body, waParams }) {
  const ins = run(
    "INSERT OR IGNORE INTO notifications (booking_id, dedupe_key, channel, recipient, template, status, created_at) VALUES (?, ?, ?, ?, ?, 'skipped', ?)",
    bookingId ?? null, dedupeKey, channel, recipient, template, Date.now(),
  );
  if (ins.changes === 0) return 'duplicate';
  try {
    if (channel === 'sms') await sendSms(recipient, body);
    else if (channel === 'whatsapp') await sendWhatsApp(recipient, waParams);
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
  const when = b.start_at ? time.fmtDateTime(b.start_at) : '';
  const comp = B.isComp(b);
  const svc = comp ? 'الاستشارة الشاملة' : 'الاستشارة الموسعة';
  const yourSvc = comp ? 'استشارتك الشاملة' : 'استشارتك الموسعة';
  // الحضوري: العنوان ورابط الخريطة بدل رابط الاجتماع
  const place = b.attendance === 'in_person'
    ? ` حضوريًا في مقر المكتب${s.office_address ? ` (${s.office_address})` : ''}.${s.office_map_url ? `\nموقع مكتبنا على الخريطة: ${s.office_map_url}` : ''}`
    : null;
  switch (template) {
    case 'free_confirmed':
      return {
        subject: `تأكيد حجز الاستشارة المجانية ${b.ref}`,
        body: `${sign(s)}: تم تأكيد حجزك (${b.ref}) في الفترة ${period} يوم ${time.fmtDate(b.free_date)}. سنتصل بك على الرقم المسجل خلال الفترة بحسب ترتيب الحجوزات.${linkLine}`,
      };
    case 'free_waitlist':
      return {
        subject: `طلب انتظار ${b.ref}`,
        body: `${sign(s)}: اكتملت حجوزات الفترة ${period} يوم ${time.fmtDate(b.free_date)}، وسُجّل طلبك (${b.ref}) في قائمة الانتظار. إذا لم يتم التواصل معك فنعتذر منك لكثرة حجوزات الاستشارات في هذا اليوم.${linkLine}`,
      };
    case 'free_promoted':
      return {
        subject: `تأكيد حجزك ${b.ref}`,
        body: `${sign(s)}: توفر مقعد وتم تأكيد حجزك (${b.ref}) في الفترة ${period} يوم ${time.fmtDate(b.free_date)}. سنتصل بك خلال الفترة.${linkLine}`,
      };
    case 'free_reminder':
      return {
        subject: `تذكير بموعد الاتصال ${b.ref}`,
        body: `${sign(s)}: تذكير — سنتصل بك اليوم خلال الفترة ${period} بحسب ترتيب الحجوزات.${linkLine}`,
      };
    case 'paid_confirmed':
      return {
        subject: `تأكيد حجز ${svc} ${b.ref}`,
        body:
          b.mode === 'instant'
            ? `${sign(s)}: تم الدفع وتأكيد استشارتك الفورية (${b.ref}). ادخل إلى المكالمة الآن من رابط حجزك.${linkLine}`
            : place
              ? `${sign(s)}: تم الدفع وتأكيد ${yourSvc} (${b.ref}) يوم ${when}${place}${linkLine}`
              : `${sign(s)}: تم الدفع وتأكيد ${yourSvc} (${b.ref}) يوم ${when}. يظهر رابط الاجتماع في صفحة حجزك قبل الموعد.${linkLine}`,
      };
    case 'paid_reminder':
      return {
        subject: `تذكير بموعد الاستشارة ${b.ref}`,
        body: place
          ? `${sign(s)}: تذكير بموعد ${yourSvc} (${b.ref}) يوم ${when}${place}${linkLine}`
          : `${sign(s)}: تذكير بموعد ${yourSvc} (${b.ref}) يوم ${when}. الدخول للاجتماع من رابط حجزك.${linkLine}`,
      };
    case 'opinion_delivered':
      return {
        subject: `${comp ? 'مذكرة الرأي القانوني' : 'الرأي القانوني المكتوب'} ${b.ref}`,
        body: comp
          ? `${sign(s)}: أصبحت مذكرة الرأي القانوني الموقّعة لاستشارتك (${b.ref}) متاحة في صفحة حجزك. يمكنك إرسال استفساراتك من الصفحة نفسها حتى ${time.fmtDate(time.dateStr(b.end_at + s.comp_followup_days * 86400000))}.${linkLine}`
          : `${sign(s)}: أصبح الرأي القانوني المكتوب لاستشارتك (${b.ref}) متاحًا في صفحة حجزك. يمكنك إرسال سؤال توضيحي واحد خلال ${ar.hours(s.followup_hours)}.${linkLine}`,
      };
    case 'followup_answered':
      return { subject: `الرد على سؤالك ${b.ref}`, body: `${sign(s)}: تم الرد على ${comp ? 'استفسارك' : 'سؤالك التوضيحي'} (${b.ref}).${linkLine}` };
    case 'payment_issue':
      return {
        subject: `بخصوص حجزك ${b.ref}`,
        body: `${sign(s)}: تم استلام دفعتك للحجز (${b.ref})، لكن الموعد لم يعد متاحًا. سيتواصل معك المكتب لتحديد موعد بديل أو استرداد المبلغ كاملًا.${linkLine}`,
      };
    case 'staff_paid':
      return comp
        ? { subject: `حجز شامل جديد ${b.ref}`, body: `حجز استشارة شاملة مؤكد ${b.ref} — ${when}${b.attendance === 'in_person' ? ' — حضوريًا في المكتب' : ' — مكالمة مرئية'}. التفاصيل في لوحة الإدارة.` }
        : { subject: `حجز موسع جديد ${b.ref}`, body: `حجز استشارة موسعة مؤكد ${b.ref} — ${when}. التفاصيل في لوحة الإدارة.` };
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

// ===================== تنبيه المكتب =====================
const OFFICE_EVENTS = {
  free_booked: 'حجز استشارة مجانية جديد',
  free_waitlist: 'طلب جديد في قائمة انتظار المجانية',
  paid_confirmed: 'حجز استشارة موسعة مدفوعة جديد',
  instant: 'استشارة فورية مدفوعة — العميل بانتظاركم الآن',
  client_cancelled: 'ألغى العميل حجزه',
  cancel_requested: 'طلب إلغاء استشارة موسعة',
  followup: 'سؤال توضيحي جديد من العميل',
  payment_issue: 'دفع ناجح والموعد لم يعد متاحًا — يلزم إجراء',
};

function whenText(b, s) {
  if (b.kind === 'free') {
    return `${time.fmtDate(b.free_date)} — الفترة ${A.PERIOD_NAME[b.free_period]}`;
  }
  if (b.mode === 'instant' && b.status === 'confirmed') return `الآن (${time.fmtTime(b.start_at)})`;
  return b.start_at ? time.fmtDateTime(b.start_at) : '—';
}

/** نص تنبيه المكتب (لا يتضمن رقم الهوية) */
// نصوص بديلة لأحداث الاستشارة الشاملة
const OFFICE_EVENTS_COMP = {
  paid_confirmed: 'حجز استشارة شاملة مدفوعة جديد',
  cancel_requested: 'طلب إلغاء استشارة شاملة',
  followup: 'استفسار متابعة جديد من العميل (الاستشارة الشاملة)',
};

function officeMessage(event, b, s = S.getAll()) {
  const label = (B.isComp(b) && OFFICE_EVENTS_COMP[event]) || OFFICE_EVENTS[event];
  const link = `${S.siteUrl()}/admin/bookings/${b.id}`;
  const phone = V.displayPhone(b.client_phone);
  const when = whenText(b, s);
  const docs = all("SELECT COUNT(*) c FROM documents WHERE booking_id = ? AND kind = 'client'", b.id)[0].c;
  const p = b.kind === 'paid' ? B.latestPayment(b.id) : null;
  const fee = b.kind === 'free' ? 'مجانية' : `${S.fmtSAR(b.total_halalas)}${p?.status === 'paid' ? ` — مدفوع${p.method ? ` عبر ${p.method}` : ''}` : ''}`;
  const lines = [
    `${label} — ${b.ref}`,
    '',
    `العميل: ${b.client_name}`,
    `الجوال: ${phone}`,
    b.client_city ? `المدينة: ${b.client_city}` : null,
    `الموعد: ${when}`,
    b.kind === 'paid' ? `الباقة: ${B.pkgName(b)}` : null,
    b.kind === 'paid' ? `طريقة الاستشارة: ${S.ATTENDANCE[b.attendance] || S.ATTENDANCE.video}` : null,
    `التصنيف: ${b.category}`,
    `المبلغ: ${fee}`,
    `المستندات: ${docs ? `${docs} ملف` : 'لا يوجد'}`,
    '',
    'وصف المشكلة:',
    String(b.description || '').slice(0, 800),
    '',
    'التفاصيل في لوحة الإدارة:',
    link,
  ].filter((x) => x !== null);
  return {
    subject: `${label} — ${b.ref} — ${b.client_name}`,
    body: lines.join('\n'),
    // القالب: {{1}} نوع الحدث ورقم الحجز، {{2}} العميل وجواله، {{3}} الموعد، {{4}} رابط التفاصيل
    waParams: [`${label} ${b.ref}`, `${b.client_name} — ${phone}`, when, link],
  };
}

/** مستلمو التنبيه: مسؤول الحجوزات (بريده وجواله) + العناوين الإضافية، دون تكرار */
function officeEmails(s) {
  const mgr = require('./perms').bookingManager();
  const list = [...(mgr?.email ? [mgr.email] : []), ...S.listOf(s.office_notify_emails)];
  return [...new Set(list.map((e) => e.toLowerCase()))];
}
function officeWhatsappNumbers(s) {
  const mgr = require('./perms').bookingManager();
  const list = [...(mgr?.phone ? [mgr.phone] : []), ...S.listOf(s.office_notify_whatsapp)]
    .map((n) => V.normalizeSaudiMobile(n) || V.toLatinDigits(n).replace(/\D/g, ''))
    .filter((n) => /^\d{8,15}$/.test(n));
  return [...new Set(list)];
}

/** يرسل تنبيه المكتب على البريد و/أو واتساب (مرة واحدة لكل حدث) */
async function office(event, bookingId) {
  if (!OFFICE_EVENTS[event]) return [];
  const b = B.byId(bookingId);
  if (!b) return [];
  const s = S.getAll();
  const m = officeMessage(event, b, s);
  const out = [];
  if (s.smtp_host) {
    for (const to of officeEmails(s)) {
      out.push(await deliver({ bookingId: b.id, dedupeKey: `office:${event}:${b.id}:email:${to}`, channel: 'email', recipient: to, template: `office_${event}`, subject: m.subject, body: m.body }));
    }
  }
  if (S.whatsappConfigured(s)) {
    for (const to of officeWhatsappNumbers(s)) {
      out.push(await deliver({ bookingId: b.id, dedupeKey: `office:${event}:${b.id}:wa:${to}`, channel: 'whatsapp', recipient: to, template: `office_${event}`, waParams: m.waParams }));
    }
  }
  return out;
}

/** رسالة تجريبية لقنوات تنبيه المكتب (لا تُسجَّل كحجز) */
async function officeTest() {
  const s = S.getAll();
  const out = [];
  const when = time.fmtDateTime(time.now());
  const subject = 'تجربة تنبيه الحجوزات — مكتب المحامي محمد إبراهيم الشهراني';
  const body = `هذه رسالة تجريبية: ستصلك رسائل مثلها عند كل حجز جديد في الموقع.\n\nلوحة الإدارة: ${S.siteUrl()}/admin`;
  if (s.smtp_host) {
    for (const to of officeEmails(s)) {
      try {
        await sendEmail(to, subject, body, s);
        out.push({ to, ok: true });
      } catch (e) {
        out.push({ to, ok: false, error: String(e.message).slice(0, 120) });
      }
    }
  }
  if (S.whatsappConfigured(s)) {
    for (const to of officeWhatsappNumbers(s)) {
      try {
        await sendWhatsApp(to, ['تجربة تنبيه الحجوزات', 'عميل تجريبي', when, `${S.siteUrl()}/admin`], s);
        out.push({ to, ok: true });
      } catch (e) {
        out.push({ to, ok: false, error: String(e.message).slice(0, 120) });
      }
    }
  }
  return out;
}

function lastNotifications(bookingId) {
  return all('SELECT * FROM notifications WHERE booking_id = ? ORDER BY id DESC LIMIT 20', bookingId);
}

module.exports = { client, staff, office, officeTest, runReminders, lastNotifications, sendSms, sendEmail, sendWhatsApp, messageFor, officeMessage, officeWhatsappNumbers, OFFICE_EVENTS, sentEmails };
