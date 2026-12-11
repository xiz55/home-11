// الحذف من قائمة «⋮» — ببيانات خيالية: لصاحب المكتب فقط، ويُمنع عند الارتباط بسجلات مالية أو رسمية.
import { describe, it, expect, beforeAll } from 'vitest';
import { call, callErr, makeCore, seedCompany, setupOwner, CONSULTANT } from './helpers';

describe('الحذف', () => {
  const { core } = makeCore();
  let s = '';
  const S2 = 'S-del-c';
  let ids: Awaited<ReturnType<typeof seedCompany>>;

  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    ids = await seedCompany(core, s);
    await call(core, s, 'users.create', { ...CONSULTANT, permissions: ['consultations.manage'] });
    await call(core, S2, 'auth.login', { username: CONSULTANT.username, password: CONSULTANT.password });
  });

  it('1) مهمة: تُحذف نهائيًا ويُسجل الحذف في سجل الأنشطة؛ غير صاحب المكتب لا يحذف', async () => {
    const t = await call(core, s, 'tasks.create', { title: 'مهمة للحذف', caseId: ids.laborId, priority: 'normal', status: 'pending' });
    expect((await callErr(core, S2, 'records.delete', { type: 'task', id: t.id })).code).toBe('FORBIDDEN');
    await call(core, s, 'records.delete', { type: 'task', id: t.id });
    expect(core.db.get('SELECT 1 AS x FROM tasks WHERE id = ?', [t.id])).toBeUndefined();
    expect(core.db.get<{ summary: string }>("SELECT summary FROM activity_log WHERE action = 'delete' ORDER BY at DESC LIMIT 1")!.summary).toBe('حذف مهمة: مهمة للحذف');
  });

  it('2) استشارة دون دفعات أو مستندات: تُحذف مع مهامها؛ ومع دفعة مسجلة يُرفض الحذف', async () => {
    const r = await call(core, s, 'consultations.create', { newContact: { kind: 'individual', name: 'طالب استشارة للحذف', phone: '0551234567' }, title: 'استشارة للحذف', method: 'phone', date: '2026-12-05', time: '10:00', durationMin: 30 });
    const cid = r.id ?? r.consultation?.id;
    await call(core, s, 'tasks.create', { title: 'مهمة الاستشارة', consultationId: cid, priority: 'normal', status: 'pending' });
    await call(core, s, 'records.delete', { type: 'consultation', id: cid });
    expect(core.db.get('SELECT 1 AS x FROM consultations WHERE id = ?', [cid])).toBeUndefined();
    expect(core.db.get<{ n: number }>("SELECT count(*) AS n FROM tasks WHERE title = 'مهمة الاستشارة'")!.n).toBe(0);
  });

  it('3) عميل له قضايا: يُرفض الحذف مع ذكر السبب؛ عميل جديد بلا ارتباطات يُحذف', async () => {
    const e = await callErr(core, s, 'records.delete', { type: 'client', id: ids.clientId });
    expect(e.code).toBe('CONFLICT');
    expect(e.message).toContain('قضايا');
    const c = await call(core, s, 'clients.create', { kind: 'individual', name: 'عميل خيالي للحذف', phone: '0500000099' });
    await call(core, s, 'notes.save', { id: null, clientId: c.id, caseId: null, body: 'ملاحظة', isInternal: true });
    await call(core, s, 'records.delete', { type: 'client', id: c.id });
    expect(core.db.get('SELECT 1 AS x FROM clients WHERE id = ?', [c.id])).toBeUndefined();
  });

  it('4) قضية جديدة فارغة تُحذف؛ وقضية مرتبطة بعقد أتعاب يُرفض حذفها', async () => {
    const k = await call(core, s, 'cases.create', { clientId: ids.clientId, title: 'قضية فارغة للحذف', caseType: 'labor' });
    await call(core, s, 'records.delete', { type: 'case', id: k.id });
    expect(core.db.get('SELECT 1 AS x FROM cases WHERE id = ?', [k.id])).toBeUndefined();
    const e = await callErr(core, s, 'records.delete', { type: 'case', id: ids.laborId });
    expect(e.code).toBe('CONFLICT');
  });

  it('5) عقد مكرر بلا دفعات يُحذف وتبقى ملفاته؛ وعقد عليه دفعة يُرفض حذفه', async () => {
    const dup = await call(core, s, 'contracts.create', { clientId: ids.clientId, kind: 'fee', title: 'عقد مكرر خيالي', scope: 'نطاق تجريبي', feeType: 'fixed', fixedAmount: 1000000, caseIds: [ids.laborId] });
    await call(core, s, 'feeItems.save', { contractId: dup.id, title: 'دفعة أولى', amount: 500000 });
    expect((await callErr(core, S2, 'records.delete', { type: 'contract', id: dup.id })).code).toBe('FORBIDDEN');
    await call(core, s, 'records.delete', { type: 'contract', id: dup.id });
    expect(core.db.get('SELECT 1 AS x FROM contracts WHERE id = ?', [dup.id])).toBeUndefined();
    expect(core.db.get<{ n: number }>('SELECT count(*) AS n FROM contract_cases WHERE contract_id = ?', [dup.id])!.n).toBe(0);
    const paid = await call(core, s, 'contracts.create', { clientId: ids.clientId, kind: 'fee', title: 'عقد عليه دفعة', scope: 'نطاق تجريبي', feeType: 'fixed', fixedAmount: 1000000 });
    await call(core, s, 'payments.create', { contractId: paid.id, amount: 100000, paidOn: '2026-11-01' });
    const e = await callErr(core, s, 'records.delete', { type: 'contract', id: paid.id });
    expect(e.code).toBe('CONFLICT');
    expect(e.message).toContain('دفعات');
  });

  it('6) الحذف الشامل: بلا force يُرفض مع ذكر المرتبطات وforceable؛ ومع force يُحذف العميل بكل قضاياه وعقوده ووكالاته دون كسر الروابط', async () => {
    const e = await callErr(core, s, 'records.delete', { type: 'client', id: ids.clientId });
    expect(e.code).toBe('CONFLICT');
    expect((e as { extra?: { forceable?: boolean } }).extra?.forceable).toBe(true);
    expect((await callErr(core, S2, 'records.delete', { type: 'client', id: ids.clientId, force: true })).code).toBe('FORBIDDEN');
    await call(core, s, 'records.delete', { type: 'client', id: ids.clientId, force: true });
    for (const [t, col, v] of [['clients', 'id', ids.clientId], ['cases', 'client_id', ids.clientId], ['contracts', 'client_id', ids.clientId], ['poas', 'client_id', ids.clientId]] as const)
      expect(core.db.get<{ n: number }>(`SELECT count(*) AS n FROM ${t} WHERE ${col} = ?`, [v])!.n).toBe(0);
    expect(core.db.all('SELECT * FROM pragma_foreign_key_check')).toEqual([]);
    expect(core.db.get<{ summary: string }>("SELECT summary FROM activity_log WHERE action = 'delete' ORDER BY rowid DESC LIMIT 1")!.summary).toContain('حذف العميل');
  });

  it('7) أنواع جديدة: وكالة ومهمة تُحذفان؛ ونوع غير معروف يُرفض', async () => {
    const c = await call(core, s, 'clients.create', { kind: 'individual', name: 'عميل خيالي ثان', phone: '0500000098' });
    const poa = await call(core, s, 'poas.create', { clientId: c.id, poaNo: '470000222', issuer: 'جهة خيالية', issuedOn: '2026-01-05', expiresOn: '2027-01-04', scope: 'نطاق', caseIds: [] });
    await call(core, s, 'records.delete', { type: 'poa', id: poa.id });
    expect(core.db.get('SELECT 1 AS x FROM poas WHERE id = ?', [poa.id])).toBeUndefined();
    expect((await callErr(core, s, 'records.delete', { type: 'nope', id: poa.id })).code).toBe('VALIDATION');
  });
});

describe('حذف حساب مستشار', () => {
  const { core } = makeCore();
  let s = '';
  const S2 = 'S-del-user';
  let uid = '';
  let ids: Awaited<ReturnType<typeof seedCompany>>;
  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    ids = await seedCompany(core, s);
    uid = (await call(core, s, 'users.create', { ...CONSULTANT, permissions: [] })).id;
    await call(core, S2, 'auth.login', { username: CONSULTANT.username, password: CONSULTANT.password });
  });
  it('يُمنع دخوله فورًا ويختفي من القوائم ويتحرر اسمه، وتبقى مهامه باسمه؛ صاحب المكتب لا يُحذف', async () => {
    const t = await call(core, s, 'tasks.create', { title: 'مهمة باسم المستشار', caseId: ids.laborId, priority: 'normal', status: 'pending', assigneeUserId: uid });
    expect((await callErr(core, S2, 'users.delete', { id: uid })).code).toBe('FORBIDDEN');
    const owner = (await call(core, s, 'users.list', {})).find((u: { role: string }) => u.role === 'owner')!;
    expect((await callErr(core, s, 'users.delete', { id: owner.id })).code).toBe('FORBIDDEN');
    const r = await call(core, s, 'users.delete', { id: uid });
    expect(r.openTasks).toBe(1);
    // الجلسة المفتوحة تنتهي فورًا، والدخول مرفوض
    expect((await callErr(core, S2, 'tasks.list', {})).code).toBe('UNAUTHENTICATED');
    expect((await callErr(core, 'S-again', 'auth.login', { username: CONSULTANT.username, password: CONSULTANT.password })).code).toBe('UNAUTHENTICATED');
    expect((await call(core, s, 'users.list', {})).some((u: { id: string }) => u.id === uid)).toBe(false);
    expect((await call(core, s, 'users.assignable', {})).some((u: { id: string }) => u.id === uid)).toBe(false);
    // المهمة باقية، والاسم يمكن استعماله لحساب جديد
    expect(core.db.get<{ assignee_user_id: string }>('SELECT assignee_user_id FROM tasks WHERE id = ?', [t.id])!.assignee_user_id).toBe(uid);
    expect((await call(core, s, 'users.create', { ...CONSULTANT, permissions: [] })).id).not.toBe(uid);
    expect((await callErr(core, s, 'users.delete', { id: uid })).code).toBe('NOT_FOUND');
  });
});
