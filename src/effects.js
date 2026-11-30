'use strict';
// الآثار اللاحقة لتغيّر الحالة: تجهيز الاجتماع وإرسال الرسائل وترقية قائمة الانتظار.
const B = require('./bookings');
const meetings = require('./meetings');
const notify = require('./notify');

async function safe(fn) {
  try {
    await fn();
  } catch (e) {
    console.error('[effects]', e.message);
  }
}

async function afterPayment(r) {
  if (!r || !r.bookingId) return;
  if (r.result === 'confirmed') {
    await safe(() => meetings.ensureRoom(r.bookingId));
    const b = B.byId(r.bookingId);
    await safe(() => notify.client('paid_confirmed', r.bookingId));
    await safe(() => notify.staff(b.mode === 'instant' ? 'staff_instant' : 'staff_paid', r.bookingId));
    await safe(() => notify.office(b.mode === 'instant' ? 'instant' : 'paid_confirmed', r.bookingId));
    if (r.cancelledFree) await afterFreeRelease(r.cancelledFree);
  } else if (r.result === 'paid_slot_unavailable') {
    await safe(() => notify.client('payment_issue', r.bookingId));
    await safe(() => notify.office('payment_issue', r.bookingId));
  }
}

/** بعد تحرير مقعد مجاني مؤكد: ترقية أول من في قائمة الانتظار وإبلاغه */
async function afterFreeRelease(freeBooking) {
  const promoted = B.afterFreeSeatReleased(freeBooking);
  for (const id of promoted) await safe(() => notify.client('free_promoted', id));
  return promoted;
}

module.exports = { afterPayment, afterFreeRelease, safe };
