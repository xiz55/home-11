// البريد الداخلي: رسائل بين مستخدمي البرنامج (مستخدم أو أكثر أو «الجميع»)، مع الردود والأرشفة وعدد غير المقروء.
// كل مستخدم يرى ما أرسله وما وصله فقط — حتى صاحب المكتب لا يقرأ رسائل غيره.
import type { Ctx } from '../context';
import { uuid } from '../context';
import { AppError, notFound } from '../errors';
import { canAccessCase, requireCase, requireUser } from './access';

type Box = 'inbox' | 'sent' | 'archive';

interface Row {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_name: string | null;
  subject: string;
  body: string;
  to_all: number;
  case_id: string | null;
  created_at: string;
  read_at?: string | null;
}

function recipientsOf(ctx: Ctx, ids: string[]) {
  const out = new Map<string, { id: string; name: string; readAt: string | null }[]>();
  if (!ids.length) return out;
  const rows = ctx.db.all<{ message_id: string; user_id: string; display_name: string; read_at: string | null }>(
    `SELECT r.message_id, r.user_id, u.display_name, r.read_at FROM message_recipients r JOIN users u ON u.id = r.user_id
     WHERE r.message_id IN (${ids.map(() => '?').join(',')}) ORDER BY u.display_name`,
    ids,
  );
  for (const r of rows) {
    const l = out.get(r.message_id) ?? [];
    l.push({ id: r.user_id, name: r.display_name, readAt: r.read_at });
    out.set(r.message_id, l);
  }
  return out;
}

function caseLabel(ctx: Ctx, caseId: string | null) {
  // يُعرض رابط القضية لمن يملك الوصول إليها فقط
  if (!caseId || !canAccessCase(ctx, caseId)) return null;
  const c = ctx.db.get<{ file_no: string; title: string }>('SELECT file_no, title FROM cases WHERE id = ?', [caseId]);
  return c ? { id: caseId, fileNo: c.file_no, title: c.title } : null;
}

const preview = (t: string) => t.replace(/\s+/g, ' ').trim().slice(0, 140);

export function listMessages(ctx: Ctx, input: { box: Box; query?: string | null }) {
  const me = requireUser(ctx).id;
  const q = input.query?.trim() ? `%${input.query.trim()}%` : null;
  const qSql = q ? ' AND (m.subject LIKE :q OR m.body LIKE :q OR su.display_name LIKE :q)' : '';
  const params: Record<string, unknown> = q ? { me, q } : { me };
  let rows: Row[];
  if (input.box === 'sent') {
    rows = ctx.db.all<Row>(
      `SELECT m.*, su.display_name AS sender_name FROM messages m LEFT JOIN users su ON su.id = m.sender_id
       WHERE m.sender_id = :me${qSql} ORDER BY m.created_at DESC LIMIT 300`,
      params,
    );
  } else {
    const arch = input.box === 'archive' ? 'r.archived_at IS NOT NULL' : 'r.archived_at IS NULL';
    rows = ctx.db.all<Row>(
      `SELECT m.*, su.display_name AS sender_name, r.read_at FROM message_recipients r JOIN messages m ON m.id = r.message_id
       LEFT JOIN users su ON su.id = m.sender_id WHERE r.user_id = :me AND ${arch}${qSql} ORDER BY m.created_at DESC LIMIT 300`,
      params,
    );
  }
  const rc = recipientsOf(ctx, rows.map((r) => r.id));
  return rows.map((r) => ({
    id: r.id,
    threadId: r.thread_id,
    subject: r.subject,
    preview: preview(r.body),
    senderId: r.sender_id,
    senderName: r.sender_name ?? '—',
    toAll: !!r.to_all,
    recipients: (rc.get(r.id) ?? []).map((x) => ({ id: x.id, name: x.name, read: !!x.readAt })),
    unread: input.box !== 'sent' && !r.read_at,
    createdAt: r.created_at,
  }));
}

/** يفتح رسالة ويعرض سلسلتها (ما يخص المستخدم منها فقط)، ويعلّمها مقروءة. */
export function openMessage(ctx: Ctx, input: { id: string }) {
  const me = requireUser(ctx).id;
  const mine = (id: string) =>
    !!ctx.db.get('SELECT 1 FROM messages m WHERE m.id = ? AND (m.sender_id = ? OR EXISTS (SELECT 1 FROM message_recipients r WHERE r.message_id = m.id AND r.user_id = ?))', [id, me, me]);
  if (!mine(input.id)) throw notFound('الرسالة');
  const root = ctx.db.get<{ thread_id: string }>('SELECT thread_id FROM messages WHERE id = ?', [input.id])!.thread_id;
  const rows = ctx.db.all<Row>(
    `SELECT m.*, su.display_name AS sender_name FROM messages m LEFT JOIN users su ON su.id = m.sender_id
     WHERE m.thread_id = ? AND (m.sender_id = ? OR EXISTS (SELECT 1 FROM message_recipients r WHERE r.message_id = m.id AND r.user_id = ?))
     ORDER BY m.created_at`,
    [root, me, me],
  );
  const now = ctx.now().toISOString();
  ctx.db.run(
    `UPDATE message_recipients SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND message_id IN (SELECT id FROM messages WHERE thread_id = ?)`,
    [now, me, root],
  );
  const rc = recipientsOf(ctx, rows.map((r) => r.id));
  const archived = !!ctx.db.get(
    `SELECT 1 FROM message_recipients WHERE message_id = ? AND user_id = ? AND archived_at IS NOT NULL`,
    [input.id, me],
  );
  return {
    id: input.id,
    threadId: root,
    subject: rows[0]?.subject ?? '',
    archived,
    messages: rows.map((r) => ({
      id: r.id,
      senderId: r.sender_id,
      senderName: r.sender_name ?? '—',
      mine: r.sender_id === me,
      body: r.body,
      toAll: !!r.to_all,
      recipients: (rc.get(r.id) ?? []).map((x) => ({ id: x.id, name: x.name, readAt: x.readAt })),
      case: caseLabel(ctx, r.case_id),
      createdAt: r.created_at,
    })),
  };
}

export function sendMessage(ctx: Ctx, input: { recipientIds: string[]; toAll: boolean; subject: string; body: string; caseId?: string | null; replyTo?: string | null }) {
  const me = requireUser(ctx).id;
  const active = ctx.db.all<{ id: string }>('SELECT id FROM users WHERE active = 1 AND id <> ?', [me]).map((r) => r.id);
  let to: string[];
  if (input.toAll) to = active;
  else {
    to = [...new Set(input.recipientIds)].filter((x) => x !== me);
    const bad = to.filter((x) => !active.includes(x));
    if (bad.length) throw new AppError('VALIDATION', 'أحد المستلمين غير موجود أو موقوف', { recipientIds: 'اختيار غير صالح' });
  }
  if (!to.length) throw new AppError('VALIDATION', input.toAll ? 'لا يوجد مستخدمون آخرون في البرنامج' : 'اختر مستلمًا واحدًا على الأقل', { recipientIds: 'مطلوب' });
  if (input.caseId) requireCase(ctx, input.caseId);
  let thread: string | null = null;
  let subject = input.subject.trim();
  if (input.replyTo) {
    const p = ctx.db.get<{ thread_id: string; subject: string }>(
      'SELECT thread_id, subject FROM messages m WHERE m.id = ? AND (m.sender_id = ? OR EXISTS (SELECT 1 FROM message_recipients r WHERE r.message_id = m.id AND r.user_id = ?))',
      [input.replyTo, me, me],
    );
    if (!p) throw notFound('الرسالة');
    thread = p.thread_id;
    if (!subject) subject = /^رد:/.test(p.subject) ? p.subject : `رد: ${p.subject}`;
  }
  if (!subject) throw new AppError('VALIDATION', 'اكتب موضوع الرسالة', { subject: 'مطلوب' });
  const id = uuid();
  const now = ctx.now().toISOString();
  ctx.db.tx(() => {
    ctx.db.run(
      'INSERT INTO messages (id, thread_id, reply_to, sender_id, subject, body, to_all, case_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, thread ?? id, input.replyTo ?? null, me, subject, input.body, input.toAll ? 1 : 0, input.caseId ?? null, now],
    );
    for (const u of to) ctx.db.run('INSERT INTO message_recipients (message_id, user_id) VALUES (?, ?)', [id, u]);
    // عند الرد: السلسلة تعود إلى صندوق الوارد لدى من أرشفها
    if (thread) ctx.db.run(`UPDATE message_recipients SET archived_at = NULL WHERE message_id IN (SELECT id FROM messages WHERE thread_id = ?) AND user_id IN (${to.map(() => '?').join(',')})`, [thread, ...to]);
  });
  return { id, threadId: thread ?? id, recipients: to.length };
}

export function archiveMessage(ctx: Ctx, input: { id: string; archived: boolean }) {
  const me = requireUser(ctx).id;
  const root = ctx.db.get<{ thread_id: string }>('SELECT thread_id FROM messages WHERE id = ?', [input.id]);
  if (!root) throw notFound('الرسالة');
  const r = ctx.db.run(
    `UPDATE message_recipients SET archived_at = ? WHERE user_id = ? AND message_id IN (SELECT id FROM messages WHERE thread_id = ?)`,
    [input.archived ? ctx.now().toISOString() : null, me, root.thread_id],
  );
  if (!r.changes) throw notFound('الرسالة');
  return { ok: true };
}

export function markUnread(ctx: Ctx, input: { id: string }) {
  const me = requireUser(ctx).id;
  const r = ctx.db.run('UPDATE message_recipients SET read_at = NULL WHERE message_id = ? AND user_id = ?', [input.id, me]);
  if (!r.changes) throw notFound('الرسالة');
  return { ok: true };
}

export function unreadCount(ctx: Ctx) {
  const me = requireUser(ctx).id;
  return { unread: ctx.db.get<{ n: number }>('SELECT count(*) AS n FROM message_recipients WHERE user_id = ? AND read_at IS NULL AND archived_at IS NULL', [me])!.n };
}
