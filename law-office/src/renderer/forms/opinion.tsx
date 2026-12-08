// الاستشارة المكتوبة بنموذج منظم (فراغات وخيارات) + معاينتها وطباعتها PDF على ورق المكتب.
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Printer, FileDown } from 'lucide-react';
import { Alert, Button, Checkbox, DateInput, ErrorBox, Loading, Modal, Select, TextArea, TextInput, toast } from '../components/ui';
import { FormModal } from './common';
import { api, ApiError, invalidate } from '../lib/api';
import type { MethodOutput } from '../../main/ipc/registry';
import { useApi, useForm } from '../lib/hooks';
import { useSession } from '../lib/session';
import { isWeb } from '../lib/platform';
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

export function StructuredOpinionForm({ consultation: c, initial, onClose }: { consultation: Consultation; initial?: Opinion; onClose: () => void }) {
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
      title={initial ? `نسخة معدلة: ${initial.title}` : 'الاستشارة المكتوبة'}
      size="wide"
      onClose={onClose}
      dirty={f.dirty}
      submitLabel={initial ? 'حفظ نسخة معدلة' : 'حفظ'}
      onSubmit={async () => {
        if (!v.opinion.trim()) return void f.setErrors({ opinion: 'اكتب الرأي القانوني' });
        const extra = v.otherLaws.split(/[،,\n]/).map((x) => x.trim()).filter(Boolean);
        const structured = { caseType: v.caseType || null, subject: v.subject || null, facts: v.facts || null, questions: v.questions || null, laws: [...v.laws, ...extra], legalBasis: v.legalBasis || null, opinion: v.opinion || null, recommendations: v.recommendations || null, disclaimer: v.disclaimer };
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
          {!isWeb() && (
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
          {isWeb() && <Alert tone="info">الطباعة والحفظ PDF من برنامج جهاز المكتب أو الماك.</Alert>}
          <div className="receipt-preview opinion-preview">
            <iframe title="معاينة الاستشارة" sandbox="" srcDoc={q.data.html!} />
          </div>
        </div>
      )}
    </Modal>
  );
}
