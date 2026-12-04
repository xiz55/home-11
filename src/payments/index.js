'use strict';
// خدمة الدفع: إنشاء الفاتورة، والتحقق من الدفع من خادم المزوّد، ومعالجة الإشعارات المكررة، والاسترداد.
const { get, all, run, tx, audit } = require('../db');
const S = require('../settings');
const B = require('../bookings');
const time = require('../time');
const { safeEqual } = require('../security');
const { userError } = require('../files');
const moyasar = require('./moyasar');

async function startCheckout({ bookingId, paymentId, baseUrl }) {
  const s = S.getAll();
  const b = B.byId(bookingId);
  const p = get('SELECT * FROM payments WHERE id = ?', paymentId);
  try {
    const inv = await moyasar.createInvoice(s.moyasar_secret_key, {
      amount: p.amount_halalas,
      description: `${b.package === 'comprehensive' ? 'استشارة قانونية شاملة' : 'استشارة قانونية موسعة'} ${b.ref}`,
      successUrl: `${baseUrl}/pay/return?p=${p.id}`,
      backUrl: `${baseUrl}/pay/return?p=${p.id}&back=1`,
      callbackUrl: `${baseUrl}/webhooks/moyasar/callback`,
      expiresAt: b.hold_expires_at,
      // لا تُرسل بيانات العميل الشخصية إلى المزوّد
      metadata: { booking_ref: b.ref, payment_id: String(p.id) },
    });
    run('UPDATE payments SET provider_invoice_id = ?, checkout_url = ?, updated_at = ? WHERE id = ?', inv.id, inv.url, time.now(), p.id);
    audit(b.id, null, 'invoice_created', { invoice: inv.id });
    return inv.url;
  } catch (e) {
    tx(() => {
      run("UPDATE payments SET status = 'failed', failure_reason = ?, updated_at = ? WHERE id = ?", String(e.message).slice(0, 300), time.now(), p.id);
      B.update(b.id, { status: 'cancelled', cancel_reason: 'payment_init_failed', cancelled_at: time.now(), hold_expires_at: null });
      audit(b.id, null, 'invoice_failed', { error: String(e.message).slice(0, 300) });
    });
    throw userError('تعذّر بدء عملية الدفع حاليًا، ولم يُخصم أي مبلغ. حاول مرة أخرى بعد قليل.', 'payment_init_failed');
  }
}

/**
 * التحقق الموثوق: نسأل خادم ميسّر مباشرةً بالمفتاح السري عن حالة الفاتورة/الدفع،
 * ولا نعتمد على أي بيانات قادمة من متصفح العميل أو من جسم الإشعار.
 */
async function verifyPayment(p, providerPaymentHint) {
  const s = S.getAll();
  if (!s.moyasar_secret_key) return { result: 'not_configured' };
  let paid = null;
  let invoiceStatus = null;
  let failures = [];
  if (p.provider_invoice_id) {
    const inv = await moyasar.fetchInvoice(s.moyasar_secret_key, p.provider_invoice_id);
    invoiceStatus = inv.status;
    const pays = Array.isArray(inv.payments) ? inv.payments : [];
    paid = pays.find((x) => moyasar.PAID_STATUSES.has(x.status)) || null;
    failures = pays.filter((x) => x.status === 'failed');
    if (!paid && providerPaymentHint) {
      const pay = await moyasar.fetchPayment(s.moyasar_secret_key, providerPaymentHint);
      if (moyasar.PAID_STATUSES.has(pay.status) && pay.invoice_id === inv.id) paid = pay;
    }
  } else if (providerPaymentHint) {
    const pay = await moyasar.fetchPayment(s.moyasar_secret_key, providerPaymentHint);
    if (moyasar.PAID_STATUSES.has(pay.status) && String(pay.metadata?.payment_id) === String(p.id)) paid = pay;
  }
  if (paid) {
    const r = B.applyPaymentSuccess(p.id, {
      providerPaymentId: paid.id,
      amount: Number(paid.amount),
      currency: paid.currency,
      method: moyasar.methodLabel(paid),
    });
    await require('../effects').afterPayment(r);
    return r;
  }
  const nowMs = time.now();
  if (failures.length) {
    const last = failures[failures.length - 1];
    run('UPDATE payments SET failure_reason = ?, updated_at = ? WHERE id = ? AND status = ?', String(last.source?.message || 'failed').slice(0, 200), nowMs, p.id, 'initiated');
  }
  // فشل محاولة دفع لا يُنهي الحجز: يمكن للعميل إعادة المحاولة حتى انتهاء الحجز المؤقت
  if (['expired', 'canceled', 'cancelled'].includes(invoiceStatus)) {
    tx(() => {
      run("UPDATE payments SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'initiated'", nowMs, p.id);
      const b = B.byId(p.booking_id);
      if (b.status === 'pending_payment') {
        B.update(b.id, { status: 'cancelled', cancel_reason: 'payment_timeout', cancelled_at: nowMs, hold_expires_at: null });
        audit(b.id, null, 'payment_expired', { invoiceStatus });
      }
    });
  }
  return { result: 'not_paid', invoiceStatus, failed: failures.length > 0 };
}

function findPaymentFromEvent(data) {
  if (!data || typeof data !== 'object') return null;
  if (data.invoice_id) {
    const p = get("SELECT * FROM payments WHERE provider = 'moyasar' AND provider_invoice_id = ?", String(data.invoice_id));
    if (p) return p;
  }
  if (data.id) {
    const p = get("SELECT * FROM payments WHERE provider = 'moyasar' AND (provider_payment_id = ? OR provider_invoice_id = ?)", String(data.id), String(data.id));
    if (p) return p;
  }
  const metaId = Number(data.metadata?.payment_id);
  if (Number.isSafeInteger(metaId)) return get("SELECT * FROM payments WHERE provider = 'moyasar' AND id = ?", metaId) || null;
  return null;
}

/** إشعار Webhook موثّق بسرّ مشترك، مع منع المعالجة المكررة لنفس الحدث */
async function handleWebhook(body) {
  const s = S.getAll();
  if (!s.moyasar_webhook_secret) return { status: 503, result: 'not_configured' };
  if (!body || !safeEqual(body.secret_token, s.moyasar_webhook_secret)) return { status: 401, result: 'bad_signature' };
  const eventId = String(body.id || '');
  if (!eventId) return { status: 400, result: 'missing_id' };
  const ins = run(
    "INSERT OR IGNORE INTO payment_events (provider, event_id, event_type, received_at) VALUES ('moyasar', ?, ?, ?)",
    eventId, String(body.type || '').slice(0, 60), time.now(),
  );
  if (ins.changes === 0) return { status: 200, result: 'duplicate' };
  try {
    const data = body.data || {};
    const p = findPaymentFromEvent(data);
    if (!p) {
      run("UPDATE payment_events SET result = 'unknown_payment' WHERE provider = 'moyasar' AND event_id = ?", eventId);
      return { status: 200, result: 'unknown_payment' };
    }
    let r;
    if (String(body.type).includes('refund')) r = await syncRefund(p);
    else r = await verifyPayment(p, data.id && String(data.id) !== p.provider_invoice_id ? String(data.id) : null);
    run('UPDATE payment_events SET result = ?, payment_id = ? WHERE provider = ? AND event_id = ?', r.result, p.id, 'moyasar', eventId);
    return { status: 200, result: r.result, bookingId: r.bookingId };
  } catch (e) {
    // حذف سجل الحدث حتى تُعاد معالجته عند إعادة الإرسال من المزوّد
    run("DELETE FROM payment_events WHERE provider = 'moyasar' AND event_id = ?", eventId);
    throw e;
  }
}

/** إشعار عودة الفاتورة (callback_url): لا نثق بجسمه، نستخدمه فقط لتشغيل التحقق من الخادم */
async function handleInvoiceCallback(body) {
  const id = body && (body.invoice_id || body.id);
  if (!id) return { status: 200, result: 'ignored' };
  const p = get("SELECT * FROM payments WHERE provider = 'moyasar' AND provider_invoice_id = ?", String(id));
  if (!p) return { status: 200, result: 'unknown_payment' };
  const r = await verifyPayment(p, null);
  return { status: 200, result: r.result, bookingId: r.bookingId };
}

const lastCheck = new Map();
/** تحقق عند الطلب من صفحة الحجز (مع تحديد المعدل) — تحقق خادم-لخادم وليس ثقة بالمتصفح */
async function verifyIfDue(bookingId, minIntervalMs = 8000) {
  const p = get("SELECT * FROM payments WHERE booking_id = ? AND status = 'initiated' AND provider_invoice_id IS NOT NULL ORDER BY id DESC LIMIT 1", bookingId);
  if (!p) return null;
  const t = Date.now();
  if (t - (lastCheck.get(p.id) || 0) < minIntervalMs) return null;
  lastCheck.set(p.id, t);
  try {
    return await verifyPayment(p, null);
  } catch (e) {
    console.error('[payments] verify failed', e.message);
    return null;
  }
}

async function syncRefund(p) {
  const s = S.getAll();
  if (!p.provider_payment_id) return { result: 'no_payment_id' };
  const pay = await moyasar.fetchPayment(s.moyasar_secret_key, p.provider_payment_id);
  const refunded = Number(pay.refunded || 0);
  if (refunded > 0) {
    const status = refunded >= p.amount_halalas ? 'refunded' : 'partially_refunded';
    run('UPDATE payments SET refunded_halalas = ?, status = ?, updated_at = ? WHERE id = ?', refunded, status, time.now(), p.id);
    if (status === 'refunded') B.update(p.booking_id, { needs_attention: null });
    audit(p.booking_id, null, 'refund_synced', { refunded });
    return { result: status, bookingId: p.booking_id };
  }
  return { result: 'no_refund', bookingId: p.booking_id };
}

/** استرداد عبر واجهة ميسّر */
async function refund(paymentId, amountHalalas, userId) {
  const s = S.getAll();
  const p = get('SELECT * FROM payments WHERE id = ?', paymentId);
  if (!p) throw userError('عملية الدفع غير موجودة');
  if (!['paid', 'partially_refunded'].includes(p.status)) throw userError('لا يمكن الاسترداد إلا لعملية مدفوعة');
  const maxRefund = p.amount_halalas - p.refunded_halalas;
  const amount = amountHalalas ?? maxRefund;
  if (!Number.isInteger(amount) || amount <= 0 || amount > maxRefund) throw userError('مبلغ الاسترداد غير صحيح');
  if (!s.moyasar_secret_key || !p.provider_payment_id) throw userError('لا يمكن الاسترداد آليًا: بيانات الدفع أو المفتاح غير متوفرة. نفّذه من لوحة ميسّر ثم سجّله يدويًا.');
  run("UPDATE payments SET status = 'refund_pending', updated_at = ? WHERE id = ?", time.now(), p.id);
  try {
    const r = await moyasar.refundPayment(s.moyasar_secret_key, p.provider_payment_id, amount);
    const refunded = Number(r.refunded ?? p.refunded_halalas + amount);
    const status = refunded >= p.amount_halalas ? 'refunded' : 'partially_refunded';
    run('UPDATE payments SET refunded_halalas = ?, status = ?, updated_at = ? WHERE id = ?', refunded, status, time.now(), p.id);
    if (status === 'refunded') B.update(p.booking_id, { needs_attention: null });
    audit(p.booking_id, userId, 'refund', { amount, status });
    return status;
  } catch (e) {
    run('UPDATE payments SET status = ?, updated_at = ? WHERE id = ?', p.status, time.now(), p.id);
    audit(p.booking_id, userId, 'refund_failed', { error: String(e.message).slice(0, 300) });
    throw userError(`تعذّر تنفيذ الاسترداد لدى المزوّد: ${String(e.message).slice(0, 200)}`);
  }
}

function recordManualRefund(paymentId, amountHalalas, userId) {
  const p = get('SELECT * FROM payments WHERE id = ?', paymentId);
  if (!p || !['paid', 'partially_refunded'].includes(p.status)) throw userError('لا يمكن تسجيل استرداد لهذه العملية');
  const maxRefund = p.amount_halalas - p.refunded_halalas;
  const amount = amountHalalas ?? maxRefund;
  if (!Number.isInteger(amount) || amount <= 0 || amount > maxRefund) throw userError('مبلغ الاسترداد غير صحيح');
  const refunded = p.refunded_halalas + amount;
  const status = refunded >= p.amount_halalas ? 'refunded' : 'partially_refunded';
  run('UPDATE payments SET refunded_halalas = ?, status = ?, updated_at = ? WHERE id = ?', refunded, status, time.now(), p.id);
  if (status === 'refunded') B.update(p.booking_id, { needs_attention: null });
  audit(p.booking_id, userId, 'refund_manual', { amount, status });
  return status;
}

/** مطابقة دورية: حجوزات بانتظار الدفع — نتحقق من المزوّد ثم نُنهي الحجز المؤقت المنتهي */
async function reconcile() {
  const s = S.getAll();
  const nowMs = time.now();
  const { HOLD_GRACE_MS } = require('../availability');
  const pending = all(
    `SELECT p.*, b.hold_expires_at FROM payments p JOIN bookings b ON b.id = p.booking_id
     WHERE p.status = 'initiated' AND b.status = 'pending_payment'`,
  );
  const results = [];
  for (const p of pending) {
    const expired = p.hold_expires_at && p.hold_expires_at + HOLD_GRACE_MS < nowMs;
    if (s.moyasar_secret_key && p.provider_invoice_id) {
      try {
        const r = await verifyPayment(p, null);
        results.push(r);
        if (r.result !== 'not_paid' || !expired) continue;
      } catch (e) {
        console.error('[payments] reconcile error', e.message);
        if (!expired) continue;
      }
    } else if (!expired) continue;
    tx(() => {
      const b = B.byId(p.booking_id);
      if (b.status !== 'pending_payment') return;
      run("UPDATE payments SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'initiated'", nowMs, p.id);
      B.update(b.id, { status: 'cancelled', cancel_reason: 'payment_timeout', cancelled_at: nowMs, hold_expires_at: null });
      audit(b.id, null, 'hold_expired', null);
    });
  }
  return results;
}

module.exports = { startCheckout, verifyPayment, handleWebhook, handleInvoiceCallback, verifyIfDue, syncRefund, refund, recordManualRefund, reconcile };
