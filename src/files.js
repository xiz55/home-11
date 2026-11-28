'use strict';
// رفع المستندات وتخزينها تخزينًا خاصًا خارج المجلد العام، مع التحقق من النوع الفعلي للملف.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const multer = require('multer');
const config = require('./config');
const { run, get } = require('./db');

const TMP_DIR = path.join(config.DATA_DIR, 'tmp-uploads');
fs.mkdirSync(TMP_DIR, { recursive: true, mode: 0o700 });

const TYPES = [
  { exts: ['.pdf'], mime: 'application/pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { exts: ['.jpg', '.jpeg'], mime: 'image/jpeg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { exts: ['.png'], mime: 'image/png', test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  {
    exts: ['.heic', '.heif'],
    mime: 'image/heic',
    test: (b) => b.subarray(4, 8).toString('latin1') === 'ftyp' && ['heic', 'heix', 'mif1', 'msf1', 'heis', 'hevc'].includes(b.subarray(8, 12).toString('latin1')),
  },
  {
    exts: ['.docx'],
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    test: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04,
  },
];
const ACCEPT_ATTR = TYPES.flatMap((t) => t.exts).join(',');
const ALLOWED_LABEL = 'PDF، JPG، PNG، HEIC، DOCX';

const upload = multer({
  storage: multer.diskStorage({
    destination: TMP_DIR,
    filename: (_req, _file, cb) => cb(null, crypto.randomBytes(16).toString('hex')),
  }),
  defParamCharset: 'utf8',
  limits: { fileSize: config.MAX_FILE_MB * 1024 * 1024, files: config.MAX_FILES, fields: 40, fieldSize: 20000 },
});

function cleanName(name) {
  const base = path.basename(String(name || 'file')).replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_').trim();
  return (base || 'file').slice(0, 120);
}

function readHead(p) {
  const fd = fs.openSync(p, 'r');
  try {
    const buf = Buffer.alloc(16);
    fs.readSync(fd, buf, 0, 16, 0);
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

/** يتحقق من الملفات المرفوعة، ويعيد قائمة أو يرمي خطأ برسالة عربية */
function validateFiles(files = []) {
  if (files.length > config.MAX_FILES) throw userError(`الحد الأقصى ${config.MAX_FILES} ملفات`);
  const out = [];
  for (const f of files) {
    const ext = path.extname(f.originalname || '').toLowerCase();
    const type = TYPES.find((t) => t.exts.includes(ext));
    if (!type) throw userError(`نوع الملف غير مسموح: ${cleanName(f.originalname)}. الأنواع المسموحة: ${ALLOWED_LABEL}`);
    if (f.size <= 0) throw userError(`الملف فارغ: ${cleanName(f.originalname)}`);
    if (!type.test(readHead(f.path))) throw userError(`محتوى الملف لا يطابق امتداده: ${cleanName(f.originalname)}`);
    out.push({ tmpPath: f.path, originalName: cleanName(f.originalname), mime: type.mime, size: f.size });
  }
  return out;
}

function discardTemp(files = []) {
  for (const f of files) {
    try {
      fs.unlinkSync(f.path || f.tmpPath);
    } catch {
      /* ignore */
    }
  }
}

/** ينقل الملفات الصالحة إلى التخزين الخاص ويسجلها في قاعدة البيانات (يُستدعى داخل معاملة) */
function storeFiles(bookingId, validated, { kind = 'client', userId = null } = {}) {
  const ids = [];
  for (const f of validated) {
    const stored = crypto.randomBytes(24).toString('hex');
    const dest = path.join(config.FILES_DIR, stored);
    const hash = crypto.createHash('sha256').update(fs.readFileSync(f.tmpPath)).digest('hex');
    fs.renameSync(f.tmpPath, dest);
    fs.chmodSync(dest, 0o600);
    const r = run(
      'INSERT INTO documents (booking_id, kind, original_name, stored_name, mime, size, sha256, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      bookingId, kind, f.originalName, stored, f.mime, f.size, hash, userId, Date.now(),
    );
    ids.push(Number(r.lastInsertRowid));
  }
  return ids;
}

/** نسخ مستندات حجز إلى حجز آخر (عند الترقية من المجانية) */
function copyDocuments(fromBookingId, toBookingId) {
  const { all } = require('./db');
  for (const d of all("SELECT * FROM documents WHERE booking_id = ? AND kind = 'client'", fromBookingId)) {
    const stored = crypto.randomBytes(24).toString('hex');
    try {
      fs.copyFileSync(path.join(config.FILES_DIR, d.stored_name), path.join(config.FILES_DIR, stored));
    } catch {
      continue;
    }
    run(
      'INSERT INTO documents (booking_id, kind, original_name, stored_name, mime, size, sha256, uploaded_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      toBookingId, 'client', d.original_name, stored, d.mime, d.size, d.sha256, null, Date.now(),
    );
  }
}

function docPath(doc) {
  return path.join(config.FILES_DIR, doc.stored_name);
}
function getDoc(id) {
  return get('SELECT * FROM documents WHERE id = ?', id);
}

/** إرسال الملف بترويسات آمنة */
function sendDoc(res, doc) {
  const inline = doc.mime === 'application/pdf' || doc.mime === 'image/jpeg' || doc.mime === 'image/png';
  res.setHeader('Content-Type', doc.mime);
  res.setHeader('Content-Length', doc.size);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', 'sandbox; default-src none; img-src data:; style-src unsafe-inline');
  res.setHeader(
    'Content-Disposition',
    `${inline ? 'inline' : 'attachment'}; filename="file${path.extname(doc.original_name) || ''}"; filename*=UTF-8''${encodeURIComponent(doc.original_name)}`,
  );
  fs.createReadStream(docPath(doc)).pipe(res);
}

function userError(msg, code = 'invalid') {
  const e = new Error(msg);
  e.userMessage = msg;
  e.code = code;
  e.status = 400;
  return e;
}

module.exports = { upload, validateFiles, discardTemp, storeFiles, copyDocuments, docPath, getDoc, sendDoc, ACCEPT_ATTR, ALLOWED_LABEL, userError };
