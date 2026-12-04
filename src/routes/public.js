'use strict';
const path = require('node:path');
const express = require('express');
const config = require('../config');
const S = require('../settings');
const A = require('../availability');
const B = require('../bookings');
const V = require('../validate');
const time = require('../time');
const files = require('../files');
const payments = require('../payments');
const meetings = require('../meetings');
const notify = require('../notify');
const effects = require('../effects');
const { renderHome } = require('../views/home');
const { renderBooking, renderMessage } = require('../views/booking');
const { rateLimit, signFileLink, verifyFileLink, sha256, loadSession } = require('../security');
const { get, all } = require('../db');

const router = express.Router();
const bookLimiter = rateLimit({ windowMs: 10 * 60000, max: 12, message: 'محاولات حجز كثيرة من نفس الجهاز، حاول بعد قليل.' });
const apiLimiter = rateLimit({ windowMs: 60000, max: 120 });
const tokenLimiter = rateLimit({ windowMs: 60000, max: 60 });

function sendError(res, e) {
  if (e.userMessage) return res.status(e.status || 400).json({ error: e.userMessage, code: e.code, ...(e.extra || {}) });
  console.error(e);
  return res.status(500).json({ error: 'حدث خطأ غير متوقع. حاول مرة أخرى.' });
}

function uploadMw(mode) {
  return (req, res, next) => {
    files.upload.array('files', config.MAX_FILES)(req, res, (err) => {
      if (!err) return next();
      files.discardTemp(req.files);
      const msg =
        err.code === 'LIMIT_FILE_SIZE' ? `حجم أحد الملفات يتجاوز ${config.MAX_FILE_MB} ميجابايت`
          : ['LIMIT_FILE_COUNT', 'LIMIT_UNEXPECTED_FILE'].includes(err.code) ? `الحد الأقصى ${config.MAX_FILES} ملفات`
            : 'تعذّر رفع الملفات';
      if (mode === 'json') return res.status(400).json({ error: msg });
      setFlash(res, 'error', msg);
      return res.redirect(303, req.originalUrl.replace(/\/docs$/, ''));
    });
  };
}

function setFlash(res, type, msg) {
  res.cookie('flash', JSON.stringify({ type, msg }), { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/', maxAge: 60000 });
}
function takeFlash(req, res) {
  if (!req.cookies.flash) return null;
  res.clearCookie('flash', { path: '/' });
  try {
    const f = JSON.parse(req.cookies.flash);
    return typeof f.msg === 'string' ? { type: f.type === 'error' ? 'error' : 'success', msg: f.msg.slice(0, 300) } : null;
  } catch {
    return null;
  }
}

// ===================== الصفحة الرئيسية =====================
router.get('/', (req, res) => {
  let upgrade = null;
  if (req.query.upgrade) {
    res.set('Cache-Control', 'no-store');
    const token = String(req.query.upgrade);
    const fb = B.byToken(token);
    if (fb && fb.kind === 'free' && ['confirmed', 'waitlist'].includes(fb.status)) {
      upgrade = {
        token,
        ref: fb.ref,
        hasId: !!fb.client_id_enc,
        idLast4: fb.client_id_last4,
        docCount: B.clientDocCount(fb.id),
        prefill: {
          name: fb.client_name, phone: '0' + fb.client_phone.slice(3), city: fb.client_city, idType: fb.client_id_type,
          category: fb.category, description: fb.description, otherParty: fb.other_party,
        },
      };
    }
  }
  res.type('html').send(renderHome({ upgrade }));
});

// تجربة افتتاحية ثلاثية الأبعاد (WebGL)
router.get('/intro', (req, res) => res.sendFile(path.join(config.ROOT, 'public', 'intro.html')));

// ===================== واجهة المجانية =====================
router.get('/api/free/days', apiLimiter, (req, res) => {
  const s = S.getAll();
  const nowMs = time.now();
  const soonest = B.publicPeriod(A.nearestFree(null, null, s, nowMs));
  const days = A.freeDays(s, nowMs).map((d) => ({
    date: d.date,
    dayLabel: time.relativeDayLabel(d.date),
    shortLabel: time.fmtDate(d.date, { year: false, weekday: false }),
    periods: d.periods.map((p) => ({
      period: p.period,
      periodName: A.PERIOD_NAME[p.period],
      periodLabel: A.PERIOD_LABEL[p.period],
      window: p.label,
      dateLabel: time.fmtDate(d.date),
      bookable: p.bookable,
      reason: p.bookable ? null : p.reason,
      waitlistAllowed: p.reason === 'full' && !!s.free_waitlist_enabled,
      nearest: p.reason === 'full' ? soonest : null,
    })),
  }));
  res.set('Cache-Control', 'no-store').json({ days, tz: time.TZ });
});

router.post('/api/free/book', bookLimiter, uploadMw('json'), (req, res) => {
  try {
    const s = S.getAll();
    const client = V.clientFields(req.body, s);
    const validated = files.validateFiles(req.files);
    if (!validated.length) throw files.userError('ارفع المستندات المتعلقة بموضوعك (ملف واحد على الأقل) لإكمال الحجز', 'files_required');
    const r = B.createFreeBooking(
      { client, date: String(req.body.date || ''), period: String(req.body.period || ''), waitlist: req.body.waitlist === '1' },
      validated,
    );
    effects.safe(() => notify.client(r.status === 'waitlist' ? 'free_waitlist' : 'free_confirmed', r.id));
    effects.safe(() => notify.office(r.status === 'waitlist' ? 'free_waitlist' : 'free_booked', r.id));
    res.json({ ok: true, url: `/b/${r.token}`, ref: r.ref, status: r.status });
  } catch (e) {
    files.discardTemp(req.files);
    sendError(res, e);
  }
});

// ===================== واجهة المدفوعة =====================
function dayInfo(date) {
  return { date, dayLabel: time.relativeDayLabel(date), shortLabel: time.fmtDate(date, { year: false, weekday: false }) };
}
function pkgParam(req) {
  return req.query.pkg === 'comprehensive' || req.body?.pkg === 'comprehensive' ? 'comprehensive' : 'extended';
}
router.get('/api/paid/options', apiLimiter, (req, res) => {
  const rd = S.readiness();
  const pkg = pkgParam(req);
  res.set('Cache-Control', 'no-store');
  if (!rd.paidOpen) return res.json({ error: 'الحجز الإلكتروني للاستشارة الموسعة غير متاح حاليًا.' });
  if (pkg === 'comprehensive' && !rd.compOpen) return res.json({ error: 'حجز الاستشارة الشاملة غير متاح حاليًا.' });
  const s = S.getAll();
  const nowMs = time.now();
  // الاستشارة الفورية للموسعة فقط
  const inst = pkg === 'extended' ? A.instantStatus(s, nowMs) : { available: false };
  const ea = A.earliestPaidSlot(s, nowMs, pkg);
  res.json({
    pkg,
    priority: pkg === 'comprehensive',
    instant: {
      available: inst.available,
      opinionDue: inst.available ? time.fmtDate(A.addBusinessDays(time.dateStr(nowMs), s.opinion_business_days, s)) : null,
    },
    earliest: ea
      ? { start: ea.startMs, label: time.fmtDateTime(ea.startMs), opinionDue: time.fmtDate(A.addBusinessDays(time.dateStr(ea.startMs), s.opinion_business_days, s)) }
      : null,
    days: A.paidDays(s, nowMs, pkg).map((d) => dayInfo(d.date)),
  });
});

router.get('/api/paid/slots', apiLimiter, (req, res) => {
  const date = String(req.query.date || '');
  res.set('Cache-Control', 'no-store');
  if (!S.readiness().paidOpen) return res.json({ error: 'غير متاح', slots: [] });
  if (!time.isValidDate(date)) return res.status(400).json({ error: 'تاريخ غير صحيح', slots: [] });
  const s = S.getAll();
  const pkg = pkgParam(req);
  if (pkg === 'comprehensive' && !S.readiness().compOpen) return res.json({ error: 'غير متاح', slots: [] });
  const slots = A.paidSlotsForDate(date, s, time.now(), pkg).map((x) => ({ start: x.startMs, time: time.fmtTime(x.startMs), label: time.fmtDateTime(x.startMs) }));
  res.json({ slots, opinionDue: time.fmtDate(A.addBusinessDays(date, s.opinion_business_days, s)) });
});

router.post('/api/paid/book', bookLimiter, uploadMw('json'), async (req, res) => {
  try {
    const s = S.getAll();
    const upgradeToken = req.body.upgrade ? String(req.body.upgrade) : null;
    const fb = upgradeToken ? B.byToken(upgradeToken) : null;
    const fromFree = fb && fb.kind === 'free' && ['confirmed', 'waitlist'].includes(fb.status) ? fb : null;
    const client = V.clientFields(req.body, s, { optionalId: !!fromFree?.client_id_enc });
    const validated = files.validateFiles(req.files);
    // عند الترقية تُنقل مستندات الحجز المجاني تلقائيًا بعد الدفع، فلا يلزم رفعها مجددًا
    if (!validated.length && !(fromFree && B.clientDocCount(fromFree.id) > 0)) {
      throw files.userError('ارفع المستندات المتعلقة بموضوعك (ملف واحد على الأقل) لإكمال الحجز', 'files_required');
    }
    const r = B.createPaidBooking(
      { client, mode: String(req.body.mode || ''), start: req.body.start, upgradeToken, pkg: pkgParam(req), attendance: String(req.body.attendance || '') },
      validated,
    );
    const url = await payments.startCheckout({ bookingId: r.id, paymentId: r.paymentId, baseUrl: S.siteUrl(req) });
    // يُستخدم فقط لإعادة العميل إلى صفحة حجزه بعد بوابة الدفع (لا يُرسل الرمز للمزوّد)
    res.cookie('pay_return', r.token, { httpOnly: true, sameSite: 'lax', secure: config.isProd, path: '/pay', maxAge: 3 * 3600000 });
    res.json({ ok: true, checkoutUrl: url, ref: r.ref });
  } catch (e) {
    files.discardTemp(req.files);
    sendError(res, e);
  }
});

// العودة من بوابة الدفع: لا تُعتمد كدليل دفع، بل تنقل العميل لصفحة الحجز التي تتحقق من الخادم
router.get('/pay/return', (req, res) => {
  const token = req.cookies.pay_return;
  const b = token ? B.byToken(token) : null;
  const pid = Number(req.query.p);
  if (b && get('SELECT 1 FROM payments WHERE id = ? AND booking_id = ?', pid, b.id)) {
    return res.redirect(303, `/b/${token}?from=${req.query.back ? 'back' : 'pay'}`);
  }
  res
    .status(200)
    .type('html')
    .send(
      renderMessage({
        title: 'العودة من صفحة الدفع',
        message: 'لم نتمكن من فتح صفحة حجزك تلقائيًا في هذا المتصفح. إذا اكتمل الدفع فسيُؤكَّد الحجز تلقائيًا بعد تحقق الخادم، وتصلك رسالة التأكيد على جوالك عند تفعيل الرسائل. يمكنك أيضًا التواصل مع المكتب برقم حجزك.',
      }),
    );
});

// ===================== صفحة الحجز الخاصة بالعميل =====================
function loadByToken(req, res) {
  const b = B.byToken(req.params.token);
  if (!b) {
    res.status(404).type('html').send(renderMessage({ title: 'الرابط غير صالح', message: 'رابط الحجز غير صحيح أو منتهي. تأكد من نسخ الرابط كاملًا.', kind: 'warn' }));
    return null;
  }
  res.set('Cache-Control', 'no-store');
  return b;
}

function stateFor(b) {
  const s = S.getAll();
  const queue = A.queueInfo(b, s);
  const p = B.latestPayment(b.id);
  const op = b.kind === 'paid' ? B.opinion(b.id) : null;
  const fu = b.kind === 'paid' ? B.followup(b.id) : null;
  const ready = meetings.meetingReady(b);
  const canJoin = meetings.canJoinNow(b);
  const version = sha256(JSON.stringify([b.status, b.updated_at, queue?.position, queue?.estimate, p?.status, p?.failure_reason, ready, canJoin, op?.delivered_at, fu?.answered_at])).slice(0, 16);
  let poll = 0;
  if (b.status === 'pending_payment') poll = 4000;
  else if (b.kind === 'paid' && ['confirmed', 'in_progress'].includes(b.status)) poll = ready ? 30000 : 5000;
  else if (b.kind === 'free' && ['confirmed', 'in_progress', 'waitlist'].includes(b.status) && b.free_date === time.today()) poll = 30000;
  else if (b.kind === 'free' && b.status === 'waitlist') poll = 60000;
  return { s, queue, payment: p, opinion: op, followup: fu, ready, canJoin, version, poll };
}

const roomKick = new Map();
function kickRoom(b) {
  if (b.kind !== 'paid' || !['confirmed', 'in_progress'].includes(b.status) || b.meeting_room || b.meeting_provider !== 'daily' || b.meeting_error) return;
  const t = Date.now();
  if (t - (roomKick.get(b.id) || 0) < 10000) return;
  roomKick.set(b.id, t);
  effects.safe(() => meetings.ensureRoom(b.id));
}

router.get('/b/:token', tokenLimiter, async (req, res) => {
  let b = loadByToken(req, res);
  if (!b) return;
  if (b.status === 'pending_payment') {
    await payments.verifyIfDue(b.id, req.query.from === 'pay' ? 0 : 8000);
    b = B.byId(b.id);
  }
  kickRoom(b);
  const st = stateFor(b);
  const audience = `c${b.id}`;
  const docs = all('SELECT * FROM documents WHERE booking_id = ? ORDER BY id', b.id)
    .filter((d) => d.kind !== 'opinion' || st.opinion?.delivered_at)
    .map((d) => ({ ...d, url: signFileLink(d.id, audience, 600) }));
  const ctx = {
    ...st,
    token: req.params.token,
    link: `${S.siteUrl(req)}/b/${req.params.token}`,
    docs,
    members: b.kind === 'paid' ? B.members(b.id) : [],
    nearest: b.status === 'waitlist' ? B.publicPeriod(A.nearestFree(null, null, st.s)) : null,
    followupWindow: b.kind === 'paid' ? B.followupWindow(b, st.s) : null,
    followups: b.kind === 'paid' ? B.followups(b.id) : [],
    meeting: { ready: st.ready, canJoin: st.canJoin, window: b.start_at ? meetings.joinWindow(b) : null },
    paidOpen: S.readiness().paidOpen,
    from: ['pay', 'back'].includes(req.query.from) ? req.query.from : null,
    flash: takeFlash(req, res),
  };
  res.type('html').send(renderBooking(b, ctx));
});

router.get('/api/b/:token/state', tokenLimiter, async (req, res) => {
  let b = B.byToken(req.params.token);
  res.set('Cache-Control', 'no-store');
  if (!b) return res.status(404).json({ error: 'not_found' });
  if (b.status === 'pending_payment') {
    await payments.verifyIfDue(b.id);
    b = B.byId(b.id);
  }
  kickRoom(b);
  const st = stateFor(b);
  res.json({ version: st.version, poll: st.poll, status: b.status });
});

router.post('/b/:token/cancel', tokenLimiter, async (req, res) => {
  const b = loadByToken(req, res);
  if (!b) return;
  try {
    const r = B.cancelByClient(b);
    if (r.kind === 'free') await effects.afterFreeRelease(r.released);
    if (r.kind === 'free' || r.kind === 'paid_requested') effects.safe(() => notify.office(r.kind === 'free' ? 'client_cancelled' : 'cancel_requested', b.id));
    setFlash(res, 'success', r.kind === 'paid_requested' ? 'تم إرسال طلب الإلغاء إلى المكتب.' : 'تم إلغاء الحجز.');
  } catch (e) {
    setFlash(res, 'error', e.userMessage || 'تعذّر الإلغاء');
  }
  res.redirect(303, `/b/${req.params.token}`);
});

router.post('/b/:token/docs', tokenLimiter, uploadMw('html'), (req, res) => {
  const b = B.byToken(req.params.token);
  if (!b) {
    files.discardTemp(req.files);
    return res.status(404).send('not found');
  }
  try {
    const active = b.kind === 'free' ? ['confirmed', 'waitlist'].includes(b.status) : ['pending_payment', 'confirmed', 'in_progress'].includes(b.status);
    if (!active) throw files.userError('لا يمكن إضافة مستندات لهذا الحجز في حالته الحالية');
    const validated = files.validateFiles(req.files);
    if (!validated.length) throw files.userError('اختر ملفًا واحدًا على الأقل');
    const count = get("SELECT COUNT(*) c FROM documents WHERE booking_id = ? AND kind = 'client'", b.id).c;
    if (count + validated.length > 15) throw files.userError('بلغت الحد الأقصى لعدد المستندات لهذا الحجز (15)');
    files.storeFiles(b.id, validated);
    setFlash(res, 'success', 'تم رفع المستندات.');
  } catch (e) {
    files.discardTemp(req.files);
    setFlash(res, 'error', e.userMessage || 'تعذّر رفع المستندات');
  }
  res.redirect(303, `/b/${req.params.token}`);
});

router.post('/b/:token/followup', tokenLimiter, express.urlencoded({ extended: false, limit: '20kb' }), (req, res) => {
  const b = loadByToken(req, res);
  if (!b) return;
  try {
    if (b.kind !== 'paid') throw files.userError('غير متاح');
    B.askFollowup(b, req.body.question);
    effects.safe(() => notify.office('followup', b.id));
    setFlash(res, 'success', 'تم إرسال سؤالك التوضيحي.');
  } catch (e) {
    setFlash(res, 'error', e.userMessage || 'تعذّر الإرسال');
  }
  res.redirect(303, `/b/${req.params.token}`);
});

router.get('/b/:token/join', tokenLimiter, async (req, res) => {
  const b = loadByToken(req, res);
  if (!b) return;
  if (!meetings.canJoinNow(b) || !meetings.meetingReady(b)) {
    setFlash(res, 'error', 'الدخول للاجتماع غير متاح الآن.');
    return res.redirect(303, `/b/${req.params.token}`);
  }
  try {
    const url = await meetings.joinUrl(b, { userName: b.client_name, isOwner: false });
    if (!url) throw new Error('no url');
    res.redirect(303, url);
  } catch (e) {
    console.error('[join]', e.message);
    setFlash(res, 'error', 'تعذّر إنشاء رابط الدخول الآن، حاول بعد لحظات.');
    res.redirect(303, `/b/${req.params.token}`);
  }
});

// ===================== تنزيل المستندات بروابط مؤقتة =====================
router.get('/files/:id', tokenLimiter, (req, res) => {
  const id = Number(req.params.id);
  const { a, e, s } = req.query;
  if (!Number.isSafeInteger(id) || !verifyFileLink(id, String(a || ''), String(e || ''), String(s || ''))) {
    return res.status(403).type('text/plain; charset=utf-8').send('انتهت صلاحية الرابط أو أنه غير صحيح. أعد تحميل الصفحة.');
  }
  const doc = files.getDoc(id);
  if (!doc) return res.status(404).send('not found');
  const aud = String(a);
  if (aud.startsWith('c')) {
    if (Number(aud.slice(1)) !== doc.booking_id) return res.status(403).send('forbidden');
    if (doc.kind === 'opinion' && !B.opinion(doc.booking_id)?.delivered_at) return res.status(403).send('forbidden');
  } else if (aud.startsWith('u')) {
    const sess = loadSession(req);
    if (!sess || sess.user.id !== Number(aud.slice(1))) return res.status(403).send('forbidden');
    const b = B.byId(doc.booking_id);
    if (!B.canAccess(sess.user, b) || !require('../perms').can(sess.user, 'documents')) return res.status(403).send('forbidden');
    if (doc.kind === 'client' && b.conflict_status !== 'clear') return res.status(403).type('text/plain; charset=utf-8').send('أكمل مراجعة تعارض المصالح قبل الاطلاع على المستندات.');
  } else {
    return res.status(403).send('forbidden');
  }
  files.sendDoc(res, doc);
});

// ===================== إشعارات مزوّد الدفع =====================
const webhookJson = express.json({ limit: '200kb', type: ['application/json', 'application/*+json'] });
router.post('/webhooks/moyasar', webhookJson, async (req, res) => {
  try {
    const r = await payments.handleWebhook(req.body);
    res.status(r.status).json({ result: r.result });
  } catch (e) {
    console.error('[webhook]', e.message);
    res.status(500).json({ result: 'error' });
  }
});
router.post('/webhooks/moyasar/callback', webhookJson, express.urlencoded({ extended: false, limit: '50kb' }), async (req, res) => {
  try {
    const r = await payments.handleInvoiceCallback(req.body);
    res.status(r.status).json({ result: r.result });
  } catch (e) {
    console.error('[callback]', e.message);
    res.status(500).json({ result: 'error' });
  }
});

module.exports = router;
