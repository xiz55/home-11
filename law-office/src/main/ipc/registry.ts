// سجل أوامر IPC: لكل أمر قناة مستقلة ومخطط تحقق ومستوى صلاحية. لا توجد قناة SQL عامة أو قراءة مسارات أو تشغيل أوامر.
import { z } from 'zod';
import type { Ctx } from '../context';
import type { AppCore } from '../core';
import { AppError } from '../errors';
import { logActivity } from '../services/activity';
import * as S from '../../shared/schemas';
import { LOOKUP_LIST_KEYS, PRIORITY_KEYS, INCOME_SOURCE_KEYS } from '../../shared/constants';
import * as auth from '../services/auth';
import * as settings from '../services/settings';
import * as clients from '../services/clients';
import * as cases from '../services/cases';
import * as hearings from '../services/hearings';
import * as judgments from '../services/judgments';
import * as memos from '../services/memos';
import * as documents from '../services/documents';
import * as analysis from '../services/analysis';
import * as tasks from '../services/tasks';
import * as calendar from '../services/calendar';
import * as finance from '../services/finance';
import * as notes from '../services/notes';
import * as search from '../services/search';
import * as timeline from '../services/timeline';
import * as reminders from '../services/reminders';
import * as reports from '../services/reports';
import * as backup from '../services/backup';
import * as integration from '../services/integration';
import * as appts from '../services/appointments';
import * as officeReport from '../services/officeReport';
import * as messages from '../services/messages';
import * as perf from '../services/performance';
import * as deletion from '../services/deletion';
import * as receipts from '../services/receipts';
import * as webExport from '../services/webExport';
import * as stamp from '../services/stamp';
import * as partners from '../services/partners';
import * as opinionDoc from '../services/opinionDoc';
import * as contractDoc from '../services/contractDoc';
import { riyadhToUtcIso } from '../../shared/dates';
import { syncEnabled } from '../../sync/engine';
import { getState as syncState } from '../../sync/local';
import { listActivity } from '../services/activity';
import { runtime } from '../runtime';
import fs from 'node:fs';
import path from 'node:path';

type Auth = 'public' | 'user' | 'owner';
interface Def<I extends z.ZodTypeAny, R> {
  auth: Auth;
  schema: I;
  handler: (ctx: Ctx, input: z.output<I>, core: AppCore) => R | Promise<R>;
  allowWhenLocked?: boolean;
  passive?: boolean;
}
function def<I extends z.ZodTypeAny, R>(auth: Auth, schema: I, handler: Def<I, R>['handler'], opts: { allowWhenLocked?: boolean; passive?: boolean } = {}): Def<I, R> {
  return { auth, schema, handler, ...opts };
}

const empty = z.object({}).strict().default({});
const byId = z.object({ id: S.id });
const byCase = z.object({ caseId: S.id });

function sessionUserView(ctx: Ctx) {
  const u = ctx.user!;
  return { id: u.id, username: u.username, displayName: u.displayName, role: u.role, permissions: [...u.permissions] };
}

function requireCloud(core: AppCore) {
  if (!core.cloud) throw new AppError('INTERNAL', 'المزامنة غير متاحة في هذا الإصدار');
  return core.cloud;
}

/** جلسة محلية لمستخدم المكتب المرتبط بالحساب السحابي (بعد مزامنة بياناته). */
/** مخزن حالة المرفقات النشط: خادم المكتب المحلي إن كان الجهاز مرتبطًا به، وإلا الحساب السحابي. */
function activeBlobs(core: AppCore) {
  if (core.hubClient?.linked()) return core.hubClient.blobs;
  return requireCloud(core).blobs;
}

function startCloudSession(ctx: Ctx, core: AppCore, localUserId: string) {
  const u = auth.loadSessionUser(ctx, localUserId);
  if (!u) throw new AppError('CONFLICT', 'لم تكتمل المزامنة الأولى لبيانات حسابك على هذا الجهاز بعد. تحقق من الاتصال وأعد المحاولة.');
  startSession(core, ctx.sessionKey, localUserId);
}

function startSession(core: AppCore, sessionKey: string, userId: string) {
  core.sessions.set(sessionKey, { userId, lastActivity: core.now().getTime(), locked: false, dirty: false });
}

export const REGISTRY = {
  // ———— الجلسة والمصادقة ————
  'auth.state': def(
    'public',
    empty,
    (ctx, _i, core) => {
      const s = core.sessions.get(ctx.sessionKey);
      if (s) core.checkIdle(ctx.sessionKey);
      const user = s ? auth.loadSessionUser(ctx, s.userId) : null;
      if (s && !user) core.sessions.delete(ctx.sessionKey);
      return {
        initialized: auth.isInitialized(ctx),
        officeName: settings.readSetting(ctx.db, 'office.name'),
        user: user ? { id: user.id, username: user.username, displayName: user.displayName, role: user.role, permissions: [...user.permissions] } : null,
        locked: !!(s && user && s.locked),
        idleMinutes: settings.readSetting(ctx.db, 'security.idleLockMinutes'),
        appVersion: runtime.appVersion,
        platform: runtime.platform,
        cloud: core.cloud ? core.cloud.getStatus() : null,
        cloudLinked: !!core.cloud && syncEnabled(ctx.db) && syncState(ctx.db, 'mode') !== 'hub',
        hubLinked: !!core.hubClient?.linked(),
        hubServer: !!core.hub?.running(),
        customDataDir: runtime.customDataDir ? ctx.paths.dataDir : null,
      };
    },
    { passive: true },
  ),
  'auth.setupOwner': def('public', S.setupOwnerInput, async (ctx, i, core) => {
    const r = await auth.setupOwner(ctx, i);
    startSession(core, ctx.sessionKey, r.user.id);
    return { recoveryCode: r.recoveryCode };
  }),
  'auth.login': def('public', S.loginInput, async (ctx, i, core) => {
    const u = await auth.login(ctx, i);
    startSession(core, ctx.sessionKey, u.id);
    return { ok: true };
  }),
  'auth.recover': def('public', S.recoverInput, async (ctx, i, core) => {
    const r = await auth.recoverOwner(ctx, i);
    startSession(core, ctx.sessionKey, r.user.id);
    return { recoveryCode: r.recoveryCode };
  }),
  'auth.unlock': def(
    'user',
    S.unlockInput,
    async (ctx, i, core) => {
      const s = core.sessions.get(ctx.sessionKey)!;
      if (!(await auth.verifyUserPassword(ctx, s.userId, i.password))) {
        throw new AppError('VALIDATION', 'كلمة المرور غير صحيحة', { password: 'كلمة المرور غير صحيحة' });
      }
      s.locked = false;
      s.lastActivity = core.now().getTime();
      return { ok: true };
    },
    { allowWhenLocked: true },
  ),
  'auth.logout': def(
    'user',
    empty,
    (ctx, _i, core) => {
      core.sessions.delete(ctx.sessionKey);
      return { ok: true };
    },
    { allowWhenLocked: true },
  ),
  'auth.lock': def('user', empty, (ctx, _i, core) => {
    const s = core.sessions.get(ctx.sessionKey)!;
    s.locked = true;
    return { ok: true };
  }),
  'auth.changePassword': def('user', S.changePasswordInput, (ctx, i) => auth.changePassword(ctx, i)),
  'auth.regenerateRecoveryCode': def('owner', z.object({ password: z.string().min(1).max(200) }), (ctx, i) => auth.regenerateRecoveryCode(ctx, i)),
  'auth.me': def('user', empty, (ctx) => sessionUserView(ctx), { passive: true }),
  'session.ping': def('user', empty, () => ({ ok: true })),
  'ui.setDirty': def(
    'public',
    z.object({ dirty: z.boolean() }),
    (ctx, i, core) => {
      const s = core.sessions.get(ctx.sessionKey);
      if (s) s.dirty = i.dirty;
      return { ok: true };
    },
    { passive: true },
  ),

  // ———— المستخدمون ————
  'users.list': def('owner', empty, (ctx) => auth.listUsers(ctx)),
  'users.assignable': def('user', empty, (ctx) => auth.listAssignableUsers(ctx), { passive: true }),
  'users.create': def('owner', S.userCreateInput, (ctx, i) => auth.createUser(ctx, i)),
  'users.update': def('owner', S.userUpdateInput, (ctx, i) => auth.updateUser(ctx, i)),
  'users.delete': def('owner', z.object({ id: S.id }), (ctx, i) => auth.deleteUser(ctx, i)),
  // بريد رموز الدخول لكل مستخدم: من «تعديل الحساب» (يعمل من رابط الجوال أيضًا لصاحب المكتب)
  'users.setEmail': def('owner', z.object({ userId: S.id, email: z.string().trim().email('بريد غير صالح').max(200).nullable() }), (ctx, i, core) => {
    if (!core.hub) throw new AppError('VALIDATION', 'بريد رموز الدخول يُضبط على جهاز المكتب (الخادم).');
    const u = ctx.db.get<{ display_name: string }>('SELECT display_name FROM users WHERE id = ? AND deleted_at IS NULL', [i.userId]);
    if (!u) throw new AppError('NOT_FOUND', 'المستخدم غير موجود');
    core.hub.setUserEmail(i.userId, i.email);
    logActivity(ctx, { action: 'update', entityType: 'user', entityId: i.userId, summary: `تغيير بريد رموز الدخول لحساب ${u.display_name}` });
    return { ok: true };
  }),
  'users.resetPassword': def('owner', S.userResetPasswordInput, (ctx, i) => auth.resetUserPassword(ctx, i)),
  'users.getAccess': def('owner', z.object({ userId: S.id }), (ctx, i) => auth.getUserAccess(ctx, i)),
  'users.setAccess': def('owner', S.userAccessInput, (ctx, i) => auth.setUserAccess(ctx, i)),

  // ———— الإعدادات والقوائم ————
  'settings.get': def('user', empty, (ctx) => settings.getSettings(ctx), { passive: true }),
  'settings.update': def('owner', S.settingsPatchInput, (ctx, i) => {
    const r = settings.updateSettings(ctx, i as never);
    if (i['reminders.hearingOffsets'] || i['reminders.taskTime'] || i['reminders.enabled'] !== undefined) reminders.rebuildAllReminders(ctx);
    return r;
  }),
  'lookups.list': def('user', z.object({ listKey: z.enum(LOOKUP_LIST_KEYS).nullish() }).default({}), (ctx, i) => settings.listLookups(ctx, i.listKey), { passive: true }),
  'lookups.add': def('owner', S.lookupAddInput, (ctx, i) => settings.addLookup(ctx, i)),
  'lookups.update': def('owner', S.lookupUpdateInput, (ctx, i) => settings.updateLookup(ctx, i)),
  'system.info': def('owner', empty, (ctx) => {
    const size = (f: string) => (fs.existsSync(f) ? fs.statSync(f).size : 0);
    let attachmentsBytes = 0;
    let attachmentsCount = 0;
    const walk = (d: string) => {
      if (!fs.existsSync(d)) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        if (e.name.startsWith('.')) continue;
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else {
          attachmentsBytes += size(p);
          attachmentsCount++;
        }
      }
    };
    walk(ctx.paths.attachmentsDir);
    return {
      dataDir: ctx.paths.dataDir,
      dbFile: ctx.paths.dbFile,
      dbBytes: size(ctx.paths.dbFile) + size(ctx.paths.dbFile + '-wal'),
      attachmentsDir: ctx.paths.attachmentsDir,
      attachmentsBytes,
      attachmentsCount,
      autoBackupsDir: ctx.paths.autoBackupsDir,
      appVersion: runtime.appVersion,
      execPath: runtime.execPath,
      isPackaged: runtime.isPackaged,
      customDataDir: runtime.customDataDir,
    };
  }),
  'system.openDataFolder': def('owner', empty, async (ctx) => {
    const err = await ctx.platform.openPath(ctx.paths.dataDir);
    return { ok: !err, message: err || null };
  }),
  'system.openGuide': def('user', empty, async (ctx) => {
    const f = path.join(runtime.docsDir, 'دليل-الاستخدام.html');
    if (!fs.existsSync(f)) throw new AppError('NOT_FOUND', 'ملف الدليل غير موجود في مجلد البرنامج');
    const err = await ctx.platform.openPath(f);
    return { ok: !err, message: err || null };
  }),
  'system.verifyAttachments': def('owner', z.object({ hash: z.boolean().default(false) }).default({}), (ctx, i) => documents.verifyAttachments(ctx, { hash: i.hash })),
  'activity.list': def('owner', z.object({ caseId: S.optId, userId: S.optId, limit: z.number().int().min(1).max(1000).default(200), before: z.string().max(40).nullish() }).default({}), (ctx, i) => listActivity(ctx, i)),

  // ———— الرئيسية والبحث ————
  'dashboard.get': def('user', empty, (ctx) => calendar.dashboard(ctx), { passive: true }),
  'search.global': def('user', z.object({ q: z.string().max(200) }), (ctx, i) => search.globalSearch(ctx, i)),

  // ———— العملاء ————
  'clients.list': def('user', S.clientListInput, (ctx, i) => clients.listClients(ctx, i)),
  'clients.options': def('user', empty, (ctx) => clients.clientOptions(ctx), { passive: true }),
  'clients.get': def('user', byId, (ctx, i) => clients.getClient(ctx, i)),
  'clients.create': def('user', S.clientInput, (ctx, i) => clients.createClient(ctx, i)),
  'clients.update': def('user', S.clientUpdateInput, (ctx, i) => clients.updateClient(ctx, i)),
  'clients.setStatus': def('user', S.clientStatusInput, (ctx, i) => clients.setClientStatus(ctx, i)),
  'clients.similar': def('user', S.similarClientsInput, (ctx, i) => clients.findSimilarClients(ctx, i), { passive: true }),

  // ———— القضايا ————
  'cases.list': def('user', S.caseListInput, (ctx, i) => cases.listCases(ctx, i)),
  'cases.options': def('user', z.object({ clientId: S.optId }).default({}), (ctx, i) => cases.caseOptions(ctx, i), { passive: true }),
  'cases.get': def('user', byId, (ctx, i) => cases.getCase(ctx, i)),
  'cases.create': def('user', S.caseCreateInput, (ctx, i) => cases.createCase(ctx, i)),
  'cases.update': def('user', S.caseUpdateInput, (ctx, i) => cases.updateCase(ctx, i)),
  'cases.closeChecklist': def('user', byId, (ctx, i) => cases.closeChecklist(ctx, i)),
  'cases.close': def('user', S.caseCloseInput, (ctx, i) => cases.closeCase(ctx, i)),
  'cases.reopen': def('user', S.caseReopenInput, (ctx, i) => cases.reopenCase(ctx, i)),
  'cases.setArchived': def('user', S.caseArchiveInput, (ctx, i) => cases.setCaseArchived(ctx, i)),
  'cases.timeline': def('user', byId, (ctx, i) => timeline.caseTimeline(ctx, i)),
  'parties.save': def('user', S.partySaveInput, (ctx, i) => cases.saveParty(ctx, i)),
  'parties.remove': def('user', byId, (ctx, i) => cases.removeParty(ctx, i)),
  'stages.list': def('user', byCase, (ctx, i) => cases.listStages(ctx, i.caseId)),
  'stages.create': def('user', S.stageCreateInput, (ctx, i) => cases.createStage(ctx, i)),
  'stages.update': def('user', S.stageUpdateInput, (ctx, i) => cases.updateStage(ctx, i)),
  'stages.remove': def('user', byId, (ctx, i) => cases.removeStage(ctx, i)),
  'relatedWorks.save': def('user', S.relatedWorkInput, (ctx, i) => cases.saveRelatedWork(ctx, i)),

  // ———— الجلسات والأحكام ————
  'hearings.list': def('user', byCase, (ctx, i) => hearings.listHearingsForCase(ctx, i.caseId)),
  'hearings.get': def('user', byId, (ctx, i) => hearings.getHearing(ctx, i)),
  'hearings.create': def('user', S.hearingCreateInput, (ctx, i) => hearings.createHearing(ctx, i)),
  'hearings.update': def('user', S.hearingUpdateInput, (ctx, i) => hearings.updateHearing(ctx, i)),
  'hearings.saveRequest': def('user', S.hearingRequestInput, (ctx, i) => hearings.saveHearingRequest(ctx, i)),
  'hearings.removeRequest': def('user', byId, (ctx, i) => hearings.removeHearingRequest(ctx, i)),
  'hearings.requestToTask': def('user', S.requestToTaskInput, (ctx, i) => hearings.requestToTask(ctx, i)),
  'judgments.list': def('user', byCase, (ctx, i) => judgments.listJudgments(ctx, i.caseId)),
  'judgments.create': def('user', S.judgmentCreateInput, (ctx, i) => judgments.createJudgment(ctx, i)),
  'judgments.update': def('user', S.judgmentUpdateInput, (ctx, i) => judgments.updateJudgment(ctx, i)),
  'deadlines.list': def('user', byCase, (ctx, i) => judgments.listDeadlines(ctx, i.caseId)),
  'deadlines.save': def('user', S.deadlineInput, (ctx, i) => judgments.saveDeadline(ctx, i)),

  // ———— المذكرات ————
  'memos.list': def('user', byCase, (ctx, i) => memos.listMemos(ctx, i.caseId)),
  'memos.get': def('user', byId, (ctx, i) => memos.getMemo(ctx, i)),
  'memos.create': def('user', S.memoCreateInput, (ctx, i) => memos.createMemo(ctx, i)),
  'memos.update': def('user', S.memoUpdateInput, (ctx, i) => memos.updateMemo(ctx, i)),
  'memos.setStatus': def('user', S.memoStatusInput, (ctx, i) => memos.setMemoStatus(ctx, i)),
  'memos.recordSubmission': def('user', S.memoSubmissionInput, (ctx, i) => memos.recordSubmission(ctx, i)),
  'memos.duplicate': def('user', byId, (ctx, i) => memos.duplicateMemo(ctx, i)),
  'memos.revision': def('user', byId, (ctx, i) => memos.getMemoRevision(ctx, i)),

  // ———— المستندات ————
  'documents.pickFile': def('user', empty, (ctx) => documents.pickFile(ctx)),
  'documents.stageBytes': def('user', S.stageBytesInput, (ctx, i) => documents.stageBytes(ctx, i)),
  'documents.discardStaged': def('user', z.object({ token: z.string().uuid() }), (ctx, i) => documents.discardStaged(ctx, i)),
  'documents.create': def('user', S.documentCreateInput, (ctx, i) => documents.createDocument(ctx, i)),
  'documents.addVersion': def('user', S.documentAddVersionInput, (ctx, i) => documents.addVersion(ctx, i)),
  'documents.update': def('user', S.documentUpdateInput, (ctx, i) => documents.updateDocument(ctx, i)),
  'documents.setArchived': def('user', z.object({ id: S.id, archived: z.boolean() }), (ctx, i) => documents.setDocumentArchived(ctx, i)),
  'documents.list': def('user', S.documentListInput, (ctx, i) => documents.listDocuments(ctx, i)),
  'documents.get': def('user', byId, (ctx, i) => documents.getDocument(ctx, i)),
  'documents.readBytes': def('user', z.object({ versionId: S.id }), (ctx, i) => documents.readVersionBytes(ctx, i)),
  'documents.docxPreview': def('user', z.object({ versionId: S.id }), (ctx, i) => documents.docxPreview(ctx, i)),
  'documents.open': def('user', z.object({ versionId: S.id }), (ctx, i) => documents.openVersion(ctx, i)),
  'documents.showInFolder': def('user', z.object({ versionId: S.id }), (ctx, i) => documents.showVersionInFolder(ctx, i)),
  'documents.export': def('user', z.object({ versionId: S.id }), (ctx, i) => documents.exportVersion(ctx, i)),
  'documents.text': def('user', z.object({ versionId: S.id }), (ctx, i) => documents.versionText(ctx, i)),

  // ———— التحليل ————
  'analysis.get': def('user', byCase, (ctx, i) => analysis.getAnalysis(ctx, i)),
  'analysis.saveSection': def('user', S.analysisSaveInput, (ctx, i) => analysis.saveAnalysisSection(ctx, i)),
  'analysis.history': def('user', byCase, (ctx, i) => analysis.analysisHistory(ctx, i)),
  'evidence.save': def('user', S.evidenceInput, (ctx, i) => analysis.saveEvidence(ctx, i)),
  'evidence.remove': def('user', byId, (ctx, i) => analysis.removeEvidence(ctx, i)),

  // ———— المهام والتقويم والتنبيهات ————
  'tasks.list': def('user', S.taskListInput, (ctx, i) => tasks.listTasks(ctx, i)),
  'tasks.create': def('user', S.taskInput, (ctx, i) => tasks.createTask(ctx, i)),
  'tasks.update': def('user', S.taskUpdateInput, (ctx, i) => tasks.updateTask(ctx, i)),
  'tasks.setStatus': def('user', S.taskStatusInput, (ctx, i) => tasks.setTaskStatus(ctx, i)),
  'calendar.events': def('user', S.calendarInput, (ctx, i) => calendar.calendarEvents(ctx, i)),
  'reminders.missed': def('user', empty, (ctx) => reminders.missedReminders(ctx), { passive: true }),
  'reminders.acknowledge': def('user', z.object({ ids: z.array(S.id).max(500) }), (ctx, i) => reminders.acknowledgeReminders(ctx, i)),

  // ———— المالية والعقود والوكالات ————
  'contracts.list': def('user', z.object({ clientId: S.optId, caseId: S.optId }).default({}), (ctx, i) => finance.listContracts(ctx, i)),
  'contracts.get': def('user', byId, (ctx, i) => finance.getContract(ctx, i)),
  'contracts.create': def('user', S.contractInput, (ctx, i) => finance.createContract(ctx, i)),
  'contracts.update': def('user', S.contractUpdateInput, (ctx, i) => finance.updateContract(ctx, i)),
  'contractDoc.get': def('user', z.object({ contractId: S.id }), (ctx, i) => contractDoc.getContractDoc(ctx, i), { passive: true }),
  'contractDoc.defaults': def('user', z.object({ clientId: S.optId }), (ctx, i) => contractDoc.contractDocDefaults(ctx, i), { passive: true }),
  'contractDoc.save': def('user', z.object({ contractId: S.id, doc: S.contractDoc }), (ctx, i) => contractDoc.saveContractDoc(ctx, i)),
  'contractDoc.create': def('user', z.object({ clientId: S.id, title: z.string().trim().min(1, 'اكتب عنوان العقد').max(250), caseIds: z.array(S.id).max(50).default([]), doc: S.contractDoc }), (ctx, i) => contractDoc.createContractFromDoc(ctx, i)),
  'contractDoc.preview': def('user', z.object({ contractId: S.id }), (ctx, i) => contractDoc.contractDocOutput(ctx, { contractId: i.contractId, action: 'preview' }), { passive: true }),
  'contractDoc.output': def('user', z.object({ contractId: S.id, action: z.enum(['print', 'pdf']) }), (ctx, i) => contractDoc.contractDocOutput(ctx, i)),
  'feeItems.save': def('user', S.feeItemInput, (ctx, i) => finance.saveFeeItem(ctx, i)),
  'payments.list': def('user', z.object({ contractId: S.optId, clientId: S.optId }).default({}), (ctx, i) => finance.listPayments(ctx, i)),
  'payments.create': def('user', S.paymentInput, (ctx, i) => finance.createPayment(ctx, i)),
  'payments.void': def('user', S.paymentVoidInput, (ctx, i) => finance.voidPayment(ctx, i)),
  'expenses.list': def('user', z.object({ clientId: S.optId, caseId: S.optId }).default({}), (ctx, i) => finance.listExpenses(ctx, i)),
  'expenses.save': def('user', S.expenseInput, (ctx, i) => finance.saveExpense(ctx, i)),
  'finance.clientSummary': def('user', z.object({ clientId: S.id }), (ctx, i) => finance.clientFinanceSummary(ctx, i.clientId)),
  'finance.officeSummary': def('user', empty, (ctx) => finance.officeFinanceSummary(ctx)),
  'poas.list': def('user', z.object({ clientId: S.optId, caseId: S.optId }).default({}), (ctx, i) => finance.listPoas(ctx, i)),
  'poas.create': def('user', S.poaInput, (ctx, i) => finance.createPoa(ctx, i)),
  'poas.update': def('user', S.poaUpdateInput, (ctx, i) => finance.updatePoa(ctx, i)),

  'adjustments.create': def('user', S.adjustmentInput, (ctx, i) => finance.createAdjustment(ctx, i)),
  'adjustments.void': def('user', S.paymentVoidInput, (ctx, i) => finance.voidAdjustment(ctx, i)),

  // ———— الاستشارات والاجتماعات ————
  'appointments.overview': def('user', empty, (ctx) => appts.appointmentsOverview(ctx), { passive: true }),
  'appointments.conflicts': def(
    'user',
    S.conflictCheckInput,
    (ctx, i) => {
      const startsAt = riyadhToUtcIso(i.date, i.startTime);
      const endsAt = i.endTime ? riyadhToUtcIso(i.date, i.endTime) : new Date(new Date(startsAt).getTime() + (i.durationMin ?? 60) * 60_000).toISOString();
      return appts.findConflicts(ctx, { responsibleUserId: i.responsibleUserId, startsAt, endsAt, excludeKind: i.excludeKind ?? undefined, excludeId: i.excludeId });
    },
    { passive: true },
  ),
  'consultations.list': def('user', S.apptListInput, (ctx, i) => appts.listConsultations(ctx, i)),
  'consultations.get': def('user', byId, (ctx, i) => appts.getConsultation(ctx, i)),
  'consultations.create': def('user', S.consultationInput, (ctx, i) => appts.createConsultation(ctx, i)),
  'consultations.update': def('user', S.consultationUpdateInput, (ctx, i) => appts.updateConsultation(ctx, i)),
  'consultations.linkCase': def('user', S.linkConsultationCaseInput, (ctx, i) => appts.linkConsultationCase(ctx, i)),
  'opinions.create': def('user', S.opinionInput, (ctx, i) => appts.createOpinion(ctx, i)),
  'opinions.update': def('user', S.opinionUpdateInput, (ctx, i) => appts.updateOpinion(ctx, i)),
  'opinions.revision': def('user', byId, (ctx, i) => appts.getOpinionRevision(ctx, i)),
  'opinions.preview': def('user', byId, (ctx, i) => opinionDoc.opinionOutput(ctx, { id: i.id, action: 'preview' }), { passive: true }),
  'opinions.output': def('user', z.object({ id: S.id, action: z.enum(['print', 'pdf']) }), (ctx, i) => opinionDoc.opinionOutput(ctx, i)),
  'opinions.deliver': def('user', S.opinionDeliveryInput, (ctx, i) => appts.recordOpinionDelivery(ctx, i)),
  'meetings.list': def('user', S.apptListInput, (ctx, i) => appts.listMeetings(ctx, i)),
  'meetings.get': def('user', byId, (ctx, i) => appts.getMeeting(ctx, i)),
  'meetings.create': def('user', S.meetingInput, (ctx, i) => appts.createMeeting(ctx, i)),
  'meetings.update': def('user', S.meetingUpdateInput, (ctx, i) => appts.updateMeeting(ctx, i)),
  'meetingItems.save': def('user', S.meetingItemInput, (ctx, i) => appts.saveMeetingItem(ctx, i)),
  'meetingItems.remove': def('user', byId, (ctx, i) => appts.removeMeetingItem(ctx, i)),
  'meetingItems.toTask': def('user', S.meetingItemToTaskInput, (ctx, i) => appts.meetingItemToTask(ctx, i)),
  'serviceTxns.create': def('user', S.serviceTxnInput, (ctx, i) => appts.createServiceTxn(ctx, i)),
  'serviceTxns.void': def('user', S.paymentVoidInput, (ctx, i) => appts.voidServiceTxn(ctx, i)),

  // ———— الملاحظات وسجل التواصل ————
  'messages.list': def('user', z.object({ box: z.enum(['inbox', 'sent', 'archive']).default('inbox'), query: z.string().trim().max(200).nullish() }), (ctx, i) => messages.listMessages(ctx, i), { passive: true }),
  'messages.open': def('user', byId, (ctx, i) => messages.openMessage(ctx, i)),
  'messages.send': def(
    'user',
    z.object({
      recipientIds: z.array(S.id).max(200).default([]),
      toAll: z.boolean().default(false),
      subject: z.string().trim().max(300).default(''),
      body: z.string().trim().min(1, 'اكتب نص الرسالة').max(50000),
      caseId: S.optId,
      replyTo: S.optId,
      kind: z.enum(messages.MESSAGE_KINDS).default('normal'),
      task: z
        .object({ dueDate: S.optDate, dueTime: S.optTime, priority: z.enum(PRIORITY_KEYS).default('normal') })
        .nullish(),
    }),
    (ctx, i) => messages.sendMessage(ctx, i),
  ),
  'messages.setTaskStatus': def('user', z.object({ messageId: S.id, status: z.enum(['pending', 'in_progress', 'done', 'waiting_other']) }), (ctx, i) => messages.setMailTaskStatus(ctx, i)),
  'messages.archive': def('user', z.object({ id: S.id, archived: z.boolean() }), (ctx, i) => messages.archiveMessage(ctx, i)),
  'messages.markUnread': def('user', byId, (ctx, i) => messages.markUnread(ctx, i)),
  'performance.summary': def('user', z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).nullish(), userId: S.optId }), (ctx, i) => perf.performanceSummary(ctx, i), { passive: true }),
  'records.delete': def('owner', z.object({ type: z.enum(Object.keys(deletion.TYPES) as [deletion.DeletableType, ...deletion.DeletableType[]]), id: S.id, force: z.boolean().optional() }), (ctx, i) => deletion.deleteRecord(ctx, i)),
  'receipts.preview': def('user', byId, (ctx, i) => receipts.receiptOutput(ctx, { id: i.id, action: 'preview' }), { passive: true }),
  // ملفات للمتصفح (رابط الجوال): تُنشأ على جهاز المكتب وتُرسل للمتصفح ليفتحها أو يطبعها أو يحفظها
  'webFile.receipt': def('user', z.object({ id: S.id }), (ctx, i) => webExport.receiptFile(ctx, i)),
  'webFile.opinion': def('user', z.object({ id: S.id }), (ctx, i) => webExport.opinionFile(ctx, i)),
  'webFile.contract': def('user', z.object({ contractId: S.id }), (ctx, i) => webExport.contractFile(ctx, i)),
  'webFile.report': def('user', S.reportInput, (ctx, i) => webExport.reportFile(ctx, i)),
  'webFile.officeReport': def('user', S.officeReportInput.and(z.object({ format: z.enum(['pdf', 'xlsx']) })), (ctx, i) => webExport.officeReportFile(ctx, i)),
  'stamp.preview': def(
    'owner',
    z.object({ top: z.string().max(80), bottom: z.string().max(80), crNo: z.string().max(40), color: z.enum(['navy', 'gold', 'ink']) }),
    (ctx, i) => {
      const d = stamp.stampOptions(ctx, true)!;
      return { html: stamp.stampPreviewHtml({ top: i.top.trim() || d.top, bottom: i.bottom.trim() || d.bottom, crNo: i.crNo.trim(), color: i.color }, reports.reportFontCssText()) };
    },
    { passive: true },
  ),
  'settings.uploadLetterhead': def('owner', z.object({ bytes: z.instanceof(Uint8Array) }), (ctx, i) => receipts.uploadLetterhead(ctx, i)),
  'receipts.output': def('user', z.object({ id: S.id, action: z.enum(['print', 'pdf']) }), (ctx, i) => receipts.receiptOutput(ctx, i)),
  'settings.pickLetterhead': def('owner', empty, (ctx) => receipts.pickLetterhead(ctx)),
  'settings.clearLetterhead': def('owner', empty, (ctx) => receipts.clearLetterhead(ctx)),
  'partners.list': def('user', empty, (ctx) => partners.listPartners(ctx), { passive: true }),
  'partners.save': def('owner', z.object({ partners: z.array(z.object({ id: S.optId, name: z.string().trim().min(1, 'اكتب الاسم').max(120), sharePct: z.number().min(0).max(100) })).min(1).max(20), includeFeePayments: z.boolean().optional() }), (ctx, i) => partners.savePartners(ctx, i)),
  'partners.summary': def('user', z.object({ from: S.optDate, to: S.optDate }), (ctx, i) => partners.partnersSummary(ctx, i), { passive: true }),
  'income.list': def('user', z.object({ from: S.optDate, to: S.optDate }), (ctx, i) => partners.listIncome(ctx, i), { passive: true }),
  'income.save': def('user', z.object({ id: S.optId, date: S.reqDate('التاريخ'), source: z.enum(INCOME_SOURCE_KEYS), amount: S.amount, description: z.string().trim().max(1000).nullish() }), (ctx, i) => partners.saveIncome(ctx, i)),
  'income.delete': def('user', byId, (ctx, i) => partners.deleteIncome(ctx, i)),
  'messages.unreadCount': def('user', empty, (ctx) => messages.unreadCount(ctx), { passive: true }),
  'notes.list': def('user', z.object({ clientId: S.id, caseId: S.optId }), (ctx, i) => notes.listNotes(ctx, i)),
  'notes.save': def('user', S.noteInput, (ctx, i) => notes.saveNote(ctx, i)),
  'notes.remove': def('user', byId, (ctx, i) => notes.removeNote(ctx, i)),
  'comms.list': def('user', z.object({ clientId: S.id, caseId: S.optId }), (ctx, i) => notes.listComms(ctx, i)),
  'comms.save': def('user', S.commInput, (ctx, i) => notes.saveComm(ctx, i)),

  // ———— التقارير ————
  'reports.render': def('user', S.reportInput, (ctx, i) => reports.renderReport(ctx, i)),
  'reports.print': def('user', S.reportInput, (ctx, i) => reports.printReport(ctx, i)),
  'reports.savePdf': def('user', S.reportInput, (ctx, i) => reports.saveReportPdf(ctx, i)),
  'reports.consultationSummary': def('user', z.object({ id: S.id, includeInternalNotes: z.boolean().default(false), includeFees: z.boolean().default(false), action: z.enum(['preview', 'print', 'pdf']) }), (ctx, i) => reports.consultationSummaryOutput(ctx, i)),
  'reports.office': def('user', S.officeReportInput, (ctx, i) => officeReport.generateOfficeReport(ctx, i)),
  'reports.officeExport': def('user', S.officeReportExportInput, (ctx, i) => officeReport.exportOfficeReport(ctx, i)),

  // ———— النسخ الاحتياطي والاستعادة ————
  'backup.status': def('owner', empty, (ctx) => backup.backupStatus(ctx), { passive: true }),
  'backup.create': def('owner', empty, (ctx) => backup.createBackup(ctx, runtime.appVersion, 'backup')),
  'backup.export': def('owner', empty, (ctx) => backup.createBackup(ctx, runtime.appVersion, 'export')),
  'backup.inspectRestore': def('owner', empty, (ctx) => backup.inspectRestore(ctx)),
  'backup.cancelRestore': def('owner', z.object({ token: z.string().uuid() }), (ctx, i) => backup.cancelRestore(ctx, i)),
  'backup.applyRestore': def('owner', z.object({ token: z.string().uuid(), confirm: z.literal(true) }), async (ctx, i, core) => {
    const r = await backup.applyRestore(ctx, { token: i.token }, runtime.appVersion, { close: () => core.closeDb(), reopen: () => core.openDb() });
    core.db = ctx.db;
    reminders.rebuildAllReminders({ ...ctx, db: core.db });
    core.extraction.enqueuePending();
    // البيانات تغيرت كليًا: تنتهي كل الجلسات ويُطلب تسجيل الدخول من جديد
    core.sessions.clear();
    return r;
  }),

  // ———— الحساب السحابي والمزامنة ————
  'cloud.status': def('public', empty, (_ctx, _i, core) => (core.hubClient?.linked() ? { ...core.hubClient.getStatus(), mode: 'hub' as const } : core.cloud?.getStatus()) ?? { phase: 'not_configured' as const }, { passive: true }),
  'cloud.config': def('public', empty, (_ctx, _i, core) => core.cloud?.config() ?? { url: null, configured: false }, { passive: true }),
  'cloud.configure': def('public', z.object({ url: z.string().trim().max(200), anonKey: z.string().trim().max(1000) }), async (ctx, i, core) => {
    // جهاز جديد بلا حسابات: مسموح؛ جهاز مهيأ: لصاحب المكتب فقط
    if (auth.isInitialized(ctx)) {
      const s = core.sessions.get(ctx.sessionKey);
      const u = s ? auth.loadSessionUser(ctx, s.userId) : null;
      if (!u || u.role !== 'owner') throw new AppError('FORBIDDEN', 'ضبط الحساب السحابي متاح لصاحب المكتب');
    }
    if (!core.cloud) throw new AppError('INTERNAL', 'المزامنة غير متاحة في هذا الإصدار');
    try {
      await core.cloud.configure(i);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message);
    }
    return core.cloud.config();
  }),
  'cloud.signIn': def('public', z.object({ email: z.string().trim().email().max(200), password: z.string().min(1).max(200) }), async (ctx, i, core) => {
    const c = requireCloud(core);
    let r;
    try {
      r = await c.signIn(i.email, i.password);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message, { password: (e as Error).message });
    }
    if (r.localUserId) startCloudSession(ctx, core, r.localUserId);
    return { mfaRequired: r.mfaRequired, offline: r.offline, signedIn: !!r.localUserId, needsOffice: !r.mfaRequired && !r.localUserId };
  }),
  'cloud.mfaVerify': def('public', z.object({ code: z.string().trim().regex(/^\d{6}$/, 'أدخل الرمز المكون من 6 أرقام') }), async (ctx, i, core) => {
    let r;
    try {
      r = await requireCloud(core).mfaVerify(i.code);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message, { code: (e as Error).message });
    }
    if (r.localUserId) startCloudSession(ctx, core, r.localUserId);
    return { signedIn: !!r.localUserId, needsOffice: !r.localUserId };
  }),
  'cloud.offices': def('public', empty, (_ctx, _i, core) => requireCloud(core).myOffices()),
  'cloud.joinOffice': def('public', z.object({ officeId: S.id }), async (ctx, i, core) => {
    const c = requireCloud(core);
    try {
      await c.joinOffice(i.officeId);
    } catch (e) {
      throw new AppError('CONFLICT', (e as Error).message);
    }
    const offices = await c.myOffices();
    const mine = offices.find((o) => o.office_id === i.officeId);
    if (mine) startCloudSession(ctx, core, mine.local_user_id);
    return { ok: true };
  }),
  'cloud.createOffice': def('owner', empty, async (ctx, _i, core) => {
    const c = requireCloud(core);
    const u = ctx.user!;
    // نسخة احتياطية كاملة متسقة (قاعدة + مرفقات) قبل أي نقل — تبقى على هذا الجهاز
    // الآيفون: لقطة قاعدة كاملة متسقة (المرفقات تبقى في مكانها دون حذف)؛ سطح المكتب: حزمة كاملة بالمرفقات
    const mobile = (runtime.platform as string) === 'ios';
    const backupFile = path.join(ctx.paths.autoBackupsDir, `قبل-النقل-السحابي-${ctx.now().toISOString().replace(/[:.]/g, '-')}.${mobile ? 'sqlite' : 'lobk'}`);
    if (mobile) {
      fs.mkdirSync(ctx.paths.autoBackupsDir, { recursive: true });
      ctx.db.raw.prepare('VACUUM INTO ?').run(backupFile);
    } else await backup.writePackage(ctx.db, ctx.paths, backupFile, { appVersion: runtime.appVersion, createdBy: u.username, now: ctx.now() });
    try {
      return { ...(await c.createOffice({ officeName: settings.readSetting(ctx.db, 'office.name'), localOwnerId: u.id, displayName: u.displayName })), backupFile };
    } catch (e) {
      throw new AppError('CONFLICT', (e as Error).message);
    }
  }),
  'cloud.migrationReport': def('owner', empty, async (_ctx, _i, core) => {
    try {
      return await requireCloud(core).migrationReport();
    } catch (e) {
      throw new AppError('STORAGE', `تعذر إعداد تقرير التحقق: ${(e as Error).message}`);
    }
  }),
  'cloud.syncNow': def('user', empty, async (_ctx, _i, core) => {
    try {
      return await requireCloud(core).syncNow();
    } catch (e) {
      throw new AppError('STORAGE', `تعذرت المزامنة الآن: ${(e as Error).message}. التعديلات محفوظة على هذا الجهاز وستُرسل لاحقًا.`);
    }
  }),
  'cloud.signOut': def('user', empty, async (ctx, _i, core) => {
    await requireCloud(core).signOut();
    core.sessions.delete(ctx.sessionKey);
    return { ok: true };
  }, { allowWhenLocked: true }),
  'cloud.devices': def('user', empty, (_ctx, _i, core) => requireCloud(core).devices()),
  'cloud.revokeDevice': def('user', z.object({ id: S.id }), (_ctx, i, core) => requireCloud(core).revokeDevice(i.id)),
  'cloud.mfaFactors': def('user', empty, (_ctx, _i, core) => requireCloud(core).mfaFactors()),
  'cloud.mfaEnroll': def('user', empty, (_ctx, _i, core) => requireCloud(core).mfaEnroll()),
  'cloud.mfaEnrollVerify': def('user', z.object({ factorId: z.string().max(100), code: z.string().trim().regex(/^\d{6}$/) }), async (_ctx, i, core) => {
    try {
      return await requireCloud(core).mfaEnrollVerify(i.factorId, i.code);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message, { code: (e as Error).message });
    }
  }),
  'cloud.requireMfa': def('owner', z.object({ on: z.boolean() }), async (_ctx, i, core) => {
    try {
      return await requireCloud(core).setRequireMfa(i.on);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message);
    }
  }),
  'cloud.invite': def('owner', z.object({ userId: S.id, email: z.string().trim().email().max(200) }), async (ctx, i, core) => {
    const u = ctx.db.get<{ display_name: string; permissions: string; role: string }>('SELECT display_name, permissions, role FROM users WHERE id = ?', [i.userId]);
    if (!u || u.role !== 'consultant') throw new AppError('VALIDATION', 'اختر حساب مستشار');
    try {
      return await requireCloud(core).inviteMember({ email: i.email, localUserId: i.userId, displayName: u.display_name, permissions: JSON.parse(u.permissions) });
    } catch (e) {
      throw new AppError('CONFLICT', (e as Error).message);
    }
  }),
  'cloud.conflicts': def('user', empty, (_ctx, _i, core) => requireCloud(core).conflicts()),
  'cloud.resolveConflict': def('user', z.object({ id: S.id, keep: z.enum(['server', 'device']) }), (ctx, i, core) =>
    requireCloud(core).resolveConflict(i.id, i.keep, (tbl, rid, fields) => {
      const t = tbl.split('$')[0];
      const keys = t === 'case_analysis' ? ['case_id'] : ['id'];
      const sets = Object.keys(fields).filter((k) => /^[a-z_]+$/.test(k));
      if (!sets.length) return;
      ctx.db.run(`UPDATE ${t} SET ${sets.map((k) => `${k} = ?`).join(', ')} WHERE ${keys.map((k) => `${k} = ?`).join(' AND ')}`, [...sets.map((k) => (typeof fields[k] === 'object' && fields[k] !== null ? JSON.stringify(fields[k]) : fields[k])), ...rid.split('|')] as never);
    }),
  ),
  'cloud.blobState': def('user', z.object({ versionIds: z.array(S.id).max(500) }), (_ctx, i, core) => {
    const c = { blobs: activeBlobs(core) };
    c.blobs?.scan();
    return Object.fromEntries(i.versionIds.map((v) => [v, c.blobs?.state(v) ?? null]));
  }, { passive: true }),
  'cloud.blobPin': def('user', z.object({ versionId: S.id, pinned: z.boolean() }), async (_ctx, i, core) => {
    const c = { blobs: activeBlobs(core) };
    c.blobs!.setPinned(i.versionId, i.pinned);
    if (i.pinned) await c.blobs!.download(i.versionId).catch(() => undefined);
    return c.blobs!.state(i.versionId);
  }),
  'cloud.blobEvict': def('user', z.object({ versionId: S.id }), async (_ctx, i, core) => {
    const c = { blobs: activeBlobs(core) };
    await c.blobs!.evict(i.versionId);
    return c.blobs!.state(i.versionId);
  }),

  // ———— خادم المكتب المحلي (جهاز المكتب الدائم) ————
  'hub.state': def('owner', empty, (_ctx, _i, core) => (core.hub ? core.hub.state() : null), { passive: true }),
  'hub.enable': def('owner', z.object({ port: z.number().int().min(1024).max(65535).default(8787) }), async (_ctx, i, core) => {
    if (!core.hub) throw new AppError('INTERNAL', 'خادم المكتب غير متاح في هذا الإصدار');
    if (core.hubClient?.linked()) throw new AppError('CONFLICT', 'هذا الجهاز مرتبط بجهاز مكتب آخر؛ لا يكون خادمًا في الوقت نفسه.');
    try {
      await core.hub.enable(i.port);
    } catch (e) {
      throw new AppError('STORAGE', `تعذر تشغيل خادم المكتب على المنفذ ${i.port}: ${(e as Error).message}`);
    }
    return core.hub.state();
  }),
  'hub.disable': def('owner', empty, async (_ctx, _i, core) => {
    await core.hub?.disable();
    return core.hub?.state() ?? null;
  }),
  'hub.setGmail': def('owner', z.object({ user: z.string().trim().email().max(200), appPassword: z.string().trim().min(16).max(40) }), async (_ctx, i, core) => {
    if (!core.hub) throw new AppError('INTERNAL', 'خادم المكتب غير متاح');
    await core.hub.setGmail(i.user, i.appPassword);
    return core.hub.state();
  }),
  'hub.sendTest': def('owner', z.object({ to: z.string().trim().email().max(200) }), async (_ctx, i, core) => {
    try {
      await core.hub!.sendTest(i.to);
    } catch (e) {
      throw new AppError('STORAGE', `تعذر الإرسال: ${(e as Error).message}. تأكد من البريد وكلمة مرور التطبيق من حساب Google.`);
    }
    return { ok: true };
  }),
  'hub.setUserEmail': def('owner', z.object({ userId: S.id, email: z.string().trim().email().max(200).nullable() }), (_ctx, i, core) => {
    core.hub!.setUserEmail(i.userId, i.email);
    return core.hub!.state();
  }),
  'hub.setPublicUrl': def('owner', z.object({ url: z.string().trim().url().max(300).nullable() }), (_ctx, i, core) => {
    core.hub!.setPublicUrl(i.url);
    return core.hub!.state();
  }),
  'hub.createAgentToken': def('owner', empty, (ctx, _i, core) => {
    if (!core.hub?.running()) throw new AppError('CONFLICT', 'شغّل خادم المكتب أولًا');
    return { token: core.hub.createAgentToken(ctx.user!.id), url: `http://127.0.0.1:${core.hub.port()}` };
  }),
  'hub.setUserWhatsapp': def('owner', z.object({ userId: S.id, phone: z.string().trim().max(30).nullable() }), (_ctx, i, core) => {
    try {
      core.hub!.setUserWhatsapp(i.userId, i.phone);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message);
    }
    return core.hub!.state();
  }),
  'hub.revokeDevice': def('owner', byId, (_ctx, i, core) => {
    core.hub!.revokeDevice(i.id);
    return core.hub!.state();
  }),

  // ———— ربط هذا الجهاز (الماك) بخادم المكتب ————
  'hub.clientState': def('user', empty, (_ctx, _i, core) => ({ linked: !!core.hubClient?.linked(), url: core.hubClient?.hubUrl() ?? null, status: core.hubClient?.getStatus() ?? null }), { passive: true }),
  'hub.linkStart': def('owner', z.object({ url: z.string().trim().max(300), username: z.string().trim().min(1).max(100), password: z.string().min(1).max(200) }), async (ctx, i, core) => {
    if (!core.hubClient) throw new AppError('INTERNAL', 'الربط غير متاح في هذا الإصدار');
    if (core.hub?.running()) throw new AppError('CONFLICT', 'هذا الجهاز يعمل خادمًا للمكتب؛ لا يُربط بجهاز آخر.');
    try {
      return await core.hubClient.linkStart(i.url, i.username, i.password);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message, { password: (e as Error).message });
    }
  }),
  'hub.linkVerify': def('owner', z.object({ url: z.string().trim().max(300), challengeId: S.id, code: z.string().trim().regex(/^\d{6}$/, 'أدخل الرمز المكون من 6 أرقام') }), async (ctx, i, core) => {
    const c = core.hubClient;
    if (!c) throw new AppError('INTERNAL', 'الربط غير متاح');
    // نسخة احتياطية كاملة لبيانات هذا الجهاز قبل استبدالها بنسخة جهاز المكتب — تبقى على هذا الجهاز
    const backupFile = path.join(ctx.paths.autoBackupsDir, `قبل-الربط-بجهاز-المكتب-${ctx.now().toISOString().replace(/[:.]/g, '-')}.lobk`);
    await backup.writePackage(ctx.db, ctx.paths, backupFile, { appVersion: runtime.appVersion, createdBy: ctx.user!.username, now: ctx.now() });
    let r;
    try {
      r = await c.linkVerify(i.url, i.challengeId, i.code);
    } catch (e) {
      throw new AppError('VALIDATION', (e as Error).message, { code: (e as Error).message });
    }
    // حسابات هذا الجهاز استُبدلت بحسابات المكتب: يدخل المستخدم بحسابه في المكتب
    core.sessions.clear();
    return { ...r, backupFile };
  }),
  'hub.syncNow': def('user', empty, async (_ctx, _i, core) => {
    try {
      return await core.hubClient!.syncNow();
    } catch (e) {
      throw new AppError('STORAGE', `تعذرت المزامنة الآن: ${(e as Error).message}. التعديلات محفوظة على هذا الجهاز وستُرسل لاحقًا.`);
    }
  }),
  'hub.unlink': def('owner', empty, async (_ctx, _i, core) => {
    await core.hubClient?.unlink();
    return { ok: true };
  }),

  // ———— التكامل الاختياري ————
  'integration.state': def('owner', empty, (ctx) => integration.integrationState(ctx)),
  'integration.setEnabled': def('owner', z.object({ enabled: z.boolean(), acknowledged: z.boolean().default(false) }), (ctx, i) => integration.setIntegrationEnabled(ctx, i)),
  'integration.createToken': def('owner', S.integrationTokenInput, (ctx, i) => integration.createIntegrationToken(ctx, i)),
  'integration.revokeToken': def('owner', byId, (ctx, i) => integration.revokeIntegrationToken(ctx, i)),
  'integration.accessLog': def('owner', empty, (ctx) => integration.integrationAccessLog(ctx)),
};

export type Registry = typeof REGISTRY;
export type MethodName = keyof Registry;
export type MethodInput<K extends MethodName> = z.input<Registry[K]['schema']>;
export type MethodOutput<K extends MethodName> = Awaited<ReturnType<Registry[K]['handler']>>;
