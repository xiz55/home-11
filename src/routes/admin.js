'use strict';
const express = require('express');
const config = require('../config');
const { get, all, run, tx, audit } = require('../db');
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
const daily = require('../meetings/daily');
const views = require('../views/admin');
const sec = require('../security');
const social = require('../views/social');
const integration = require('../integration');
const perms = require('../perms');

const router = express.Router();
const form = express.urlencoded({ extended: false, limit: '300kb' });
const loginLimiter = sec.rateLimit({ windowMs: 15 * 60000, max: 20, message: 'محاولات دخول كثيرة، حاول بعد 15 دقيقة.' });

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// ---------- أدوات ----------
function flash(res, type, msg) {
  res.cookie('aflash', JSON.stringify({ type, msg: String(msg).slice(0, 400) }), { httpOnly: true, sameSite: 'strict', secure: config.isProd, path: '/admin', maxAge: 60000 });
}
function ctxOf(req, res) {
  let f = null;
  if (req.cookies.aflash) {
    res.clearCookie('aflash', { path: '/admin' });
    try {
      f = JSON.parse(req.cookies.aflash);
    } catch {
      f = null;
    }
  }
  return { user: req.user, can: (p) => perms.can(req.user, p), csrf: req.csrf, path: req.baseUrl + req.path === '/admin/' ? '/admin' : (req.baseUrl + req.path).replace(/\/$/, ''), flash: f };
}
function send(res, htmlStr) {
  res.type('html').send(htmlStr);
}
function back(req, res, fallback) {
  const b = typeof req.body?.back === 'string' && req.body.back.startsWith('/admin') ? req.body.back : fallback;
  res.redirect(303, b);
}
function act(handler, fallback) {
  return async (req, res) => {
    try {
      const msg = await handler(req, res);
      if (res.headersSent) return;
      if (msg) flash(res, 'success', msg);
    } catch (e) {
      if (!e.userMessage) console.error(e);
      flash(res, 'error', e.userMessage || 'حدث خطأ غير متوقع');
    }
    if (!res.headersSent) back(req, res, typeof fallback === 'function' ? fallback(req) : fallback);
  };
}
const int = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw files.userError(`${label}: قيمة غير صحيحة (${min}–${max})`);
  return n;
};
const bool = (v) => v === '1' || v === 'on';

// ---------- الدخول ----------
router.get('/login', (req, res) => {
  if (sec.loadSession(req)) return res.redirect(303, '/admin');
  send(res, views.loginPage({}));
});
router.post('/login', loginLimiter, form, (req, res) => {
  const email = String(req.body.email || '').trim().slice(0, 120);
  const u = get('SELECT * FROM users WHERE email = ?', email);
  const t = Date.now();
  const fail = (msg) => res.status(401).type('html').send(views.loginPage({ error: msg, email }));
  if (!u || !u.active) {
    sec.verifyPassword(String(req.body.password || ''), 'scrypt$AAAA$AAAA');
    return fail('بيانات الدخول غير صحيحة');
  }
  if (u.locked_until && u.locked_until > t) return fail('تم إيقاف الدخول مؤقتًا بسبب محاولات متكررة. حاول لاحقًا.');
  if (!sec.verifyPassword(String(req.body.password || ''), u.password_hash)) {
    const n = u.failed_logins + 1;
    run('UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?', n >= 5 ? 0 : n, n >= 5 ? t + 15 * 60000 : null, u.id);
    return fail('بيانات الدخول غير صحيحة');
  }
  run('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = ?', u.id);
  sec.createSession(res, u.id);
  audit(null, u.id, 'login', null);
  res.redirect(303, '/admin');
});

// ---------- الحماية ----------
router.use((req, res, next) => {
  const sess = sec.loadSession(req);
  if (!sess) return res.redirect(303, '/admin/login');
  req.user = sess.user;
  req.csrf = sess.csrf;
  next();
});
function checkCsrf(req, res, next) {
  if (req.method !== 'POST') return next();
  const t = req.body?._csrf || req.query._csrf || req.get('x-csrf-token');
  if (!t || !sec.safeEqual(t, req.csrf)) return res.status(403).type('text/plain; charset=utf-8').send('رمز الحماية غير صالح. أعد تحميل الصفحة.');
  next();
}
router.use((req, res, next) => {
  if (req.method !== 'POST') return next();
  if (req.is('multipart/form-data')) return checkCsrf(req, res, next); // الرمز في الرابط للنماذج متعددة الأجزاء
  form(req, res, () => checkCsrf(req, res, next));
});
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).type('text/plain; charset=utf-8').send('هذه الصفحة للمدير فقط');
  next();
}
function need(perm) {
  return (req, res, next) => (perms.can(req.user, perm) ? next() : res.status(403).type('text/plain; charset=utf-8').send('لا تملك صلاحية هذا الإجراء'));
}
function requirePerm(user, perm, msg = 'لا تملك صلاحية هذا الإجراء') {
  if (!perms.can(user, perm)) throw files.userError(msg, 'forbidden');
}
function loadBooking(req, res) {
  const b = B.byId(Number(req.params.id));
  if (!b || !B.canAccess(req.user, b)) {
    res.status(404).type('text/plain; charset=utf-8').send('الحجز غير موجود أو لا تملك صلاحية الوصول');
    return null;
  }
  return b;
}

router.post('/logout', (req, res) => {
  sec.destroySession(req, res);
  res.redirect(303, '/admin/login');
});

// ---------- لوحة اليوم ----------
router.get('/', (req, res) => {
  const s = S.getAll();
  const today = time.today();
  const u = req.user;
  const seeAll = perms.can(u, 'bookings_all');
  const seeCal = seeAll || perms.can(u, 'calendar_all');
  const periods = A.PERIODS.filter((p) => seeAll || u[`free_${p}`]).map((p) => ({
    period: p,
    st: A.freePeriodStatus(today, p, s),
    queue: all(
      "SELECT * FROM bookings WHERE kind = 'free' AND free_date = ? AND free_period = ? AND status IN ('in_progress','confirmed') ORDER BY CASE status WHEN 'in_progress' THEN 0 ELSE 1 END, queue_seq",
      today, p,
    ),
  }));
  const dayStart = time.localToMs(today, 0);
  const memberClause = seeAll ? '' : 'AND EXISTS (SELECT 1 FROM booking_members m WHERE m.booking_id = b.id AND m.user_id = ?)';
  const args = seeAll ? [] : [u.id];
  // من يملك «رؤية التقويم» يرى مواعيد الجميع اليوم دون بيانات العميل لغير حجوزاته
  const paidToday = all(
    `SELECT b.* FROM bookings b WHERE b.kind = 'paid' AND b.status IN ('confirmed','in_progress','completed') AND b.start_at >= ? AND b.start_at < ? ${seeCal ? '' : memberClause} ORDER BY b.start_at`,
    dayStart, dayStart + time.DAY_MS, ...(seeCal ? [] : args),
  ).map((b) => {
    const m = B.members(b.id);
    const mine = m.some((x) => x.id === u.id);
    return { ...b, team: m.map((x) => x.name).join('، '), masked: !seeAll && !mine, isMember: mine && meetings.canJoinNow(b) && meetings.meetingReady(b) };
  });
  const attention = all(
    `SELECT b.* FROM bookings b WHERE b.needs_attention IS NOT NULL ${memberClause} ORDER BY b.updated_at DESC LIMIT 50`,
    ...args,
  );
  const opinionsDue = all(
    `SELECT b.* FROM bookings b WHERE b.kind = 'paid' AND b.status IN ('confirmed','in_progress','completed') AND b.opinion_due_date IS NOT NULL
     AND b.start_at < ? AND NOT EXISTS (SELECT 1 FROM opinions o WHERE o.booking_id = b.id AND o.delivered_at IS NOT NULL) ${memberClause} ORDER BY b.opinion_due_date LIMIT 50`,
    time.now(), ...args,
  );
  const followups = all(
    `SELECT b.* FROM bookings b JOIN followups f ON f.booking_id = b.id WHERE f.answer IS NULL ${memberClause} ORDER BY f.asked_at`,
    ...args,
  );
  send(res, views.dashboard(ctxOf(req, res), {
    readiness: S.readiness(), periods, paidToday, attention, opinionsDue, followups, me: u, instant: A.instantStatus(s),
  }));
});

router.post('/instant', act((req) => {
  const u = req.user;
  requirePerm(u, 'instant');
  if (!u.is_consultant || !u.accepts_paid) throw files.userError('حسابك لا يستقبل الاستشارات الموسعة');
  if (req.body.action === 'off') {
    run('UPDATE users SET instant_until = NULL WHERE id = ?', u.id);
    audit(null, u.id, 'instant_off', null);
    return 'تم إيقاف الإتاحة الفورية';
  }
  const minutes = int(req.body.minutes, 60, 480, 'المدة');
  const until = time.now() + minutes * 60000;
  run('UPDATE users SET instant_until = ? WHERE id = ?', until, u.id);
  audit(null, u.id, 'instant_on', { until });
  const inst = A.instantStatus();
  return inst.available
    ? `أنت متاح للاستشارة الفورية حتى ${time.fmtTime(until)}، ويظهر «استشر الآن» للعملاء.`
    : `سُجّلت إتاحتك حتى ${time.fmtTime(until)}، لكن «استشر الآن» لن يظهر حاليًا (تعارض مع حجز/مناوبة أو التكامل غير مكتمل).`;
}, '/admin'));

// ---------- الحجوزات ----------
router.get('/bookings', (req, res) => {
  const f = {
    kind: ['free', 'paid', 'comprehensive'].includes(req.query.kind) ? req.query.kind : '',
    status: B.STATUS_LABEL[req.query.status] ? req.query.status : '',
    from: time.isValidDate(req.query.from) ? req.query.from : '',
    to: time.isValidDate(req.query.to) ? req.query.to : '',
    q: String(req.query.q || '').trim().slice(0, 80),
  };
  const where = [];
  const args = [];
  // «موسعة» = الحجز المدفوع بباقة الموسعة، «شاملة» = الحجز المدفوع بالباقة الشاملة
  if (f.kind === 'free') where.push("b.kind = 'free'");
  else if (f.kind) { where.push("b.kind = 'paid' AND COALESCE(b.package, 'extended') = ?"); args.push(f.kind === 'paid' ? 'extended' : 'comprehensive'); }
  if (f.status) { where.push('b.status = ?'); args.push(f.status); }
  if (f.from) { where.push("COALESCE(b.free_date, strftime('%Y-%m-%d', (b.start_at / 1000) + 10800, 'unixepoch')) >= ?"); args.push(f.from); }
  if (f.to) { where.push("COALESCE(b.free_date, strftime('%Y-%m-%d', (b.start_at / 1000) + 10800, 'unixepoch')) <= ?"); args.push(f.to); }
  if (f.q) {
    const phone = V.normalizeSaudiMobile(f.q);
    const idq = V.toLatinDigits(f.q).replace(/[\s-]/g, '').toUpperCase();
    const hashes = ['national', 'iqama', 'passport'].map((t) => B.idHash(t, idq));
    where.push('(b.client_name LIKE ? OR b.ref LIKE ? OR b.other_party LIKE ? OR b.client_phone = ? OR b.client_id_hash IN (?, ?, ?))');
    args.push(`%${f.q}%`, `%${f.q}%`, `%${f.q}%`, phone || f.q, ...hashes);
  }
  if (!perms.can(req.user, 'bookings_all')) {
    where.push(`((b.kind = 'paid' AND EXISTS (SELECT 1 FROM booking_members m WHERE m.booking_id = b.id AND m.user_id = ?))
      OR (b.kind = 'free' AND ((b.free_period = 'morning' AND ?) OR (b.free_period = 'evening' AND ?))))`);
    args.push(req.user.id, req.user.free_morning ? 1 : 0, req.user.free_evening ? 1 : 0);
  }
  const rows = all(
    `SELECT b.*, (SELECT status FROM payments p WHERE p.booking_id = b.id ORDER BY id DESC LIMIT 1) pay_status FROM bookings b
     ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.created_at DESC LIMIT 200`,
    ...args,
  );
  send(res, views.bookingsList(ctxOf(req, res), { rows, f }));
});

router.get('/bookings/:id', (req, res) => {
  const b = loadBooking(req, res);
  if (!b) return;
  const u = req.user;
  const aud = `u${u.id}`;
  const op = B.opinion(b.id);
  const docs = all('SELECT * FROM documents WHERE booking_id = ? ORDER BY id', b.id).map((d) => ({
    ...d,
    url: !perms.can(u, 'documents') || (d.kind === 'client' && b.conflict_status !== 'clear') ? null : sec.signFileLink(d.id, aud, 300),
  }));
  const names = [b.client_name, b.other_party].filter(Boolean);
  const similar = all(
    `SELECT id, ref, client_name, other_party FROM bookings WHERE id != ? AND id != COALESCE(?, -1) AND id != COALESCE(?, -1)
     AND (${[...names.map(() => 'client_name LIKE ? OR other_party LIKE ?'), 'client_id_hash = ?'].join(' OR ')}) ORDER BY id DESC LIMIT 10`,
    b.id, b.upgraded_from_id, b.upgraded_to_id, ...names.flatMap((n) => [`%${n}%`, `%${n}%`]), b.client_id_hash || '__none__',
  );
  const members = b.kind === 'paid' ? B.members(b.id) : [];
  const candidates = b.kind === 'paid'
    ? all('SELECT id, name FROM users WHERE active = 1 AND is_consultant = 1 ORDER BY name').filter((x) => !members.some((m) => m.id === x.id))
    : [];
  send(res, views.bookingDetail(ctxOf(req, res), {
    b,
    queue: A.queueInfo(b),
    payment: B.latestPayment(b.id),
    members,
    candidates,
    isMember: members.some((m) => m.id === u.id),
    attempts: all('SELECT a.*, u.name user_name FROM call_attempts a LEFT JOIN users u ON u.id = a.user_id WHERE a.booking_id = ? ORDER BY a.id DESC', b.id),
    docs,
    opinion: op,
    opinionDoc: op?.document_id ? docs.find((d) => d.id === op.document_id) : null,
    followups: B.followups(b.id),
    similar,
    idNumber: B.clientIdNumber(b),
    audit: all('SELECT l.*, u.name user_name FROM audit_log l LEFT JOIN users u ON u.id = l.user_id WHERE l.booking_id = ? ORDER BY l.id DESC LIMIT 60', b.id),
    notifications: notify.lastNotifications(b.id),
  }));
});

const bookingAction = (fn) =>
  act(async (req, res) => {
    const b = loadBooking(req, res);
    if (!b) return null;
    return fn(req, b, res);
  }, (req) => `/admin/bookings/${req.params.id}`);

router.post('/bookings/:id/status', bookingAction(async (req, b) => {
  const status = String(req.body.status || '');
  if (status === 'cancelled' && !(perms.can(req.user, 'bookings_manage') || (b.kind === 'free' && perms.can(req.user, 'free_calls')))) {
    throw files.userError('لا تملك صلاحية إلغاء هذا الحجز');
  }
  const r = B.setStatus(b.id, status, req.user.id, { reason: req.body.reason });
  if (b.kind === 'free' && status === 'confirmed' && r.before.status === 'waitlist') effects.safe(() => notify.client('free_promoted', b.id));
  if (b.kind === 'free' && status === 'cancelled' && r.before.status === 'confirmed') {
    const promoted = B.afterFreeSeatReleased(r.before);
    for (const id of promoted) effects.safe(() => notify.client('free_promoted', id));
  }
  return `تم تحديث الحالة إلى «${B.STATUS_LABEL[status]}»`;
}));

router.post('/bookings/:id/attempt', bookingAction((req, b) => {
  if (!perms.can(req.user, 'free_calls') && !perms.can(req.user, 'bookings_manage')) throw files.userError('لا تملك صلاحية تسجيل الاتصالات');
  const st = B.recordCallAttempt(b.id, req.user.id, String(req.body.outcome || ''), req.body.note);
  return `تم تسجيل المحاولة — الحالة: ${B.STATUS_LABEL[st]}`;
}));

router.post('/bookings/:id/conflict', bookingAction((req, b) => {
  B.setConflict(b.id, String(req.body.status || ''), req.body.note, req.user.id);
  return 'تم حفظ نتيجة مراجعة تعارض المصالح';
}));

router.post('/bookings/:id/members/add', need('bookings_manage'), bookingAction((req, b) => {
  B.addMember(b.id, Number(req.body.user_id), req.user.id);
  return 'تمت إضافة العضو';
}));
router.post('/bookings/:id/members/remove', need('bookings_manage'), bookingAction((req, b) => {
  B.removeMember(b.id, Number(req.body.user_id), req.user.id);
  return 'تمت إزالة العضو';
}));

router.post('/bookings/:id/reschedule', need('bookings_manage'), bookingAction(async (req, b) => {
  if (!time.isValidDate(req.body.date) || !time.isValidHM(req.body.time)) throw files.userError('أدخل التاريخ والوقت');
  const startMs = time.localToMs(req.body.date, time.hmToMin(req.body.time));
  const nb = B.reschedule(b.id, startMs, req.user.id);
  await effects.safe(() => meetings.ensureRoom(nb.id));
  return `تم تحديد الموعد: ${time.fmtDateTime(startMs)}`;
}));

router.post('/bookings/:id/meeting', need('bookings_manage'), bookingAction(async (req, b) => {
  if (b.kind !== 'paid') throw files.userError('غير متاح');
  if (req.body.action === 'manual') {
    const url = String(req.body.url || '').trim();
    if (url && !/^https:\/\/[^\s]+$/.test(url)) throw files.userError('الرابط يجب أن يبدأ بـ https://');
    B.update(b.id, { meeting_provider: url ? 'manual' : S.getAll().meeting_provider || null, meeting_url: url || null, meeting_room: null, meeting_error: null });
    audit(b.id, req.user.id, 'meeting_manual', null);
    return url ? 'تم حفظ رابط الاجتماع' : 'تم حذف الرابط اليدوي';
  }
  if (b.meeting_provider !== 'daily') B.update(b.id, { meeting_provider: 'daily', meeting_url: null, meeting_room: null });
  B.update(b.id, { meeting_error: null });
  const nb = await meetings.ensureRoom(b.id);
  if (nb?.meeting_error) throw files.userError(`تعذّر إنشاء الغرفة: ${nb.meeting_error}`);
  if (nb?.needs_attention && nb.needs_attention.startsWith('تعذّر إنشاء غرفة')) B.update(b.id, { needs_attention: null });
  return 'غرفة الاجتماع جاهزة';
}));

router.get('/bookings/:id/join', async (req, res) => {
  const b = loadBooking(req, res);
  if (!b) return;
  const isMember = B.members(b.id).some((m) => m.id === req.user.id);
  if (!isMember) {
    flash(res, 'error', 'دخول الاجتماع متاح للأعضاء المعيّنين على الاستشارة فقط');
    return res.redirect(303, `/admin/bookings/${b.id}`);
  }
  if (!meetings.canJoinNow(b) || !meetings.meetingReady(b)) {
    flash(res, 'error', 'الاجتماع غير متاح الآن (يُفتح قبل الموعد بـ15 دقيقة)');
    return res.redirect(303, `/admin/bookings/${b.id}`);
  }
  try {
    const url = await meetings.joinUrl(b, { userName: req.user.name, isOwner: true });
    if (b.status === 'confirmed' && time.now() >= b.start_at - 5 * 60000) {
      B.update(b.id, { status: 'in_progress', started_at: time.now() });
      audit(b.id, req.user.id, 'meeting_joined', null);
    }
    res.redirect(303, url);
  } catch (e) {
    flash(res, 'error', `تعذّر إنشاء رابط الدخول: ${e.message}`);
    res.redirect(303, `/admin/bookings/${b.id}`);
  }
});

function adminUpload(req, res, next) {
  files.upload.array('files', config.MAX_FILES)(req, res, (err) => {
    if (err) {
      files.discardTemp(req.files);
      flash(res, 'error', err.code === 'LIMIT_FILE_SIZE' ? `حجم الملف يتجاوز ${config.MAX_FILE_MB} ميجابايت` : 'تعذّر رفع الملفات');
      return res.redirect(303, `/admin/bookings/${req.params.id}`);
    }
    next();
  });
}

router.post('/bookings/:id/opinion', need('opinions'), adminUpload, bookingAction(async (req, b) => {
  if (b.kind !== 'paid') throw files.userError('الاستشارة المجانية لا تتضمن رأيًا مكتوبًا');
  try {
    const validated = files.validateFiles(req.files);
    if (validated.some((f) => !['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'].includes(f.mime))) {
      throw files.userError('ملف الرأي المكتوب يجب أن يكون PDF أو DOCX');
    }
    let docId;
    tx(() => {
      if (validated.length) docId = files.storeFiles(b.id, validated.slice(0, 1), { kind: 'opinion', userId: req.user.id })[0];
    });
    const r = B.saveOpinion(b.id, { summary: req.body.summary, documentId: docId, deliver: req.body.deliver === '1' }, req.user.id);
    if (r.newlyDelivered) effects.safe(() => notify.client('opinion_delivered', b.id));
    return r.newlyDelivered ? 'تم تسليم الرأي المكتوب للعميل' : 'تم الحفظ';
  } catch (e) {
    files.discardTemp(req.files);
    throw e;
  }
}));

router.post('/bookings/:id/followup', need('opinions'), bookingAction((req, b) => {
  B.answerFollowup(b.id, req.body.answer, req.user.id);
  effects.safe(() => notify.client('followup_answered', b.id));
  return 'تم إرسال الرد';
}));

router.post('/bookings/:id/notes', bookingAction((req, b) => {
  B.update(b.id, { internal_notes: String(req.body.notes || '').slice(0, 5000) || null });
  return 'تم حفظ الملاحظات';
}));

router.post('/bookings/:id/docs', need('documents'), adminUpload, bookingAction((req, b) => {
  try {
    const validated = files.validateFiles(req.files);
    if (!validated.length) throw files.userError('اختر ملفًا');
    tx(() => files.storeFiles(b.id, validated, { kind: 'office', userId: req.user.id }));
    audit(b.id, req.user.id, 'office_docs_uploaded', { count: validated.length });
    return 'تم رفع المستندات';
  } catch (e) {
    files.discardTemp(req.files);
    throw e;
  }
}));

// ---------- المدفوعات ----------
router.get('/payments', need('payments'), (req, res) => {
  const status = B.PAYMENT_STATUS_LABEL[req.query.status] ? req.query.status : '';
  const rows = all(
    `SELECT p.*, b.ref, b.client_name, b.needs_attention FROM payments p JOIN bookings b ON b.id = p.booking_id ${status ? 'WHERE p.status = ?' : ''} ORDER BY p.id DESC LIMIT 300`,
    ...(status ? [status] : []),
  );
  const totals = {
    paid: get("SELECT COALESCE(SUM(amount_halalas), 0) v FROM payments WHERE live = 1 AND status IN ('paid','partially_refunded','refunded','refund_pending')").v,
    refunded: get('SELECT COALESCE(SUM(refunded_halalas), 0) v FROM payments WHERE live = 1').v,
    pending: get("SELECT COUNT(*) v FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE p.status = 'initiated' AND b.status = 'pending_payment'").v,
    needRefund: get("SELECT COUNT(*) v FROM payments p JOIN bookings b ON b.id = p.booking_id WHERE p.status IN ('paid','partially_refunded') AND b.status = 'cancelled'").v,
  };
  send(res, views.paymentsPage(ctxOf(req, res), { rows, totals, f: { status } }));
});

function paymentBack(req) {
  const p = get('SELECT booking_id FROM payments WHERE id = ?', Number(req.params.id));
  return p ? `/admin/bookings/${p.booking_id}` : '/admin/payments';
}
router.post('/payments/:id/verify', need('payments'), act(async (req) => {
  const p = get('SELECT * FROM payments WHERE id = ?', Number(req.params.id));
  if (!p) throw files.userError('غير موجود');
  const r = await payments.verifyPayment(p, null);
  return { confirmed: 'تم التحقق: الدفع ناجح والحجز مؤكد', not_paid: 'لم يكتمل الدفع لدى البوابة بعد', already_processed: 'الدفع مؤكد مسبقًا', not_configured: 'مفاتيح الدفع غير مُعدّة' }[r.result] || `النتيجة: ${r.result}`;
}, paymentBack));

router.post('/payments/:id/refund', adminOnly, act(async (req) => {
  const raw = String(req.body.amount || '').trim();
  const amount = raw ? Math.round(Number(V.toLatinDigits(raw)) * 100) : null;
  if (raw && !Number.isFinite(amount)) throw files.userError('مبلغ غير صحيح');
  const st = req.body.mode === 'manual'
    ? payments.recordManualRefund(Number(req.params.id), amount, req.user.id)
    : await payments.refund(Number(req.params.id), amount, req.user.id);
  return `تم: ${B.PAYMENT_STATUS_LABEL[st]}`;
}, paymentBack));

// ---------- التقويم ----------
router.get('/calendar', (req, res) => {
  const s = S.getAll();
  let start = time.isValidDate(req.query.start) ? req.query.start : time.today();
  start = time.addDays(start, -time.dow(start)); // يبدأ الأسبوع يوم الأحد
  const seeAll = perms.can(req.user, 'bookings_all');
  const seeCal = seeAll || perms.can(req.user, 'calendar_all');
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = time.addDays(start, i);
    const dayStart = time.localToMs(date, 0);
    const holiday = get('SELECT note FROM holidays WHERE date = ?', date);
    const paid = all(
      `SELECT b.* FROM bookings b WHERE b.kind = 'paid' AND b.status IN ('pending_payment','confirmed','in_progress','completed') AND b.start_at >= ? AND b.start_at < ?
       ${seeCal ? '' : 'AND EXISTS (SELECT 1 FROM booking_members m WHERE m.booking_id = b.id AND m.user_id = ?)'} ORDER BY b.start_at`,
      dayStart, dayStart + time.DAY_MS, ...(seeCal ? [] : [req.user.id]),
    ).map((b) => {
      const m = B.members(b.id);
      return { ...b, team: m.map((x) => x.name).join('، '), masked: !seeAll && !m.some((x) => x.id === req.user.id) };
    });
    days.push({
      date,
      holiday: holiday ? holiday.note || 'إجازة' : null,
      open: A.isWorkDay(date, s),
      periods: A.PERIODS.map((p) => A.freePeriodStatus(date, p, s, Math.min(time.now(), dayStart))),
      paid,
    });
  }
  send(res, views.calendar(ctxOf(req, res), { days, weekStart: start }));
});

// ---------- المجانية والسعة ----------
router.get('/free', adminOnly, (req, res) => {
  const s = S.getAll();
  const days = [];
  for (let i = 0; i < 14; i++) {
    const date = time.addDays(time.today(), i);
    const periods = A.PERIODS.map((p) => ({ ...A.freePeriodStatus(date, p, s, Math.min(time.now(), time.localToMs(date, 0))), override: get('SELECT * FROM free_overrides WHERE date = ? AND period = ?', date, p) }));
    days.push({ date, periods });
  }
  send(res, views.freePage(ctxOf(req, res), { s, days }));
});
router.post('/free', adminOnly, act((req) => {
  const b = req.body;
  for (const k of ['free_morning_start', 'free_morning_end', 'free_evening_start', 'free_evening_end']) {
    if (!time.isValidHM(b[k])) throw files.userError('أوقات الفترات غير صحيحة');
  }
  if (time.hmToMin(b.free_morning_end) <= time.hmToMin(b.free_morning_start)) throw files.userError('نهاية الفترة الصباحية يجب أن تكون بعد بدايتها');
  if (time.hmToMin(b.free_evening_end) <= time.hmToMin(b.free_evening_start)) throw files.userError('نهاية الفترة المسائية يجب أن تكون بعد بدايتها');
  if (time.hmToMin(b.free_evening_start) < time.hmToMin(b.free_morning_end)) throw files.userError('الفترة المسائية يجب أن تبدأ بعد انتهاء الصباحية');
  S.setMany({
    free_morning_start: b.free_morning_start,
    free_morning_end: b.free_morning_end,
    free_evening_start: b.free_evening_start,
    free_evening_end: b.free_evening_end,
    free_duration_min: int(b.free_duration_min, 5, 60, 'المدة'),
    free_buffer_min: int(b.free_buffer_min, 0, 30, 'الفاصل'),
    free_max_per_period: b.free_max_per_period === '' || b.free_max_per_period == null ? null : int(b.free_max_per_period, 0, 500, 'الحد الأعلى'),
    free_capacity_mode: b.free_capacity_mode === 'computed' ? 'computed' : 'fixed',
    free_fixed_capacity: int(b.free_fixed_capacity ?? 10, 0, 500, 'عدد الحجوزات لكل فترة'),
    free_days_ahead: int(b.free_days_ahead, 1, 30, 'الأيام'),
    free_max_attempts: int(b.free_max_attempts, 1, 5, 'المحاولات'),
    free_enabled: bool(b.free_enabled),
    free_waitlist_enabled: bool(b.free_waitlist_enabled),
    free_duty_blocks_paid: bool(b.free_duty_blocks_paid),
  });
  audit(null, req.user.id, 'free_settings', null);
  return 'تم حفظ إعدادات الاستشارة المجانية';
}, '/admin/free'));
router.post('/free/override', adminOnly, act((req) => {
  const { date, period } = req.body;
  if (!time.isValidDate(date) || !A.PERIODS.includes(period)) throw files.userError('بيانات غير صحيحة');
  const closed = bool(req.body.closed);
  const capacity = req.body.capacity === '' || req.body.capacity == null ? null : int(req.body.capacity, 0, 500, 'السعة');
  if (!closed && capacity == null) run('DELETE FROM free_overrides WHERE date = ? AND period = ?', date, period);
  else {
    run(
      'INSERT INTO free_overrides (date, period, closed, capacity) VALUES (?, ?, ?, ?) ON CONFLICT(date, period) DO UPDATE SET closed = excluded.closed, capacity = excluded.capacity',
      date, period, closed ? 1 : 0, capacity,
    );
  }
  const st = A.freePeriodStatus(date, period);
  audit(null, req.user.id, 'free_override', { date, period, closed, capacity });
  const over = st.booked > st.capacity;
  return over
    ? `تم الحفظ. تنبيه: يوجد ${st.booked} حجز مؤكد يتجاوز السعة الجديدة (${st.capacity}) — لن تُقبل حجوزات جديدة، وراجع الحجوزات القائمة.`
    : 'تم حفظ تعديل الفترة';
}, '/admin/free'));

// ---------- أيام العمل والإجازات ----------
router.get('/schedule', adminOnly, (req, res) => {
  send(res, views.schedulePage(ctxOf(req, res), { s: S.getAll(), holidays: all('SELECT * FROM holidays WHERE date >= ? ORDER BY date', time.addDays(time.today(), -30)) }));
});
router.post('/schedule', adminOnly, act((req) => {
  const raw = [].concat(req.body.work_days || []);
  const days = [...new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  if (!days.length) throw files.userError('اختر يوم عمل واحدًا على الأقل');
  S.setMany({ work_days: days });
  return 'تم حفظ أيام العمل';
}, '/admin/schedule'));
router.post('/holidays', adminOnly, act((req) => {
  const { date, to } = req.body;
  if (!time.isValidDate(date)) throw files.userError('التاريخ غير صحيح');
  const end = to && time.isValidDate(to) ? to : date;
  if (end < date) throw files.userError('تاريخ النهاية قبل البداية');
  let d = date;
  let n = 0;
  const note = String(req.body.note || '').slice(0, 100) || null;
  while (d <= end && n < 60) {
    run('INSERT INTO holidays (date, note) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET note = excluded.note', d, note);
    d = time.addDays(d, 1);
    n++;
  }
  const affected = get(
    "SELECT COUNT(*) c FROM bookings WHERE ((kind = 'free' AND free_date BETWEEN ? AND ?) OR (kind = 'paid' AND start_at >= ? AND start_at < ?)) AND status IN ('confirmed','waitlist')",
    date, end, time.localToMs(date, 0), time.localToMs(time.addDays(end, 1), 0),
  ).c;
  return affected ? `تمت إضافة ${n} يوم. تنبيه: يوجد ${affected} حجز قائم في هذه الأيام يحتاج إعادة جدولة أو إلغاء.` : `تمت إضافة ${n} يوم إجازة`;
}, '/admin/schedule'));
router.post('/holidays/delete', adminOnly, act((req) => {
  run('DELETE FROM holidays WHERE date = ?', String(req.body.date || ''));
  return 'تم الحذف';
}, '/admin/schedule'));

// ---------- الفريق ----------
router.get('/team', adminOnly, (req, res) => {
  const users = all('SELECT * FROM users ORDER BY active DESC, name').map((u) => ({
    ...u,
    slots: get('SELECT COUNT(*) c FROM availability WHERE user_id = ?', u.id).c,
  }));
  send(res, views.teamPage(ctxOf(req, res), { users }));
});
/** رابط خرائط Google فقط؛ تُحذف معاملات المشاركة من الروابط المختصرة */
function mapUrl(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  let u;
  try {
    u = new URL(t);
  } catch {
    throw files.userError('رابط الموقع غير صحيح');
  }
  const short = ['maps.app.goo.gl', 'goo.gl', 'g.page'];
  const full = /^(www\.|maps\.)?google\.(com|com\.sa)$/;
  if (u.protocol !== 'https:' || !(short.includes(u.hostname) || full.test(u.hostname))) throw files.userError('أدخل رابطًا من خرائط Google (يبدأ بـ https://maps.app.goo.gl أو https://www.google.com/maps)');
  if (short.includes(u.hostname)) {
    u.search = '';
    u.hash = '';
  }
  return u.toString().slice(0, 500);
}

function userFields(b, { requirePassword }) {
  const name = V.text(b.name, { min: 2, max: 80, label: 'الاسم' });
  const email = String(b.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw files.userError('البريد غير صحيح');
  let phone = null;
  if (b.phone && String(b.phone).trim()) {
    phone = V.normalizeSaudiMobile(b.phone);
    if (!phone) throw files.userError('رقم الجوال غير صحيح');
  }
  const role = b.role === 'admin' ? 'admin' : 'consultant';
  const pw = String(b.password || '');
  if (requirePassword || pw) {
    const err = sec.validatePasswordStrength(pw);
    if (err) throw files.userError(err);
  }
  return { name, email, phone, role, title: String(b.title || '').trim().slice(0, 60) || null, password: pw };
}
router.post('/team', adminOnly, act((req) => {
  const f = userFields(req.body, { requirePassword: true });
  if (get('SELECT 1 FROM users WHERE email = ?', f.email)) throw files.userError('البريد مستخدم مسبقًا');
  run(
    'INSERT INTO users (name, title, email, phone, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    f.name, f.title, f.email, f.phone, f.role, sec.hashPassword(f.password), Date.now(),
  );
  audit(null, req.user.id, 'user_created', { email: f.email });
  return 'تمت إضافة العضو. أكمل بيانات المناوبة والتوافر من صفحة التعديل.';
}, '/admin/team'));
router.get('/team/:id', adminOnly, (req, res) => {
  const u = get('SELECT * FROM users WHERE id = ?', Number(req.params.id));
  if (!u) return res.status(404).send('not found');
  send(res, views.userPage(ctxOf(req, res), {
    u,
    availability: all('SELECT * FROM availability WHERE user_id = ? ORDER BY dow, start_min', u.id),
    timeOff: all('SELECT * FROM time_off WHERE user_id = ? AND end_date >= ? ORDER BY start_date', u.id, time.addDays(time.today(), -30)),
  }));
});
router.post('/team/:id', adminOnly, act((req) => {
  const id = Number(req.params.id);
  const u = get('SELECT * FROM users WHERE id = ?', id);
  if (!u) throw files.userError('غير موجود');
  const f = userFields(req.body, { requirePassword: false });
  if (get('SELECT 1 FROM users WHERE email = ? AND id != ?', f.email, id)) throw files.userError('البريد مستخدم مسبقًا');
  const active = bool(req.body.active);
  if (id === req.user.id && (!active || f.role !== 'admin')) throw files.userError('لا يمكنك إيقاف حسابك أو إزالة صلاحية المدير عن نفسك');
  if (u.role === 'admin' && (f.role !== 'admin' || !active) && get("SELECT COUNT(*) c FROM users WHERE role = 'admin' AND active = 1").c <= 1) {
    throw files.userError('يجب بقاء مدير نشط واحد على الأقل');
  }
  run(
    'UPDATE users SET name = ?, title = ?, email = ?, phone = ?, role = ?, active = ?, is_consultant = ?, accepts_paid = ?, free_morning = ?, free_evening = ? WHERE id = ?',
    f.name, f.title, f.email, f.phone, f.role, active ? 1 : 0, bool(req.body.is_consultant) ? 1 : 0, bool(req.body.accepts_paid) ? 1 : 0,
    bool(req.body.free_morning) ? 1 : 0, bool(req.body.free_evening) ? 1 : 0, id,
  );
  if (f.password) {
    run('UPDATE users SET password_hash = ? WHERE id = ?', sec.hashPassword(f.password), id);
    run('DELETE FROM sessions WHERE user_id = ?', id);
  }
  if (!active) run('DELETE FROM sessions WHERE user_id = ?', id);
  const chosen = [].concat(req.body.perm || []).filter((k) => perms.PERMS[k]);
  const manager = bool(req.body.is_booking_manager);
  tx(() => {
    run('UPDATE users SET permissions = ? WHERE id = ?', JSON.stringify([...new Set(chosen)]), id);
    if (manager) run('UPDATE users SET is_booking_manager = 0 WHERE id != ?', id); // مسؤول واحد فقط
    run('UPDATE users SET is_booking_manager = ? WHERE id = ?', manager ? 1 : 0, id);
  });
  audit(null, req.user.id, 'user_updated', { id });
  return 'تم حفظ بيانات العضو';
}, (req) => `/admin/team/${req.params.id}`));
router.post('/team/:id/availability', adminOnly, act((req) => {
  const id = Number(req.params.id);
  if (!get('SELECT 1 FROM users WHERE id = ?', id)) throw files.userError('غير موجود');
  const dows = [].concat(req.body.dow || []);
  const starts = [].concat(req.body.start || []);
  const ends = [].concat(req.body.end || []);
  const rows = dows.map((d, i) => {
    if (!time.isValidHM(starts[i]) || !time.isValidHM(ends[i])) throw files.userError('أوقات غير صحيحة');
    const r = { dow: int(d, 0, 6, 'اليوم'), start: time.hmToMin(starts[i]), end: time.hmToMin(ends[i]) };
    if (r.end <= r.start) throw files.userError('نهاية الفترة يجب أن تكون بعد بدايتها');
    return r;
  });
  tx(() => {
    run('DELETE FROM availability WHERE user_id = ?', id);
    for (const r of rows) run('INSERT INTO availability (user_id, dow, start_min, end_min) VALUES (?, ?, ?, ?)', id, r.dow, r.start, r.end);
  });
  audit(null, req.user.id, 'availability_updated', { id, count: rows.length });
  return 'تم حفظ التوافر. الحجوزات القائمة لا تتأثر.';
}, (req) => `/admin/team/${req.params.id}`));
router.post('/team/:id/timeoff', adminOnly, act((req) => {
  const { start, end } = req.body;
  if (!time.isValidDate(start) || !time.isValidDate(end) || end < start) throw files.userError('التواريخ غير صحيحة');
  run('INSERT INTO time_off (user_id, start_date, end_date, note) VALUES (?, ?, ?, ?)', Number(req.params.id), start, end, String(req.body.note || '').slice(0, 100) || null);
  const affected = get(
    `SELECT COUNT(*) c FROM booking_members m JOIN bookings b ON b.id = m.booking_id WHERE m.user_id = ? AND b.status = 'confirmed' AND b.start_at >= ? AND b.start_at < ?`,
    Number(req.params.id), time.localToMs(start, 0), time.localToMs(time.addDays(end, 1), 0),
  ).c;
  return affected ? `تمت إضافة الإجازة. تنبيه: لدى العضو ${affected} استشارة مؤكدة في هذه الفترة.` : 'تمت إضافة الإجازة';
}, (req) => `/admin/team/${req.params.id}`));
router.post('/team/:id/timeoff/:tid/delete', adminOnly, act((req) => {
  run('DELETE FROM time_off WHERE id = ? AND user_id = ?', Number(req.params.tid), Number(req.params.id));
  return 'تم الحذف';
}, (req) => `/admin/team/${req.params.id}`));

// ---------- الإعدادات ----------
router.get('/settings', adminOnly, (req, res) => send(res, views.settingsPage(ctxOf(req, res), { s: S.getAll() })));
router.post('/settings', adminOnly, act((req) => {
  const b = req.body;
  const s = S.getAll();
  let price = null;
  const rawPrice = V.toLatinDigits(String(b.price || '').trim());
  if (rawPrice) {
    if (!/^\d+(\.\d{1,2})?$/.test(rawPrice)) throw files.userError('السعر غير صحيح');
    price = Math.round(Number(rawPrice) * 100);
    if (price <= 0 || price > 10000000) throw files.userError('السعر غير صحيح');
  }
  const vatRate = Number(b.vat_rate);
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) throw files.userError('نسبة الضريبة غير صحيحة');
  const categories = String(b.categories || '').split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 30);
  if (!categories.length) throw files.userError('أضف تصنيفًا واحدًا على الأقل');
  const socialValues = {};
  for (const p of social.PLATFORMS) {
    const v = social.normalizeAccount(b[p.setting], p);
    if (v === null) throw files.userError(`حساب ${p.name} غير صحيح: اكتب اسم المستخدم (حروف وأرقام) أو رابط الحساب على ${p.hosts[0]}`);
    socialValues[p.setting] = v;
  }
  const officeHours = [];
  for (const k of ['oh1', 'oh2']) {
    const st = String(b[`${k}_start`] || '');
    const en = String(b[`${k}_end`] || '');
    if (!st && !en) continue;
    if (!time.isValidHM(st) || !time.isValidHM(en) || time.hmToMin(en) <= time.hmToMin(st)) throw files.userError('أوقات الدوام الرسمي غير صحيحة');
    officeHours.push({ start: st, end: en });
  }
  if (b.oh1_start !== undefined && !officeHours.length) throw files.userError('حدد الدوام الرسمي (فترة واحدة على الأقل)');
  if (officeHours.length === 2 && time.hmToMin(officeHours[1].start) < time.hmToMin(officeHours[0].end)) throw files.userError('الفترة الثانية من الدوام يجب أن تبدأ بعد انتهاء الأولى');
  // الاستشارة الشاملة: تُقرأ فقط إذا أُرسلت بطاقتها في النموذج
  const comp = {};
  if (b.comp_form === '1') {
    const raw = V.toLatinDigits(String(b.comp_price || '').trim());
    let cp = null;
    if (raw) {
      if (!/^\d+(\.\d{1,2})?$/.test(raw)) throw files.userError('سعر الاستشارة الشاملة غير صحيح');
      cp = Math.round(Number(raw) * 100);
      if (cp <= 0 || cp > 10000000) throw files.userError('سعر الاستشارة الشاملة غير صحيح');
    }
    Object.assign(comp, {
      comp_enabled: bool(b.comp_enabled),
      comp_price_halalas: cp,
      comp_duration_min: int(b.comp_duration_min, 30, 240, 'مدة الاستشارة الشاملة'),
      comp_days_ahead: int(b.comp_days_ahead, 0, 7, 'أولوية الحجز'),
      comp_followup_days: int(b.comp_followup_days, 1, 60, 'مدة المتابعة'),
      comp_max_followups: int(b.comp_max_followups, 1, 50, 'عدد أسئلة المتابعة'),
    });
  }
  const reminders = String(b.reminder_hours || '').split(',').map((x) => Number(x.trim())).filter((x) => Number.isFinite(x) && x > 0 && x <= 168);
  const texts = {};
  let textsChanged = false;
  for (const k of ['scope_text', 'cancellation_text', 'privacy_text', 'terms_text']) {
    const v = String(b[k] || '').replace(/\r\n/g, '\n').trim();
    if (v.length < 20) throw files.userError('نصوص السياسات لا يمكن أن تكون فارغة');
    texts[k] = v.slice(0, 10000);
    if (texts[k] !== s[k]) textsChanged = true;
  }
  S.setMany({
    paid_enabled: bool(b.paid_enabled),
    paid_price_halalas: price,
    vat_registered: bool(b.vat_registered),
    vat_rate: vatRate,
    price_includes_vat: bool(b.price_includes_vat),
    vat_number: String(b.vat_number || '').trim().slice(0, 30),
    ...(officeHours.length ? { paid_office_hours: officeHours } : {}),
    paid_duration_min: int(b.paid_duration_min, 15, 240, 'المدة'),
    paid_buffer_min: int(b.paid_buffer_min, 0, 120, 'الفاصل'),
    paid_slot_step_min: int(b.paid_slot_step_min, 5, 120, 'خطوة المواعيد'),
    paid_min_notice_min: int(b.paid_min_notice_min, 0, 10080, 'المهلة'),
    paid_days_ahead: int(b.paid_days_ahead, 1, 120, 'الأيام'),
    hold_minutes: int(b.hold_minutes, 5, 30, 'مدة الحجز المؤقت'),
    opinion_business_days: int(b.opinion_business_days, 1, 30, 'مدة التسليم'),
    followup_hours: int(b.followup_hours, 1, 336, 'مدة السؤال'),
    instant_enabled: bool(b.instant_enabled),
    ...comp,
    reminder_hours: [...new Set(reminders)].sort((x, y) => y - x),
    office_name: V.text(b.office_name, { min: 3, max: 150, label: 'اسم المكتب' }),
    office_phone: String(b.office_phone || '').trim().slice(0, 30),
    office_email: String(b.office_email || '').trim().slice(0, 120),
    office_address: String(b.office_address || '').trim().slice(0, 200),
    office_license: V.toLatinDigits(String(b.office_license || '')).trim().slice(0, 60),
    ...(b.office_map_url !== undefined ? { office_map_url: mapUrl(b.office_map_url) } : {}),
    ...socialValues,
    categories,
    ...texts,
    policies_reviewed: bool(b.policies_reviewed),
    ...(textsChanged ? { policy_version: String(Number(s.policy_version || '1') + 1) } : {}),
  });
  audit(null, req.user.id, 'settings_updated', { textsChanged });
  return 'تم حفظ الإعدادات';
}, '/admin/settings'));

router.get('/integrations', adminOnly, (req, res) => {
  send(res, views.integrationsPage(ctxOf(req, res), { s: S.getAll(), rd: S.readiness(), base: S.siteUrl(req), tokens: integration.listTokens(), manager: perms.bookingManager() }));
});
// مفاتيح ربط برنامج إدارة المكتب: المفتاح يُعرض في الصفحة نفسها مرة واحدة ولا يُخزَّن إلا مجزّأً
router.post('/integrations/tokens', adminOnly, (req, res) => {
  const t = integration.createToken(req.body.name, req.user.id);
  send(res, views.integrationsPage(ctxOf(req, res), {
    s: S.getAll(), rd: S.readiness(), base: S.siteUrl(req), tokens: integration.listTokens(), newToken: t.token, manager: perms.bookingManager(),
  }));
});
router.post('/integrations/tokens/:id/revoke', adminOnly, act((req) => {
  integration.revokeToken(Number(req.params.id), req.user.id);
  return 'تم إلغاء مفتاح الربط، ولن يستطيع أي جهاز استخدامه بعد الآن';
}, '/admin/integrations#office-app'));
router.post('/integrations', adminOnly, act((req) => {
  const b = req.body;
  const out = {};
  const site = String(b.site_url || '').trim().replace(/\/+$/, '');
  if (site && !/^https?:\/\/[^\s/]+(:\d+)?$/.test(site)) throw files.userError('رابط الموقع يجب أن يكون مثل https://example.sa (دون مسار)');
  out.site_url = site;
  out.meeting_provider = ['daily', 'manual'].includes(b.meeting_provider) ? b.meeting_provider : '';
  out.sms_provider = ['taqnyat', 'unifonic'].includes(b.sms_provider) ? b.sms_provider : '';
  for (const k of ['taqnyat_sender', 'unifonic_sender', 'smtp_host', 'smtp_user', 'smtp_from']) out[k] = String(b[k] || '').trim().slice(0, 200);
  out.smtp_port = int(b.smtp_port || 587, 1, 65535, 'المنفذ');
  // تنبيه المكتب
  const emails = S.listOf(b.office_notify_emails);
  if (emails.length > 5 || emails.some((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) throw files.userError('بريد التنبيه غير صحيح (حتى 5 عناوين مفصولة بفاصلة)');
  out.office_notify_emails = emails.join(', ');
  const nums = S.listOf(b.office_notify_whatsapp);
  const normNums = nums.map((n) => V.normalizeSaudiMobile(n) || V.toLatinDigits(n).replace(/[^\d]/g, ''));
  if (nums.length > 5 || normNums.some((n) => !/^\d{8,15}$/.test(n))) throw files.userError('أرقام واتساب غير صحيحة (حتى 5 أرقام مفصولة بفاصلة)');
  out.office_notify_whatsapp = normNums.map((n) => (n.startsWith('9665') ? '0' + n.slice(3) : n)).join(', ');
  out.whatsapp_phone_number_id = V.toLatinDigits(b.whatsapp_phone_number_id || '').replace(/\D/g, '').slice(0, 30);
  const tpl = String(b.whatsapp_template || '').trim();
  if (tpl && !/^[a-z0-9_]{1,512}$/.test(tpl)) throw files.userError('اسم قالب واتساب يتكون من حروف إنجليزية صغيرة وأرقام وشرطة سفلية');
  out.whatsapp_template = tpl || 'new_booking';
  const lang = String(b.whatsapp_template_lang || 'ar').trim();
  if (!/^[a-z]{2}(_[A-Z]{2})?$/.test(lang)) throw files.userError('لغة القالب غير صحيحة (مثل ar)');
  out.whatsapp_template_lang = lang;
  out.smtp_secure = bool(b.smtp_secure);
  out.notify_staff_sms = bool(b.notify_staff_sms);
  for (const k of S.SECRET_KEYS) {
    if (bool(b[`clear_${k}`])) out[k] = '';
    else if (b[k] && String(b[k]).trim()) out[k] = String(b[k]).trim().slice(0, 500);
  }
  if (out.moyasar_secret_key && !/^sk_(test|live)_/.test(out.moyasar_secret_key)) throw files.userError('المفتاح السري لميسّر يبدأ عادة بـ sk_test_ أو sk_live_');
  S.setMany(out);
  audit(null, req.user.id, 'integrations_updated', { keys: Object.keys(out).filter((k) => S.SECRET_KEYS.has(k)) });
  return 'تم حفظ التكاملات';
}, '/admin/integrations'));
router.post('/integrations/test', adminOnly, act(async (req) => {
  const s = S.getAll();
  const to = String(req.body.to || '').trim();
  if (req.body.kind === 'daily') {
    if (!s.daily_api_key) throw files.userError('مفتاح Daily غير مُعدّ');
    const r = await fetch(`${config.DAILY_API_BASE}/rooms?limit=1`, { headers: { Authorization: `Bearer ${s.daily_api_key}` }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw files.userError(`رفض Daily المفتاح (${r.status})`);
    return 'مفتاح Daily يعمل';
  }
  if (req.body.kind === 'office') {
    const r = await notify.officeTest();
    if (!r.length) throw files.userError('لم يُضبط بريد أو واتساب للتنبيه، أو لم تكتمل إعدادات الإرسال');
    const failed = r.filter((x) => !x.ok);
    if (failed.length) throw files.userError(`تعذّر الإرسال إلى: ${failed.map((x) => `${x.to} (${x.error})`).join('، ')}`);
    return `أُرسلت رسالة تجريبية إلى: ${r.map((x) => x.to).join('، ')}`;
  }
  if (req.body.kind === 'sms') {
    const phone = V.normalizeSaudiMobile(to);
    if (!phone) throw files.userError('رقم غير صحيح');
    if (!S.smsConfigured(s)) throw files.userError('مزوّد الرسائل غير مُعدّ');
    try {
      await notify.sendSms(phone, 'رسالة تجريبية من نظام حجز مكتب المحامي محمد إبراهيم الشهراني.');
    } catch (e) {
      throw files.userError(`فشل الإرسال: ${e.message}`);
    }
    return 'تم إرسال الرسالة التجريبية';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw files.userError('بريد غير صحيح');
  try {
    await notify.sendEmail(to, 'رسالة تجريبية', 'رسالة تجريبية من نظام حجز مكتب المحامي محمد إبراهيم الشهراني.');
  } catch (e) {
    throw files.userError(`فشل الإرسال: ${e.message}`);
  }
  return 'تم إرسال البريد التجريبي';
}, '/admin/integrations'));

// ---------- الحساب ----------
router.get('/account', (req, res) => send(res, views.accountPage(ctxOf(req, res))));
router.post('/account', act((req) => {
  const u = get('SELECT * FROM users WHERE id = ?', req.user.id);
  if (!sec.verifyPassword(String(req.body.current || ''), u.password_hash)) throw files.userError('كلمة المرور الحالية غير صحيحة');
  const err = sec.validatePasswordStrength(String(req.body.password || ''));
  if (err) throw files.userError(err);
  run('UPDATE users SET password_hash = ? WHERE id = ?', sec.hashPassword(req.body.password), u.id);
  return 'تم تغيير كلمة المرور';
}, '/admin/account'));

module.exports = router;
