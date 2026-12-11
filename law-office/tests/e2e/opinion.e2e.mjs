// تشغيل فعلي: كتابة الاستشارة بالنموذج (خيارات وفراغات) ثم معاينتها وحفظها PDF. بيانات خيالية.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { launch, tmpWorkspace, shot, invoke, mockSave, modal, OUT } from './lib.mjs';

let A;
let cid = '';
describe('الاستشارة المكتوبة بالنموذج', () => {
  before(async () => {
    A = await launch(tmpWorkspace('opinion'));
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
    const r = await invoke(win, 'consultations.create', { newContact: { kind: 'individual', name: 'طالب استشارة خيالي', phone: '0551234567' }, title: 'فسخ عقد إيجار', method: 'in_person', date: '2026-12-08', time: '10:00', durationMin: 60, description: 'وقائع خيالية للاختبار.' });
    assert.equal(r.ok, true, JSON.stringify(r));
    cid = r.data.id ?? r.data.consultation?.id;
  });
  after(async () => {
    await A?.app.close();
  });

  it('1. النموذج: نوع القضية والأنظمة اختيارًا، والوقائع تُعبأ من الاستشارة، والرأي مطلوب', async () => {
    const { win } = A;
    await win.evaluate((i) => (location.hash = '#/appointments/consultations/' + i + '?tab=opinion'), cid);
    await win.getByRole('button', { name: 'استشارة مختصرة' }).click();
    const m = modal(win);
    assert.equal(await m.getByRole('textbox', { name: /^الوقائع/ }).inputValue(), 'وقائع خيالية للاختبار.');
    assert.equal(await m.getByRole('textbox', { name: /الموضوع المراد/ }).inputValue(), 'فسخ عقد إيجار');
    await m.getByLabel('نوع القضية').selectOption('تجارية');
    await m.getByRole('button', { name: 'نظام المعاملات المدنية' }).click();
    await m.getByRole('button', { name: 'حفظ' }).click();
    await m.getByText('اكتب الرأي القانوني').waitFor();
    await m.getByRole('textbox', { name: /^الرأي القانوني/ }).fill('رأي قانوني خيالي للاختبار.');
    await m.getByRole('button', { name: 'حفظ' }).click();
    await m.waitFor({ state: 'detached' });
  });

  it('2. «معاينة وطباعة» تعرض الاستشارة جاهزة وتُحفظ PDF', async () => {
    const { win } = A;
    await win.getByRole('button', { name: 'معاينة وطباعة' }).click();
    const frame = win.frameLocator('.opinion-preview iframe');
    await frame.getByText('رأي قانوني خيالي للاختبار.').waitFor();
    await frame.getByText('نظام المعاملات المدنية').waitFor();
    await frame.getByText('الختم').waitFor();
    await shot(win, 'opinion-preview');
    const pdf = path.join(OUT, 'opinion-test.pdf');
    fs.rmSync(pdf, { force: true });
    await mockSave(A.app, pdf);
    await win.getByRole('button', { name: 'حفظ PDF' }).click();
    await win.getByText('حُفظت الاستشارة PDF').waitFor();
    assert.ok(fs.statSync(pdf).size > 5000);
    await modal(win).getByRole('button', { name: 'إغلاق', exact: true }).last().click();
  });

  it('3. «استشارة مفصلة»: أقسام النموذج المفصل، وتُطبع بالترقيم (أولًا، ثانيًا…)', async () => {
    const { win } = A;
    await win.getByRole('button', { name: 'استشارة مفصلة' }).click();
    const m = modal(win);
    await m.getByText('المستندات محل الدراسة').waitFor();
    await m.getByText('التقدير المالي للتعرض').waitFor();
    await m.getByRole('textbox', { name: /الملخص التنفيذي/ }).fill('ملخص خيالي');
    await m.getByRole('textbox', { name: /^الرأي القانوني/ }).fill('رأي مفصل خيالي.');
    await shot(win, 'opinion-detailed-form');
    const before = await win.getByRole('button', { name: 'معاينة وطباعة' }).count();
    await m.getByRole('button', { name: 'حفظ' }).click();
    await m.waitFor({ state: 'detached' });
    // انتظار تحديث القائمة بالاستشارة الجديدة قبل فتح معاينتها (على الأجهزة السريعة قد يسبق الضغط التحديث)
    await win.getByRole('button', { name: 'معاينة وطباعة' }).nth(before).waitFor();
    await win.getByRole('button', { name: 'معاينة وطباعة' }).last().click();
    const frame = win.frameLocator('.opinion-preview iframe');
    await frame.getByText('رأي مفصل خيالي.').waitFor();
    await frame.getByText('الملخص التنفيذي').waitFor();
    await frame.getByText('أولًا:').waitFor();
    await modal(win).getByRole('button', { name: 'إغلاق', exact: true }).last().click();
  });
});
