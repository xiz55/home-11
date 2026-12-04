'use strict';
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

let base;
let time;
let A;
let B;
let S;
let payments;
let db;
const DAY = '2026-12-06'; // الأحد
let NOW;

before(async () => {
  ({ base } = await H.setup());
  time = H.mod('time');
  A = H.mod('availability');
  B = H.mod('bookings');
  S = H.mod('settings');
  payments = H.mod('payments');
  db = H.mod('db');
  NOW = time.localToMs(DAY, 8 * 60); // 8:00 ص بتوقيت الرياض
});
after(() => H.teardown());
beforeEach(() => {
  H.resetDb();
  // الاختبارات العامة تفترض السعة المحسوبة؛ للسعة الثابتة (الافتراضية للمكتب) اختبار مستقل
  S.setMany({ free_capacity_mode: 'computed', free_days_ahead: 7, free_morning_start: '10:00', free_morning_end: '11:00', free_evening_start: '18:00', free_evening_end: '19:00' });
  time.setNowForTests(NOW);
});

const at = (date, hm) => time.localToMs(date, time.hmToMin(hm));
const tokenOf = (url) => url.replace('/b/', '');
const DEFAULT_DOC = [{ name: 'مستند.pdf', content: Buffer.from('%PDF-1.4\n%doc\n%%EOF') }];
async function bookFree(over = {}, files = DEFAULT_DOC) {
  const { date = DAY, period = 'morning', waitlist, ...c } = over;
  return H.postForm(`${base}/api/free/book`, { ...H.client(c), date, period, waitlist }, files);
}
async function bookPaid(fields = {}, files = DEFAULT_DOC) {
  return H.postForm(`${base}/api/paid/book`, { ...H.client({ phone: '0559999999' }), mode: 'scheduled', ...fields }, files);
}
async function webhook(body) {
  const r = await fetch(`${base}/webhooks/moyasar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() };
}
function paidEvent(id, pay, secret = 'whsec_test_123') {
  return { id, type: 'payment_paid', secret_token: secret, live: false, data: { id: pay.id, invoice_id: pay.invoice_id, status: pay.status, amount: pay.amount, currency: 'SAR' } };
}
async function login(email, password = 'Password1234') {
  const r = await fetch(`${base}/admin/login`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, password }),
  });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  return { status: r.status, cookie };
}
async function adminGet(cookie, path) {
  const r = await fetch(`${base}${path}`, { headers: { Cookie: cookie }, redirect: 'manual' });
  return { status: r.status, text: await r.text(), headers: r.headers };
}
const csrfOf = (htmlText) => (htmlText.match(/name="_csrf" value="([^"]+)"/) || [])[1];

// ======================================================================
test('سعة الفترة المجانية: مستشار واحد × 10 دقائق = 6 حجوزات، والفواصل تُنقصها', () => {
  H.addUser({ name: 'م1', email: 'a@x.sa', freeMorning: 1 });
  assert.equal(A.freePeriodStatus(DAY, 'morning').capacity, 6);
  S.setMany({ free_buffer_min: 2 });
  assert.equal(A.freePeriodStatus(DAY, 'morning').capacity, 5); // floor((60+2)/(10+2))
  S.setMany({ free_buffer_min: 0 });
  H.addUser({ name: 'م2', email: 'b@x.sa', freeMorning: 1 });
  assert.equal(A.freePeriodStatus(DAY, 'morning').capacity, 12);
  assert.equal(A.freePeriodStatus(DAY, 'evening').reason, 'no_consultant');
});

test('لا تُقبل حجوزات مؤكدة تتجاوز السعة، وتُعرض أقرب فترة، وقائمة الانتظار منفصلة', async () => {
  H.addUser({ name: 'م1', email: 'a@x.sa', freeMorning: 1 });
  for (let i = 0; i < 6; i++) {
    const r = await bookFree({ phone: `055000000${i}` });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.status, 'confirmed');
  }
  const full = await bookFree({ phone: '0550000009' });
  assert.equal(full.status, 400);
  assert.equal(full.json.code, 'period_unavailable');
  assert.equal(full.json.waitlistAllowed, true);
  assert.equal(full.json.nearest.date, '2026-12-07');
  assert.equal(full.json.nearest.period, 'morning');
  const days = await (await fetch(`${base}/api/free/days`)).json();
  const today = days.days.find((d) => d.date === DAY);
  const m = today.periods.find((p) => p.period === 'morning');
  assert.equal(m.bookable, false);
  assert.equal(m.reason, 'full');
  assert.equal(m.nearest.date, '2026-12-07');

  const wl = await bookFree({ phone: '0550000009', waitlist: '1' });
  assert.equal(wl.status, 200);
  assert.equal(wl.json.status, 'waitlist');
  const st = A.freePeriodStatus(DAY, 'morning');
  assert.equal(st.booked, 6);
  assert.equal(st.waitlist, 1);
  const page = await (await fetch(`${base}${wl.json.url}`)).text();
  assert.match(page, /إذا لم يتم التواصل معك، فنعتذر منك لكثرة حجوزات الاستشارات في هذا اليوم/);
});

test('الطلبات المتزامنة لا تتجاوز السعة', async () => {
  H.addUser({ name: 'م1', email: 'a@x.sa', freeMorning: 1 });
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => bookFree({ phone: `05600000${String(i).padStart(2, '0')}` })));
  const ok = results.filter((r) => r.status === 200 && r.json.status === 'confirmed').length;
  assert.equal(ok, 6);
  assert.equal(db.get("SELECT COUNT(*) c FROM bookings WHERE status = 'confirmed'").c, 6);
});

test('لا يُسمح بحجزين مجانيين نشطين لنفس الرقم', async () => {
  H.addUser({ name: 'م1', email: 'a@x.sa', freeMorning: 1 });
  assert.equal((await bookFree({ phone: '0551111111' })).status, 200);
  const dup = await bookFree({ phone: '+966551111111', date: '2026-12-07' });
  assert.equal(dup.status, 400);
  assert.equal(dup.json.code, 'duplicate');
});

test('الفترة الجارية: لا يُقبل أكثر مما يتسع له الوقت المتبقي، وتُغلق قبل نهايتها بمدة الاستشارة', async () => {
  H.addUser({ name: 'م1', email: 'a@x.sa', freeMorning: 1 });
  time.setNowForTests(at(DAY, '10:45'));
  assert.equal((await bookFree({ phone: '0551000001' })).status, 200);
  const r2 = await bookFree({ phone: '0551000002' });
  assert.equal(r2.status, 400);
  time.setNowForTests(at(DAY, '10:51'));
  assert.equal(A.freePeriodStatus(DAY, 'morning').reason, 'ended');
});

test('ترتيب الانتظار يُحسب من الحجوزات الفعلية، ويختلف عن رقم الحجز الثابت', async () => {
  H.addUser({ name: 'م1', email: 'a@x.sa', freeMorning: 1 });
  const ids = [];
  for (const phone of ['0552000001', '0552000002', '0552000003']) {
    const r = await bookFree({ phone });
    ids.push(B.byToken(tokenOf(r.json.url)));
  }
  const pos = (b) => A.queueInfo(B.byId(b.id));
  assert.deepEqual(ids.map((b) => pos(b).position), [1, 2, 3]);
  const refA = ids[0].ref;

  B.recordCallAttempt(ids[0].id, null, 'no_answer');
  assert.deepEqual(ids.map((b) => pos(b).position), [3, 1, 2]);
  assert.equal(B.byId(ids[0].id).ref, refA, 'رقم الحجز ثابت');

  B.recordCallAttempt(ids[1].id, null, 'completed');
  assert.equal(pos(ids[1]), null);
  assert.equal(pos(ids[2]).position, 1);
  assert.equal(pos(ids[0]).position, 2);

  // التقدير يظهر يوم الفترة فقط: 10:00 للأول، 10:10 للثاني
  assert.equal(pos(ids[2]).estimate, at(DAY, '10:00'));
  assert.equal(pos(ids[0]).estimate, at(DAY, '10:10'));

  const page = await (await fetch(`${base}/b/${B.accessToken(B.byId(ids[0].id))}`)).text();
  assert.match(page, /ترتيب الانتظار الحالي/);
  assert.ok(!page.includes('وقت الاتصال التقديري'), 'لا يُعرض للعميل وقت اتصال محدد');
  assert.match(page, new RegExp(refA));

  B.recordCallAttempt(ids[0].id, null, 'no_answer');
  assert.equal(B.byId(ids[0].id).status, 'unreachable');
  assert.equal(pos(ids[0]), null);

  const tomorrow = await bookFree({ phone: '0552000009', date: '2026-12-07' });
  const tb = B.byToken(tokenOf(tomorrow.json.url));
  assert.equal(A.queueInfo(tb).position, 1);
  assert.equal(A.queueInfo(tb).estimate, null, 'لا تقدير لوقت الاتصال في يوم لاحق');
});

test('تجهيز مواعيد المدفوعة: المناوبة المجانية لا تحجبها افتراضيًا، ويمكن تفعيل الحجب مع الفواصل', () => {
  const u = H.addUser({ name: 'م1', email: 'a@x.sa', freeMorning: 1 });
  H.addAvailability(u, 0, '09:00', '13:00');
  H.enablePaid(base, { paid_min_notice_min: 0 });
  assert.equal(S.DEFAULTS.free_duty_blocks_paid, false);
  S.setMany({ free_duty_blocks_paid: false });
  assert.deepEqual(A.paidSlotsForDate(DAY).map((x) => time.fmtTime(x.startMs)), ['9:00 ص', '9:30 ص', '10:00 ص', '10:30 ص', '11:00 ص', '11:30 ص', '12:00 م']);
  S.setMany({ free_duty_blocks_paid: true });
  assert.deepEqual(A.paidSlotsForDate(DAY).map((x) => time.fmtTime(x.startMs)), ['11:30 ص', '12:00 م']);
});

// ======================================================================
test('المدفوعة: لا تُؤكَّد قبل تحقق الخادم من الدفع، والإشعار الموثّق يؤكد مرة واحدة فقط', async () => {
  const u = H.addUser({ name: 'المستشار', email: 'a@x.sa', phone: '966500000001' });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base);

  const opts = await (await fetch(`${base}/api/paid/options`)).json();
  assert.equal(opts.instant.available, false);
  assert.equal(opts.earliest.start, at(DAY, '16:00'));

  const r = await bookPaid({ start: at(DAY, '16:00') }, [{ name: 'عقد.pdf', content: H.PDF }]);
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.checkoutUrl, /^https:\/\/checkout\.example\/invoices\//);
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  assert.match(cookie, /^pay_return=/);

  const p = db.get('SELECT * FROM payments');
  const b0 = B.byId(p.booking_id);
  assert.equal(b0.status, 'pending_payment');
  assert.equal(p.amount_halalas, 57500); // 500 + 15% ضريبة
  assert.equal(p.vat_halalas, 7500);
  const inv = H.moyasar.invoices.get(p.provider_invoice_id);
  assert.equal(inv.amount, 57500);
  assert.equal(new Date(inv.expired_at).getTime(), b0.hold_expires_at, 'الفاتورة تنتهي مع انتهاء الحجز المؤقت');
  assert.ok(!JSON.stringify(inv.metadata).includes('عميل'), 'لا تُرسل بيانات العميل للمزوّد');

  // الموعد محجوز مؤقتًا: لا يظهر ولا يمكن حجزه مرتين (مع الفاصل 15 دقيقة)
  const slots = await (await fetch(`${base}/api/paid/slots?date=${DAY}`)).json();
  const times = slots.slots.map((x) => x.time);
  assert.ok(!times.includes('4:00 م') && !times.includes('4:30 م') && !times.includes('5:00 م'));
  assert.ok(times.includes('5:30 م'));
  const dup = await bookPaid({ start: at(DAY, '16:00'), phone: '0558888888' });
  assert.equal(dup.status, 400);
  assert.equal(dup.json.code, 'slot_taken');

  // العودة من صفحة الدفع دون دفع فعلي لا تؤكد الحجز
  const ret = await fetch(`${base}/pay/return?p=${p.id}&id=fake&status=paid`, { headers: { Cookie: cookie }, redirect: 'manual' });
  assert.equal(ret.status, 303);
  const loc = ret.headers.get('location');
  assert.match(loc, /\?from=pay$/);
  const pending = await (await fetch(`${base}${loc}`)).text();
  assert.match(pending, /جارٍ التحقق من الدفع/);
  assert.equal(B.byId(b0.id).status, 'pending_payment');

  // إشعار بسرّ خاطئ يُرفض
  const pay = H.simulatePay(p.provider_invoice_id, { method: 'mada' });
  const bad = await webhook(paidEvent('evt_1', pay, 'wrong'));
  assert.equal(bad.status, 401);
  assert.equal(B.byId(b0.id).status, 'pending_payment');

  // إشعار موثّق → تحقق من خادم المزوّد → تأكيد
  const ok = await webhook(paidEvent('evt_1', pay));
  assert.equal(ok.status, 200);
  assert.equal(ok.json.result, 'confirmed');
  const b1 = B.byId(b0.id);
  assert.equal(b1.status, 'confirmed');
  assert.equal(b1.opinion_due_date, '2026-12-09'); // 3 أيام عمل بعد الأحد
  assert.ok(b1.meeting_room, 'أُنشئت غرفة اجتماع خاصة');
  assert.equal(H.daily.rooms.get(b1.meeting_room).privacy, 'private');
  const p1 = db.get('SELECT * FROM payments WHERE id = ?', p.id);
  assert.equal(p1.status, 'paid');
  assert.equal(p1.method, 'مدى');

  // تكرار الإشعار نفسه، أو حدث آخر لنفس الدفع، لا ينشئ تأكيدًا أو حجزًا مكررًا
  assert.equal((await webhook(paidEvent('evt_1', pay))).json.result, 'duplicate');
  assert.equal((await webhook(paidEvent('evt_2', pay))).json.result, 'already_processed');
  assert.equal(db.get('SELECT COUNT(*) c FROM bookings').c, 1);
  assert.equal(db.get("SELECT COUNT(*) c FROM audit_log WHERE action = 'paid_confirmed'").c, 1);

  // الدخول للاجتماع: غير متاح قبل الموعد بأكثر من 15 دقيقة
  const token = B.accessToken(b1);
  const early = await fetch(`${base}/b/${token}/join`, { redirect: 'manual' });
  assert.equal(early.headers.get('location'), `/b/${token}`);
  time.setNowForTests(at(DAY, '15:50'));
  const join = await fetch(`${base}/b/${token}/join`, { redirect: 'manual' });
  assert.match(join.headers.get('location'), /^https:\/\/office\.daily\.example\/room\d+\?t=tok_\d+_guest$/);
  const page = await (await fetch(`${base}/b/${token}`)).text();
  assert.match(page, /تم تأكيد حجزك/);
  assert.match(page, /دخول الاجتماع الآن/);
});

test('مبلغ دفع لا يطابق المطلوب لا يؤكد الحجز', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa' });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base);
  await bookPaid({ start: at(DAY, '16:00') });
  const p = db.get('SELECT * FROM payments');
  const pay = H.simulatePay(p.provider_invoice_id, { amount: 100 });
  const r = await webhook(paidEvent('evt_x', pay));
  assert.equal(r.json.result, 'amount_mismatch');
  const b = B.byId(p.booking_id);
  assert.equal(b.status, 'pending_payment');
  assert.ok(b.needs_attention);
});

test('فشل الدفع أو إلغاؤه أو انتهاء مهلته يُعالج دون تأكيد، ويحرر الموعد', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa' });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base);
  const slot = at(DAY, '16:00');

  // 1) فشل الدفع: يبقى بانتظار الدفع مع إمكانية إعادة المحاولة
  const r = await bookPaid({ start: slot });
  const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
  let p = db.get('SELECT * FROM payments ORDER BY id DESC');
  const failed = H.simulatePay(p.provider_invoice_id, { status: 'failed' });
  const w = await webhook({ id: 'evt_f', type: 'payment_failed', secret_token: 'whsec_test_123', data: { id: failed.id, invoice_id: p.provider_invoice_id, status: 'failed' } });
  assert.equal(w.json.result, 'not_paid');
  assert.equal(B.byId(p.booking_id).status, 'pending_payment');
  assert.ok(db.get('SELECT failure_reason FROM payments WHERE id = ?', p.id).failure_reason);
  const backLoc = (await fetch(`${base}/pay/return?p=${p.id}&back=1`, { headers: { Cookie: cookie }, redirect: 'manual' })).headers.get('location');
  assert.match(await (await fetch(`${base}${backLoc}`)).text(), /لم تكتمل عملية الدفع/);

  // 2) إلغاء العميل قبل الدفع يحرر الموعد
  const token = B.accessToken(B.byId(p.booking_id));
  await fetch(`${base}/b/${token}/cancel`, { method: 'POST', redirect: 'manual' });
  assert.equal(B.byId(p.booking_id).status, 'cancelled');
  assert.equal(db.get('SELECT status FROM payments WHERE id = ?', p.id).status, 'cancelled');
  assert.ok(A.paidSlotsForDate(DAY).some((x) => x.startMs === slot));

  // 3) انتهاء مهلة الحجز المؤقت
  await bookPaid({ start: slot });
  p = db.get('SELECT * FROM payments ORDER BY id DESC');
  assert.ok(!A.paidSlotsForDate(DAY).some((x) => x.startMs === slot));
  time.setNowForTests(NOW + (15 + 5 + 1) * 60000);
  await payments.reconcile();
  const bt = B.byId(p.booking_id);
  assert.equal(bt.status, 'cancelled');
  assert.equal(bt.cancel_reason, 'payment_timeout');
  assert.equal(db.get('SELECT status FROM payments WHERE id = ?', p.id).status, 'expired');
  assert.ok(A.paidSlotsForDate(DAY).some((x) => x.startMs === slot));

  // 4) دفع متأخر والموعد أصبح محجوزًا لعميل آخر → لا تأكيد، ويُطلب موعد بديل أو استرداد
  const other = await bookPaid({ start: slot, phone: '0557777777' });
  assert.equal(other.status, 200);
  const p2 = db.get('SELECT * FROM payments ORDER BY id DESC');
  await webhook(paidEvent('evt_o', H.simulatePay(p2.provider_invoice_id)));
  assert.equal(B.byId(p2.booking_id).status, 'confirmed');
  const late = await webhook(paidEvent('evt_late', H.simulatePay(p.provider_invoice_id)));
  assert.equal(late.json.result, 'paid_slot_unavailable');
  const bl = B.byId(p.booking_id);
  assert.equal(bl.status, 'cancelled');
  assert.equal(bl.cancel_reason, 'slot_unavailable_after_payment');
  assert.ok(bl.needs_attention);
  assert.match(await (await fetch(`${base}/b/${B.accessToken(bl)}`)).text(), /لم يُعتبر الحجز مؤكدًا/);

  // الاسترداد عبر المزوّد
  const pl = db.get('SELECT * FROM payments WHERE id = ?', p.id);
  assert.equal(await payments.refund(pl.id, null, null), 'refunded');
  assert.equal(B.byId(p.booking_id).needs_attention, null);
});

test('تعذر بدء الدفع لدى المزوّد يلغي الحجز المؤقت فورًا', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa' });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base);
  H.moyasar.failCreate = true;
  const r = await bookPaid({ start: at(DAY, '16:00') });
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'payment_init_failed');
  assert.equal(B.byId(db.get('SELECT id FROM bookings').id).cancel_reason, 'payment_init_failed');
  assert.ok(A.paidSlotsForDate(DAY).some((x) => x.startMs === at(DAY, '16:00')));
});

test('الحجز المدفوع معطل تلقائيًا عند غياب مفاتيح الدفع أو السعر', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa' });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base, { moyasar_secret_key: '' });
  assert.equal(S.readiness().paidOpen, false);
  const r = await bookPaid({ start: at(DAY, '16:00') });
  assert.equal(r.json.code, 'paid_unavailable');
  H.enablePaid(base, { paid_price_halalas: null });
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /يُعلن السعر قريبًا/);
  assert.match(home, /الحجز الإلكتروني قيد التفعيل/);
  assert.match(home, /<html lang="ar" dir="rtl">/);
});

// ======================================================================
test('«استشر الآن» لا يظهر إلا عند توفر مختص فعليًا لمدة الاستشارة كاملة', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa' });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base);
  const instant = async () => (await (await fetch(`${base}/api/paid/options`)).json()).instant.available;
  assert.equal(await instant(), false, 'بدون إتاحة فورية');
  db.run('UPDATE users SET instant_until = ? WHERE id = ?', NOW + 60 * 60000, u);
  assert.equal(await instant(), false, 'الإتاحة أقصر من الحجز المؤقت + 60 دقيقة');
  db.run('UPDATE users SET instant_until = ? WHERE id = ?', NOW + 120 * 60000, u);
  assert.equal(await instant(), true);
  S.setMany({ meeting_provider: 'manual' });
  assert.equal(await instant(), false, 'يتطلب روابط اجتماع تلقائية');
  S.setMany({ meeting_provider: 'daily' });

  // عند الدفع: يُحجز المختص مؤقتًا، ثم تبدأ الاستشارة فور التأكيد
  const r = await bookPaid({ mode: 'instant' });
  assert.equal(r.status, 200, r.text);
  assert.equal(await instant(), false, 'المختص محجوز مؤقتًا أثناء الدفع');
  const again = await bookPaid({ mode: 'instant', phone: '0556666666' });
  assert.equal(again.json.code, 'instant_unavailable');
  assert.ok(again.json.earliest);
  const p = db.get('SELECT * FROM payments');
  time.setNowForTests(NOW + 4 * 60000);
  const w = await webhook(paidEvent('evt_i', H.simulatePay(p.provider_invoice_id, { method: 'applepay' })));
  assert.equal(w.json.result, 'confirmed');
  const b = B.byId(p.booking_id);
  assert.equal(b.start_at, NOW + 4 * 60000);
  assert.equal(b.end_at - b.start_at, 60 * 60000);
  const join = await fetch(`${base}/b/${B.accessToken(b)}/join`, { redirect: 'manual' });
  assert.match(join.headers.get('location'), /\?t=tok_/);
  assert.match(await (await fetch(`${base}/b/${B.accessToken(b)}`)).text(), /يمكنك بدء الاستشارة الآن/);
});

test('«استشر الآن» لا يظهر إذا كان لدى المختص حجز يتعارض', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa' });
  H.addAvailability(u, 0, '08:00', '21:00');
  H.enablePaid(base, { paid_min_notice_min: 0 });
  db.run('UPDATE users SET instant_until = ? WHERE id = ?', NOW + 240 * 60000, u);
  assert.equal(A.instantStatus().available, true);
  await bookPaid({ start: at(DAY, '09:00') });
  await webhook(paidEvent('e1', H.simulatePay(db.get('SELECT provider_invoice_id i FROM payments').i)));
  assert.equal(A.instantStatus().available, false);
});

// ======================================================================
test('حماية المستندات: كل عميل يرى مستنداته فقط بروابط مؤقتة موقّعة', async () => {
  H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1 });
  const ra = await bookFree({ phone: '0553000001' }, [{ name: 'مستند-أ.pdf', content: H.PDF }]);
  const rb = await bookFree({ phone: '0553000002' }, [{ name: 'مستند-ب.pdf', content: H.PDF }]);
  const a = B.byToken(tokenOf(ra.json.url));
  const b = B.byToken(tokenOf(rb.json.url));
  const docA = db.get('SELECT * FROM documents WHERE booking_id = ?', a.id);
  const docB = db.get('SELECT * FROM documents WHERE booking_id = ?', b.id);
  assert.equal(docA.original_name, 'مستند-أ.pdf');

  const pageA = await (await fetch(`${base}${ra.json.url}`)).text();
  const link = pageA.match(/href="(\/files\/\d+\?[^"]+)"/)[1].replace(/&amp;/g, '&');
  const ok = await fetch(`${base}${link}`);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'private, no-store');
  assert.match(ok.headers.get('content-security-policy'), /sandbox/);
  assert.ok(!pageA.includes('مستند-ب.pdf'));

  // تبديل رقم المستند أو العبث بالتوقيع
  assert.equal((await fetch(`${base}${link.replace(`/files/${docA.id}`, `/files/${docB.id}`)}`)).status, 403);
  assert.equal((await fetch(`${base}${link.slice(0, -3)}abc`)).status, 403);
  // حتى رابط موقّع بجمهور حجز آخر يُرفض
  const sec = H.mod('security');
  assert.equal((await fetch(`${base}${sec.signFileLink(docB.id, `c${a.id}`)}`)).status, 403);
  // رابط الموظف لا يعمل دون جلسة
  assert.equal((await fetch(`${base}${sec.signFileLink(docA.id, 'u1')}`)).status, 403);
  // انتهاء الصلاحية
  time.setNowForTests(NOW + 11 * 60000);
  assert.equal((await fetch(`${base}${link}`)).status, 403);
  // التخزين خارج المجلد العام
  assert.equal((await fetch(`${base}/private-files/${docA.stored_name}`)).status, 404);
  assert.equal((await fetch(`${base}/data/private-files/${docA.stored_name}`)).status, 404);
  // رابط حجز غير صحيح
  assert.equal((await fetch(`${base}/b/${'x'.repeat(43)}`)).status, 404);
});

test('التحقق من نوع الملف الفعلي وحجمه', async () => {
  H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1 });
  const fake = await bookFree({ phone: '0554000001' }, [{ name: 'virus.pdf', content: Buffer.from('MZ\x90\x00 not a pdf') }]);
  assert.equal(fake.status, 400);
  assert.match(fake.json.error, /لا يطابق امتداده/);
  const exe = await bookFree({ phone: '0554000002' }, [{ name: 'run.exe', content: Buffer.from('MZ') }]);
  assert.equal(exe.status, 400);
  const big = await bookFree({ phone: '0554000003' }, [{ name: 'big.pdf', content: Buffer.concat([H.PDF, Buffer.alloc(10 * 1024 * 1024 + 10)]) }]);
  assert.equal(big.status, 400);
  assert.match(big.json.error, /يتجاوز 10/);
  assert.equal(db.get('SELECT COUNT(*) c FROM bookings').c, 0);
  const short = await bookFree({ phone: '0554000004', description: 'قصير' });
  assert.equal(short.status, 400);
  const badPhone = await bookFree({ phone: '0123' });
  assert.match(badPhone.json.error, /رقم الجوال/);
  const noConsent = await bookFree({ phone: '0554000005', consent: '' });
  assert.match(noConsent.json.error, /الموافقة/);
});

// ======================================================================
test('الترقية للموسعة لا تلغي المجانية إلا بعد نجاح الدفع، ثم تُرقّى قائمة الانتظار', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1 });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base);
  const freeR = [];
  for (let i = 0; i < 6; i++) freeR.push(await bookFree({ phone: `055500000${i}` }, i === 0 ? [{ name: 'وثيقة.pdf', content: H.PDF }] : undefined));
  const wl = await bookFree({ phone: '0555000009', waitlist: '1' });
  const fb = B.byToken(tokenOf(freeR[0].json.url));
  const upgradeToken = tokenOf(freeR[0].json.url);

  const home = await (await fetch(`${base}/?upgrade=${upgradeToken}`)).text();
  assert.match(home, /يبقى قائمًا، ولن يُلغى إلا بعد نجاح الدفع/);

  // الضغط على الترقية ثم إلغاء الدفع → المجانية باقية
  await bookPaid({ start: at(DAY, '16:00'), upgrade: upgradeToken, id_number: '' }, []);
  const firstPaid = db.get('SELECT * FROM bookings WHERE kind = ? ORDER BY id DESC', 'paid');
  assert.equal(B.byId(fb.id).status, 'confirmed');
  await fetch(`${base}/b/${B.accessToken(firstPaid)}/cancel`, { method: 'POST', redirect: 'manual' });
  assert.equal(B.byId(fb.id).status, 'confirmed');

  // ترقية ودفع ناجح → إلغاء المجانية تلقائيًا ونقل مستنداتها
  const up2 = await bookPaid({ start: at(DAY, '16:00'), upgrade: upgradeToken, id_number: '' }, []);
  assert.equal(up2.status, 200, up2.text);
  const p = db.get('SELECT * FROM payments ORDER BY id DESC');
  assert.equal(B.byId(fb.id).status, 'confirmed');
  assert.equal(B.byId(p.booking_id).client_id_hash, fb.client_id_hash, 'تُستخدم هوية الحجز المجاني');
  await webhook(paidEvent('evt_u', H.simulatePay(p.provider_invoice_id)));
  const fAfter = B.byId(fb.id);
  assert.equal(fAfter.status, 'cancelled');
  assert.equal(fAfter.cancel_reason, 'upgraded_to_paid');
  assert.equal(fAfter.upgraded_to_id, p.booking_id);
  assert.equal(db.get('SELECT COUNT(*) c FROM documents WHERE booking_id = ?', p.booking_id).c, 1);
  // المقعد المحرر ذهب لأول من في قائمة الانتظار
  assert.equal(B.byToken(tokenOf(wl.json.url)).status, 'confirmed');
  assert.equal(A.freePeriodStatus(DAY, 'morning').booked, 6);
});

// ======================================================================
test('لوحة الإدارة محمية بتسجيل الدخول والصلاحيات وحماية CSRF', async () => {
  H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin' });
  const c = H.addUser({ name: 'مستشار', email: 'c@x.sa', freeEvening: 1 });
  H.addAvailability(c, 0, '16:00', '21:00');
  H.enablePaid(base);

  assert.equal((await adminGet('', '/admin')).headers.get('location'), '/admin/login');
  assert.equal((await login('admin@x.sa', 'wrong-password1')).status, 401);
  const { cookie } = await login('admin@x.sa');
  assert.match(cookie, /^sid=/);
  const dash = await adminGet(cookie, '/admin');
  assert.equal(dash.status, 200);
  assert.match(dash.text, /لوحة اليوم/);
  const csrf = csrfOf(dash.text);
  assert.ok(csrf);

  // بدون رمز CSRF
  const noCsrf = await fetch(`${base}/admin/settings`, { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'price=10' });
  assert.equal(noCsrf.status, 403);

  // حجز مدفوع غير معيّن للمستشار → لا يراه
  const r = await bookPaid({ start: at(DAY, '16:00') });
  assert.equal(r.status, 200);
  const pid = db.get('SELECT booking_id FROM payments').booking_id;
  const freeR = await bookFree({ phone: '0551212121', period: 'evening' });
  assert.equal(freeR.status, 200);
  const otherAdmin = H.addUser({ name: 'آخر', email: 'o@x.sa' });
  db.run('UPDATE booking_members SET user_id = ? WHERE booking_id = ?', otherAdmin, pid);
  const cl = await login('c@x.sa');
  assert.equal((await adminGet(cl.cookie, `/admin/bookings/${pid}`)).status, 404);
  assert.equal((await adminGet(cl.cookie, '/admin/settings')).status, 403);
  const fid = B.byToken(tokenOf(freeR.json.url)).id;
  assert.equal((await adminGet(cl.cookie, `/admin/bookings/${fid}`)).status, 200, 'المناوب المسائي يرى حجوزات فترته');

  // بوابة تعارض المصالح قبل الاطلاع على المستندات
  const fr2 = await bookFree({ phone: '0551313131', period: 'evening' }, [{ name: 'م.pdf', content: H.PDF }]);
  const b2 = B.byToken(tokenOf(fr2.json.url));
  const detail = await adminGet(cookie, `/admin/bookings/${b2.id}`);
  assert.match(detail.text, /مقفلة حتى إتمام مراجعة تعارض المصالح/);
  assert.ok(!/href="\/files\//.test(detail.text));
  const sec = H.mod('security');
  const doc = db.get('SELECT id FROM documents WHERE booking_id = ?', b2.id);
  const adminId = db.get("SELECT id FROM users WHERE email = 'admin@x.sa'").id;
  assert.equal((await fetch(`${base}${sec.signFileLink(doc.id, `u${adminId}`)}`, { headers: { Cookie: cookie } })).status, 403);
  await fetch(`${base}/admin/bookings/${b2.id}/conflict`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, status: 'clear' }),
  });
  assert.equal(B.byId(b2.id).conflict_status, 'clear');
  assert.equal((await fetch(`${base}${sec.signFileLink(doc.id, `u${adminId}`)}`, { headers: { Cookie: cookie } })).status, 200);

  // حفظ السعر من لوحة الإدارة يظهر للعميل مع الضريبة
  const settingsPage = await adminGet(cookie, '/admin/settings');
  assert.equal(settingsPage.status, 200);
  assert.match(settingsPage.text, /575 ريال/);

  // قفل الحساب بعد محاولات فاشلة متكررة
  for (let i = 0; i < 5; i++) await login('c@x.sa', 'bad-password-1');
  assert.equal((await login('c@x.sa')).status, 401);
});

test('تسجيل محاولة الاتصال من اللوحة يحدّث الترتيب الفعلي', async () => {
  H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin', freeMorning: 1 });
  const r1 = await bookFree({ phone: '0557000001' });
  const r2 = await bookFree({ phone: '0557000002' });
  const b1 = B.byToken(tokenOf(r1.json.url));
  const b2 = B.byToken(tokenOf(r2.json.url));
  const { cookie } = await login('admin@x.sa');
  const csrf = csrfOf((await adminGet(cookie, '/admin')).text);
  const post = (id, outcome) => fetch(`${base}/admin/bookings/${id}/attempt`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, outcome }),
  });
  await post(b1.id, 'no_answer');
  assert.equal(A.queueInfo(B.byId(b2.id)).position, 1);
  assert.equal(A.queueInfo(B.byId(b1.id)).position, 2);
  await post(b2.id, 'reached');
  assert.equal(B.byId(b2.id).status, 'in_progress');
  assert.equal(A.queueInfo(B.byId(b1.id)).position, 1);
  await post(b2.id, 'completed');
  assert.equal(B.byId(b2.id).status, 'completed');
  assert.equal(db.get('SELECT COUNT(*) c FROM call_attempts').c, 3);
});

test('سير عمل الإدارة: الصفحات والإعدادات والفريق والرأي المكتوب والسؤال التوضيحي', async () => {
  const adminId = H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin' });
  const c = H.addUser({ name: 'مستشار', email: 'c@x.sa' });
  H.addAvailability(c, 0, '16:00', '21:00');
  H.addAvailability(adminId, 0, '16:00', '21:00');
  H.enablePaid(base);
  const { cookie } = await login('admin@x.sa');
  for (const path of ['/admin', '/admin/bookings', '/admin/calendar', '/admin/free', '/admin/schedule', '/admin/team', `/admin/team/${c}`, '/admin/payments', '/admin/settings', '/admin/integrations', '/admin/account', '/admin/bookings?kind=paid&status=confirmed&q=055']) {
    const r = await adminGet(cookie, path);
    assert.equal(r.status, 200, path);
    assert.match(r.text, /dir="rtl"/);
  }
  const csrf = csrfOf((await adminGet(cookie, '/admin')).text);
  const post = async (path, fields) => {
    const r = await fetch(`${base}${path}`, {
      method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: csrf, ...fields }),
    });
    const fl = (r.headers.get('set-cookie') || '').match(/aflash=([^;]+)/);
    return { status: r.status, flash: fl ? JSON.parse(decodeURIComponent(fl[1])) : null };
  };

  // الأسعار: سعر شامل للضريبة
  const s0 = S.getAll();
  const set = await post('/admin/settings', {
    paid_enabled: '1', price: '٤٦٠', vat_registered: '1', vat_rate: '15', price_includes_vat: '1', vat_number: '',
    paid_duration_min: '60', paid_buffer_min: '15', paid_slot_step_min: '30', paid_min_notice_min: '180', paid_days_ahead: '30',
    hold_minutes: '15', opinion_business_days: '5', followup_hours: '48', instant_enabled: '1', reminder_hours: '24,1',
    office_name: s0.office_name, office_phone: '0112345678', office_email: '', office_address: '', office_license: '',
    categories: s0.categories.join('\n'), scope_text: s0.scope_text + ' ', cancellation_text: s0.cancellation_text,
    privacy_text: s0.privacy_text, terms_text: s0.terms_text, policies_reviewed: '1',
  });
  assert.equal(set.flash.type, 'success', JSON.stringify(set.flash));
  const pb = S.priceBreakdown();
  assert.deepEqual(pb, { subtotal: 40000, vat: 6000, total: 46000, vatRate: 15 });
  assert.equal(S.getSetting('opinion_business_days'), 5);
  assert.equal(S.getSetting('policy_version'), s0.policy_version, 'المسافة الزائدة لا تعد تعديلًا بعد التنظيف');
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /460 ريال/);
  assert.match(home, /خلال 5 أيام عمل/);

  // التكاملات: المفاتيح تُخزن مشفرة ولا تُعرض كاملة
  const integ = await post('/admin/integrations', { site_url: base, meeting_provider: 'daily', sms_provider: '', smtp_port: '587', moyasar_secret_key: 'sk_test_newkey999' });
  assert.equal(integ.flash.type, 'success', JSON.stringify(integ.flash));
  const raw = db.get("SELECT value FROM settings WHERE key = 'moyasar_secret_key'").value;
  assert.ok(raw.includes('enc:v1:') && !raw.includes('newkey999'));
  const ip = await adminGet(cookie, '/admin/integrations');
  assert.ok(!ip.text.includes('sk_test_newkey999'));
  assert.equal(S.getSetting('moyasar_secret_key'), 'sk_test_newkey999');
  assert.equal(S.getSetting('moyasar_webhook_secret'), 'whsec_test_123', 'الحقل الفارغ يُبقي القيمة');

  // الفريق: إضافة عضو، التوافر، الإجازة
  assert.equal((await post('/admin/team', { name: 'عضو جديد', email: 'n@x.sa', role: 'consultant', password: 'short' })).flash.type, 'error');
  assert.equal((await post('/admin/team', { name: 'عضو جديد', email: 'n@x.sa', role: 'consultant', password: 'GoodPassword9' })).flash.type, 'success');
  const nid = db.get("SELECT id FROM users WHERE email = 'n@x.sa'").id;
  const av = await fetch(`${base}/admin/team/${nid}/availability`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `_csrf=${encodeURIComponent(csrf)}&dow=0&start=16:00&end=18:00&dow=1&start=09:00&end=12:00`,
  });
  assert.equal(av.status, 303);
  assert.equal(db.get('SELECT COUNT(*) c FROM availability WHERE user_id = ?', nid).c, 2);
  await post(`/admin/team/${nid}/timeoff`, { start: DAY, end: DAY });
  assert.equal(A.onLeave(nid, DAY), true);

  // أيام العمل والإجازات والسعة
  await post('/admin/holidays', { date: '2026-12-08', to: '2026-12-09', note: 'إجازة' });
  assert.equal(A.isWorkDay('2026-12-08'), false);
  assert.equal(A.isWorkDay('2026-12-09'), false);
  H.addUser({ name: 'مناوب', email: 'f@x.sa', freeMorning: 1 });
  await post('/admin/free/override', { date: DAY, period: 'morning', capacity: '2' });
  assert.equal(A.freePeriodStatus(DAY, 'morning').capacity, 2);
  await post('/admin/free/override', { date: DAY, period: 'morning', closed: '1', capacity: '' });
  assert.equal(A.freePeriodStatus(DAY, 'morning').reason, 'closed_period');
  const bad = await post('/admin/free', { free_morning_start: '11:00', free_morning_end: '10:00', free_evening_start: '18:00', free_evening_end: '19:00', free_duration_min: '10', free_buffer_min: '0', free_days_ahead: '7', free_max_attempts: '2' });
  assert.equal(bad.flash.type, 'error');

  // الإتاحة الفورية
  await post('/admin/instant', { action: 'on', minutes: '120' });
  assert.ok(db.get('SELECT instant_until FROM users WHERE id = ?', adminId).instant_until > NOW);
  assert.equal(A.instantStatus().available, true);
  await post('/admin/instant', { action: 'off' });
  assert.equal(A.instantStatus().available, false);

  // حجز مدفوع → تأكيد → إضافة عضو مع منع التضارب → تعديل الموعد → رأي مكتوب → سؤال توضيحي
  const r = await bookPaid({ start: at(DAY, '16:00') });
  assert.equal(r.status, 200, r.text);
  const p = db.get('SELECT * FROM payments ORDER BY id DESC');
  await webhook(paidEvent('evt_w', H.simulatePay(p.provider_invoice_id)));
  const bid = p.booking_id;
  const lead = B.members(bid)[0].id;
  const other = lead === c ? adminId : c;
  // العضو الآخر لديه حجز يتعارض؟ ننشئ واحدًا له في الساعة نفسها
  db.run("INSERT INTO bookings (kind, status, access_hash, client_name, client_phone, category, description, start_at, end_at, consent_at, created_at, updated_at) VALUES ('paid','confirmed','h-x','س','966500000000','عمالي','وصف طويل بما يكفي للاختبار هنا', ?, ?, 0, 0, 0)", at(DAY, '16:30'), at(DAY, '17:30'));
  const xid = db.get("SELECT id FROM bookings WHERE access_hash = 'h-x'").id;
  db.run('INSERT INTO booking_members (booking_id, user_id, is_lead) VALUES (?, ?, 1)', xid, other);
  const addBad = await post(`/admin/bookings/${bid}/members/add`, { user_id: String(other) });
  assert.equal(addBad.flash.type, 'error');
  assert.match(addBad.flash.msg, /تتعارض/);
  db.run('DELETE FROM booking_members WHERE booking_id = ?', xid);
  assert.equal((await post(`/admin/bookings/${bid}/members/add`, { user_id: String(other) })).flash.type, 'success');
  assert.equal(B.members(bid).length, 2);
  // تعديل الموعد إلى وقت فيه حجز آخر يُرفض
  db.run('INSERT INTO booking_members (booking_id, user_id, is_lead) VALUES (?, ?, 1)', xid, other);
  const rs = await post(`/admin/bookings/${bid}/reschedule`, { date: DAY, time: '17:00' });
  assert.equal(rs.flash.type, 'error');
  const rs2 = await post(`/admin/bookings/${bid}/reschedule`, { date: '2026-12-13', time: '16:00' });
  assert.equal(rs2.flash.type, 'success', JSON.stringify(rs2.flash));
  assert.equal(B.byId(bid).start_at, at('2026-12-13', '16:00'));

  // عضو غير معيّن لا يستطيع دخول الاجتماع
  const n = await login('n@x.sa', 'GoodPassword9');
  assert.equal((await adminGet(n.cookie, `/admin/bookings/${bid}`)).status, 404);

  // الرأي المكتوب: رفع PDF وتسليمه
  const fd = new FormData();
  fd.append('summary', 'ملخص الوقائع والرأي القانوني والخيارات والخطوات المقترحة.');
  fd.append('deliver', '1');
  fd.append('files', new Blob([H.PDF]), 'الرأي.pdf');
  const up = await fetch(`${base}/admin/bookings/${bid}/opinion?_csrf=${encodeURIComponent(csrf)}`, { method: 'POST', body: fd, headers: { Cookie: cookie }, redirect: 'manual' });
  assert.equal(up.status, 303);
  const op = B.opinion(bid);
  assert.ok(op.delivered_at && op.document_id);
  assert.equal(B.byId(bid).status, 'completed');
  const token = B.accessToken(B.byId(bid));
  const page = await (await fetch(`${base}/b/${token}`)).text();
  assert.match(page, /فتح الرأي المكتوب/);
  const opLink = page.match(new RegExp(`href="(/files/${op.document_id}\\?[^"]+)"`))[1].replace(/&amp;/g, '&');
  assert.equal((await fetch(`${base}${opLink}`)).status, 200);

  // سؤال توضيحي واحد خلال 48 ساعة
  const ask = (q) => fetch(`${base}/b/${token}/followup`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ question: q }) });
  await ask('هل يمكن تقديم الشكوى إلكترونيًا؟');
  assert.ok(B.followup(bid));
  await ask('سؤال ثانٍ لا يجب قبوله إطلاقًا');
  assert.equal(B.followup(bid).question, 'هل يمكن تقديم الشكوى إلكترونيًا؟');
  assert.equal((await post(`/admin/bookings/${bid}/followup`, { answer: 'نعم عبر المنصة.' })).flash.type, 'success');
  assert.match(await (await fetch(`${base}/b/${token}`)).text(), /نعم عبر المنصة/);

  // انتهاء مهلة السؤال
  const b2 = await bookPaid({ start: at('2026-12-13', '18:00'), phone: '0551112222' });
  assert.equal(b2.status, 200, b2.text);
  const p2 = db.get('SELECT * FROM payments ORDER BY id DESC');
  await webhook(paidEvent('evt_w2', H.simulatePay(p2.provider_invoice_id)));
  B.saveOpinion(p2.booking_id, { summary: 'ملخص', deliver: true }, adminId);
  time.setNowForTests(time.now() + 49 * 3600000);
  assert.equal(B.followupWindow(B.byId(p2.booking_id)).open, false);
});

test('حسابات تيك توك وسناب شات: تظهر في الرئيسية وبعد الحجز، وتُخفى إن لم تُضبط', async () => {
  H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1 });
  let home = await (await fetch(`${base}/`)).text();
  assert.match(home, /href="https:\/\/www\.tiktok\.com\/@i14i24"/, 'حساب المكتب الافتراضي على تيك توك');
  assert.match(home, /href="https:\/\/www\.snapchat\.com\/add\/i14i24"/, 'حساب المكتب الافتراضي على سناب شات');
  S.setMany({ social_tiktok: '', social_snapchat: '' });
  home = await (await fetch(`${base}/`)).text();
  assert.ok(!home.includes('social-strip'), 'لا تظهر أيقونات بلا حسابات مضبوطة');
  S.setMany({ social_tiktok: 'shahrani_law', social_snapchat: 'https://www.snapchat.com/add/shahrani.law' });
  home = await (await fetch(`${base}/`)).text();
  assert.match(home, /href="https:\/\/www\.tiktok\.com\/@shahrani_law"/);
  assert.match(home, /href="https:\/\/www\.snapchat\.com\/add\/shahrani\.law"/);
  assert.match(home, /ثقافتك القانونية تبدأ من هنا/);
  assert.match(home, /نقدّم الاستشارات ونرد على أسئلتكم القانونية/);
  assert.match(home, /rel="noopener noreferrer"/);

  const r = await bookFree({ phone: '0558000001' });
  const page = await (await fetch(`${base}${r.json.url}`)).text();
  assert.match(page, /class="social-card"/);
  assert.match(page, /تابع حساباتنا للرد على أسئلتك القانونية/);
  assert.match(page, /@shahrani\.law/);

  const social = H.mod('views/social');
  const [tk, sc] = social.PLATFORMS;
  assert.equal(social.normalizeAccount('@abc_1', tk), 'abc_1');
  assert.equal(social.normalizeAccount('', tk), '');
  assert.equal(social.normalizeAccount('https://www.tiktok.com/@x', tk), 'https://www.tiktok.com/@x');
  assert.equal(social.normalizeAccount('https://www.tiktok.com/@i14i24?_r=1&_t=ZS-9Bo0U4hou4S', tk), 'i14i24', 'تُزال معاملات التتبع');
  assert.equal(social.normalizeAccount('https://snapchat.com/t/gbsev7oG', sc), 'https://snapchat.com/t/gbsev7oG');
  assert.equal(social.normalizeAccount('https://www.snapchat.com/add/office.law?share=1', sc), 'office.law');
  assert.equal(social.normalizeAccount('https://evil.example/@x', tk), null);
  assert.equal(social.normalizeAccount('http://www.tiktok.com/@x', tk), null);
  assert.equal(social.normalizeAccount('javascript:alert(1)', tk), null);
  assert.equal(social.normalizeAccount('https://www.tiktok.com/@x', sc), null, 'رابط منصة أخرى');
  assert.equal(social.normalizeAccount('bad name', sc), null);
});

test('السعر الافتراضي 300 ريال شامل، ولا تُذكر الضريبة للعميل (المكتب غير مسجّل)', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1 });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base, { paid_price_halalas: 30000, vat_registered: false });
  S.resetCache();
  assert.deepEqual(S.priceBreakdown(), { subtotal: 30000, vat: 0, total: 30000, vatRate: 0 });
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /300 ريال/);
  assert.match(home, /الانتقال للدفع الآمن — 300 ريال/);
  assert.ok(!home.includes('ضريبة'), 'لا ذكر للضريبة في الصفحة الرئيسية ونموذج الدفع');
  await bookPaid({ start: at(DAY, '16:00') });
  const p = db.get('SELECT * FROM payments');
  assert.equal(p.amount_halalas, 30000);
  assert.equal(p.vat_halalas, 0);
  assert.equal(H.moyasar.invoices.get(p.provider_invoice_id).amount, 30000);
  await webhook(paidEvent('evt_300', H.simulatePay(p.provider_invoice_id)));
  const page = await (await fetch(`${base}/b/${B.accessToken(B.byId(p.booking_id))}`)).text();
  assert.match(page, /300 ريال — مدفوع/);
  assert.ok(!page.includes('ضريبة'), 'لا ذكر للضريبة في صفحة الحجز');
});

test('عبارة تحفيز الحجز تحت البطاقتين، والتنبيهات القانونية باقية داخل نموذج الحجز', async () => {
  const u = H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1 });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base, { vat_registered: false, paid_price_halalas: 30000 });
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /طلب استشارتك قد يحميك من أخطاء مكلفة/);
  assert.match(home, /اطلب استشارتك الآن واحمِ حقوقك/);
  assert.ok(!home.includes('class="tiles-note"'));
  assert.match(home, /وأعلم أن طلب الاستشارة لا يعني قبول الترافع أو التوكيل/, 'الإقرار باقٍ في نموذج الحجز');
  assert.match(home, /لا يتضمن وعدًا بنتيجة قضائية أو ضمان نجاح/, 'التنبيه باقٍ في خطوة المراجعة');
});

test('الملفات والمدينة والهوية إلزامية لإكمال الحجز في المجانية والمدفوعة، والهوية تُحفظ مشفّرة', async () => {
  const u = H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin', freeMorning: 1 });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base);

  // بلا ملفات
  const noFiles = await bookFree({ phone: '0559000001' }, []);
  assert.equal(noFiles.status, 400);
  assert.equal(noFiles.json.code, 'files_required');
  const paidNoFiles = await bookPaid({ start: at(DAY, '16:00') }, []);
  assert.equal(paidNoFiles.json.code, 'files_required');
  // بلا مدينة أو هوية، أو بهوية غير صحيحة
  assert.match((await bookFree({ phone: '0559000001', city: '' })).json.error, /المدينة/);
  assert.match((await bookFree({ phone: '0559000001', id_number: '' })).json.error, /رقم الهوية الوطنية مطلوب/);
  assert.match((await bookFree({ phone: '0559000001', id_type: '' })).json.error, /نوع الهوية/);
  assert.match((await bookFree({ phone: '0559000001', id_number: '1000000007' })).json.error, /غير صحيح/);
  assert.match((await bookFree({ phone: '0559000001', id_type: 'iqama', id_number: '1000000008' })).json.error, /يبدأ بالرقم 2/);
  assert.match((await bookPaid({ start: at(DAY, '16:00'), id_number: '' })).json.error, /مطلوب/);
  assert.equal(db.get('SELECT COUNT(*) c FROM bookings').c, 0);

  // إقامة وجواز سفر صالحان، وأكثر من ملف
  const many = Array.from({ length: 10 }, (_, i) => ({ name: `ملف-${i + 1}.pdf`, content: H.PDF }));
  const iq = await bookFree({ phone: '0559000002', id_type: 'iqama', id_number: '٢٠٠٠٠٠٠٠٠٦' }, many);
  assert.equal(iq.status, 200, iq.text);
  assert.equal(db.get('SELECT COUNT(*) c FROM documents WHERE booking_id = ?', B.byToken(tokenOf(iq.json.url)).id).c, 10);
  const tooMany = await bookFree({ phone: '0559000003' }, [...many, { name: 'x.pdf', content: H.PDF }]);
  assert.equal(tooMany.status, 400);
  const pp = await bookFree({ phone: '0559000004', id_type: 'passport', id_number: 'a1234567', city: 'جدة' });
  assert.equal(pp.status, 200, pp.text);

  // التخزين المشفّر والعرض المقنّع للعميل والكامل للمكتب
  const b = B.byToken(tokenOf(iq.json.url));
  assert.equal(b.client_city, 'الرياض');
  assert.equal(b.client_id_type, 'iqama');
  assert.ok(!b.client_id_enc.includes('2000000006') && b.client_id_enc.startsWith('enc:v1:'));
  assert.equal(B.clientIdNumber(b), '2000000006');
  const clientPage = await (await fetch(`${base}${iq.json.url}`)).text();
  assert.match(clientPage, /إقامة — ينتهي بـ 0006/);
  assert.ok(!clientPage.includes('2000000006'));
  const { cookie } = await login('admin@x.sa');
  const detail = await adminGet(cookie, `/admin/bookings/${b.id}`);
  assert.match(detail.text, /2000000006/);
  assert.match(detail.text, /الرياض/);
  // البحث برقم الهوية، ومطابقة الحجوزات بنفس الهوية عند مراجعة التعارض
  const found = await adminGet(cookie, '/admin/bookings?q=2000000006');
  assert.match(found.text, new RegExp(b.ref));
  time.setNowForTests(NOW + 2 * 86400000);
  B.cancelByClient(b);
  const again = await bookFree({ phone: '0559000009', name: 'اسم مختلف', id_type: 'iqama', id_number: '2000000006', date: '2026-12-08' });
  assert.equal(again.status, 200, again.text);
  const d2 = await adminGet(cookie, `/admin/bookings/${B.byToken(tokenOf(again.json.url)).id}`);
  assert.match(d2.text, new RegExp(`حجوزات أخرى بالاسم أو رقم الهوية نفسه[\\s\\S]*${b.ref}`));
});

test('ربط برنامج المكتب: مفتاح يُنشأ من اللوحة، وتغذية الحجوزات وبيانات العملاء والمستندات (قراءة فقط)', async () => {
  const u = H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin', freeMorning: 1 });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base, { paid_price_halalas: 30000, vat_registered: false });
  const api = (path, token) => fetch(`${base}/api/integration/v1${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

  assert.equal((await api('/ping')).status, 401);
  assert.equal((await api('/ping', 'lo_wrong')).status, 401);

  // إنشاء المفتاح من لوحة الإدارة: يظهر مرة واحدة ويُخزَّن مجزّأً
  const { cookie } = await login('admin@x.sa');
  const csrf = csrfOf((await adminGet(cookie, '/admin/integrations')).text);
  const created = await fetch(`${base}/admin/integrations/tokens`, {
    method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf, name: 'جهاز المكتب' }),
  });
  const token = (await created.text()).match(/id="new-token">(lo_[A-Za-z0-9_-]+)</)[1];
  assert.ok(!db.get('SELECT token_hash FROM integration_tokens').token_hash.includes(token));
  assert.ok(!(await adminGet(cookie, '/admin/integrations')).text.includes(token), 'لا يظهر المفتاح مرة أخرى');
  const ping = await (await api('/ping', token)).json();
  assert.equal(ping.ok, true);
  assert.equal(ping.apiVersion, 1);

  // حجز مجاني مؤكد + حجز مدفوع لم يكتمل دفعه
  const fr = await bookFree({ phone: '0551231234', name: 'سالم العتيبي', city: 'أبها', id_type: 'national', id_number: '1000000008', other_party: 'شركة س' });
  await bookPaid({ start: at(DAY, '16:00'), phone: '0559876543', name: 'نورة القحطاني', id_type: 'iqama', id_number: '2000000006' });
  let feed = await (await api('/changes?since=0', token)).json();
  assert.equal(feed.bookings.length, 1, 'الحجز المؤقت غير المدفوع لا يظهر');
  const f = feed.bookings[0];
  assert.equal(f.kind, 'free');
  assert.equal(f.method, 'phone');
  assert.equal(f.appStatus, 'confirmed');
  assert.deepEqual(
    { name: f.client.name, phone: f.client.phone, local: f.client.phoneLocal, city: f.client.city, idType: f.client.idType, idNumber: f.client.idNumber },
    { name: 'سالم العتيبي', phone: '+966551231234', local: '0551231234', city: 'أبها', idType: 'national', idNumber: '1000000008' },
  );
  assert.equal(f.otherParty, 'شركة س');
  assert.deepEqual({ date: f.schedule.date, time: f.schedule.time, dur: f.schedule.durationMin, period: f.schedule.period }, { date: DAY, time: '10:00', dur: 60, period: 'morning' });
  assert.equal(f.fee.mode, 'free');
  assert.equal(f.documents.length, 1);
  assert.match(f.adminUrl, /\/admin\/bookings\/\d+$/);

  // تحميل المستند بالمفتاح فقط
  const docRes = await api(f.documents[0].url.replace(`${base}/api/integration/v1`, ''), token);
  assert.equal(docRes.status, 200);
  assert.equal(docRes.headers.get('x-content-sha256'), f.documents[0].sha256);
  assert.equal((await api(`/documents/${f.documents[0].id}`)).status, 401);
  const pendingDoc = db.get("SELECT d.id FROM documents d JOIN bookings b ON b.id = d.booking_id WHERE b.kind = 'paid'").id;
  assert.equal((await api(`/documents/${pendingDoc}`, token)).status, 404, 'مستندات الحجز غير المؤكد لا تُتاح');

  // لا جديد بعد آخر رقم
  const cursor = feed.cursor;
  feed = await (await api(`/changes?since=${cursor}`, token)).json();
  assert.equal(feed.bookings.length, 0);

  // اكتمال الدفع → يظهر الحجز المدفوع بعد آخر رقم
  const p = db.get('SELECT * FROM payments');
  await webhook(paidEvent('evt_int', H.simulatePay(p.provider_invoice_id, { method: 'mada' })));
  feed = await (await api(`/changes?since=${cursor}`, token)).json();
  assert.equal(feed.bookings.length, 1);
  const pb = feed.bookings[0];
  assert.equal(pb.kind, 'paid');
  assert.equal(pb.method, 'video');
  assert.equal(pb.appStatus, 'confirmed');
  assert.deepEqual({ amt: pb.fee.amountHalalas, paid: pb.fee.paid, method: pb.fee.method }, { amt: 30000, paid: true, method: 'مدى' });
  assert.equal(pb.client.idTypeLabel, 'إقامة');
  assert.equal(pb.client.idNumber, '2000000006');
  assert.deepEqual({ time: pb.schedule.time, dur: pb.schedule.durationMin }, { time: '16:00', dur: 60 });
  assert.equal(pb.team.length, 1);

  // إلغاء الحجز المجاني يظهر كتحديث بحالة «ملغى»
  B.cancelByClient(B.byToken(tokenOf(fr.json.url)));
  feed = await (await api(`/changes?since=${feed.cursor}`, token)).json();
  assert.equal(feed.bookings.length, 1);
  assert.equal(feed.bookings[0].ref, f.ref);
  assert.equal(feed.bookings[0].appStatus, 'cancelled');

  // إلغاء المفتاح يوقف الوصول فورًا
  const tid = db.get('SELECT id FROM integration_tokens').id;
  await fetch(`${base}/admin/integrations/tokens/${tid}/revoke`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrf }),
  });
  assert.equal((await api('/ping', token)).status, 401);
});

test('تنبيه المكتب بالبريد والواتساب عند كل حجز جديد وإلغاء وسؤال توضيحي — دون تكرار ودون رقم الهوية', async () => {
  const u = H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin', freeMorning: 1 });
  H.addAvailability(u, 0, '16:00', '21:00');
  H.enablePaid(base, {
    paid_price_halalas: 30000, vat_registered: false,
    smtp_host: 'smtp.test', smtp_from: 'site@x.sa', office_notify_emails: 'office@x.sa, lawyer@x.sa', office_notify_whatsapp: '0551112222',
    whatsapp_phone_number_id: '123456', whatsapp_token: 'wa_test_token', whatsapp_template: 'new_booking', whatsapp_template_lang: 'ar',
  });
  const notify = H.mod('notify');
  const waitFor = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise((r) => setTimeout(r, 20)); };
  const officeMails = () => notify.sentEmails.filter((m) => m.to === 'office@x.sa');

  // حجز مجاني
  const fr = await bookFree({ phone: '0551231234', name: 'سالم العتيبي', city: 'أبها', id_number: '1000000008' });
  await waitFor(() => officeMails().length >= 1 && H.wa.messages.length >= 1);
  const m1 = officeMails()[0];
  assert.match(m1.subject, /^حجز استشارة مجانية جديد — F-\d+ — سالم العتيبي$/);
  assert.match(m1.body, /الجوال: 055 123 1234/);
  assert.match(m1.body, /المدينة: أبها/);
  assert.match(m1.body, /الفترة الصباحية/);
  assert.match(m1.body, /\/admin\/bookings\/\d+/);
  assert.ok(!m1.body.includes('1000000008'), 'لا يتضمن رقم الهوية');
  assert.equal(notify.sentEmails.filter((m) => m.to === 'lawyer@x.sa').length, 1, 'كل بريد في القائمة');
  const w1 = H.wa.messages[0];
  assert.equal(w1.phoneId, '123456');
  assert.equal(w1.to, '966551112222');
  assert.equal(w1.template.name, 'new_booking');
  assert.equal(w1.template.language.code, 'ar');
  const params = w1.template.components[0].parameters.map((p) => p.text);
  assert.equal(params.length, 4);
  assert.match(params[0], /حجز استشارة مجانية جديد F-\d+/);
  assert.match(params[1], /سالم العتيبي — 055 123 1234/);
  assert.ok(params.every((p) => !/\n/.test(p)), 'متغيرات القالب بلا أسطر جديدة');

  // لا تكرار لنفس الحدث
  const fid = B.byToken(tokenOf(fr.json.url)).id;
  await notify.office('free_booked', fid);
  assert.equal(officeMails().length, 1);
  assert.equal(H.wa.messages.length, 1);

  // حجز مدفوع بعد تأكيد الدفع
  await bookPaid({ start: at(DAY, '16:00'), phone: '0559876543', name: 'نورة القحطاني', id_type: 'iqama', id_number: '2000000006' });
  assert.equal(officeMails().length, 1, 'لا تنبيه قبل اكتمال الدفع');
  const p = db.get('SELECT * FROM payments');
  await webhook(paidEvent('evt_office', H.simulatePay(p.provider_invoice_id, { method: 'mada' })));
  await waitFor(() => officeMails().length >= 2);
  const m2 = officeMails()[1];
  assert.match(m2.subject, /^حجز استشارة موسعة مدفوعة جديد — P-\d+/);
  assert.match(m2.body, /المبلغ: 300 ريال — مدفوع عبر مدى/);
  assert.ok(!m2.body.includes('2000000006'));

  // إلغاء العميل للمجانية، وسؤال توضيحي
  await fetch(`${base}${fr.json.url}/cancel`, { method: 'POST', redirect: 'manual' });
  await waitFor(() => officeMails().length >= 3);
  assert.match(officeMails()[2].subject, /^ألغى العميل حجزه/);
  B.saveOpinion(p.booking_id, { summary: 'ملخص', deliver: true }, u);
  await fetch(`${base}/b/${B.accessToken(B.byId(p.booking_id))}/followup`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ question: 'هل يمكن رفع الدعوى إلكترونيًا؟' }),
  });
  await waitFor(() => officeMails().length >= 4);
  assert.match(officeMails()[3].subject, /^سؤال توضيحي جديد من العميل/);

  // فشل واتساب لا يعطّل الحجز، ويُسجَّل كفشل
  H.wa.fail = true;
  const r2 = await bookFree({ phone: '0557700000', date: '2026-12-07' });
  assert.equal(r2.status, 200);
  await waitFor(() => db.get("SELECT COUNT(*) c FROM notifications WHERE channel = 'whatsapp' AND status = 'failed'").c > 0);
  assert.match(db.get("SELECT error FROM notifications WHERE channel = 'whatsapp' AND status = 'failed'").error, /Template name/);

  // زر التجربة في لوحة الإدارة
  H.wa.fail = false;
  const { cookie } = await login('admin@x.sa');
  const csrf = csrfOf((await adminGet(cookie, '/admin/integrations')).text);
  const t = await fetch(`${base}/admin/integrations/test`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, kind: 'office' }),
  });
  const fl = JSON.parse(decodeURIComponent((t.headers.get('set-cookie') || '').match(/aflash=([^;]+)/)[1]));
  assert.equal(fl.type, 'success', fl.msg);
  assert.match(fl.msg, /office@x\.sa/);
  assert.match(fl.msg, /966551112222/);
});

test('السعة الثابتة للمكتب: 10 حجوزات صباحًا و10 مساءً، ثم قائمة الانتظار مع رسالة الاعتذار', async () => {
  S.setMany({ free_capacity_mode: 'fixed', free_fixed_capacity: 10 });
  assert.equal(S.DEFAULTS.free_capacity_mode, 'fixed');
  assert.equal(S.DEFAULTS.free_fixed_capacity, 10);
  H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1, freeEvening: 1 });
  assert.equal(A.freePeriodStatus(DAY, 'morning').capacity, 10);
  assert.equal(A.freePeriodStatus(DAY, 'evening').capacity, 10);
  for (let i = 0; i < 10; i++) {
    const r = await bookFree({ phone: `05610000${String(i).padStart(2, '0')}` });
    assert.equal(r.json.status, 'confirmed', r.text);
  }
  const full = await bookFree({ phone: '0561000099' });
  assert.equal(full.json.code, 'period_unavailable');
  assert.equal(full.json.waitlistAllowed, true);
  const days = await (await fetch(`${base}/api/free/days`)).json();
  const m = days.days.find((d) => d.date === DAY).periods.find((p) => p.period === 'morning');
  assert.equal(m.reason, 'full');
  assert.equal(m.waitlistAllowed, true);
  // المسائية مستقلة: 10 أخرى
  assert.equal(A.freePeriodStatus(DAY, 'evening').remaining, 10);
  // الحادي عشر يُسجَّل في قائمة الانتظار ويرى رسالة الاعتذار
  const wl = await bookFree({ phone: '0561000099', waitlist: '1' });
  assert.equal(wl.json.status, 'waitlist');
  const page = await (await fetch(`${base}${wl.json.url}`)).text();
  assert.match(page, /أنت في قائمة الانتظار/);
  assert.match(page, /إذا لم يتم التواصل معك، فنعتذر منك لكثرة حجوزات الاستشارات في هذا اليوم/);
  assert.equal(A.freePeriodStatus(DAY, 'morning').booked, 10);
  // في الوضع الثابت تبقى الفترة مفتوحة حتى آخر موعد ممكن فيها
  S.setMany({ free_fixed_capacity: 12 });
  time.setNowForTests(at(DAY, '10:45'));
  assert.equal((await bookFree({ phone: '0561000098' })).json.status, 'confirmed');
  assert.equal((await bookFree({ phone: '0561000097' })).json.status, 'confirmed');
  time.setNowForTests(at(DAY, '10:51'));
  assert.equal(A.freePeriodStatus(DAY, 'morning').reason, 'ended');
});

test('الحجز المجاني لنفس اليوم فقط (الإعداد الافتراضي): لا تُعرض ولا تُقبل أيام أخرى', async () => {
  S.setMany({ free_days_ahead: S.DEFAULTS.free_days_ahead });
  assert.equal(S.DEFAULTS.free_days_ahead, 1);
  H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1, freeEvening: 1 });
  const days = await (await fetch(`${base}/api/free/days`)).json();
  assert.deepEqual(days.days.map((d) => d.date), [DAY]);
  const tomorrow = await bookFree({ phone: '0563000001', date: '2026-12-07' });
  assert.equal(tomorrow.status, 400);
  assert.equal(tomorrow.json.code, 'period_unavailable');
  assert.equal((await bookFree({ phone: '0563000002', period: 'evening' })).json.status, 'confirmed');
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /الاستشارة المجانية تُحجز لنفس اليوم فقط/);
  assert.match(home, /نتصل بك حسب ترتيب الحجوزات/);
  // بعد انتهاء فترات اليوم لا يوجد ما يُحجز حتى يوم العمل التالي
  time.setNowForTests(at(DAY, '18:55'));
  assert.equal((await (await fetch(`${base}/api/free/days`)).json()).days.length, 0);
  time.setNowForTests(at('2026-12-07', '08:00'));
  assert.deepEqual((await (await fetch(`${base}/api/free/days`)).json()).days.map((d) => d.date), ['2026-12-07']);
});

test('الفترة المجانية تظهر للعميل «صباحًا/مساءً» دون أي وقت محدد', async () => {
  S.setMany({
    free_morning_start: S.DEFAULTS.free_morning_start, free_morning_end: S.DEFAULTS.free_morning_end,
    free_evening_start: S.DEFAULTS.free_evening_start, free_evening_end: S.DEFAULTS.free_evening_end,
    smtp_host: 'smtp.test', smtp_from: 'site@x.sa', office_notify_emails: 'office@x.sa',
  });
  assert.deepEqual([S.DEFAULTS.free_morning_start, S.DEFAULTS.free_morning_end, S.DEFAULTS.free_evening_start, S.DEFAULTS.free_evening_end], ['08:00', '14:00', '16:00', '22:00']);
  H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1, freeEvening: 1 });
  const timeRe = /\d{1,2}:\d{2}\s*[صم]/;
  const home = await (await fetch(`${base}/`)).text();
  const periods = home.slice(home.indexOf('id="f-periods"'), home.indexOf('id="f-full"'));
  assert.match(periods, /صباحًا/);
  assert.ok(!timeRe.test(periods), 'أزرار الفترات بلا أوقات');
  const r = await bookFree({ phone: '0564000001' });
  const page = await (await fetch(`${base}${r.json.url}`)).text();
  const main = page.slice(page.indexOf('<main'), page.indexOf('</main>'));
  assert.match(main, /الفترة الصباحية/);
  assert.ok(!timeRe.test(main), 'صفحة الحجز بلا أوقات');
  const notify = H.mod('notify');
  const b = B.byToken(tokenOf(r.json.url));
  assert.ok(!timeRe.test(notify.messageFor('free_confirmed', b).body), 'رسالة العميل بلا أوقات');
  const waitFor = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise((res) => setTimeout(res, 20)); };
  await waitFor(() => notify.sentEmails.length > 0);
  assert.match(notify.sentEmails[0].body, /الموعد: .* — الفترة الصباحية\n/);
  // الحد الداخلي ما زال يغلق الحجز عند نهاية الفترة
  time.setNowForTests(at(DAY, '13:55'));
  assert.equal(A.freePeriodStatus(DAY, 'morning').reason, 'ended');
  assert.equal(A.freePeriodStatus(DAY, 'evening').bookable, true);
});

test('الصلاحيات: التقويم للجميع دون بيانات العملاء، وإخفاء المزايا لكل عضو، ومسؤول الحجوزات تصله التنبيهات', async () => {
  const admin = H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin', acceptsPaid: 0 });
  const lead = H.addUser({ name: 'خالد', email: 'khaled@x.sa' });
  const other = H.addUser({ name: 'سعد', email: 'saad@x.sa' });
  H.addAvailability(lead, 0, '16:00', '21:00');
  H.enablePaid(base, { paid_price_halalas: 30000, vat_registered: false, smtp_host: 'smtp.test', smtp_from: 'site@x.sa', office_notify_emails: '' });
  const perms = H.mod('perms');
  const notify = H.mod('notify');
  assert.deepEqual([...perms.permsOf(db.get('SELECT * FROM users WHERE id = ?', other))].sort(), [...perms.DEFAULT_CONSULTANT].sort());

  // حجز مدفوع مؤكد مسند إلى خالد
  await bookPaid({ start: at(DAY, '16:00'), name: 'نورة القحطاني' });
  const p = db.get('SELECT * FROM payments');
  await webhook(paidEvent('evt_perm', H.simulatePay(p.provider_invoice_id)));
  const bid = p.booking_id;
  assert.equal(B.members(bid)[0].id, lead);

  // سعد (الافتراضي): يرى الموعد في التقويم دون اسم العميل ولا يفتح الحجز
  const s1 = await login('saad@x.sa');
  const cal = await adminGet(s1.cookie, `/admin/calendar?start=${DAY}`);
  assert.match(cal.text, /محجوز/);
  assert.match(cal.text, /خالد/);
  assert.ok(!cal.text.includes('نورة القحطاني'), 'لا تظهر بيانات العميل');
  assert.ok(!cal.text.includes(`/admin/bookings/${bid}"`));
  assert.equal((await adminGet(s1.cookie, `/admin/bookings/${bid}`)).status, 404);
  assert.ok(!(await adminGet(s1.cookie, '/admin')).text.includes('href="/admin/payments"'), 'المدفوعات مخفية');
  assert.equal((await adminGet(s1.cookie, '/admin/payments')).status, 403);

  // المدير يمنح سعد «جميع الحجوزات» ويحجب عنه «المستندات»، ويجعل خالد مسؤول الحجوزات
  const a = await login('admin@x.sa');
  const csrf = csrfOf((await adminGet(a.cookie, '/admin')).text);
  const saveUser = (id, extra) => fetch(`${base}/admin/team/${id}`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: a.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams([['_csrf', csrf], ['name', extra.name], ['email', extra.email], ['role', 'consultant'], ['active', '1'], ['is_consultant', '1'], ['accepts_paid', '1'],
      ...extra.perms.map((k) => ['perm', k]), ...(extra.manager ? [['is_booking_manager', '1']] : [])]),
  });
  await saveUser(other, { name: 'سعد', email: 'saad@x.sa', perms: ['calendar_all', 'bookings_all', 'opinions'] });
  await saveUser(lead, { name: 'خالد', email: 'khaled@x.sa', perms: ['calendar_all', 'documents', 'opinions', 'instant'], manager: true });
  const saad = db.get('SELECT * FROM users WHERE id = ?', other);
  assert.deepEqual(JSON.parse(saad.permissions), ['calendar_all', 'bookings_all', 'opinions']);
  assert.equal(perms.bookingManager().id, lead);

  // سعد الآن يفتح الحجز ويرى العميل، لكن دون روابط مستندات أو تفاصيل دفع أو إلغاء
  const d = await adminGet(s1.cookie, `/admin/bookings/${bid}`);
  assert.equal(d.status, 200);
  assert.match(d.text, /نورة القحطاني/);
  assert.match(d.text, /تفاصيل الدفع مخفية لحسابك/);
  assert.ok(!d.text.includes('href="/files/'));
  assert.ok(!d.text.includes('إلغاء الحجز</summary>'));
  const doc = db.get('SELECT id FROM documents WHERE booking_id = ?', bid);
  B.setConflict(bid, 'clear', null, admin);
  const sec = H.mod('security');
  assert.equal((await fetch(`${base}${sec.signFileLink(doc.id, `u${other}`)}`, { headers: { Cookie: s1.cookie } })).status, 403);
  const csrfS = csrfOf(d.text);
  const resch = await fetch(`${base}/admin/bookings/${bid}/reschedule`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: s1.cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ _csrf: csrfS, date: '2026-12-13', time: '16:00' }),
  });
  assert.equal(resch.status, 403, 'لا يعدّل المواعيد دون صلاحية الإدارة');

  // خالد مسؤول الحجوزات: يدير الحجوزات، وتصله تنبيهات الحجز الجديد على بريده
  const k = await login('khaled@x.sa');
  const kd = await adminGet(k.cookie, `/admin/bookings/${bid}`);
  assert.match(kd.text, /إلغاء الحجز<\/summary>/);
  assert.match((await adminGet(k.cookie, '/admin')).text, /مسؤول الحجوزات/);
  H.addUser({ name: 'مناوب', email: 'duty@x.sa', freeMorning: 1 });
  await bookFree({ phone: '0565000001', name: 'سالم' });
  const waitFor = async (fn) => { for (let i = 0; i < 50 && !fn(); i++) await new Promise((r) => setTimeout(r, 20)); };
  await waitFor(() => notify.sentEmails.some((m) => m.to === 'khaled@x.sa' && /حجز استشارة مجانية جديد/.test(m.subject)));
  assert.ok(notify.sentEmails.some((m) => m.to === 'khaled@x.sa' && /حجز استشارة مجانية جديد/.test(m.subject)), 'وصل التنبيه لمسؤول الحجوزات');
  const integ = await adminGet(a.cookie, '/admin/integrations');
  assert.match(integ.text, /مسؤول الحجوزات: <strong>خالد<\/strong>/);
  // مسؤول واحد فقط
  await saveUser(other, { name: 'سعد', email: 'saad@x.sa', perms: ['calendar_all'], manager: true });
  assert.equal(db.get('SELECT COUNT(*) c FROM users WHERE is_booking_manager = 1').c, 1);
  assert.equal(perms.bookingManager().id, other);
});

test('مواعيد الموسعة داخل الدوام الرسمي فقط: 8 ص – 2 م و4 م – 10 م، والجدول الخاص يُقيَّد بالدوام', async () => {
  assert.deepEqual(S.DEFAULTS.paid_office_hours, [{ start: '08:00', end: '14:00' }, { start: '16:00', end: '22:00' }]);
  H.enablePaid(base, { paid_min_notice_min: 0 });
  time.setNowForTests(at(DAY, '06:00'));
  const a = H.addUser({ name: 'أحمد', email: 'a@x.sa' }); // بلا جدول خاص ← الدوام الرسمي كاملًا
  let slots = A.paidSlotsForDate(DAY).map((x) => time.fmtTime(x.startMs));
  assert.equal(slots[0], '8:00 ص');
  assert.ok(slots.includes('1:00 م') && !slots.includes('1:30 م'), 'آخر موعد صباحي 1:00 (ينتهي 2:00)');
  assert.ok(!slots.some((t) => ['2:00 م', '2:30 م', '3:00 م', '3:30 م'].includes(t)), 'لا مواعيد بين 2 و4');
  assert.ok(slots.includes('4:00 م') && slots.includes('9:00 م') && !slots.includes('9:30 م'), 'آخر موعد مسائي 9:00');
  assert.equal(slots.length, 11 + 11);
  // جدول خاص خارج الدوام يُقيَّد به
  H.addAvailability(a, 0, '06:00', '10:00');
  slots = A.paidSlotsForDate(DAY).map((x) => time.fmtTime(x.startMs));
  assert.deepEqual(slots, ['8:00 ص', '8:30 ص', '9:00 ص']);
  // الجمعة ليست يوم عمل
  assert.equal(A.paidSlotsForDate('2026-12-11').length, 0);
  // تعديل الدوام من اللوحة
  H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin', acceptsPaid: 0 });
  const { cookie } = await login('admin@x.sa');
  const page = await adminGet(cookie, '/admin/settings');
  assert.match(page.text, /name="oh1_start" value="08:00"/);
  assert.match(page.text, /name="oh2_end" value="22:00"/);
});

test('رقم الترخيص وموقع المكتب على الخريطة في أسفل الصفحة', async () => {
  assert.equal(S.DEFAULTS.office_map_url, 'https://maps.app.goo.gl/gFHcrmD8iEz6Qrpj7');
  let home = await (await fetch(`${base}/`)).text();
  assert.match(home, /href="https:\/\/maps\.app\.goo\.gl\/gFHcrmD8iEz6Qrpj7"[^>]*target="_blank" rel="noopener noreferrer"/);
  assert.match(home, /موقع مكتبنا على الخريطة/);
  assert.equal(S.DEFAULTS.office_license, '481664');
  assert.match(home, /ترخيص المحاماة رقم: <span class="ltr">481664<\/span>/);
  const header = home.slice(home.indexOf('<header'), home.indexOf('</header>'));
  assert.match(header, /brand-license">ترخيص المحاماة رقم: <span class="ltr">481664/, 'الترخيص في الترويسة تحت الاسم');
  // الحفظ من لوحة الإدارة
  H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin' });
  const { cookie } = await login('admin@x.sa');
  const page = await adminGet(cookie, '/admin/settings');
  const csrf = csrfOf(page.text);
  const s0 = S.getAll();
  const save = (extra) => fetch(`${base}/admin/settings`, {
    method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      _csrf: csrf, price: '300', vat_rate: '15', paid_duration_min: '60', paid_buffer_min: '15', paid_slot_step_min: '30', paid_min_notice_min: '180',
      paid_days_ahead: '30', hold_minutes: '15', opinion_business_days: '3', followup_hours: '48', reminder_hours: '24,1', office_name: s0.office_name,
      categories: s0.categories.join('\n'), scope_text: s0.scope_text, cancellation_text: s0.cancellation_text, privacy_text: s0.privacy_text, terms_text: s0.terms_text,
      oh1_start: '08:00', oh1_end: '14:00', oh2_start: '16:00', oh2_end: '22:00', ...extra,
    }),
  });
  await save({ office_license: '٤٥٦٧٨', office_map_url: 'https://maps.app.goo.gl/AbC123?g_st=ic' });
  assert.equal(S.getSetting('office_license'), '45678');
  assert.equal(S.getSetting('office_map_url'), 'https://maps.app.goo.gl/AbC123');
  home = await (await fetch(`${base}/`)).text();
  assert.match(home, /ترخيص المحاماة رقم: <span class="ltr">45678<\/span>/);
  assert.match(home, /href="https:\/\/maps\.app\.goo\.gl\/AbC123"/);
  const bad = await save({ office_license: '1', office_map_url: 'https://evil.example/maps' });
  const fl = JSON.parse(decodeURIComponent((bad.headers.get('set-cookie') || '').match(/aflash=([^;]+)/)[1]));
  assert.equal(fl.type, 'error');
  assert.equal(S.getSetting('office_map_url'), 'https://maps.app.goo.gl/AbC123');
});

test('الواجهة العامة بألوان التجربة الافتتاحية: الرئيسية داكنة وميزاتها مرقّمة، ولوحة الإدارة على حالها', async () => {
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /<link rel="stylesheet" href="\/css\/night\.css/);
  assert.match(home, /<script src="\/js\/fx\.js[^"]*"><\/script>/);
  assert.match(home, /<canvas id="dust" class="dust" aria-hidden="true">/);
  assert.match(home, /<meta name="theme-color" content="#0d120c">/);
  assert.match(home, /\/img\/emblem-light\.png/);
  assert.match(home, /id="free-card"[^>]*data-fx="right"/);
  assert.match(home, /id="paid-card"[^>]*data-fx[ >]/);
  assert.match(home, /id="comp-card"[^>]*data-fx="left"/);
  assert.match(home, /<span class="fnum" aria-hidden="true">01<\/span><span>اتصال هاتفي من المكتب<\/span>/);
  assert.match(home, /<li class="no"><span class="fnum" aria-hidden="true">—<\/span><span>لا تشمل رأيًا مكتوبًا أو صياغة مستندات<\/span>/);
  assert.doesNotMatch(home, /style=/, 'لا أنماط مضمّنة (CSP)');
  for (const f of ['/css/night.css', '/js/fx.js', '/img/emblem-light.png']) assert.equal((await fetch(base + f)).status, 200, f);
  const login = await (await fetch(`${base}/admin/login`)).text();
  assert.doesNotMatch(login, /night\.css|fx\.js|id="dust"/, 'لوحة الإدارة بألوانها الفاتحة');
});

test('التجربة الافتتاحية ثلاثية الأبعاد بالتمرير: الصفحة والملف المبني متاحان', async () => {
  const r = await fetch(`${base}/intro`);
  assert.equal(r.status, 200);
  const page = await r.text();
  assert.match(page, /<html lang="ar" dir="rtl">/);
  assert.match(page, /\/js\/intro\.bundle\.js/);
  assert.match(page, /ترخيص المحاماة رقم: <span dir="ltr">481664/);
  assert.match(page, /id="scroll" class="scroll-spacer"/, 'مسافة التمرير');
  assert.match(page, /id="c-num"[^>]*>001</, 'عدّاد البطاقات');
  assert.match(page, /href="\/#paid-card"[^>]*>الاستشارة الموسعة — 300 ريال</);
  assert.doesNotMatch(page, /style=/, 'لا أنماط مضمّنة (CSP)');
  const js = await fetch(`${base}/js/intro.bundle.js`);
  assert.equal(js.status, 200);
  const code = await js.text();
  assert.ok(code.length > 100000, 'Three.js مضمّن في الملف المبني');
  assert.match(code, /ScrollTrigger/, 'GSAP ScrollTrigger مضمّن');
});

test('الصفحة الرئيسية: ثلاث بطاقات — المجانية ثم الموسعة المميزة «الأكثر طلبًا» في الوسط ثم الشاملة', async () => {
  H.addUser({ name: 'م', email: 'a@x.sa', freeMorning: 1, freeEvening: 1 });
  H.enablePaid(base, { paid_price_halalas: 30000, vat_registered: false });
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /10 دقائق لتحديد الاتجاه، و60 دقيقة لدراسة التفاصيل، و90 دقيقة لحل متكامل\./);
  assert.match(home, /class="tiles tiles-3"/);
  // ترتيب DOM (RTL): المجانية يمينًا، الموسعة في الوسط، الشاملة يسارًا
  const iFree = home.indexOf('id="free-card"');
  const iPaid = home.indexOf('id="paid-card"');
  const iComp = home.indexOf('id="comp-card"');
  assert.ok(iFree > 0 && iFree < iPaid && iPaid < iComp, 'ترتيب البطاقات');
  assert.match(home, /class="tile tile-paid tile-featured" id="paid-card"[^>]*>\s*<p class="tile-ribbon">الأكثر طلبًا<\/p>/);
  assert.equal((home.match(/tile-ribbon/g) || []).length, 1, 'شارة واحدة فقط');
  // نصوص البطاقات
  for (const t of ['لمن يحتاج توجيهًا أوليًا سريعًا', 'اتصال هاتفي — 10 دقائق', 'توجيه أولي لتحديد الخطوة التالية', 'لا تشمل المتابعة بعد المكالمة', 'احجز استشارة مجانية',
    'لمن يحتاج دراسة أعمق وخطوات واضحة', 'مكالمة مرئية — 60 دقيقة', 'ملخص مكتوب بالرأي القانوني والخطوات العملية خلال 3 أيام عمل', 'اختر موعدك واحجز الاستشارة',
    'لمن يحتاج حلًّا متكاملًا وأولوية في التنفيذ', 'حضوري أو مرئي — 90 دقيقة', '900 ريال', 'أولوية الحجز: نفس اليوم أو اليوم التالي', 'صياغة مستند واحد (إنذار، خطاب، أو رد)',
    'متابعة واستفسارات لمدة 14 يومًا', 'مذكرة رأي قانوني تفصيلية موقّعة خلال 3 أيام عمل', 'اطلب الاستشارة الشاملة']) {
    assert.ok(home.includes(t), t);
  }
  assert.match(home, /<li class="hl">[\s\S]{0,200}✓[\s\S]{0,40}يُخصم مبلغ الاستشارة من الأتعاب عند توكيل المكتب في القضية/);
  // الزر الممتلئ للوسطى فقط، والمحددان للبقية
  assert.match(home, /class="btn btn-gold" data-open="paid"/);
  assert.match(home, /class="btn btn-outline" data-open="free"/);
  assert.match(home, /class="btn btn-outline" data-open="comp"/);
  // ترتيب الجوال: الموسعة ثم الشاملة ثم المجانية
  const css = await (await fetch(`${base}/css/night.css`)).text();
  assert.match(css, /\.tiles-3\s*\.tile-featured\s*\{[^}]*order:\s*-2/);
  assert.match(css, /\.tiles-3\s*\.tile-comp\s*\{[^}]*order:\s*-1/);
  // نموذج الحجز: اختيار الحضور أو المرئي ورابط الخريطة
  assert.match(home, /data-attendance="in_person"/);
  assert.match(home, /data-attendance="video"/);
  assert.match(home, /id="p-att-map"[^>]*hidden/);
  // تعطيل الشاملة من الإعدادات يخفي بطاقتها ويعيد شبكة البطاقتين
  S.setMany({ comp_enabled: false });
  const home2 = await (await fetch(`${base}/`)).text();
  assert.ok(!home2.includes('id="comp-card"'));
  assert.ok(!home2.includes('90 دقيقة لحل متكامل'));
});

test('الاستشارة الشاملة: 900 ريال و90 دقيقة، مواعيد اليوم والغد فقط، اختيار الحضور، ومتابعة متعددة لمدة 14 يومًا', async () => {
  H.addUser({ name: 'المستشار', email: 'a@x.sa', phone: '966500000001', role: 'admin' });
  H.enablePaid(base, { paid_price_halalas: 30000, vat_registered: false, office_address: 'الرياض — حي النرجس', office_map_url: 'https://maps.app.goo.gl/test123' });
  const notify = H.mod('notify');
  const integration = H.mod('integration');

  // الخيارات: أولوية — اليوم (الأحد) والغد فقط، ولا «استشر الآن»
  const o = await (await fetch(`${base}/api/paid/options?pkg=comprehensive`)).json();
  assert.equal(o.pkg, 'comprehensive');
  assert.equal(o.priority, true);
  assert.equal(o.instant.available, false);
  assert.deepEqual(o.days.map((d) => d.date), [DAY, '2026-12-07']);
  const ext = await (await fetch(`${base}/api/paid/options`)).json();
  assert.ok(ext.days.length > 2, 'الموسعة تُحجز لأيام قادمة أكثر');
  assert.equal((await (await fetch(`${base}/api/paid/slots?date=2026-12-08&pkg=comprehensive`)).json()).slots.length, 0);
  assert.ok((await (await fetch(`${base}/api/paid/slots?date=2026-12-08`)).json()).slots.length > 0);
  // مدة الموعد 90 دقيقة ويقع داخل الدوام
  const slots = A.paidSlotsForDate(DAY, S.getAll(), time.now(), 'comprehensive');
  assert.ok(slots.length > 0);
  for (const x of slots) assert.equal(x.endMs - x.startMs, 90 * 60000);
  assert.ok(!slots.some((x) => x.startMs === at(DAY, '13:00')), 'لا يتجاوز نهاية الفترة الأولى (2 م)');
  assert.ok(slots.some((x) => x.startMs === at(DAY, '12:30')));

  // طريقة الاستشارة إلزامية للشاملة
  const noAtt = await bookPaid({ pkg: 'comprehensive', start: at(DAY, '16:00') });
  assert.equal(noAtt.status, 400);
  assert.equal(noAtt.json.code, 'attendance_required');
  // موعد بعد الغد مرفوض للشاملة
  const late = await bookPaid({ pkg: 'comprehensive', attendance: 'video', start: at('2026-12-08', '16:00') });
  assert.equal(late.status, 400);
  assert.equal(late.json.code, 'slot_taken');

  // حجز حضوري ودفع 900 ريال عبر بوابة الدفع نفسها
  const r = await bookPaid({ pkg: 'comprehensive', attendance: 'in_person', mode: 'instant', start: at(DAY, '16:00') });
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.ref, /^C-\d{6}$/);
  const p = db.get('SELECT * FROM payments');
  assert.equal(p.amount_halalas, 90000);
  const b0 = B.byId(p.booking_id);
  assert.equal(b0.package, 'comprehensive');
  assert.equal(b0.attendance, 'in_person');
  assert.equal(b0.mode, 'scheduled', 'الشاملة لا تكون فورية');
  assert.equal(b0.end_at - b0.start_at, 90 * 60000);
  assert.equal(b0.total_halalas, 90000);
  const call = H.moyasar.calls.find((c) => c.method === 'POST' && c.url === '/invoices');
  assert.match(call.body.description, /استشارة قانونية شاملة/);
  const pay = H.simulatePay(p.provider_invoice_id, { method: 'mada' });
  assert.equal((await webhook(paidEvent('evt_c1', pay))).json.result, 'confirmed');
  const b1 = B.byId(b0.id);
  assert.equal(b1.status, 'confirmed');
  assert.equal(b1.meeting_room, null, 'الحضوري لا يحتاج غرفة اجتماع');
  assert.equal(H.mod('meetings').meetingReady(b1), false);

  // الموعد محجوز 90 دقيقة + الفاصل: لا يظهر 5:00 م للموسعة
  const ts = (await (await fetch(`${base}/api/paid/slots?date=${DAY}`)).json()).slots.map((x) => x.time);
  assert.ok(!ts.includes('5:00 م') && !ts.includes('5:30 م') && ts.includes('6:00 م'));

  // صفحة العميل: العنوان ورابط الخريطة بدل رابط الاجتماع، ومستحقات الباقة
  const token = B.accessToken(b1);
  const page1 = await (await fetch(`${base}/b/${token}`)).text();
  assert.match(page1, /تأكيد حجز استشارتك الشاملة حضوريًا في مقر المكتب/);
  assert.match(page1, /<h2>مكان الاستشارة<\/h2>/);
  assert.match(page1, /href="https:\/\/maps\.app\.goo\.gl\/test123"[^>]*>موقع مكتبنا على الخريطة/);
  assert.ok(!page1.includes('الاجتماع المرئي'));
  assert.match(page1, /الاستشارة الشاملة \(90 دقيقة\)/);
  assert.match(page1, /صياغة مستند واحد \(إنذار، خطاب، أو رد\)/);
  assert.match(page1, /تبدأ بعد موعد الاستشارة وتستمر 14 يومًا/);

  // الرسائل: الحضوري يتضمن العنوان والخريطة
  const msg = notify.messageFor('paid_confirmed', b1);
  assert.match(msg.subject, /تأكيد حجز الاستشارة الشاملة C-/);
  assert.match(msg.body, /حضوريًا في مقر المكتب \(الرياض — حي النرجس\)/);
  assert.match(msg.body, /موقع مكتبنا على الخريطة: https:\/\/maps\.app\.goo\.gl\/test123/);
  assert.match(notify.messageFor('paid_reminder', b1).body, /تذكير بموعد استشارتك الشاملة/);
  assert.match(notify.messageFor('opinion_delivered', b1).body, /مذكرة الرأي القانوني الموقّعة[\s\S]*حتى /);
  const om = notify.officeMessage('paid_confirmed', b1);
  assert.match(om.subject, /حجز استشارة شاملة مدفوعة جديد/);
  assert.match(om.body, /الباقة: الاستشارة الشاملة/);
  assert.match(om.body, /طريقة الاستشارة: حضوريًا في مقر المكتب/);

  // المتابعة: لا تبدأ قبل الموعد
  const ask = (q) => fetch(`${base}/b/${token}/followup`, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ question: q }) });
  await ask('سؤال قبل موعد الاستشارة عن تفاصيل القضية');
  assert.equal(B.followups(b1.id).length, 0);
  // بعد الاستشارة: سؤال، ثم لا يُقبل آخر حتى الرد، ثم سؤال ثانٍ (دون انتظار الرأي المكتوب)
  time.setNowForTests(at(DAY, '18:00'));
  await ask('ما المهلة النظامية لرفع الدعوى في موضوعي؟');
  assert.equal(B.followups(b1.id).length, 1);
  await ask('سؤال ثانٍ قبل الرد على الأول يجب ألا يُقبل');
  assert.equal(B.followups(b1.id).length, 1);
  assert.equal(B.followupWindow(B.byId(b1.id)).reason, 'pending');
  B.answerFollowup(b1.id, 'المهلة ثلاثون يومًا من تاريخ التبليغ.', db.get('SELECT id FROM users').id);
  time.setNowForTests(at('2026-12-10', '10:00'));
  await ask('هل يلزم إرفاق أصل العقد مع الإنذار؟');
  const fus = B.followups(b1.id);
  assert.equal(fus.length, 2);
  assert.equal(fus[0].answer, 'المهلة ثلاثون يومًا من تاريخ التبليغ.');
  const page2 = await (await fetch(`${base}/b/${token}`)).text();
  assert.match(page2, /المتابعة والاستفسارات/);
  assert.match(page2, /استفسارك \(1\)[\s\S]*رد المكتب[\s\S]*استفسارك \(2\)/);
  B.answerFollowup(b1.id, 'نعم، يُرفق نسخة منه.', db.get('SELECT id FROM users').id);
  // تنتهي المتابعة بعد 14 يومًا من الاستشارة
  time.setNowForTests(at(DAY, '17:30') + 14 * time.DAY_MS + 60000);
  assert.equal(B.followupWindow(B.byId(b1.id)).reason, 'expired');

  // لوحة الإدارة: النوع والتصفية والتفاصيل والإجابة
  const { cookie } = await login('a@x.sa');
  const list = await adminGet(cookie, '/admin/bookings?kind=comprehensive');
  assert.match(list.text, /<td>شاملة — حضوري<\/td>/);
  assert.ok(!(await adminGet(cookie, '/admin/bookings?kind=paid')).text.includes(b1.ref), 'تصفية «موسعة» لا تشمل الشاملة');
  const det = await adminGet(cookie, `/admin/bookings/${b1.id}`);
  assert.match(det.text, /<dt>الباقة<\/dt><dd>الاستشارة الشاملة<\/dd>/);
  assert.match(det.text, /مستحقات الاستشارة الشاملة/);
  assert.match(det.text, /<h2>مكان الاستشارة<\/h2>/);
  assert.match(det.text, /المتابعة والاستفسارات \(2\)/);

  // تكامل برنامج المكتب
  const v = integration.bookingView(B.byId(b1.id), base);
  assert.equal(v.method, 'in_person');
  assert.equal(v.package, 'comprehensive');
  assert.equal(v.attendance, 'in_person');
  assert.match(v.title, /^استشارة شاملة \(حضوري\) — C-/);
  assert.equal(v.followups.length, 2);
  assert.equal(v.schedule.durationMin, 90);
  assert.equal(v.fee.amountHalalas, 90000);
});

test('الشاملة المرئية تُنشئ غرفة اجتماع، وإعداداتها تُحفظ من لوحة الإدارة', async () => {
  H.addUser({ name: 'المدير', email: 'admin@x.sa', role: 'admin' });
  H.enablePaid(base, { paid_price_halalas: 30000, vat_registered: false });
  const r = await bookPaid({ pkg: 'comprehensive', attendance: 'video', start: at('2026-12-07', '09:00') });
  assert.equal(r.status, 200, r.text);
  const p = db.get('SELECT * FROM payments');
  await webhook(paidEvent('evt_v1', H.simulatePay(p.provider_invoice_id)));
  const b = B.byId(p.booking_id);
  assert.equal(b.status, 'confirmed');
  assert.ok(b.meeting_room, 'غرفة اجتماع خاصة للمرئية');
  assert.equal(H.mod('integration').bookingView(b, base).method, 'video');

  const { cookie } = await login('admin@x.sa');
  const sp = await adminGet(cookie, '/admin/settings');
  assert.match(sp.text, /<h2>الاستشارة الشاملة<\/h2>/);
  assert.match(sp.text, /name="comp_price"[^>]*value="900"/);
  const csrf = csrfOf(sp.text);
  const s0 = S.getAll();
  const fields = {
    _csrf: csrf, paid_enabled: '1', price: '300', vat_rate: '15', vat_number: '',
    paid_duration_min: '60', paid_buffer_min: '15', paid_slot_step_min: '30', paid_min_notice_min: '180', paid_days_ahead: '30',
    hold_minutes: '15', opinion_business_days: '3', followup_hours: '48', reminder_hours: '24,1',
    office_name: s0.office_name, office_phone: '', office_email: '', office_address: '', office_license: '',
    categories: s0.categories.join('\n'), scope_text: s0.scope_text, cancellation_text: s0.cancellation_text,
    privacy_text: s0.privacy_text, terms_text: s0.terms_text, policies_reviewed: '1',
    comp_form: '1', comp_enabled: '1', comp_price: '1000', comp_duration_min: '120', comp_days_ahead: '0', comp_followup_days: '7', comp_max_followups: '5',
  };
  const res = await fetch(`${base}/admin/settings`, { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
  assert.equal(res.status, 303);
  const s1 = S.getAll();
  assert.equal(s1.comp_price_halalas, 100000);
  assert.equal(s1.comp_duration_min, 120);
  assert.equal(s1.comp_days_ahead, 0);
  assert.equal(s1.comp_followup_days, 7);
  assert.equal(s1.comp_max_followups, 5);
  const o = await (await fetch(`${base}/api/paid/options?pkg=comprehensive`)).json();
  assert.deepEqual(o.days.map((d) => d.date), [DAY], 'الأولوية 0 = اليوم فقط');
  // إيقاف الشاملة
  await fetch(`${base}/admin/settings`, { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ ...fields, comp_enabled: '' }) });
  assert.equal(S.getAll().comp_enabled, false);
  assert.ok((await (await fetch(`${base}/api/paid/options?pkg=comprehensive`)).json()).error);
  const off = await bookPaid({ pkg: 'comprehensive', attendance: 'video', start: at(DAY, '16:00'), phone: '0551110000' });
  assert.equal(off.status, 400);
});

test('السياسات: شروط إلغاء الشاملة وخصم مبلغ الاستشارة من الأتعاب عند التوكيل خلال 30 يومًا', async () => {
  const home = await (await fetch(`${base}/`)).text();
  assert.match(home, /الاستشارة الشاملة: [^<]*قبل 6 ساعات على الأقل من الموعد، ويُسترد المبلغ كاملًا/);
  assert.match(home, /خلال الساعات الست السابقة للموعد يُسترد 50% من المبلغ/);
  assert.match(home, /خصم مبلغ الاستشارة من الأتعاب: [^<]*خلال 30 يومًا من تاريخ الاستشارة/);
});
