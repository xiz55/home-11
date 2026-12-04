'use strict';
const { html, paragraphs, jsonScript } = require('../html');
const ar = require('../ar');
const { page, siteHeader } = require('./layout');
const { bookingSocial } = require('./social');
const V = require('../validate');
const S = require('../settings');
const A = require('../availability');
const B = require('../bookings');
const time = require('../time');
const files = require('../files');
const config = require('../config');

function idMasked(b) {
  if (!b.client_id_type) return '';
  return `${V.ID_TYPES[b.client_id_type] || ''} — ينتهي بـ ${b.client_id_last4 || ''}`;
}

function maskPhone(p) {
  const local = '0' + String(p).slice(3);
  return `${local.slice(0, 3)} ••• ${local.slice(-4)}`;
}

function docsBox(ctx, { allowUpload }) {
  const clientDocs = ctx.docs.filter((d) => d.kind !== 'opinion');
  return html`<div class="box">
    <h2>المستندات</h2>
    ${clientDocs.length
      ? html`<ul class="doc-list">${clientDocs.map((d) => html`<li><a href="${d.url}" target="_blank" rel="noopener">${d.original_name}</a><span class="muted small">${d.kind === 'office' ? 'من المكتب' : `${Math.ceil(d.size / 1024)} ك.ب`}</span></li>`)}</ul>
         <p class="hint">روابط المستندات مؤقتة وخاصة بك، وتنتهي صلاحيتها بعد دقائق. أعد تحميل الصفحة للحصول على روابط جديدة.</p>`
      : html`<p class="muted">لا توجد مستندات مرفقة.</p>`}
    ${allowUpload ? html`<form method="post" action="/b/${ctx.token}/docs" enctype="multipart/form-data" class="field">
        <label for="more-files">إضافة مستندات <span class="opt">(اختياري)</span></label>
        <span class="file-pick"><input class="file-native" id="more-files" type="file" name="files" multiple accept="${files.ACCEPT_ATTR}" required>
          <span class="file-btn" aria-hidden="true">اختيار الملفات</span><span class="file-names" data-file-names>لم يتم اختيار ملفات</span></span>
        <p class="hint">حتى ${config.MAX_FILES} ملفات، بحد ${config.MAX_FILE_MB} ميجابايت للملف (${files.ALLOWED_LABEL}).</p>
        <button class="btn btn-quiet btn-sm" type="submit">رفع المستندات</button>
      </form>` : ''}
  </div>`;
}

function linkBox(ctx) {
  return html`<div class="box">
    <h2>رابط حجزك الخاص</h2>
    <p class="small muted">احفظ هذا الرابط؛ هو وسيلتك لمتابعة الحجز والاطلاع على مستنداتك دون إنشاء حساب. لا تشاركه مع غيرك.</p>
    <div class="copy-link"><input class="input" readonly value="${ctx.link}" aria-label="رابط الحجز" id="booking-link"><button class="btn btn-quiet btn-sm" type="button" data-copy="booking-link">نسخ</button></div>
  </div>`;
}

function flashBox(ctx) {
  if (!ctx.flash) return '';
  return html`<div class="alert ${ctx.flash.type === 'error' ? 'alert-error' : 'alert-success'}" role="status">${ctx.flash.msg}</div>`;
}

function cancelBox(ctx, label, note) {
  return html`<details class="policy">
    <summary>${label}</summary>
    <div class="policy-body">
      <p>${note}</p>
      <form method="post" action="/b/${ctx.token}/cancel"><button class="btn btn-danger btn-sm" type="submit">تأكيد ${label}</button></form>
    </div>
  </details>`;
}

// ===================== المجانية =====================
function freeView(b, ctx) {
  const s = ctx.s;
  const periodName = A.PERIOD_NAME[b.free_period];
  const q = ctx.queue;
  let hero;
  if (b.status === 'confirmed' || b.status === 'in_progress') {
    hero = html`<div class="status-hero"><div class="icon ok">✓</div><h1>تم تأكيد حجزك</h1></div>
      <p class="confirm-msg">تم تأكيد حجزك في الفترة ${periodName} يوم ${time.fmtDate(b.free_date)}. سنتصل بك على الرقم المسجل خلال الفترة الموضحة.</p>`;
  } else if (b.status === 'waitlist') {
    hero = html`<div class="status-hero"><div class="icon wait">…</div><h1>أنت في قائمة الانتظار</h1></div>
      <div class="alert alert-warn"><p>اكتملت حجوزات الفترة ${periodName} يوم ${time.fmtDate(b.free_date)}، وسُجّل طلبك في قائمة الانتظار.</p>
      <p><strong>إذا لم يتم التواصل معك، فنعتذر منك لكثرة حجوزات الاستشارات في هذا اليوم.</strong></p>
      <p>وإذا توفّر مقعد نتيجة إلغاء، يُنقل طلبك تلقائيًا إلى الحجوزات المؤكدة ويظهر ذلك هنا.</p></div>`;
  } else if (b.status === 'completed') {
    hero = html`<div class="status-hero"><div class="icon ok">✓</div><h1>تمت الاستشارة</h1><p class="muted">شكرًا لتواصلك مع المكتب.</p></div>`;
  } else if (b.status === 'unreachable') {
    hero = html`<div class="status-hero"><div class="icon off">!</div><h1>تعذّر الاتصال بك</h1></div>
      <div class="alert alert-warn">حاول المكتب الاتصال بك على الرقم المسجل ${ar.times(b.call_attempts)} دون رد. يمكنك حجز فترة جديدة من الصفحة الرئيسية.</div>`;
  } else {
    hero = html`<div class="status-hero"><div class="icon off">×</div><h1>الحجز ملغى</h1>
      <p class="muted">${B.CANCEL_REASONS[b.cancel_reason] || ''}</p></div>
      ${b.cancel_reason === 'upgraded_to_paid' ? html`<div class="alert alert-info">أُلغي الحجز المجاني تلقائيًا بعد تأكيد استشارتك الموسعة المدفوعة.</div>` : ''}`;
  }

  const stats = [];
  stats.push(html`<div class="stat"><span class="k">رقم الحجز (ثابت)</span><span class="v ltr">${b.ref}</span></div>`);
  if (q?.type === 'queue') {
    stats.push(html`<div class="stat"><span class="k">ترتيب الانتظار الحالي</span><span class="v">${q.position}</span><span class="s">يتغير بحسب سير الاتصالات الفعلية</span></div>`);
  } else if (q?.type === 'in_progress') {
    stats.push(html`<div class="stat"><span class="k">الحالة الآن</span><span class="v">جارٍ الاتصال</span></div>`);
  } else if (q?.type === 'waitlist') {
    stats.push(html`<div class="stat"><span class="k">ترتيبك في قائمة الانتظار</span><span class="v">${q.position}</span><span class="s">ليس تأكيدًا للاتصال</span></div>`);
  }

  const active = ['confirmed', 'waitlist'].includes(b.status);
  return html`
  ${hero}
  ${flashBox(ctx)}
  <div class="box">
    <div class="stat-row">${stats}</div>
    <dl class="kv">
      <dt>نوع الاستشارة</dt><dd>الاستشارة الهاتفية المجانية (${ar.minutes(s.free_duration_min)})</dd>
      <dt>اليوم</dt><dd>${time.fmtDate(b.free_date)} <span class="muted small">(${time.fmtHijri(b.free_date)})</span></dd>
      <dt>الفترة</dt><dd>الفترة ${periodName}</dd>
      <dt>رقم الجوال المسجل</dt><dd class="ltr">${maskPhone(b.client_phone)}</dd>
      ${b.client_city ? html`<dt>المدينة</dt><dd>${b.client_city}</dd>` : ''}
      ${b.client_id_type ? html`<dt>إثبات الهوية</dt><dd>${idMasked(b)}</dd>` : ''}
      <dt>التصنيف</dt><dd>${b.category}</dd>
      ${b.call_attempts > 0 && b.status === 'confirmed' ? html`<dt>محاولات الاتصال</dt><dd>حاول المكتب الاتصال بك ${ar.times(b.call_attempts)} دون رد، وسيعيد المحاولة خلال الفترة نفسها.</dd>` : ''}
    </dl>
    ${b.status === 'waitlist' && ctx.nearest ? html`<div class="alert alert-info">أقرب فترة متاحة الآن: ${ctx.nearest.dayLabel} ${ctx.nearest.periodLabel}. يمكنك إلغاء طلب الانتظار وحجزها من الصفحة الرئيسية.</div>` : ''}
  </div>
  ${['confirmed', 'in_progress', 'waitlist', 'completed'].includes(b.status) ? bookingSocial(s) : ''}
  ${docsBox(ctx, { allowUpload: active })}
  ${linkBox(ctx)}
  ${active ? cancelBox(ctx, b.status === 'waitlist' ? 'إلغاء طلب الانتظار' : 'إلغاء الحجز', 'سيُحرَّر مقعدك في الفترة لعميل آخر. يمكنك الحجز مجددًا في أي وقت.') : ''}
  ${active && ctx.paidOpen ? html`<div class="upsell">
      <p><strong>تحتاج موعدًا محددًا ودراسة تفصيلية؟</strong> احجز الاستشارة الموسعة لمدة ${ar.minutes(s.paid_duration_min)} مع رأي مكتوب.</p>
      <p class="small">حجزك المجاني يبقى قائمًا، ولا يُلغى إلا بعد نجاح دفع الاستشارة الموسعة وتأكيدها.</p>
      <a class="btn btn-gold btn-block" href="/?upgrade=${ctx.token}#paid-card">الانتقال للاستشارة الموسعة</a>
    </div>` : ''}`;
}

// ===================== المدفوعة =====================
function paidView(b, ctx) {
  const s = ctx.s;
  const p = ctx.payment;
  const isInstant = b.mode === 'instant';
  const comp = B.isComp(b);
  const inPerson = b.attendance === 'in_person';
  const durMin = b.start_at && b.end_at ? Math.round((b.end_at - b.start_at) / 60000) : S.pkgDuration(s, b.package);
  const mapLink = s.office_map_url ? html`<a href="${s.office_map_url}" target="_blank" rel="noopener">موقع مكتبنا على الخريطة</a>` : '';
  const when = isInstant && b.status === 'pending_payment' ? 'فورًا بعد تأكيد الدفع' : `${time.fmtDateTime(b.start_at)} (بتوقيت السعودية)`;
  let hero;
  let extra = '';
  if (b.status === 'pending_payment') {
    const holdValid = b.hold_expires_at > time.now();
    const verifying = ctx.from === 'pay';
    hero = html`<div class="status-hero"><div class="icon wait">…</div><h1>${verifying ? 'جارٍ التحقق من الدفع' : 'بانتظار إتمام الدفع'}</h1></div>`;
    extra = html`
      ${verifying ? html`<div class="alert alert-info"><span class="spinner"></span> نتحقق من نجاح الدفع مباشرة لدى بوابة الدفع. يُؤكَّد الحجز تلقائيًا فور التحقق، ولا حاجة لإعادة الدفع.</div>` : ''}
      ${ctx.from === 'back' ? html`<div class="alert alert-warn">لم تكتمل عملية الدفع ولم يُخصم أي مبلغ. يمكنك إعادة المحاولة ما دام الموعد محجوزًا مؤقتًا.</div>` : ''}
      ${p?.failure_reason && !verifying ? html`<div class="alert alert-error">لم تنجح محاولة الدفع السابقة. يمكنك إعادة المحاولة أو استخدام وسيلة دفع أخرى.</div>` : ''}
      ${holdValid ? html`<p>${isInstant ? 'المختص محجوز لك مؤقتًا' : 'الموعد محجوز لك مؤقتًا'} حتى <strong>${time.fmtTime(b.hold_expires_at)}</strong>. لن يُعدّ الحجز مؤكدًا قبل تحقق الخادم من نجاح الدفع.</p>
        ${p?.checkout_url ? html`<a class="btn btn-gold btn-block" href="${p.checkout_url}">${verifying ? 'العودة لصفحة الدفع' : 'إكمال الدفع'} — ${S.fmtSAR(b.total_halalas)}</a>` : ''}` : html`<p>انتهت مدة الحجز المؤقت.</p>`}
      <p></p>
      ${cancelBox(ctx, 'إلغاء الحجز وتحرير الموعد', 'لن يُخصم أي مبلغ، وسيُتاح الموعد لغيرك.')}`;
  } else if (b.status === 'confirmed' || b.status === 'in_progress') {
    hero = html`<div class="status-hero"><div class="icon ok">✓</div><h1>تم تأكيد حجزك</h1></div>
      <p class="confirm-msg">${isInstant ? 'تم الدفع وتأكيد الحجز فورًا. يمكنك بدء الاستشارة الآن عبر زر الدخول للمكالمة.' : `تم الدفع وتأكيد حجز ${comp ? 'استشارتك الشاملة' : 'استشارتك الموسعة'}${inPerson ? ' حضوريًا في مقر المكتب' : ''} يوم ${time.fmtDateTime(b.start_at)} بتوقيت السعودية.`}</p>`;
  } else if (b.status === 'completed') {
    hero = html`<div class="status-hero"><div class="icon ok">✓</div><h1>اكتملت الاستشارة</h1></div>`;
  } else {
    const paidMoney = p && ['paid', 'refund_pending', 'partially_refunded', 'refunded'].includes(p.status);
    hero = html`<div class="status-hero"><div class="icon off">×</div><h1>الحجز ملغى</h1><p class="muted">${B.CANCEL_REASONS[b.cancel_reason] || ''}</p></div>
      ${b.cancel_reason === 'slot_unavailable_after_payment' ? html`<div class="alert alert-warn">تم استلام دفعتك، لكن الموعد لم يعد متاحًا عند اكتمال الدفع، لذلك لم يُعتبر الحجز مؤكدًا. سيتواصل معك المكتب لتحديد موعد بديل أو استرداد المبلغ كاملًا.</div>` : ''}
      ${paidMoney && p.status === 'paid' && b.cancel_reason !== 'slot_unavailable_after_payment' ? html`<div class="alert alert-info">المبلغ المدفوع قيد المعالجة وفق سياسة الإلغاء والاسترداد.</div>` : ''}
      ${p && ['refunded', 'partially_refunded'].includes(p.status) ? html`<div class="alert alert-success">تم استرداد ${S.fmtSAR(p.refunded_halalas)} إلى وسيلة الدفع نفسها.</div>` : ''}`;
  }

  const meetingBlock = (() => {
    if (!['confirmed', 'in_progress'].includes(b.status)) return '';
    if (inPerson) {
      return html`<div class="box"><h2>مكان الاستشارة</h2>
        <p>حضوريًا في مقر المكتب${s.office_address ? ` — ${s.office_address}` : ''}، يوم ${time.fmtDateTime(b.start_at)} بتوقيت السعودية.</p>
        ${s.office_map_url ? html`<a class="btn btn-gold btn-block" href="${s.office_map_url}" target="_blank" rel="noopener">موقع مكتبنا على الخريطة</a>` : ''}
        <p class="hint">يمكنك إحضار أصول المستندات المتعلقة بالموضوع، وللتواصل مع المكتب استخدم رقم الهاتف أسفل الصفحة.</p></div>`;
    }
    const m = ctx.meeting;
    let inner;
    if (!m.ready) {
      inner = b.meeting_error
        ? html`<div class="alert alert-warn">تعذّر تجهيز رابط الاجتماع تلقائيًا، والمكتب يعمل على ذلك الآن وسيتواصل معك.</div>`
        : html`<p class="muted">${isInstant ? html`<span class="spinner"></span> جارٍ تجهيز رابط المكالمة…` : 'يظهر رابط الاجتماع هنا عند تجهيزه.'}</p>`;
    } else if (m.canJoin) {
      inner = html`<a class="btn btn-gold btn-block" href="/b/${ctx.token}/join" rel="noopener">دخول الاجتماع الآن</a>
        <p class="hint">الرابط خاص بحجزك، ولا يدخل الاجتماع إلا أنت والمختصون المعيّنون من المكتب.</p>`;
    } else if (time.now() < m.window.opensAt) {
      inner = html`<p>يتاح زر الدخول قبل الموعد بـ 15 دقيقة (من ${time.fmtTime(m.window.opensAt)}).</p>`;
    } else {
      inner = html`<p class="muted">انتهت مدة الاجتماع.</p>`;
    }
    return html`<div class="box"><h2>الاجتماع المرئي</h2>${inner}</div>`;
  })();

  const op = ctx.opinion;
  const opinionBlock = (() => {
    if (!['confirmed', 'in_progress', 'completed'].includes(b.status)) return '';
    if (!op?.delivered_at) {
      return html`<div class="box"><h2>${comp ? 'مذكرة الرأي القانوني' : 'الرأي القانوني المكتوب'}</h2>
        <p>${comp ? 'تُرسل مذكرة رأي قانوني تفصيلية موقّعة' : 'يُرسل'} خلال ${ar.workDays(b.opinion_days)} من تاريخ الاستشارة${b.opinion_due_date ? html` — الموعد المتوقع: <strong>${time.fmtDate(b.opinion_due_date)}</strong>` : ''}، ويظهر هنا عند تسليمه.</p></div>`;
    }
    const opDoc = ctx.docs.find((d) => d.id === op.document_id);
    const fu = ctx.followup;
    const fw = ctx.followupWindow;
    const opBox = html`<div class="box"><h2>${comp ? 'مذكرة الرأي القانوني' : 'الرأي القانوني المكتوب'}</h2>
      <p class="small muted">سُلّم في ${time.fmtDateTime(op.delivered_at)}</p>
      ${op.summary ? html`<div class="summary">${paragraphs(op.summary)}</div>` : ''}
      ${opDoc ? html`<a class="btn btn-primary" href="${opDoc.url}" target="_blank" rel="noopener">${comp ? 'فتح المذكرة' : 'فتح الرأي المكتوب'} (${opDoc.original_name})</a>` : ''}
    </div>`;
    if (comp) return opBox;
    return html`${opBox}
    <div class="box"><h2>السؤال التوضيحي</h2>
      ${fu ? html`<p><strong>سؤالك:</strong></p>${paragraphs(fu.question)}
          ${fu.answer ? html`<p><strong>رد المكتب:</strong></p>${paragraphs(fu.answer)}` : html`<p class="muted">تم استلام سؤالك، وسيظهر الرد هنا.</p>`}`
        : fw.open ? html`<form method="post" action="/b/${ctx.token}/followup">
            <div class="field"><label for="fu-q">سؤال توضيحي واحد متعلق بالاستشارة</label>
            <textarea class="textarea" id="fu-q" name="question" required minlength="10" maxlength="1500"></textarea>
            <p class="hint">متاح حتى ${time.fmtDateTime(fw.closesAt)}. يقتصر على توضيح ما ورد في الرأي المكتوب.</p></div>
            <button class="btn btn-primary" type="submit">إرسال السؤال</button></form>`
          : html`<p class="muted">انتهت مدة إرسال السؤال التوضيحي.</p>`}
    </div>`;
  })();

  // الشاملة: متابعة واستفسارات متعددة بعد الاستشارة (سؤال واحد بانتظار الرد في كل مرة)
  const compFollowups = (() => {
    if (!comp || !['confirmed', 'in_progress', 'completed'].includes(b.status)) return '';
    const fw = ctx.followupWindow || {};
    const list = ctx.followups || [];
    if (fw.reason === 'not_started') {
      return html`<div class="box"><h2>المتابعة والاستفسارات</h2>
        <p class="muted">تبدأ بعد موعد الاستشارة وتستمر ${ar.days(s.comp_followup_days)}، ويمكنك خلالها إرسال استفساراتك المتعلقة بالموضوع والاطلاع على ردود المكتب هنا.</p></div>`;
    }
    return html`<div class="box"><h2>المتابعة والاستفسارات</h2>
      ${list.map((f, i) => html`<div class="fu-item"><p><strong>استفسارك${list.length > 1 ? ` (${i + 1})` : ''}:</strong></p>${paragraphs(f.question)}
        ${f.answer ? html`<p><strong>رد المكتب:</strong></p>${paragraphs(f.answer)}` : html`<p class="muted">تم استلام استفسارك، وسيظهر الرد هنا.</p>`}</div>`)}
      ${fw.open ? html`<form method="post" action="/b/${ctx.token}/followup">
          <div class="field"><label for="fu-q">${list.length ? 'استفسار جديد' : 'أرسل استفسارك'} متعلق بموضوع الاستشارة</label>
          <textarea class="textarea" id="fu-q" name="question" required minlength="10" maxlength="1500"></textarea>
          <p class="hint">المتابعة متاحة حتى ${time.fmtDateTime(fw.closesAt)}. يُرسل استفسار واحد في كل مرة، ويمكنك إرسال استفسار جديد بعد الرد.</p></div>
          <button class="btn btn-primary" type="submit">إرسال الاستفسار</button></form>`
        : fw.reason === 'pending' ? html`<p class="hint">يمكنك إرسال استفسار جديد بعد الرد على استفسارك الحالي (المتابعة متاحة حتى ${time.fmtDateTime(fw.closesAt)}).</p>`
          : fw.reason === 'limit' ? html`<p class="muted">بلغت الحد الأعلى لعدد الاستفسارات في مدة المتابعة.</p>`
            : html`<p class="muted">انتهت مدة المتابعة والاستفسارات.</p>`}
    </div>`;
  })();

  const team = ctx.members.filter((m) => m.name);
  return html`
  ${hero}
  ${flashBox(ctx)}
  ${extra}
  ${meetingBlock}
  <div class="box">
    <div class="stat-row"><div class="stat"><span class="k">رقم الحجز</span><span class="v ltr">${b.ref}</span></div></div>
    <dl class="kv">
      <dt>الخدمة</dt><dd>${comp ? 'الاستشارة الشاملة' : 'الاستشارة القانونية الموسعة'} (${ar.minutes(durMin)})</dd>
      <dt>الموعد</dt><dd>${when}</dd>
      ${comp ? html`<dt>طريقة الاستشارة</dt><dd>${inPerson ? html`حضوريًا في مقر المكتب${s.office_address ? ` — ${s.office_address}` : ''}${mapLink ? html` — ${mapLink}` : ''}` : 'مكالمة مرئية عبر رابط خاص بحجزك'}</dd>
      <dt>تشمل الباقة</dt><dd>مراجعة جميع المستندات، مذكرة رأي قانوني تفصيلية موقّعة، صياغة مستند واحد (إنذار، خطاب، أو رد)، ومتابعة واستفسارات لمدة ${ar.days(s.comp_followup_days)}</dd>`
        : html`<dt>وسيلة التواصل</dt><dd>مكالمة مرئية عبر رابط خاص بحجزك</dd>`}
      ${['confirmed', 'in_progress', 'completed'].includes(b.status) && team.length ? html`<dt>من المكتب</dt><dd>${team.map((m) => m.name + (m.title ? ` (${m.title})` : '')).join('، ')}</dd>` : ''}
      ${b.client_city ? html`<dt>المدينة</dt><dd>${b.client_city}</dd>` : ''}
      ${b.client_id_type ? html`<dt>إثبات الهوية</dt><dd>${idMasked(b)}</dd>` : ''}
      <dt>التصنيف</dt><dd>${b.category}</dd>
      <dt>المبلغ</dt><dd>${S.fmtSAR(b.total_halalas)}${b.vat_halalas ? ` (شامل ضريبة ${S.fmtSAR(b.vat_halalas)})` : ''}${p?.status === 'paid' ? ' — مدفوع' : ''}${p?.method ? ` عبر ${p.method}` : ''}</dd>
    </dl>
    <p class="hint">يراجع المكتب تعارض المصالح قبل الاطلاع التفصيلي، وعند تعذّر تقديم الخدمة يُعرض موعد بديل أو استرداد كامل.</p>
  </div>
  ${['confirmed', 'in_progress', 'completed'].includes(b.status) ? bookingSocial(s) : ''}
  ${opinionBlock}
  ${compFollowups}
  ${docsBox(ctx, { allowUpload: ['pending_payment', 'confirmed', 'in_progress'].includes(b.status) })}
  ${linkBox(ctx)}
  ${b.status === 'confirmed' ? (b.cancel_requested_at
    ? html`<div class="alert alert-info">تم استلام طلب الإلغاء، وسيتواصل معك المكتب وفق سياسة الإلغاء والاسترداد.</div>`
    : cancelBox(ctx, 'طلب إلغاء الاستشارة', 'يُراجَع الطلب وفق سياسة الإلغاء والاسترداد الموضحة عند الحجز، ويتواصل معك المكتب.')) : ''}
  <details class="policy"><summary>سياسة الإلغاء والاسترداد</summary><div class="policy-body">${paragraphs(s.cancellation_text)}</div></details>
  <details class="policy"><summary>نطاق الاستشارة</summary><div class="policy-body">${paragraphs(s.scope_text)}</div></details>`;
}

function renderBooking(b, ctx) {
  const body = html`${siteHeader()}
  <main class="status-page"><div class="wrap narrow">
    ${b.kind === 'free' ? freeView(b, ctx) : paidView(b, ctx)}
  </div></main>
  ${jsonScript('booking-state', { token: ctx.token, version: ctx.version, poll: ctx.poll })}`;
  return page({ title: `حجز ${b.ref}`, body, scripts: ['/js/booking.js?v=1'], noindex: true, night: true });
}

function renderMessage({ title, message, kind = 'info', action }) {
  const body = html`${siteHeader()}
  <main class="status-page"><div class="wrap narrow">
    <div class="status-hero"><h1>${title}</h1></div>
    <div class="alert alert-${kind}">${message}</div>
    ${action ? html`<p><a class="btn btn-primary" href="${action.href}">${action.label}</a></p>` : html`<p><a class="btn btn-primary" href="/">الصفحة الرئيسية</a></p>`}
  </div></main>`;
  return page({ title, body, noindex: true, night: true });
}

module.exports = { renderBooking, renderMessage, maskPhone };
