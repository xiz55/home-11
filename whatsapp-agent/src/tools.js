// أدوات Claude: قراءة المهام والاستشارات والاجتماعات والمواعيد وإضافتها وتعديلها في برنامج المكتب.
// قاعدة التأكيد مطبقة في الكود (لا تعتمد على النموذج): تغيير موعد أو وقت، أو المسؤول، أو إلغاء/تأجيل/عدم حضور
// لا يُنفّذ إلا بعد ردّ «تأكيد» من أحد الأعضاء. لا توجد أي أداة حذف.
import { riyadh, addDays } from './time.js';

const s = (description, extra = {}) => ({ type: 'string', description, ...extra });
const DATE = s('تاريخ بصيغة YYYY-MM-DD (ميلادي، بتوقيت الرياض)');
const TIME = s('وقت بصيغة HH:MM بنظام 24 ساعة');

export const TOOL_DEFS = [
  {
    name: 'get_agenda',
    description: 'جدول المكتب بين تاريخين: الجلسات والاستشارات والاجتماعات والمهام والمواعيد النهائية، مع المسؤول عن كل منها.',
    input_schema: { type: 'object', properties: { from: DATE, to: DATE, member_name: s('اختياري: اسم عضو لعرض ما يخصه فقط') }, required: ['from', 'to'] },
  },
  {
    name: 'list_tasks',
    description: 'قائمة المهام. status: open (المفتوحة، الافتراضي) أو overdue (المتأخرة) أو done أو all.',
    input_schema: { type: 'object', properties: { status: s('open|overdue|done|all'), assignee_name: s('اختياري: اسم المسؤول'), query: s('اختياري: كلمة بحث') } },
  },
  {
    name: 'create_task',
    description: 'إضافة مهمة جديدة.',
    input_schema: {
      type: 'object',
      properties: {
        title: s('عنوان المهمة'),
        description: s('تفاصيل اختيارية'),
        due_date: DATE,
        due_time: TIME,
        assignee_name: s('اسم العضو المسؤول'),
        case_id: s('معرّف القضية إن كانت مرتبطة (من find_cases)'),
        priority: s('low|normal|high|urgent'),
      },
      required: ['title'],
    },
  },
  {
    name: 'update_task',
    description: 'تعديل مهمة موجودة (العنوان، التفاصيل، الاستحقاق، المسؤول، الأولوية). تغيير الاستحقاق أو المسؤول يحتاج تأكيدًا.',
    input_schema: {
      type: 'object',
      properties: { task_id: s('معرّف المهمة'), title: s(''), description: s(''), due_date: DATE, due_time: TIME, assignee_name: s(''), priority: s('low|normal|high|urgent') },
      required: ['task_id'],
    },
  },
  {
    name: 'set_task_status',
    description: 'تغيير حالة مهمة: pending (بانتظار البدء) | in_progress (قيد العمل) | waiting_other (بانتظار طرف آخر) | done (مكتملة).',
    input_schema: { type: 'object', properties: { task_id: s(''), status: s('pending|in_progress|waiting_other|done') }, required: ['task_id', 'status'] },
  },
  {
    name: 'find_cases',
    description: 'البحث عن قضية برقم الملف أو العنوان أو اسم العميل أو الخصم.',
    input_schema: { type: 'object', properties: { query: s('نص البحث') }, required: ['query'] },
  },
  {
    name: 'find_clients',
    description: 'البحث عن عميل بالاسم أو الجوال.',
    input_schema: { type: 'object', properties: { query: s('نص البحث') }, required: ['query'] },
  },
  {
    name: 'list_consultations',
    description: 'الاستشارات القانونية بين تاريخين أو بالبحث.',
    input_schema: { type: 'object', properties: { from: DATE, to: DATE, query: s('اختياري') } },
  },
  {
    name: 'create_consultation',
    description: 'إضافة استشارة. لعميل مسجل استخدم client_id (من find_clients)، أو لشخص جديد new_contact_name وnew_contact_phone.',
    input_schema: {
      type: 'object',
      properties: {
        title: s('موضوع الاستشارة'),
        client_id: s(''),
        new_contact_name: s(''),
        new_contact_phone: s(''),
        date: DATE,
        time: TIME,
        duration_min: { type: 'integer', description: 'المدة بالدقائق (افتراضي 30)' },
        method: s('phone|in_person|video'),
        responsible_name: s('اسم المسؤول'),
        location: s(''),
        description: s(''),
      },
      required: ['title', 'date', 'time', 'method'],
    },
  },
  {
    name: 'update_consultation',
    description: 'تعديل استشارة: الوقت أو التاريخ أو المدة أو المسؤول أو الحالة (pending|confirmed|done|no_show|cancelled) أو المكان. تغيير الموعد أو المسؤول أو الإلغاء يحتاج تأكيدًا.',
    input_schema: {
      type: 'object',
      properties: {
        consultation_id: s(''),
        date: DATE,
        time: TIME,
        duration_min: { type: 'integer' },
        responsible_name: s(''),
        status: s('pending|confirmed|done|no_show|cancelled'),
        location: s(''),
        reason: s('سبب التعديل'),
      },
      required: ['consultation_id'],
    },
  },
  {
    name: 'list_meetings',
    description: 'الاجتماعات بين تاريخين أو بالبحث.',
    input_schema: { type: 'object', properties: { from: DATE, to: DATE, query: s('اختياري') } },
  },
  {
    name: 'create_meeting',
    description: 'إضافة اجتماع.',
    input_schema: {
      type: 'object',
      properties: {
        title: s(''),
        date: DATE,
        start_time: TIME,
        end_time: TIME,
        method: s('phone|in_person|video'),
        responsible_name: s(''),
        client_id: s('اختياري'),
        case_id: s('اختياري'),
        location: s(''),
        agenda: s(''),
      },
      required: ['title', 'date', 'start_time', 'end_time', 'method'],
    },
  },
  {
    name: 'update_meeting',
    description: 'تعديل اجتماع: التاريخ أو الوقت أو المسؤول أو الحالة (pending|confirmed|held|postponed|cancelled) أو المكان. تغيير الموعد أو المسؤول أو الإلغاء/التأجيل يحتاج تأكيدًا.',
    input_schema: {
      type: 'object',
      properties: {
        meeting_id: s(''),
        date: DATE,
        start_time: TIME,
        end_time: TIME,
        responsible_name: s(''),
        status: s('pending|confirmed|held|postponed|cancelled'),
        location: s(''),
        reason: s('سبب التعديل'),
      },
      required: ['meeting_id'],
    },
  },
];

const norm = (t) =>
  String(t ?? '')
    .replace(/[ً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

/** يجد العضو بالاسم (مطابقة جزئية). يرمي خطأً واضحًا إن لم يجده أو تعدد. */
export function resolveUser(users, name) {
  if (!name) return null;
  const n = norm(name);
  const hits = users.filter((u) => norm(u.displayName ?? u.name).includes(n) || n.includes(norm(u.displayName ?? u.name)));
  if (hits.length === 1) return hits[0];
  if (!hits.length) throw new Error(`لا يوجد مستخدم باسم «${name}». المستخدمون: ${users.map((u) => u.displayName ?? u.name).join('، ')}`);
  throw new Error(`الاسم «${name}» يطابق أكثر من مستخدم: ${hits.map((u) => u.displayName ?? u.name).join('، ')}. حدد الاسم كاملًا.`);
}

const DANGER_STATUS = new Set(['cancelled', 'no_show', 'postponed']);

/** هل يحتاج الإجراء تأكيدًا؟ يعيد وصفًا عربيًا للتأكيد، أو null. */
export function confirmationNeeded(tool, input) {
  if (tool === 'update_task' && (input.due_date || input.due_time || input.assignee_name)) return 'تغيير استحقاق أو مسؤول مهمة';
  if (tool === 'update_consultation' && (input.date || input.time || input.duration_min || input.responsible_name || DANGER_STATUS.has(input.status))) return 'تعديل موعد أو مسؤول أو حالة استشارة';
  if (tool === 'update_meeting' && (input.date || input.start_time || input.end_time || input.responsible_name || DANGER_STATUS.has(input.status))) return 'تعديل موعد أو مسؤول أو حالة اجتماع';
  return null;
}

const brief = (list, n = 40) => (Array.isArray(list) ? list.slice(0, n) : list);

/** ينفّذ أداة على برنامج المكتب بصلاحيات العضو (phone). */
export async function runTool(office, tool, input, { phone, context, now = new Date() }) {
  const call = (ch, p) => office.call(phone, ch, p, context);
  let users;
  const userId = async (name) => {
    if (!name) return null;
    users ??= await call('users.assignable', {});
    return resolveUser(users, name).id;
  };
  const today = riyadh(now).date;
  switch (tool) {
    case 'get_agenda': {
      const ev = await call('calendar.events', { from: input.from, to: input.to, responsibleUserId: await userId(input.member_name) });
      return brief(ev.map((e) => ({ kind: e.kind, title: e.title, date: e.date, time: e.time, ref: e.refNo ?? e.fileNo, client: e.clientName, responsible: e.responsible, status: e.status, location: e.location, id: e.id })), 80);
    }
    case 'list_tasks': {
      const t = await call('tasks.list', { status: input.status || 'open', assigneeUserId: await userId(input.assignee_name), q: input.query || null });
      return brief(t.map((x) => ({ id: x.id, title: x.title, due: x.dueDate, time: x.dueTime, assignee: x.assigneeName, status: x.status, priority: x.priority, overdue: x.overdue, case: x.caseFileNo ? `${x.caseFileNo} ${x.caseTitle ?? ''}` : null })), 60);
    }
    case 'create_task': {
      const r = await call('tasks.create', {
        title: input.title,
        description: input.description || null,
        dueDate: input.due_date || null,
        dueTime: input.due_time || null,
        assigneeUserId: await userId(input.assignee_name),
        caseId: input.case_id || null,
        priority: input.priority || 'normal',
      });
      return { ok: true, id: r.id };
    }
    case 'update_task': {
      const all = await call('tasks.list', { status: 'all', q: null });
      const t = all.find((x) => x.id === input.task_id);
      if (!t) throw new Error('المهمة غير موجودة أو ليست ضمن صلاحياتك');
      await call('tasks.update', {
        id: t.id,
        title: input.title ?? t.title,
        description: input.description ?? t.description,
        clientId: t.clientId,
        caseId: t.caseId,
        stageId: t.stageId,
        hearingId: t.hearingId,
        consultationId: t.consultationId,
        meetingId: t.meetingId,
        assigneeUserId: input.assignee_name ? await userId(input.assignee_name) : t.assigneeUserId,
        dueDate: input.due_date ?? t.dueDate,
        dueTime: input.due_time ?? t.dueTime,
        priority: input.priority ?? t.priority,
        status: t.status,
      });
      return { ok: true };
    }
    case 'set_task_status':
      await call('tasks.setStatus', { id: input.task_id, status: input.status });
      return { ok: true };
    case 'find_cases': {
      const r = await call('cases.list', { q: input.query });
      const rows = r.items ?? r;
      return brief(rows.map((c) => ({ id: c.id, fileNo: c.fileNo, title: c.title, client: c.clientName, status: c.status, court: c.court })), 20);
    }
    case 'find_clients': {
      const r = await call('clients.list', { q: input.query });
      const rows = r.items ?? r;
      return brief(rows.map((c) => ({ id: c.id, name: c.name, kind: c.kind, clientNo: c.clientNo })), 20);
    }
    case 'list_consultations': {
      const r = await call('consultations.list', { from: input.from || today, to: input.to || addDays(today, 30), q: input.query || null });
      const rows = r.items ?? r;
      return brief(rows.map((c) => ({ id: c.id, ref: c.refNo, title: c.title, client: c.clientName, date: c.date, time: c.time, method: c.method, responsible: c.responsibleName, status: c.status })), 40);
    }
    case 'create_consultation': {
      const r = await call('consultations.create', {
        clientId: input.client_id || null,
        newContact: !input.client_id && input.new_contact_name ? { kind: 'individual', name: input.new_contact_name, phone: input.new_contact_phone || '' } : null,
        confirmNewContact: true,
        title: input.title,
        description: input.description || null,
        method: input.method,
        date: input.date,
        time: input.time,
        durationMin: input.duration_min || 30,
        location: input.location || null,
        responsibleUserId: await userId(input.responsible_name),
        status: 'pending',
      });
      return { ok: true, id: r.id, ref: r.refNo };
    }
    case 'update_consultation': {
      const changes = { date: input.date, time: input.time, durationMin: input.duration_min, status: input.status, location: input.location };
      if (input.responsible_name) changes.responsibleUserId = await userId(input.responsible_name);
      await call('agent.patchConsultation', { id: input.consultation_id, changes, changeReason: input.reason || 'تعديل بطلب عبر واتساب' });
      return { ok: true };
    }
    case 'list_meetings': {
      const r = await call('meetings.list', { from: input.from || today, to: input.to || addDays(today, 30), q: input.query || null });
      const rows = r.items ?? r;
      return brief(rows.map((m) => ({ id: m.id, ref: m.refNo, title: m.title, date: m.date, start: m.startTime, end: m.endTime, responsible: m.responsibleName, status: m.status })), 40);
    }
    case 'create_meeting': {
      const r = await call('meetings.create', {
        clientId: input.client_id || null,
        newContact: null,
        title: input.title,
        caseId: input.case_id || null,
        participants: [],
        responsibleUserId: await userId(input.responsible_name),
        method: input.method,
        date: input.date,
        startTime: input.start_time,
        endTime: input.end_time,
        location: input.location || null,
        agenda: input.agenda || null,
        status: 'pending',
      });
      return { ok: true, id: r.id, ref: r.refNo };
    }
    case 'update_meeting': {
      const changes = { date: input.date, startTime: input.start_time, endTime: input.end_time, status: input.status, location: input.location };
      if (input.responsible_name) changes.responsibleUserId = await userId(input.responsible_name);
      await call('agent.patchMeeting', { id: input.meeting_id, changes, changeReason: input.reason || 'تعديل بطلب عبر واتساب' });
      return { ok: true };
    }
    default:
      throw new Error(`أداة غير معروفة: ${tool}`);
  }
}
