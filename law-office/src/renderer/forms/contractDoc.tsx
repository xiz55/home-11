// عقد أتعاب المحاماة: نموذج بفراغات ← يُحفظ في «الأتعاب» ← يُطبع على ورق المكتب.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2, Printer, FileDown, Wand2 } from 'lucide-react';
import { Alert, Button, DateInput, ErrorBox, Loading, Modal, Select, TextArea, TextInput, toast, Ltr } from '../components/ui';
import { FormModal } from './common';
import { api, ApiError, invalidate } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import { isWeb } from '../lib/platform';
import { WebFileButtons } from '../lib/webfile';
import { fmtAmount, parseAmount, amountToInput } from '../../shared/money';
import { addDays, hijriOf, todayRiyadh } from '../../shared/dates';
import type { ContractDoc } from '../../shared/schemas';

const LABELS = ['الدفعة المقدمة', 'القسط الأول', 'القسط الثاني', 'القسط الثالث', 'القسط الرابع', 'القسط الخامس', 'القسط السادس', 'القسط السابع', 'القسط الثامن', 'القسط التاسع', 'القسط العاشر', 'القسط الحادي عشر', 'القسط الثاني عشر'];
const CLAUSE_HINTS = ['المستندات والمعلومات', 'الوكالة', 'حضور الطرف الثاني', 'استحقاق الأتعاب عند الإنهاء', 'حالات انقضاء العقد', 'وفاة الطرف الثاني', 'ما لا تشمله الأتعاب', 'السرية', 'الإشعارات', 'تسوية الخلافات'];

/** يضيف شهرًا (بنفس اليوم قدر الإمكان) */
function addMonths(date: string, n: number) {
  const [y, m, d] = date.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

type Inst = { label: string; amount: string; due: string };

function DocEditor({ doc, setDoc, errors }: { doc: ContractDoc; setDoc: (d: ContractDoc) => void; errors: Record<string, string> }) {
  const [insts, setInsts] = useState<Inst[]>(doc.installments.map((i) => ({ label: i.label, amount: amountToInput(i.amount), due: i.due ?? '' })));
  const [total, setTotal] = useState(amountToInput(doc.total));
  const [gen, setGen] = useState({ advance: '', count: '5', first: addDays(todayRiyadh(), 20) });
  useEffect(() => {
    setDoc({ ...doc, total: parseAmount(total) ?? 0, installments: insts.map((i) => ({ label: i.label, amount: parseAmount(i.amount) ?? 0, due: i.due || null })) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insts, total]);
  const sum = insts.reduce((a, i) => a + (parseAmount(i.amount) ?? 0), 0);
  const tot = parseAmount(total) ?? 0;
  const p1 = (k: keyof ContractDoc['party1'], v: string) => setDoc({ ...doc, party1: { ...doc.party1, [k]: v } });
  const p2 = (k: keyof ContractDoc['party2'], v: string) => setDoc({ ...doc, party2: { ...doc.party2, [k]: v } });
  const generate = () => {
    const adv = parseAmount(gen.advance) ?? 0;
    const count = Math.max(1, Math.min(12, Number(gen.count) || 1));
    const rest = tot - adv;
    if (rest < 0) return toast.error('الدفعة المقدمة أكبر من إجمالي الأتعاب');
    const each = Math.floor(rest / count / 100) * 100;
    const rows: Inst[] = [];
    if (adv) rows.push({ label: LABELS[0], amount: amountToInput(adv), due: gen.first });
    for (let i = 0; i < count; i++) {
      const amt = i === count - 1 ? rest - each * (count - 1) : each;
      rows.push({ label: `${LABELS[i + 1] ?? `القسط ${i + 1}`}${i === count - 1 && count > 1 ? ' والأخير' : ''}`, amount: amountToInput(amt), due: addMonths(gen.first, adv ? i + 1 : i) });
    }
    setInsts(rows);
  };
  return (
    <div className="stack g2 contract-form">
      <details className="op-sec" open>
        <summary><span className="op-n">١</span> التاريخ والأطراف</summary>
        <div className="form-grid">
          <DateInput label="تاريخ العقد" required value={doc.date} onChange={(v) => setDoc({ ...doc, date: v })} />
          <div />
          <TextInput className="full" label="الطرف الأول (المكتب)" value={doc.party1.name} onChange={(v) => p1('name', v)} />
          <TextInput label="رقم الترخيص" ltr value={doc.party1.license ?? ''} onChange={(v) => p1('license', v)} />
          <TextInput label="جوال الطرف الأول" ltr value={doc.party1.mobile ?? ''} onChange={(v) => p1('mobile', v)} />
          <TextInput className="full" label="ويمثله" value={doc.party1.rep ?? ''} onChange={(v) => p1('rep', v)} />
          <TextInput className="full" label="الطرف الثاني (الاسم الرباعي)" required value={doc.party2.name} onChange={(v) => p2('name', v)} error={errors['doc.party2.name']} />
          <TextInput label="الجنسية" value={doc.party2.nationality ?? ''} onChange={(v) => p2('nationality', v)} />
          <Select label="نوع الهوية" value={doc.party2.idLabel ?? ''} onChange={(v) => p2('idLabel', v)} options={['رقم الهوية الوطنية', 'رقم الإقامة', 'السجل التجاري', 'رقم جواز السفر'].map((x) => ({ value: x, label: x }))} />
          <TextInput label="رقمها" ltr value={doc.party2.idNumber ?? ''} onChange={(v) => p2('idNumber', v)} />
          <TextInput label="جوال الطرف الثاني" ltr value={doc.party2.mobile ?? ''} onChange={(v) => p2('mobile', v)} />
        </div>
      </details>
      <details className="op-sec" open>
        <summary><span className="op-n">٢</span> التمهيد ونطاق العقد</summary>
        <div className="form-grid">
          <TextArea className="full" label="موضوع التوكيل (يُكمل في التمهيد: «وأبدى رغبته في توكيل الطرف الأول في …»)" rows={3} value={doc.preamble ?? ''} onChange={(v) => setDoc({ ...doc, preamble: v })} hint="مثال: إقامة دعوى جديدة أمام المحكمة الإدارية المختصة ضد (…) للطعن في القرار الإداري الصادر بحقه" />
          <TextArea className="full" tall label="البند الثاني «نطاق العقد»" required rows={6} value={doc.scope} onChange={(v) => setDoc({ ...doc, scope: v })} error={errors['doc.scope']} hint="ما يشمله العقد وما لا يشمله. تُضاف عبارة «التزام ببذل عناية لا بتحقيق نتيجة» تلقائيًا إن لم تكتبها." />
        </div>
      </details>
      <details className="op-sec" open>
        <summary><span className="op-n">٣</span> الأتعاب والأقساط</summary>
        <div className="form-grid">
          <TextInput label="إجمالي الأتعاب (ريال)" required ltr value={total} onChange={setTotal} error={errors.total} />
          <TextInput label="صيغة الأتعاب" value={doc.feeType} onChange={(v) => setDoc({ ...doc, feeType: v })} hint="مثل: مبلغًا مقطوعًا" />
          <div className="full gen-box">
            <b>توزيع تلقائي:</b>
            <label>مقدم <input className="input ltr-input" dir="ltr" aria-label="الدفعة المقدمة" value={gen.advance} onChange={(e) => setGen({ ...gen, advance: e.target.value })} placeholder="0" /></label>
            <label>عدد الأقساط <input className="input ltr-input" dir="ltr" aria-label="عدد الأقساط" value={gen.count} onChange={(e) => setGen({ ...gen, count: e.target.value })} /></label>
            <label>أول استحقاق <input className="input ltr-input" type="date" dir="ltr" aria-label="أول استحقاق" value={gen.first} onChange={(e) => setGen({ ...gen, first: e.target.value })} /></label>
            <Button size="sm" icon={<Wand2 />} onClick={generate}>توزيع شهري</Button>
          </div>
          <table className="data rows-table full">
            <thead><tr><th>الدفعة</th><th>المبلغ (ريال)</th><th>تاريخ الاستحقاق</th><th>الموافق</th><th /></tr></thead>
            <tbody>
              {insts.map((r, i) => (
                <tr key={i}>
                  <td><input className="input" aria-label={`اسم الدفعة ${i + 1}`} value={r.label} onChange={(e) => setInsts(insts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} /></td>
                  <td><input className="input ltr-input" dir="ltr" aria-label={`مبلغ الدفعة ${i + 1}`} value={r.amount} onChange={(e) => setInsts(insts.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} /></td>
                  <td><input className="input ltr-input" type="date" dir="ltr" aria-label={`استحقاق الدفعة ${i + 1}`} value={r.due} onChange={(e) => setInsts(insts.map((x, j) => (j === i ? { ...x, due: e.target.value } : x)))} /></td>
                  <td className="help">{hijriOf(r.due)}</td>
                  <td><Button size="sm" variant="ghost" icon={<Trash2 />} aria-label="حذف الدفعة" onClick={() => setInsts(insts.filter((_, j) => j !== i))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="full row between">
            <Button size="sm" icon={<Plus />} onClick={() => setInsts([...insts, { label: LABELS[insts.length] ?? `القسط ${insts.length}`, amount: '', due: '' }])}>إضافة دفعة</Button>
            <span className={insts.length && sum !== tot ? 'error' : 'help'}>مجموع الدفعات: <Ltr>{fmtAmount(sum)}</Ltr> {insts.length > 0 && sum !== tot && `— لا يساوي الإجمالي ${fmtAmount(tot)}`}</span>
          </div>
          <TextArea className="full" label="شروط السداد (بعد جدول الأقساط)" rows={4} value={doc.feeTerms ?? ''} onChange={(v) => setDoc({ ...doc, feeTerms: v })} />
        </div>
      </details>
      <details className="op-sec">
        <summary><span className="op-n">٤</span> البنود العامة <span className="help">— جاهزة، ويمكن تعديل أي بند لهذا العقد</span></summary>
        <div className="form-grid">
          {doc.clauses.map((c, i) => (
            <TextArea key={i} className="full" label={CLAUSE_HINTS[i] ?? `بند ${i + 1}`} rows={4} value={c} onChange={(v) => setDoc({ ...doc, clauses: doc.clauses.map((x, j) => (j === i ? v : x)) })} />
          ))}
        </div>
      </details>
    </div>
  );
}

/** عقد أتعاب جديد من النموذج، أو تعديل نص عقد مسجل */
export function ContractDocForm({ contractId, onClose, onSaved }: { contractId?: string; onClose: () => void; onSaved?: (id: string) => void }) {
  const clients = useApi(() => api('clients.options', {}), []);
  const [clientId, setClientId] = useState('');
  const [title, setTitle] = useState('');
  const q = useApi(() => (contractId ? api('contractDoc.get', { contractId }).then((r) => r.doc) : clientId ? api('contractDoc.defaults', { clientId }) : Promise.resolve(null)), [contractId, clientId]);
  const [doc, setDoc] = useState<ContractDoc | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => {
    if (q.data) setDoc(q.data as ContractDoc);
  }, [q.data]);
  return (
    <FormModal
      title={contractId ? 'نص عقد الأتعاب' : 'إضافة عقد أتعاب'}
      size="wide"
      onClose={onClose}
      dirty={!!doc}
      submitLabel="حفظ العقد"
      disabled={!doc}
      onSubmit={async () => {
        if (!doc) return;
        try {
          let id = contractId;
          if (contractId) await api('contractDoc.save', { contractId, doc });
          else id = (await api('contractDoc.create', { clientId, title: title || `عقد أتعاب — ${doc.party2.name}`, caseIds: [], doc })).id;
          invalidate();
          toast.success('حُفظ العقد — يمكنك الآن معاينته وطباعته');
          onSaved?.(id!);
          onClose();
        } catch (e) {
          if (e instanceof ApiError) setErrors(e.fields ?? {});
          toast.error(e);
        }
      }}
    >
      {!contractId && (
        <div className="form-grid" style={{ marginBottom: 12 }}>
          <Select label="العميل (الطرف الثاني)" required value={clientId} onChange={(v) => { setDoc(null); setClientId(v); }} placeholder="— اختر العميل —" options={(clients.data ?? []).map((c) => ({ value: c.id, label: c.name }))} hint="إن لم يكن مسجلًا أضفه أولًا من «العملاء والشركات»" />
          <TextInput label="عنوان العقد (للمتابعة في الأتعاب)" value={title} onChange={setTitle} placeholder="مثل: عقد أتعاب — دعوى إدارية" />
        </div>
      )}
      {q.error ? <ErrorBox error={q.error} onRetry={q.reload} /> : !doc ? (contractId || clientId ? <Loading /> : <Alert tone="info">اختر العميل لتظهر فراغات العقد معبأة ببياناته.</Alert>) : <DocEditor key={contractId ?? clientId} doc={doc} setDoc={setDoc} errors={errors} />}
    </FormModal>
  );
}

export function ContractPrintModal({ contractId, onClose }: { contractId: string; onClose: () => void }) {
  const q = useApi(() => api('contractDoc.preview', { contractId }), [contractId]);
  const { isOwner } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState('');
  const [edit, setEdit] = useState(false);
  const run = async (action: 'print' | 'pdf') => {
    setBusy(action);
    try {
      const r = await api('contractDoc.output', { contractId, action });
      if (r.saved) toast.success(action === 'print' ? 'أُرسل العقد للطابعة' : 'حُفظ العقد PDF');
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy('');
    }
  };
  return (
    <>
      <Modal
        title="عقد أتعاب المحاماة"
        size="wide"
        onClose={onClose}
        footer={
          <>
            {isWeb() ? (
              <WebFileButtons disabled={!q.data} get={() => api('webFile.contract', { contractId })} />
            ) : (
              <>
                <Button variant="gold" icon={<Printer />} loading={busy === 'print'} disabled={!q.data} onClick={() => void run('print')}>طباعة</Button>
                <Button icon={<FileDown />} loading={busy === 'pdf'} disabled={!q.data} onClick={() => void run('pdf')}>حفظ PDF</Button>
              </>
            )}
            <Button onClick={() => setEdit(true)}>تعديل الفراغات</Button>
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
              <Alert tone="info">
                يُطبع على ترويسة المكتب الجاهزة. {isOwner && <a href="#" onClick={(e) => (e.preventDefault(), onClose(), navigate('/settings?tab=office'))}>لطباعته على ورقكم الرسمي ارفعه من الإعدادات</a>}
              </Alert>
            )}
            <div className="receipt-preview opinion-preview">
              <iframe title="معاينة العقد" sandbox="" srcDoc={q.data.html!} />
            </div>
          </div>
        )}
      </Modal>
      {edit && <ContractDocForm contractId={contractId} onClose={() => { setEdit(false); q.reload(); }} />}
    </>
  );
}
