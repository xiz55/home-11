// الأداء الوظيفي: تحليل إنجاز المهام لكل عضو مع رسوم بيانية — صاحب المكتب يرى الجميع، والموظف يرى أداءه فقط.
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, CheckCircle2, AlertTriangle, Hourglass, Timer } from 'lucide-react';
import { Badge, Card, Empty, ErrorBox, Loading, Select, Ltr } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import { fmtDate } from '../../shared/dates';
import { PRIORITIES, TASK_STATUSES } from '../../shared/constants';

type Period = 'week' | 'month' | 'quarter' | 'year' | 'all';
const PERIODS: { value: Period; label: string }[] = [
  { value: 'week', label: 'هذا الأسبوع' },
  { value: 'month', label: 'هذا الشهر' },
  { value: 'quarter', label: 'هذا الربع' },
  { value: 'year', label: 'هذه السنة' },
  { value: 'all', label: 'كل الفترات' },
];
// ألوان الحالات (مُتحقق منها لعمى الألوان وتمايز الأجزاء المتجاورة)
const SEGS = [
  { key: 'onTime', label: 'منجزة في موعدها', color: '#008a17' },
  { key: 'late', label: 'منجزة متأخرة', color: '#f2a600' },
  { key: 'open', label: 'متبقية', color: '#257de0' },
  { key: 'overdue', label: 'متأخرة لم تُنجز', color: '#ec4647' },
] as const;
const pct = (v: number | null) => (v === null ? '—' : `${v}%`);

function Tip({ tip }: { tip: { x: number; y: number; body: ReactNode } | null }) {
  if (!tip) return null;
  return (
    <div className="viz-tip" style={{ left: tip.x, top: tip.y }} role="status">
      {tip.body}
    </div>
  );
}

function Kpi({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note?: string; tone?: string }) {
  return (
    <div className="card stat">
      <span className="label">{icon} {label}</span>
      <span className="value" style={{ color: tone }}><Ltr>{value}</Ltr></span>
      {note && <span className="note">{note}</span>}
    </div>
  );
}

type Person = { userId: string; name: string; total: number; done: number; onTime: number; late: number; open: number; overdue: number; completionRate: number | null; onTimeRate: number | null; avgDays: number | null };

/** أشرطة مكدّسة أفقية: توزيع مهام كل عضو */
function StackedBars({ people, onPick, selected }: { people: Person[]; onPick?: (id: string) => void; selected?: string | null }) {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const max = Math.max(1, ...people.map((p) => p.total));
  return (
    <div className="viz" onMouseLeave={() => setTip(null)}>
      <div className="viz-legend" aria-hidden>
        {SEGS.map((s) => (
          <span key={s.key}><i style={{ background: s.color }} /> {s.label}</span>
        ))}
      </div>
      <div className="hbars">
        {people.map((p) => (
          <button key={p.userId} className={`hbar-row ${selected === p.userId ? 'sel' : ''}`} onClick={() => onPick?.(p.userId)} aria-label={`${p.name}: ${p.total} مهمة، منجزة ${p.done}، متأخرة ${p.overdue}، متبقية ${p.open}`}>
            <span className="hbar-name">{p.name}</span>
            <span className="hbar-track">
              <span className="hbar-fill" style={{ width: `${(p.total / max) * 100}%` }}>
                {SEGS.map((s) =>
                  p[s.key] ? (
                    <span
                      key={s.key}
                      className="seg"
                      style={{ flexGrow: p[s.key], background: s.color }}
                      onMouseMove={(e) => {
                        const r = (e.currentTarget.closest('.viz') as HTMLElement).getBoundingClientRect();
                        setTip({ x: e.clientX - r.left, y: e.clientY - r.top, body: <><b>{p.name}</b><br />{s.label}: <Ltr>{p[s.key]}</Ltr> من <Ltr>{p.total}</Ltr></> });
                      }}
                    />
                  ) : null,
                )}
              </span>
            </span>
            <span className="hbar-val"><Ltr>{p.total ? pct(p.completionRate) : '—'}</Ltr></span>
          </button>
        ))}
      </div>
      <Tip tip={tip} />
    </div>
  );
}

/** أعمدة أسبوعية: عدد المهام المنجزة (آخر 8 أسابيع) */
function WeeklyColumns({ trend }: { trend: { weekStart: string; done: number; onTime: number }[] }) {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const top = Math.max(4, ...trend.map((t) => t.done));
  const step = top <= 5 ? 1 : top <= 10 ? 2 : top <= 25 ? 5 : 10;
  const max = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const H = 180;
  return (
    <div className="viz" onMouseLeave={() => setTip(null)}>
      <div className="cols" style={{ height: H + 28 }}>
        <div className="cols-grid" style={{ height: H }}>
          {ticks.map((t) => (
            <div key={t} className="gl" style={{ bottom: (t / max) * H }}><span><Ltr>{t}</Ltr></span></div>
          ))}
        </div>
        <div className="cols-bars" style={{ height: H }}>
          {trend.map((w, i) => (
            <div key={w.weekStart} className="col-slot">
              <div
                className="col"
                style={{ height: Math.max(w.done ? 3 : 0, (w.done / max) * H) }}
                aria-label={`أسبوع ${fmtDate(w.weekStart)}: ${w.done} منجزة، منها ${w.onTime} في موعدها`}
                onMouseMove={(e) => {
                  const r = (e.currentTarget.closest('.viz') as HTMLElement).getBoundingClientRect();
                  setTip({ x: e.clientX - r.left, y: e.clientY - r.top, body: <>أسبوع <Ltr>{fmtDate(w.weekStart)}</Ltr><br />منجزة: <Ltr>{w.done}</Ltr> — في موعدها: <Ltr>{w.onTime}</Ltr></> });
                }}
              />
              {i === trend.length - 1 && w.done > 0 && <span className="col-val" style={{ bottom: (w.done / max) * H + 4 }}><Ltr>{w.done}</Ltr></span>}
              <span className="col-x">{i === trend.length - 1 ? 'هذا الأسبوع' : <Ltr>{`${Number(w.weekStart.slice(8))}/${Number(w.weekStart.slice(5, 7))}`}</Ltr>}</span>
            </div>
          ))}
        </div>
      </div>
      <Tip tip={tip} />
    </div>
  );
}

function TaskList({ items, empty }: { items: { id: string; title: string; status: string; priority: string; dueDate: string | null; completedAt: string | null; state: string; fileNo: string | null }[]; empty: string }) {
  const navigate = useNavigate();
  if (!items.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="list-plain perf-tasks">
      {items.map((t) => (
        <li key={t.id}>
          <button onClick={() => navigate("/tasks")}>
            <span className="t">{t.title}</span>
            <span className="m">
              {t.state === 'overdue' && <Badge tone="danger" dot>متأخرة</Badge>}
              {t.state === 'late' && <Badge tone="warning" dot>أُنجزت متأخرة</Badge>}
              {t.state === 'onTime' && <Badge tone="success" dot>في موعدها</Badge>}
              {t.state === 'open' && <Badge tone={t.status === 'in_progress' ? 'info' : 'neutral'} dot>{t.status === 'in_progress' ? 'تحت الإجراء' : t.status === 'pending' ? 'لم تُنجز بعد' : TASK_STATUSES[t.status as keyof typeof TASK_STATUSES]?.label}</Badge>}
              {t.priority === 'urgent' || t.priority === 'high' ? <Badge tone={PRIORITIES[t.priority].tone}>{PRIORITIES[t.priority].label}</Badge> : null}
              <span className="help">{t.completedAt ? `أُنجزت ${fmtDate(t.completedAt.slice(0, 10))}` : t.dueDate ? `الموعد ${fmtDate(t.dueDate)}` : 'دون موعد'}{t.fileNo ? ` · ${t.fileNo}` : ''}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PerformancePage() {
  const { isOwner, state } = useSession();
  const [period, setPeriod] = useState<Period>('month');
  const [userId, setUserId] = useState<string | null>(null);
  const q = useApi(() => api('performance.summary', { period, userId }), [period, userId]);
  if (q.loading && !q.data) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} />;
  const d = q.data!;
  const people = d.people as Person[];
  const me = isOwner ? (userId ? people.find((p) => p.userId === userId) : null) : people[0];
  const k = me ?? { ...d.totals, open: people.reduce((a, p) => a + p.open, 0), avgDays: null };
  const selName = me?.name;
  return (
    <div className="stack g3">
      <div className="page-head">
        <div>
          <h1>الأداء الوظيفي</h1>
          <div className="sub">{isOwner ? 'تحليل إنجاز المهام المسندة لأعضاء المكتب' : `أداؤك: ${state?.user?.displayName ?? ''}`} — المنجز خلال الفترة وكل ما لم يُنجز بعد</div>
        </div>
        <div className="row">
          {isOwner && (
            <Select label="العضو" value={userId ?? ''} onChange={(v) => setUserId(v || null)} placeholder="كل الأعضاء" options={people.map((p) => ({ value: p.userId, label: p.name }))} />
          )}
          <Select label="الفترة" value={period} onChange={(v) => setPeriod(v as Period)} options={PERIODS} />
        </div>
      </div>
      <div className="grid c4">
        <Kpi icon={<Award size={18} />} label="نسبة الإنجاز" value={pct(k.completionRate)} note={`${k.done} من ${k.total} مهمة`} />
        <Kpi icon={<CheckCircle2 size={18} />} label="الإنجاز في الموعد" value={pct(k.onTimeRate)} note="من المهام المنجزة" />
        <Kpi icon={<AlertTriangle size={18} />} label="متأخرة لم تُنجز" value={String(k.overdue)} tone={k.overdue ? 'var(--danger-text)' : undefined} note="تجاوزت موعدها" />
        <Kpi icon={<Hourglass size={18} />} label="متبقية" value={String(k.open)} note={me?.avgDays != null ? `متوسط الإنجاز ${me.avgDays} يوم` : 'لم يحن موعدها بعد'} />
      </div>
      {!people.some((p) => p.total) ? (
        <Card><Empty icon={<Timer />} title="لا توجد مهام مسندة في هذه الفترة">أرسل مهمة من «البريد الداخلي» أو أسندها من «المهام» لتظهر هنا.</Empty></Card>
      ) : (
        <div className="grid c2">
          {isOwner && (
            <Card title="توزيع المهام لكل عضو" sub="اضغط على اسم العضو لعرض تفاصيله — النسبة: الإنجاز من الإجمالي">
              <StackedBars people={people.filter((p) => p.total)} selected={userId} onPick={(id) => setUserId(id === userId ? null : id)} />
            </Card>
          )}
          <Card title={`المهام المنجزة أسبوعيًا${selName ? ` — ${selName}` : isOwner ? ' — كل الأعضاء' : ''}`} sub="آخر 8 أسابيع">
            <WeeklyColumns trend={d.trend} />
          </Card>
          {!isOwner && (
            <Card title="توزيع مهامك">
              <StackedBars people={people} />
            </Card>
          )}
        </div>
      )}
      {isOwner && (
        <Card title="جدول الأداء" sub="القيم نفسها المعروضة في الرسم">
          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th>العضو</th><th>الإجمالي</th><th>منجزة في موعدها</th><th>منجزة متأخرة</th><th>متبقية</th><th>متأخرة لم تُنجز</th><th>نسبة الإنجاز</th><th>في الموعد</th><th>متوسط أيام الإنجاز</th></tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.userId} className={userId === p.userId ? 'selected' : ''} onClick={() => setUserId(p.userId === userId ? null : p.userId)} style={{ cursor: 'pointer' }}>
                    <td>{p.name}</td>
                    <td><Ltr>{p.total}</Ltr></td>
                    <td><Ltr>{p.onTime}</Ltr></td>
                    <td><Ltr>{p.late}</Ltr></td>
                    <td><Ltr>{p.open}</Ltr></td>
                    <td style={{ color: p.overdue ? 'var(--danger-text)' : undefined }}><Ltr>{p.overdue}</Ltr></td>
                    <td><Ltr>{pct(p.completionRate)}</Ltr></td>
                    <td><Ltr>{pct(p.onTimeRate)}</Ltr></td>
                    <td><Ltr>{p.avgDays ?? '—'}</Ltr></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {d.detail && (
        <div className="grid c2">
          <Card title={`المتبقي${selName && isOwner ? ` — ${selName}` : ''}`} sub="لم يُنجز بعد، مرتب حسب الموعد">
            <TaskList items={d.detail.remaining} empty="لا توجد مهام متبقية." />
          </Card>
          <Card title={`المنجز${selName && isOwner ? ` — ${selName}` : ''}`} sub="خلال الفترة المختارة">
            <TaskList items={d.detail.completed} empty="لا توجد مهام منجزة في هذه الفترة." />
          </Card>
        </div>
      )}
    </div>
  );
}
