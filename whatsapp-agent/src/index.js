// نقطة التشغيل: node src/index.js   (أو --groups لطباعة معرّفات القروبات ثم الخروج)
import { loadConfig } from './config.js';
import { makeLogger } from './log.js';
import { Office } from './office.js';
import { Store } from './store.js';
import { Agent } from './agent.js';
import { Scheduler } from './scheduler.js';
import { WhatsApp } from './whatsapp.js';

const listGroups = process.argv.includes('--groups');
const cfg = loadConfig();
const log = makeLogger(cfg.logLevel);
const office = new Office({ url: cfg.officeUrl, token: cfg.officeToken });
const store = new Store(cfg.dataDir, { historyMessages: cfg.historyMessages });
const agent = new Agent({ office, store, cfg, log });

if (!listGroups) {
  try {
    const m = await office.refreshMembers();
    log.info({ ev: 'office_ok', members: m.length }, 'متصل ببرنامج المكتب');
    if (!m.some((x) => x.phone === cfg.ownerNumber)) log.warn({ ev: 'owner_not_linked' }, 'رقم OWNER_NUMBER غير مربوط بحساب في البرنامج؛ اربطه من إعدادات «وكيل واتساب».');
  } catch (e) {
    log.error({ ev: 'office_unreachable', err: String(e.message).slice(0, 160) }, 'تعذر الاتصال ببرنامج المكتب. تأكد أن البرنامج وخادم المكتب يعملان على هذا الجهاز.');
  }
  if (!cfg.groupId) log.warn({ ev: 'no_group' }, 'ALLOWED_GROUP_ID فارغ: لن تُرسل الرسائل المجدولة. شغّل npm run groups لمعرفة المعرّف.');
}

let scheduler = null;
const wa = new WhatsApp({
  cfg,
  log,
  office,
  agent,
  listGroupsAndExit: listGroups,
  onReady: () => {
    if (scheduler) return;
    scheduler = new Scheduler({ office, store, cfg, log, agent, send: (text, mentions) => wa.sendToGroup(text, mentions) });
    scheduler.start();
    log.info({ ev: 'scheduler_started' }, 'بدأت الجدولة: ملخص الأسبوع والتذكيرات والتبليغات');
  },
});
await wa.start();

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
