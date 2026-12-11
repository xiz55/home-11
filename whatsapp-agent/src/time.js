// الوقت بتوقيت الرياض (UTC+3 دون توقيت صيفي).
export const TZ = 'Asia/Riyadh';
const OFFSET_MS = 3 * 3600_000;

/** أجزاء التاريخ والوقت في الرياض. */
export function riyadh(d = new Date()) {
  const t = new Date(d.getTime() + OFFSET_MS);
  const iso = t.toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 16), weekday: t.getUTCDay() };
}

export function addDays(date, n) {
  const t = new Date(`${date}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** تاريخ ووقت بتوقيت الرياض ← لحظة زمنية. */
export function riyadhToDate(date, time = '09:00') {
  return new Date(`${date}T${time}:00+03:00`);
}

const DAYS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
export const dayName = (date) => DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];

/** «الثلاثاء 2026/12/01» */
export const fmtDate = (date) => `${dayName(date)} ${date.replaceAll('-', '/')}`;

/** «10:30 ص» */
export function fmtTime(time) {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  const s = h >= 12 ? 'م' : 'ص';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${s}`;
}

/** وصف مدة قبل الموعد بالعربية: «بعد ساعتين»، «غدًا»… */
export function fmtLead(minutes) {
  if (minutes >= 2880) return `بعد ${Math.round(minutes / 1440)} أيام`;
  if (minutes >= 1440) return 'غدًا في مثل هذا الوقت تقريبًا';
  if (minutes >= 120) return `بعد ${Math.round(minutes / 60)} ساعات`;
  if (minutes >= 60) return 'بعد ساعة';
  return `بعد ${minutes} دقيقة`;
}
