// تشغيل فعلي: سند استلام لدفعة (نسختان) على ورق مكتب تجريبي، والتاريخ الهجري في حقول التاريخ. بيانات خيالية.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, tmpWorkspace, nav, shot, invoke, mockOpen, mockSave, modal, OUT } from './lib.mjs';

let A;
describe('سند الاستلام والتاريخ الهجري', () => {
  before(async () => {
    A = await launch(tmpWorkspace('receipt'));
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
    assert.equal((await invoke(win, 'settings.update', { 'office.crNo': '7000000001' })).ok, true);
    const c = (await invoke(win, 'clients.create', { kind: 'individual', name: 'عميل خيالي', phone: '0500000123' })).data;
    const k = (await invoke(win, 'contracts.create', { clientId: c.id, kind: 'fee', title: 'أتعاب خيالية', scope: 'نطاق خيالي', feeType: 'fixed', fixedAmount: 500000, caseIds: [] })).data;
    assert.equal((await invoke(win, 'payments.create', { contractId: k.id, amount: 50000, paidOn: '2026-12-02', method: 'نقدًا' })).ok, true);
  });
  after(async () => {
    await A?.app.close();
  });

  it('1. رفع ورق مكتب (صورة تجريبية) من الإعدادات', async () => {
    const { win } = A;
    const img = path.join(OUT, 'letterhead-test.png');
    fs.writeFileSync(img, await win.screenshot({ clip: { x: 0, y: 0, width: 420, height: 594 } }));
    await nav(win, 'الإعدادات');
    await mockOpen(A.app, img);
    await win.getByRole('button', { name: 'رفع ورق المكتب' }).click();
    await win.getByRole('button', { name: 'تغيير ورق المكتب' }).waitFor();
  });

  it('2. الأتعاب: «سند استلام» يعرض نسختين بالمبلغ كتابة والتاريخ الهجري، ويُحفظ PDF من صفحتين', async () => {
    const { win } = A;
    await nav(win, 'الأتعاب');
    await win.getByRole('button', { name: 'سند استلام' }).first().click();
    const frame = win.frameLocator('.receipt-preview iframe');
    await frame.getByText('نسخة العميل').waitFor();
    await frame.getByText('نسخة المكتب').waitFor();
    await frame.getByText('فقط خمسمائة ريال سعودي لا غير').first().waitFor();
    await frame.getByText(/22 جمادى الآخرة 1448 هـ/).first().waitFor();
    await shot(win, 'receipt-preview');
    const pdf = path.join(OUT, 'receipt-test.pdf');
    fs.rmSync(pdf, { force: true });
    await mockSave(A.app, pdf);
    await win.getByRole('button', { name: 'حفظ PDF' }).click();
    await win.getByText('حُفظ السند PDF').waitFor();
    const txt = fs.readFileSync(pdf, 'latin1');
    assert.equal((txt.match(/\/Type\s*\/Page[^s]/g) ?? []).length, 2, 'صفحتان: للعميل وللمكتب');
    await modal(win).getByRole('button', { name: 'إغلاق', exact: true }).last().click();
  });

  it('3. حقل التاريخ يعرض ما يوافقه بالهجري', async () => {
    const { win } = A;
    await nav(win, 'المهام');
    await win.getByRole('button', { name: /إضافة مهمة|مهمة جديدة/ }).first().click();
    const m = modal(win);
    await m.locator('input[type=date]').first().fill('2026-12-02');
    await m.getByText('الموافق: 22 جمادى الآخرة 1448 هـ').waitFor();
    // الاختيار بالهجري: زر «هـ» ← 1 رمضان 1448 ← يُحوَّل إلى الميلادي
    await m.getByRole('button', { name: 'اختيار التاريخ بالهجري' }).first().click();
    await m.getByLabel('اليوم الهجري').selectOption('1');
    await m.getByLabel('الشهر الهجري').selectOption('9');
    await m.getByLabel('السنة الهجرية').selectOption('1448');
    await shot(win, 'hijri-picker');
    await m.getByRole('button', { name: 'اعتماد' }).click();
    assert.equal(await m.locator('input[type=date]').first().inputValue(), '2027-02-08');
    await m.getByText('الموافق: 1 رمضان 1448 هـ').waitFor();
    await shot(win, 'hijri-date-input');
    // إغلاق النموذج دون حفظ (حتى لا يمنع تنبيه «تغييرات غير محفوظة» إغلاق البرنامج)
    await m.getByRole('button', { name: 'إلغاء' }).click();
    const discard = win.getByRole('button', { name: 'الإغلاق دون حفظ' });
    if (await discard.isVisible({ timeout: 1500 }).catch(() => false)) await discard.click();
    await m.waitFor({ state: 'detached' });
  });
});
