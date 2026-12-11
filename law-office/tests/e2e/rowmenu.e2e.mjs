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
    // الجدول عريض فيُمرَّر أفقيًا؛ والقائمة تُغلق عند التمرير، فنضغط دون تمرير
    await row.getByRole('button', { name: 'خيارات' }).scrollIntoViewIfNeeded();
    await row.getByRole('button', { name: 'خيارات' }).click();
    await win.getByRole('menuitem', { name: 'حذف' }).dispatchEvent('click');
    await win.getByText(/يُمنع دخوله فورًا/).waitFor();
    await shot(win, 'rowmenu-user-confirm');
    await win.getByRole('button', { name: 'نعم، احذف' }).click();
    await win.getByText('حُذف الحساب').waitFor();
    await row.waitFor({ state: 'detached' });
  });
});

