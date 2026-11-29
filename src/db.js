'use strict';
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

const db = new DatabaseSync(config.DB_PATH);
try {
  require('node:fs').chmodSync(config.DB_PATH, 0o600);
} catch {
  /* ignore */
}
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
  PRAGMA synchronous = NORMAL;
`);

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at INTEGER
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  title TEXT,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin','consultant')),
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  is_consultant INTEGER NOT NULL DEFAULT 1,
  accepts_paid INTEGER NOT NULL DEFAULT 1,
  free_morning INTEGER NOT NULL DEFAULT 0,
  free_evening INTEGER NOT NULL DEFAULT 0,
  instant_until INTEGER,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- التوافر الأسبوعي للاستشارات المدفوعة (دقائق من منتصف الليل)
CREATE TABLE IF NOT EXISTS availability (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dow INTEGER NOT NULL CHECK (dow BETWEEN 0 AND 6),
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  CHECK (end_min > start_min)
);

CREATE TABLE IF NOT EXISTS time_off (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS holidays (
  date TEXT PRIMARY KEY,
  note TEXT
);

CREATE TABLE IF NOT EXISTS free_overrides (
  date TEXT NOT NULL,
  period TEXT NOT NULL CHECK (period IN ('morning','evening')),
  closed INTEGER NOT NULL DEFAULT 0,
  capacity INTEGER,
  PRIMARY KEY (date, period)
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY,
  ref TEXT UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('free','paid')),
  status TEXT NOT NULL CHECK (status IN ('waitlist','pending_payment','confirmed','in_progress','completed','cancelled','unreachable')),
  access_hash TEXT NOT NULL UNIQUE,
  access_enc TEXT,
  client_name TEXT NOT NULL,
  client_phone TEXT NOT NULL,
  client_email TEXT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  other_party TEXT,
  -- المجانية
  free_date TEXT,
  free_period TEXT CHECK (free_period IN ('morning','evening')),
  queue_seq INTEGER,
  call_attempts INTEGER NOT NULL DEFAULT 0,
  last_attempt_at INTEGER,
  -- المدفوعة
  mode TEXT CHECK (mode IN ('instant','scheduled')),
  start_at INTEGER,
  end_at INTEGER,
  hold_expires_at INTEGER,
  price_halalas INTEGER,
  vat_halalas INTEGER,
  total_halalas INTEGER,
  vat_rate REAL,
  opinion_days INTEGER,
  opinion_due_date TEXT,
  meeting_provider TEXT,
  meeting_room TEXT,
  meeting_url TEXT,
  meeting_error TEXT,
  -- مشترك
  upgraded_from_id INTEGER REFERENCES bookings(id),
  upgraded_to_id INTEGER REFERENCES bookings(id),
  conflict_status TEXT NOT NULL DEFAULT 'pending' CHECK (conflict_status IN ('pending','clear','conflict')),
  conflict_note TEXT,
  conflict_checked_by INTEGER REFERENCES users(id),
  conflict_checked_at INTEGER,
  cancel_reason TEXT,
  cancel_requested_at INTEGER,
  cancelled_at INTEGER,
  needs_attention TEXT,
  consent_at INTEGER NOT NULL,
  policy_version TEXT,
  internal_notes TEXT,
  confirmed_at INTEGER,
  started_at INTEGER,
  completed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bookings_free ON bookings (kind, free_date, free_period, status);
CREATE INDEX IF NOT EXISTS idx_bookings_time ON bookings (start_at, end_at);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings (status);

CREATE TABLE IF NOT EXISTS booking_members (
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  is_lead INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (booking_id, user_id)
);

CREATE TABLE IF NOT EXISTS call_attempts (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('no_answer','reached','completed','wrong_number')),
  note TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('client','opinion','office')),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT,
  uploaded_by INTEGER REFERENCES users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS opinions (
  booking_id INTEGER PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
  summary TEXT,
  document_id INTEGER REFERENCES documents(id),
  delivered_at INTEGER,
  delivered_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS followups (
  booking_id INTEGER PRIMARY KEY REFERENCES bookings(id) ON DELETE CASCADE,
  question TEXT NOT NULL,
  asked_at INTEGER NOT NULL,
  answer TEXT,
  answered_at INTEGER,
  answered_by INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  provider TEXT NOT NULL,
  live INTEGER NOT NULL DEFAULT 0,
  provider_invoice_id TEXT UNIQUE,
  provider_payment_id TEXT UNIQUE,
  amount_halalas INTEGER NOT NULL,
  vat_halalas INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'SAR',
  status TEXT NOT NULL CHECK (status IN ('initiated','paid','failed','expired','cancelled','refund_pending','refunded','partially_refunded')),
  refunded_halalas INTEGER NOT NULL DEFAULT 0,
  method TEXT,
  checkout_url TEXT,
  failure_reason TEXT,
  paid_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_booking ON payments (booking_id);

CREATE TABLE IF NOT EXISTS payment_events (
  id INTEGER PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT,
  payment_id INTEGER REFERENCES payments(id),
  result TEXT,
  received_at INTEGER NOT NULL,
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
  dedupe_key TEXT UNIQUE,
  channel TEXT NOT NULL,
  recipient TEXT,
  template TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sent','failed','skipped')),
  error TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER REFERENCES bookings(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id),
  action TEXT NOT NULL,
  detail TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_booking ON audit_log (booking_id);
`;
db.exec(SCHEMA);

// ترقية قاعدة بيانات قائمة: إضافة الأعمدة الجديدة إن لم تكن موجودة
function ensureColumns(table, cols) {
  const have = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
  for (const [name, type] of Object.entries(cols)) {
    if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
  }
}
ensureColumns('bookings', {
  client_city: 'TEXT',
  client_id_type: 'TEXT', // national | iqama | passport
  client_id_enc: 'TEXT', // رقم الهوية مشفّرًا
  client_id_hash: 'TEXT', // بصمة للبحث ومراجعة التعارض دون كشف الرقم
  client_id_last4: 'TEXT',
});
db.exec('CREATE INDEX IF NOT EXISTS idx_bookings_idhash ON bookings (client_id_hash)');

let depth = 0;
/** تنفيذ دالة داخل معاملة كتابة حصرية (BEGIN IMMEDIATE) لمنع السباق على المواعيد والسعة */
function tx(fn) {
  if (depth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    depth--;
  }
}

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) {
    s = db.prepare(sql);
    cache.set(sql, s);
  }
  return s;
}
const get = (sql, ...p) => stmt(sql).get(...p);
const all = (sql, ...p) => stmt(sql).all(...p);
const run = (sql, ...p) => stmt(sql).run(...p);

function audit(bookingId, userId, action, detail) {
  run(
    'INSERT INTO audit_log (booking_id, user_id, action, detail, created_at) VALUES (?, ?, ?, ?, ?)',
    bookingId ?? null,
    userId ?? null,
    action,
    detail == null ? null : typeof detail === 'string' ? detail : JSON.stringify(detail),
    Date.now(),
  );
}

module.exports = { db, tx, get, all, run, audit };
