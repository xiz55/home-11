// البريد الداخلي — ببيانات خيالية: الإرسال لمستخدم أو للجميع، عدد غير المقروء، الخصوصية، الردود، الأرشفة.
import { describe, it, expect, beforeAll } from 'vitest';
import { call, callErr, makeCore, seedCompany, setupOwner, CONSULTANT } from './helpers';

describe('البريد الداخلي', () => {
  const { core } = makeCore();
  let s = '';
  const S2 = 'S-c1';
  const S3 = 'S-c2';
  let ownerId = '';
  let c1 = '';
  let c2 = '';
  let caseId = '';

  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    ownerId = (await call(core, s, 'auth.me')).id;
    const ids = await seedCompany(core, s);
    caseId = ids.laborId;
    c1 = (await call(core, s, 'users.create', { ...CONSULTANT, permissions: [] })).id;
    c2 = (await call(core, s, 'users.create', { displayName: 'موظفة خيالية', username: 'staff2', password: 'Staff#Pass2026', permissions: [] })).id;
    await call(core, S2, 'auth.login', { username: CONSULTANT.username, password: CONSULTANT.password });
    await call(core, S3, 'auth.login', { username: 'staff2', password: 'Staff#Pass2026' });
  });

  it('1) رسالة لمستخدم واحد: تصله وحده ويظهر له عدد غير المقروء 1', async () => {
    const r = await call(core, s, 'messages.send', { recipientIds: [c1], subject: 'مراجعة المذكرة', body: 'أرجو مراجعة مذكرة الرد قبل الخميس.', caseId });
    expect(r.recipients).toBe(1);
    expect((await call(core, S2, 'messages.unreadCount')).unread).toBe(1);
    expect((await call(core, S3, 'messages.unreadCount')).unread).toBe(0);
    expect(await call(core, S3, 'messages.list', { box: 'inbox' })).toHaveLength(0);
    const inbox = await call(core, S2, 'messages.list', { box: 'inbox' });
    expect(inbox[0]).toMatchObject({ subject: 'مراجعة المذكرة', senderId: ownerId, unread: true });
    // غير المستلم لا يفتحها، حتى بمعرّفها
    expect((await callErr(core, S3, 'messages.open', { id: r.id })).code).toBe('NOT_FOUND');
  });

  it('2) فتح الرسالة يعلّمها مقروءة ويظهر للمرسل «قرأها 1 من 1»؛ القضية لا تظهر لمن لا يملك الوصول إليها', async () => {
    const [m] = await call(core, S2, 'messages.list', { box: 'inbox' });
    const t = await call(core, S2, 'messages.open', { id: m.id });
    expect(t.messages[0].body).toContain('مذكرة الرد');
    expect(t.messages[0].case).toBeNull();
    expect((await call(core, S2, 'messages.unreadCount')).unread).toBe(0);
    const sent = await call(core, s, 'messages.list', { box: 'sent' });
    expect(sent[0].recipients).toEqual([{ id: c1, name: CONSULTANT.displayName, read: true }]);
    expect((await call(core, s, 'messages.open', { id: m.id })).messages[0].case.id).toBe(caseId);
  });

  it('3) «الجميع»: تصل لكل المستخدمين النشطين عدا المرسل', async () => {
    const r = await call(core, S2, 'messages.send', { toAll: true, subject: 'اجتماع الأحد', body: 'اجتماع المكتب الأحد 9 صباحًا.' });
    expect(r.recipients).toBe(2);
    expect((await call(core, s, 'messages.unreadCount')).unread).toBe(1);
    expect((await call(core, S3, 'messages.unreadCount')).unread).toBe(1);
    expect((await call(core, S2, 'messages.unreadCount')).unread).toBe(0);
  });

  it('4) الرد يبقى في السلسلة نفسها، ويعيدها إلى الوارد إن كانت مؤرشفة', async () => {
    const [m] = await call(core, S2, 'messages.list', { box: 'sent' });
    await call(core, S3, 'messages.open', { id: m.id });
    await call(core, S2, 'messages.archive', { id: m.id, archived: false }).catch(() => undefined);
    const [orig] = await call(core, s, 'messages.list', { box: 'inbox', query: 'اجتماع' });
    await call(core, s, 'messages.open', { id: orig.id });
    await call(core, S3, 'messages.archive', { id: m.id, archived: true });
    expect(await call(core, S3, 'messages.list', { box: 'archive' })).toHaveLength(1);
    const rep = await call(core, s, 'messages.send', { recipientIds: [c1, c2], subject: '', body: 'تم، سأحضر.', replyTo: m.id });
    expect(rep.threadId).toBe(m.id);
    const t = await call(core, S2, 'messages.open', { id: rep.id });
    expect(t.messages.map((x: { body: string }) => x.body)).toEqual(['اجتماع المكتب الأحد 9 صباحًا.', 'تم، سأحضر.']);
    expect(t.subject).toBe('اجتماع الأحد');
    expect(await call(core, S3, 'messages.list', { box: 'archive' })).toHaveLength(0);
    expect((await call(core, S3, 'messages.list', { box: 'inbox' })).some((x: { subject: string }) => x.subject === 'رد: اجتماع الأحد')).toBe(true);
  });

  it('5) التحقق: دون مستلم أو لمستخدم غير موجود أو دون نص يُرفض', async () => {
    expect((await callErr(core, s, 'messages.send', { recipientIds: [], subject: 'س', body: 'ن' })).code).toBe('VALIDATION');
    expect((await callErr(core, s, 'messages.send', { recipientIds: ['00000000-0000-4000-8000-000000000000'], subject: 'س', body: 'ن' })).code).toBe('VALIDATION');
    expect((await callErr(core, s, 'messages.send', { recipientIds: [c1], subject: 'س', body: '' })).code).toBe('VALIDATION');
    expect((await callErr(core, s, 'messages.send', { recipientIds: [c1], subject: '', body: 'ن' })).code).toBe('VALIDATION');
  });
});

describe('رسائل المهام والأداء الوظيفي', () => {
  const { core, clock } = makeCore();
  let s = '';
  const S2 = 'S-p1';
  let c1 = '';

  beforeAll(async () => {
    s = (await setupOwner(core)).session;
    c1 = (await call(core, s, 'users.create', { ...CONSULTANT, permissions: [] })).id;
    await call(core, S2, 'auth.login', { username: CONSULTANT.username, password: CONSULTANT.password });
  });

  it('1) رسالة «مهمة»: تُنشأ مهمة للمستلم، ويحدد حالتها فيصل للمرسل إشعار في السلسلة نفسها', async () => {
    const today = new Date(clock.now().getTime() + 3 * 3600_000).toISOString().slice(0, 10);
    const r = await call(core, s, 'messages.send', { recipientIds: [c1], subject: 'إعداد لائحة اعتراضية', body: 'أعد اللائحة وأرفقها.', task: { dueDate: today, dueTime: null, priority: 'high' } });
    const t = await call(core, S2, 'messages.open', { id: r.id });
    expect(t.messages[0].task).toMatchObject({ status: 'pending', dueDate: today, priority: 'high' });
    const tasks = await call(core, S2, 'tasks.list', { assigneeUserId: c1 });
    expect((tasks.items ?? tasks).some((x: { title: string }) => x.title === 'إعداد لائحة اعتراضية')).toBe(true);
    expect((await call(core, s, 'messages.unreadCount')).unread).toBe(0);
    await call(core, S2, 'messages.setTaskStatus', { messageId: r.id, status: 'in_progress' });
    expect((await call(core, s, 'messages.unreadCount')).unread).toBe(1);
    await call(core, S2, 'messages.setTaskStatus', { messageId: r.id, status: 'done' });
    const ot = await call(core, s, 'messages.open', { id: r.id });
    expect(ot.messages.map((m: { body: string }) => m.body)).toEqual(['أعد اللائحة وأرفقها.', '⏳ تحت الإجراء: إعداد لائحة اعتراضية', '✅ تم الانتهاء: إعداد لائحة اعتراضية']);
    expect(ot.messages[0].recipients[0].task.status).toBe('done');
    // غير المستلم لا يغيّر حالتها
    expect((await callErr(core, s, 'messages.setTaskStatus', { messageId: r.id, status: 'pending' })).code).toBe('NOT_FOUND');
  });

  it('2) إكمال المهمة من صفحة «المهام» يرسل الإشعار أيضًا', async () => {
    const r = await call(core, s, 'messages.send', { recipientIds: [c1], subject: 'مراجعة العقد', body: 'راجع العقد.', task: { dueDate: '2020-01-01', dueTime: null, priority: 'normal' } });
    const taskId = (await call(core, S2, 'messages.open', { id: r.id })).messages[0].task.id;
    await call(core, S2, 'tasks.setStatus', { id: taskId, status: 'done' });
    const ot = await call(core, s, 'messages.open', { id: r.id });
    expect(ot.messages.at(-1).body).toBe('✅ تم الانتهاء: مراجعة العقد');
  });

  it('3) الأداء الوظيفي: صاحب المكتب يرى الجميع، والموظف يرى نفسه فقط؛ المنجز في موعده والمتأخر', async () => {
    await call(core, s, 'messages.send', { recipientIds: [c1], subject: 'مهمة متأخرة', body: 'ن', task: { dueDate: '2020-01-01', dueTime: null, priority: 'normal' } });
    const o = await call(core, s, 'performance.summary', { period: 'all' });
    const p = o.people.find((x: { userId: string }) => x.userId === c1);
    expect(p).toMatchObject({ total: 3, done: 2, onTime: 1, late: 1, overdue: 1, open: 0, completionRate: 67, onTimeRate: 50 });
    expect(o.trend.at(-1).done).toBe(2);
    const mine = await call(core, S2, 'performance.summary', { period: 'month' });
    expect(mine.people).toHaveLength(1);
    expect(mine.detail.remaining.map((x: { title: string }) => x.title)).toEqual(['مهمة متأخرة']);
    expect(mine.detail.completed).toHaveLength(2);
    expect((await callErr(core, S2, 'performance.summary', { period: 'month', userId: (await call(core, s, 'auth.me')).id })).code).toBe('FORBIDDEN');
  });
});
