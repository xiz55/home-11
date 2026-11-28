'use strict';
// عميل واجهة ميسّر (Moyasar) — صفحة دفع مستضافة (فاتورة) تدعم مدى وApple Pay والبطاقات.
// لا تمر بيانات البطاقة على خادم الموقع إطلاقًا.
const config = require('../config');

function authHeader(secretKey) {
  return 'Basic ' + Buffer.from(`${secretKey}:`).toString('base64');
}

async function call(method, path, secretKey, body) {
  const res = await fetch(config.MOYASAR_API_BASE + path, {
    method,
    headers: {
      Authorization: authHeader(secretKey),
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const textBody = await res.text();
  let data;
  try {
    data = JSON.parse(textBody);
  } catch {
    data = { raw: textBody.slice(0, 500) };
  }
  if (!res.ok) {
    const e = new Error(`Moyasar ${res.status}: ${data.message || data.type || textBody.slice(0, 200)}`);
    e.status = res.status;
    e.data = data;
    throw e;
  }
  return data;
}

async function createInvoice(secretKey, { amount, description, successUrl, backUrl, callbackUrl, expiresAt, metadata }) {
  const inv = await call('POST', '/invoices', secretKey, {
    amount,
    currency: 'SAR',
    description,
    success_url: successUrl,
    back_url: backUrl,
    callback_url: callbackUrl,
    expired_at: new Date(expiresAt).toISOString(),
    metadata,
  });
  if (!inv.id || !inv.url) throw new Error('استجابة غير متوقعة من ميسّر عند إنشاء الفاتورة');
  return { id: inv.id, url: inv.url, status: inv.status };
}

const fetchInvoice = (key, id) => call('GET', `/invoices/${encodeURIComponent(id)}`, key);
const fetchPayment = (key, id) => call('GET', `/payments/${encodeURIComponent(id)}`, key);
const refundPayment = (key, id, amount) => call('POST', `/payments/${encodeURIComponent(id)}/refund`, key, { amount });

const PAID_STATUSES = new Set(['paid', 'captured']);

function methodLabel(p) {
  const src = p?.source || {};
  if (src.type === 'applepay') return 'Apple Pay';
  if (src.type === 'stcpay') return 'STC Pay';
  if (src.company === 'mada') return 'مدى';
  if (src.company) return String(src.company).toUpperCase();
  return src.type || null;
}

module.exports = { createInvoice, fetchInvoice, fetchPayment, refundPayment, PAID_STATUSES, methodLabel };
