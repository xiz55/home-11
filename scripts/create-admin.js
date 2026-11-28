'use strict';
// إنشاء حساب مدير (أو إعادة تعيين كلمة مروره):
//   npm run create-admin -- --email admin@example.sa --name "محمد الشهراني"
// تُطلب كلمة المرور بشكل مخفي، أو تُمرَّر عبر متغير البيئة ADMIN_PASSWORD.
const readline = require('node:readline');
const { get, run } = require('../src/db');
const sec = require('../src/security');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

function askHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = function (s) {
      if (s.includes(q)) rl.output.write(s);
      else rl.output.write('*');
    };
    rl.question(q, (a) => {
      rl.close();
      process.stdout.write('\n');
      resolve(a);
    });
  });
}

(async () => {
  const email = (arg('email') || '').trim().toLowerCase();
  const name = (arg('name') || 'مدير المكتب').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    console.error('استخدم: npm run create-admin -- --email you@example.sa --name "الاسم"');
    process.exit(1);
  }
  const password = process.env.ADMIN_PASSWORD || (await askHidden('كلمة المرور (10 أحرف على الأقل، حروف وأرقام): '));
  const err = sec.validatePasswordStrength(password);
  if (err) {
    console.error(err);
    process.exit(1);
  }
  const existing = get('SELECT id FROM users WHERE email = ?', email);
  if (existing) {
    run("UPDATE users SET password_hash = ?, role = 'admin', active = 1, failed_logins = 0, locked_until = NULL WHERE id = ?", sec.hashPassword(password), existing.id);
    run('DELETE FROM sessions WHERE user_id = ?', existing.id);
    console.log(`تم تحديث كلمة المرور وصلاحية المدير للحساب ${email}`);
  } else {
    run(
      "INSERT INTO users (name, email, role, password_hash, is_consultant, accepts_paid, created_at) VALUES (?, ?, 'admin', ?, 1, 1, ?)",
      name, email, sec.hashPassword(password), Date.now(),
    );
    console.log(`تم إنشاء حساب المدير ${email}. ادخل من /admin`);
  }
})();
