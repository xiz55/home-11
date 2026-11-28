// واجهة وكيل واتساب على خادم المكتب: صلاحيات العضو صاحب الرقم، حجب المبالغ في القروب، التعديل الجزئي، وأحداث المهام الجديدة.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { AddressInfo } from 'node:net';
import { HubStore } from '../../src/hub/store';
import { createHubServer } from '../../src/hub/server';
import { createDevice } from '../../src/hub/auth';
import { ensureAgentSchema, normalizePhone, stripFinance } from '../../src/hub/agent';
import { call, makeCore, setupOwner, tmpDir, Clock, CONSULTANT } from '../unit/helpers';

describe('واجهة وكيل واتساب', () => {
  const clock = new Clock('2026-11-29T05:00:00.000Z');
  const A = makeCore(tmpDir(), clock);
  let base = '';
  let token = '';
  let server: ReturnType<typeof createHubServer>;
  let ownerId = '';
  let consId = '';
  const OWNER_PHONE = '966500000001';
  const STAFF_PHONE = '966500000002';
  const post = async (p: string, body: unknown, tok = token) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: JSON.stringify(body) });
    return { status: r.status, body: (await r.json()) as any };
  };
  const agent = (channel: string, payload: unknown, phone = OWNER_PHONE, context: 'group' | 'dm' = 'group') => post('/api/agent/call', { phone, channel, payload, context }).then((r) => r.body);

  beforeAll(async () => {
    await setupOwner(A.core, 'S');
    ownerId = (await call(A.core, 'S', 'auth.me')).id;
    const staff = await call(A.core, 'S', 'users.create', { ...CONSULTANT, permissions: [] });
    const store = new HubStore(() => A.core.db);
    store.enable();
    ensureAgentSchema(A.core);
    A.core.db.run('INSERT INTO hub_user_whatsapp (user_id, phone) VALUES (?, ?), (?, ?)', [ownerId, OWNER_PHONE, staff.id, STAFF_PHONE]);
    token = createDevice(A.core.db, clock.now(), ownerId, 'agent', 'وكيل واتساب', 'whatsapp').token;
    server = createHubServer({ core: A.core, store, mailer: { send: async () => undefined }, webDir: null, now: clock.now });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const c = await call(A.core, 'S', 'consultations.create', {
      newContact: { kind: 'individual', name: 'طالب استشارة خيالي', phone: '0551112233' },
      confirmNewContact: true,
      title: 'استشارة عمالية تجريبية',
      method: 'phone',
      date: '2026-12-01',
      time: '10:00',
      durationMin: 30,
      feeMode: 'paid',
      feeAmount: 50000,
      responsibleUserId: ownerId,
    });
    consId = c.id;
  });
  afterAll(() => server?.close());

  it('توحيد الأرقام السعودية', () => {
    expect(normalizePhone('0500000001')).toBe('966500000001');
    expect(normalizePhone('+966 50 000 0001')).toBe('966500000001');
    expect(normalizePhone('٠٥٠٠٠٠٠٠٠١')).toBe('966500000001');
  });

  it('مفتاح غير صالح يُرفض، وقائمة الأعضاء تعيد المربوطين فقط', async () => {
    expect((await post('/api/agent/members', {}, 'wrong-token-1234567890')).status).toBe(401);
    const m = await post('/api/agent/members', {});
    expect(m.body.map((x: { phone: string }) => x.phone).sort()).toEqual([OWNER_PHONE, STAFF_PHONE]);
  });

  it('رقم غير مربوط وأمر غير مسموح يُرفضان', async () => {
    expect((await agent('tasks.list', {}, '966599999999')).error.code).toBe('FORBIDDEN');
    expect((await agent('backup.create', {})).error.code).toBe('FORBIDDEN');
    expect((await agent('users.create', {})).error.code).toBe('FORBIDDEN');
  });

  it('إضافة مهمة باسم العضو وتظهر في أحداث المهام الجديدة', async () => {
    const before = (await post('/api/agent/changes', { since: -1 })).body.maxSeq;
    const r = await agent('tasks.create', { title: 'تجهيز مذكرة الرد', dueDate: '2026-12-02', assigneeUserId: ownerId, priority: 'high' });
    expect(r.ok).toBe(true);
    const ch = (await post('/api/agent/changes', { since: before })).body;
    expect(ch.events).toEqual([expect.objectContaining({ type: 'task_created', title: 'تجهيز مذكرة الرد', dueDate: '2026-12-02', assigneeName: 'المالك التجريبي' })]);
    // مسجلة في سجل الأنشطة باسم العضو الذي طلبها
    const act = A.core.db.get<{ user_id: string }>("SELECT user_id FROM activity_log WHERE summary LIKE '%تجهيز مذكرة الرد%' ORDER BY rowid DESC LIMIT 1");
    expect(act?.user_id).toBe(ownerId);
  });

  it('المبالغ تُحذف في القروب وتظهر في الخاص', async () => {
    const g = await agent('consultations.get', { id: consId }, OWNER_PHONE, 'group');
    const d = await agent('consultations.get', { id: consId }, OWNER_PHONE, 'dm');
    expect(JSON.stringify(g.data)).not.toMatch(/"(finance|feeAmount)"/);
    expect(JSON.stringify(d.data)).toMatch(/finance|fee/i);
    expect(stripFinance({ dueDate: 'x', due: 5, a: { feeAmount: 1 } })).toEqual({ dueDate: 'x', a: {} });
  });

  it('تعديل جزئي للاستشارة (الوقت) يبقي بقية الحقول والمبلغ كما هي', async () => {
    const r = await agent('agent.patchConsultation', { id: consId, changes: { time: '12:30' }, changeReason: 'طلب العميل' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const c = (await call(A.core, 'S', 'consultations.get', { id: consId })) as any;
    const cc = c.consultation ?? c;
    expect(cc.time).toBe('12:30');
    expect(cc.title).toBe('استشارة عمالية تجريبية');
    expect(cc.finance?.due ?? cc.finance?.amount).toBe(50000);
  });

  it('الموظف بلا صلاحيات لا يرى ما لا يسمح له به البرنامج', async () => {
    const r = await agent('consultations.get', { id: consId }, STAFF_PHONE);
    expect(r.ok).toBe(false);
  });
});
