// تشغيل فعلي: «إضافة عقد أتعاب (نموذج)» ← تعبئة الفراغات والتوزيع التلقائي للأقساط ← حفظ ← معاينة وحفظ PDF. بيانات خيالية.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, tmpWorkspace, nav, shot, invoke, mockSave, mockOpen, makePdf, modal, OUT } from './lib.mjs';

let A;
describe('عقد الأتعاب من النموذج', () => {
  before(async () => {
    A = await launch(tmpWorkspace('contract'));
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
    assert.equal((await invoke(win, 'settings.update', { 'office.crNo': '7000000001', 'stamp.color': 'ink' })).ok, true);
    assert.equal((await invoke(win, 'clients.create', { kind: 'individual', name: 'عميل خيالي للعقد', phone: '0550000000', idType: 'رقم الهوية الوطنية', idNumber: '1000000001' })).ok, true);
  });
  after(async () => {
    await A?.app.close();
  });

  it('1. تعبئة الفراغات والتوزيع التلقائي ثم الحفظ: يُسجل في الأتعاب وتُفتح المعاينة', async () => {
    const { win } = A;
    await nav(win, 'الأتعاب');
    await win.getByRole('button', { name: 'إضافة عقد أتعاب (نموذج)' }).click();
    const m = modal(win);
    await m.getByLabel(/العميل \(الطرف الثاني\)/).selectOption({ label: 'عميل خيالي للعقد' });
    assert.equal(await m.getByLabel(/الطرف الثاني \(الاسم الرباعي\)/).inputValue(), 'عميل خيالي للعقد');
    await m.getByRole('textbox', { name: /نطاق العقد/ }).fill('نطاق خيالي للعقد.');
    await m.getByLabel('إجمالي الأتعاب (ريال)').fill('10000');
    await m.getByLabel('الدفعة المقدمة').fill('2000');
    await m.getByLabel('عدد الأقساط').fill('4');
    await m.getByRole('button', { name: 'توزيع شهري' }).click();
    assert.equal(await m.getByLabel('مبلغ الدفعة 5').inputValue(), '2000');
    await m.getByText('مجموع الدفعات').waitFor();
    await shot(win, 'contract-form');
    await m.getByRole('button', { name: 'حفظ العقد' }).click();
    const frame = win.frameLocator('.opinion-preview iframe');
    await frame.getByText('عقد أتعاب محاماة').waitFor();
    await frame.getByText('البند السادس: أتعاب المحاماة').waitFor();
    await frame.getByText(/عشرة آلاف ريال سعودي/).first().waitFor();
    await shot(win, 'contract-preview');
  });

  it('2. حفظ PDF، والعقد ظاهر في جدول العقود بزر «العقد المطبوع»', async () => {
    const { win } = A;
    const pdf = path.join(OUT, 'contract-test.pdf');
    fs.rmSync(pdf, { force: true });
    await mockSave(A.app, pdf);
    await win.getByRole('button', { name: 'حفظ PDF' }).click();
    await win.getByText('حُفظ العقد PDF').waitFor();
    assert.ok(fs.statSync(pdf).size > 5000);
    await modal(win).getByRole('button', { name: 'إغلاق', exact: true }).last().click();
    await win.getByRole('button', { name: 'العقد المطبوع' }).first().waitFor();
  });

  it('3. «رفع عقد جاهز»: تسجيل بيانات العقد ثم رفع ملفه، ويظهر زر «ملف العقد» في الجدول', async () => {
    const { win } = A;
    await win.getByRole('button', { name: 'رفع عقد جاهز' }).click();
    let m = modal(win);
    await m.getByLabel('العميل').selectOption({ label: 'عميل خيالي للعقد' });
    await m.getByLabel('عنوان العقد').fill('عقد سابق موقّع خيالي');
    await m.getByRole('textbox', { name: /نطاق العقد/ }).fill('نطاق خيالي لعقد موقّع سابقًا.');
    await m.getByLabel(/الأتعاب الثابتة/).fill('5000');
    await m.getByRole('button', { name: /حفظ/ }).last().click();
    await win.getByText('سُجل العقد').first().waitFor();
    m = modal(win);
    await m.getByText('إرفاق').first().waitFor();
    const file = makePdf(path.join(OUT, 'old-signed-contract.pdf'), 'Old signed fee contract');
    await mockOpen(A.app, file);
    await m.getByRole('button', { name: /اختيار ملف|تغيير الملف/ }).click();
    await m.locator('.dropzone').getByText('old-signed-contract.pdf').waitFor();
    await m.getByRole('button', { name: 'حفظ المرفق' }).click();
    await win.getByText(/حُفظ المرفق/).waitFor();
    await modal(win).getByText('عقد سابق موقّع خيالي').first().waitFor();
    await shot(win, 'contract-uploaded-view');
    await modal(win).getByRole('button', { name: 'إغلاق', exact: true }).last().click();
    const row = win.locator('table.data tbody tr').filter({ hasText: 'عقد سابق موقّع خيالي' });
    await row.getByRole('button', { name: 'ملف العقد' }).waitFor();
    await row.getByRole('button', { name: 'رفع نسخة أخرى' }).waitFor();
    await shot(win, 'contract-uploaded-row');
  });
});
