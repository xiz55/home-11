// تشغيل فعلي: البريد الداخلي — صاحب المكتب يرسل لموظف، فيظهر للموظف الرقم 1 على أيقونة البريد ويختفي بعد فتح الرسالة. بيانات خيالية.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, tmpWorkspace, nav, shot, invoke, modal } from './lib.mjs';

const OWNER = { name: 'أ. محمد الخيالي', user: 'owner', pass: 'Office#Pass-2026' };
const STAFF = { name: 'سارة الموظفة الخيالية', user: 'sara', pass: 'Staff#Pass-2026' };
let A;

async function login(win, u) {
  await win.getByLabel('اسم المستخدم').fill(u.user);
  await win.locator('input[type=password]').fill(u.pass);
  await win.getByRole('button', { name: /دخول/ }).click();
  try {
    await win.locator('nav').getByRole('link', { name: 'الرئيسية', exact: true }).waitFor({ timeout: 8000 });
  } catch (e) {
    await shot(win, 'messages-login-fail');
    throw e;
  }
}
async function logout(win) {
  await win.getByRole('button', { name: new RegExp(OWNER.name.slice(3) + '|' + STAFF.name.slice(0, 4)) }).first().click();
  await win.getByRole('button', { name: 'تسجيل الخروج' }).click();
  await win.getByLabel('اسم المستخدم').waitFor();
}

describe('البريد الداخلي', () => {
  before(async () => {
    A = await launch(tmpWorkspace('messages'));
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
    const r = await invoke(win, 'users.create', { displayName: STAFF.name, username: STAFF.user, password: STAFF.pass, permissions: [] });
    assert.equal(r.ok, true, JSON.stringify(r));
  });
  after(async () => {
    await A?.app.close();
  });

  it('1. صاحب المكتب يكتب رسالة ويختار المستلم', async () => {
    const { win } = A;
    await nav(win, 'البريد الداخلي');
    await win.getByRole('button', { name: 'رسالة جديدة' }).click();
    const m = modal(win);
    await m.getByRole('button', { name: STAFF.name }).click();
    await m.getByLabel('الموضوع').fill('تجهيز ملف الجلسة');
    await m.getByLabel('الرسالة').fill('أرجو تجهيز ملف جلسة الأحد ورفع المذكرة.');
    await shot(win, 'messages-compose');
    await m.getByRole('button', { name: 'إرسال' }).click();
    await win.getByText('أُرسلت الرسالة').last().waitFor();
    await win.getByRole('tab', { name: /المرسل/ }).click();
    await win.getByText('تجهيز ملف الجلسة').waitFor();
    await win.getByText('قُرئت 0/1').waitFor();
  });

  it('2. الموظف يرى الرقم 1 على أيقونة البريد، ويختفي بعد فتح الرسالة', async () => {
    const { win } = A;
    await logout(win);
    await login(win, STAFF);
    const badge = win.getByTestId('mail-badge');
    await badge.waitFor();
    assert.equal((await badge.textContent()).trim(), '1');
    await shot(win, 'messages-badge');
    await nav(win, 'البريد الداخلي');
    await win.getByRole('tab', { name: /الوارد/ }).click();
    await win.getByText('تجهيز ملف الجلسة').click();
    await win.locator('.msg .body', { hasText: 'أرجو تجهيز ملف جلسة الأحد' }).waitFor();
    await badge.waitFor({ state: 'detached' });
    await shot(win, 'messages-read');
  });

  it('3. الرد يصل لصاحب المكتب في السلسلة نفسها، ويظهر له الرقم 1', async () => {
    const { win } = A;
    await win.getByRole('button', { name: 'رد', exact: true }).click();
    const m = modal(win);
    await m.getByLabel('الرسالة').fill('تم، الملف جاهز.');
    await m.getByRole('button', { name: 'إرسال' }).click();
    await win.getByText('أُرسلت الرسالة').last().waitFor();
    await logout(win);
    await login(win, OWNER);
    assert.equal((await win.getByTestId('mail-badge').textContent()).trim(), '1');
    await nav(win, 'البريد الداخلي');
    await win.getByRole('tab', { name: /الوارد/ }).click();
    await win.getByText('رد: تجهيز ملف الجلسة').click();
    await win.locator('.msg .body', { hasText: 'تم، الملف جاهز.' }).waitFor();
    await win.locator('.msg .body', { hasText: 'أرجو تجهيز ملف جلسة الأحد' }).waitFor();
    await win.getByTestId('mail-badge').waitFor({ state: 'detached' });
    await shot(win, 'messages-thread');
  });
});
