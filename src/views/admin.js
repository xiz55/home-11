'use strict';
const { html, paragraphs, raw } = require('../html');
const ar = require('../ar');
const { page } = require('./layout');
const S = require('../settings');
const A = require('../availability');
const B = require('../bookings');
const time = require('../time');
const V = require('../validate');
const files = require('../files');

// العنصر الثالث: null للجميع، 'admin' للمدير فقط، أو اسم صلاحية
const NAV = [
  ['/admin', 'لوحة اليوم', null],
  ['/admin/bookings', 'الحجوزات', null],
  ['/admin/calendar', 'التقويم', null],
  ['/admin/free', 'المجانية والسعة', 'admin'],
  ['/admin/schedule', 'أيام العمل والإجازات', 'admin'],
  ['/admin/team', 'الفريق والتوافر', 'admin'],
  ['/admin/payments', 'المدفوعات', 'payments'],
  ['/admin/settings', 'الأسعار والنصوص', 'admin'],
  ['/admin/integrations', 'التكاملات', 'admin'],
  ['/admin/account', 'حسابي', null],
];
const PERM_LABELS = require('../perms').PERMS;
const ROLE = { admin: 'مدير', consultant: 'مستشار' };
const DOW_OPTS = time.DAY_NAMES.map((n, i) => [i, n]);

const csrf = (ctx) => html`<input type="hidden" name="_csrf" value="${ctx.csrf}">`;
const statusTag = (st) => html`<span class="tag s-${st}">${B.STATUS_LABEL[st] || st}</span>`;
const conflictTag = (c) => html`<span class="tag c-${c}">${{ pending: 'تعارض: لم يُراجع', clear: 'لا تعارض', conflict: 'يوجد تعارض' }[c]}</span>`;
const payTag = (p) => (p ? html`<span class="tag">${B.PAYMENT_STATUS_LABEL[p.status] || p.status}</span>` : '');
const phoneLink = (p) => html`<a href="tel:+${p}" class="ltr">${V.displayPhone(p)}</a>`;
const when = (b) =>
  b.kind === 'free'
    ? `${time.fmtDate(b.free_date, { year: false })} — ${A.PERIOD_LABEL[b.free_period]}`
    : b.start_at ? `${time.fmtDate(time.dateStr(b.start_at), { year: false })} ${time.fmtTime(b.start_at)}` : '';
const sar = (h) => (h == null ? '' : (h / 100).toFixed(2).replace(/\.00$/, ''));
// نوع الحجز مختصرًا: مجانية / موسعة / موسعة فورية / شاملة (— حضوري)
const typeLabel = (b) => (b.kind === 'free' ? 'مجانية'
  : B.isComp(b) ? `شاملة${b.attendance === 'in_person' ? ' — حضوري' : ''}`
    : b.mode === 'instant' ? 'موسعة فورية' : 'موسعة');
const pkgTags = (b) => html`${b.mode === 'instant' ? html` <span class="tag gold">فورية</span>` : ''}${B.isComp(b) ? html` <span class="tag gold">شاملة</span>` : ''}${b.attendance === 'in_person' ? html` <span class="tag">حضوري</span>` : ''}`;

function layout(ctx, title, body, { refresh = false } = {}) {
  const isAdmin = ctx.user.role === 'admin';
  const content = html`
<header class="admin-top"><div class="wrap">
  <a class="brand" href="/admin"><img src="/img/emblem.png" alt=""><strong>لوحة إدارة المكتب</strong></a>
  <div class="who"><span>${ctx.user.name} — ${ROLE[ctx.user.role]}${ctx.user.is_booking_manager ? ' (مسؤول الحجوزات)' : ''}</span>
    <form method="post" action="/admin/logout">${csrf(ctx)}<button type="submit">خروج</button></form></div>
</div></header>
<nav class="admin-nav"><div class="wrap">
  ${NAV.filter((n) => isAdmin || !n[2] || (n[2] !== 'admin' && ctx.can(n[2]))).map(([href, label]) => html`<a href="${href}" class="${(href === '/admin' ? ctx.path === '/admin' : ctx.path.startsWith(href)) ? 'active' : ''}">${label}</a>`)}
</div></nav>
<main class="admin-main"><div class="wrap">
  ${ctx.flash ? html`<div class="alert ${ctx.flash.type === 'error' ? 'alert-error' : 'alert-success'}" role="status">${ctx.flash.msg}</div>` : ''}
  ${body}
</div></main>
${refresh ? raw('<span id="auto-refresh" hidden></span>') : ''}`;
  return page({ title, body: content, styles: ['/css/admin.css?v=1'], bodyClass: 'admin', noindex: true, scripts: ['/js/admin.js?v=1'] });
}

function loginPage({ error, email = '' }) {
  return page({
    title: 'تسجيل الدخول',
    bodyClass: 'admin',
    styles: ['/css/admin.css?v=1'],
    noindex: true,
    body: html`<div class="login-wrap"><form class="login-box" method="post" action="/admin/login">
      <img src="/img/logo.jpg" alt="شعار المكتب">
      <h1 class="section-title">دخول لوحة الإدارة</h1>
      ${error ? html`<div class="alert alert-error">${error}</div>` : ''}
      <div class="field"><label for="email">البريد الإلكتروني</label><input class="input" id="email" name="email" type="email" dir="ltr" autocomplete="username" required value="${email}"></div>
      <div class="field"><label for="password">كلمة المرور</label><input class="input" id="password" name="password" type="password" autocomplete="current-password" required></div>
      <button class="btn btn-primary btn-block" type="submit">دخول</button>
    </form></div>`,
  });
}

function readinessBox(rd) {
  return html`<div class="cardx"><h2>جاهزية التشغيل للحجز المدفوع</h2>
    ${rd.paidOpen
      ? html`<div class="alert alert-success">الحجز المدفوع مفعّل للعملاء${rd.mode === 'test' ? ' (وضع الاختبار — لا تُقبل مدفوعات حقيقية)' : ''}.</div>`
      : rd.paidReady
        ? html`<div class="alert alert-warn">الإعداد مكتمل، لكن الحجز المدفوع غير مفعّل للعملاء. فعّله من «الأسعار والنصوص».</div>`
        : html`<div class="alert alert-warn">قبول المدفوعات معطّل تلقائيًا حتى اكتمال البنود الإلزامية التالية. تظهر بطاقة الاستشارة الموسعة للعملاء بحالة «قيد التفعيل».</div>`}
    <ul class="checklist">${rd.checks.map((c) => html`<li class="${c.ok ? 'ok' : c.required ? 'bad' : 'opt'}"><span class="mark">${c.ok ? '✓' : c.required ? '✗' : '!'}</span>
      <div><strong>${c.label}</strong>${c.required ? '' : html` <span class="muted small">(اختياري)</span>`}${c.ok ? '' : html`<div class="muted small">${c.hint}</div>`}</div></li>`)}</ul>
  </div>`;
}

function attemptForms(ctx, b) {
  if (!ctx.can('free_calls')) return '';
  return html`<div class="actions">
    <form method="post" action="/admin/bookings/${b.id}/attempt" class="inline-form">${csrf(ctx)}<input type="hidden" name="back" value="${ctx.path}">
      <button class="btn btn-quiet btn-sm" name="outcome" value="no_answer">لم يرد</button>
      ${b.status !== 'in_progress' ? html`<button class="btn btn-quiet btn-sm" name="outcome" value="reached">تم الوصول</button>` : ''}
      <button class="btn btn-primary btn-sm" name="outcome" value="completed">اكتملت</button>
    </form></div>`;
}

function instantBox(ctx, me, inst) {
  if (!me.is_consultant || !me.accepts_paid || !ctx.can('instant')) return '';
  const on = me.instant_until && me.instant_until > time.now();
  const s = S.getAll();
  return html`<div class="cardx"><h2>الاستشارة الفورية «استشر الآن»</h2>
    ${!S.instantPossible(s) ? html`<div class="alert alert-warn">لا يمكن عرض «استشر الآن» للعملاء حتى يُفعَّل خيارها ويُعدّ Daily لإنشاء روابط الاجتماعات تلقائيًا.</div>` : ''}
    <p>حالتك: ${on ? html`<strong>متاح للاستشارة الفورية حتى ${time.fmtTime(me.instant_until)}</strong>` : 'غير متاح للاستشارة الفورية'}</p>
    <p class="muted small">يظهر خيار «استشر الآن» للعملاء فقط إذا كانت إتاحتك تغطي مدة الحجز المؤقت (${ar.minutes(s.hold_minutes)}) + مدة الاستشارة (${ar.minutes(s.paid_duration_min)}) كاملة دون تعارض. الحالة الآن للعملاء: <strong>${inst.available ? 'ظاهر' : 'غير ظاهر'}</strong>.</p>
    <form method="post" action="/admin/instant" class="inline-form">${csrf(ctx)}
      <select class="select input-sm" name="minutes">
        ${[90, 120, 180, 240].map((m) => html`<option value="${m}">متاح الآن لمدة ${m / 60} ساعة</option>`)}
      </select>
      <button class="btn btn-gold btn-sm" type="submit" name="action" value="on">تفعيل</button>
      ${on ? html`<button class="btn btn-quiet btn-sm" type="submit" name="action" value="off">إيقاف</button>` : ''}
    </form></div>`;
}

function dashboard(ctx, d) {
  const isAdmin = ctx.user.role === 'admin';
  return layout(
    ctx,
    'لوحة اليوم',
    html`<h1>لوحة اليوم — ${time.fmtDate(time.today())}</h1>
    ${d.attention.length ? html`<div class="cardx"><h2>تحتاج إجراء (${d.attention.length})</h2><div class="table-wrap"><table class="t">
      <tr><th>الحجز</th><th>العميل</th><th>الملاحظة</th><th>الحالة</th></tr>
      ${d.attention.map((b) => html`<tr><td><a href="/admin/bookings/${b.id}">${b.ref}</a></td><td>${b.client_name}</td><td>${b.needs_attention}</td><td>${statusTag(b.status)}</td></tr>`)}
    </table></div></div>` : ''}
    ${isAdmin && !d.readiness.paidOpen ? readinessBox(d.readiness) : ''}
    ${instantBox(ctx, d.me, d.instant)}
    <div class="periods-stack">
    ${d.periods.map((p) => html`<div class="cardx">
      <h2>الفترة ${A.PERIOD_NAME[p.period]} (${p.st.label})</h2>
      <div class="kpi">
        <div><span class="k">السعة</span><span class="v">${p.st.open ? p.st.capacity : '—'}</span></div>
        <div><span class="k">المحجوز</span><span class="v">${p.st.booked}</span></div>
        <div><span class="k">بانتظار الاتصال</span><span class="v">${p.st.waiting}</span></div>
        <div><span class="k">قائمة الانتظار</span><span class="v">${p.st.waitlist}</span></div>
      </div>
      ${!p.st.open ? html`<p class="muted">الفترة مغلقة (${({ closed_day: 'يوم إجازة', closed_period: 'مغلقة يدويًا', no_consultant: 'لا يوجد مستشار مناوب', disabled: 'الحجز المجاني متوقف', past: '' })[p.st.reason] || ''}).</p>` : ''}
      ${p.queue.length ? html`<div class="table-wrap"><table class="t">
        <tr><th>الترتيب</th><th>الحجز</th><th>العميل</th><th>المحاولات</th><th></th></tr>
        ${p.queue.map((b, i) => html`<tr>
          <td>${b.status === 'in_progress' ? html`<span class="tag s-in_progress">جارٍ</span>` : i + 1 - p.queue.filter((x, j) => j < i && x.status === 'in_progress').length}</td>
          <td class="nowrap"><a href="/admin/bookings/${b.id}">${b.ref}</a><div class="muted small">${b.category}</div></td>
          <td>${b.client_name}<div class="nowrap">${phoneLink(b.client_phone)}</div></td>
          <td>${b.call_attempts}</td>
          <td>${attemptForms(ctx, b)}</td></tr>`)}
      </table></div>` : html`<p class="muted">لا توجد اتصالات معلقة في هذه الفترة.</p>`}
    </div>`)}
    </div>
    <div class="cardx"><h2>الاستشارات المدفوعة اليوم <span class="muted small">(الموسعة والشاملة)</span></h2>
      ${d.paidToday.length ? html`<div class="table-wrap"><table class="t">
        <tr><th>الوقت</th><th>الحجز</th><th>العميل</th><th>الفريق</th><th>الحالة</th><th></th></tr>
        ${d.paidToday.map((b) => html`<tr><td class="nowrap">${time.fmtTime(b.start_at)} – ${time.fmtTime(b.end_at)}</td><td>${b.masked ? html`<span class="muted">محجوز</span>` : html`<a href="/admin/bookings/${b.id}">${b.ref}</a>`}${pkgTags(b)}</td>
          <td>${b.masked ? '—' : b.client_name}</td><td>${b.team}</td><td>${statusTag(b.status)}</td>
          <td>${b.isMember ? html`<a class="btn btn-gold btn-sm" href="/admin/bookings/${b.id}/join">دخول الاجتماع</a>` : ''}</td></tr>`)}
      </table></div>` : html`<p class="muted">لا توجد استشارات مدفوعة اليوم.</p>`}
    </div>
    <div class="cols">
      <div class="cardx"><h2>آراء مكتوبة مستحقة</h2>
        ${d.opinionsDue.length ? html`<ul class="checklist">${d.opinionsDue.map((b) => html`<li><span><a href="/admin/bookings/${b.id}">${b.ref}</a> — ${b.client_name} — الاستحقاق ${time.fmtDate(b.opinion_due_date, { year: false })} ${b.opinion_due_date < time.today() ? html`<span class="tag s-unreachable">متأخر</span>` : ''}</span></li>`)}</ul>` : html`<p class="muted">لا يوجد.</p>`}
      </div>
      <div class="cardx"><h2>أسئلة توضيحية بانتظار الرد</h2>
        ${d.followups.length ? html`<ul class="checklist">${d.followups.map((b) => html`<li><a href="/admin/bookings/${b.id}">${b.ref}</a> — ${b.client_name}</li>`)}</ul>` : html`<p class="muted">لا يوجد.</p>`}
      </div>
    </div>`,
    { refresh: true },
  );
}

function bookingsList(ctx, { rows, f }) {
  const opt = (v, label, cur) => html`<option value="${v}" ${cur === v ? 'selected' : ''}>${label}</option>`;
  return layout(ctx, 'الحجوزات', html`<h1>الحجوزات</h1>
  <form class="cardx form-grid" method="get" action="/admin/bookings">
    <div class="field"><label>النوع</label><select class="select input-sm" name="kind">${opt('', 'الكل', f.kind)}${opt('free', 'مجانية', f.kind)}${opt('paid', 'موسعة', f.kind)}${opt('comprehensive', 'شاملة', f.kind)}</select></div>
    <div class="field"><label>الحالة</label><select class="select input-sm" name="status">${opt('', 'الكل', f.status)}${Object.entries(B.STATUS_LABEL).map(([k, v]) => opt(k, v, f.status))}</select></div>
    <div class="field"><label>من تاريخ</label><input class="input input-sm" type="date" name="from" value="${f.from}"></div>
    <div class="field"><label>إلى تاريخ</label><input class="input input-sm" type="date" name="to" value="${f.to}"></div>
    <div class="field"><label>بحث (اسم، جوال، هوية، رقم حجز، طرف آخر)</label><input class="input input-sm" name="q" value="${f.q}"></div>
    <div class="field"><label>&nbsp;</label><button class="btn btn-primary btn-sm btn-block" type="submit">تصفية</button></div>
  </form>
  <div class="cardx table-wrap"><table class="t">
    <tr><th>الحجز</th><th>النوع</th><th>العميل</th><th>الموعد</th><th>الحالة</th><th>التعارض</th><th>الدفع</th></tr>
    ${rows.length ? rows.map((b) => html`<tr>
      <td><a href="/admin/bookings/${b.id}">${b.ref}</a>${b.needs_attention ? html` <span class="tag s-unreachable" title="${b.needs_attention}">!</span>` : ''}</td>
      <td>${typeLabel(b)}</td>
      <td>${b.client_name}<div class="muted small ltr">${V.displayPhone(b.client_phone)}</div></td>
      <td class="nowrap">${when(b)}</td><td>${statusTag(b.status)}</td><td>${conflictTag(b.conflict_status)}</td>
      <td>${b.pay_status ? html`<span class="tag">${B.PAYMENT_STATUS_LABEL[b.pay_status]}</span>` : ''}</td></tr>`) : html`<tr><td colspan="7" class="muted">لا توجد نتائج.</td></tr>`}
  </table><p class="muted small">يُعرض آخر 200 نتيجة.</p></div>`);
}

function bookingDetail(ctx, d) {
  const b = d.b;
  const s = S.getAll();
  const isAdmin = ctx.user.role === 'admin';
  const transitions = B.TRANSITIONS[b.kind][b.status] || [];
  const p = d.payment;
  const docsLocked = b.conflict_status !== 'clear';
  return layout(ctx, `حجز ${b.ref}`, html`
  <h1>حجز ${b.ref} ${statusTag(b.status)} ${conflictTag(b.conflict_status)}</h1>
  ${b.needs_attention ? html`<div class="alert alert-warn"><strong>يحتاج إجراء:</strong> ${b.needs_attention}</div>` : ''}
  ${b.cancel_requested_at ? html`<div class="alert alert-warn">طلب العميل الإلغاء في ${time.fmtDateTime(b.cancel_requested_at)}.</div>` : ''}
  <div class="cols">
    <div class="cardx"><h2>العميل والموضوع</h2>
      <dl class="kv">
        <dt>الاسم</dt><dd>${b.client_name}</dd>
        <dt>الجوال</dt><dd>${phoneLink(b.client_phone)}</dd>
        ${b.client_city ? html`<dt>المدينة</dt><dd>${b.client_city}</dd>` : ''}
        ${b.client_id_type ? html`<dt>${V.ID_TYPES[b.client_id_type]}</dt><dd class="ltr">${d.idNumber || '—'}</dd>` : ''}
        ${b.client_email ? html`<dt>البريد</dt><dd class="ltr">${b.client_email}</dd>` : ''}
        ${b.kind === 'paid' ? html`<dt>الباقة</dt><dd>${B.pkgName(b)}${b.mode === 'instant' ? ' (فورية)' : ''}</dd>
        <dt>طريقة الاستشارة</dt><dd>${b.attendance === 'in_person' ? S.ATTENDANCE.in_person : S.ATTENDANCE.video}</dd>` : ''}
        <dt>التصنيف</dt><dd>${b.category}</dd>
        <dt>الطرف الآخر</dt><dd>${b.other_party || '—'}</dd>
        <dt>تاريخ الطلب</dt><dd>${time.fmtDateTime(b.created_at)}</dd>
        <dt>الموافقة على السياسات</dt><dd>${time.fmtDateTime(b.consent_at)} (إصدار ${b.policy_version || '1'})</dd>
        ${b.upgraded_from_id ? html`<dt>ترقية من</dt><dd><a href="/admin/bookings/${b.upgraded_from_id}">الحجز المجاني</a></dd>` : ''}
        ${b.upgraded_to_id ? html`<dt>تمت ترقيته إلى</dt><dd><a href="/admin/bookings/${b.upgraded_to_id}">الحجز الموسع</a></dd>` : ''}
      </dl>
      <h3>وصف المشكلة</h3>
      ${docsLocked ? html`<p class="muted">يظهر الوصف التفصيلي والمستندات بعد مراجعة تعارض المصالح.</p>` : paragraphs(b.description)}
    </div>
    <div class="cardx"><h2>مراجعة تعارض المصالح</h2>
      <p class="muted small">راجع اسم العميل والطرف الآخر مقابل الموكلين والقضايا الحالية قبل الاطلاع التفصيلي.</p>
      ${d.similar.length ? html`<div class="alert alert-warn"><strong>حجوزات أخرى بالاسم أو رقم الهوية نفسه:</strong><ul>${d.similar.map((x) => html`<li><a href="/admin/bookings/${x.id}">${x.ref}</a> — ${x.client_name}${x.other_party ? ` / طرف آخر: ${x.other_party}` : ''}</li>`)}</ul></div>` : html`<p class="small">لا توجد حجوزات أخرى بأسماء مطابقة في النظام.</p>`}
      ${b.conflict_checked_at ? html`<p class="small">آخر مراجعة: ${time.fmtDateTime(b.conflict_checked_at)} ${b.conflict_note ? `— ${b.conflict_note}` : ''}</p>` : ''}
      <form method="post" action="/admin/bookings/${b.id}/conflict">${csrf(ctx)}
        <div class="field"><input class="input input-sm" name="note" placeholder="ملاحظة (اختياري)" maxlength="1000"></div>
        <div class="actions"><button class="btn btn-primary btn-sm" name="status" value="clear">لا يوجد تعارض</button>
        <button class="btn btn-danger btn-sm" name="status" value="conflict">يوجد تعارض</button></div>
      </form>
      ${b.conflict_status === 'conflict' && !['cancelled', 'completed'].includes(b.status) ? html`<div class="alert alert-error">عند وجود تعارض: ألغِ الحجز بسبب «تعارض مصالح»${b.kind === 'paid' ? ' ثم نفّذ الاسترداد الكامل' : ''}.</div>` : ''}
    </div>
  </div>

  <div class="cardx"><h2>الحالة والإجراءات</h2>
    ${b.kind === 'free' ? html`<p>الموعد: ${time.fmtDate(b.free_date)} — الفترة ${A.PERIOD_NAME[b.free_period]} (${A.periodWindow(b.free_date, b.free_period).label})
      ${d.queue?.type === 'queue' ? html` — ترتيب الانتظار الحالي: <strong>${d.queue.position}</strong>` : ''}${d.queue?.type === 'waitlist' ? html` — ترتيب قائمة الانتظار: <strong>${d.queue.position}</strong>` : ''}</p>`
      : html`<p>الموعد: ${b.start_at ? `${time.fmtDateTime(b.start_at)} — ${time.fmtTime(b.end_at)}` : '—'} ${b.mode === 'instant' ? html`<span class="tag gold">فورية</span>` : ''}
      ${b.status === 'pending_payment' ? html` — حجز مؤقت حتى ${time.fmtTime(b.hold_expires_at)}` : ''}</p>
      ${b.opinion_due_date ? html`<p>موعد تسليم ${B.isComp(b) ? 'مذكرة الرأي القانوني الموقّعة' : 'الرأي المكتوب'}: ${time.fmtDate(b.opinion_due_date)} (${ar.workDays(b.opinion_days)})</p>` : ''}
      ${B.isComp(b) ? html`<div class="alert alert-info"><strong>مستحقات الاستشارة الشاملة:</strong>
        <ul>
          <li>${b.attendance === 'in_person' ? html`الاستشارة حضوريًا في مقر المكتب${s.office_address ? ` (${s.office_address})` : ''}.` : 'الاستشارة بمكالمة مرئية عبر رابط الحجز.'}</li>
          <li>مراجعة جميع المستندات دون حد.</li>
          <li>مذكرة رأي قانوني تفصيلية موقّعة — تُرفع من قسم «الرأي القانوني المكتوب».</li>
          <li>صياغة مستند واحد (إنذار، خطاب، أو رد) — يُرفع من قسم «المستندات» كمستند من المكتب.</li>
          <li>متابعة واستفسارات ${b.end_at ? html`حتى ${time.fmtDate(time.dateStr(b.end_at + s.comp_followup_days * 86400000))}` : html`لمدة ${ar.days(s.comp_followup_days)}`} — الحد الأعلى للأسئلة: ${s.comp_max_followups}.</li>
        </ul></div>` : ''}`}
    ${b.cancel_reason ? html`<p>سبب الإلغاء: ${B.CANCEL_REASONS[b.cancel_reason] || b.cancel_reason}</p>` : ''}
    ${transitions.length ? html`<form method="post" action="/admin/bookings/${b.id}/status" class="inline-form">${csrf(ctx)}
      ${transitions.filter((t) => t !== 'cancelled').map((t) => html`<button class="btn btn-quiet btn-sm" name="status" value="${t}">نقل إلى: ${B.STATUS_LABEL[t]}</button>`)}
    </form>
    ${transitions.includes('cancelled') && (ctx.can('bookings_manage') || (b.kind === 'free' && ctx.can('free_calls'))) ? html`<details class="policy"><summary>إلغاء الحجز</summary><div class="policy-body">
      <form method="post" action="/admin/bookings/${b.id}/status" class="inline-form">${csrf(ctx)}<input type="hidden" name="status" value="cancelled">
        <select class="select input-sm" name="reason">
          ${['office_cancelled', 'conflict_of_interest', 'service_unavailable', 'client_request'].map((r) => html`<option value="${r}">${B.CANCEL_REASONS[r]}</option>`)}
        </select>
        <label class="check"><input type="checkbox" required> تأكيد الإلغاء</label>
        <button class="btn btn-danger btn-sm" type="submit">إلغاء الحجز</button>
      </form>${b.kind === 'paid' && p?.status === 'paid' ? html`<p class="small muted">بعد الإلغاء نفّذ الاسترداد من قسم الدفع أدناه وفق السياسة.</p>` : ''}</div></details>` : ''}` : html`<p class="muted">لا توجد انتقالات متاحة من الحالة الحالية.</p>`}
  </div>

  ${b.kind === 'free' ? html`<div class="cardx"><h2>محاولات الاتصال</h2>
    ${['confirmed', 'in_progress', 'unreachable'].includes(b.status) && (ctx.can('free_calls') || ctx.can('bookings_manage')) ? html`<form method="post" action="/admin/bookings/${b.id}/attempt" class="inline-form">${csrf(ctx)}
      <input class="input input-sm" name="note" placeholder="ملاحظة (اختياري)" maxlength="500">
      ${Object.entries(B.ATTEMPT_OUTCOMES).map(([k, v]) => html`<button class="btn ${k === 'completed' ? 'btn-primary' : 'btn-quiet'} btn-sm" name="outcome" value="${k}">${v}</button>`)}
    </form>
    <p class="muted small">«لم يتم الرد» تعيد العميل إلى آخر الترتيب، وبعد ${s.free_max_attempts} محاولات تتحول الحالة إلى «تعذر الاتصال».</p>` : ''}
    ${d.attempts.length ? html`<ul class="log">${d.attempts.map((a) => html`<li>${time.fmtDateTime(a.created_at)} — ${B.ATTEMPT_OUTCOMES[a.outcome]} — ${a.user_name || ''} ${a.note ? `— ${a.note}` : ''}</li>`)}</ul>` : html`<p class="muted">لا توجد محاولات بعد.</p>`}
  </div>` : ''}

  ${b.kind === 'paid' ? html`<div class="cols">
    <div class="cardx"><h2>فريق الاستشارة</h2>
      <ul class="checklist">${d.members.map((m) => html`<li><span>${m.name}${m.is_lead ? ' (المسؤول)' : ''}</span>
        ${ctx.can('bookings_manage') && d.members.length > 1 ? html`<form method="post" action="/admin/bookings/${b.id}/members/remove" class="inline-form">${csrf(ctx)}<input type="hidden" name="user_id" value="${m.id}"><button class="btn btn-quiet btn-sm">إزالة</button></form>` : ''}</li>`)}</ul>
      ${ctx.can('bookings_manage') && d.candidates.length ? html`<form method="post" action="/admin/bookings/${b.id}/members/add" class="inline-form">${csrf(ctx)}
        <select class="select input-sm" name="user_id">${d.candidates.map((u) => html`<option value="${u.id}">${u.name}</option>`)}</select>
        <button class="btn btn-primary btn-sm">إضافة عضو</button></form>
        <p class="muted small">يُمنع إضافة عضو لديه حجز أو مناوبة تتعارض مع الموعد. الأعضاء المعيّنون فقط يمكنهم دخول الاجتماع.</p>` : ''}
    </div>
    ${b.attendance === 'in_person' ? html`<div class="cardx"><h2>مكان الاستشارة</h2>
      <p><strong>حضوريًا في مقر المكتب</strong> — لا يلزم اجتماع مرئي لهذا الحجز.</p>
      ${s.office_address ? html`<p>${s.office_address}</p>` : ''}
      ${s.office_map_url ? html`<p><a class="btn btn-quiet btn-sm" href="${s.office_map_url}" target="_blank" rel="noopener">موقع المكتب على الخريطة</a></p>` : ''}
      <p class="muted small">أُرسل للعميل العنوان ورابط الخريطة مع تأكيد الحجز والتذكير.</p>
    </div>` : html`<div class="cardx"><h2>الاجتماع المرئي</h2>
      <p>المزوّد: ${b.meeting_provider === 'daily' ? 'Daily (غرفة خاصة بالحجز)' : b.meeting_provider === 'manual' ? 'رابط يدوي' : 'غير محدد'}</p>
      ${b.meeting_error ? html`<div class="alert alert-error">${b.meeting_error}</div>` : ''}
      ${b.meeting_provider === 'daily' && b.meeting_room ? html`<p class="small">الغرفة جاهزة (خاصة — الدخول برمز شخصي فقط).</p>` : ''}
      ${['confirmed', 'in_progress'].includes(b.status) ? html`
        ${d.isMember ? html`<p><a class="btn btn-gold btn-sm" href="/admin/bookings/${b.id}/join">دخول الاجتماع</a></p>` : html`<p class="muted small">دخول الاجتماع متاح للأعضاء المعيّنين فقط.</p>`}
        ${ctx.can('bookings_manage') ? html`<div class="actions">
          ${S.getAll().daily_api_key ? html`<form method="post" action="/admin/bookings/${b.id}/meeting" class="inline-form">${csrf(ctx)}<button class="btn btn-quiet btn-sm" name="action" value="daily">${b.meeting_room ? 'تحديث وقت الغرفة' : 'إنشاء غرفة Daily'}</button></form>` : ''}
          <form method="post" action="/admin/bookings/${b.id}/meeting" class="inline-form">${csrf(ctx)}<input type="hidden" name="action" value="manual">
            <input class="input input-sm ltr" name="url" type="url" placeholder="https://..." value="${b.meeting_provider === 'manual' ? b.meeting_url || '' : ''}">
            <button class="btn btn-quiet btn-sm">حفظ رابط يدوي</button></form>
        </div><p class="muted small">في الوضع اليدوي تأكد أن إعدادات المنصة تسمح بالدخول للمعيّنين فقط (غرفة انتظار/كلمة مرور).</p>` : ''}` : ''}
    </div>`}
  </div>
  ${ctx.can('bookings_manage') && (b.status === 'confirmed' || (b.status === 'cancelled' && p?.status === 'paid')) ? html`<div class="cardx"><h2>${b.status === 'cancelled' ? 'إعادة التفعيل بموعد بديل' : 'تعديل الموعد'}</h2>
    <form method="post" action="/admin/bookings/${b.id}/reschedule" class="inline-form">${csrf(ctx)}
      <input class="input input-sm" type="date" name="date" required value="${b.start_at ? time.dateStr(b.start_at) : ''}">
      <input class="input input-sm" type="time" name="time" required step="300" value="${b.start_at ? time.minToHM(time.minutesOfDay(b.start_at)) : ''}">
      <button class="btn btn-primary btn-sm">حفظ الموعد</button>
    </form><p class="muted small">بتوقيت السعودية. يُرفض الموعد إذا تعارض مع حجوزات أو مناوبات أعضاء الفريق.</p></div>` : ''}` : ''}

  <div class="cardx"><h2>الدفع</h2>
    ${p && !ctx.can('payments') ? html`<p class="muted">تفاصيل الدفع مخفية لحسابك.</p>` : p ? html`<dl class="kv">
      <dt>الحالة</dt><dd>${payTag(p)} ${p.live ? '' : html`<span class="tag gold">اختبار</span>`}</dd>
      <dt>المبلغ</dt><dd>${S.fmtSAR(p.amount_halalas)} ${p.vat_halalas ? `(منها ضريبة ${S.fmtSAR(p.vat_halalas)})` : ''}</dd>
      ${p.refunded_halalas ? html`<dt>المسترد</dt><dd>${S.fmtSAR(p.refunded_halalas)}</dd>` : ''}
      ${p.method ? html`<dt>الوسيلة</dt><dd>${p.method}</dd>` : ''}
      <dt>مرجع الفاتورة</dt><dd class="ltr small">${p.provider_invoice_id || '—'}</dd>
      <dt>مرجع الدفع</dt><dd class="ltr small">${p.provider_payment_id || '—'}</dd>
      ${p.failure_reason ? html`<dt>ملاحظة</dt><dd>${p.failure_reason}</dd>` : ''}
    </dl>
    ${ctx.can('payments') ? html`<div class="actions">
      ${p.status === 'initiated' ? html`<form method="post" action="/admin/payments/${p.id}/verify" class="inline-form">${csrf(ctx)}<button class="btn btn-quiet btn-sm">التحقق الآن من بوابة الدفع</button></form>` : ''}
      ${isAdmin && ['paid', 'partially_refunded'].includes(p.status) ? html`<details class="policy"><summary>استرداد</summary><div class="policy-body">
        <form method="post" action="/admin/payments/${p.id}/refund" class="inline-form">${csrf(ctx)}
          <input class="input input-sm" name="amount" inputmode="decimal" placeholder="المبلغ (ريال) — فارغ = كامل المتبقي">
          <label class="check"><input type="checkbox" required> تأكيد الاسترداد</label>
          <button class="btn btn-danger btn-sm" name="mode" value="api">استرداد عبر ميسّر</button>
          <button class="btn btn-quiet btn-sm" name="mode" value="manual">تسجيل استرداد تم يدويًا</button>
        </form></div></details>` : ''}
    </div>` : ''}` : html`<p class="muted">${b.kind === 'free' ? 'استشارة مجانية — لا يوجد دفع.' : 'لا توجد عملية دفع.'}</p>`}
  </div>

  <div class="cardx"><h2>الرأي القانوني المكتوب${B.isComp(b) ? ' — مذكرة موقّعة' : ''}</h2>
    ${d.opinion?.delivered_at ? html`<div class="alert alert-success">سُلّم للعميل في ${time.fmtDateTime(d.opinion.delivered_at)}.</div>` : ''}
    ${['confirmed', 'in_progress', 'completed'].includes(b.status) && ctx.can('opinions') ? html`<form method="post" action="/admin/bookings/${b.id}/opinion?_csrf=${ctx.csrf}" enctype="multipart/form-data">
      <div class="field"><label>ملخص الاستشارة (يظهر للعميل): ملخص الوقائع، الرأي، الخيارات، الخطوات المقترحة</label>
        <textarea class="textarea" name="summary" maxlength="8000">${d.opinion?.summary || ''}</textarea></div>
      <div class="field"><label>ملف الرأي المكتوب <span class="opt">(PDF أو DOCX)</span></label>
        ${d.opinionDoc ? html`<p class="small">الملف الحالي: <a href="${d.opinionDoc.url}" target="_blank" rel="noopener">${d.opinionDoc.original_name}</a></p>` : ''}
        <input class="file-input" type="file" name="files" accept=".pdf,.docx"></div>
      <div class="actions"><button class="btn btn-quiet btn-sm" name="deliver" value="0">حفظ كمسودة</button>
        ${d.opinion?.delivered_at ? '' : html`<button class="btn btn-primary btn-sm" name="deliver" value="1">حفظ وتسليم للعميل</button>`}</div>
    </form>` : html`<p class="muted">${b.kind === 'free' ? 'الاستشارة المجانية لا تتضمن رأيًا مكتوبًا.' : 'يتاح بعد تأكيد الحجز.'}</p>`}
    ${d.followups.length ? html`<h3>${B.isComp(b) ? `المتابعة والاستفسارات (${d.followups.length})` : 'السؤال التوضيحي من العميل'}</h3>
      ${d.followups.map((f, i) => html`<div class="fu-item">
        ${d.followups.length > 1 ? html`<p class="muted small">السؤال ${i + 1}</p>` : ''}${paragraphs(f.question)}<p class="muted small">${time.fmtDateTime(f.asked_at)}</p>
        ${f.answer ? html`<h3>الرد</h3>${paragraphs(f.answer)}<p class="muted small">${time.fmtDateTime(f.answered_at)}</p>` : ''}</div>`)}
      ${d.followups.some((f) => !f.answer) && ctx.can('opinions') ? html`<form method="post" action="/admin/bookings/${b.id}/followup">${csrf(ctx)}
        <div class="field"><textarea class="textarea" name="answer" required></textarea></div><button class="btn btn-primary btn-sm">إرسال الرد</button></form>` : ''}` : ''}
  </div>

  <div class="cardx"><h2>المستندات</h2>
    ${docsLocked ? html`<div class="alert alert-warn">مستندات العميل مقفلة حتى إتمام مراجعة تعارض المصالح («لا يوجد تعارض»).</div>` : ''}
    ${d.docs.length ? html`<ul class="doc-list">${d.docs.map((x) => html`<li><span>${x.url ? html`<a href="${x.url}" target="_blank" rel="noopener">${x.original_name}</a>` : x.original_name}
      <span class="muted small">— ${{ client: 'من العميل', office: 'من المكتب', opinion: 'رأي مكتوب' }[x.kind]}</span></span><span class="muted small">${Math.ceil(x.size / 1024)} ك.ب</span></li>`)}</ul>` : html`<p class="muted">لا توجد مستندات.</p>`}
    ${ctx.can('documents') ? html`<form method="post" action="/admin/bookings/${b.id}/docs?_csrf=${ctx.csrf}" enctype="multipart/form-data" class="inline-form">
      <input class="file-input" type="file" name="files" multiple accept="${files.ACCEPT_ATTR}" required>
      <button class="btn btn-quiet btn-sm">رفع مستند من المكتب</button></form>` : html`<p class="muted small">فتح المستندات غير متاح لحسابك.</p>`}
    <p class="muted small">روابط المستندات مؤقتة (5 دقائق) ولا تعمل إلا بعد تسجيل الدخول بحسابك.</p>
  </div>

  <div class="cols">
    <div class="cardx"><h2>ملاحظات داخلية</h2>
      <form method="post" action="/admin/bookings/${b.id}/notes">${csrf(ctx)}
        <div class="field"><textarea class="textarea" name="notes" maxlength="5000">${b.internal_notes || ''}</textarea></div>
        <button class="btn btn-quiet btn-sm">حفظ</button></form>
    </div>
    <div class="cardx"><h2>السجل والرسائل</h2>
      <ul class="log">${d.audit.map((a) => html`<li>${time.fmtDateTime(a.created_at)} — ${a.action}${a.user_name ? ` — ${a.user_name}` : ''}</li>`)}</ul>
      <h3>الرسائل</h3>
      ${d.notifications.length ? html`<ul class="log">${d.notifications.map((n) => html`<li>${time.fmtDateTime(n.created_at)} — ${n.template} (${n.channel}) — ${{ sent: 'أُرسلت', failed: 'فشلت', skipped: 'لم تُرسل' }[n.status]}${n.error ? `: ${n.error}` : ''}</li>`)}</ul>` : html`<p class="muted small">لا توجد رسائل.</p>`}
    </div>
  </div>`);
}

function calendar(ctx, { days, weekStart }) {
  return layout(ctx, 'التقويم', html`<h1>تقويم المواعيد</h1>
  ${!ctx.can('bookings_all') && ctx.can('calendar_all') ? html`<p class="muted small">تظهر مواعيد الفريق كاملة لمعرفة أوقات الانشغال؛ بيانات العملاء تظهر لحجوزاتك فقط.</p>` : ''}
  <div class="actions"><a class="btn btn-quiet btn-sm" href="/admin/calendar?start=${time.addDays(weekStart, -7)}">الأسبوع السابق</a>
    <a class="btn btn-quiet btn-sm" href="/admin/calendar">هذا الأسبوع</a>
    <a class="btn btn-quiet btn-sm" href="/admin/calendar?start=${time.addDays(weekStart, 7)}">الأسبوع التالي</a></div>
  <p></p>
  ${days.map((d) => html`<div class="day-block ${d.open ? '' : 'closed'}">
    <h3><span>${time.fmtDate(d.date)}</span><span class="muted small">${d.holiday ? `إجازة: ${d.holiday}` : d.open ? '' : 'ليس يوم عمل'}</span></h3>
    ${d.open ? html`<p class="small">${d.periods.map((p) => html`المجانية ${A.PERIOD_LABEL[p.period]} (${p.label}): ${p.open ? `${p.booked}/${p.capacity}` : 'مغلقة'}${p.waitlist ? ` + انتظار ${p.waitlist}` : ''} &nbsp; `)}</p>` : ''}
    ${d.paid.length ? html`<div class="table-wrap"><table class="t">${d.paid.map((b) => html`<tr>
      <td class="nowrap">${time.fmtTime(b.start_at)} – ${time.fmtTime(b.end_at)}</td><td>${b.masked ? html`<span class="muted">محجوز</span>` : html`<a href="/admin/bookings/${b.id}">${b.ref}</a>`}${pkgTags(b)}</td>
      <td>${b.masked ? '—' : b.client_name}</td><td>${b.team}</td><td>${statusTag(b.status)}</td></tr>`)}</table></div>` : d.open ? html`<p class="muted small">لا توجد استشارات مدفوعة.</p>` : ''}
  </div>`)}`);
}

function freePage(ctx, { s, days }) {
  const perLine = A.perLineSlots(time.hmToMin(s.free_morning_end) - time.hmToMin(s.free_morning_start), s);
  const perLineE = A.perLineSlots(time.hmToMin(s.free_evening_end) - time.hmToMin(s.free_evening_start), s);
  return layout(ctx, 'المجانية والسعة', html`<h1>الاستشارات المجانية والسعة</h1>
  <form class="cardx" method="post" action="/admin/free">${csrf(ctx)}
    <h2>الفترتان وقواعد السعة</h2>
    <p class="muted small">حدود الفترتين داخلية لقبول الحجز وترتيب الاتصال فقط، ولا تظهر للعميل؛ يرى العميل «صباحًا» أو «مساءً» دون وقت محدد. يُغلق حجز الفترة عند نهايتها.</p>
    <div class="form-grid">
      <div class="field"><label>بداية الفترة الصباحية</label><input class="input input-sm" type="time" name="free_morning_start" value="${s.free_morning_start}" required></div>
      <div class="field"><label>نهاية الفترة الصباحية</label><input class="input input-sm" type="time" name="free_morning_end" value="${s.free_morning_end}" required></div>
      <div class="field"><label>بداية الفترة المسائية</label><input class="input input-sm" type="time" name="free_evening_start" value="${s.free_evening_start}" required></div>
      <div class="field"><label>نهاية الفترة المسائية</label><input class="input input-sm" type="time" name="free_evening_end" value="${s.free_evening_end}" required></div>
      <div class="field"><label>مدة الاستشارة (دقيقة)</label><input class="input input-sm" type="number" min="5" max="60" name="free_duration_min" value="${s.free_duration_min}" required></div>
      <div class="field"><label>الفاصل بين الاستشارات (دقيقة)</label><input class="input input-sm" type="number" min="0" max="30" name="free_buffer_min" value="${s.free_buffer_min}" required></div>
      <div class="field"><label>طريقة تحديد السعة</label><select class="select input-sm" name="free_capacity_mode">
        <option value="fixed" ${s.free_capacity_mode === 'fixed' ? 'selected' : ''}>عدد ثابت لكل فترة</option>
        <option value="computed" ${s.free_capacity_mode !== 'fixed' ? 'selected' : ''}>حسب عدد المستشارين والمدة</option></select></div>
      <div class="field"><label>عدد الحجوزات لكل فترة <span class="opt">(في الوضع الثابت)</span></label><input class="input input-sm" type="number" min="0" max="500" name="free_fixed_capacity" value="${s.free_fixed_capacity}"></div>
      <div class="field"><label>حد أعلى لكل فترة <span class="opt">(في الوضع المحسوب، اختياري)</span></label><input class="input input-sm" type="number" min="0" name="free_max_per_period" value="${s.free_max_per_period ?? ''}"></div>
      <div class="field"><label>عدد الأيام المتاحة للحجز مقدمًا</label><input class="input input-sm" type="number" min="1" max="30" name="free_days_ahead" value="${s.free_days_ahead}" required></div>
      <div class="field"><label>محاولات الاتصال قبل «تعذر الاتصال»</label><input class="input input-sm" type="number" min="1" max="5" name="free_max_attempts" value="${s.free_max_attempts}" required></div>
    </div>
    <label class="check"><input type="checkbox" name="free_enabled" value="1" ${s.free_enabled ? 'checked' : ''}> استقبال حجوزات الاستشارة المجانية</label>
    <label class="check"><input type="checkbox" name="free_waitlist_enabled" value="1" ${s.free_waitlist_enabled ? 'checked' : ''}> إتاحة قائمة انتظار عند امتلاء الفترة</label>
    <label class="check"><input type="checkbox" name="free_duty_blocks_paid" value="1" ${s.free_duty_blocks_paid ? 'checked' : ''}> حجب وقت المناوبة المجانية عن مواعيد الاستشارة الموسعة للمستشار نفسه</label>
    <p class="muted small">دون هذا الخيار تبقى مواعيد الموسعة متاحة طوال توافر المستشار، وتُجرى المكالمات المجانية بين المواعيد.</p>
    <div class="alert alert-info">${s.free_capacity_mode === 'fixed'
      ? `السعة الحالية: ${s.free_fixed_capacity} حجوزات لكل فترة (صباحية ومسائية). بعد اكتمالها يُسجَّل العميل في قائمة الانتظار مع رسالة اعتذار.`
      : `السعة = عدد المستشارين المناوبين × عدد الاستشارات لكل مستشار. حاليًا: ${perLine} استشارة لكل مستشار في الصباحية، و${perLineE} في المسائية (مدة ${s.free_duration_min} دقيقة + فاصل ${s.free_buffer_min}).`}
      يلزم وجود مستشار مناوب للفترة في صفحة «الفريق والتوافر»، وإلا تظهر الفترة مغلقة.</div>
    <button class="btn btn-primary btn-sm">حفظ</button>
  </form>
  <div class="cardx"><h2>السعة الفعلية للأيام القادمة</h2>
    <p class="muted small">يمكن إغلاق فترة محددة أو تحديد سعتها يدويًا ليوم بعينه (مثلًا عند غياب مستشار).</p>
    <div class="table-wrap"><table class="t">
      <tr><th>اليوم</th><th>الفترة</th><th>المناوبون</th><th>السعة</th><th>المحجوز</th><th>الانتظار</th><th>تعديل لهذا اليوم</th></tr>
      ${days.map((d) => d.periods.map((p) => html`<tr>
        <td class="nowrap">${time.fmtDate(d.date, { year: false })}</td><td>${A.PERIOD_LABEL[p.period]}</td>
        <td>${p.lines}</td><td>${p.open ? p.capacity : html`<span class="muted">${({ closed_day: 'إجازة', closed_period: 'مغلقة', no_consultant: 'لا مناوب', disabled: 'متوقف' })[p.reason] || '—'}</span>`}${p.override ? html` <span class="tag gold">معدّلة</span>` : ''}</td>
        <td>${p.booked}</td><td>${p.waitlist}</td>
        <td><form method="post" action="/admin/free/override" class="inline-form">${csrf(ctx)}<input type="hidden" name="date" value="${d.date}"><input type="hidden" name="period" value="${p.period}">
          <input class="input input-sm w-90" type="number" min="0" name="capacity" placeholder="تلقائي" value="${p.override?.capacity ?? ''}">
          <label class="check"><input type="checkbox" name="closed" value="1" ${p.override?.closed ? 'checked' : ''}> إغلاق</label>
          <button class="btn btn-quiet btn-sm">حفظ</button></form></td></tr>`))}
    </table></div>
  </div>`);
}

function schedulePage(ctx, { s, holidays }) {
  return layout(ctx, 'أيام العمل والإجازات', html`<h1>أيام العمل والإجازات</h1>
  <form class="cardx" method="post" action="/admin/schedule">${csrf(ctx)}
    <h2>أيام العمل الأسبوعية</h2>
    <div class="actions">${DOW_OPTS.map(([i, n]) => html`<label class="check"><input type="checkbox" name="work_days" value="${i}" ${s.work_days.includes(i) ? 'checked' : ''}> ${n}</label>`)}</div>
    <p class="muted small">تُطبَّق على الاستشارات المجانية والموسعة وعلى حساب أيام العمل لتسليم الرأي المكتوب.</p>
    <button class="btn btn-primary btn-sm">حفظ</button>
  </form>
  <div class="cardx"><h2>الإجازات الرسمية وأيام الإغلاق</h2>
    <form method="post" action="/admin/holidays" class="inline-form">${csrf(ctx)}
      <input class="input input-sm" type="date" name="date" required><input class="input input-sm" name="note" placeholder="الوصف (مثلًا: إجازة عيد الفطر)" maxlength="100">
      <button class="btn btn-primary btn-sm">إضافة</button></form>
    <p class="muted small">لإضافة فترة طويلة أضف كل يوم، أو استخدم «من — إلى»:</p>
    <form method="post" action="/admin/holidays" class="inline-form">${csrf(ctx)}
      <input class="input input-sm" type="date" name="date" required> إلى <input class="input input-sm" type="date" name="to" required><input class="input input-sm" name="note" placeholder="الوصف" maxlength="100">
      <button class="btn btn-quiet btn-sm">إضافة الفترة</button></form>
    <div class="table-wrap"><table class="t"><tr><th>التاريخ</th><th>الوصف</th><th></th></tr>
      ${holidays.length ? holidays.map((h) => html`<tr><td>${time.fmtDate(h.date)}</td><td>${h.note || ''}</td><td><form method="post" action="/admin/holidays/delete" class="inline-form">${csrf(ctx)}<input type="hidden" name="date" value="${h.date}"><button class="btn btn-quiet btn-sm">حذف</button></form></td></tr>`) : html`<tr><td colspan="3" class="muted">لا توجد إجازات مسجلة.</td></tr>`}
    </table></div>
  </div>`);
}

function teamPage(ctx, { users }) {
  return layout(ctx, 'الفريق والتوافر', html`<h1>الفريق والتوافر</h1>
  <div class="cardx table-wrap"><table class="t">
    <tr><th>الاسم</th><th>الدور</th><th>يستقبل استشارات</th><th>مناوبة المجانية</th><th>الموسعة</th><th>فورية الآن</th><th>الحالة</th><th></th></tr>
    ${users.map((u) => html`<tr><td>${u.name}${u.is_booking_manager ? html` <span class="tag gold">مسؤول الحجوزات</span>` : ''}<div class="muted small">${u.title || ''}</div></td><td>${ROLE[u.role]}</td>
      <td>${u.is_consultant ? 'نعم' : 'لا'}</td><td>${[u.free_morning ? 'صباحًا' : '', u.free_evening ? 'مساءً' : ''].filter(Boolean).join('، ') || '—'}</td>
      <td>${u.accepts_paid ? `${u.slots} فترة أسبوعيًا` : 'لا'}</td>
      <td>${u.instant_until > time.now() ? `حتى ${time.fmtTime(u.instant_until)}` : '—'}</td>
      <td>${u.active ? 'نشط' : html`<span class="muted">موقوف</span>`}</td><td><a class="btn btn-quiet btn-sm" href="/admin/team/${u.id}">تعديل</a></td></tr>`)}
  </table></div>
  <form class="cardx" method="post" action="/admin/team">${csrf(ctx)}
    <h2>إضافة عضو</h2>
    <div class="form-grid">
      <div class="field"><label>الاسم</label><input class="input input-sm" name="name" required maxlength="80"></div>
      <div class="field"><label>الصفة</label><input class="input input-sm" name="title" placeholder="محامٍ، مستشار قانوني…" maxlength="60"></div>
      <div class="field"><label>البريد (لتسجيل الدخول)</label><input class="input input-sm ltr" name="email" type="email" required></div>
      <div class="field"><label>الجوال <span class="opt">(للتنبيهات)</span></label><input class="input input-sm ltr" name="phone" placeholder="05XXXXXXXX"></div>
      <div class="field"><label>الدور</label><select class="select input-sm" name="role"><option value="consultant">مستشار</option><option value="admin">مدير</option></select></div>
      <div class="field"><label>كلمة مرور مؤقتة</label><input class="input input-sm" name="password" type="text" required minlength="10" autocomplete="new-password"></div>
    </div>
    <button class="btn btn-primary btn-sm">إضافة</button>
  </form>`);
}

function userPage(ctx, { u, availability, timeOff }) {
  return layout(ctx, u.name, html`<h1>${u.name}</h1>
  <form class="cardx" method="post" action="/admin/team/${u.id}">${csrf(ctx)}
    <h2>البيانات والصلاحيات</h2>
    <div class="form-grid">
      <div class="field"><label>الاسم</label><input class="input input-sm" name="name" required value="${u.name}"></div>
      <div class="field"><label>الصفة</label><input class="input input-sm" name="title" value="${u.title || ''}"></div>
      <div class="field"><label>البريد</label><input class="input input-sm ltr" name="email" type="email" required value="${u.email}"></div>
      <div class="field"><label>الجوال</label><input class="input input-sm ltr" name="phone" value="${u.phone ? V.displayPhone(u.phone).replace(/\s/g, '') : ''}"></div>
      <div class="field"><label>الدور</label><select class="select input-sm" name="role"><option value="consultant" ${u.role === 'consultant' ? 'selected' : ''}>مستشار</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>مدير</option></select></div>
      <div class="field"><label>كلمة مرور جديدة <span class="opt">(اتركها فارغة للإبقاء)</span></label><input class="input input-sm" name="password" type="text" minlength="10" autocomplete="new-password"></div>
    </div>
    <label class="check"><input type="checkbox" name="active" value="1" ${u.active ? 'checked' : ''}> الحساب نشط</label>
    <label class="check"><input type="checkbox" name="is_consultant" value="1" ${u.is_consultant ? 'checked' : ''}> يستقبل استشارات</label>
    <label class="check"><input type="checkbox" name="accepts_paid" value="1" ${u.accepts_paid ? 'checked' : ''}> يقدّم الاستشارة الموسعة</label>
    <label class="check"><input type="checkbox" name="free_morning" value="1" ${u.free_morning ? 'checked' : ''}> مناوب في الفترة الصباحية المجانية</label>
    <label class="check"><input type="checkbox" name="free_evening" value="1" ${u.free_evening ? 'checked' : ''}> مناوب في الفترة المسائية المجانية</label>
    <p class="muted small">${S.getAll().free_duty_blocks_paid ? 'وقت المناوبة المجانية يُستبعد من مواعيد الاستشارة الموسعة لنفس العضو.' : 'المناوبة المجانية لا تحجب مواعيد الاستشارة الموسعة؛ تُجرى المكالمات المجانية بين المواعيد.'}</p>
    <h3>مسؤول الحجوزات</h3>
    <label class="check"><input type="checkbox" name="is_booking_manager" value="1" ${u.is_booking_manager ? 'checked' : ''}> مسؤول الحجوزات: تصله تنبيهات كل حجز جديد على بريده${S.whatsappConfigured() ? ' وواتسابه' : ''}، ويدير الحجوزات</label>
    <p class="muted small">مسؤول واحد فقط؛ اختياره هنا يلغي اختيار غيره. يُمنح تلقائيًا: رؤية جميع الحجوزات وإدارتها ولوحة الاتصال.</p>
    <h3>الصلاحيات</h3>
    ${u.role === 'admin' ? html`<p class="muted small">المدير يملك جميع الصلاحيات.</p>` : html`<div class="perm-list">${Object.entries(PERM_LABELS).map(([k, label]) => html`<label class="check"><input type="checkbox" name="perm" value="${k}" ${require('../perms').storedPerms(u).includes(k) ? 'checked' : ''}> ${label}</label>`)}</div>
      <p class="muted small">ما لا تحدده يُخفى عن هذا العضو في اللوحة ويُمنع في الخادم. أقسام الإعدادات والفريق والتكاملات للمدير فقط.</p>`}
    <button class="btn btn-primary btn-sm">حفظ</button>
  </form>
  <div class="cardx"><h2>جدول خاص للاستشارة الموسعة <span class="opt">(اختياري)</span></h2>
    <p class="muted small">دون جدول خاص يكون العضو متاحًا طوال الدوام الرسمي (${(S.getAll().paid_office_hours || []).map((h) => `${time.fmtHM(h.start)} – ${time.fmtHM(h.end)}`).join('، ') || 'غير محدد'}). الجدول الخاص يُطبَّق داخل الدوام فقط. احذف كل الفترات للعودة إلى الدوام الرسمي.</p>
    <form method="post" action="/admin/team/${u.id}/availability" id="avail-form">${csrf(ctx)}
      <div id="avail-rows">
      ${availability.map((a) => html`<div class="inline-form avail-row"><select class="select input-sm" name="dow">${DOW_OPTS.map(([i, n]) => html`<option value="${i}" ${a.dow === i ? 'selected' : ''}>${n}</option>`)}</select>
        من <input class="input input-sm" type="time" name="start" value="${time.minToHM(a.start_min)}" required> إلى <input class="input input-sm" type="time" name="end" value="${time.minToHM(a.end_min)}" required>
        <button type="button" class="btn btn-quiet btn-sm" data-remove-row>حذف</button></div>`)}
      </div>
      <template id="avail-template"><div class="inline-form avail-row"><select class="select input-sm" name="dow">${DOW_OPTS.map(([i, n]) => html`<option value="${i}">${n}</option>`)}</select>
        من <input class="input input-sm" type="time" name="start" value="16:00" required> إلى <input class="input input-sm" type="time" name="end" value="21:00" required>
        <button type="button" class="btn btn-quiet btn-sm" data-remove-row>حذف</button></div></template>
      <p></p>
      <div class="actions"><button type="button" class="btn btn-quiet btn-sm" id="avail-add">إضافة فترة</button><button class="btn btn-primary btn-sm">حفظ التوافر</button></div>
      <p class="muted small">تُعرض المواعيد للعملاء من هذه الفترات فقط، وبعد استبعاد الحجوزات والإجازات وأوقات المناوبة.</p>
    </form>
  </div>
  <div class="cardx"><h2>الإجازات الخاصة بالعضو</h2>
    <form method="post" action="/admin/team/${u.id}/timeoff" class="inline-form">${csrf(ctx)}
      من <input class="input input-sm" type="date" name="start" required> إلى <input class="input input-sm" type="date" name="end" required>
      <input class="input input-sm" name="note" placeholder="ملاحظة" maxlength="100"><button class="btn btn-primary btn-sm">إضافة</button></form>
    <ul class="checklist">${timeOff.map((t) => html`<li><span>${time.fmtDate(t.start_date)} — ${time.fmtDate(t.end_date)} ${t.note || ''}</span>
      <form method="post" action="/admin/team/${u.id}/timeoff/${t.id}/delete" class="inline-form">${csrf(ctx)}<button class="btn btn-quiet btn-sm">حذف</button></form></li>`)}</ul>
  </div>`);
}

function paymentsPage(ctx, { rows, totals, f }) {
  return layout(ctx, 'المدفوعات', html`<h1>المدفوعات والاسترداد</h1>
  <div class="kpi cardx">
    <div><span class="k">مدفوعات ناجحة (حقيقية)</span><span class="v">${S.fmtSAR(totals.paid)}</span></div>
    <div><span class="k">المسترد</span><span class="v">${S.fmtSAR(totals.refunded)}</span></div>
    <div><span class="k">بانتظار الدفع الآن</span><span class="v">${totals.pending}</span></div>
    <div><span class="k">تحتاج استرداد</span><span class="v">${totals.needRefund}</span></div>
  </div>
  <form method="get" class="inline-form cardx"><select class="select input-sm" name="status"><option value="">كل الحالات</option>
    ${Object.entries(B.PAYMENT_STATUS_LABEL).map(([k, v]) => html`<option value="${k}" ${f.status === k ? 'selected' : ''}>${v}</option>`)}</select>
    <button class="btn btn-quiet btn-sm">تصفية</button></form>
  <div class="cardx table-wrap"><table class="t">
    <tr><th>التاريخ</th><th>الحجز</th><th>العميل</th><th>المبلغ</th><th>الحالة</th><th>المسترد</th><th>الوسيلة</th><th>البيئة</th></tr>
    ${rows.length ? rows.map((p) => html`<tr><td class="nowrap">${time.fmtDateTime(p.created_at)}</td><td><a href="/admin/bookings/${p.booking_id}">${p.ref}</a>${p.needs_attention ? html` <span class="tag s-unreachable">!</span>` : ''}</td>
      <td>${p.client_name}</td><td>${S.fmtSAR(p.amount_halalas)}</td><td>${payTag(p)}</td><td>${p.refunded_halalas ? S.fmtSAR(p.refunded_halalas) : ''}</td><td>${p.method || ''}</td><td>${p.live ? 'حقيقي' : 'اختبار'}</td></tr>`) : html`<tr><td colspan="8" class="muted">لا توجد عمليات.</td></tr>`}
  </table></div>`);
}

function settingsPage(ctx, { s }) {
  const pb = S.priceBreakdown(s);
  const pbComp = S.priceBreakdown(s, 'comprehensive');
  const ta = (name, label) => html`<div class="field"><label>${label}</label><textarea class="textarea" name="${name}" rows="6">${s[name]}</textarea></div>`;
  return layout(ctx, 'الأسعار والنصوص', html`<h1>الأسعار والمدد والنصوص</h1>
  <form method="post" action="/admin/settings">${csrf(ctx)}
  <div class="cardx"><h2>الاستشارة الموسعة</h2>
    <label class="check"><input type="checkbox" name="paid_enabled" value="1" ${s.paid_enabled ? 'checked' : ''}> تفعيل الحجز المدفوع للعملاء <span class="muted small">(لا يعمل إلا بعد اكتمال بنود الجاهزية)</span></label>
    <div class="form-grid">
      <div class="field"><label>السعر (ريال)</label><input class="input input-sm" name="price" inputmode="decimal" value="${s.paid_price_halalas ? sar(s.paid_price_halalas) : ''}" placeholder="مثال: 300"></div>
      <div class="field"><label>نسبة ضريبة القيمة المضافة %</label><input class="input input-sm" type="number" step="0.01" min="0" max="100" name="vat_rate" value="${s.vat_rate}"></div>
      <div class="field"><label>الرقم الضريبي <span class="opt">(اختياري)</span></label><input class="input input-sm ltr" name="vat_number" value="${s.vat_number}"></div>
      <div class="field"><label>الدوام الرسمي — الفترة الأولى</label><span class="inline-form"><input class="input input-sm" type="time" name="oh1_start" value="${s.paid_office_hours?.[0]?.start || ''}"> إلى <input class="input input-sm" type="time" name="oh1_end" value="${s.paid_office_hours?.[0]?.end || ''}"></span></div>
      <div class="field"><label>الدوام الرسمي — الفترة الثانية <span class="opt">(اختياري)</span></label><span class="inline-form"><input class="input input-sm" type="time" name="oh2_start" value="${s.paid_office_hours?.[1]?.start || ''}"> إلى <input class="input input-sm" type="time" name="oh2_end" value="${s.paid_office_hours?.[1]?.end || ''}"></span></div>
      <div class="field"><label>مدة الاستشارة (دقيقة)</label><input class="input input-sm" type="number" min="15" max="240" name="paid_duration_min" value="${s.paid_duration_min}"></div>
      <div class="field"><label>الفاصل بين الحجوزات (دقيقة)</label><input class="input input-sm" type="number" min="0" max="120" name="paid_buffer_min" value="${s.paid_buffer_min}"></div>
      <div class="field"><label>خطوة المواعيد (دقيقة)</label><input class="input input-sm" type="number" min="5" max="120" name="paid_slot_step_min" value="${s.paid_slot_step_min}"></div>
      <div class="field"><label>أقل مهلة قبل الموعد (دقيقة)</label><input class="input input-sm" type="number" min="0" max="10080" name="paid_min_notice_min" value="${s.paid_min_notice_min}"></div>
      <div class="field"><label>الحجز مقدمًا حتى (يوم)</label><input class="input input-sm" type="number" min="1" max="120" name="paid_days_ahead" value="${s.paid_days_ahead}"></div>
      <div class="field"><label>مدة الحجز المؤقت أثناء الدفع (دقيقة)</label><input class="input input-sm" type="number" min="5" max="30" name="hold_minutes" value="${s.hold_minutes}"></div>
      <div class="field"><label>مدة تسليم الرأي المكتوب (أيام عمل)</label><input class="input input-sm" type="number" min="1" max="30" name="opinion_business_days" value="${s.opinion_business_days}"></div>
      <div class="field"><label>مدة السؤال التوضيحي (ساعة)</label><input class="input input-sm" type="number" min="1" max="336" name="followup_hours" value="${s.followup_hours}"></div>
      <div class="field"><label>التذكير قبل الموعد (ساعات، مفصولة بفاصلة)</label><input class="input input-sm ltr" name="reminder_hours" value="${(s.reminder_hours || []).join(',')}"></div>
    </div>
    <p class="muted small">مواعيد الاستشارة الموسعة تُعرض داخل الدوام الرسمي فقط وفي أيام العمل. كل مستشار متاح طوال الدوام، إلا من حُدِّد له جدول خاص في صفحة الفريق فيُطبَّق جدوله داخل الدوام.</p>
    <label class="check"><input type="checkbox" name="vat_registered" value="1" ${s.vat_registered ? 'checked' : ''}> المكتب مسجّل في ضريبة القيمة المضافة (تُعرض الضريبة قبل الدفع)</label>
    <label class="check"><input type="checkbox" name="price_includes_vat" value="1" ${s.price_includes_vat ? 'checked' : ''}> السعر المدخل شامل للضريبة</label>
    <label class="check"><input type="checkbox" name="instant_enabled" value="1" ${s.instant_enabled ? 'checked' : ''}> إتاحة «استشر الآن» عند وجود مختص متاح فعليًا</label>
    ${pb ? html`<div class="alert alert-info">ما سيراه العميل قبل الدفع: ${s.vat_registered ? `قيمة الخدمة ${S.fmtSAR(pb.subtotal)} + ضريبة ${S.fmtSAR(pb.vat)} = ` : ''}الإجمالي ${S.fmtSAR(pb.total)}</div>` : html`<div class="alert alert-warn">لم يُحدَّد سعر بعد؛ تظهر البطاقة بعبارة «يُعلن السعر قريبًا» ولا يُقبل الدفع.</div>`}
  </div>
  <div class="cardx"><h2>الاستشارة الشاملة</h2>
    <input type="hidden" name="comp_form" value="1">
    <label class="check"><input type="checkbox" name="comp_enabled" value="1" ${s.comp_enabled ? 'checked' : ''}> إظهار بطاقة الاستشارة الشاملة وقبول حجزها <span class="muted small">(تعمل مع تفعيل الحجز المدفوع أعلاه)</span></label>
    <div class="form-grid">
      <div class="field"><label>السعر (ريال)</label><input class="input input-sm" name="comp_price" inputmode="decimal" value="${s.comp_price_halalas ? sar(s.comp_price_halalas) : ''}" placeholder="مثال: 900"></div>
      <div class="field"><label>مدة الاستشارة (دقيقة)</label><input class="input input-sm" type="number" min="30" max="240" name="comp_duration_min" value="${s.comp_duration_min}"></div>
      <div class="field"><label>أولوية الحجز: عرض مواعيد اليوم و… (يوم بعده)</label><input class="input input-sm" type="number" min="0" max="7" name="comp_days_ahead" value="${s.comp_days_ahead}"></div>
      <div class="field"><label>مدة المتابعة والاستفسارات بعد الاستشارة (يوم)</label><input class="input input-sm" type="number" min="1" max="60" name="comp_followup_days" value="${s.comp_followup_days}"></div>
      <div class="field"><label>الحد الأعلى لأسئلة المتابعة</label><input class="input input-sm" type="number" min="1" max="50" name="comp_max_followups" value="${s.comp_max_followups}"></div>
    </div>
    <p class="muted small">تستخدم الشاملة الدوام الرسمي والفاصل وخطوة المواعيد وأقل مهلة وبوابة الدفع وإعدادات الضريبة نفسها المحددة في الاستشارة الموسعة. القيمة 1 في الأولوية تعني «اليوم أو اليوم التالي». يختار العميل الحضور في المكتب أو المكالمة المرئية، ويظهر له رابط موقع المكتب على الخريطة عند اختيار الحضور.</p>
    ${pbComp ? html`<div class="alert alert-info">ما سيراه العميل قبل الدفع: ${s.vat_registered ? `قيمة الخدمة ${S.fmtSAR(pbComp.subtotal)} + ضريبة ${S.fmtSAR(pbComp.vat)} = ` : ''}الإجمالي ${S.fmtSAR(pbComp.total)}</div>` : html`<div class="alert alert-warn">لم يُحدَّد سعر للاستشارة الشاملة؛ لا يُقبل حجزها.</div>`}
  </div>
  <div class="cardx"><h2>بيانات المكتب</h2>
    <div class="form-grid">
      <div class="field"><label>اسم المكتب</label><input class="input input-sm" name="office_name" value="${s.office_name}" required></div>
      <div class="field"><label>هاتف التواصل</label><input class="input input-sm ltr" name="office_phone" value="${s.office_phone}"></div>
      <div class="field"><label>البريد</label><input class="input input-sm ltr" name="office_email" value="${s.office_email}"></div>
      <div class="field"><label>العنوان</label><input class="input input-sm" name="office_address" value="${s.office_address}"></div>
      <div class="field"><label>رقم ترخيص المحاماة <span class="opt">(يظهر أسفل الصفحة)</span></label><input class="input input-sm ltr" name="office_license" value="${s.office_license}"></div>
      <div class="field"><label>رابط موقع المكتب على الخريطة <span class="opt">(خرائط Google)</span></label><input class="input input-sm ltr" name="office_map_url" type="url" value="${s.office_map_url}" placeholder="https://maps.app.goo.gl/..."></div>
      <div class="field"><label>حساب تيك توك <span class="opt">(اسم المستخدم أو الرابط)</span></label><input class="input input-sm ltr" name="social_tiktok" value="${s.social_tiktok}" placeholder="@username"></div>
      <div class="field"><label>حساب سناب شات <span class="opt">(اسم المستخدم أو الرابط)</span></label><input class="input input-sm ltr" name="social_snapchat" value="${s.social_snapchat}" placeholder="username"></div>
    </div>
    <p class="muted small">تظهر أيقونتا الحسابين في الصفحة الرئيسية وفي صفحة العميل بعد تأكيد الحجز، مع دعوة للمتابعة. اتركهما فارغين لإخفائهما.</p>
    <div class="field"><label>تصنيفات الموضوع (تصنيف في كل سطر)</label><textarea class="textarea" name="categories" rows="6">${s.categories.join('\n')}</textarea></div>
  </div>
  <div class="cardx"><h2>النصوص والسياسات</h2>
    <div class="alert alert-warn">النصوص الحالية مسودات عامة. راجعها وعدّلها بما يتوافق مع سياسة المكتب الفعلية قبل اعتمادها.</div>
    ${ta('scope_text', 'نطاق الاستشارة')}
    ${ta('cancellation_text', 'سياسة الإلغاء والاسترداد')}
    ${ta('privacy_text', 'سياسة الخصوصية')}
    ${ta('terms_text', 'شروط الخدمة')}
    <label class="check"><input type="checkbox" name="policies_reviewed" value="1" ${s.policies_reviewed ? 'checked' : ''}> راجعتُ النصوص والسياسات وأعتمدها للنشر</label>
    <p class="muted small">أي تعديل على النصوص يرفع رقم إصدار السياسات، ويُحفظ مع كل حجز إصدار السياسة التي وافق عليها العميل.</p>
  </div>
  <button class="btn btn-primary">حفظ الإعدادات</button>
  </form>`);
}

function integrationsPage(ctx, { s, rd, base, tokens = [], newToken = null, manager = null }) {
  const secret = (name, label) => html`<div class="field"><label>${label}</label>
    <input class="input input-sm ltr" name="${name}" type="password" autocomplete="off" placeholder="${s[name] ? `محفوظ: ${S.mask(s[name])} — اتركه فارغًا للإبقاء` : 'غير مُعدّ'}">
    ${s[name] ? html`<label class="check small"><input type="checkbox" name="clear_${name}" value="1"> حذف القيمة المحفوظة</label>` : ''}</div>`;
  return layout(ctx, 'التكاملات', html`<h1>التكاملات وبيانات التشغيل</h1>
  ${readinessBox(rd)}
  <form method="post" action="/admin/integrations">${csrf(ctx)}
  <div class="cardx"><h2>رابط الموقع العام</h2>
    <div class="field"><label>الرابط (HTTPS)</label><input class="input input-sm ltr" name="site_url" type="url" value="${s.site_url}" placeholder="https://example.sa"></div>
    <p class="muted small">يُستخدم في روابط الحجز المرسلة للعملاء وفي عناوين العودة وإشعارات الدفع.</p>
  </div>
  <div class="cardx"><h2>بوابة الدفع — ميسّر (Moyasar)</h2>
    <p>صفحة دفع مستضافة لدى ميسّر تدعم مدى وApple Pay والبطاقات بحسب تفعيل حساب المكتب. لا تمر بيانات البطاقات على الموقع.</p>
    <p>الحالة: <strong>${{ none: 'غير مُعدّ — قبول المدفوعات معطّل', test: 'مفاتيح اختبار (sk_test) — لا تُقبل مدفوعات حقيقية', live: 'مفاتيح حقيقية (sk_live)', unknown: 'صيغة المفتاح غير معروفة' }[rd.mode]}</strong></p>
    <div class="form-grid">${secret('moyasar_secret_key', 'المفتاح السري (Secret Key)')}${secret('moyasar_webhook_secret', 'سرّ إشعارات Webhook (Shared Secret)')}</div>
    <p class="small">في لوحة ميسّر أضف Webhook بالعنوان: <code class="url">${base}/webhooks/moyasar</code> مع نفس السرّ أعلاه، وفعّل أحداث الدفع (payment_paid، payment_failed، payment_refunded).</p>
    <p class="muted small">يُؤكَّد الحجز فقط بعد أن يسأل الخادمُ ميسّرَ مباشرة بالمفتاح السري عن حالة الفاتورة؛ لا يُعتمد على صفحة العودة أو جسم الإشعار وحدهما، وتُتجاهل الإشعارات المكررة.</p>
  </div>
  <div class="cardx"><h2>الاجتماعات المرئية</h2>
    <div class="field"><label>وسيلة الاجتماعات</label><select class="select input-sm" name="meeting_provider">
      <option value="" ${!s.meeting_provider ? 'selected' : ''}>غير محددة</option>
      <option value="daily" ${s.meeting_provider === 'daily' ? 'selected' : ''}>Daily.co — غرفة خاصة تلقائية لكل حجز</option>
      <option value="manual" ${s.meeting_provider === 'manual' ? 'selected' : ''}>إدخال رابط يدوي لكل حجز (Zoom/Teams/Meet)</option></select></div>
    <div class="form-grid">${secret('daily_api_key', 'مفتاح Daily API')}</div>
    <p class="muted small">مع Daily تُنشأ غرفة خاصة (private) لكل حجز، ولا يدخلها إلا العميل والأعضاء المعيّنون برموز شخصية مؤقتة. «استشر الآن» يتطلب Daily.</p>
  </div>
  <div class="cardx"><h2>الرسائل النصية والبريد</h2>
    <div class="form-grid">
      <div class="field"><label>مزوّد الرسائل النصية</label><select class="select input-sm" name="sms_provider">
        <option value="" ${!s.sms_provider ? 'selected' : ''}>غير مُفعّل</option>
        <option value="taqnyat" ${s.sms_provider === 'taqnyat' ? 'selected' : ''}>تقنيات (Taqnyat)</option>
        <option value="unifonic" ${s.sms_provider === 'unifonic' ? 'selected' : ''}>يونيفونك (Unifonic)</option></select></div>
      ${secret('taqnyat_token', 'رمز تقنيات (Bearer Token)')}
      <div class="field"><label>اسم المرسل في تقنيات</label><input class="input input-sm ltr" name="taqnyat_sender" value="${s.taqnyat_sender}"></div>
      ${secret('unifonic_app_sid', 'AppSid يونيفونك')}
      <div class="field"><label>اسم المرسل في يونيفونك</label><input class="input input-sm ltr" name="unifonic_sender" value="${s.unifonic_sender}"></div>
    </div>
    <div class="form-grid">
      <div class="field"><label>خادم SMTP</label><input class="input input-sm ltr" name="smtp_host" value="${s.smtp_host}"></div>
      <div class="field"><label>المنفذ</label><input class="input input-sm ltr" type="number" name="smtp_port" value="${s.smtp_port}"></div>
      <div class="field"><label>المستخدم</label><input class="input input-sm ltr" name="smtp_user" value="${s.smtp_user}"></div>
      ${secret('smtp_pass', 'كلمة مرور SMTP')}
      <div class="field"><label>عنوان المرسل</label><input class="input input-sm ltr" name="smtp_from" value="${s.smtp_from}" placeholder="مكتب الشهراني <no-reply@example.sa>"></div>
    </div>
    <label class="check"><input type="checkbox" name="smtp_secure" value="1" ${s.smtp_secure ? 'checked' : ''}> اتصال SMTP آمن مباشر (المنفذ 465)</label>
    <label class="check"><input type="checkbox" name="notify_staff_sms" value="1" ${s.notify_staff_sms ? 'checked' : ''}> تنبيه أعضاء الفريق المعيّنين بالحجوزات الموسعة والفورية</label>
  </div>
  <div class="cardx" id="office-alerts"><h2>تنبيه المكتب بالحجوزات الجديدة</h2>
    <p>تصلك رسالة عند كل حجز جديد (مجاني أو مدفوع أو فوري)، وعند إلغاء العميل أو طلبه الإلغاء، وعند وصول سؤال توضيحي. لا تتضمن الرسالة رقم الهوية.</p>
    <div class="alert ${manager ? 'alert-info' : 'alert-warn'}">${manager
      ? html`مسؤول الحجوزات: <strong>${manager.name}</strong> — تُرسل له التنبيهات تلقائيًا على <span class="ltr">${manager.email}</span>${manager.phone && S.whatsappConfigured(s) ? html` وواتساب <span class="ltr">${V.displayPhone(manager.phone)}</span>` : ''}. للتغيير: «الفريق والتوافر» ← صفحة العضو.`
      : html`لم يُحدَّد مسؤول للحجوزات بعد. حدده من «الفريق والتوافر» ← صفحة العضو ← «مسؤول الحجوزات» لتصله التنبيهات على بريده.`}</div>
    <div class="form-grid">
      <div class="field"><label>بريد إضافي للتنبيه <span class="opt">(اختياري، بفاصلة)</span></label><input class="input input-sm ltr" name="office_notify_emails" value="${s.office_notify_emails}" placeholder="office@example.com"></div>
      <div class="field"><label>أرقام واتساب إضافية <span class="opt">(اختياري، بفاصلة)</span></label><input class="input input-sm ltr" name="office_notify_whatsapp" value="${s.office_notify_whatsapp}" placeholder="05XXXXXXXX"></div>
    </div>
    <p class="small">${s.smtp_host ? 'البريد: يُرسل عبر خادم SMTP المضبوط أعلاه.' : html`<strong>البريد:</strong> يلزم ضبط SMTP أعلاه. مع Gmail: الخادم <code class="url">smtp.gmail.com</code> المنفذ 465 (اتصال آمن)، المستخدم بريدك، وكلمة المرور «كلمة مرور تطبيق» من إعدادات أمان حساب Google.`}</p>
    <h3>واتساب (WhatsApp Cloud API الرسمي من Meta)</h3>
    <div class="form-grid">
      <div class="field"><label>معرّف رقم الهاتف (Phone number ID)</label><input class="input input-sm ltr" name="whatsapp_phone_number_id" value="${s.whatsapp_phone_number_id}" inputmode="numeric"></div>
      ${secret('whatsapp_token', 'رمز الوصول (Access token)')}
      <div class="field"><label>اسم القالب المعتمد</label><input class="input input-sm ltr" name="whatsapp_template" value="${s.whatsapp_template}"></div>
      <div class="field"><label>لغة القالب</label><input class="input input-sm ltr" name="whatsapp_template_lang" value="${s.whatsapp_template_lang}" maxlength="10"></div>
    </div>
    <details class="policy"><summary>طريقة إعداد واتساب</summary><div class="policy-body">
      <p>1) من Meta Business أنشئ تطبيقًا وأضف منتج WhatsApp، واربط رقمًا للإرسال (رقم غير مستخدم في تطبيق واتساب العادي)، ثم انسخ «Phone number ID» و«رمز وصول دائم» (System User).</p>
      <p>2) من WhatsApp Manager أنشئ قالبًا باسم <code class="url">new_booking</code> من فئة Utility وباللغة العربية، نصه مثلًا:</p>
      <p><code class="url">حجز جديد في موقع المكتب: {{1}} — العميل: {{2}} — الموعد: {{3}} — التفاصيل: {{4}}</code></p>
      <p>3) بعد اعتماد القالب أدخل البيانات هنا ورقم جوالك في «أرقام واتساب للتنبيه» واضغط «تجربة تنبيه المكتب». تحتسب Meta رسوم المحادثات حسب تسعيرتها.</p>
    </div></details>
  </div>
  <button class="btn btn-primary">حفظ التكاملات</button>
  </form>
  <div class="cardx"><h2>اختبار الإرسال</h2>
    <form method="post" action="/admin/integrations/test" class="inline-form">${csrf(ctx)}
      <input class="input input-sm ltr" name="to" placeholder="05XXXXXXXX أو بريد" required>
      <button class="btn btn-quiet btn-sm" name="kind" value="sms">رسالة SMS تجريبية</button>
      <button class="btn btn-quiet btn-sm" name="kind" value="email">بريد تجريبي</button>
      <button class="btn btn-quiet btn-sm" name="kind" value="daily" formnovalidate>اختبار مفتاح Daily</button>
    </form>
    <form method="post" action="/admin/integrations/test" class="inline-form">${csrf(ctx)}
      <button class="btn btn-primary btn-sm" name="kind" value="office">تجربة تنبيه المكتب (البريد والواتساب المضبوطان)</button>
    </form></div>
  <div class="cardx" id="office-app"><h2>ربط برنامج إدارة المكتب</h2>
    <p>يسحب برنامج إدارة المكتب الحجوزات من الموقع تلقائيًا: كل حجز يُضاف إلى «الاستشارات»، وتُضاف بيانات العميل إلى «العملاء» (أو تُحدَّث إن كان موجودًا)، مع مستنداته. الربط للقراءة فقط ولا يغيّر شيئًا في الموقع.</p>
    ${newToken ? html`<div class="alert alert-success"><p><strong>مفتاح الربط الجديد — انسخه الآن، فلن يظهر مرة أخرى:</strong></p>
      <p><code class="url" id="new-token">${newToken}</code></p>
      <p class="small">في البرنامج: الإعدادات ← «حجوزات الموقع» ← الصق رابط الموقع <code class="url">${base}</code> وهذا المفتاح.</p></div>` : ''}
    <form method="post" action="/admin/integrations/tokens" class="inline-form">${csrf(ctx)}
      <input class="input input-sm" name="name" placeholder="اسم الجهاز (مثلًا: جهاز المكتب)" maxlength="80">
      <button class="btn btn-primary btn-sm">إنشاء مفتاح ربط</button></form>
    ${tokens.length ? html`<div class="table-wrap"><table class="t"><tr><th>الاسم</th><th>المفتاح</th><th>أُنشئ</th><th>آخر استخدام</th><th>الحالة</th><th></th></tr>
      ${tokens.map((t) => html`<tr><td>${t.name}</td><td class="ltr small">${t.hint}</td><td class="nowrap">${time.fmtDateTime(t.created_at)}</td>
        <td class="nowrap">${t.last_used_at ? time.fmtDateTime(t.last_used_at) : 'لم يُستخدم بعد'}</td>
        <td>${t.revoked_at ? html`<span class="tag s-cancelled">ملغى</span>` : html`<span class="tag s-completed">فعّال</span>`}</td>
        <td>${t.revoked_at ? '' : html`<form method="post" action="/admin/integrations/tokens/${t.id}/revoke" class="inline-form">${csrf(ctx)}<label class="check small"><input type="checkbox" required> تأكيد</label><button class="btn btn-danger btn-sm">إلغاء المفتاح</button></form>`}</td></tr>`)}
    </table></div>` : html`<p class="muted small">لا توجد مفاتيح بعد.</p>`}
    <p class="muted small">يتضمن الربط بيانات العميل كاملة (ومنها رقم الهوية) والمستندات، عبر اتصال مشفّر. أنشئ مفتاحًا مستقلًا لكل جهاز، وألغِ أي مفتاح لم يعد مستخدمًا.</p>
  </div>`);
}

function accountPage(ctx) {
  return layout(ctx, 'حسابي', html`<h1>حسابي</h1>
  <form class="cardx" method="post" action="/admin/account">${csrf(ctx)}
    <h2>تغيير كلمة المرور</h2>
    <div class="form-grid">
      <div class="field"><label>كلمة المرور الحالية</label><input class="input input-sm" type="password" name="current" required autocomplete="current-password"></div>
      <div class="field"><label>كلمة المرور الجديدة</label><input class="input input-sm" type="password" name="password" required minlength="10" autocomplete="new-password"></div>
    </div>
    <button class="btn btn-primary btn-sm">حفظ</button>
  </form>`);
}

module.exports = {
  loginPage, dashboard, bookingsList, bookingDetail, calendar, freePage, schedulePage, teamPage, userPage,
  paymentsPage, settingsPage, integrationsPage, accountPage,
};
