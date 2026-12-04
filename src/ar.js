'use strict';
// صيغ العدد في العربية: 1 دقيقة، 2 دقيقتان، 3–10 دقائق، 11+ دقيقة
function count(n, { one, two, few, many }) {
  const v = Number(n);
  if (v === 1) return one;
  if (v === 2) return two;
  const mod = v % 100;
  if (mod >= 3 && mod <= 10) return `${v} ${few}`;
  return `${v} ${many}`;
}
const minutes = (n) => count(n, { one: 'دقيقة واحدة', two: 'دقيقتان', few: 'دقائق', many: 'دقيقة' });
const workDays = (n) => count(n, { one: 'يوم عمل واحد', two: 'يومَي عمل', few: 'أيام عمل', many: 'يوم عمل' });
const hours = (n) => count(n, { one: 'ساعة واحدة', two: 'ساعتين', few: 'ساعات', many: 'ساعة' });
const times = (n) => count(n, { one: 'مرة واحدة', two: 'مرتين', few: 'مرات', many: 'مرة' });
const days = (n) => count(n, { one: 'يوم واحد', two: 'يومين', few: 'أيام', many: 'يومًا' });

module.exports = { count, minutes, workDays, hours, times, days };
