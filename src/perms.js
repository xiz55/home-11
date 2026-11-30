'use strict';
// صلاحيات أعضاء الفريق: المدير يملك كل شيء، ولكل مستشار صلاحيات يحددها المدير من صفحة الفريق.
// «مسؤول الحجوزات» (عضو واحد) تصله تنبيهات الحجوزات ويُمنح صلاحيات إدارتها تلقائيًا.
const { get } = require('./db');

const PERMS = {
  calendar_all: 'رؤية تقويم جميع الحجوزات (مشغول/فاضي) دون بيانات العملاء',
  bookings_all: 'الاطلاع على جميع الحجوزات وبيانات العملاء',
  bookings_manage: 'إدارة الحجوزات: الإلغاء وتعديل المواعيد وتعيين الفريق والاجتماعات',
  free_calls: 'لوحة الاتصال بعملاء المجانية وتسجيل المحاولات',
  documents: 'فتح مستندات العملاء ورفع مستندات المكتب',
  opinions: 'كتابة الرأي المكتوب والرد على الأسئلة التوضيحية',
  payments: 'الاطلاع على المبالغ والمدفوعات',
  instant: 'تفعيل «متاح الآن» للاستشارة الفورية',
};
// الافتراضي للمستشار الجديد: يرى التقويم ليعرف أوقات الانشغال، ويعمل على حجوزاته فقط
const DEFAULT_CONSULTANT = ['calendar_all', 'free_calls', 'documents', 'opinions', 'instant'];
const MANAGER_PERMS = ['calendar_all', 'bookings_all', 'bookings_manage', 'free_calls'];

function storedPerms(user) {
  if (user?.permissions) {
    try {
      const p = JSON.parse(user.permissions);
      if (Array.isArray(p)) return p.filter((k) => PERMS[k]);
    } catch {
      /* */
    }
  }
  return DEFAULT_CONSULTANT;
}
function permsOf(user) {
  if (!user) return new Set();
  if (user.role === 'admin') return new Set(Object.keys(PERMS));
  const set = new Set(storedPerms(user));
  if (user.is_booking_manager) for (const k of MANAGER_PERMS) set.add(k);
  return set;
}
function can(user, perm) {
  return permsOf(user).has(perm);
}
function bookingManager() {
  return get('SELECT * FROM users WHERE is_booking_manager = 1 AND active = 1 ORDER BY id LIMIT 1') || null;
}

module.exports = { PERMS, DEFAULT_CONSULTANT, MANAGER_PERMS, storedPerms, permsOf, can, bookingManager };
