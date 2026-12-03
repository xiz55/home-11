// واجهة «وكيل واتساب» على خادم المكتب: الوكيل (برنامج مستقل على جهاز المكتب) يطلب أوامر البرنامج نفسها
// نيابةً عن العضو الذي راسله، فيُنفَّذ كل طلب بصلاحيات حساب ذلك العضو في البرنامج ويُسجَّل باسمه في سجل الأنشطة.
// - المفتاح يصدره صاحب المكتب، ويُحفظ مجزأً؛ رقم واتساب كل عضو يربطه صاحب المكتب بحسابه.
// - لا أوامر حذف؛ والتعديلات المهمة يشترط الوكيل لها تأكيدًا صريحًا من أحد الأعضاء قبل إرسالها.
// - في القروب تُحذف الحقول المالية من الردود.
import type { AppCore, ApiResult } from '../main/core';
import type { HubStore } from './store';

export const AGENT_CHANNELS = new Set([
  'tasks.list',
  'tasks.create',
  'tasks.update',
  'tasks.setStatus',
  'consultations.list',
  'consultations.get',
  'consultations.create',
  'meetings.list',
  'meetings.get',
  'meetings.create',
  'calendar.events',
  'cases.list',
  'cases.get',
  'clients.list',
  'clients.get',
  'users.assignable',
  'agent.patchConsultation',
  'agent.patchMeeting',
]);

const FIN_KEY = /^(fee[A-Za-z]*|feeAmount|amount|[a-z]*Amount|paid|isPaid|finance|balance|remaining|payStatus|due|agreed|totals?)$/;

/** يحذف الحقول المالية من الرد (للقروب). */
export function stripFinance(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripFinance);
  if (v && typeof v === 'object' && !(v instanceof Uint8Array)) {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (!FIN_KEY.test(k)) out[k] = stripFinance(x);
    return out;
  }
  return v;
}

/** يوحّد رقم الجوال: أرقام فقط بالصيغة الدولية (05xxxxxxxx ← 9665xxxxxxxx). */
export function normalizePhone(p: string): string {
  let d = String(p).replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('05') && d.length === 10) d = '966' + d.slice(1);
  if (d.startsWith('5') && d.length === 9) d = '966' + d;
  return d;
}

export function ensureAgentSchema(core: AppCore) {
  core.db.exec('CREATE TABLE IF NOT EXISTS hub_user_whatsapp (user_id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE)');
}

export function agentMembers(core: AppCore) {
  ensureAgentSchema(core);
  return core.db.all<{ userId: string; name: string; role: string; phone: string }>(
    'SELECT u.id AS userId, u.display_name AS name, u.role, w.phone FROM hub_user_whatsapp w JOIN users u ON u.id = w.user_id WHERE u.active = 1 ORDER BY u.role DESC, u.display_name',
  );
}

function userByPhone(core: AppCore, phone: string) {
  ensureAgentSchema(core);
  return core.db.get<{ id: string }>('SELECT u.id FROM hub_user_whatsapp w JOIN users u ON u.id = w.user_id WHERE w.phone = ? AND u.active = 1', [normalizePhone(phone)]);
}

async function patchConsultation(core: AppCore, key: string, p: Record<string, unknown>): Promise<ApiResult> {
  const g = await core.dispatch(key, 'consultations.get', { id: p.id });
  if (!g.ok) return g;
  const c = (g.data as { consultation?: Record<string, any> }).consultation ?? (g.data as Record<string, any>);
  const ch = (p.changes ?? {}) as Record<string, unknown>;
  const fin = c.finance as { mode?: string; due?: number } | undefined;
  const body = {
    clientId: c.clientId ?? null,
    newContact: null,
    caseId: c.caseId ?? null,
    title: c.title,
    category: c.category ?? null,
    description: c.description ?? null,
    questions: c.questions ?? null,
    method: c.method,
    date: c.date,
    time: c.time,
    durationMin: c.durationMin,
    location: c.location ?? null,
    meetingLink: c.meetingLink ?? null,
    responsibleUserId: c.responsibleUserId ?? null,
    feeMode: fin?.mode ?? 'unset',
    feeAmount: fin?.mode === 'paid' ? fin.due ?? null : null,
    status: c.status,
    statusReason: c.statusReason ?? null,
    writtenRequired: c.writtenRequired ?? true,
    internalNotes: c.internalNotes ?? null,
    confirmConflicts: true,
    ...pick(ch, ['title', 'method', 'date', 'time', 'durationMin', 'location', 'meetingLink', 'responsibleUserId', 'status', 'statusReason', 'description']),
    id: p.id,
    changeReason: String(p.changeReason ?? 'تعديل بطلب عبر وكيل واتساب'),
  };
  return core.dispatch(key, 'consultations.update', body);
}

async function patchMeeting(core: AppCore, key: string, p: Record<string, unknown>): Promise<ApiResult> {
  const g = await core.dispatch(key, 'meetings.get', { id: p.id });
  if (!g.ok) return g;
  const m = (g.data as { meeting?: Record<string, any> }).meeting ?? (g.data as Record<string, any>);
  const ch = (p.changes ?? {}) as Record<string, unknown>;
  const body = {
    clientId: m.clientId ?? null,
    newContact: null,
    title: m.title,
    purpose: m.purpose ?? null,
    caseId: m.caseId ?? null,
    consultationId: m.consultationId ?? null,
    participants: m.participants ?? [],
    responsibleUserId: m.responsibleUserId ?? null,
    method: m.method,
    date: m.date,
    startTime: m.startTime,
    endTime: m.endTime,
    location: m.location ?? null,
    meetingLink: m.meetingLink ?? null,
    agenda: m.agenda ?? null,
    status: m.status,
    statusReason: m.statusReason ?? null,
    minutes: m.minutes ?? null,
    feeAmount: m.feeAmount ?? null,
    confirmConflicts: true,
    ...pick(ch, ['title', 'purpose', 'method', 'date', 'startTime', 'endTime', 'location', 'meetingLink', 'responsibleUserId', 'status', 'statusReason', 'agenda']),
    id: p.id,
    changeReason: String(p.changeReason ?? 'تعديل بطلب عبر وكيل واتساب'),
  };
  return core.dispatch(key, 'meetings.update', body);
}

function pick(o: Record<string, unknown>, keys: string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

/** ينفّذ أمرًا بصلاحيات العضو صاحب الرقم. */
export async function agentCall(core: AppCore, input: { phone: string; channel: string; payload: unknown; context: 'group' | 'dm' }, now: Date): Promise<ApiResult> {
  if (!AGENT_CHANNELS.has(input.channel)) return { ok: false, error: { code: 'FORBIDDEN', message: 'هذا الأمر غير متاح للوكيل' } };
  const u = userByPhone(core, input.phone);
  if (!u) return { ok: false, error: { code: 'FORBIDDEN', message: 'هذا الرقم غير مربوط بحساب في البرنامج' } };
  const key = `agent-${u.id}`;
  // جلسة قصيرة بصلاحيات العضو نفسه (لا تُقفل بالخمول لأن كل طلب يبدؤها من جديد)
  core.sessions.set(key, { userId: u.id, lastActivity: now.getTime(), locked: false, dirty: false });
  const payload = (input.payload ?? {}) as Record<string, unknown>;
  let r: ApiResult;
  if (input.channel === 'agent.patchConsultation') r = await patchConsultation(core, key, payload);
  else if (input.channel === 'agent.patchMeeting') r = await patchMeeting(core, key, payload);
  else r = await core.dispatch(key, input.channel, payload);
  core.sessions.delete(key);
  if (input.context === 'group' && r.ok) return { ok: true, data: stripFinance(r.data) };
  return r;
}

/** أحداث جديدة منذ آخر قراءة: مهام أُضيفت (للتبليغ في القروب). since=-1 ← يعيد آخر رقم فقط. */
export function agentChanges(core: AppCore, store: HubStore, since: number) {
  store.stamp();
  const db = core.db;
  const max = Number(db.get<{ value: string | null }>("SELECT value FROM hub_state WHERE key = 'seq'")?.value ?? '0');
  if (since < 0) return { maxSeq: max, events: [] };
  const rows = db.all<{ tbl: string; data: string; version: number; deleted: number; seq: number }>(
    "SELECT tbl, data, version, deleted, seq FROM hub_records WHERE seq > ? AND tbl = 'tasks' AND version = 1 AND deleted = 0 ORDER BY seq LIMIT 200",
    [since],
  );
  const name = (id: unknown) => (id ? db.get<{ n: string }>('SELECT display_name AS n FROM users WHERE id = ?', [id])?.n ?? null : null);
  const caseTitle = (id: unknown) => (id ? db.get<{ t: string; f: string | null }>('SELECT title AS t, file_no AS f FROM cases WHERE id = ?', [id]) ?? null : null);
  const events = rows.map((r) => {
    const d = JSON.parse(r.data) as Record<string, unknown>;
    const c = caseTitle(d.case_id);
    return {
      type: 'task_created' as const,
      id: String(d.id),
      title: String(d.title ?? ''),
      dueDate: (d.due_date as string) ?? null,
      dueTime: (d.due_time as string) ?? null,
      assigneeUserId: (d.assignee_user_id as string) ?? null,
      assigneeName: name(d.assignee_user_id),
      createdBy: name(d.created_by),
      caseTitle: c?.t ?? null,
      fileNo: c?.f ?? null,
    };
  });
  return { maxSeq: max, events };
}
