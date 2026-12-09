// وكيل واتساب (whatsapp-agent/) مع خادم المكتب الحقيقي وبيانات خيالية. Claude يُستبدل بنموذج مُبرمج (دون مفتاح أو تكلفة)،
// وواتساب باتصال مُحاكى: نختبر منطق الوكيل نفسه — الأدوات، التأكيد الإلزامي، العزل، الملخص الأسبوعي، التذكيرات والتبليغ.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { HubStore } from '../../src/hub/store';
import { createHubServer } from '../../src/hub/server';
import { createDevice } from '../../src/hub/auth';
import { ensureAgentSchema } from '../../src/hub/agent';
import { call, makeCore, setupOwner, tmpDir, Clock, CONSULTANT, OWNER } from '../unit/helpers';
// @ts-expect-error — وحدات JavaScript من برنامج الوكيل
import { Office } from '../../../whatsapp-agent/src/office.js';
// @ts-expect-error
import { Store } from '../../../whatsapp-agent/src/store.js';
// @ts-expect-error
import { Agent } from '../../../whatsapp-agent/src/agent.js';
// @ts-expect-error
import { Scheduler, buildDigest } from '../../../whatsapp-agent/src/scheduler.js';
// @ts-expect-error
import { WhatsApp } from '../../../whatsapp-agent/src/whatsapp.js';

const OWNER_PHONE = '966500000001';
const STAFF_PHONE = '966500000002';
const GROUP = '120363000000000000@g.us';
const silent = { info() {}, warn() {}, error() {} };

/** نموذج Claude مُبرمج: يعيد ردودًا مسبقة بالترتيب ويحفظ الطلبات. */
class FakeClaude {
  calls: any[] = [];
  queue: any[] = [];
  messages = { create: async (req: any) => (this.calls.push(JSON.parse(JSON.stringify(req))), this.queue.shift() ?? { stop_reason: 'end_turn', content: [{ type: 'text', text: 'تم.' }] }) };
  toolThenText(name: string, input: unknown, text: string) {
    this.queue.push({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${this.queue.length}`, name, input }] });
    this.queue.push({ stop_reason: 'end_turn', content: [{ type: 'text', text }] });
  }
}

describe('وكيل واتساب مع برنامج المكتب', () => {
  const clock = new Clock('2026-11-29T04:00:00.000Z'); // الأحد 07:00 بتوقيت الرياض
  const A = makeCore(tmpDir(), clock);
  let server: ReturnType<typeof createHubServer>;
  let office: any;
  let store: any;
  let agent: any;
  let claude: FakeClaude;
  let ownerId = '';
  let staffId = '';
  let consId = '';
  const cfg = {
    model: 'claude-sonnet-5-5',
    ownerNumber: OWNER_PHONE,
    groupId: GROUP,
    digestDay: 0,
    digestTime: '07:30',
    remind: { hearing: [1440, 120], consultation: [60], meeting: [60], deadline: [1440, 60], task: [1440, 60] },
    promptFile: '',
    confirmMinutes: 15,
    groupMode: 'all',
    historyMessages: 30,
    authDir: '',
  };

  beforeAll(async () => {
    await setupOwner(A.core, 'S');
    ownerId = (await call(A.core, 'S', 'auth.me')).id;
    staffId = (await call(A.core, 'S', 'users.create', { ...CONSULTANT, displayName: 'سارة الخيالية', permissions: ['consultations.manage'] })).id;
    const hub = new HubStore(() => A.core.db);
    hub.enable();
    ensureAgentSchema(A.core);
    A.core.db.run('INSERT INTO hub_user_whatsapp (user_id, phone) VALUES (?, ?), (?, ?)', [ownerId, OWNER_PHONE, staffId, STAFF_PHONE]);
    const token = createDevice(A.core.db, clock.now(), ownerId, 'agent', 'وكيل واتساب', 'whatsapp').token;
    server = createHubServer({ core: A.core, store: hub, mailer: { send: async () => undefined }, webDir: null, now: clock.now });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    office = new Office({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token });
    await office.refreshMembers();
    store = new Store(fs.mkdtempSync(path.join(tmpDir(), 'agent-')), { historyMessages: 30 });
    claude = new FakeClaude();
    agent = new Agent({ office, store, cfg, log: silent, client: claude, now: clock.now });
    const c = await call(A.core, 'S', 'consultations.create', {
      newContact: { kind: 'individual', name: 'طالب استشارة خيالي', phone: '0551112233' },
      confirmNewContact: true,
      title: 'استشارة عمالية تجريبية',
      method: 'phone',
      date: '2026-11-30',
      time: '10:00',
      durationMin: 30,
      feeMode: 'paid',
      feeAmount: 50000,
      responsibleUserId: staffId,
    });
    consId = c.id;
  });
  afterAll(() => server?.close());

  it('1. سؤال عن الجدول: يستدعي الأداة ببيانات البرنامج، ودون مبالغ في القروب', async () => {
    claude.toolThenText('get_agenda', { from: '2026-11-29', to: '2026-12-05' }, 'عندكم استشارة واحدة غدًا الساعة 10 ص.');
    const r = await agent.handle({ chat: GROUP, phone: OWNER_PHONE, senderName: 'المالك التجريبي', text: 'وش عندنا هالأسبوع؟', context: 'group' });
    expect(r).toBe('عندكم استشارة واحدة غدًا الساعة 10 ص.');
    const toolResult = claude.calls[1].messages.at(-1).content[0].content;
    expect(toolResult).toContain('استشارة عمالية تجريبية');
    expect(toolResult).toContain('سارة الخيالية');
    // لا مبالغ ولا حقول أتعاب (تُستبعد المعرّفات العشوائية أولًا حتى لا تطابق صدفةً)
    const noIds = String(toolResult).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>');
    expect(noIds).not.toMatch(/50000|500\.00|"fee[A-Za-z]*"\s*:/i);
    expect(claude.calls[0].system).toContain('Asia/Riyadh'.length ? 'بتوقيت الرياض' : '');
  });

  it('2. إضافة مهمة بطلب من القروب تُحفظ في البرنامج باسم الطالب ومسؤولها', async () => {
    claude.toolThenText('create_task', { title: 'تجهيز مذكرة الرد', due_date: '2026-12-02', assignee_name: 'سارة' }, 'أضفت المهمة لسارة.');
    await agent.handle({ chat: GROUP, phone: OWNER_PHONE, senderName: 'المالك التجريبي', text: 'أضف مهمة تجهيز مذكرة الرد لسارة يوم الأربعاء', context: 'group' });
    const t = A.core.db.get<{ id: string; assignee_user_id: string; created_by: string; due_date: string }>("SELECT id, assignee_user_id, created_by, due_date FROM tasks WHERE title = 'تجهيز مذكرة الرد'")!;
    expect(t).toMatchObject({ assignee_user_id: staffId, created_by: ownerId, due_date: '2026-12-02' });
    expect(agent.createdTaskIds.has(t.id)).toBe(true);
  });

  it('3. تعديل موعد استشارة لا يُنفّذ قبل التأكيد، ثم يُنفّذ بتأكيد عضو آخر', async () => {
    claude.toolThenText('update_consultation', { consultation_id: consId, time: '12:30', reason: 'طلب العميل' }, 'هذا يحتاج تأكيدًا: نقل الاستشارة إلى 12:30. أرسلوا «تأكيد».');
    const r = await agent.handle({ chat: GROUP, phone: OWNER_PHONE, senderName: 'المالك التجريبي', text: 'انقل استشارة الغد للساعة 12:30', context: 'group' });
    expect(r).toContain('تأكيد');
    const time = () => (call(A.core, 'S', 'consultations.get', { id: consId }) as Promise<any>).then((x) => (x.consultation ?? x).time);
    expect(await time()).toBe('10:00');
    const ok = await agent.handle({ chat: GROUP, phone: STAFF_PHONE, senderName: 'سارة الخيالية', text: 'تأكيد', context: 'group' });
    expect(ok).toContain('✅');
    expect(await time()).toBe('12:30');
    // التأكيد لا يُستخدم مرتين
    claude.queue.push({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'لا يوجد طلب معلق.' }] });
    expect(await agent.handle({ chat: GROUP, phone: STAFF_PHONE, senderName: 'سارة الخيالية', text: 'تأكيد', context: 'group' })).toBe('لا يوجد طلب معلق.');
  });

  it('4. «إلغاء» يُسقط الطلب المعلق دون تعديل، و«/جديد» يمسح السجل', async () => {
    claude.toolThenText('update_consultation', { consultation_id: consId, status: 'cancelled' }, 'إلغاء الاستشارة يحتاج تأكيدًا.');
    await agent.handle({ chat: GROUP, phone: OWNER_PHONE, senderName: 'المالك التجريبي', text: 'ألغ الاستشارة', context: 'group' });
    expect(await agent.handle({ chat: GROUP, phone: OWNER_PHONE, senderName: 'المالك التجريبي', text: 'إلغاء', context: 'group' })).toContain('لم يُنفّذ');
    const st = await call(A.core, 'S', 'consultations.get', { id: consId });
    expect((st.consultation ?? st).status).not.toBe('cancelled');
    expect(store.history(GROUP).length).toBeGreaterThan(0);
    expect(await agent.handle({ chat: GROUP, phone: OWNER_PHONE, senderName: 'المالك التجريبي', text: '/جديد', context: 'group' })).toContain('مسح');
    expect(store.history(GROUP)).toEqual([]);
  });

  it('5. الحديث الجانبي في القروب: صمت', async () => {
    claude.queue.push({ stop_reason: 'end_turn', content: [{ type: 'text', text: '<لا_رد>' }] });
    expect(await agent.handle({ chat: GROUP, phone: STAFF_PHONE, senderName: 'سارة الخيالية', text: 'صباح الخير يا شباب', context: 'group' })).toBeNull();
  });

  it('6. واتساب: يتجاهل القروبات الأخرى والأرقام غير المربوطة والخاص من غير صاحب المكتب، ويتعرف على المرسل بمعرّف LID', async () => {
    const sent: any[] = [];
    const handled: any[] = [];
    const wa = new WhatsApp({ cfg, log: silent, office, agent: { handle: async (x: any) => (handled.push(x), 'رد') } });
    wa.sock = {
      user: { id: '966511111111:3@s.whatsapp.net' },
      sendMessage: async (jid: string, c: any) => void sent.push({ jid, ...c }),
      sendPresenceUpdate: async () => undefined,
      presenceSubscribe: async () => undefined,
      readMessages: async () => undefined,
      signalRepository: { lidMapping: { getPNForLID: async (lid: string) => (lid === '99887766@lid' ? `${STAFF_PHONE}@s.whatsapp.net` : null) } },
    };
    const msg = (remoteJid: string, participant: string | undefined, text: string, extra: any = {}) => ({ key: { remoteJid, participant, fromMe: false, id: Math.random().toString(), ...extra }, message: { conversation: text } });
    await wa.handle(msg('120363999999999999@g.us', `${OWNER_PHONE}@s.whatsapp.net`, 'قروب آخر'));
    await wa.handle(msg(GROUP, '966577777777@s.whatsapp.net', 'رقم غريب'));
    await wa.handle(msg(`${STAFF_PHONE}@s.whatsapp.net`, undefined, 'خاص من موظف'));
    expect(handled).toEqual([]);
    await wa.handle(msg(GROUP, '99887766@lid', 'من سارة بمعرّف LID'));
    await wa.handle(msg(`${OWNER_PHONE}@s.whatsapp.net`, undefined, 'خاص من صاحب المكتب'));
    expect(handled.map((h) => [h.senderName, h.context])).toEqual([
      ['سارة الخيالية', 'group'],
      ['المالك التجريبي', 'dm'],
    ]);
    expect(sent.map((s) => s.jid)).toEqual([GROUP, `${OWNER_PHONE}@s.whatsapp.net`]);
    // رسالة صوتية ← رد مهذب دون معالجة
    await wa.handle({ key: { remoteJid: GROUP, participant: `${OWNER_PHONE}@s.whatsapp.net`, fromMe: false, id: 'v1' }, message: { audioMessage: {} } });
    expect(sent.at(-1).text).toContain('الصوتية');
  });

  it('7. ملخص الأحد 7:30 صباحًا مرة واحدة، مجمّع حسب المسؤول', async () => {
    const out: string[] = [];
    const sch = new Scheduler({ office, store, cfg, log: silent, agent, send: async (t: string) => void out.push(t), now: clock.now });
    await sch.weeklyDigest(); // 07:00 — قبل الموعد
    expect(out).toEqual([]);
    clock.advance(35 * 60_000); // 07:35
    await sch.weeklyDigest();
    await sch.weeklyDigest();
    expect(out.length).toBe(1);
    expect(out[0]).toContain('ملخص أسبوع المكتب');
    expect(out[0]).toMatch(/عندكم هذا الأسبوع: .*استشارات?/);
    expect(out[0]).toContain('سارة الخيالية');
    expect(out[0]).toContain('تجهيز مذكرة الرد');
    expect(out[0]).not.toMatch(/500|ريال/);
  });

  it('8. تذكير قبل الاستشارة بساعة مرة واحدة، مع الإشارة للمسؤول', async () => {
    const out: { t: string; m: string[] }[] = [];
    const sch = new Scheduler({ office, store, cfg, log: silent, agent, send: async (t: string, m: string[] = []) => void out.push({ t, m }), now: clock.now });
    // الاستشارة غدًا 12:30 الرياض = 09:30Z؛ قبلها بـ 50 دقيقة
    clock.t = new Date('2026-11-30T08:40:00.000Z').getTime();
    await sch.reminders();
    await sch.reminders();
    const c = out.filter((x) => x.t.includes('تذكير استشارة'));
    expect(c.length).toBe(1);
    expect(c[0].t).toContain(`@${STAFF_PHONE}`);
    expect(c[0].m).toEqual([`${STAFF_PHONE}@s.whatsapp.net`]);
  });

  it('8b. تذكير المهمة قبل يوم ثم قبل ساعة (مهمة دون وقت ← 9:00 صباحًا)', async () => {
    const out: string[] = [];
    const sch = new Scheduler({ office, store, cfg, log: silent, agent, send: async (t: string) => void out.push(t), now: clock.now });
    const mine = () => out.filter((t) => t.includes('تجهيز مذكرة الرد'));
    // الاستحقاق الأربعاء 2026-12-02 الساعة 9:00 الرياض = 06:00Z
    clock.t = new Date('2026-12-01T05:00:00.000Z').getTime(); // قبل 25 ساعة: لا شيء
    await sch.reminders();
    expect(mine().length).toBe(0);
    clock.t = new Date('2026-12-01T06:05:00.000Z').getTime(); // قبل يوم تقريبًا
    await sch.reminders();
    await sch.reminders();
    expect(mine().length).toBe(1);
    expect(mine()[0]).toContain('تذكير مهمة');
    clock.t = new Date('2026-12-02T05:10:00.000Z').getTime(); // قبل 50 دقيقة
    await sch.reminders();
    expect(mine().length).toBe(2);
    clock.t = new Date('2026-12-02T07:00:00.000Z').getTime(); // بعد الموعد: لا تذكير
    await sch.reminders();
    expect(mine().length).toBe(2);
  });

  it('9. مهمة جديدة من البرنامج تُبلّغ في القروب، وما أنشأه الوكيل لا يتكرر', async () => {
    const out: string[] = [];
    const sch = new Scheduler({ office, store, cfg, log: silent, agent, send: async (t: string) => void out.push(t), now: clock.now });
    store.state.lastSeq = null;
    await sch.newTasks(); // أول تشغيل: يبدأ من الآن دون إغراق القروب بالقديم
    expect(out).toEqual([]);
    const s = await call(A.core, 'S', 'auth.login', { username: OWNER.username, password: OWNER.password }).then(() => 'S');
    await call(A.core, s, 'tasks.create', { title: 'مراجعة عقد العميل', assigneeUserId: staffId, dueDate: '2026-12-03', priority: 'normal' });
    await sch.newTasks();
    expect(out.length).toBe(1);
    expect(out[0]).toContain('مهمة جديدة');
    expect(out[0]).toContain('مراجعة عقد العميل');
    expect(out[0]).toContain(`@${STAFF_PHONE}`);
    await sch.newTasks();
    expect(out.length).toBe(1);
  });

  it('10. نص الملخص بلا مواعيد', () => {
    expect(buildDigest([], '2026-12-06', '2026-12-12')).toContain('لا توجد مواعيد');
  });
});
