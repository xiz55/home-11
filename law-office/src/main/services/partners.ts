// الشركاء والدخل: نصيب كل شريك من الدخل (دفعات الأتعاب المسجلة + الدخل اليومي من المصادر الأخرى).
// الإعداد (الأسماء والنسب) لصاحب المكتب فقط؛ الاطلاع والإدخال حسب صلاحيات يمنحها صاحب المكتب.
import type { Ctx } from '../context';
import { uuid } from '../context';
import { AppError, notFound } from '../errors';
import { INCOME_SOURCES, type IncomeSource } from '../../shared/constants';
import { requireOwner, requirePerm, requireUser } from './access';
import { readSetting, writeSetting } from './settings';
import { logActivity } from './activity';
import { fmtAmount } from '../../shared/money';

interface PartnerRow {
  id: string;
  name: string;
  share_bp: number;
  sort_order: number;
  active: number;
}

export function listPartners(ctx: Ctx) {
  requireUser(ctx);
  requirePerm(ctx, 'partners.view', 'لا تملك صلاحية الاطلاع على نصيب الشركاء');
  return ctx.db
    .all<PartnerRow>('SELECT * FROM partners WHERE active = 1 ORDER BY sort_order, name')
    .map((p) => ({ id: p.id, name: p.name, sharePct: p.share_bp / 100 }));
}

/** حفظ الشركاء ونسبهم (مجموعها 100%) — لصاحب المكتب فقط */
export function savePartners(ctx: Ctx, input: { partners: { id?: string | null; name: string; sharePct: number }[]; includeFeePayments?: boolean }) {
  requireOwner(ctx);
  const list = input.partners.map((p) => ({ ...p, name: p.name.trim(), bp: Math.round(p.sharePct * 100) }));
  if (!list.length) throw new AppError('VALIDATION', 'أضف شريكًا واحدًا على الأقل');
  if (list.some((p) => !p.name)) throw new AppError('VALIDATION', 'اكتب اسم كل شريك');
  if (list.some((p) => p.bp < 0 || p.bp > 10000)) throw new AppError('VALIDATION', 'النسبة بين 0 و100');
  const sum = list.reduce((a, p) => a + p.bp, 0);
  if (sum !== 10000) throw new AppError('VALIDATION', `مجموع النسب يجب أن يكون 100% (الحالي ${sum / 100}%)`);
  const now = ctx.now().toISOString();
  ctx.db.tx(() => {
    const keep = new Set<string>();
    list.forEach((p, i) => {
      if (p.id && ctx.db.get('SELECT 1 AS x FROM partners WHERE id = ?', [p.id])) {
        ctx.db.run('UPDATE partners SET name = ?, share_bp = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?', [p.name, p.bp, i + 1, now, p.id]);
        keep.add(p.id);
      } else {
        const id = uuid();
        ctx.db.run('INSERT INTO partners (id, name, share_bp, sort_order, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)', [id, p.name, p.bp, i + 1, now, now]);
        keep.add(id);
      }
    });
    for (const r of ctx.db.all<{ id: string }>('SELECT id FROM partners WHERE active = 1')) if (!keep.has(r.id)) ctx.db.run('UPDATE partners SET active = 0, updated_at = ? WHERE id = ?', [now, r.id]);
    if (input.includeFeePayments !== undefined) writeSetting(ctx.db, 'partners.includeFeePayments', input.includeFeePayments, now);
    logActivity(ctx, { action: 'update', entityType: 'partners', summary: `تعديل الشركاء: ${list.map((p) => `${p.name} ${p.bp / 100}%`).join('، ')}` });
  });
  return { ok: true };
}

/** يوزع المبلغ على النسب بدقة الهللة (الباقي لأكبر الكسور) */
function split(total: number, parts: { id: string; bp: number }[]) {
  const raw = parts.map((p) => ({ id: p.id, exact: (total * p.bp) / 10000 }));
  const out = new Map(raw.map((r) => [r.id, Math.floor(r.exact)]));
  let rest = total - [...out.values()].reduce((a, b) => a + b, 0);
  for (const r of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1))) {
    if (rest <= 0) break;
    out.set(r.id, out.get(r.id)! + 1);
    rest--;
  }
  return out;
}

export function partnersSummary(ctx: Ctx, input: { from?: string | null; to?: string | null }) {
  const partners = listPartners(ctx);
  const includeFees = readSetting(ctx.db, 'partners.includeFeePayments');
  const where = (col: string) => `${input.from ? ` AND ${col} >= :from` : ''}${input.to ? ` AND ${col} <= :to` : ''}`;
  const p: Record<string, unknown> = {};
  if (input.from) p.from = input.from;
  if (input.to) p.to = input.to;
  const sources: { key: string; label: string; amount: number; count: number }[] = [];
  if (includeFees) {
    const r = ctx.db.get<{ s: number | null; n: number }>(`SELECT sum(amount) AS s, count(*) AS n FROM payments WHERE voided = 0${where('paid_on')}`, p)!;
    sources.push({ key: 'contracts', label: 'دفعات الأتعاب (من «الأتعاب»)', amount: Number(r.s ?? 0), count: r.n });
  }
  const bySource = new Map(ctx.db.all<{ source: string; s: number; n: number }>(`SELECT source, sum(amount) AS s, count(*) AS n FROM income_entries WHERE 1=1${where('entry_date')} GROUP BY source`, p).map((r) => [r.source, r]));
  for (const [k, v] of Object.entries(INCOME_SOURCES)) {
    const r = bySource.get(k);
    sources.push({ key: k, label: v.label, amount: Number(r?.s ?? 0), count: r?.n ?? 0 });
  }
  const total = sources.reduce((a, s) => a + s.amount, 0);
  const bp = partners.map((x) => ({ id: x.id, bp: Math.round(x.sharePct * 100) }));
  const shares = split(total, bp);
  const perSource = sources.map((s) => ({ ...s, shares: Object.fromEntries(split(s.amount, bp)) }));
  // آخر 12 شهرًا حتى نهاية الفترة (للرسم)
  const end = (input.to ?? new Date(ctx.now().getTime() + 3 * 3600_000).toISOString().slice(0, 10)).slice(0, 7);
  const months = Array.from({ length: 12 }, (_, i) => {
    const [y, m] = end.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 1 - (11 - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  });
  const monthTotals = months.map((m) => {
    const fees = includeFees ? Number(ctx.db.get<{ s: number | null }>("SELECT sum(amount) AS s FROM payments WHERE voided = 0 AND substr(paid_on, 1, 7) = ?", [m])!.s ?? 0) : 0;
    const inc = Number(ctx.db.get<{ s: number | null }>('SELECT sum(amount) AS s FROM income_entries WHERE substr(entry_date, 1, 7) = ?', [m])!.s ?? 0);
    return { month: m, fees, other: inc, total: fees + inc };
  });
  return {
    from: input.from ?? null,
    to: input.to ?? null,
    includeFeePayments: includeFees,
    total,
    sources: perSource,
    partners: partners.map((x) => ({ ...x, amount: shares.get(x.id) ?? 0 })),
    months: monthTotals,
  };
}

// ———— الدخل اليومي ————
const requireIncome = (ctx: Ctx) => {
  requireUser(ctx);
  requirePerm(ctx, 'income.manage', 'لا تملك صلاحية الدخل اليومي');
};

export function listIncome(ctx: Ctx, input: { from?: string | null; to?: string | null }) {
  requireIncome(ctx);
  const p: Record<string, unknown> = {};
  let w = '1=1';
  if (input.from) (w += ' AND i.entry_date >= :from'), (p.from = input.from);
  if (input.to) (w += ' AND i.entry_date <= :to'), (p.to = input.to);
  return ctx.db
    .all<{ id: string; entry_date: string; source: string; amount: number; description: string | null; by_name: string | null; created_at: string }>(
      `SELECT i.*, u.display_name AS by_name FROM income_entries i LEFT JOIN users u ON u.id = i.created_by WHERE ${w} ORDER BY i.entry_date DESC, i.created_at DESC`,
      p,
    )
    .map((r) => ({ id: r.id, date: r.entry_date, source: r.source as IncomeSource, amount: Number(r.amount), description: r.description, byName: r.by_name, createdAt: r.created_at }));
}

export function saveIncome(ctx: Ctx, input: { id?: string | null; date: string; source: IncomeSource; amount: number; description?: string | null }) {
  requireIncome(ctx);
  if (!(input.amount > 0)) throw new AppError('VALIDATION', 'أدخل مبلغًا أكبر من صفر', { amount: 'مطلوب' });
  if (input.source === 'other' && !input.description?.trim()) throw new AppError('VALIDATION', 'اكتب وصف الدخل عند اختيار «أخرى»', { description: 'مطلوب' });
  const now = ctx.now().toISOString();
  const me = ctx.user!.id;
  let id = input.id ?? null;
  ctx.db.tx(() => {
    if (id) {
      if (!ctx.db.get('SELECT 1 AS x FROM income_entries WHERE id = ?', [id])) throw notFound('القيد');
      ctx.db.run('UPDATE income_entries SET entry_date = ?, source = ?, amount = ?, description = ?, updated_by = ?, updated_at = ? WHERE id = ?', [input.date, input.source, input.amount, input.description?.trim() || null, me, now, id]);
    } else {
      id = uuid();
      ctx.db.run('INSERT INTO income_entries (id, entry_date, source, amount, description, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', [id, input.date, input.source, input.amount, input.description?.trim() || null, me, now, me, now]);
    }
    logActivity(ctx, { action: input.id ? 'update' : 'create', entityType: 'income', entityId: id, summary: `${input.id ? 'تعديل' : 'تسجيل'} دخل: ${INCOME_SOURCES[input.source].label} ${fmtAmount(input.amount)}` });
  });
  return { id: id! };
}

export function deleteIncome(ctx: Ctx, input: { id: string }) {
  requireIncome(ctx);
  const r = ctx.db.get<{ source: string; amount: number }>('SELECT source, amount FROM income_entries WHERE id = ?', [input.id]);
  if (!r) throw notFound('القيد');
  ctx.db.tx(() => {
    ctx.db.run('DELETE FROM income_entries WHERE id = ?', [input.id]);
    logActivity(ctx, { action: 'delete', entityType: 'income', entityId: input.id, summary: `حذف دخل: ${INCOME_SOURCES[r.source as IncomeSource]?.label ?? r.source} ${fmtAmount(Number(r.amount))}` });
  });
  return { ok: true };
}
