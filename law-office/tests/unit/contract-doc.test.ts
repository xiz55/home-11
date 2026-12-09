// عقد أتعاب المحاماة من النموذج — ببيانات خيالية.
import { describe, it, expect, beforeAll } from 'vitest';
import { call, callErr, makeCore, setupOwner } from './helpers';

describe('عقد الأتعاب المطبوع', () => {
  const { core } = makeCore();
  let s = '';
  let clientId = '';
  let contractId = '';
  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    await call(core, s, 'settings.update', { 'office.license': '000000', 'office.phone': '0500000000' });
    clientId = (await call(core, s, 'clients.create', { kind: 'individual', name: 'عميل خيالي للعقد', phone: '0551112222', idType: 'رقم الهوية الوطنية', idNumber: '1000000009' })).id;
  });

  it('1) القيم الافتراضية: الأطراف من بيانات المكتب والعميل، والبنود العامة جاهزة', async () => {
    const d = await call(core, s, 'contractDoc.defaults', { clientId });
    expect(d.party2).toMatchObject({ name: 'عميل خيالي للعقد', idNumber: '1000000009', mobile: '0551112222' });
    expect(d.party1.license).toBe('000000');
    expect(d.clauses.length).toBe(10);
  });

  it('2) إنشاء عقد من النموذج: يُسجل في الأتعاب بأقساطه، ومجموع الأقساط يجب أن يساوي الإجمالي', async () => {
    const d = await call(core, s, 'contractDoc.defaults', { clientId });
    const doc = { ...d, date: '2026-12-07', preamble: 'إقامة دعوى خيالية', scope: 'نطاق خيالي للعقد.', total: 1000000, installments: [{ label: 'الدفعة المقدمة', amount: 200000, due: '2026-12-27' }, { label: 'القسط الأول والأخير', amount: 700000, due: '2027-01-27' }] };
    expect((await callErr(core, s, 'contractDoc.create', { clientId, title: 'عقد خيالي', doc })).code).toBe('VALIDATION');
    doc.installments[1].amount = 800000;
    contractId = (await call(core, s, 'contractDoc.create', { clientId, title: 'عقد خيالي', doc })).id;
    const g = await call(core, s, 'contracts.get', { id: contractId });
    expect(g.contract.fixedAmount).toBe(1000000);
    expect(g.feeItems.map((i: { title: string; amount: number }) => `${i.title}:${i.amount}`)).toEqual(['الدفعة المقدمة:200000', 'القسط الأول والأخير:800000']);
  });

  it('3) المعاينة: التاريخان واليوم، والأطراف، والتمهيد، والبنود مرقمة، وجدول الأقساط بالهجري، والمبلغ كتابة، والتوقيعات', async () => {
    const p = await call(core, s, 'contractDoc.preview', { contractId });
    for (const t of ['بسم الله الرحمن الرحيم', 'عقد أتعاب محاماة', 'يوم الاثنين', '1448/06/27', '2026/12/07', 'عميل خيالي للعقد', '1000000009', '(طرف ثاني)', 'وأبدى رغبته في توكيل الطرف الأول في إقامة دعوى خيالية', 'البند الأول', 'البند الثاني "نطاق العقد"', 'البند السادس: أتعاب المحاماة', 'عشرة آلاف ريال سعودي', '1448/07/18', 'القسط الأول والأخير', 'البند الرابع عشر', '(أربعة عشر) بندًا', 'توقيع الطرف الأول', 'الختم'])
      expect(p.html, t).toContain(t);
  });

  it('4) تعديل الفراغات يُحفظ ويظهر في المعاينة', async () => {
    const { doc } = await call(core, s, 'contractDoc.get', { contractId });
    doc.clauses[6] = doc.clauses[6].replace('منطقة عسير', 'منطقة الرياض');
    await call(core, s, 'contractDoc.save', { contractId, doc });
    expect((await call(core, s, 'contractDoc.preview', { contractId })).html).toContain('منطقة الرياض');
  });
});
