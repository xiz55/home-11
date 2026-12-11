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
    // المختصرة (النموذج السابق): عناوين بسيطة دون ترقيم
    expect(p.html).not.toContain('أولًا:');
    for (const t of ['استشارة قانونية مكتوبة', g.consultation.refNo, 'طالب الاستشارة', 'طالب استشارة خيالي', 'تجارية', '28 جمادى الآخرة 1448 هـ', 'class="simple">الوقائع', 'المسائل محل الاستشارة', 'نظام المعاملات المدنية', 'الرأي القانوني', 'رأي معدل', 'التوصيات', 'الختم', 'المحامي / المحامي الخيالي', 'لا تُعد حكمًا قضائيًا'])
      expect(p.html, t).toContain(t);
    expect(p.hasLetterhead).toBe(false);
  });

  it('2b) النموذج الموسع: الملخص والمستندات والمسائل وتحليل كل مسألة والمخاطر والبدائل والخطة والتقدير المالي والتحفظات — بالترقيم', async () => {
    const st = {
      caseType: 'عمالية', subject: 'فصل تعسفي', summary: 'ملخص خيالي', facts: 'وقائع خيالية',
      documents: [{ name: 'عقد العمل', status: 'صورة', note: 'غير موقّع من الطرفين' }],
      issues: ['هل الفصل مشروع؟', 'ما التعويض المستحق؟'],
      laws: [], lawRefs: [{ law: 'نظام العمل', article: '77', note: 'التعويض عن الإنهاء لسبب غير مشروع' }],
      analysis: ['تحليل المسألة الأولى', 'تحليل المسألة الثانية'], opinion: 'الفصل غير مشروع.',
      risks: [{ risk: 'ضعف إثبات الأجر', level: 'عالية', note: 'طلب كشف حساب' }],
      alternatives: [{ option: 'التسوية الودية', pros: 'أسرع', cons: 'مبلغ أقل' }],
      plan: [{ step: 'رفع الدعوى', when: 'خلال أسبوعين', owner: 'المكتب' }],
      exposure: [{ item: 'تعويض المادة 77', amount: '30,000', direction: 'لصالحك' }],
      recommendations: 'توصية خيالية', reservations: 'تحفظ خيالي', disclaimer: false, variant: 'detailed',
    };
    const r = await call(core, s, 'opinions.create', { consultationId: cid, title: 'استشارة قانونية', opinionDate: '2026-12-08', authorName: null, body: null, documentId: null, status: 'draft', structured: st });
    const p = await call(core, s, 'opinions.preview', { id: r.id });
    const order = ['أولًا:</span> الملخص التنفيذي', 'ثانيًا:</span> الوقائع', 'ثالثًا:</span> المستندات محل الدراسة', 'رابعًا:</span> المسائل القانونية', 'خامسًا:</span> الإطار النظامي', 'سادسًا:</span> التحليل القانوني', 'سابعًا:</span> الرأي القانوني', 'ثامنًا:</span> المخاطر', 'تاسعًا:</span> البدائل', 'عاشرًا:</span> خطة العمل', 'حادي عشر:</span> التقدير المالي', 'ثاني عشر:</span> التوصيات', 'ثالث عشر:</span> التحفظات'];
    let at = 0;
    for (const t of order) {
      const i = p.html.indexOf(t);
      expect(i, t).toBeGreaterThan(at);
      at = i;
    }
    for (const t of ['المسألة الأولى: هل الفصل مشروع؟', 'تحليل المسألة الثانية', 'class="lvl hi">عالية', '30,000', 'لصالحك', 'غير موقّع من الطرفين']) expect(p.html, t).toContain(t);
    expect(p.html).not.toContain('لا تُعد حكمًا قضائيًا');
  });

  it('3) استشارة دون نص لا تُطبع', async () => {
    expect((await callErr(core, s, 'opinions.preview', { id: '00000000-0000-4000-8000-000000000999' })).code).toBe('NOT_FOUND');
  });
});
