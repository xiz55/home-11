'use strict';
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(ROOT, 'data'));
const NODE_ENV = process.env.NODE_ENV || 'development';
const isProd = NODE_ENV === 'production';

fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

// مفتاح التطبيق: يُستخدم لتشفير مفاتيح التكامل المخزنة وتوقيع الروابط المؤقتة.
// في الإنتاج يُفضَّل تمريره عبر متغير البيئة APP_SECRET وعدم حفظه بجوار قاعدة البيانات.
function loadAppSecret() {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 32) return process.env.APP_SECRET;
  if (process.env.APP_SECRET) {
    throw new Error('APP_SECRET يجب أن يكون 32 حرفًا على الأقل');
  }
  const file = path.join(DATA_DIR, '.app-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const s = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(file, s, { mode: 0o600 });
  if (isProd) console.warn('[تحذير] تم توليد APP_SECRET تلقائيًا في مجلد البيانات. يُفضَّل ضبطه عبر متغير البيئة.');
  return s;
}

module.exports = {
  ROOT,
  DATA_DIR,
  NODE_ENV,
  isProd,
  DB_PATH: process.env.DB_PATH || path.join(DATA_DIR, 'app.db'),
  FILES_DIR: path.join(DATA_DIR, 'private-files'),
  PORT: Number(process.env.PORT || 3000),
  HOST: process.env.HOST || '0.0.0.0',
  BASE_URL: (process.env.BASE_URL || '').replace(/\/+$/, ''),
  TRUST_PROXY: process.env.TRUST_PROXY || (isProd ? '1' : ''),
  APP_SECRET: loadAppSecret(),
  // تستخدم في الاختبارات فقط لتوجيه طلبات مزوّد الدفع/الاجتماعات إلى خادم محلي
  MOYASAR_API_BASE: process.env.MOYASAR_API_BASE || 'https://api.moyasar.com/v1',
  DAILY_API_BASE: process.env.DAILY_API_BASE || 'https://api.daily.co/v1',
  WHATSAPP_API_BASE: process.env.WHATSAPP_API_BASE || 'https://graph.facebook.com/v21.0',
  // للاختبارات فقط: حفظ الرسائل في الذاكرة بدل إرسالها عبر SMTP
  MAIL_TRANSPORT: process.env.MAIL_TRANSPORT || 'smtp',
  DISABLE_JOBS: process.env.DISABLE_JOBS === '1',
  MAX_FILE_MB: 10,
  MAX_FILES: 10,
};
fs.mkdirSync(module.exports.FILES_DIR, { recursive: true, mode: 0o700 });
