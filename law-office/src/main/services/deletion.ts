// الحذف النهائي (لصاحب المكتب فقط، وبعد تأكيد في الواجهة): العملاء، القضايا، الاستشارات، الاجتماعات، المهام.
// لا يُحذف سجل مرتبط ببيانات مالية أو رسمية (دفعات، عقود، مستندات، جلسات، أحكام، مذكرات)؛ يوضح البرنامج السبب
// ويقترح البديل (الإلغاء أو الأرشفة). الحذف يُسجل في سجل الأنشطة ويُزامن مع بقية الأجهزة.
import type { Ctx } from '../context';
import { AppError, notFound } from '../errors';
import { requireOwner } from './access';
import { logActivity } from './activity';

export type DeletableType = 'client' | 'case' | 'consultation' | 'meeting' | 'task' | 'contract';

const count = (ctx: Ctx, sql: string, id: string) => ctx.db.get<{ n: number }>(sql, [id])!.n;

/** يرفض الحذف إن وُجدت سجلات مانعة، مع ذكرها بالعربية */
function block(ctx: Ctx, id: string, checks: [string, string][], what: string, alt: string) {
  const found = checks.filter(([sql]) => count(ctx, sql, id) > 0).map(([, label]) => label);
  if (found.length) throw new AppError('CONFLICT', `لا يمكن حذف ${what} لارتباطه بـ: ${found.join('، ')}. ${alt}`);
}

function removeTask(ctx: Ctx, id: string) {
  ctx.db.run("DELETE FROM reminders WHERE entity_id = ?", [id]);
  ctx.db.run('UPDATE message_recipients SET task_id = NULL WHERE task_id = ?', [id]);
  ctx.db.run('UPDATE meeting_items SET task_id = NULL WHERE task_id = ?', [id]);
  ctx.db.run('UPDATE hearing_requests SET task_id = NULL WHERE task_id = ?', [id]);
  ctx.db.run('DELETE FROM tasks WHERE id = ?', [id]);
}

export function deleteRecord(ctx: Ctx, input: { type: DeletableType; id: string }) {
  requireOwner(ctx);
  const { id } = input;
  let summary = '';
  let caseId: string | null = null;
  let clientId: string | null = null;
  try {
    ctx.db.tx(() => {
      if (input.type === 'task') {
        const t = ctx.db.get<{ title: string; case_id: string | null; client_id: string | null }>('SELECT title, case_id, client_id FROM tasks WHERE id = ?', [id]);
        if (!t) throw notFound('المهمة');
        removeTask(ctx, id);
        summary = `حذف مهمة: ${t.title}`;
        caseId = t.case_id;
        clientId = t.client_id;
      } else if (input.type === 'consultation' || input.type === 'meeting') {
        const isC = input.type === 'consultation';
        const tbl = isC ? 'consultations' : 'meetings';
        const col = isC ? 'consultation_id' : 'meeting_id';
        const r = ctx.db.get<{ title: string; case_id: string | null; client_id: string | null }>(`SELECT title, case_id, client_id FROM ${tbl} WHERE id = ?`, [id]);
        if (!r) throw notFound(isC ? 'الاستشارة' : 'الاجتماع');
        block(
          ctx,
          id,
          [
            [`SELECT count(*) AS n FROM service_txns WHERE ${col} = ?`, 'دفعات أو مبالغ مسجلة'],
            [`SELECT count(*) AS n FROM documents WHERE ${col} = ?`, 'مستندات مرفقة'],
            ...(isC ? ([['SELECT count(*) AS n FROM contract_adjustments WHERE consultation_id = ?', 'تسويات عقود']] as [string, string][]) : []),
          ],
          isC ? 'الاستشارة' : 'الاجتماع',
          'يمكنك تغيير حالتها إلى «ملغاة» بدل الحذف.',
        );
        for (const t of ctx.db.all<{ id: string }>(`SELECT id FROM tasks WHERE ${col} = ?`, [id])) removeTask(ctx, t.id);
        if (isC) {
          ctx.db.run('DELETE FROM opinion_revisions WHERE opinion_id IN (SELECT id FROM consultation_opinions WHERE consultation_id = ?)', [id]);
          ctx.db.run('DELETE FROM consultation_opinions WHERE consultation_id = ?', [id]);
          ctx.db.run('UPDATE meetings SET consultation_id = NULL WHERE consultation_id = ?', [id]);
        } else ctx.db.run('DELETE FROM meeting_items WHERE meeting_id = ?', [id]);
        ctx.db.run('DELETE FROM appointment_changes WHERE entity_id = ?', [id]);
        ctx.db.run('DELETE FROM reminders WHERE entity_id = ?', [id]);
        ctx.db.run(`DELETE FROM ${tbl} WHERE id = ?`, [id]);
        summary = `حذف ${isC ? 'استشارة' : 'اجتماع'}: ${r.title}`;
        caseId = r.case_id;
        clientId = r.client_id;
      } else if (input.type === 'contract') {
        const k = ctx.db.get<{ title: string; client_id: string }>('SELECT title, client_id FROM contracts WHERE id = ?', [id]);
        if (!k) throw notFound('العقد');
        block(
          ctx,
          id,
          [
            ['SELECT count(*) AS n FROM payments WHERE contract_id = ?', 'دفعات مسجلة'],
            ['SELECT count(*) AS n FROM expenses WHERE contract_id = ?', 'مصروفات'],
            ['SELECT count(*) AS n FROM contract_adjustments WHERE contract_id = ?', 'خصومات أو تسويات'],
            ['SELECT count(*) AS n FROM contracts WHERE parent_contract_id = ?', 'ملاحق عقد'],
          ],
          'العقد',
          'يمكنك تغيير حالته إلى «مفسوخ» أو «منتهٍ» بدل الحذف.',
        );
        // ملفات العقد المرفقة لا تُحذف: تبقى في مستندات العميل دون ربط بالعقد
        ctx.db.run('UPDATE documents SET contract_id = NULL WHERE contract_id = ?', [id]);
        ctx.db.run('DELETE FROM fee_items WHERE contract_id = ?', [id]);
        ctx.db.run('DELETE FROM contract_cases WHERE contract_id = ?', [id]);
        ctx.db.run('DELETE FROM reminders WHERE entity_id = ?', [id]);
        ctx.db.run('DELETE FROM contracts WHERE id = ?', [id]);
        summary = `حذف عقد أتعاب: ${k.title}`;
        clientId = k.client_id;
      } else if (input.type === 'client') {
        const c = ctx.db.get<{ name: string }>('SELECT name FROM clients WHERE id = ?', [id]);
        if (!c) throw notFound('العميل');
        block(
          ctx,
          id,
          [
            ['SELECT count(*) AS n FROM cases WHERE client_id = ?', 'قضايا'],
            ['SELECT count(*) AS n FROM contracts WHERE client_id = ?', 'عقود أتعاب'],
            ['SELECT count(*) AS n FROM payments WHERE client_id = ?', 'دفعات'],
            ['SELECT count(*) AS n FROM expenses WHERE client_id = ?', 'مصروفات'],
            ['SELECT count(*) AS n FROM poas WHERE client_id = ?', 'وكالات'],
            ['SELECT count(*) AS n FROM consultations WHERE client_id = ?', 'استشارات'],
            ['SELECT count(*) AS n FROM meetings WHERE client_id = ?', 'اجتماعات'],
            ['SELECT count(*) AS n FROM service_txns WHERE client_id = ?', 'مبالغ خدمات'],
            ['SELECT count(*) AS n FROM documents WHERE client_id = ?', 'مستندات'],
          ],
          'العميل',
          'يمكنك تغيير حالته إلى «غير نشط» بدل الحذف.',
        );
        for (const t of ctx.db.all<{ id: string }>('SELECT id FROM tasks WHERE client_id = ?', [id])) removeTask(ctx, t.id);
        ctx.db.run('DELETE FROM notes WHERE client_id = ?', [id]);
        ctx.db.run('DELETE FROM communications WHERE client_id = ?', [id]);
        ctx.db.run('DELETE FROM user_client_access WHERE client_id = ?', [id]);
        ctx.db.run('DELETE FROM clients WHERE id = ?', [id]);
        summary = `حذف عميل: ${c.name}`;
      } else {
        const c = ctx.db.get<{ title: string; file_no: string; client_id: string }>('SELECT title, file_no, client_id FROM cases WHERE id = ?', [id]);
        if (!c) throw notFound('القضية');
        block(
          ctx,
          id,
          [
            ['SELECT count(*) AS n FROM hearings WHERE case_id = ?', 'جلسات'],
            ['SELECT count(*) AS n FROM judgments WHERE case_id = ?', 'أحكام'],
            ['SELECT count(*) AS n FROM memos WHERE case_id = ?', 'مذكرات'],
            ['SELECT count(*) AS n FROM documents WHERE case_id = ?', 'مستندات'],
            ['SELECT count(*) AS n FROM expenses WHERE case_id = ?', 'مصروفات'],
            ['SELECT count(*) AS n FROM contract_cases WHERE case_id = ?', 'عقد أتعاب'],
            ['SELECT count(*) AS n FROM consultations WHERE case_id = ?', 'استشارات'],
            ['SELECT count(*) AS n FROM meetings WHERE case_id = ?', 'اجتماعات'],
          ],
          'القضية',
          'يمكنك أرشفتها بدل الحذف.',
        );
        for (const t of ctx.db.all<{ id: string }>('SELECT id FROM tasks WHERE case_id = ?', [id])) removeTask(ctx, t.id);
        for (const sql of [
          'DELETE FROM deadlines WHERE case_id = ?',
          'DELETE FROM evidence_items WHERE case_id = ?',
          'DELETE FROM analysis_revisions WHERE case_id = ?',
          'DELETE FROM case_analysis WHERE case_id = ?',
          'DELETE FROM related_works WHERE case_id = ?',
          'DELETE FROM notes WHERE case_id = ?',
          'DELETE FROM communications WHERE case_id = ?',
          'DELETE FROM reminders WHERE case_id = ?',
          'DELETE FROM hearing_requests WHERE case_id = ?',
          'UPDATE messages SET case_id = NULL WHERE case_id = ?',
          'DELETE FROM case_parties WHERE case_id = ?',
          'DELETE FROM user_case_access WHERE case_id = ?',
          'DELETE FROM poa_cases WHERE case_id = ?',
          'DELETE FROM stages WHERE case_id = ?',
          'DELETE FROM cases WHERE id = ?',
        ])
          ctx.db.run(sql, [id]);
        summary = `حذف قضية: ${c.title} (${c.file_no})`;
        clientId = c.client_id;
      }
      logActivity(ctx, { action: 'delete', entityType: input.type, entityId: id, caseId: input.type === 'case' ? null : caseId, clientId: input.type === 'client' ? null : clientId, summary });
    });
  } catch (e) {
    if (/FOREIGN KEY/i.test((e as Error).message)) throw new AppError('CONFLICT', 'لا يمكن الحذف لوجود سجلات أخرى مرتبطة به. استخدم الأرشفة أو تغيير الحالة بدلًا من ذلك.');
    throw e;
  }
  return { ok: true };
}
