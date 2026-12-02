// الأداء الوظيفي: تحليل إنجاز المهام لكل عضو مع رسوم بيانية — صاحب المكتب يرى الجميع، والموظف يرى أداءه فقط.
import { useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Award, CheckCircle2, AlertTriangle, Hourglass, Timer } from 'lucide-react';
import { Badge, Card, Empty, ErrorBox, Loading, Select, Ltr } from '../components/ui';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { useSession } from '../lib/session';
import { fmtDate, fmtDateTime, monthName } from '../../shared/dates';
import { When } from '../lib/display';
import { PRIORITIES, TASK_STATUSES } from '../../shared/constants';

const monthLabel = (m: string) => `${monthName(Number(m.slice(5, 7)))} ${m.slice(0, 4)}`;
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

/** أعمدة شهرية مكدّسة: توزيع مهام كل شهر (آخر 12 شهرًا) */
function MonthlyColumns({ trend, current, onPick }: { trend: { month: string; total: number; onTime: number; late: number; open: number; overdue: number; completionRate: number | null }[]; current: string; onPick: (m: string) => void }) {
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const top = Math.max(4, ...trend.map((t) => t.total));
  const step = top <= 5 ? 1 : top <= 10 ? 2 : top <= 25 ? 5 : top <= 50 ? 10 : 20;
  const max = Math.ceil(top / step) * step;
  const ticks = Array.from({ length: max / step + 1 }, (_, i) => i * step);
  const H = 190;
  return (
    <div className="viz" onMouseLeave={() => setTip(null)}>
      <div className="viz-legend" aria-hidden>
        {SEGS.map((s) => (
          <span key={s.key}><i style={{ background: s.color }} /> {s.label}</span>
        ))}
      </div>
      <div className="cols" style={{ height: H + 28 }}>
        <div className="cols-grid" style={{ height: H }}>
          {ticks.map((t) => (
            <div key={t} className="gl" style={{ bottom: (t / max) * H }}><span><Ltr>{t}</Ltr></span></div>
          ))}
        </div>
        <div className="cols-bars" style={{ height: H }}>
          {trend.map((m) => (
            <button
              key={m.month}
              className={`col-slot ${m.month === current ? 'sel' : ''}`}
              onClick={() => onPick(m.month)}
              aria-label={`${monthLabel(m.month)}: ${m.total} مهمة، في موعدها ${m.onTime}، متأخرة ${m.late}، متبقية ${m.open}، متأخرة لم تُنجز ${m.overdue}`}
              onMouseMove={(e) => {
                const r = (e.currentTarget.closest('.viz') as HTMLElement).getBoundingClientRect();
                setTip({
                  x: e.clientX - r.left,
                  y: e.clientY - r.top,
                  body: (
                    <>
                      <b>{monthLabel(m.month)}</b> — الإنجاز <Ltr>{pct(m.completionRate)}</Ltr>
                      {SEGS.map((s) => (m[s.key] ? <div key={s.key}>{s.label}: <Ltr>{m[s.key]}</Ltr></div> : null))}
                    </>
                  ),
                });
              }}
            >
              <span className="col-stack" style={{ height: (m.total / max) * H }}>
                {[...SEGS].reverse().map((s) => (m[s.key] ? <span key={s.key} style={{ flexGrow: m[s.key], background: s.color }} /> : null))}
              </span>
              <span className="col-x"><Ltr>{`${Number(m.month.slice(5, 7))}/${m.month.slice(2, 4)}`}</Ltr></span>
            </button>
          ))}
        </div>
      </div>
      <Tip tip={tip} />
    </div>
  );
}

function TaskList({ items, empty }: { items: { id: string; title: string; status: string; priority: string; dueDate: string | null; deadline: string | null; completedAt: string | null; state: string; fileNo: string | null }[]; empty: string }) {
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
              <span className="help">{t.deadline ? <>آخر مهلة <When at={t.deadline} /></> : 'دون مهلة'}{t.completedAt ? ` · أُنجزت ${fmtDateTime(t.completedAt)}` : ''}{t.fileNo ? ` · ${t.fileNo}` : ''}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function PerformancePage() {
  const { isOwner, state } = useSession();
  const [month, setMonth] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const q = useApi(() => api('performance.summary', { month, userId }), [month, userId]);
  if (q.loading && !q.data) return <Loading />;
  if (q.error) return <ErrorBox error={q.error} onRetry={q.reload} />;
  const d = q.data!;
  const people = d.people as Person[];
  const me = isOwner ? (userId ? people.find((p) => p.userId === userId) : null) : people[0];
  const k = me ?? d.totals;
  const mLabel = monthLabel(d.month) + (d.month === d.currentMonth ? ' (الشهر الحالي)' : '');
  const selName = me?.name;
  return (
    <div className="stack g3">
      <div className="page-head">
        <div>
          <h1>الأداء الوظيفي</h1>
          <div className="sub">{isOwner ? 'تحليل إنجاز المهام المسندة لأعضاء المكتب' : `أداؤك: ${state?.user?.displayName ?? ''}`} — {mLabel}. يُقيَّم كل شهر بالمهام التي تنتهي مهلتها فيه</div>
        </div>
        <div className="row">
          {isOwner && (
            <Select label="العضو" value={userId ?? ''} onChange={(v) => setUserId(v || null)} placeholder="كل الأعضاء" options={people.map((p) => ({ value: p.userId, label: p.name }))} />
          )}
          <Select label="الشهر" value={d.month} onChange={(v) => setMonth(v)} options={d.months.map((m) => ({ value: m, label: monthLabel(m) + (m === d.currentMonth ? ' — الحالي' : '') }))} />
        </div>
      </div>
      <div className="grid c4">
        <Kpi icon={<Award size={18} />} label="نسبة الإنجاز" value={pct(k.completionRate)} note={`${k.done} من ${k.total} مهمة`} />
        <Kpi icon={<CheckCircle2 size={18} />} label="الإنجاز في الموعد" value={pct(k.onTimeRate)} note="من المهام المنجزة" />
        <Kpi icon={<AlertTriangle size={18} />} label="متأخرة لم تُنجز" value={String(k.overdue)} tone={k.overdue ? 'var(--danger-text)' : undefined} note="تجاوزت موعدها" />
        <Kpi icon={<Hourglass size={18} />} label="متبقية" value={String(k.open)} note={k.avgDays != null ? `لم تنتهِ مهلتها — متوسط الإنجاز ${k.avgDays} يوم` : 'لم تنتهِ مهلتها بعد'} />
      </div>
      {!people.some((p) => p.total) ? (
        <Card><Empty icon={<Timer />} title={`لا توجد مهام تنتهي مهلتها في ${monthLabel(d.month)}`}>أرسل مهمة من «البريد الداخلي» أو أسندها من «المهام» لتظهر هنا.</Empty></Card>
      ) : (
        <div className="grid c2">
          {isOwner && (
            <Card title="توزيع المهام لكل عضو" sub="اضغط على اسم العضو لعرض تفاصيله — النسبة: الإنجاز من الإجمالي">
              <StackedBars people={people.filter((p) => p.total)} selected={userId} onPick={(id) => setUserId(id === userId ? null : id)} />
            </Card>
          )}
          <Card title={`الأداء الشهري${selName ? ` — ${selName}` : isOwner ? ' — كل الأعضاء' : ''}`} sub="آخر 12 شهرًا — اضغط على الشهر لعرضه">
            <MonthlyColumns trend={d.trend} current={d.month} onPick={(m) => setMonth(m)} />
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
          <Card title={`المتبقي${selName && isOwner ? ` — ${selName}` : ''}`} sub="لم يُنجز بعد، مرتب حسب آخر مهلة">
            <TaskList items={d.detail.remaining} empty="لا توجد مهام متبقية." />
          </Card>
          <Card title={`المنجز${selName && isOwner ? ` — ${selName}` : ''}`} sub={mLabel}>
            <TaskList items={d.detail.completed} empty="لا توجد مهام منجزة في هذه الفترة." />
          </Card>
        </div>
      )}
    </div>
  );
}
