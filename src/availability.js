'use strict';
// حساب السعة والتوافر: فترات المجانية، مواعيد المدفوعة، الاستشارة الفورية، وترتيب الانتظار.
// كل الحسابات مبنية على بيانات فعلية من قاعدة البيانات، دون أي أرقام عشوائية.
const { get, all } = require('./db');
const S = require('./settings');
const time = require('./time');

const PERIODS = ['morning', 'evening'];
const PERIOD_LABEL = { morning: 'صباحًا', evening: 'مساءً' };
const PERIOD_NAME = { morning: 'الصباحية', evening: 'المسائية' };
const HOLD_GRACE_MS = 5 * 60000; // مهلة إضافية لعمليات الدفع الجارية لحظة انتهاء الحجز المؤقت

function isHoliday(date) {
  return !!get('SELECT 1 FROM holidays WHERE date = ?', date);
}
function isWorkDay(date, s = S.getAll()) {
  return s.work_days.includes(time.dow(date)) && !isHoliday(date);
}
function onLeave(userId, date) {
  return !!get('SELECT 1 FROM time_off WHERE user_id = ? AND start_date <= ? AND end_date >= ?', userId, date, date);
}
function freeOverride(date, period) {
  return get('SELECT closed, capacity FROM free_overrides WHERE date = ? AND period = ?', date, period);
}

// ===================== الاستشارة المجانية =====================

function periodWindow(date, period, s = S.getAll()) {
  const startHM = s[`free_${period}_start`];
  const endHM = s[`free_${period}_end`];
  const startMin = time.hmToMin(startHM);
  const endMin = time.hmToMin(endHM);
  return {
    startHM, endHM, startMin, endMin,
    startMs: time.localToMs(date, startMin),
    endMs: time.localToMs(date, endMin),
    label: time.fmtRange(startMin, endMin),
  };
}

/** المستشارون المناوبون للفترة في هذا التاريخ (بعد استبعاد الإجازات) */
function freeConsultants(date, period) {
  const col = period === 'morning' ? 'free_morning' : 'free_evening';
  return all(`SELECT id, name, phone FROM users WHERE active = 1 AND is_consultant = 1 AND ${col} = 1 ORDER BY id`).filter(
    (u) => !onLeave(u.id, date),
  );
}

/** عدد الاستشارات التي يستطيع مستشار واحد تقديمها في نافذة بطول windowMin */
function perLineSlots(windowMin, s = S.getAll()) {
  const d = Number(s.free_duration_min);
  const b = Number(s.free_buffer_min);
  if (d <= 0) return 0;
  return Math.max(0, Math.floor((windowMin + b) / (d + b)));
}

function periodCounts(date, period) {
  const rows = all(
    "SELECT status, COUNT(*) c FROM bookings WHERE kind = 'free' AND free_date = ? AND free_period = ? GROUP BY status",
    date,
    period,
  );
  const c = Object.fromEntries(rows.map((r) => [r.status, r.c]));
  const n = (k) => c[k] || 0;
  return {
    booked: n('confirmed') + n('in_progress') + n('completed') + n('unreachable'), // حجوزات استهلكت مقعدًا
    pending: n('confirmed') + n('in_progress'), // لم يُنجز الاتصال بها بعد
    waiting: n('confirmed'),
    inProgress: n('in_progress'),
    waitlist: n('waitlist'),
  };
}

/** حالة فترة مجانية: هل هي مفتوحة، وكم سعتها، وهل يمكن الحجز فيها الآن */
function freePeriodStatus(date, period, s = S.getAll(), nowMs = time.now()) {
  const w = periodWindow(date, period, s);
  const res = {
    date, period, ...w, ...periodCounts(date, period),
    open: false, bookable: false, reason: null, capacity: 0, computedCapacity: 0, remaining: 0, lines: 0, perLine: 0,
  };
  const today = time.dateStr(nowMs);
  if (!s.free_enabled) return { ...res, reason: 'disabled' };
  if (date < today) return { ...res, reason: 'past' };
  if (!isWorkDay(date, s)) return { ...res, reason: 'closed_day' };
  const ov = freeOverride(date, period);
  if (ov?.closed) return { ...res, reason: 'closed_period' };
  const lines = freeConsultants(date, period).length;
  res.lines = lines;
  if (lines === 0) return { ...res, reason: 'no_consultant' };

  res.perLine = perLineSlots(w.endMin - w.startMin, s);
  const fixed = s.free_capacity_mode === 'fixed';
  let cap = lines * res.perLine;
  res.computedCapacity = cap;
  if (fixed) cap = Math.max(0, Number(s.free_fixed_capacity) || 0); // العدد الذي يحدده المكتب لكل فترة
  else if (Number.isInteger(s.free_max_per_period) && s.free_max_per_period >= 0) cap = Math.min(cap, s.free_max_per_period);
  if (ov && Number.isInteger(ov.capacity)) cap = ov.capacity;
  res.capacity = cap;
  res.open = true;

  const durMs = s.free_duration_min * 60000;
  if (nowMs >= w.endMs - durMs) return { ...res, reason: 'ended' };
  if (date > time.addDays(today, s.free_days_ahead - 1)) return { ...res, reason: 'too_far' };

  let remaining = cap - res.booked;
  if (nowMs > w.startMs && !fixed) {
    // الفترة بدأت: لا نقبل أكثر مما يمكن الاتصال به في الوقت المتبقي فعليًا
    const slotMs = (s.free_duration_min + s.free_buffer_min) * 60000;
    const left = lines * Math.max(0, Math.floor((w.endMs - nowMs + s.free_buffer_min * 60000) / slotMs));
    remaining = Math.min(remaining, left - res.pending);
  }
  res.remaining = Math.max(0, remaining);
  res.bookable = res.remaining > 0;
  if (!res.bookable) res.reason = 'full';
  return res;
}

/** الأيام المتاحة للعرض على العميل مع حالة الفترتين */
function freeDays(s = S.getAll(), nowMs = time.now()) {
  const out = [];
  const today = time.dateStr(nowMs);
  for (let i = 0; i < s.free_days_ahead; i++) {
    const date = time.addDays(today, i);
    if (!isWorkDay(date, s)) continue;
    const periods = PERIODS.map((p) => freePeriodStatus(date, p, s, nowMs));
    if (!periods.some((p) => p.open && p.reason !== 'ended')) continue;
    out.push({ date, periods });
  }
  return out;
}

/** أقرب فترة متاحة بعد فترة معيّنة (أو من الآن إن لم تُحدَّد) */
function nearestFree(afterDate, afterPeriod, s = S.getAll(), nowMs = time.now()) {
  const today = time.dateStr(nowMs);
  for (let i = 0; i < s.free_days_ahead; i++) {
    const date = time.addDays(today, i);
    if (afterDate && date < afterDate) continue;
    for (const p of PERIODS) {
      if (afterDate && date === afterDate && PERIODS.indexOf(p) <= PERIODS.indexOf(afterPeriod)) continue;
      const st = freePeriodStatus(date, p, s, nowMs);
      if (st.bookable) return st;
    }
  }
  return null;
}

/** ترتيب الانتظار الفعلي للحجز المجاني ووقت الاتصال التقديري (إن توفرت بيانات كافية) */
function queueInfo(b, s = S.getAll(), nowMs = time.now()) {
  if (b.kind !== 'free') return null;
  if (b.status === 'waitlist') {
    const ahead = get(
      `SELECT COUNT(*) c FROM bookings WHERE kind = 'free' AND free_date = ? AND free_period = ? AND status = 'waitlist'
       AND (created_at < ? OR (created_at = ? AND id < ?))`,
      b.free_date, b.free_period, b.created_at, b.created_at, b.id,
    ).c;
    return { type: 'waitlist', position: ahead + 1 };
  }
  if (b.status === 'in_progress') return { type: 'in_progress' };
  if (b.status !== 'confirmed') return null;

  const ahead = get(
    `SELECT COUNT(*) c FROM bookings WHERE kind = 'free' AND free_date = ? AND free_period = ? AND status = 'confirmed' AND queue_seq < ?`,
    b.free_date, b.free_period, b.queue_seq,
  ).c;
  const busy = get(
    "SELECT COUNT(*) c FROM bookings WHERE kind = 'free' AND free_date = ? AND free_period = ? AND status = 'in_progress'",
    b.free_date, b.free_period,
  ).c;
  const w = periodWindow(b.free_date, b.free_period, s);
  const lines = freeConsultants(b.free_date, b.free_period).length;
  let estimate = null;
  // التقدير يُعرض فقط يوم الفترة نفسه، ومع وجود مستشار مناوب، وقبل انتهاء الفترة
  if (b.free_date === time.dateStr(nowMs) && nowMs < w.endMs && lines > 0) {
    const base = Math.max(nowMs, w.startMs);
    const slotMs = (s.free_duration_min + s.free_buffer_min) * 60000;
    const waves = Math.floor((ahead + busy) / lines);
    let est = base + waves * slotMs;
    est = Math.ceil(est / (5 * 60000)) * 5 * 60000; // تقريب لأقرب 5 دقائق
    if (est <= w.endMs - s.free_duration_min * 60000) estimate = est;
  }
  return { type: 'queue', position: ahead + 1, ahead, inProgress: busy, estimate, lines };
}

// ===================== الاستشارة المدفوعة =====================

const BLOCKING_SQL = `(b.status IN ('confirmed','in_progress') OR (b.status = 'pending_payment' AND b.hold_expires_at > ?))`;

/** هل لدى العضو حجز (أو حجز مؤقت أثناء الدفع) يتداخل مع الفترة مع احتساب الفاصل؟ */
function memberBusy(userId, startMs, endMs, bufferMin, excludeId, nowMs = time.now()) {
  const buf = bufferMin * 60000;
  return !!get(
    `SELECT 1 FROM booking_members m JOIN bookings b ON b.id = m.booking_id
     WHERE m.user_id = ? AND b.id != ? AND b.kind = 'paid' AND ${BLOCKING_SQL}
     AND b.start_at < ? AND b.end_at > ? LIMIT 1`,
    userId, excludeId ?? -1, nowMs - HOLD_GRACE_MS, endMs + buf, startMs - buf,
  );
}

/** هل يتداخل الوقت مع مناوبة المستشار في الاستشارات المجانية؟ */
function freeDutyOverlap(user, startMs, endMs, s = S.getAll()) {
  const buf = s.paid_buffer_min * 60000;
  for (const date of new Set([time.dateStr(startMs), time.dateStr(endMs)])) {
    if (!isWorkDay(date, s)) continue;
    for (const p of PERIODS) {
      if (!user[`free_${p}`]) continue;
      if (freeOverride(date, p)?.closed) continue;
      const w = periodWindow(date, p, s);
      if (w.startMs < endMs + buf && w.endMs > startMs - buf) return true;
    }
  }
  return false;
}

/** فترات الدوام الرسمي بالدقائق */
function officeIntervals(s = S.getAll()) {
  return (s.paid_office_hours || [])
    .filter((h) => time.isValidHM(h.start) && time.isValidHM(h.end) && time.hmToMin(h.end) > time.hmToMin(h.start))
    .map((h) => ({ start_min: time.hmToMin(h.start), end_min: time.hmToMin(h.end) }));
}
/**
 * أوقات المستشار للاستشارة الموسعة في يوم: الدوام الرسمي، أو جدوله الخاص إن وُجد مقيّدًا بالدوام الرسمي.
 */
function userIntervals(user, date, s = S.getAll()) {
  const office = officeIntervals(s);
  const hasOwn = !!get('SELECT 1 FROM availability WHERE user_id = ? LIMIT 1', user.id);
  if (!hasOwn) return office;
  const own = all('SELECT start_min, end_min FROM availability WHERE user_id = ? AND dow = ? ORDER BY start_min', user.id, time.dow(date));
  const out = [];
  for (const a of own) {
    for (const o of office) {
      const st = Math.max(a.start_min, o.start_min);
      const en = Math.min(a.end_min, o.end_min);
      if (en > st) out.push({ start_min: st, end_min: en });
    }
  }
  return out.sort((x, y) => x.start_min - y.start_min);
}

function worksAt(user, startMs, endMs, s = S.getAll()) {
  const date = time.dateStr(startMs);
  if (time.dateStr(endMs - 1) !== date) return false;
  if (!isWorkDay(date, s) || onLeave(user.id, date)) return false;
  const sm = time.minutesOfDay(startMs);
  const em = sm + Math.round((endMs - startMs) / 60000);
  return userIntervals(user, date, s).some((r) => r.start_min <= sm && r.end_min >= em);
}

function userCanTake(user, startMs, endMs, s = S.getAll(), { excludeId = null, nowMs = time.now(), checkSchedule = true } = {}) {
  if (!user || !user.active || !user.is_consultant) return false;
  if (checkSchedule && !worksAt(user, startMs, endMs, s)) return false;
  if (s.free_duty_blocks_paid && freeDutyOverlap(user, startMs, endMs, s)) return false;
  if (memberBusy(user.id, startMs, endMs, s.paid_buffer_min, excludeId, nowMs)) return false;
  return true;
}

function paidConsultants() {
  return all('SELECT * FROM users WHERE active = 1 AND is_consultant = 1 AND accepts_paid = 1 ORDER BY id');
}

/** المواعيد المتاحة فعليًا في يوم معيّن للباقة: [{startMs, endMs, userIds}] */
function paidSlotsForDate(date, s = S.getAll(), nowMs = time.now(), pkg = 'extended') {
  const today = time.dateStr(nowMs);
  if (date < today || date > time.addDays(today, S.pkgDaysAhead(s, pkg))) return [];
  if (!isWorkDay(date, s)) return [];
  const dur = S.pkgDuration(s, pkg);
  const durMs = dur * 60000;
  const minStart = nowMs + s.paid_min_notice_min * 60000;
  const users = paidConsultants().filter((u) => !onLeave(u.id, date));
  const byStart = new Map();
  for (const u of users) {
    const rules = userIntervals(u, date, s);
    for (const r of rules) {
      for (let m = r.start_min; m + dur <= r.end_min; m += s.paid_slot_step_min) {
        const startMs = time.localToMs(date, m);
        if (startMs < minStart) continue;
        if (!userCanTake(u, startMs, startMs + durMs, s, { nowMs, checkSchedule: false })) continue;
        if (!byStart.has(startMs)) byStart.set(startMs, []);
        byStart.get(startMs).push(u.id);
      }
    }
  }
  return [...byStart.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([startMs, userIds]) => ({ startMs, endMs: startMs + durMs, userIds }));
}

function paidDays(s = S.getAll(), nowMs = time.now(), pkg = 'extended') {
  const out = [];
  const today = time.dateStr(nowMs);
  for (let i = 0; i <= S.pkgDaysAhead(s, pkg); i++) {
    const date = time.addDays(today, i);
    const slots = paidSlotsForDate(date, s, nowMs, pkg);
    if (slots.length) out.push({ date, count: slots.length, first: slots[0].startMs });
  }
  return out;
}

function earliestPaidSlot(s = S.getAll(), nowMs = time.now(), pkg = 'extended') {
  const today = time.dateStr(nowMs);
  for (let i = 0; i <= S.pkgDaysAhead(s, pkg); i++) {
    const slots = paidSlotsForDate(time.addDays(today, i), s, nowMs, pkg);
    if (slots.length) return slots[0];
  }
  return null;
}

/** اختيار المستشار الأقل انشغالًا من بين المتاحين */
function pickLead(userIds, nowMs = time.now()) {
  let best = null;
  for (const id of userIds) {
    const load = get(
      `SELECT COUNT(*) c FROM booking_members m JOIN bookings b ON b.id = m.booking_id
       WHERE m.user_id = ? AND b.status IN ('confirmed','in_progress') AND b.start_at >= ?`,
      id, nowMs,
    ).c;
    if (!best || load < best.load) best = { id, load };
  }
  return best?.id ?? null;
}

/**
 * الاستشارة الفورية: تظهر فقط إذا وُجد مختص فعّل حالة «متاح الآن» وتغطي إتاحته
 * مدة الحجز المؤقت + مدة الاستشارة كاملة، ولا يتعارض ذلك مع أي حجز آخر.
 */
function instantStatus(s = S.getAll(), nowMs = time.now()) {
  if (!S.instantPossible(s)) return { available: false, reason: 'not_configured', consultants: [] };
  const blockEnd = nowMs + (s.hold_minutes + s.paid_duration_min) * 60000;
  const users = all(
    'SELECT * FROM users WHERE active = 1 AND is_consultant = 1 AND accepts_paid = 1 AND instant_until >= ? ORDER BY id',
    blockEnd,
  );
  const today = time.dateStr(nowMs);
  const consultants = users.filter(
    (u) => !onLeave(u.id, today) && userCanTake(u, nowMs, blockEnd, s, { nowMs, checkSchedule: false }),
  );
  return { available: consultants.length > 0, reason: consultants.length ? null : 'none_available', consultants, blockEnd };
}

/** تاريخ تسليم الرأي المكتوب: بعد عدد أيام العمل المحدد من تاريخ الاستشارة */
function addBusinessDays(date, n, s = S.getAll()) {
  let d = date;
  let count = 0;
  let guard = 0;
  while (count < n && guard++ < 400) {
    d = time.addDays(d, 1);
    if (isWorkDay(d, s)) count++;
  }
  return d;
}

module.exports = {
  PERIODS, PERIOD_LABEL, PERIOD_NAME, HOLD_GRACE_MS,
  isHoliday, isWorkDay, onLeave, periodWindow, freeConsultants, perLineSlots, periodCounts,
  freePeriodStatus, freeDays, nearestFree, queueInfo,
  memberBusy, freeDutyOverlap, officeIntervals, userIntervals, worksAt, userCanTake, paidConsultants, paidSlotsForDate, paidDays,
  earliestPaidSlot, pickLead, instantStatus, addBusinessDays,
};
