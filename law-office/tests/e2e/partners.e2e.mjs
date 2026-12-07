// تشغيل فعلي: «الدخل اليومي» و«نصيب الشركاء»، وظهور الأيقونتين حسب صلاحية يمنحها صاحب المكتب. بيانات خيالية.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, tmpWorkspace, nav, shot, invoke, modal, riyadhDate } from './lib.mjs';

const OWNER = { name: 'أ. محمد الخيالي', user: 'owner', pass: 'Office#Pass-2026' };
const STAFF = { name: 'موظف خيالي', user: 'staff', pass: 'Staff#Pass-2026' };
let A;
async function login(win, u) {
  await win.getByLabel('اسم المستخدم').fill(u.user);
  await win.locator('input[type=password]').fill(u.pass);
  await win.getByRole('button', { name: /دخول/ }).click();
  await win.locator('nav').getByRole('link', { name: 'الرئيسية', exact: true }).waitFor();
}
async function logout(win) {
  await invoke(win, 'auth.logout', {});
  await win.evaluate(() => location.reload());
  await win.getByLabel('اسم المستخدم').waitFor();
}

describe('الدخل اليومي ونصيب الشركاء', () => {
  before(async () => {
    A = await launch(tmpWorkspace('partners'));
    const { win } = A;
    await win.getByLabel('اسمك كما يظهر في البرنامج').fill(OWNER.name);
    await win.getByLabel('اسم المستخدم').fill(OWNER.user);
    await win.locator('input[type=password]').nth(0).fill(OWNER.pass);
    await win.locator('input[type=password]').nth(1).fill(OWNER.pass);
    await win.getByRole('button', { name: 'إنشاء الحساب' }).click();
    await win.getByTestId('recovery-code').waitFor();
    await win.getByRole('checkbox').check();
    await win.getByRole('button', { name: 'متابعة' }).click();
    await win.getByRole('heading', { name: /مرحبًا/ }).waitFor();
    assert.equal((await invoke(win, 'users.create', { displayName: STAFF.name, username: STAFF.user, password: STAFF.pass, permissions: [] })).ok, true);
  });
  after(async () => {
    await A?.app.close();
  });

  it('1. الدخل اليومي: إضافة دخل من «منصة إيجار» و«صحيفة إلكترونية»', async () => {
    const { win } = A;
    await nav(win, 'الدخل اليومي');
    for (const [src, amt] of [['منصة إيجار', '400'], ['صحيفة إلكترونية', '600']]) {
      await win.getByRole('button', { name: 'إضافة دخل' }).click();
      const m = modal(win);
      await m.getByLabel('المصدر').selectOption({ label: src });
      await m.getByLabel(/^المبلغ/).fill(amt);
      await m.getByRole('button', { name: 'حفظ' }).click();
      await m.waitFor({ state: 'detached' });
    }
    await win.getByText('1,000.00 ر.س').first().waitFor();
    await shot(win, 'income-page');
  });

  it('2. نصيب الشركاء: 1000 ريال ← 250 لكل شريك من الأربعة', async () => {
    const { win } = A;
    await nav(win, 'نصيب الشركاء');
    for (const n of ['محمد', 'علي', 'المكتب', 'طرف رابع']) await win.locator('.partner-card', { hasText: n }).getByText('250.00 ر.س').waitFor();
    await shot(win, 'partners-page');
  });

  it('3. الموظف لا يرى الأيقونتين حتى يمنحه صاحب المكتب الصلاحية', async () => {
    const { win } = A;
    await logout(win);
    await login(win, STAFF);
    assert.equal(await win.locator('nav').getByRole('link', { name: 'نصيب الشركاء' }).count(), 0);
    assert.equal(await win.locator('nav').getByRole('link', { name: 'الدخل اليومي' }).count(), 0);
    await logout(win);
    await login(win, OWNER);
    const u = (await invoke(win, 'users.list', {})).data.find((x) => x.username === STAFF.user);
    assert.equal((await invoke(win, 'users.update', { id: u.id, displayName: u.displayName, active: true, permissions: ['income.manage'] })).ok, true);
    await logout(win);
    await login(win, STAFF);
    await win.locator('nav').getByRole('link', { name: 'الدخل اليومي' }).waitFor();
    assert.equal(await win.locator('nav').getByRole('link', { name: 'نصيب الشركاء' }).count(), 0);
  });
});
