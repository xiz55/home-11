'use strict';
// جميع المواعيد بتوقيت السعودية Asia/Riyadh (UTC+03:00 بلا توقيت صيفي).
const TZ = 'Asia/Riyadh';
const OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

let frozenNow = null; // للاختبارات فقط
function now() {
  return frozenNow ?? Date.now();
}
function setNowForTests(ms) {
  frozenNow = ms;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

/** التاريخ المحلي YYYY-MM-DD لِلحظة زمنية */
function dateStr(ms = now()) {
  return new Date(ms + OFFSET_MS).toISOString().slice(0, 10);
}
function today() {
  return dateStr(now());
}
/** دقائق منذ منتصف الليل بالتوقيت المحلي */
function minutesOfDay(ms = now()) {
  const d = new Date(ms + OFFSET_MS);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
function isValidDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
function isValidHM(s) {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}
function hmToMin(hm) {
  const [h, m] = hm.split(':').map(Number);
  return h * 60 + m;
}
function minToHM(min) {
  return `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
}
/** يحوّل تاريخًا محليًا ودقائق إلى لحظة زمنية (ms) */
function localToMs(date, minutes) {
  const [y, m, d] = date.split('-').map(Number);
  return Date.UTC(y, m - 1, d, 0, 0) + minutes * 60000 - OFFSET_MS;
}
function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}
/** يوم الأسبوع: 0 = الأحد ... 6 = السبت */
function dow(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];

/** مثال: الأحد 30 نوفمبر 2026 */
function fmtDate(date, { year = true, weekday = true } = {}) {
  if (!date) return '';
  const [y, m, d] = date.split('-').map(Number);
  return `${weekday ? DAY_NAMES[dow(date)] + ' ' : ''}${d} ${MONTHS[m - 1]}${year ? ' ' + y : ''}`;
}
let hijriFmt;
function fmtHijri(date) {
  try {
    hijriFmt ||= new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', {
      day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
    });
    return hijriFmt.format(new Date(date + 'T12:00:00Z'));
  } catch {
    return '';
  }
}
/** مثال: 10:30 ص */
function fmtMin(min) {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m)} ${h < 12 ? 'ص' : 'م'}`;
}
/** نطاق زمني مختصر: 10:00 – 11:00 ص (أو 11:30 ص – 12:30 م) */
function fmtRange(startMin, endMin) {
  const a = fmtMin(startMin);
  const b = fmtMin(endMin);
  const sa = a.slice(-1);
  return sa === b.slice(-1) ? `${a.slice(0, -2)} – ${b}` : `${a} – ${b}`;
}
function fmtHM(hm) {
  return fmtMin(hmToMin(hm));
}
function fmtTime(ms) {
  return fmtMin(minutesOfDay(ms));
}
function fmtDateTime(ms) {
  if (!ms) return '';
  return `${fmtDate(dateStr(ms))} — ${fmtTime(ms)}`;
}
function relativeDayLabel(date) {
  const t = today();
  if (date === t) return 'اليوم';
  if (date === addDays(t, 1)) return 'غدًا';
  return DAY_NAMES[dow(date)];
}
function isoRiyadh(ms) {
  const d = new Date(ms + OFFSET_MS).toISOString().slice(0, 19);
  return d + '+03:00';
}

module.exports = {
  TZ, OFFSET_MS, DAY_MS, DAY_NAMES, MONTHS,
  now, setNowForTests, dateStr, today, minutesOfDay, isValidDate, isValidHM,
  hmToMin, minToHM, localToMs, addDays, dow, fmtDate, fmtHijri, fmtMin, fmtRange, fmtHM, fmtTime,
  fmtDateTime, relativeDayLabel, isoRiyadh,
};
