'use strict';
// ربط برنامج إدارة المكتب: واجهة قراءة فقط يسحب منها البرنامج الحجوزات وبيانات العملاء ومستنداتهم.
// - المصادقة بمفتاح يصدره المدير من لوحة الإدارة (يُعرض مرة واحدة ويُحفظ مجزّأً)، ويمكن إلغاؤه في أي وقت.
// - البرنامج يسحب «ما تغيّر منذ آخر رقم تسلسل» فلا يفوته شيء إن كان جهاز المكتب مغلقًا.
// - لا تُعرض الحجوزات المؤقتة التي لم يكتمل دفعها.
const { get, all, run, audit } = require('./db');
const S = require('./settings');
const A = require('./availability');
const B = require('./bookings');
const V = require('./validate');
const time = require('./time');
const { randomToken, sha256 } = require('./security');

const API_VERSION = 1;
const APP_STATUS = {
  waitlist: 'pending',
  pending_payment: 'pending',
  confirmed: 'confirmed',
  in_progress: 'confirmed',
  completed: 'done',
  unreachable: 'no_show',
  cancelled: 'cancelled',
};
// الحجز يظهر للبرنامج إذا تأكد مرة واحدة على الأقل، أو كان في قائمة انتظار المجانية
const VISIBLE_SQL = "(b.confirmed_at IS NOT NULL OR b.status = 'waitlist')";

// ---------- المفاتيح ----------
function createToken(name, userId) {
  const token = `lo_${randomToken(32)}`;
  const r = run(
    'INSERT INTO integration_tokens (name, token_hash, hint, created_by, created_at) VALUES (?, ?, ?, ?, ?)',
    String(name || 'برنامج إدارة المكتب').trim().slice(0, 80) || 'برنامج إدارة المكتب',
    sha256(token),
    `${token.slice(0, 6)}…${token.slice(-4)}`,
    userId ?? null,
    Date.now(),
  );
  audit(null, userId, 'integration_token_created', { id: Number(r.lastInsertRowid) });
  return { id: Number(r.lastInsertRowid), token };
}
function listTokens() {
  return all('SELECT id, name, hint, created_at, last_used_at, last_ip, revoked_at FROM integration_tokens ORDER BY id DESC');
}
function revokeToken(id, userId) {
  run('UPDATE integration_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL', Date.now(), id);
  audit(null, userId, 'integration_token_revoked', { id });
}
function authenticate(req) {
  const h = String(req.get('authorization') || '');
  const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token || token.length > 200) return null;
  const t = get('SELECT * FROM integration_tokens WHERE token_hash = ? AND revoked_at IS NULL', sha256(token));
  if (!t) return null;
  if (!t.last_used_at || Date.now() - t.last_used_at > 30000) {
    run('UPDATE integration_tokens SET last_used_at = ?, last_ip = ? WHERE id = ?', Date.now(), String(req.ip || '').slice(0, 60), t.id);
  }
  return t;
}

// ---------- شكل الحجز للبرنامج ----------
function schedule(b, s) {
  if (b.kind === 'free') {
    const w = A.periodWindow(b.free_date, b.free_period, s);
    return {
      date: b.free_date,
      time: w.startHM,
      durationMin: w.endMin - w.startMin,
      period: b.free_period,
      periodLabel: A.PERIOD_NAME[b.free_period],
      windowLabel: w.label,
    };
  }
  if (!b.start_at) return null;
  return {
    date: time.dateStr(b.start_at),
    time: time.minToHM(time.minutesOfDay(b.start_at)),
    durationMin: Math.round((b.end_at - b.start_at) / 60000),
    period: null,
    periodLabel: null,
    windowLabel: `${time.fmtTime(b.start_at)} – ${time.fmtTime(b.end_at)}`,
  };
}

function bookingView(b, base, s = S.getAll()) {
  const p = b.kind === 'paid' ? B.latestPayment(b.id) : null;
  const op = b.kind === 'paid' ? B.opinion(b.id) : null;
  const fu = b.kind === 'paid' ? B.followup(b.id) : null;
  const paidStates = ['paid', 'refund_pending', 'partially_refunded', 'refunded'];
  const local = `0${String(b.client_phone).slice(3)}`;
  const paid = b.kind === 'paid';
  const comp = B.isComp(b);
  const inPerson = paid && b.attendance === 'in_person';
  return {
    id: String(b.id),
    ref: b.ref,
    seq: b.sync_seq,
    kind: b.kind,
    title: b.kind === 'free' ? `استشارة هاتفية مجانية — ${b.ref}`
      : comp ? `استشارة شاملة${inPerson ? ' (حضوري)' : ''} — ${b.ref}`
        : `${b.mode === 'instant' ? 'استشارة موسعة فورية' : 'استشارة موسعة'} — ${b.ref}`,
    // phone: المجانية، video: مكالمة مرئية، in_person: حضوري في مقر المكتب (الشاملة فقط)
    method: b.kind === 'free' ? 'phone' : inPerson ? 'in_person' : 'video',
    // الباقة: free | extended (الموسعة 300) | comprehensive (الشاملة 900)
    package: paid ? (b.package || 'extended') : 'free',
    packageLabel: paid ? B.pkgName(b) : 'الاستشارة المجانية',
    attendance: paid ? (b.attendance || 'video') : 'phone',
    status: b.status,
    statusLabel: B.STATUS_LABEL[b.status],
    appStatus: APP_STATUS[b.status] || 'pending',
    cancelReason: b.cancel_reason ? B.CANCEL_REASONS[b.cancel_reason] || b.cancel_reason : null,
    client: {
      name: b.client_name,
      phone: `+${b.client_phone}`,
      phoneLocal: local,
      email: b.client_email || null,
      city: b.client_city || null,
      idType: b.client_id_type || null,
      idTypeLabel: b.client_id_type ? V.ID_TYPES[b.client_id_type] : null,
      idNumber: B.clientIdNumber(b),
    },
    category: b.category,
    description: b.description,
    otherParty: b.other_party || null,
    schedule: schedule(b, s),
    fee:
      b.kind === 'free'
        ? { mode: 'free', amountHalalas: 0, paid: false, refundedHalalas: 0, paidAt: null, method: null }
        : {
            mode: 'paid',
            amountHalalas: b.total_halalas,
            paid: !!(p && paidStates.includes(p.status)),
            refundedHalalas: p?.refunded_halalas || 0,
            paidAt: p?.paid_at ? new Date(p.paid_at).toISOString() : null,
            method: p?.method || null,
          },
    team: b.kind === 'paid' ? B.members(b.id).map((m) => ({ name: m.name, email: m.email, lead: !!m.is_lead })) : [],
    adminUrl: `${base}/admin/bookings/${b.id}`,
    conflictStatus: b.conflict_status,
    callAttempts: b.call_attempts,
    opinion: op ? { deliveredAt: op.delivered_at ? new Date(op.delivered_at).toISOString() : null, summary: op.summary || null } : null,
    followup: fu ? { question: fu.question, askedAt: new Date(fu.asked_at).toISOString(), answer: fu.answer || null } : null,
    // جميع أسئلة المتابعة (الشاملة تسمح بعدة استفسارات خلال مدة المتابعة)
    followups: paid ? B.followups(b.id).map((f) => ({
      question: f.question,
      askedAt: new Date(f.asked_at).toISOString(),
      answer: f.answer || null,
      answeredAt: f.answered_at ? new Date(f.answered_at).toISOString() : null,
    })) : [],
    documents: all('SELECT id, kind, original_name, mime, size, sha256, created_at FROM documents WHERE booking_id = ? ORDER BY id', b.id).map((d) => ({
      id: String(d.id),
      kind: d.kind,
      name: d.original_name,
      mime: d.mime,
      size: d.size,
      sha256: d.sha256,
      createdAt: new Date(d.created_at).toISOString(),
      url: `${base}/api/integration/v1/documents/${d.id}`,
    })),
    createdAt: new Date(b.created_at).toISOString(),
    confirmedAt: b.confirmed_at ? new Date(b.confirmed_at).toISOString() : null,
    updatedAt: new Date(b.updated_at).toISOString(),
  };
}

/** التغييرات منذ رقم تسلسل معيّن */
function changes(since, limit, base) {
  const s = S.getAll();
  const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const rows = all(`SELECT b.* FROM bookings b WHERE b.sync_seq > ? AND ${VISIBLE_SQL} ORDER BY b.sync_seq LIMIT ?`, Math.max(0, Number(since) || 0), n);
  const head = get('SELECT seq FROM sync_counter WHERE id = 1').seq;
  const hasMore = rows.length === n;
  // إن لم يبقَ شيء يُتقدَّم إلى آخر تسلسل؛ الحجز المؤقت الذي يتأكد لاحقًا يأخذ رقمًا أحدث فلا يفوت
  const cursor = hasMore ? rows[rows.length - 1].sync_seq : Math.max(Number(since) || 0, head);
  return { apiVersion: API_VERSION, cursor, hasMore, bookings: rows.map((b) => bookingView(b, base, s)) };
}

function documentFor(id) {
  return get(`SELECT d.* FROM documents d JOIN bookings b ON b.id = d.booking_id WHERE d.id = ? AND ${VISIBLE_SQL}`, id) || null;
}

module.exports = { API_VERSION, APP_STATUS, createToken, listTokens, revokeToken, authenticate, bookingView, changes, documentFor };
