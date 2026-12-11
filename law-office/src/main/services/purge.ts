// الحذف النهائي الشامل (لصاحب المكتب فقط): يحذف السجل مع كل ما يرتبط به، بتتبع المفاتيح الأجنبية في قاعدة البيانات.
// - الجداول التابعة (مراجعات، نسخ، روابط) تُحذف دون ذكرها.
// - الروابط «الاختيارية» إلى سجلات مستقلة (سجل الأنشطة، الرسائل، استشارة تحولت إلى قضية…) تُفك ولا يُحذف السجل المستقل.
// - كل ما عدا ذلك يُحذف معه، ويُعرض على المستخدم قبل التأكيد عبر dependents().
// ملفات المرفقات المحذوفة تُزال من مجلد المرفقات بعد نجاح الحذف (تبقى في النسخ الاحتياطية السابقة).
import fs from 'node:fs';
import type { Ctx } from '../context';
import { attachmentPath } from '../paths';

type Ref = { table: string; col: string; notnull: boolean; hasId: boolean };

/** جداول تابعة تُحذف بصمت (لا تُذكر للمستخدم) */
const SILENT = new Set([
  'document_versions',
  'memo_revisions',
  'memo_submissions',
  'analysis_revisions',
  'case_analysis',
  'opinion_revisions',
  'hearing_changes',
  'appointment_changes',
  'message_recipients',
  'meeting_items',
  'contract_cases',
  'poa_cases',
  'user_case_access',
  'user_client_access',
  'reminders',
  'fee_items',
  'case_parties',
  'stages',
  'related_works',
]);

/** روابط تُفك (SET NULL) بدل حذف السجل المرتبط */
const DETACH = new Set([
  'activity_log.*',
  'income_entries.*',
  'messages.case_id',
  'messages.reply_to',
  'consultations.case_id',
  'meetings.case_id',
  'meetings.consultation_id',
  // المستندات تبقى في ملف العميل عند حذف عنصر فرعي (تُحذف فقط مع العميل أو الاستشارة/الاجتماع)
  'documents.case_id',
  'documents.stage_id',
  'documents.hearing_id',
  'documents.judgment_id',
  'documents.memo_id',
  'documents.contract_id',
  'documents.poa_id',
  'documents.payment_id',
  'documents.service_txn_id',
  'consultation_opinions.document_id',
  'consultation_opinions.delivery_proof_document_id',
  'evidence_items.document_id',
  'memo_submissions.proof_document_id',
  'payments.fee_item_id',
  'expenses.contract_id',
  'tasks.hearing_id',
  'tasks.stage_id',
  'tasks.hearing_request_id',
  'hearing_requests.task_id',
  'meeting_items.task_id',
  'message_recipients.task_id',
  'judgments.hearing_id',
  'memos.hearing_id',
]);

export const LABELS: Record<string, string> = {
  cases: 'قضايا',
  contracts: 'عقود أتعاب',
  payments: 'دفعات',
  expenses: 'مصروفات',
  poas: 'وكالات',
  consultations: 'استشارات',
  meetings: 'اجتماعات',
  service_txns: 'مبالغ خدمات',
  documents: 'مستندات',
  hearings: 'جلسات',
  hearing_requests: 'طلبات جلسات',
  judgments: 'أحكام',
  memos: 'مذكرات',
  deadlines: 'مواعيد نظامية',
  tasks: 'مهام',
  notes: 'ملاحظات',
  communications: 'مراسلات',
  evidence_items: 'أدلة',
  contract_adjustments: 'خصومات وتسويات',
  consultation_opinions: 'آراء مكتوبة',
  messages: 'رسائل',
};

function refsTo(ctx: Ctx, table: string): Ref[] {
  const tables = ctx.db
    .all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sync_%' AND name NOT LIKE 'sqlite_%'")
    .map((r) => r.name);
  const out: Ref[] = [];
  for (const t of tables) {
    const fks = ctx.db.all<{ table: string; from: string }>('SELECT "table", "from" FROM pragma_foreign_key_list(?)', [t]);
    if (!fks.some((f) => f.table === table)) continue;
    const info = ctx.db.all<{ name: string; notnull: number }>('SELECT name, "notnull" FROM pragma_table_info(?)', [t]);
    const hasId = info.some((c) => c.name === 'id');
    for (const f of fks.filter((x) => x.table === table)) out.push({ table: t, col: f.from, notnull: !!info.find((c) => c.name === f.from)?.notnull, hasId });
  }
  return out;
}

const detach = (r: Ref) => !r.notnull && (DETACH.has(`${r.table}.*`) || DETACH.has(`${r.table}.${r.col}`));
const ph = (n: number) => Array(n).fill('?').join(',');

/** السجلات المرتبطة التي ستُحذف معه (المستوى الأول، دون الجداول التابعة) */
export function dependents(ctx: Ctx, table: string, ids: string[]): { label: string; n: number }[] {
  const counts = new Map<string, number>();
  for (const r of refsTo(ctx, table)) {
    if (detach(r) || SILENT.has(r.table) || r.table === table) continue;
    const n = ctx.db.get<{ n: number }>(`SELECT count(*) AS n FROM ${r.table} WHERE ${r.col} IN (${ph(ids.length)})`, ids)!.n;
    if (n) counts.set(r.table, (counts.get(r.table) ?? 0) + n);
  }
  return [...counts].map(([t, n]) => ({ label: LABELS[t] ?? t, n }));
}

/** يحذف السجلات وكل ما يرتبط بها (داخل معاملة يفتحها المستدعي). يعيد أسماء ملفات المرفقات لحذفها بعد الالتزام. */
export function purge(ctx: Ctx, table: string, ids: string[], files: string[] = [], seen = new Set<string>()): string[] {
  ids = ids.filter((id) => !seen.has(`${table}:${id}`));
  if (!ids.length) return files;
  ids.forEach((id) => seen.add(`${table}:${id}`));
  for (let i = 0; i < ids.length; i += 400) {
    const chunk = ids.slice(i, i + 400);
    const p = ph(chunk.length);
    for (const r of refsTo(ctx, table)) {
      if (detach(r) || (r.table === table && !r.notnull)) {
        ctx.db.run(`UPDATE ${r.table} SET ${r.col} = NULL WHERE ${r.col} IN (${p})`, chunk);
      } else if (r.hasId) {
        const childIds = ctx.db.all<{ id: string }>(`SELECT id FROM ${r.table} WHERE ${r.col} IN (${p})`, chunk).map((x) => x.id);
        purge(ctx, r.table, childIds, files, seen);
      } else {
        ctx.db.run(`DELETE FROM ${r.table} WHERE ${r.col} IN (${p})`, chunk);
      }
    }
    ctx.db.run(`DELETE FROM reminders WHERE entity_id IN (${p})`, chunk);
    ctx.db.run(`DELETE FROM appointment_changes WHERE entity_id IN (${p})`, chunk);
    if (table === 'document_versions') files.push(...ctx.db.all<{ s: string }>(`SELECT stored_name AS s FROM document_versions WHERE id IN (${p})`, chunk).map((x) => x.s));
    ctx.db.run(`DELETE FROM ${table} WHERE id IN (${p})`, chunk);
  }
  return files;
}

/** يزيل ملفات المرفقات بعد نجاح الحذف (لا يفشل الحذف إن تعذر ذلك) */
export function removeFiles(ctx: Ctx, files: string[]) {
  for (const f of files) {
    try {
      if (ctx.paths) fs.rmSync(attachmentPath(ctx.paths, f), { force: true });
    } catch {
      /* يبقى الملف؛ لا يؤثر على الحذف */
    }
  }
}
