// الاستشارة المكتوبة بالنموذج المنظم ومعاينتها للطباعة — ببيانات خيالية.
import { describe, it, expect, beforeAll } from 'vitest';
import { call, callErr, makeCore, setupOwner } from './helpers';

describe('الاستشارة المكتوبة بالنموذج', () => {
  const { core } = makeCore();
  let s = '';
  let cid = '';
  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    const r = await call(core, s, 'consultations.create', { newContact: { kind: 'individual', name: 'طالب استشارة خيالي', phone: '0551234567' }, title: 'فسخ عقد إيجار تجاري', method: 'in_person', date: '2026-12-08', time: '10:00', durationMin: 60 });
    cid = r.id ?? r.consultation?.id;
  });

  it('1) تُحفظ الحقول المنظمة ويُكوَّن منها النص؛ والتعديل يحفظ نسخة جديدة', async () => {
    const structured = { caseType: 'تجارية', subject: 'فسخ عقد إيجار تجاري قبل انتهاء مدته', facts: 'استأجر الطالب محلًا لمدة 3 سنوات.', questions: 'هل يحق له الفسخ؟', laws: ['نظام المعاملات المدنية', 'نظام إيجار ولائحة العقود'], legalBasis: 'المادة (…)', opinion: 'لا يحق الفسخ إلا بشرط أو سبب نظامي.', recommendations: 'التفاوض على إنهاء ودي.', disclaimer: true };
    const r = await call(core, s, 'opinions.create', { consultationId: cid, title: 'استشارة قانونية مكتوبة', opinionDate: '2026-12-08', authorName: 'المحامي الخيالي', body: null, documentId: null, status: 'draft', structured });
    const g = await call(core, s, 'consultations.get', { id: cid });
    const o = g.opinions.find((x: { id: string }) => x.id === r.id);
    expect(o.structured.laws).toEqual(structured.laws);
    expect(o.body).toContain('الرأي القانوني:\nلا يحق الفسخ');
    await call(core, s, 'opinions.update', { id: r.id, title: o.title, opinionDate: o.opinionDate, authorName: o.authorName, body: null, documentId: null, status: 'approved', note: 'مراجعة', baseRevision: o.revision, structured: { ...structured, opinion: 'رأي معدل' } });
    const g2 = await call(core, s, 'consultations.get', { id: cid });
    expect(g2.opinions[0].structured.opinion).toBe('رأي معدل');
    expect(g2.opinions[0].revisions).toHaveLength(2);
  });

  it('2) المعاينة: الترويسة والرقم المرجعي والتاريخان وطالب الاستشارة والأقسام ومكان التوقيع والختم', async () => {
    const g = await call(core, s, 'consultations.get', { id: cid });
    const p = await call(core, s, 'opinions.preview', { id: g.opinions[0].id });
    for (const t of ['استشارة قانونية مكتوبة', g.consultation.refNo, 'طالب استشارة خيالي', 'تجارية', '28 جمادى الآخرة 1448 هـ', 'الوقائع', 'المسائل محل الاستشارة', 'نظام المعاملات المدنية', 'الرأي القانوني', 'رأي معدل', 'التوصيات', 'الختم', 'المحامي / المحامي الخيالي', 'لا تُعد حكمًا قضائيًا'])
      expect(p.html, t).toContain(t);
    expect(p.hasLetterhead).toBe(false);
  });

  it('3) استشارة دون نص لا تُطبع', async () => {
    expect((await callErr(core, s, 'opinions.preview', { id: '00000000-0000-4000-8000-000000000999' })).code).toBe('NOT_FOUND');
  });
});
