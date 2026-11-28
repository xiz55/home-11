'use strict';
const crypto = require('node:crypto');
const config = require('./config');
const { get, run } = require('./db');
const time = require('./time');

// ---------- كلمات المرور ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
function verifyPassword(password, stored) {
  try {
    const [algo, saltB64, hashB64] = String(stored).split('$');
    if (algo !== 'scrypt') return false;
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), expected.length, { N: 16384, r: 8, p: 1 });
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
function validatePasswordStrength(p) {
  if (typeof p !== 'string' || p.length < 10) return 'كلمة المرور يجب ألا تقل عن 10 أحرف';
  if (!/[A-Za-z؀-ۿ]/.test(p) || !/\d/.test(p)) return 'كلمة المرور يجب أن تحتوي على حروف وأرقام';
  return null;
}

// ---------- رموز عشوائية ----------
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function safeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  if (ba.length !== bb.length) {
    crypto.timingSafeEqual(ba, ba);
    return false;
  }
  return crypto.timingSafeEqual(ba, bb);
}

// ---------- تشفير مفاتيح التكامل المخزنة ----------
const encKey = crypto.createHash('sha256').update(config.APP_SECRET + ':settings-encryption').digest();
function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', encKey, iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `enc:v1:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${ct.toString('base64')}`;
}
function decrypt(value) {
  if (typeof value !== 'string' || !value.startsWith('enc:v1:')) return value;
  const [, , ivB64, tagB64, ctB64] = value.split(':');
  const d = crypto.createDecipheriv('aes-256-gcm', encKey, Buffer.from(ivB64, 'base64'));
  d.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ctB64, 'base64')), d.final()]).toString('utf8');
}

// ---------- روابط مؤقتة موقّعة للمستندات ----------
const signKey = crypto.createHash('sha256').update(config.APP_SECRET + ':file-links').digest();
function signFileLink(docId, audience, ttlSec = 300) {
  const exp = Math.floor(time.now() / 1000) + ttlSec;
  const payload = `${docId}.${audience}.${exp}`;
  const sig = crypto.createHmac('sha256', signKey).update(payload).digest('base64url');
  return `/files/${docId}?a=${encodeURIComponent(audience)}&e=${exp}&s=${sig}`;
}
function verifyFileLink(docId, audience, exp, sig) {
  if (!docId || !audience || !exp || !sig) return false;
  if (Number(exp) < Math.floor(time.now() / 1000)) return false;
  const payload = `${docId}.${audience}.${exp}`;
  const expected = crypto.createHmac('sha256', signKey).update(payload).digest('base64url');
  return safeEqual(expected, sig);
}

// ---------- الجلسات ----------
const SESSION_COOKIE = 'sid';
const SESSION_TTL = 12 * 60 * 60 * 1000;
function createSession(res, userId) {
  const id = randomToken(32);
  const csrf = randomToken(24);
  const now = Date.now();
  run('INSERT INTO sessions (id_hash, user_id, csrf, created_at, expires_at) VALUES (?, ?, ?, ?, ?)', sha256(id), userId, csrf, now, now + SESSION_TTL);
  res.cookie(SESSION_COOKIE, id, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.isProd,
    path: '/',
    maxAge: SESSION_TTL,
  });
}
function destroySession(req, res) {
  const id = req.cookies?.[SESSION_COOKIE];
  if (id) run('DELETE FROM sessions WHERE id_hash = ?', sha256(id));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}
function loadSession(req) {
  const id = req.cookies?.[SESSION_COOKIE];
  if (!id) return null;
  const s = get(
    `SELECT s.csrf, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id_hash = ? AND s.expires_at > ? AND u.active = 1`,
    sha256(id),
    Date.now(),
  );
  if (!s) return null;
  const { csrf, expires_at, password_hash, ...user } = s;
  return { user, csrf };
}

// تحليل الكوكيز دون مكتبة خارجية
function cookieParser(req, _res, next) {
  const out = {};
  const header = req.headers.cookie;
  if (header) {
    for (const part of header.split(';')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      const k = part.slice(0, i).trim();
      const v = part.slice(i + 1).trim();
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  req.cookies = out;
  next();
}

// ---------- تحديد معدل الطلبات (ذاكرة) ----------
function rateLimit({ windowMs, max, key = (req) => req.ip, message = 'عدد كبير من المحاولات، حاول لاحقًا' }) {
  max *= Number(process.env.RATE_LIMIT_FACTOR || 1);
  const hits = new Map();
  setInterval(() => {
    const t = Date.now();
    for (const [k, v] of hits) if (v.reset < t) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req);
    const t = Date.now();
    let h = hits.get(k);
    if (!h || h.reset < t) {
      h = { count: 0, reset: t + windowMs };
      hits.set(k, h);
    }
    h.count++;
    if (h.count > max) {
      res.status(429);
      if (req.accepts(['json', 'html']) === 'json' || req.path.startsWith('/api/')) return res.json({ error: message });
      return res.type('text/plain; charset=utf-8').send(message);
    }
    next();
  };
}

// ---------- ترويسات الأمان ----------
function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  // same-origin: لا تُرسل روابط الحجز الخاصة (التي تحتوي الرمز) إلى أي موقع خارجي
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'self' https://*.moyasar.com; base-uri 'none'; object-src 'none'",
  );
  if (config.isProd) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
}

module.exports = {
  hashPassword, verifyPassword, validatePasswordStrength,
  randomToken, sha256, safeEqual, encrypt, decrypt,
  signFileLink, verifyFileLink,
  createSession, destroySession, loadSession, cookieParser, SESSION_COOKIE,
  rateLimit, securityHeaders,
};
