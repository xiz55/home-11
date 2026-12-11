// نصيب الشركاء والدخل اليومي — ببيانات خيالية.
import { describe, it, expect, beforeAll } from 'vitest';
import { call, callErr, makeCore, seedCompany, setupOwner, CONSULTANT } from './helpers';

describe('نصيب الشركاء والدخل اليومي', () => {
  const { core } = makeCore();
  let s = '';
  const S2 = 'S-pt';
  let ids: Awaited<ReturnType<typeof seedCompany>>;
  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    ids = await seedCompany(core, s);
    await call(core, s, 'users.create', { ...CONSULTANT, permissions: [] });
    await call(core, S2, 'auth.login', { username: CONSULTANT.username, password: CONSULTANT.password });
  });

  it('1) الشركاء الافتراضيون: محمد وعلي والمكتب وطرف رابع، 25% لكل منهم', async () => {
    const p = await call(core, s, 'partners.list');
    expect(p.map((x: { name: string; sharePct: number }) => `${x.name}:${x.sharePct}`)).toEqual(['محمد:25', 'علي:25', 'المكتب:25', 'طرف رابع:25']);
  });

  it('2) الدخل اليومي ودفعات الأتعاب تنعكس في نصيب كل شريك بدقة الهللة', async () => {
    await call(core, s, 'payments.create', { contractId: ids.contractId, amount: 100000, paidOn: '2026-12-05', method: 'نقدًا' });
    await call(core, s, 'income.save', { date: '2026-12-05', source: 'ejournal', amount: 30000 });
    await call(core, s, 'income.save', { date: '2026-12-06', source: 'ejar', amount: 20001 });
    await call(core, s, 'income.save', { date: '2026-11-30', source: 'enforcement', amount: 99900 }); // خارج الشهر
    const r = await call(core, s, 'partners.summary', { from: '2026-12-01', to: '2026-12-31' });
    expect(r.total).toBe(150001);
    const amounts = r.partners.map((x: { amount: number }) => x.amount);
    expect(amounts.reduce((a: number, b: number) => a + b, 0)).toBe(150001);
    expect(Math.max(...amounts) - Math.min(...amounts)).toBeLessThanOrEqual(1);
    expect(r.sources.find((x: { key: string }) => x.key === 'contracts').amount).toBe(100000);
    expect(r.sources.find((x: { key: string }) => x.key === 'ejar').amount).toBe(20001);
    expect(r.months.at(-1)).toMatchObject({ month: '2026-12', fees: 100000, other: 50001 });
  });

  it('3) تعديل النسب لصاحب المكتب فقط، ومجموعها 100%؛ وإيقاف احتساب دفعات الأتعاب', async () => {
    const p = await call(core, s, 'partners.list');
    expect((await callErr(core, s, 'partners.save', { partners: p.map((x: { id: string; name: string }) => ({ id: x.id, name: x.name, sharePct: 30 })) })).code).toBe('VALIDATION');
    await call(core, s, 'partners.save', { partners: [{ id: p[0].id, name: 'محمد', sharePct: 40 }, { id: p[1].id, name: 'علي', sharePct: 20 }, { id: p[2].id, name: 'المكتب', sharePct: 20 }, { id: p[3].id, name: 'طرف رابع', sharePct: 20 }], includeFeePayments: false });
    const r = await call(core, s, 'partners.summary', { from: '2026-12-01', to: '2026-12-31' });
    expect(r.total).toBe(50001);
    expect(r.partners[0]).toMatchObject({ name: 'محمد', sharePct: 40 });
    // 40% من 500.01 = 200.004 ← تُقرب لأقرب هللة ويُعطى الباقي لأكبر كسر؛ المجموع مطابق تمامًا
    expect(r.partners[0].amount).toBe(20001);
    expect(r.partners.reduce((a: number, x: { amount: number }) => a + x.amount, 0)).toBe(50001);
  });

  it('4) الصلاحيات: دون صلاحية لا يرى الموظف الشركاء ولا الدخل؛ وبمنحها يرى', async () => {
    expect((await callErr(core, S2, 'partners.summary', {})).code).toBe('FORBIDDEN');
    expect((await callErr(core, S2, 'income.list', {})).code).toBe('FORBIDDEN');
    const u = (await call(core, s, 'users.list')).find((x: { username: string }) => x.username === CONSULTANT.username);
    await call(core, s, 'users.update', { id: u.id, displayName: u.displayName, active: true, permissions: ['income.manage'] });
    await call(core, S2, 'auth.login', { username: CONSULTANT.username, password: CONSULTANT.password });
    expect((await call(core, S2, 'income.list', { from: '2026-12-01', to: '2026-12-31' })).length).toBe(2);
    expect((await callErr(core, S2, 'partners.summary', {})).code).toBe('FORBIDDEN');
    expect((await callErr(core, S2, 'partners.save', { partners: [{ name: 'x', sharePct: 100 }] })).code).toBe('FORBIDDEN');
  });

  it('5) «أخرى» تتطلب وصفًا؛ والتعديل والحذف', async () => {
    expect((await callErr(core, s, 'income.save', { date: '2026-12-07', source: 'other', amount: 1000 })).code).toBe('VALIDATION');
    const r = await call(core, s, 'income.save', { date: '2026-12-07', source: 'other', amount: 1000, description: 'رسوم خيالية' });
    await call(core, s, 'income.save', { id: r.id, date: '2026-12-07', source: 'other', amount: 2000, description: 'رسوم خيالية' });
    expect((await call(core, s, 'income.list', { from: '2026-12-07', to: '2026-12-07' }))[0].amount).toBe(2000);
    await call(core, s, 'income.delete', { id: r.id });
    expect(await call(core, s, 'income.list', { from: '2026-12-07', to: '2026-12-07' })).toHaveLength(0);
  });
});
