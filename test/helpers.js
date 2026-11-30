'use strict';
// بيئة اختبار معزولة: مجلد بيانات مؤقت + خوادم محلية تحاكي واجهات ميسّر وDaily
// (للاختبارات الآلية فقط — لا تُستخدم في التشغيل الفعلي).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'law-test-'));
process.env.DATA_DIR = dataDir;
process.env.DISABLE_JOBS = '1';
process.env.RATE_LIMIT_FACTOR = '100';
process.env.MAIL_TRANSPORT = 'json';
process.env.APP_SECRET = 'test-secret-test-secret-test-secret-0123456789';

// ---------- محاكاة ميسّر ----------
const moyasar = { invoices: new Map(), payments: new Map(), calls: [], failCreate: false, seq: 0 };
function moyasarHandler(req, res, body) {
  moyasar.calls.push({ method: req.method, url: req.url, body, auth: req.headers.authorization });
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  if (!req.headers.authorization?.startsWith('Basic ')) return send(401, { message: 'unauthorized' });
  let m;
  if (req.method === 'POST' && req.url === '/invoices') {
    if (moyasar.failCreate) return send(500, { message: 'provider down' });
    const id = `inv_${++moyasar.seq}`;
    const inv = { id, status: 'initiated', amount: body.amount, currency: body.currency, url: `https://checkout.example/invoices/${id}`, metadata: body.metadata, payments: [], expired_at: body.expired_at };
    moyasar.invoices.set(id, inv);
    return send(201, inv);
  }
  if (req.method === 'GET' && (m = req.url.match(/^\/invoices\/([^/?]+)/))) {
    const inv = moyasar.invoices.get(decodeURIComponent(m[1]));
    return inv ? send(200, inv) : send(404, { message: 'not found' });
  }
  if (req.method === 'GET' && (m = req.url.match(/^\/payments\/([^/?]+)/))) {
    const p = moyasar.payments.get(decodeURIComponent(m[1]));
    return p ? send(200, p) : send(404, { message: 'not found' });
  }
  if (req.method === 'POST' && (m = req.url.match(/^\/payments\/([^/?]+)\/refund/))) {
    const p = moyasar.payments.get(decodeURIComponent(m[1]));
    if (!p) return send(404, { message: 'not found' });
    p.refunded = (p.refunded || 0) + body.amount;
    p.status = p.refunded >= p.amount ? 'refunded' : 'paid';
    return send(200, p);
  }
  send(404, { message: 'no route' });
}
/** يحاكي إتمام العميل للدفع في صفحة ميسّر */
function simulatePay(invoiceId, { status = 'paid', amount, method = 'mada' } = {}) {
  const inv = moyasar.invoices.get(invoiceId);
  const id = `pay_${++moyasar.seq}`;
  const p = { id, status, amount: amount ?? inv.amount, currency: 'SAR', invoice_id: invoiceId, metadata: inv.metadata, source: method === 'applepay' ? { type: 'applepay' } : { type: 'creditcard', company: method, message: status === 'failed' ? 'Insufficient funds' : 'APPROVED' } };
  moyasar.payments.set(id, p);
  inv.payments.push(p);
  if (status === 'paid') inv.status = 'paid';
  return p;
}

// ---------- محاكاة Daily ----------
const daily = { rooms: new Map(), tokens: [], seq: 0 };
function dailyHandler(req, res, body) {
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  if (req.headers.authorization !== 'Bearer daily_test_key') return send(401, { error: 'authorization-error' });
  let m;
  if (req.method === 'POST' && req.url === '/rooms') {
    const name = `room${++daily.seq}`;
    const r = { name, url: `https://office.daily.example/${name}`, privacy: body.privacy, config: body.properties };
    daily.rooms.set(name, r);
    return send(200, r);
  }
  if (req.method === 'POST' && (m = req.url.match(/^\/rooms\/([^/?]+)$/))) {
    const r = daily.rooms.get(m[1]);
    if (!r) return send(404, { error: 'not-found' });
    Object.assign(r.config, body.properties);
    return send(200, r);
  }
  if (req.method === 'GET' && req.url.startsWith('/rooms')) return send(200, { data: [...daily.rooms.values()] });
  if (req.method === 'POST' && req.url === '/meeting-tokens') {
    daily.tokens.push(body.properties);
    return send(200, { token: `tok_${daily.tokens.length}_${body.properties.is_owner ? 'owner' : 'guest'}` });
  }
  send(404, { error: 'no route' });
}

function startMock(handler) {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        let body = {};
        try {
          body = raw ? JSON.parse(raw) : {};
        } catch {
          body = {};
        }
        handler(req, res, body);
      });
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

// ---------- محاكاة WhatsApp Cloud API ----------
const wa = { messages: [], fail: false };
function waHandler(req, res, body) {
  const send = (code, obj) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  if (req.headers.authorization !== 'Bearer wa_test_token') return send(401, { error: { message: 'Invalid OAuth access token' } });
  if (wa.fail) return send(400, { error: { message: 'Template name does not exist in the translation' } });
  const m = req.url.match(/^\/(\d+)\/messages$/);
  if (req.method !== 'POST' || !m) return send(404, { error: { message: 'no route' } });
  wa.messages.push({ phoneId: m[1], ...body });
  send(200, { messages: [{ id: `wamid.${wa.messages.length}` }] });
}

let ctx = null;
async function setup() {
  if (ctx) return ctx;
  const mSrv = await startMock(moyasarHandler);
  const dSrv = await startMock(dailyHandler);
  const wSrv = await startMock(waHandler);
  process.env.WHATSAPP_API_BASE = `http://127.0.0.1:${wSrv.address().port}`;
  process.env.MOYASAR_API_BASE = `http://127.0.0.1:${mSrv.address().port}`;
  process.env.DAILY_API_BASE = `http://127.0.0.1:${dSrv.address().port}`;
  const app = require('../server');
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  ctx = { base, server, mSrv, dSrv, wSrv };
  return ctx;
}
async function teardown() {
  if (!ctx) return;
  await new Promise((r) => ctx.server.close(r));
  ctx.mSrv.close();
  ctx.dSrv.close();
  ctx.wSrv.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
}

// ---------- بيانات اختبار ----------
function mod(name) {
  return require(`../src/${name}`);
}
function resetDb() {
  const { db } = mod('db');
  db.exec(`DELETE FROM payment_events; DELETE FROM payments; DELETE FROM notifications; DELETE FROM followups; DELETE FROM opinions;
    DELETE FROM documents; DELETE FROM call_attempts; DELETE FROM booking_members; DELETE FROM audit_log; DELETE FROM bookings;
    DELETE FROM sessions; DELETE FROM integration_tokens; DELETE FROM availability; DELETE FROM time_off; DELETE FROM holidays; DELETE FROM free_overrides; DELETE FROM users; DELETE FROM settings;`);
  mod('settings').resetCache();
  moyasar.invoices.clear();
  moyasar.payments.clear();
  moyasar.calls.length = 0;
  moyasar.failCreate = false;
  daily.rooms.clear();
  daily.tokens.length = 0;
  wa.messages.length = 0;
  wa.fail = false;
  mod('notify').sentEmails.length = 0;
}
function addUser({ name, email, role = 'consultant', freeMorning = 0, freeEvening = 0, acceptsPaid = 1, password = 'Password1234', phone = null }) {
  const { run } = mod('db');
  const sec = mod('security');
  const r = run(
    'INSERT INTO users (name, email, role, password_hash, is_consultant, accepts_paid, free_morning, free_evening, phone, created_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?)',
    name, email, role, sec.hashPassword(password), acceptsPaid, freeMorning, freeEvening, phone, Date.now(),
  );
  return Number(r.lastInsertRowid);
}
function addAvailability(userId, dow, start, end) {
  const t = mod('time');
  mod('db').run('INSERT INTO availability (user_id, dow, start_min, end_min) VALUES (?, ?, ?, ?)', userId, dow, t.hmToMin(start), t.hmToMin(end));
}
function enablePaid(base, extra = {}) {
  mod('settings').setMany({
    paid_enabled: true,
    paid_price_halalas: 50000,
    vat_registered: true,
    vat_rate: 15,
    price_includes_vat: false,
    moyasar_secret_key: 'sk_test_abc123',
    moyasar_webhook_secret: 'whsec_test_123',
    site_url: base,
    meeting_provider: 'daily',
    daily_api_key: 'daily_test_key',
    policies_reviewed: true,
    ...extra,
  });
}

/** إرسال نموذج متعدد الأجزاء */
async function postForm(url, fields, fileList = [], headers = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) if (v != null) fd.append(k, String(v));
  for (const f of fileList) fd.append('files', new Blob([f.content]), f.name);
  const r = await fetch(url, { method: 'POST', body: fd, headers, redirect: 'manual' });
  let json = null;
  const text = await r.text();
  try {
    json = JSON.parse(text);
  } catch {
    /* html */
  }
  return { status: r.status, json, text, headers: r.headers };
}

const client = (over = {}) => ({
  name: 'عميل تجريبي',
  phone: '0551234567',
  city: 'الرياض',
  id_type: 'national',
  id_number: '1000000008', // رقم صالح وفق خوارزمية التحقق
  category: 'عمالي',
  description: 'لدي خلاف مع جهة العمل بخصوص مستحقات نهاية الخدمة',
  consent: 'yes',
  ...over,
});

const PDF = Buffer.from('%PDF-1.4\n%test\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');

module.exports = { setup, teardown, resetDb, addUser, addAvailability, enablePaid, postForm, client, mod, moyasar, simulatePay, daily, wa, PDF, dataDir };
