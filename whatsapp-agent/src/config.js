// الإعدادات من ملف .env — كل المفاتيح والأرقام هنا فقط، لا في الكود.
import 'dotenv/config';
import path from 'node:path';

function req(name) {
  const v = process.env[name];
  if (!v || !v.trim()) {
    console.error(`الإعداد ${name} مفقود في ملف .env`);
    process.exit(1);
  }
  return v.trim();
}

/** يوحّد رقم الجوال: أرقام فقط بالصيغة الدولية (05xxxxxxxx ← 9665xxxxxxxx). */
export function normalizePhone(p) {
  let d = String(p ?? '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('05') && d.length === 10) d = '966' + d.slice(1);
  if (d.startsWith('5') && d.length === 9) d = '966' + d;
  return d;
}

const minutes = (s, def) =>
  String(s ?? def)
    .split(',')
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || './data');
  return {
    anthropicKey: env.ANTHROPIC_API_KEY ? env.ANTHROPIC_API_KEY.trim() : req('ANTHROPIC_API_KEY'),
    model: env.CLAUDE_MODEL || 'claude-sonnet-5-5',
    ownerNumber: normalizePhone(env.OWNER_NUMBER || req('OWNER_NUMBER')),
    groupId: (env.ALLOWED_GROUP_ID || '').trim(),
    officeUrl: (env.OFFICE_URL || 'http://127.0.0.1:8787').replace(/\/+$/, ''),
    officeToken: env.OFFICE_AGENT_TOKEN ? env.OFFICE_AGENT_TOKEN.trim() : req('OFFICE_AGENT_TOKEN'),
    dataDir,
    authDir: path.resolve(env.AUTH_DIR || './auth'),
    // ملخص الأسبوع: اليوم (0=الأحد) والساعة بتوقيت الرياض
    digestDay: Number(env.WEEKLY_DIGEST_DAY ?? 0),
    digestTime: env.WEEKLY_DIGEST_TIME || '07:30',
    // التذكيرات بالدقائق قبل الموعد
    remind: {
      hearing: minutes(env.REMIND_HEARING_MIN, '1440,120'),
      consultation: minutes(env.REMIND_CONSULTATION_MIN, '60'),
      meeting: minutes(env.REMIND_MEETING_MIN, '60'),
      // المهام: قبل يوم وقبل ساعة من وقت الاستحقاق (المهمة دون وقت تُحسب الساعة 9:00 صباحًا)
      task: minutes(env.REMIND_TASK_MIN, '1440,60'),
      // المواعيد النهائية الإجرائية (مثل آخر موعد لتقديم مذكرة أو اعتراض)
      deadline: minutes(env.REMIND_DEADLINE_MIN, '1440,60'),
    },
    historyMessages: Number(env.HISTORY_MESSAGES || 30),
    // all = يرد على كل رسالة في القروب (ويصمت إن لم تكن موجهة له)، mention = فقط عند ذكره أو الرد عليه
    groupMode: env.GROUP_MODE === 'mention' ? 'mention' : 'all',
    confirmMinutes: Number(env.CONFIRM_MINUTES || 15),
    logLevel: env.LOG_LEVEL || 'info',
    // تعليماتك الخاصة للوكيل (أسلوب، أوامر، قواعد إضافية) — تُضاف إلى تعليماته الأساسية
    promptFile: path.resolve(env.PROMPT_FILE || './prompt.md'),
  };
}
