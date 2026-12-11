// تشغيل فعلي: قائمة «⋮» في آخر الصف — تعديل، وحذف بعد تأكيد. بيانات خيالية.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, tmpWorkspace, nav, shot, invoke, modal, riyadhDate } from './lib.mjs';

let A;
describe('قائمة ⋮: تعديل وحذف', () => {
  before(async () => {
    A = await launch(tmpWorkspace('rowmenu'));
    const { win } = A;
    const P = 'Office#Pass-2026';
    await win.getByLabel('اسمك كما يظهر في البرنامج').fill('أ. محمد الخيالي');
    await win.getByLabel('اسم المستخدم').fill('owner');
    await win.locator('input[type=password]').nth(0).fill(P);
    await win.locator('input[type=password]').nth(1).fill(P);
    await win.getByRole('button', { name: 'إنشاء الحساب' }).click();
    await win.getByTestId('recovery-code').waitFor();
    await win.getByRole('checkbox').check();
    await win.getByRole('button', { name: 'متابعة' }).click();
    await win.getByRole('heading', { name: /مرحبًا/ }).waitFor();
    const r = await invoke(win, 'consultations.create', { newContact: { kind: 'individual', name: 'طالب استشارة خيالي', phone: '0551112233' }, title: 'استشارة عقد إيجار', method: 'phone', date: riyadhDate(1), time: '10:00', durationMin: 30 });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal((await invoke(win, 'clients.create', { kind: 'individual', name: 'عميل خيالي للحذف', phone: '0500000088' })).ok, true);
  });
  after(async () => {
    await A?.app.close();
  });

  it('1. الاستشارات: «⋮» ← تعديل يفتح نموذج الاستشارة', async () => {
    const { win } = A;
    await nav(win, 'الاستشارات والاجتماعات');
    await win.getByRole('row', { name: /استشارة عقد إيجار/ }).getByRole('button', { name: 'خيارات' }).click();
    await shot(win, 'rowmenu-open');
    await win.getByRole('menuitem', { name: 'تعديل' }).click();
    const m = modal(win);
    await m.getByRole('textbox', { name: /عنوان الاستشارة|الموضوع/ }).first().waitFor();
    await m.getByRole('button', { name: 'إلغاء' }).click();
  });

  it('2. «⋮» ← حذف يطلب التأكيد؛ «إلغاء» لا يحذف، و«نعم، احذف» يحذف', async () => {
    const { win } = A;
    await win.getByRole('row', { name: /استشارة عقد إيجار/ }).getByRole('button', { name: 'خيارات' }).click();
    await win.getByRole('menuitem', { name: 'حذف' }).click();
    await win.getByText('هل تريد حذف الاستشارة «استشارة عقد إيجار» نهائيًا؟', { exact: false }).waitFor();
    await shot(win, 'rowmenu-confirm');
    await win.getByRole('button', { name: 'إلغاء' }).last().click();
    await win.getByRole('row', { name: /استشارة عقد إيجار/ }).getByRole('button', { name: 'خيارات' }).waitFor();
    await win.getByRole('row', { name: /استشارة عقد إيجار/ }).getByRole('button', { name: 'خيارات' }).click();
    await win.getByRole('menuitem', { name: 'حذف' }).click();
    await win.getByRole('button', { name: 'نعم، احذف' }).click();
    await win.getByText('حُذف الاستشارة').waitFor();
    await win.getByRole('row', { name: /استشارة عقد إيجار/ }).getByRole('button', { name: 'خيارات' }).waitFor({ state: 'detached' });
  });

  it('3. العملاء: حذف عميل دون ارتباطات', async () => {
    const { win } = A;
    await nav(win, 'العملاء والشركات');
    await win.getByRole('row', { name: /عميل خيالي للحذف/ }).getByRole('button', { name: 'خيارات' }).click();
    await win.getByRole('menuitem', { name: 'حذف' }).click();
    await win.getByRole('button', { name: 'نعم، احذف' }).click();
    await win.getByRole('row', { name: /عميل خيالي للحذف/ }).getByRole('button', { name: 'خيارات' }).waitFor({ state: 'detached' });
    await shot(win, 'rowmenu-clients');
  });

  it('4. المستخدمون: «⋮» ← حذف الحساب بعد التأكيد يخفيه من القائمة', async () => {
    const { win } = A;
    assert.equal((await invoke(win, 'users.create', { displayName: 'علي الخيالي', username: 'ali.test', password: 'Ali#Pass-2026x', permissions: [] })).ok, true);
    await win.evaluate(() => { location.hash = '#/settings?tab=users'; });
    const row = win.getByRole('row', { name: /علي الخيالي/ });
    await row.getByRole('button', { name: 'خيارات' }).click();
    await win.getByRole('menuitem', { name: 'حذف' }).click();
    await win.getByText(/يُمنع دخوله فورًا/).waitFor();
    await shot(win, 'rowmenu-user-confirm');
    await win.getByRole('button', { name: 'نعم، احذف' }).click();
    await win.getByText('حُذف الحساب').waitFor();
    await row.waitFor({ state: 'detached' });
  });

  it('5. حذف شامل: عميل له قضية ووكالة — رسالة أولى ترفض وتذكر المرتبطات، ثم «نعم، احذف الكل» يحذفه بكل ما يرتبط به', async () => {
    const { win } = A;
    const c = await invoke(win, 'clients.create', { kind: 'individual', name: 'عميل خيالي مرتبط', phone: '0500000077' });
    assert.equal(c.ok, true);
    assert.equal((await invoke(win, 'cases.create', { clientId: c.data.id, title: 'قضية خيالية للحذف', caseType: 'labor' })).ok, true);
    await win.evaluate((id) => { location.hash = `#/clients/${id}?tab=cases`; }, c.data.id);
    await win.getByText('قضية خيالية للحذف').first().waitFor();
    await win.evaluate(() => { location.hash = '#/clients'; });
    await nav(win, 'العملاء والشركات');
    await win.getByRole('row', { name: /عميل خيالي مرتبط/ }).getByRole('button', { name: 'خيارات' }).click();
    await win.getByRole('menuitem', { name: 'حذف' }).click();
    await win.getByRole('button', { name: 'نعم، احذف' }).click();
    await win.getByText(/مع كل هذه السجلات المرتبطة/).waitFor();
    await shot(win, 'rowmenu-force-confirm');
    await win.getByRole('button', { name: 'نعم، احذف الكل' }).click();
    await win.getByText('حُذف العميل').waitFor();
    await win.getByRole('row', { name: /عميل خيالي مرتبط/ }).waitFor({ state: 'detached' });
    const left = await invoke(win, 'cases.list', {});
    assert.equal(JSON.stringify(left.data ?? []).includes('قضية خيالية للحذف'), false);
  });
});
