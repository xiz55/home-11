// سند الاستلام والتاريخ الهجري والتفقيط — ببيانات خيالية.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { call, callErr, makeCore, seedCompany, setupOwner } from './helpers';
import { amountToArabicWords } from '../../src/shared/tafqeet';
import { hijriOf } from '../../src/shared/dates';
import { jpegFromPdf } from '../../src/main/services/receipts';

describe('التفقيط والهجري', () => {
  it('المبالغ كتابة بصيغة السندات', () => {
    expect(amountToArabicWords(50000)).toBe('فقط خمسمائة ريال سعودي لا غير');
    expect(amountToArabicWords(150050)).toBe('فقط ألف وخمسمائة ريال سعودي وخمسون هللة لا غير');
    expect(amountToArabicWords(2100000)).toBe('فقط واحد وعشرون ألف ريال سعودي لا غير');
    expect(amountToArabicWords(100)).toBe('فقط ريال سعودي واحد لا غير');
  });
  it('التاريخ الهجري بتقويم أم القرى', () => {
    expect(hijriOf('2026-12-02')).toBe('22 جمادى الآخرة 1448 هـ');
    expect(hijriOf('2026-02-18')).toContain('رمضان 1447');
    expect(hijriOf(null)).toBe('');
  });
});

describe('سند الاستلام', () => {
  const { core, platform, dir, clock } = makeCore();
  let s = '';
  let ids: Awaited<ReturnType<typeof seedCompany>>;
  let payId = '';
  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    ids = await seedCompany(core, s);
    payId = (await call(core, s, 'payments.create', { contractId: ids.contractId, amount: 50000, paidOn: '2026-12-02', method: 'نقدًا' })).id;
  });

  it('1) نسختان (العميل والمكتب) بالمبلغ رقمًا وكتابة والتاريخين ومكان التوقيع والختم', async () => {
    const r = await call(core, s, 'receipts.preview', { id: payId });
    expect(r.hasLetterhead).toBe(false);
    expect(r.html).toContain('نسخة العميل');
    expect(r.html).toContain('نسخة المكتب');
    expect(r.html.match(/سند استلام<\/h1>/g)).toHaveLength(2);
    expect(r.html).toContain('فقط خمسمائة ريال سعودي لا غير');
    expect(r.html).toContain('22 جمادى الآخرة 1448 هـ');
    expect(r.html).toContain('الختم');
    expect(r.no).toMatch(/^RC-2026\/\d{4}$/);
    // الرقم ثابت عند إعادة الطباعة، والدفعة التالية تأخذ الرقم التالي
    expect((await call(core, s, 'receipts.preview', { id: payId })).no).toBe(r.no);
    clock.advance(60_000);
    const p2 = (await call(core, s, 'payments.create', { contractId: ids.contractId, amount: 1000, paidOn: '2026-12-03', method: 'تحويل' })).id;
    const n1 = Number(r.no.slice(-4));
    expect((await call(core, s, 'receipts.preview', { id: p2 })).no).toBe(`RC-2026/${String(n1 + 1).padStart(4, '0')}`);
  });

  it('2) ورق المكتب من PDF: تُستخرج صورة الصفحة وتظهر خلفية للسند؛ دفعة ملغاة لا يُصدر لها سند', async () => {
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7), Buffer.from([0xff, 0xd9])]);
    const pdf = Buffer.concat([Buffer.from('%PDF-1.7\n5 0 obj\n<< /Type /XObject /Subtype /Image /Width 10 /Height 10 /Filter /DCTDecode /Length 206 >>\nstream\r\n', 'latin1'), jpg, Buffer.from('\r\nendstream\nendobj\n%%EOF', 'latin1')]);
    expect(jpegFromPdf(pdf)?.equals(jpg)).toBe(true);
    const file = path.join(dir, 'letterhead.pdf');
    fs.writeFileSync(file, pdf);
    platform.openQueue.push(file);
    const r = await call(core, s, 'settings.pickLetterhead', {});
    expect(r.letterhead).toBe(`data:image/jpeg;base64,${jpg.toString('base64')}`);
    const rc = await call(core, s, 'receipts.preview', { id: payId });
    expect(rc.hasLetterhead).toBe(true);
    expect(rc.html.match(/class="lh"/g)).toHaveLength(2);
    await call(core, s, 'payments.void', { id: payId, reason: 'خطأ في التسجيل' });
    expect((await callErr(core, s, 'receipts.preview', { id: payId })).code).toBe('VALIDATION');
  });
});

describe('ختم المكتب في المستندات', () => {
  const { core } = makeCore();
  let s = '';
  let ids: Awaited<ReturnType<typeof seedCompany>>;
  let payId = '';
  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    ids = await seedCompany(core, s);
    payId = (await call(core, s, 'payments.create', { contractId: ids.contractId, amount: 50000, paidOn: '2026-12-02', method: 'نقدًا' })).id;
  });
  it('يظهر تلقائيًا في نسختي السند والتقرير برقم السجل واسم المكتب، ويختفي عند إيقافه', async () => {
    await call(core, s, 'settings.update', { 'office.crNo': '7000000001' });
    const r = await call(core, s, 'receipts.preview', { id: payId });
    expect(r.html.match(/class="stamp has"/g)).toHaveLength(2);
    expect(r.html).toContain('7000000001');
    expect(r.html).toContain('سجل المنشأة');
    const rep = await call(core, s, 'reports.render', { type: 'fees', clientId: ids.clientId });
    expect(rep.html).toContain('class="rstamp"');
    await call(core, s, 'settings.update', { 'stamp.color': 'gold', 'stamp.bottom': 'نص خيالي أسفل الختم' });
    const r2 = await call(core, s, 'receipts.preview', { id: payId });
    expect(r2.html).toContain('#8C6A2F');
    expect(r2.html).toContain('نص خيالي أسفل الختم');
    await call(core, s, 'settings.update', { 'stamp.enabled': false });
    const r3 = await call(core, s, 'receipts.preview', { id: payId });
    expect(r3.html).not.toContain('stamp-svg');
    expect((await call(core, s, 'stamp.preview', { top: '', bottom: '', crNo: '7000000001', color: 'navy' })).html).toContain('stamp-svg');
  });
});

