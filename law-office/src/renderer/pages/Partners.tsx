// «نصيب الشركاء» و«الدخل اليومي»
import { useMemo, useState, type ReactNode } from 'react';
import { Users, Wallet, Settings2, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Checkbox, DataTable, DateInput, Empty, ErrorBox, Loading, Select, TextInput, toast, Ltr } from '../components/ui';
import { FormModal, AmountInput, amountField, save } from '../forms/common';
import { RowMenu, menuColumn } from '../components/RowMenu';
import { DateH } from '../lib/display';
import { api, invalidate } from '../lib/api';
import { useApi, useForm } from '../lib/hooks';
import { useSession } from '../lib/session';
import { fmtAmount } from '../../shared/money';
import { addDays, monthName, todayRiyadh, hijriMonthOf } from '../../shared/dates';
import { INCOME_SOURCES } from '../../shared/constants';

// ———— الفترة: شهر محدد، أو سنة، أو الكل ————
type Period = { key: string; label: string; from: string | null; to: string | null };
function periods(): Period[] {
  const today = todayRiyadh();
  const out: Period[] = [];
  const [y0, m0] = today.split('-').map(Number);
  for (let i = 0; i < 24; i++) {
    const d = new Date(Date.UTC(y0, m0 - 1 - i, 1));
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const from = `${y}-${String(m).padStart(2, '0')}-01`;
    const to = addDays(new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10), -1);
    out.push({ key: from.slice(0, 7), label: `${monthName(m)} ${y}${i === 0 ? ' — الحالي' : ''}`, from, to });
  }
  for (const y of [y0, y0 - 1]) out.push({ key: `Y${y}`, label: `السنة ${y} كاملة`, from: `${y}-01-01`, to: `${y}-12-31` });
  out.push({ key: 'all', label: 'كل الفترات', from: null, to: null });
  return out;
}
function usePeriod() {
  const list = useMemo(periods, []);
  const [key, setKey] = useState(list[0].key);
  const p = list.find((x) => x.key === key) ?? list[0];
  const select = <Select label="الفترة" value={key} onChange={setKey} options={list.map((x) => ({ value: x.key, label: x.label }))} />;
  return { p, select };
}
const money = (v: number) => <Ltr>{fmtAmount(v)}</Ltr>;

// ———— نصيب الشركاء ————
function PartnersSetup({ onClose, includeFees }: { onClose: () => void; includeFees: boolean }) {
  const q = useApi(() => api('partners.list', {}), []);
  const [rows, setRows] = useState<{ id: string | null; name: string; pct: string }[] | null>(null);
  const [fees, setFees] = useState(includeFees);
  const list = rows ?? q.data?.map((p) => ({ id: p.id, name: p.name, pct: String(p.sharePct) })) ?? null;
  const sum = (list ?? []).reduce((a, r) => a + (Number(r.pct.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))) || 0), 0);
  const set = (i: number, k: 'name' | 'pct', v: string) => setRows((list ?? []).map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <FormModal
      title="إعداد الشركاء والنسب"
      onClose={onClose}
      dirty={!!rows || fees !== includeFees}
      onSubmit={async () => {
        try {
          await api('partners.save', { partners: (list ?? []).map((r) => ({ id: r.id, name: r.name, sharePct: Number(r.pct.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))) })), includeFeePayments: fees });
          toast.success('حُفظ إعداد الشركاء');
          invalidate();
          onClose();
        } catch (e) {
          toast.error(e);
        }
      }}
    >
      {!list ? (
        <Loading />
      ) : (
        <div className="stack g2">
          <table className="data partners-edit">
            <thead><tr><th>الشريك</th><th style={{ width: 130 }}>النسبة %</th><th style={{ width: 50 }} /></tr></thead>
            <tbody>
              {list.map((r, i) => (
                <tr key={r.id ?? `n${i}`}>
                  <td><input className="input" aria-label={`اسم الشريك ${i + 1}`} value={r.name} onChange={(e) => set(i, 'name', e.target.value)} /></td>
                  <td><input className="input ltr-input" dir="ltr" aria-label={`نسبة ${r.name || `الشريك ${i + 1}`}`} value={r.pct} onChange={(e) => set(i, 'pct', e.target.value)} /></td>
                  <td><Button size="sm" variant="ghost" icon={<Trash2 />} aria-label="حذف الشريك" onClick={() => setRows(list.filter((_, j) => j !== i))} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row between">
            <Button size="sm" icon={<Plus />} onClick={() => setRows([...list, { id: null, name: '', pct: '0' }])}>إضافة شريك</Button>
            <span className={sum === 100 ? 'help' : 'error'}>المجموع: <Ltr>{sum}%</Ltr> {sum !== 100 && '— يجب أن يكون 100%'}</span>
          </div>
          <Checkbox label="احتساب دفعات الأتعاب المسجلة في «الأتعاب» تلقائيًا" checked={fees} onChange={setFees} hint="إن ألغيتها يُحتسب فقط ما يُدخل في «الدخل اليومي» (ومنه «أتعاب محاماة»)." />
        </div>
      )}
    </FormModal>
  );
}

/** أعمدة شهرية مكدسة: دفعات الأتعاب + الدخل اليومي */
function MonthsChart({ months }: { months: { month: string; fees: number; other: number; total: number }[] }) {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const max = Math.max(1, ...months.map((m) => m.total));
  const H = 170;
  return (
    <div className="viz" onMouseLeave={() => setTip(null)}>
      <div className="viz-legend" aria-hidden>
        <span><i style={{ background: '#257de0' }} /> دفعات الأتعاب</span>
        <span><i style={{ background: '#f47230' }} /> الدخل اليومي</span>
      </div>
      <div className="cols" style={{ height: H + 28, paddingInlineStart: 0 }}>
        <div className="cols-bars" style={{ height: H }}>
          {months.map((m) => (
            <div
              key={m.month}
              className="col-slot"
              aria-label={`${monthName(Number(m.month.slice(5)))} ${m.month.slice(0, 4)}: ${fmtAmount(m.total)}`}
              onMouseMove={(e) => {
                const r = (e.currentTarget.closest('.viz') as HTMLElement).getBoundingClientRect();
                setTip({ x: e.clientX - r.left, y: e.clientY - r.top, body: <><b>{monthName(Number(m.month.slice(5)))} {m.month.slice(0, 4)}</b><div>الإجمالي: <Ltr>{fmtAmount(m.total)}</Ltr></div><div>الأتعاب: <Ltr>{fmtAmount(m.fees)}</Ltr> — اليومي: <Ltr>{fmtAmount(m.other)}</Ltr></div></> });
              }}
            >
              <span className="col-stack" style={{ height: (m.total / max) * H }}>
                {m.other > 0 && <span style={{ flexGrow: m.other, background: '#f47230' }} />}
                {m.fees > 0 && <span style={{ flexGrow: m.fees, background: '#257de0' }} />}
              </span>
              <span className="col-x"><Ltr>{`${Number(m.month.slice(5))}/${m.month.slice(2, 4)}`}</Ltr></span>
            </div>
          ))}
        </div>
      </div>
      {tip && <div className="viz-tip" style={{ left: tip.x, top: tip.y }}>{tip.body}</div>}
    </div>
  );
}

export function PartnersPage() {
  const { isOwner } = useSession();
  const { p, select } = usePeriod();
  const q = useApi(() => api('partners.summary', { from: p.from, to: p.to }), [p.from, p.to]);
  const [setup, setSetup] = useState(false);
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} />;
  const d = q.data;
  return (
    <div className="stack g3">
      <div className="page-head">
        <div>
          <h1>نصيب الشركاء</h1>
          <div className="sub">توزيع الدخل على الشركاء حسب نسبهم — {p.label.replace(' — الحالي', '')}{p.from && p.from.endsWith('-01') && p.to && p.to.slice(0, 7) === p.from.slice(0, 7) ? ` (${hijriMonthOf(p.from)})` : ''}. الدخل قبل المصروفات.</div>
        </div>
        <div className="row">
          {select}
          {isOwner && <Button icon={<Settings2 />} onClick={() => setSetup(true)}>إعداد الشركاء</Button>}
        </div>
      </div>
      {!d ? (
        <Loading />
      ) : (
        <>
          <div className="grid c4">
            {d.partners.map((x) => (
              <div key={x.id} className="card stat partner-card">
                <span className="label"><Users size={18} /> {x.name} <Badge tone="outline"><Ltr>{x.sharePct}%</Ltr></Badge></span>
                <span className="value" style={{ fontSize: 24 }}>{money(x.amount)}</span>
                <span className="note">من إجمالي <Ltr>{fmtAmount(d.total)}</Ltr></span>
              </div>
            ))}
          </div>
          <div className="stack g3">
            <Card title="الدخل حسب المصدر" sub={`الإجمالي ${fmtAmount(d.total)}`} flush>
              <div className="table-wrap">
                <table className="data">
                  <thead>
                    <tr>
                      <th>المصدر</th>
                      <th>المبلغ</th>
                      {d.partners.map((x) => <th key={x.id}>{x.name}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {d.sources.filter((s) => s.amount > 0 || s.key !== 'other').map((s) => (
                      <tr key={s.key}>
                        <td>{s.label} {s.count > 0 && <span className="sub">({s.count})</span>}</td>
                        <td>{money(s.amount)}</td>
                        {d.partners.map((x) => <td key={x.id}>{money(s.shares[x.id] ?? 0)}</td>)}
                      </tr>
                    ))}
                    <tr className="total-row">
                      <td>الإجمالي</td>
                      <td>{money(d.total)}</td>
                      {d.partners.map((x) => <td key={x.id}>{money(x.amount)}</td>)}
                    </tr>
                  </tbody>
                </table>
              </div>
              {!d.includeFeePayments && <div className="card-pad help">دفعات «الأتعاب» غير محتسبة (من إعداد الشركاء).</div>}
            </Card>
            <Card title="الدخل الشهري" sub="آخر 12 شهرًا">
              <MonthsChart months={d.months} />
            </Card>
          </div>
        </>
      )}
      {setup && d && <PartnersSetup includeFees={d.includeFeePayments} onClose={() => setSetup(false)} />}
    </div>
  );
}

// ———— الدخل اليومي ————
type Entry = { id: string; date: string; source: keyof typeof INCOME_SOURCES; amount: number; description: string | null; byName: string | null };
function IncomeForm({ initial, onClose }: { initial?: Entry; onClose: () => void }) {
  const f = useForm({ date: initial?.date ?? todayRiyadh(), source: (initial?.source ?? 'fees') as string, amount: initial ? (initial.amount / 100).toFixed(2) : '', description: initial?.description ?? '' });
  return (
    <FormModal
      title={initial ? 'تعديل الدخل' : 'إضافة دخل'}
      onClose={onClose}
      dirty={f.dirty}
      onSubmit={async () => {
        const amt = amountField(f, 'amount', true);
        if (amt === 'invalid' || amt === null) return;
        const r = await save(f, () => api('income.save', { id: initial?.id ?? null, date: f.values.date, source: f.values.source as never, amount: amt, description: f.values.description || null }), initial ? 'حُفظ التعديل' : 'سُجل الدخل');
        if (r) {
          invalidate();
          onClose();
        }
      }}
    >
      <div className="form-grid">
        <DateInput label="التاريخ" required {...f.bind('date')} onChange={(v) => f.set('date', v)} />
        <Select label="المصدر" required value={f.values.source} onChange={(v) => f.set('source', v)} options={Object.entries(INCOME_SOURCES).map(([k, v]) => ({ value: k, label: v.label }))} />
        <AmountInput label="المبلغ" required value={f.values.amount} onChange={(v) => f.set('amount', v)} error={f.errors.amount} />
        <TextInput label={f.values.source === 'other' ? 'الوصف (مطلوب)' : 'الوصف (اختياري)'} {...f.bind('description')} onChange={(v) => f.set('description', v)} />
      </div>
    </FormModal>
  );
}

export function IncomePage() {
  const { p, select } = usePeriod();
  const q = useApi(() => api('income.list', { from: p.from, to: p.to }), [p.from, p.to]);
  const [form, setForm] = useState<null | { initial?: Entry }>(null);
  const rows = (q.data ?? []) as Entry[];
  const bySource = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.source, (m.get(r.source) ?? 0) + r.amount);
    return m;
  }, [rows]);
  const total = rows.reduce((a, r) => a + r.amount, 0);
  const days = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.date, (m.get(r.date) ?? 0) + r.amount);
    return m;
  }, [rows]);
  return (
    <div className="stack g3">
      <div className="page-head">
        <div>
          <h1>الدخل اليومي</h1>
          <div className="sub">أتعاب المحاماة، الصحيفة الإلكترونية، منصة إيجار، التنفيذ وغيرها — ينعكس في «نصيب الشركاء».</div>
        </div>
        <div className="row">
          {select}
          <Button variant="primary" icon={<Plus />} onClick={() => setForm({})}>إضافة دخل</Button>
        </div>
      </div>
      <div className="grid c4">
        <div className="card stat"><span className="label"><Wallet size={18} /> الإجمالي</span><span className="value" style={{ fontSize: 24 }}>{money(total)}</span><span className="note">{rows.length} قيد</span></div>
        {Object.entries(INCOME_SOURCES).filter(([k]) => k !== 'other' || bySource.get('other')).slice(0, 3).map(([k, v]) => (
          <div key={k} className="card stat"><span className="label">{v.label}</span><span className="value" style={{ fontSize: 22 }}>{money(bySource.get(k) ?? 0)}</span></div>
        ))}
      </div>
      <Card title="القيود" flush>
        {q.error ? (
          <div className="card-pad"><ErrorBox error={q.error} onRetry={q.reload} /></div>
        ) : !q.data ? (
          <Loading />
        ) : !rows.length ? (
          <Empty icon={<Wallet />} title="لا يوجد دخل مسجل في هذه الفترة">اضغط «إضافة دخل».</Empty>
        ) : (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            onRowClick={(r) => setForm({ initial: r })}
            columns={[
              { key: 'd', header: 'التاريخ', sortValue: (r) => r.date, render: (r) => <div><DateH date={r.date} /><div className="sub">مجموع اليوم <Ltr>{fmtAmount(days.get(r.date) ?? 0)}</Ltr></div></div> },
              { key: 's', header: 'المصدر', sortValue: (r) => r.source, render: (r) => <Badge tone="outline">{INCOME_SOURCES[r.source]?.label ?? r.source}</Badge> },
              { key: 'a', header: 'المبلغ', sortValue: (r) => r.amount, render: (r) => money(r.amount) },
              { key: 't', header: 'الوصف', render: (r) => r.description ?? <span className="muted">—</span> },
              { key: 'b', header: 'بواسطة', render: (r) => r.byName ?? '—' },
              menuColumn<Entry>((r) => (
                <RowMenu
                  type="income"
                  id={r.id}
                  name={`${INCOME_SOURCES[r.source]?.label ?? ''} ${fmtAmount(r.amount)}`}
                  onEdit={() => setForm({ initial: r })}
                  onDelete={async () => {
                    await api('income.delete', { id: r.id });
                  }}
                />
              )),
            ]}
          />
        )}
      </Card>
      {form && <IncomeForm initial={form.initial} onClose={() => setForm(null)} />}
    </div>
  );
}
