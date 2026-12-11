// الاستشارة المكتوبة بنموذج منظم (فراغات وخيارات) + معاينتها وطباعتها PDF على ورق المكتب.
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, FileDown, Plus, Trash2 } from 'lucide-react';
import { Alert, Button, Checkbox, DateInput, ErrorBox, Loading, Modal, Select, TextArea, TextInput, toast } from '../components/ui';
import { FormModal } from './common';
import { api, ApiError, invalidate } from '../lib/api';
import type { MethodOutput } from '../../main/ipc/registry';
import { useApi, useForm } from '../lib/hooks';
import { useSession } from '../lib/session';
import { isWeb } from '../lib/platform';
import { WebFileButtons } from '../lib/webfile';
import { todayRiyadh } from '../../shared/dates';

type Consultation = MethodOutput<'consultations.get'>['consultation'];
type Opinion = MethodOutput<'consultations.get'>['opinions'][number];

/** الأنظمة السعودية الأكثر استخدامًا في الاستشارات — اختيار متعدد */
export const COMMON_LAWS = [
  'نظام المعاملات المدنية',
  'نظام الإثبات',
  'نظام المرافعات الشرعية',
  'نظام العمل',
  'نظام المحاكم التجارية',
  'نظام الشركات',
  'نظام التنفيذ',
  'نظام الأحوال الشخصية',
  'نظام الإجراءات الجزائية',
  'نظام الإفلاس',
  'نظام التكاليف القضائية',
  'نظام إيجار ولائحة العقود',
  'نظام المحاماة',
];

/** الاستشارة المختصرة (النموذج السابق) */
export function ShortOpinionForm({ consultation: c, initial, onClose }: { consultation: Consultation; initial?: Opinion; onClose: () => void }) {
  const { state, lookup } = useSession();
  const st = initial?.structured;
  const f = useForm({
    title: initial?.title ?? 'استشارة قانونية مكتوبة',
    opinionDate: initial?.opinionDate ?? todayRiyadh(),
    authorName: initial?.authorName ?? state?.user?.displayName ?? '',
    status: (initial && initial.status !== 'delivered' ? initial.status : 'draft') as string,
    caseType: st?.caseType ?? c.category ?? '',
    subject: st?.subject ?? c.title ?? '',
    facts: st?.facts ?? c.description ?? '',
    questions: st?.questions ?? c.questions ?? '',
    laws: st?.laws ?? ([] as string[]),
    otherLaws: '',
    legalBasis: st?.legalBasis ?? '',
    opinion: st?.opinion ?? '',
    recommendations: st?.recommendations ?? '',
    disclaimer: st?.disclaimer ?? true,
    note: '',
  });
  const v = f.values;
  const caseTypes = [...new Set([...lookup('case_types'), ...lookup('consultation_categories')])];
  const allLaws = [...new Set([...COMMON_LAWS, ...v.laws])];
  const toggleLaw = (l: string) => f.set('laws', v.laws.includes(l) ? v.laws.filter((x) => x !== l) : [...v.laws, l]);
  return (
    <FormModal
      title={initial ? `نسخة معدلة: ${initial.title}` : 'استشارة مختصرة'}
      size="wide"
      onClose={onClose}
      dirty={f.dirty}
      submitLabel={initial ? 'حفظ نسخة معدلة' : 'حفظ'}
      onSubmit={async () => {
        if (!v.opinion.trim()) return void f.setErrors({ opinion: 'اكتب الرأي القانوني' });
        const extra = v.otherLaws.split(/[،,\n]/).map((x) => x.trim()).filter(Boolean);
        const structured = { variant: 'short' as const, caseType: v.caseType || null, subject: v.subject || null, facts: v.facts || null, questions: v.questions || null, laws: [...v.laws, ...extra], legalBasis: v.legalBasis || null, opinion: v.opinion || null, recommendations: v.recommendations || null, disclaimer: v.disclaimer };
        const base = { title: v.title, opinionDate: v.opinionDate || null, authorName: v.authorName || null, body: null, documentId: initial?.documentId ?? null, status: v.status as never, structured };
        try {
          if (initial) await api('opinions.update', { ...base, id: initial.id, note: v.note || null, baseRevision: initial.revision });
          else await api('opinions.create', { ...base, consultationId: c.id });
          invalidate();
          toast.success('حُفظت الاستشارة المكتوبة — يمكنك الآن معاينتها وطباعتها');
          onClose();
        } catch (e) {
          if (e instanceof ApiError) f.setErrors(e.fields);
          toast.error(e);
        }
      }}
    >
      <div className="form-grid opinion-form">
        <TextInput className="full" label="عنوان الاستشارة" required {...f.bind('title')} onChange={(x) => f.set('title', x)} />
        <Select label="نوع القضية" value={v.caseType} onChange={(x) => f.set('caseType', x)} placeholder="— اختر —" options={caseTypes.map((x) => ({ value: x, label: x }))} />
        <DateInput label="تاريخ الاستشارة" {...f.bind('opinionDate')} onChange={(x) => f.set('opinionDate', x)} />
        <TextInput label="معدّ الاستشارة (المحامي)" {...f.bind('authorName')} onChange={(x) => f.set('authorName', x)} />
        <Select label="الحالة" options={[{ value: 'draft', label: 'مسودة' }, { value: 'review', label: 'قيد المراجعة' }, { value: 'approved', label: 'معتمدة داخليًا' }]} value={v.status} onChange={(x) => f.set('status', x)} />
        <TextInput className="full" label="الموضوع المراد الاستشارة فيه" {...f.bind('subject')} onChange={(x) => f.set('subject', x)} />
        <TextArea className="full" label="الوقائع" rows={4} {...f.bind('facts')} onChange={(x) => f.set('facts', x)} hint="ملخص ما عرضه طالب الاستشارة والمستندات المقدمة" />
        <TextArea className="full" label="المسائل محل الاستشارة (الأسئلة)" rows={3} {...f.bind('questions')} onChange={(x) => f.set('questions', x)} />
        <div className="field full">
          <label>الأنظمة ذات العلاقة</label>
          <div className="recipients">
            {allLaws.map((l) => (
              <button type="button" key={l} className={`chip-toggle ${v.laws.includes(l) ? 'on' : ''}`} aria-pressed={v.laws.includes(l)} onClick={() => toggleLaw(l)}>
                {l}
              </button>
            ))}
          </div>
          <input className="input" style={{ marginTop: 8 }} placeholder="أنظمة أو لوائح أخرى (افصل بينها بفاصلة)" aria-label="أنظمة أخرى" value={v.otherLaws} onChange={(e) => f.set('otherLaws', e.target.value)} />
        </div>
        <TextArea className="full" label="السند النظامي (المواد والنصوص)" rows={4} {...f.bind('legalBasis')} onChange={(x) => f.set('legalBasis', x)} />
        <TextArea className="full" tall label="الرأي القانوني" required rows={8} {...f.bind('opinion')} onChange={(x) => f.set('opinion', x)} />
        <TextArea className="full" label="التوصيات" rows={3} {...f.bind('recommendations')} onChange={(x) => f.set('recommendations', x)} />
        <div className="full">
          <Checkbox label="إضافة عبارة إخلاء المسؤولية في آخر الاستشارة" checked={v.disclaimer} onChange={(x) => f.set('disclaimer', x)} />
        </div>
        {initial && <TextInput className="full" label="ملاحظة على هذه النسخة" {...f.bind('note')} onChange={(x) => f.set('note', x)} />}
      </div>
    </FormModal>
  );
}

type Col = { key: string; label: string; options?: string[]; wide?: boolean };
/** جدول صفوف قابلة للإضافة والحذف (المستندات، الإطار النظامي، المخاطر…) */
function RowsEditor({ label, cols, rows, onChange, addLabel }: { label: string; cols: Col[]; rows: Record<string, string>[]; onChange: (r: Record<string, string>[]) => void; addLabel: string }) {
  const set = (i: number, k: string, v: string) => onChange(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="field full rows-editor">
      <label>{label}</label>
      {rows.length > 0 && (
        <table className="data rows-table">
          <thead>
            <tr>
              {cols.map((c) => <th key={c.key} className={c.wide ? 'wide' : ''}>{c.label}</th>)}
              <th aria-label="حذف" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {cols.map((c) => (
                  <td key={c.key}>
                    {c.options ? (
                      <select className="select" aria-label={`${c.label} ${i + 1}`} value={r[c.key] ?? ''} onChange={(e) => set(i, c.key, e.target.value)}>
                        <option value="">—</option>
                        {c.options.map((o) => <option key={o} value={o}>{o}</option>)}
                      </select>
                    ) : (
                      <textarea className="textarea" rows={c.wide ? 2 : 1} aria-label={`${c.label} ${i + 1}`} value={r[c.key] ?? ''} onChange={(e) => set(i, c.key, e.target.value)} />
                    )}
                  </td>
                ))}
                <td><Button size="sm" variant="ghost" icon={<Trash2 />} aria-label="حذف الصف" onClick={() => onChange(rows.filter((_, j) => j !== i))} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div><Button size="sm" icon={<Plus />} onClick={() => onChange([...rows, {}])}>{addLabel}</Button></div>
    </div>
  );
}

function Section({ n, title, hint, children, open = true }: { n: string; title: string; hint?: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="op-sec" open={open}>
      <summary><span className="op-n">{n}</span> {title}{hint && <span className="help"> — {hint}</span>}</summary>
      <div className="form-grid">{children}</div>
    </details>
  );
}

const DOC_STATUS = ['أصل', 'صورة', 'مقدم إلكترونيًا', 'لم يُقدَّم بعد'];
const RISK_LEVEL = ['منخفضة', 'متوسطة', 'عالية'];
const DIRECTION = ['لصالحك', 'عليك'];
const DEFAULT_RESERVATIONS = 'بُنيت هذه الاستشارة على الوقائع والمستندات المقدمة من الجهة الطالبة دون تحقق مستقل من صحتها، وعلى الأنظمة السارية في تاريخ الإصدار. وأي تغير في الوقائع أو ظهور مستندات جديدة قد يغير الرأي الوارد فيها.';

export function StructuredOpinionForm({ consultation: c, initial, onClose }: { consultation: Consultation; initial?: Opinion; onClose: () => void }) {
  const { state, lookup } = useSession();
  const st = initial?.structured;
  const issuesInit = st?.issues?.length ? st.issues : (st?.questions ?? c.questions ?? '').split(/\n+/).map((x) => x.replace(/^\s*[-•\d.)]+\s*/, '').trim()).filter(Boolean);
  const f = useForm({
    title: initial?.title ?? 'استشارة قانونية',
    opinionDate: initial?.opinionDate ?? todayRiyadh(),
    authorName: initial?.authorName ?? state?.user?.displayName ?? '',
    status: (initial && initial.status !== 'delivered' ? initial.status : 'draft') as string,
    caseType: st?.caseType ?? c.category ?? '',
    subject: st?.subject ?? c.title ?? '',
    summary: st?.summary ?? '',
    facts: st?.facts ?? c.description ?? '',
    documents: (st?.documents ?? []).map((d) => ({ name: d.name, status: d.status ?? '', note: d.note ?? '' })) as Record<string, string>[],
    issues: (issuesInit.length ? issuesInit : ['']) as string[],
    laws: st?.laws ?? ([] as string[]),
    lawRefs: (st?.lawRefs ?? []).map((l) => ({ law: l.law, article: l.article ?? '', note: l.note ?? '' })) as Record<string, string>[],
    legalBasis: st?.legalBasis ?? '',
    analysis: (st?.analysis ?? []) as string[],
    opinion: st?.opinion ?? '',
    risks: (st?.risks ?? []).map((r) => ({ risk: r.risk, level: r.level ?? '', note: r.note ?? '' })) as Record<string, string>[],
    alternatives: (st?.alternatives ?? []).map((r) => ({ option: r.option, pros: r.pros ?? '', cons: r.cons ?? '' })) as Record<string, string>[],
    plan: (st?.plan ?? []).map((r) => ({ step: r.step, when: r.when ?? '', owner: r.owner ?? '' })) as Record<string, string>[],
    exposure: (st?.exposure ?? []).map((r) => ({ item: r.item, amount: r.amount ?? '', direction: r.direction ?? '' })) as Record<string, string>[],
    recommendations: st?.recommendations ?? '',
    reservations: st?.reservations ?? DEFAULT_RESERVATIONS,
    disclaimer: st?.disclaimer ?? false,
    note: '',
  });
  const v = f.values;
  const caseTypes = [...new Set([...lookup('case_types'), ...lookup('consultation_categories')])];
  const allLaws = [...new Set([...COMMON_LAWS, ...v.laws])];
  const toggleLaw = (l: string) => f.set('laws', v.laws.includes(l) ? v.laws.filter((x) => x !== l) : [...v.laws, l]);
  const NTH = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة'];
  const clean = (rows: Record<string, string>[], key: string) => rows.filter((r) => (r[key] ?? '').trim());
  return (
    <FormModal
      title={initial ? `نسخة معدلة: ${initial.title}` : 'استشارة مفصلة'}
      size="wide"
      onClose={onClose}
      dirty={f.dirty}
      submitLabel={initial ? 'حفظ نسخة معدلة' : 'حفظ'}
      onSubmit={async () => {
        if (!v.opinion.trim()) return void f.setErrors({ opinion: 'اكتب الرأي القانوني' });
        const issues = v.issues.map((x) => x.trim());
        const keep = issues.map((x, i) => (x ? i : -1)).filter((i) => i >= 0);
        const structured = {
          variant: 'detailed' as const,
          caseType: v.caseType || null,
          subject: v.subject || null,
          summary: v.summary || null,
          facts: v.facts || null,
          questions: null,
          documents: clean(v.documents, 'name').map((d) => ({ name: d.name.trim(), status: d.status || null, note: d.note || null })),
          issues: keep.map((i) => issues[i]),
          laws: v.laws,
          lawRefs: clean(v.lawRefs, 'law').map((l) => ({ law: l.law.trim(), article: l.article || null, note: l.note || null })),
          legalBasis: v.legalBasis || null,
          analysis: keep.map((i) => (v.analysis[i] ?? '').trim()),
          opinion: v.opinion || null,
          risks: clean(v.risks, 'risk').map((r) => ({ risk: r.risk.trim(), level: r.level || null, note: r.note || null })),
          alternatives: clean(v.alternatives, 'option').map((r) => ({ option: r.option.trim(), pros: r.pros || null, cons: r.cons || null })),
          plan: clean(v.plan, 'step').map((r) => ({ step: r.step.trim(), when: r.when || null, owner: r.owner || null })),
          exposure: clean(v.exposure, 'item').map((r) => ({ item: r.item.trim(), amount: r.amount || null, direction: r.direction || null })),
          recommendations: v.recommendations || null,
          reservations: v.reservations || null,
          disclaimer: v.disclaimer,
        };
        const base = { title: v.title, opinionDate: v.opinionDate || null, authorName: v.authorName || null, body: null, documentId: initial?.documentId ?? null, status: v.status as never, structured };
        try {
          if (initial) await api('opinions.update', { ...base, id: initial.id, note: v.note || null, baseRevision: initial.revision });
          else await api('opinions.create', { ...base, consultationId: c.id });
          invalidate();
          toast.success('حُفظت الاستشارة المكتوبة — يمكنك الآن معاينتها وطباعتها');
          onClose();
        } catch (e) {
          if (e instanceof ApiError) f.setErrors(e.fields);
          toast.error(e);
        }
      }}
    >
      <div className="opinion-form stack g2">
        <Alert tone="info">الأقسام الفارغة لا تُطبع، وتُرقَّم الأقسام المطبوعة تلقائيًا (أولًا، ثانيًا…). الإلزامي فقط: الرأي القانوني.</Alert>
        <Section n="●" title="بيانات الاستشارة">
          <TextInput className="full" label="عنوان المستند" required {...f.bind('title')} onChange={(x) => f.set('title', x)} />
          <Select label="نوع الاستشارة / القضية" value={v.caseType} onChange={(x) => f.set('caseType', x)} placeholder="— اختر —" options={caseTypes.map((x) => ({ value: x, label: x }))} />
          <DateInput label="تاريخ الإصدار" {...f.bind('opinionDate')} onChange={(x) => f.set('opinionDate', x)} />
          <TextInput label="معدّ الاستشارة (المحامي / الفريق)" {...f.bind('authorName')} onChange={(x) => f.set('authorName', x)} />
          <Select label="الحالة" options={[{ value: 'draft', label: 'مسودة' }, { value: 'review', label: 'قيد المراجعة' }, { value: 'approved', label: 'معتمدة داخليًا' }]} value={v.status} onChange={(x) => f.set('status', x)} />
          <TextInput className="full" label="الموضوع المراد الاستشارة فيه" {...f.bind('subject')} onChange={(x) => f.set('subject', x)} />
        </Section>
        <Section n="١" title="الملخص التنفيذي" hint="خلاصة المسألة والنتيجة في أسطر">
          <TextArea className="full" label="الملخص التنفيذي" rows={3} {...f.bind('summary')} onChange={(x) => f.set('summary', x)} />
        </Section>
        <Section n="٢" title="الوقائع" hint="كما وردت من طالب الاستشارة">
          <TextArea className="full" label="الوقائع" rows={5} {...f.bind('facts')} onChange={(x) => f.set('facts', x)} />
        </Section>
        <Section n="٣" title="المستندات محل الدراسة">
          <RowsEditor label="المستندات" addLabel="إضافة مستند" rows={v.documents} onChange={(r) => f.set('documents', r)} cols={[{ key: 'name', label: 'المستند', wide: true }, { key: 'status', label: 'الحالة', options: DOC_STATUS }, { key: 'note', label: 'ملاحظة', wide: true }]} />
        </Section>
        <Section n="٤" title="المسائل القانونية محل الاستشارة" hint="كل مسألة يُكتب تحليلها في قسم التحليل">
          {v.issues.map((x, i) => (
            <div key={i} className="full row" style={{ alignItems: 'flex-start', gap: 8 }}>
              <TextArea className="grow" label={`المسألة ${NTH[i] ?? i + 1}`} rows={2} value={x} onChange={(t) => f.set('issues', v.issues.map((y, j) => (j === i ? t : y)))} />
              {v.issues.length > 1 && <Button size="sm" variant="ghost" icon={<Trash2 />} aria-label="حذف المسألة" onClick={() => { f.set('issues', v.issues.filter((_, j) => j !== i)); f.set('analysis', v.analysis.filter((_, j) => j !== i)); }} />}
            </div>
          ))}
          <div className="full"><Button size="sm" icon={<Plus />} onClick={() => f.set('issues', [...v.issues, ''])}>إضافة مسألة</Button></div>
        </Section>
        <Section n="٥" title="الإطار النظامي المنطبق">
          <div className="field full">
            <label>الأنظمة ذات العلاقة (اختيار سريع)</label>
            <div className="recipients">
              {allLaws.map((l) => (
                <button type="button" key={l} className={`chip-toggle ${v.laws.includes(l) ? 'on' : ''}`} aria-pressed={v.laws.includes(l)} onClick={() => toggleLaw(l)}>{l}</button>
              ))}
            </div>
          </div>
          <RowsEditor label="المواد النظامية" addLabel="إضافة مادة" rows={v.lawRefs} onChange={(r) => f.set('lawRefs', r)} cols={[{ key: 'law', label: 'النظام', options: allLaws }, { key: 'article', label: 'المادة' }, { key: 'note', label: 'مضمونها ووجه الانطباق', wide: true }]} />
          <TextArea className="full" label="السند النظامي (نص حر، اختياري)" rows={3} {...f.bind('legalBasis')} onChange={(x) => f.set('legalBasis', x)} />
        </Section>
        <Section n="٦" title="التحليل القانوني" hint="لكل مسألة">
          {v.issues.map((x, i) => (
            <TextArea key={i} className="full" label={`تحليل المسألة ${NTH[i] ?? i + 1}${x.trim() ? `: ${x.trim().slice(0, 70)}` : ''}`} rows={4} value={v.analysis[i] ?? ''} onChange={(t) => { const a = [...v.analysis]; a[i] = t; f.set('analysis', a); }} />
          ))}
        </Section>
        <Section n="٧" title="الرأي القانوني" hint="إلزامي">
          <TextArea className="full" tall label="الرأي القانوني" required rows={6} {...f.bind('opinion')} onChange={(x) => f.set('opinion', x)} />
        </Section>
        <Section n="٨" title="المخاطر وتقييمها" hint="مثل قوة المستندات وفرص القبول" open={v.risks.length > 0}>
          <RowsEditor label="المخاطر" addLabel="إضافة خطر" rows={v.risks} onChange={(r) => f.set('risks', r)} cols={[{ key: 'risk', label: 'الخطر', wide: true }, { key: 'level', label: 'الدرجة', options: RISK_LEVEL }, { key: 'note', label: 'الملاحظة والمعالجة', wide: true }]} />
        </Section>
        <Section n="٩" title="البدائل الاستراتيجية" open={v.alternatives.length > 0}>
          <RowsEditor label="البدائل" addLabel="إضافة بديل" rows={v.alternatives} onChange={(r) => f.set('alternatives', r)} cols={[{ key: 'option', label: 'البديل', wide: true }, { key: 'pros', label: 'المزايا', wide: true }, { key: 'cons', label: 'العيوب', wide: true }]} />
        </Section>
        <Section n="١٠" title="خطة العمل والجدول الزمني" open={v.plan.length > 0}>
          <RowsEditor label="الخطوات" addLabel="إضافة خطوة" rows={v.plan} onChange={(r) => f.set('plan', r)} cols={[{ key: 'step', label: 'الإجراء', wide: true }, { key: 'when', label: 'المدة / الموعد' }, { key: 'owner', label: 'المسؤول' }]} />
        </Section>
        <Section n="١١" title="التقدير المالي للتعرض" hint="التعويض المحتمل لك أو عليك" open={v.exposure.length > 0}>
          <RowsEditor label="البنود" addLabel="إضافة بند" rows={v.exposure} onChange={(r) => f.set('exposure', r)} cols={[{ key: 'item', label: 'البند', wide: true }, { key: 'amount', label: 'المبلغ التقديري' }, { key: 'direction', label: 'لصالحك / عليك', options: DIRECTION }]} />
        </Section>
        <Section n="١٢" title="التوصيات والتحفظات">
          <TextArea className="full" label="التوصيات" rows={3} {...f.bind('recommendations')} onChange={(x) => f.set('recommendations', x)} />
          <TextArea className="full" label="التحفظات والافتراضات" rows={3} {...f.bind('reservations')} onChange={(x) => f.set('reservations', x)} />
          <div className="full">
            <Checkbox label="إضافة عبارة إخلاء المسؤولية المختصرة في آخر المستند" checked={v.disclaimer} onChange={(x) => f.set('disclaimer', x)} />
          </div>
          {initial && <TextInput className="full" label="ملاحظة على هذه النسخة" {...f.bind('note')} onChange={(x) => f.set('note', x)} />}
        </Section>
      </div>
    </FormModal>
  );
}

export function OpinionPrintModal({ opinionId, onClose }: { opinionId: string; onClose: () => void }) {
  const q = useApi(() => api('opinions.preview', { id: opinionId }), [opinionId]);
  const { isOwner } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState('');
  const run = async (action: 'print' | 'pdf') => {
    setBusy(action);
    try {
      const r = await api('opinions.output', { id: opinionId, action });
      if (r.saved) toast.success(action === 'print' ? 'أُرسلت الاستشارة للطابعة' : 'حُفظت الاستشارة PDF');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  return (
    <Modal
      title="معاينة الاستشارة المكتوبة"
      size="wide"
      onClose={onClose}
      footer={
        <>
          {isWeb() ? (
            <WebFileButtons disabled={!q.data} get={() => api('webFile.opinion', { id: opinionId })} />
          ) : (
            <>
              <Button variant="gold" icon={<Printer />} loading={busy === 'print'} disabled={!q.data} onClick={() => void run('print')}>طباعة</Button>
              <Button icon={<FileDown />} loading={busy === 'pdf'} disabled={!q.data} onClick={() => void run('pdf')}>حفظ PDF</Button>
            </>
          )}
          <Button variant="ghost" onClick={onClose}>إغلاق</Button>
        </>
      }
    >
      {q.error ? (
        <ErrorBox error={q.error} onRetry={q.reload} />
      ) : !q.data ? (
        <Loading />
      ) : (
        <div className="stack g2">
          {!q.data.hasLetterhead && (
            <Alert tone="warning">
              لم يُرفع ورق المكتب بعد، فتظهر الاستشارة بترويسة بسيطة.{' '}
              {isOwner && <a href="#" onClick={(e) => (e.preventDefault(), onClose(), navigate('/settings?tab=office'))}>ارفع ورق المكتب من الإعدادات</a>}
            </Alert>
          )}
          {isWeb() && <Alert tone="info">«طباعة / فتح PDF» يفتح الاستشارة في صفحة جديدة: من زر المشاركة اختر «طباعة» أو «حفظ في الملفات».</Alert>}
          <div className="receipt-preview opinion-preview">
            <iframe title="معاينة الاستشارة" sandbox="" srcDoc={q.data.html!} />
          </div>
        </div>
      )}
    </Modal>
  );
}

/** نوع الاستشارة المحفوظة: مختصرة أو مفصلة */
export function opinionVariant(st: Opinion['structured']): 'short' | 'detailed' {
  if (!st) return 'short';
  if (st.variant) return st.variant;
  return st.summary || st.issues?.length || st.documents?.length || st.lawRefs?.length || st.risks?.length || st.analysis?.some(Boolean) ? 'detailed' : 'short';
}
