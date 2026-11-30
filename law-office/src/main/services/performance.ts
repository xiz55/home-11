// الأداء الوظيفي: تحليل إنجاز المهام المسندة لكل عضو (المنجز في موعده، المتأخر، المتبقي) واتجاهه الأسبوعي.
// صاحب المكتب يرى الجميع؛ كل موظف يرى أداءه فقط.
import type { Ctx } from '../context';
import { forbidden } from '../errors';
import { addDays, todayRiyadh, utcIsoToRiyadh, weekdayOf } from '../../shared/dates';
import { isOwner, requireUser } from './access';

export type Period = 'week' | 'month' | 'quarter' | 'year' | 'all';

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

function periodStart(today: string, p: Period): string | null {
  if (p === 'all') return null;
  if (p === 'week') return addDays(today, -weekdayOf(today)); // من الأحد
  const [y, m] = today.split('-').map(Number);
  if (p === 'month') return `${y}-${String(m).padStart(2, '0')}-01`;
  if (p === 'quarter') return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
  return `${y}-01-01`;
}

const dayOf = (iso: string | null) => (iso ? utcIsoToRiyadh(iso).date : null);

function classify(t: TaskRow, today: string) {
  const done = t.status === 'done';
  const doneOn = dayOf(t.completed_at);
  if (done) return !t.due_date || (doneOn && doneOn <= t.due_date) ? 'onTime' : 'late';
  if (t.due_date && t.due_date < today) return 'overdue';
  return 'open';
}

export function performanceSummary(ctx: Ctx, input: { period: Period; userId?: string | null }) {
  const u = requireUser(ctx);
  const owner = isOwner(ctx);
  if (input.userId && !owner && input.userId !== u.id) throw forbidden('الأداء الوظيفي لغيرك متاح لصاحب المكتب فقط');
  const today = todayRiyadh(ctx.now());
  const from = periodStart(today, input.period);
  const users = owner
    ? ctx.db.all<{ id: string; display_name: string; role: string }>('SELECT id, display_name, role FROM users WHERE active = 1 ORDER BY role DESC, display_name')
    : [{ id: u.id, display_name: u.displayName, role: u.role }];
  const ids = users.map((x) => x.id);
  const rows = ctx.db.all<TaskRow>(
    `SELECT t.id, t.title, t.assignee_user_id, t.status, t.priority, t.due_date, t.due_time, t.completed_at, t.created_at, t.case_id, c.file_no
     FROM tasks t LEFT JOIN cases c ON c.id = t.case_id WHERE t.assignee_user_id IN (${ids.map(() => '?').join(',')})`,
    ids,
  );
  // الفترة: ما أُنجز خلالها، وكل ما لم يُنجز بعد (المتبقي والمتأخر لا يسقطان بمرور الفترة)
  const inPeriod = (t: TaskRow) => t.status !== 'done' || !from || (dayOf(t.completed_at) ?? dayOf(t.created_at)!) >= from;
  const scoped = rows.filter(inPeriod);
  const people = users.map((p) => {
    const mine = scoped.filter((t) => t.assignee_user_id === p.id);
    const c = { onTime: 0, late: 0, open: 0, overdue: 0 };
    let days = 0;
    let doneN = 0;
    for (const t of mine) {
      c[classify(t, today)]++;
      if (t.status === 'done' && t.completed_at) {
        doneN++;
        days += Math.max(0, (Date.parse(t.completed_at) - Date.parse(t.created_at)) / 86_400_000);
      }
    }
    const total = mine.length;
    const done = c.onTime + c.late;
    return {
      userId: p.id,
      name: p.display_name,
      role: p.role,
      total,
      done,
      onTime: c.onTime,
      late: c.late,
      open: c.open,
      overdue: c.overdue,
      completionRate: total ? Math.round((done / total) * 100) : null,
      onTimeRate: done ? Math.round((c.onTime / done) * 100) : null,
      avgDays: doneN ? Math.round((days / doneN) * 10) / 10 : null,
    };
  });
  // الاتجاه: المهام المنجزة أسبوعيًا (آخر 8 أسابيع، من الأحد)
  const sel = input.userId ?? (owner ? null : u.id);
  const weekStart = addDays(today, -weekdayOf(today));
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(weekStart, -7 * (7 - i)));
  const trend = weeks.map((w) => {
    const end = addDays(w, 6);
    const list = rows.filter((t) => (!sel || t.assignee_user_id === sel) && t.status === 'done' && t.completed_at);
    const inW = list.filter((t) => {
      const d = dayOf(t.completed_at)!;
      return d >= w && d <= end;
    });
    return { weekStart: w, done: inW.length, onTime: inW.filter((t) => classify(t, today) === 'onTime').length };
  });
  const detailUser = sel;
  const view = (t: TaskRow) => ({ id: t.id, title: t.title, status: t.status, priority: t.priority, dueDate: t.due_date, dueTime: t.due_time, completedAt: t.completed_at, state: classify(t, today), caseId: t.case_id, fileNo: t.file_no });
  const detail = detailUser
    ? {
        userId: detailUser,
        remaining: rows
          .filter((t) => t.assignee_user_id === detailUser && t.status !== 'done')
          .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
          .map(view),
        completed: scoped
          .filter((t) => t.assignee_user_id === detailUser && t.status === 'done')
          .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
          .slice(0, 50)
          .map(view),
      }
    : null;
  const tot = people.reduce((a, p) => ({ total: a.total + p.total, done: a.done + p.done, onTime: a.onTime + p.onTime, overdue: a.overdue + p.overdue }), { total: 0, done: 0, onTime: 0, overdue: 0 });
  return {
    period: input.period,
    from,
    to: today,
    isOwner: owner,
    totals: { ...tot, completionRate: tot.total ? Math.round((tot.done / tot.total) * 100) : null, onTimeRate: tot.done ? Math.round((tot.onTime / tot.done) * 100) : null },
    people,
    trend,
    detail,
  };
}
