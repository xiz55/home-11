'use strict';
const { get, all, run, tx, audit } = require('./db');
const S = require('./settings');
const A = require('./availability');
const time = require('./time');
const crypto = require('node:crypto');
const config = require('./config');
const { randomToken, sha256, encrypt, decrypt } = require('./security');
const files = require('./files');
const { userError } = files;

const STATUS_LABEL = {
  waitlist: 'قائمة الانتظار',
  pending_payment: 'بانتظار الدفع',
  confirmed: 'مؤكد',
  in_progress: 'جارٍ',
  completed: 'مكتمل',
  cancelled: 'ملغى',
  unreachable: 'تعذر الاتصال',
};
const CANCEL_REASONS = {
  client_cancelled: 'ألغاه العميل',
  client_cancelled_before_payment: 'ألغاه العميل قبل إتمام الدفع',
  payment_timeout: 'انتهت مهلة الدفع دون إتمامه',
  payment_init_failed: 'تعذر بدء عملية الدفع',
  upgraded_to_paid: 'تمت الترقية إلى استشارة موسعة مدفوعة',
  slot_unavailable_after_payment: 'الموعد لم يعد متاحًا عند اكتمال الدفع',
  conflict_of_interest: 'تعارض مصالح',
  office_cancelled: 'ألغاه المكتب',
  service_unavailable: 'تعذر تقديم الخدمة',
  client_request: 'بناءً على طلب العميل',
};
const PAYMENT_STATUS_LABEL = {
  initiated: 'بانتظار الدفع',
  paid: 'مدفوع',
  failed: 'فشل',
  expired: 'منتهي',
  cancelled: 'ملغى',
  refund_pending: 'جارٍ الاسترداد',
  refunded: 'مسترد',
  partially_refunded: 'مسترد جزئيًا',
};
const ACTIVE_FREE = ['confirmed', 'in_progress', 'waitlist'];

// ---------- أدوات ----------
function newAccess() {
  const token = randomToken(32);
  return { token, hash: sha256(token), enc: encrypt(token) };
}
// ---------- الهوية: تُخزَّن مشفّرة، مع بصمة HMAC للبحث ومراجعة التعارض ----------
const idKey = crypto.createHash('sha256').update(config.APP_SECRET + ':client-id').digest();
function idHash(type, number) {
  return crypto.createHmac('sha256', idKey).update(`${type}:${number}`).digest('hex');
}
function idColumns(client) {
  if (!client.idNumber) return { type: null, enc: null, hash: null, last4: null };
  return { type: client.idType, enc: encrypt(client.idNumber), hash: idHash(client.idType, client.idNumber), last4: client.idNumber.slice(-4) };
}
function clientIdNumber(b) {
  try {
    return b.client_id_enc ? decrypt(b.client_id_enc) : null;
  } catch {
    return null;
  }
}
function clientDocCount(bookingId) {
  return get("SELECT COUNT(*) c FROM documents WHERE booking_id = ? AND kind = 'client'", bookingId).c;
}

function byToken(token) {
  if (typeof token !== 'string' || token.length < 30 || token.length > 100) return null;
  return get('SELECT * FROM bookings WHERE access_hash = ?', sha256(token)) || null;
}
function byId(id) {
  return get('SELECT * FROM bookings WHERE id = ?', id) || null;
}
function accessToken(b) {
  try {
    return b.access_enc ? decrypt(b.access_enc) : null;
  } catch {
    return null;
  }
}
function bookingLink(b, base = S.siteUrl()) {
  const t = accessToken(b);
  return t ? `${base}/b/${t}` : null;
}
function update(id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  run(`UPDATE bookings SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...keys.map((k) => fields[k]), Date.now(), id);
}
function setRef(id, kind, pkg) {
  const ref = `${kind === 'free' ? 'F' : S.pkgOf(pkg).refPrefix}-${String(id).padStart(6, '0')}`;
  run('UPDATE bookings SET ref = ? WHERE id = ?', ref, id);
  return ref;
}
function members(bookingId) {
  return all(
    'SELECT u.id, u.name, u.title, u.phone, u.email, u.active, u.is_consultant, u.free_morning, u.free_evening, m.is_lead FROM booking_members m JOIN users u ON u.id = m.user_id WHERE m.booking_id = ? ORDER BY m.is_lead DESC, u.name',
    bookingId,
  );
}
function latestPayment(bookingId) {
  return get('SELECT * FROM payments WHERE booking_id = ? ORDER BY id DESC LIMIT 1', bookingId) || null;
}
function nextQueueSeq(date, period) {
  return get("SELECT COALESCE(MAX(queue_seq), 0) m FROM bookings WHERE kind = 'free' AND free_date = ? AND free_period = ?", date, period).m + 1;
}

// ===================== المجانية =====================

function createFreeBooking({ client, date, period, waitlist }, validatedFiles = []) {
  const s = S.getAll();
  if (!time.isValidDate(date) || !A.PERIODS.includes(period)) throw userError('اختر اليوم والفترة');
  return tx(() => {
    const nowMs = time.now();
    const dup = get(
      "SELECT id FROM bookings WHERE kind = 'free' AND client_phone = ? AND status IN ('confirmed','in_progress','waitlist') AND free_date >= ?",
      client.phone,
      time.dateStr(nowMs),
    );
    if (dup) {
      throw userError('لديك حجز مجاني قائم بهذا الرقم. يمكنك متابعته أو إلغاؤه من رابط الحجز الخاص بك.', 'duplicate');
    }
    const st = A.freePeriodStatus(date, period, s, nowMs);
    let status = 'confirmed';
    if (!st.bookable) {
      if (waitlist && st.reason === 'full' && s.free_waitlist_enabled) {
        status = 'waitlist';
      } else {
        const e = userError(st.reason === 'full' ? 'هذه الفترة مكتملة.' : 'هذه الفترة غير متاحة للحجز.', 'period_unavailable');
        e.extra = {
          nearest: publicPeriod(A.nearestFree(date, period, s, nowMs)),
          waitlistAllowed: st.reason === 'full' && !!s.free_waitlist_enabled,
        };
        throw e;
      }
    }
    const acc = newAccess();
    const idc = idColumns(client);
    const r = run(
      `INSERT INTO bookings (kind, status, access_hash, access_enc, client_name, client_phone, client_email, client_city,
        client_id_type, client_id_enc, client_id_hash, client_id_last4, category, description, other_party,
        free_date, free_period, queue_seq, consent_at, policy_version, confirmed_at, created_at, updated_at)
       VALUES ('free', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      status, acc.hash, acc.enc, client.name, client.phone, client.email, client.city,
      idc.type, idc.enc, idc.hash, idc.last4, client.category, client.description, client.otherParty,
      date, period, status === 'confirmed' ? nextQueueSeq(date, period) : null, nowMs, s.policy_version,
      status === 'confirmed' ? nowMs : null, nowMs, nowMs,
    );
    const id = Number(r.lastInsertRowid);
    const ref = setRef(id, 'free');
    files.storeFiles(id, validatedFiles);
    audit(id, null, status === 'waitlist' ? 'free_waitlisted' : 'free_booked', { date, period });
    return { id, ref, token: acc.token, status };
  });
}

function publicPeriod(st) {
  if (!st) return null;
  return {
    date: st.date,
    period: st.period,
    dateLabel: time.fmtDate(st.date),
    dayLabel: time.relativeDayLabel(st.date),
    periodLabel: A.PERIOD_LABEL[st.period],
    window: st.label,
  };
}

/** ترقية قائمة الانتظار تلقائيًا عند توفر مقعد فعلي في الفترة */
function promoteWaitlist(date, period) {
  const promoted = [];
  tx(() => {
    const s = S.getAll();
    for (let guard = 0; guard < 100; guard++) {
      const st = A.freePeriodStatus(date, period, s);
      if (!st.bookable) break;
      const w = get(
        "SELECT id FROM bookings WHERE kind = 'free' AND free_date = ? AND free_period = ? AND status = 'waitlist' ORDER BY created_at, id LIMIT 1",
        date,
        period,
      );
      if (!w) break;
      update(w.id, { status: 'confirmed', queue_seq: nextQueueSeq(date, period), confirmed_at: time.now() });
      audit(w.id, null, 'waitlist_promoted', null);
      promoted.push(w.id);
    }
  });
  return promoted;
}

const ATTEMPT_OUTCOMES = {
  no_answer: 'لم يتم الرد',
  reached: 'تم الوصول — جارٍ',
  completed: 'تمت الاستشارة',
  wrong_number: 'الرقم غير صحيح',
};

/** تسجيل محاولة اتصال بعميل الاستشارة المجانية وتحديث الترتيب الفعلي */
function recordCallAttempt(bookingId, userId, outcome, note) {
  if (!ATTEMPT_OUTCOMES[outcome]) throw userError('نتيجة غير معروفة');
  return tx(() => {
    const b = byId(bookingId);
    if (!b || b.kind !== 'free') throw userError('الحجز غير موجود');
    if (!['confirmed', 'in_progress', 'unreachable'].includes(b.status)) throw userError('لا يمكن تسجيل اتصال لهذا الحجز في حالته الحالية');
    const s = S.getAll();
    const nowMs = time.now();
    run(
      'INSERT INTO call_attempts (booking_id, user_id, outcome, note, created_at) VALUES (?, ?, ?, ?, ?)',
      b.id, userId, outcome, note ? String(note).slice(0, 500) : null, nowMs,
    );
    const fields = { last_attempt_at: nowMs };
    if (outcome === 'no_answer') {
      const attempts = b.call_attempts + 1;
      fields.call_attempts = attempts;
      if (attempts >= s.free_max_attempts) {
        fields.status = 'unreachable';
      } else {
        fields.status = 'confirmed';
        fields.queue_seq = nextQueueSeq(b.free_date, b.free_period); // يعود إلى آخر الترتيب لإعادة المحاولة
      }
    } else if (outcome === 'wrong_number') {
      fields.status = 'unreachable';
      fields.call_attempts = b.call_attempts + 1;
    } else if (outcome === 'reached') {
      fields.status = 'in_progress';
      fields.started_at = nowMs;
    } else if (outcome === 'completed') {
      fields.status = 'completed';
      fields.completed_at = nowMs;
      if (!b.started_at) fields.started_at = nowMs;
    }
    update(b.id, fields);
    audit(b.id, userId, 'call_attempt', { outcome, note: note || undefined });
    return fields.status || b.status;
  });
}

// ===================== المدفوعة =====================

function createPaidBooking({ client, mode, start, upgradeToken, pkg = 'extended', attendance = 'video' }, validatedFiles = []) {
  const s = S.getAll();
  const rd = S.readiness();
  if (!S.PACKAGES[pkg]) throw userError('نوع الاستشارة غير معروف');
  const comp = pkg === 'comprehensive';
  if (!rd.paidOpen) throw userError('الحجز الإلكتروني للاستشارة الموسعة غير متاح حاليًا.', 'paid_unavailable');
  if (comp && !rd.compOpen) throw userError('حجز الاستشارة الشاملة غير متاح حاليًا.', 'paid_unavailable');
  if (comp && !S.ATTENDANCE[attendance]) throw userError('اختر طريقة الاستشارة: حضوريًا في المكتب أو مكالمة مرئية', 'attendance_required');
  const att = comp ? attendance : 'video';
  const price = S.priceBreakdown(s, pkg);
  return tx(() => {
    const nowMs = time.now();
    let startMs;
    let endMs;
    let leadId;
    // الاستشارة الفورية للموسعة فقط؛ الشاملة بموعد محدد اليوم أو غدًا
    const m = mode === 'instant' && !comp ? 'instant' : 'scheduled';
    if (m === 'instant') {
      const inst = A.instantStatus(s, nowMs);
      if (!inst.available) {
        const e = userError('لا يوجد مختص متاح للاستشارة الفورية الآن.', 'instant_unavailable');
        const ea = A.earliestPaidSlot(s, nowMs);
        e.extra = { earliest: ea ? { start: ea.startMs, label: time.fmtDateTime(ea.startMs) } : null };
        throw e;
      }
      leadId = A.pickLead(inst.consultants.map((u) => u.id), nowMs);
      startMs = nowMs;
      endMs = inst.blockEnd; // الحجز المؤقت يغطي مدة الدفع + مدة الاستشارة
    } else {
      startMs = Number(start);
      if (!Number.isSafeInteger(startMs)) throw userError('اختر الموعد');
      const slot = A.paidSlotsForDate(time.dateStr(startMs), s, nowMs, pkg).find((x) => x.startMs === startMs);
      if (!slot) {
        const e = userError('الموعد المختار لم يعد متاحًا، اختر موعدًا آخر.', 'slot_taken');
        const ea = A.earliestPaidSlot(s, nowMs, pkg);
        e.extra = { earliest: ea ? { start: ea.startMs, label: time.fmtDateTime(ea.startMs) } : null };
        throw e;
      }
      leadId = A.pickLead(slot.userIds, nowMs);
      endMs = slot.endMs;
    }
    let upgradedFrom = null;
    let idc = idColumns(client);
    if (upgradeToken) {
      const fb = byToken(upgradeToken);
      if (fb && fb.kind === 'free' && ['confirmed', 'waitlist'].includes(fb.status)) {
        upgradedFrom = fb.id;
        // عند الترقية دون إدخال الهوية مجددًا: تُستخدم الهوية المسجلة في الحجز المجاني
        if (!idc.enc && fb.client_id_enc) idc = { type: fb.client_id_type, enc: fb.client_id_enc, hash: fb.client_id_hash, last4: fb.client_id_last4 };
      }
    }
    if (!idc.enc) throw userError('رقم الهوية الوطنية أو الإقامة أو جواز السفر مطلوب');
    const acc = newAccess();
    const holdExp = nowMs + s.hold_minutes * 60000;
    const r = run(
      `INSERT INTO bookings (kind, status, access_hash, access_enc, client_name, client_phone, client_email, client_city,
        client_id_type, client_id_enc, client_id_hash, client_id_last4, category, description, other_party,
        mode, start_at, end_at, hold_expires_at, price_halalas, vat_halalas, total_halalas, vat_rate, opinion_days, upgraded_from_id,
        meeting_provider, consent_at, policy_version, created_at, updated_at, package, attendance)
       VALUES ('paid', 'pending_payment', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      acc.hash, acc.enc, client.name, client.phone, client.email, client.city,
      idc.type, idc.enc, idc.hash, idc.last4, client.category, client.description, client.otherParty,
      m, startMs, endMs, holdExp, price.subtotal, price.vat, price.total, price.vatRate, s.opinion_business_days, upgradedFrom,
      // الحضوري لا يحتاج غرفة اجتماع مرئي
      att === 'in_person' ? null : s.meeting_provider || null, nowMs, s.policy_version, nowMs, nowMs, pkg, att,
    );
    const id = Number(r.lastInsertRowid);
    const ref = setRef(id, 'paid', pkg);
    run('INSERT INTO booking_members (booking_id, user_id, is_lead) VALUES (?, ?, 1)', id, leadId);
    const pr = run(
      `INSERT INTO payments (booking_id, provider, live, amount_halalas, vat_halalas, currency, status, created_at, updated_at)
       VALUES (?, 'moyasar', ?, ?, ?, 'SAR', 'initiated', ?, ?)`,
      id, rd.mode === 'live' ? 1 : 0, price.total, price.vat, nowMs, nowMs,
    );
    files.storeFiles(id, validatedFiles);
    audit(id, null, 'paid_hold_created', { mode: m, start: startMs, holdUntil: holdExp, package: pkg, attendance: att });
    return { id, ref, token: acc.token, paymentId: Number(pr.lastInsertRowid), holdExp };
  });
}

/**
 * يُستدعى فقط بعد تحقق الخادم من الدفع لدى مزوّد الدفع مباشرة.
 * عملية آمنة للتكرار: الإشعارات المكررة لا تنشئ حجوزات أو تأكيدات مكررة.
 */
function applyPaymentSuccess(paymentId, v) {
  return tx(() => {
    const p = get('SELECT * FROM payments WHERE id = ?', paymentId);
    if (!p) return { result: 'unknown_payment' };
    if (['paid', 'refund_pending', 'refunded', 'partially_refunded'].includes(p.status)) {
      return { result: 'already_processed', bookingId: p.booking_id };
    }
    const nowMs = time.now();
    if (v.amount !== p.amount_halalas || String(v.currency || '').toUpperCase() !== p.currency) {
      run("UPDATE payments SET failure_reason = 'amount_mismatch', updated_at = ? WHERE id = ?", nowMs, p.id);
      update(p.booking_id, { needs_attention: 'مبلغ الدفع لدى المزوّد لا يطابق المبلغ المطلوب — راجع العملية' });
      audit(p.booking_id, null, 'payment_amount_mismatch', { expected: p.amount_halalas, got: v.amount, currency: v.currency });
      return { result: 'amount_mismatch', bookingId: p.booking_id };
    }
    run(
      "UPDATE payments SET status = 'paid', provider_payment_id = COALESCE(?, provider_payment_id), method = COALESCE(?, method), paid_at = ?, failure_reason = NULL, updated_at = ? WHERE id = ?",
      v.providerPaymentId || null, v.method || null, nowMs, nowMs, p.id,
    );
    const b = byId(p.booking_id);
    const s = S.getAll();
    const recoverable =
      b.status === 'pending_payment' || (b.status === 'cancelled' && ['payment_timeout', 'payment_init_failed'].includes(b.cancel_reason));
    if (!recoverable) {
      update(b.id, { needs_attention: 'تم استلام دفع لحجز ملغى — يلزم الاسترداد أو إعادة التفعيل بموعد جديد' });
      audit(b.id, null, 'payment_for_cancelled_booking', { paymentId: p.id });
      return { result: 'paid_but_cancelled', bookingId: b.id };
    }
    const team = members(b.id);
    let startMs = b.start_at;
    let endMs = b.end_at;
    if (b.mode === 'instant') {
      startMs = nowMs;
      endMs = nowMs + s.paid_duration_min * 60000;
    }
    const ok =
      team.length > 0 &&
      startMs >= nowMs - 60000 &&
      team.every((u) => A.userCanTake(u, startMs, endMs, s, { excludeId: b.id, nowMs, checkSchedule: false }));
    if (!ok) {
      update(b.id, {
        status: 'cancelled',
        cancel_reason: 'slot_unavailable_after_payment',
        cancelled_at: nowMs,
        hold_expires_at: null,
        needs_attention: 'دفع ناجح والموعد لم يعد متاحًا — حدّد موعدًا بديلًا بالاتفاق مع العميل أو استرد المبلغ',
      });
      audit(b.id, null, 'paid_slot_unavailable', { paymentId: p.id });
      return { result: 'paid_slot_unavailable', bookingId: b.id };
    }
    update(b.id, {
      status: 'confirmed',
      start_at: startMs,
      end_at: endMs,
      hold_expires_at: null,
      confirmed_at: nowMs,
      cancel_reason: null,
      cancelled_at: null,
      opinion_due_date: A.addBusinessDays(time.dateStr(startMs), b.opinion_days ?? s.opinion_business_days, s),
    });
    audit(b.id, null, 'paid_confirmed', { paymentId: p.id, method: v.method });
    let cancelledFree = null;
    if (b.upgraded_from_id) {
      const fb = byId(b.upgraded_from_id);
      if (fb && ['confirmed', 'waitlist'].includes(fb.status)) {
        update(fb.id, { status: 'cancelled', cancel_reason: 'upgraded_to_paid', cancelled_at: nowMs, upgraded_to_id: b.id });
        files.copyDocuments(fb.id, b.id);
        audit(fb.id, null, 'free_cancelled_after_upgrade', { paidBookingId: b.id });
        cancelledFree = fb;
      }
    }
    return { result: 'confirmed', bookingId: b.id, cancelledFree };
  });
}

function afterFreeSeatReleased(fb) {
  if (fb && fb.status === 'confirmed') return promoteWaitlist(fb.free_date, fb.free_period);
  return [];
}

/** إلغاء من قِبل العميل عبر رابطه الخاص */
function cancelByClient(b) {
  return tx(() => {
    const cur = byId(b.id);
    const nowMs = time.now();
    if (cur.kind === 'free') {
      if (!['confirmed', 'waitlist'].includes(cur.status)) throw userError('لا يمكن إلغاء هذا الحجز في حالته الحالية');
      update(cur.id, { status: 'cancelled', cancel_reason: 'client_cancelled', cancelled_at: nowMs });
      audit(cur.id, null, 'client_cancelled', null);
      return { kind: 'free', released: cur };
    }
    if (cur.status === 'pending_payment') {
      update(cur.id, { status: 'cancelled', cancel_reason: 'client_cancelled_before_payment', cancelled_at: nowMs, hold_expires_at: null });
      run("UPDATE payments SET status = 'cancelled', updated_at = ? WHERE booking_id = ? AND status = 'initiated'", nowMs, cur.id);
      audit(cur.id, null, 'client_cancelled_before_payment', null);
      return { kind: 'paid_pending' };
    }
    if (cur.status === 'confirmed') {
      if (cur.cancel_requested_at) return { kind: 'already_requested' };
      update(cur.id, { cancel_requested_at: nowMs, needs_attention: 'طلب العميل إلغاء الاستشارة — راجع سياسة الإلغاء والاسترداد' });
      audit(cur.id, null, 'client_cancel_requested', null);
      return { kind: 'paid_requested' };
    }
    throw userError('لا يمكن إلغاء هذا الحجز في حالته الحالية');
  });
}

// ===================== إجراءات الإدارة =====================

const TRANSITIONS = {
  free: {
    waitlist: ['confirmed', 'cancelled'],
    confirmed: ['in_progress', 'completed', 'unreachable', 'cancelled'],
    in_progress: ['completed', 'confirmed', 'unreachable'],
    unreachable: ['confirmed', 'completed', 'cancelled'],
    completed: [],
    cancelled: [],
  },
  paid: {
    pending_payment: ['cancelled'],
    confirmed: ['in_progress', 'completed', 'cancelled'],
    in_progress: ['completed', 'cancelled'],
    completed: [],
    cancelled: [],
  },
};

function setStatus(bookingId, status, userId, { reason } = {}) {
  const res = tx(() => {
    const b = byId(bookingId);
    if (!b) throw userError('الحجز غير موجود');
    const allowed = TRANSITIONS[b.kind][b.status] || [];
    if (!allowed.includes(status)) throw userError(`لا يمكن الانتقال من «${STATUS_LABEL[b.status]}» إلى «${STATUS_LABEL[status]}»`);
    const nowMs = time.now();
    const fields = { status };
    if (b.kind === 'free' && status === 'confirmed' && ['waitlist', 'unreachable'].includes(b.status)) {
      // نقل من الانتظار أو إعادة المحاولة: يلزم توفر مقعد فعلي
      if (b.status === 'waitlist') {
        const st = A.freePeriodStatus(b.free_date, b.free_period);
        if (!st.bookable) throw userError('الفترة مكتملة. لا يمكن تأكيد حجز يتجاوز السعة — عدّل السعة أولًا إن كان ذلك ممكنًا فعليًا.');
        fields.confirmed_at = nowMs;
      }
      fields.queue_seq = nextQueueSeq(b.free_date, b.free_period);
    }
    if (status === 'in_progress') fields.started_at = nowMs;
    if (status === 'completed') fields.completed_at = nowMs;
    if (status === 'cancelled') {
      fields.cancelled_at = nowMs;
      fields.cancel_reason = CANCEL_REASONS[reason] ? reason : 'office_cancelled';
      fields.hold_expires_at = null;
      if (b.kind === 'paid') {
        const p = latestPayment(b.id);
        if (p && ['paid', 'partially_refunded'].includes(p.status)) fields.needs_attention = 'الحجز ملغى والمبلغ مدفوع — نفّذ الاسترداد وفق السياسة';
        if (p && p.status === 'initiated') run("UPDATE payments SET status = 'cancelled', updated_at = ? WHERE id = ?", nowMs, p.id);
      }
    }
    update(b.id, fields);
    audit(b.id, userId, 'status_changed', { from: b.status, to: status, reason: fields.cancel_reason });
    return { before: b };
  });
  if (res.before.kind === 'free' && res.before.status === 'confirmed' && status === 'cancelled') afterFreeSeatReleased(res.before);
  return res;
}

function setConflict(bookingId, status, note, userId) {
  if (!['pending', 'clear', 'conflict'].includes(status)) throw userError('حالة غير صحيحة');
  update(bookingId, {
    conflict_status: status,
    conflict_note: note ? String(note).slice(0, 1000) : null,
    conflict_checked_by: userId,
    conflict_checked_at: time.now(),
  });
  audit(bookingId, userId, 'conflict_check', { status });
}

/** تعديل موعد استشارة مدفوعة (يمنع التضارب). يعيد تفعيل الحجز المدفوع الملغى بسبب عدم توفر الموعد. */
function reschedule(bookingId, startMs, userId) {
  return tx(() => {
    const b = byId(bookingId);
    if (!b || b.kind !== 'paid') throw userError('الحجز غير موجود');
    const p = latestPayment(b.id);
    const reactivate = b.status === 'cancelled' && p && p.status === 'paid';
    if (!['confirmed'].includes(b.status) && !reactivate) throw userError('لا يمكن تعديل موعد هذا الحجز');
    const s = S.getAll();
    if (!Number.isSafeInteger(startMs) || startMs < time.now()) throw userError('اختر موعدًا مستقبليًا');
    const endMs = startMs + S.pkgDuration(s, b.package) * 60000;
    const team = members(b.id);
    const busy = team.filter((u) => !A.userCanTake(u, startMs, endMs, s, { excludeId: b.id, checkSchedule: false }));
    if (busy.length) throw userError(`يتعارض الموعد مع حجوزات أو مناوبات: ${busy.map((u) => u.name).join('، ')}`);
    update(b.id, {
      start_at: startMs,
      end_at: endMs,
      status: 'confirmed',
      cancel_reason: null,
      cancelled_at: null,
      cancel_requested_at: null,
      needs_attention: null,
      mode: 'scheduled',
      confirmed_at: b.confirmed_at || time.now(),
      opinion_due_date: A.addBusinessDays(time.dateStr(startMs), b.opinion_days ?? s.opinion_business_days, s),
    });
    audit(b.id, userId, 'rescheduled', { from: b.start_at, to: startMs });
    return byId(b.id);
  });
}

function addMember(bookingId, memberId, userId) {
  return tx(() => {
    const b = byId(bookingId);
    if (!b || b.kind !== 'paid') throw userError('الحجز غير موجود');
    const u = get('SELECT * FROM users WHERE id = ? AND active = 1', memberId);
    if (!u) throw userError('العضو غير موجود');
    if (get('SELECT 1 FROM booking_members WHERE booking_id = ? AND user_id = ?', bookingId, memberId)) throw userError('العضو مضاف مسبقًا');
    if (b.start_at && ['confirmed', 'in_progress', 'pending_payment'].includes(b.status)) {
      if (!A.userCanTake(u, b.start_at, b.end_at, S.getAll(), { excludeId: b.id, checkSchedule: false })) {
        throw userError(`${u.name} لديه حجز أو مناوبة تتعارض مع موعد الاستشارة`);
      }
    }
    const hasLead = get('SELECT 1 FROM booking_members WHERE booking_id = ? AND is_lead = 1', bookingId);
    run('INSERT INTO booking_members (booking_id, user_id, is_lead) VALUES (?, ?, ?)', bookingId, memberId, hasLead ? 0 : 1);
    audit(bookingId, userId, 'member_added', { memberId, name: u.name });
  });
}
function removeMember(bookingId, memberId, userId) {
  return tx(() => {
    const count = get('SELECT COUNT(*) c FROM booking_members WHERE booking_id = ?', bookingId).c;
    if (count <= 1) throw userError('يلزم بقاء عضو واحد على الأقل في الاستشارة');
    const m = get('SELECT is_lead FROM booking_members WHERE booking_id = ? AND user_id = ?', bookingId, memberId);
    if (!m) return;
    run('DELETE FROM booking_members WHERE booking_id = ? AND user_id = ?', bookingId, memberId);
    if (m.is_lead) {
      run('UPDATE booking_members SET is_lead = 1 WHERE booking_id = ? AND user_id = (SELECT user_id FROM booking_members WHERE booking_id = ? LIMIT 1)', bookingId, bookingId);
    }
    audit(bookingId, userId, 'member_removed', { memberId });
  });
}

// ---------- الرأي المكتوب والسؤال التوضيحي ----------
function opinion(bookingId) {
  return get('SELECT * FROM opinions WHERE booking_id = ?', bookingId) || null;
}
function saveOpinion(bookingId, { summary, documentId, deliver }, userId) {
  return tx(() => {
    const b = byId(bookingId);
    if (!b || b.kind !== 'paid') throw userError('الحجز غير موجود');
    if (!['confirmed', 'in_progress', 'completed'].includes(b.status)) throw userError('لا يمكن رفع رأي مكتوب لحجز غير مؤكد');
    const cur = opinion(bookingId);
    const nowMs = time.now();
    const sum = summary != null ? String(summary).trim().slice(0, 8000) : cur?.summary ?? null;
    const doc = documentId ?? cur?.document_id ?? null;
    if (deliver && !sum && !doc) throw userError('أضف ملخصًا أو ملف الرأي المكتوب قبل التسليم');
    const deliveredAt = cur?.delivered_at || (deliver ? nowMs : null);
    run(
      `INSERT INTO opinions (booking_id, summary, document_id, delivered_at, delivered_by) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(booking_id) DO UPDATE SET summary = excluded.summary, document_id = excluded.document_id,
         delivered_at = COALESCE(opinions.delivered_at, excluded.delivered_at), delivered_by = COALESCE(opinions.delivered_by, excluded.delivered_by)`,
      bookingId, sum, doc, deliveredAt, deliver ? userId : null,
    );
    if (deliver && b.status !== 'completed') update(b.id, { status: 'completed', completed_at: nowMs });
    audit(bookingId, userId, deliver && !cur?.delivered_at ? 'opinion_delivered' : 'opinion_saved', null);
    return { newlyDelivered: !!deliver && !cur?.delivered_at };
  });
}
/** آخر استفسار (للتوافق مع العرض المختصر) */
function followup(bookingId) {
  return get('SELECT * FROM followups WHERE booking_id = ? ORDER BY id DESC LIMIT 1', bookingId) || null;
}
function followups(bookingId) {
  return all('SELECT * FROM followups WHERE booking_id = ? ORDER BY id', bookingId);
}
/** اسم الباقة وطريقة الاستشارة للحجز المدفوع */
function pkgName(b) {
  return b.kind === 'free' ? 'الاستشارة الهاتفية المجانية' : S.pkgOf(b.package).name;
}
function isComp(b) {
  return b.kind === 'paid' && b.package === 'comprehensive';
}
function followupWindow(b, s = S.getAll()) {
  if (isComp(b)) {
    // الشاملة: متابعة واستفسارات لعدة أيام بعد الاستشارة، سؤال واحد بانتظار الرد في كل مرة
    if (!['confirmed', 'in_progress', 'completed'].includes(b.status) || !b.start_at || time.now() < b.start_at) return { open: false, reason: 'not_started', multi: true };
    const closesAt = b.end_at + s.comp_followup_days * 86400000;
    if (time.now() > closesAt) return { open: false, reason: 'expired', closesAt, multi: true };
    const list = followups(b.id);
    if (list.some((f) => !f.answer)) return { open: false, reason: 'pending', closesAt, multi: true };
    if (list.length >= s.comp_max_followups) return { open: false, reason: 'limit', closesAt, multi: true };
    return { open: true, closesAt, multi: true };
  }
  const op = opinion(b.id);
  if (!op?.delivered_at) return { open: false, reason: 'not_delivered' };
  const closesAt = op.delivered_at + s.followup_hours * 3600000;
  if (followup(b.id)) return { open: false, reason: 'used', closesAt };
  if (time.now() > closesAt) return { open: false, reason: 'expired', closesAt };
  return { open: true, closesAt };
}
function askFollowup(b, question) {
  const q = String(question || '').trim();
  if (q.length < 10) throw userError('اكتب سؤالك التوضيحي (10 أحرف على الأقل)');
  if (q.length > 1500) throw userError('السؤال طويل جدًا (الحد 1500 حرف)');
  return tx(() => {
    const w = followupWindow(byId(b.id));
    if (!w.open) {
      throw userError({
        used: 'تم إرسال السؤال التوضيحي مسبقًا',
        pending: 'سؤالك السابق بانتظار الرد، ويمكنك إرسال سؤال جديد بعد الرد عليه',
        limit: 'بلغت الحد الأقصى لعدد الاستفسارات في مدة المتابعة',
        not_started: 'تبدأ المتابعة بعد موعد الاستشارة',
        not_delivered: 'يُتاح السؤال التوضيحي بعد تسليم الرأي المكتوب',
      }[w.reason] || 'انتهت مدة المتابعة والاستفسارات');
    }
    run('INSERT INTO followups (booking_id, question, asked_at) VALUES (?, ?, ?)', b.id, q, time.now());
    update(b.id, { needs_attention: 'سؤال توضيحي من العميل بانتظار الرد' });
    audit(b.id, null, 'followup_asked', null);
  });
}
function answerFollowup(bookingId, answer, userId) {
  const a = String(answer || '').trim();
  if (a.length < 2) throw userError('اكتب الرد');
  tx(() => {
    // الرد على أقدم سؤال لم يُرد عليه بعد
    const q = get('SELECT id FROM followups WHERE booking_id = ? AND answer IS NULL ORDER BY id LIMIT 1', bookingId);
    if (!q) throw userError('لا يوجد سؤال بانتظار الرد');
    run('UPDATE followups SET answer = ?, answered_at = ?, answered_by = ? WHERE id = ?', a.slice(0, 5000), time.now(), userId, q.id);
    const b = byId(bookingId);
    if (b.needs_attention && b.needs_attention.startsWith('سؤال توضيحي')) update(bookingId, { needs_attention: null });
    audit(bookingId, userId, 'followup_answered', null);
  });
}

/** صلاحية عضو المكتب على الحجز */
function canAccess(user, b) {
  if (!user || !b) return false;
  if (user.role === 'admin' || require('./perms').can(user, 'bookings_all')) return true;
  if (b.kind === 'paid') return !!get('SELECT 1 FROM booking_members WHERE booking_id = ? AND user_id = ?', b.id, user.id);
  return !!(b.free_period === 'morning' ? user.free_morning : user.free_evening);
}

module.exports = {
  STATUS_LABEL, CANCEL_REASONS, PAYMENT_STATUS_LABEL, ATTEMPT_OUTCOMES, ACTIVE_FREE, TRANSITIONS,
  idHash, clientIdNumber, clientDocCount,
  byToken, byId, accessToken, bookingLink, update, members, latestPayment, publicPeriod,
  createFreeBooking, promoteWaitlist, afterFreeSeatReleased, recordCallAttempt,
  createPaidBooking, applyPaymentSuccess, cancelByClient,
  setStatus, setConflict, reschedule, addMember, removeMember,
  opinion, saveOpinion, followup, followups, followupWindow, askFollowup, answerFollowup, canAccess,
  pkgName, isComp,
};
