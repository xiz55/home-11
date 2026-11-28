'use strict';
// مهام دورية: مطابقة المدفوعات وإنهاء الحجوزات المؤقتة، التذكيرات، تنظيف الملفات المؤقتة والجلسات.
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { run } = require('./db');
const payments = require('./payments');
const notify = require('./notify');

let running = false;
async function tick() {
  if (running) return;
  running = true;
  try {
    await payments.reconcile();
    await notify.runReminders();
    run('DELETE FROM sessions WHERE expires_at < ?', Date.now());
    const tmp = path.join(config.DATA_DIR, 'tmp-uploads');
    for (const f of fs.readdirSync(tmp)) {
      const p = path.join(tmp, f);
      try {
        if (Date.now() - fs.statSync(p).mtimeMs > 3600000) fs.unlinkSync(p);
      } catch {
        /* ignore */
      }
    }
  } catch (e) {
    console.error('[jobs]', e);
  } finally {
    running = false;
  }
}

function start() {
  if (config.DISABLE_JOBS) return;
  setTimeout(tick, 5000).unref();
  setInterval(tick, 60000).unref();
}

module.exports = { start, tick };
