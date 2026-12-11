// الأداء الوظيفي الشهري: يُقيَّم كل شهر بالمهام التي تنتهي مهلتها فيه (أو أُنشئت فيه إن لم تكن لها مهلة).
// المنجزة قبل آخر مهلة (التاريخ والوقت) = في موعدها؛ بعدها = متأخرة؛ لم تُنجز وانقضت المهلة = متأخرة لم تُنجز.
// صاحب المكتب يرى الجميع ويختار أي شهر؛ كل موظف يرى أداءه فقط.
import type { Ctx } from '../context';
import { forbidden } from '../errors';
import { riyadhToUtcIso, todayRiyadh, utcIsoToRiyadh } from '../../shared/dates';
import { isOwner, requireUser } from './access';

interface TaskRow {
  id: string;
  title: string;
  assignee_user_id: string;
  status: string;
  priority: string;
  due_date: string | null;
  due_time: string | null;
  completed_at: string | null;
  created_at: string;
  case_id: string | null;
  file_no: string | null;
}
type State = 'onTime' | 'late' | 'open' | 'overdue';

/** آخر مهلة كلحظة UTC (دون وقت = نهاية اليوم بتوقيت الرياض) */
export const deadlineOf = (t: { due_date: string | null; due_time: string | null }) => (t.due_date ? riyadhToUtcIso(t.due_date, t.due_time ?? '23:59') : null);

function classify(t: TaskRow, nowIso: string): State {
  const dl = deadlineOf(t);
  if (t.status === 'done') return !dl || (t.completed_at ?? '') <= dl ? 'onTime' : 'late';
  return dl && nowIso > dl ? 'overdue' : 'open';
}
const monthOf = (t: TaskRow) => (t.due_date ?? utcIsoToRiyadh(t.created_at).date).slice(0, 7);
const prevMonth = (m: string, k: number) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 - k, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

function tally(list: TaskRow[], nowIso: string) {
  const c = { onTime: 0, late: 0, open: 0, overdue: 0 };
  let days = 0;
  let n = 0;
  for (const t of list) {
    c[classify(t, nowIso)]++;
    if (t.status === 'done' && t.completed_at) {
      n++;
      days += Math.max(0, (Date.parse(t.completed_at) - Date.parse(t.created_at)) / 86_400_000);
    }
  }
  const total = list.length;
  const done = c.onTime + c.late;
  return {
    total,
    done,
    ...c,
    completionRate: total ? Math.round((done / total) * 100) : null,
    onTimeRate: done ? Math.round((c.onTime / done) * 100) : null,
    avgDays: n ? Math.round((days / n) * 10) / 10 : null,
  };
}

export function performanceSummary(ctx: Ctx, input: { month?: string | null; userId?: string | null }) {
  const u = requireUser(ctx);
  const owner = isOwner(ctx);
  if (input.userId && !owner && input.userId !== u.id) throw forbidden('الأداء الوظيفي لغيرك متاح لصاحب المكتب فقط');
  const nowIso = ctx.now().toISOString();
  const current = todayRiyadh(ctx.now()).slice(0, 7);
  const month = input.month ?? current;
  const users = owner
    ? ctx.db.all<{ id: string; display_name: string; role: string }>('SELECT id, display_name, role FROM users WHERE active = 1 ORDER BY role DESC, display_name')
    : [{ id: u.id, display_name: u.displayName, role: u.role }];
  const ids = users.map((x) => x.id);
  const rows = ctx.db.all<TaskRow>(
    `SELECT t.id, t.title, t.assignee_user_id, t.status, t.priority, t.due_date, t.due_time, t.completed_at, t.created_at, t.case_id, c.file_no
     FROM tasks t LEFT JOIN cases c ON c.id = t.case_id WHERE t.assignee_user_id IN (${ids.map(() => '?').join(',')})`,
    ids,
  );
  const inMonth = rows.filter((t) => monthOf(t) === month);
  const people = users.map((p) => ({ userId: p.id, name: p.display_name, role: p.role, ...tally(inMonth.filter((t) => t.assignee_user_id === p.id), nowIso) }));
  const sel = input.userId ?? (owner ? null : u.id);
  const scope = (l: TaskRow[]) => (sel ? l.filter((t) => t.assignee_user_id === sel) : l);
  // آخر 12 شهرًا حتى الشهر المختار
  const trend = Array.from({ length: 12 }, (_, i) => prevMonth(month, 11 - i)).map((m) => ({ month: m, ...tally(scope(rows.filter((t) => monthOf(t) === m)), nowIso) }));
  // الأشهر المتاحة للاختيار: من أقدم مهمة حتى الشهر الحالي (آخر 5 سنوات على الأكثر)
  const oldest = rows.reduce((a, t) => (monthOf(t) < a ? monthOf(t) : a), current);
  const months: string[] = [];
  for (let i = 0; i < 60; i++) {
    const m = prevMonth(current, i);
    months.push(m);
    if (m <= oldest) break;
  }
  const view = (t: TaskRow) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, dueDate: t.due_date, dueTime: t.due_time, deadline: deadlineOf(t), completedAt: t.completed_at, state: classify(t, nowIso), caseId: t.case_id, fileNo: t.file_no });
  const mine = scope(inMonth);
  const byDeadline = (a: TaskRow, b: TaskRow) => (deadlineOf(a) ?? '9').localeCompare(deadlineOf(b) ?? '9');
  return {
    month,
    currentMonth: current,
    months,
    isOwner: owner,
    totals: tally(mine, nowIso),
    people,
    trend,
    detail: sel
      ? {
          userId: sel,
          remaining: mine.filter((t) => t.status !== 'done').sort(byDeadline).map(view),
          completed: mine.filter((t) => t.status === 'done').sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? '')).map(view),
        }
      : null,
  };
}
