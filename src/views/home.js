'use strict';
const { html, raw, paragraphs, jsonScript } = require('../html');
const ar = require('../ar');
const { page, siteHeader } = require('./layout');
const { homeSocial } = require('./social');
const S = require('../settings');
const files = require('../files');
const config = require('../config');

const ICON_PHONE = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.9.6 2.8.7a2 2 0 0 1 1.7 2z"/></svg>');
const ICON_BRIEFCASE = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="M8.5 7V5.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2V7"/><path d="M2.5 12.5h19"/><path d="M10.5 12.5v1.5h3v-1.5"/></svg>');
const ICON_VIDEO = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="13" height="12" rx="2"/><path d="m15 10 6-3.5v11L15 14"/><path d="M5.5 10h6M5.5 13h4"/></svg>');

function priceHtml(pb, s) {
  if (!pb) return html`<p class="tile-price">يُعلن السعر قريبًا</p>`;
  return html`<p class="tile-price">${S.fmtSAR(pb.total)}<small>${s.vat_registered ? `شامل ضريبة القيمة المضافة ${pb.vatRate}%` : 'السعر الإجمالي'}</small></p>`;
}

// قائمة الميزات بأسلوب بطاقات التجربة الافتتاحية: رقم ذهبي لكل ميزة
function features(items, excluded = [], highlighted = []) {
  const two = (n) => String(n).padStart(2, '0');
  return html`<ol class="tile-features">
    ${items.map((t, i) => html`<li><span class="fnum" aria-hidden="true">${two(i + 1)}</span><span>${t}</span></li>`)}
    ${highlighted.map((t, i) => html`<li class="hl"><span class="fnum" aria-hidden="true">${two(items.length + i + 1)}</span><span><span class="hl-check" aria-hidden="true">✓</span>${t}</span></li>`)}
    ${excluded.map((t) => html`<li class="no"><span class="fnum" aria-hidden="true">—</span><span>${t}</span></li>`)}
  </ol>`;
}

function policiesBlock(s) {
  return html`<details class="policy" id="policies"><summary>سياسة الخصوصية وشروط الخدمة والإلغاء</summary><div class="policy-body">
    <h4 id="policy-privacy">سياسة الخصوصية</h4>${paragraphs(s.privacy_text)}
    <h4 id="policy-terms">شروط الخدمة</h4>${paragraphs(s.terms_text)}
    <h4 id="policy-scope">نطاق الاستشارة</h4>${paragraphs(s.scope_text)}
    <h4 id="policy-cancel">سياسة الإلغاء والاسترداد</h4>${paragraphs(s.cancellation_text)}
  </div></details>`;
}

function consentBox(name) {
  return html`<label class="consent"><input type="checkbox" name="consent" value="yes" required data-${name}-consent>
    <span>اطلعت على <a href="#policy-privacy" data-open-policy="policy-privacy">سياسة الخصوصية</a> و<a href="#policy-terms" data-open-policy="policy-terms">شروط الخدمة</a> وأوافق عليها، وأعلم أن طلب الاستشارة لا يعني قبول الترافع أو التوكيل.</span></label>`;
}

const ICON_UPLOAD = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4"/><path d="m7 9 5-5 5 5"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>');
const ICON_PIN = raw('<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>');
const CITIES = ['الرياض', 'جدة', 'مكة المكرمة', 'المدينة المنورة', 'الدمام', 'الخبر', 'الظهران', 'الأحساء', 'القطيف', 'الجبيل', 'الطائف', 'أبها', 'خميس مشيط', 'جازان', 'نجران', 'الباحة', 'تبوك', 'حائل', 'بريدة', 'عنيزة', 'سكاكا', 'عرعر', 'ينبع', 'القنفذة', 'بيشة', 'الخرج', 'حفر الباطن', 'المجمعة', 'الدوادمي', 'محايل عسير'];
const ID_LABELS = {
  national: { label: 'رقم الهوية الوطنية', ph: '1XXXXXXXXX', mode: 'numeric', max: 10 },
  iqama: { label: 'رقم الإقامة', ph: '2XXXXXXXXX', mode: 'numeric', max: 10 },
  passport: { label: 'رقم جواز السفر', ph: 'A1234567', mode: 'text', max: 15 },
};

function clientFields(prefix, s, prefill = {}, { email = false, upgrade = null } = {}) {
  const idType = ID_LABELS[prefill.idType] ? prefill.idType : 'national';
  const idL = ID_LABELS[idType];
  const idOptional = !!upgrade?.hasId;
  const filesOptional = (upgrade?.docCount || 0) > 0;
  return html`
  <p class="form-required-note">جميع الحقول مطلوبة لإكمال الحجز ما لم يُذكر أنها اختيارية.</p>
  <div class="grid-2">
    <div class="field">
      <label for="${prefix}-name">الاسم الكامل</label>
      <input class="input" id="${prefix}-name" name="name" autocomplete="name" required minlength="2" maxlength="80" value="${prefill.name || ''}">
    </div>
    <div class="field">
      <label for="${prefix}-phone">رقم الجوال السعودي</label>
      <input class="input" id="${prefix}-phone" name="phone" type="tel" inputmode="tel" dir="ltr" autocomplete="tel" placeholder="05XXXXXXXX" required maxlength="16" value="${prefill.phone || ''}">
    </div>
  </div>
  <div class="grid-2">
    <div class="field">
      <label for="${prefix}-city">المدينة</label>
      <input class="input" id="${prefix}-city" name="city" list="sa-cities" autocomplete="address-level2" required minlength="2" maxlength="60" placeholder="مثال: الرياض" value="${prefill.city || ''}">
    </div>
    ${email ? html`<div class="field">
      <label for="${prefix}-email">البريد الإلكتروني <span class="opt">(اختياري)</span></label>
      <input class="input" id="${prefix}-email" name="email" type="email" dir="ltr" autocomplete="email" maxlength="120" value="${prefill.email || ''}">
    </div>` : ''}
  </div>
  <div class="field" data-id-field>
    <span class="label" id="${prefix}-idtype-label">إثبات الهوية</span>
    <div class="seg" role="radiogroup" aria-labelledby="${prefix}-idtype-label">
      ${Object.entries({ national: 'هوية وطنية', iqama: 'إقامة', passport: 'جواز سفر' }).map(([v, l]) => html`<label class="seg-opt"><input type="radio" name="id_type" value="${v}" ${v === idType ? 'checked' : ''}><span>${l}</span></label>`)}
    </div>
    <label class="sr-only" for="${prefix}-idnum" data-id-label>${idL.label}</label>
    <input class="input id-input" id="${prefix}-idnum" name="id_number" dir="ltr" inputmode="${idL.mode}" maxlength="${idL.max}" autocomplete="off" spellcheck="false" placeholder="${idL.ph}" ${idOptional ? '' : 'required'} aria-describedby="${prefix}-id-hint">
    <p class="hint" id="${prefix}-id-hint">${idOptional
      ? `اتركه فارغًا لاستخدام الرقم المسجل في حجزك المجاني (المنتهي بـ ${upgrade.idLast4}).`
      : 'يُحفظ مشفّرًا ولا يطّلع عليه إلا المختصون في المكتب.'}</p>
  </div>
  <div class="field">
    <label for="${prefix}-category">تصنيف الموضوع</label>
    <select class="select" id="${prefix}-category" name="category" required>
      <option value="">اختر التصنيف</option>
      ${s.categories.map((c) => html`<option value="${c}" ${prefill.category === c ? 'selected' : ''}>${c}</option>`)}
    </select>
  </div>
  <div class="field">
    <label for="${prefix}-description">وصف مختصر للمشكلة <span class="counter" data-counter-for="${prefix}-description"></span></label>
    <textarea class="textarea" id="${prefix}-description" name="description" required minlength="20" maxlength="3000" placeholder="اكتب الوقائع الأساسية وسؤالك الرئيسي (20 حرفًا على الأقل)">${prefill.description || ''}</textarea>
  </div>
  <div class="field">
    <label for="${prefix}-other">اسم الطرف الآخر <span class="opt">(اختياري — لمراجعة تعارض المصالح)</span></label>
    <input class="input" id="${prefix}-other" name="other_party" maxlength="200" value="${prefill.otherParty || ''}">
  </div>
  <div class="field" data-uploader="${prefix}" data-optional="${filesOptional ? '1' : ''}" data-max="${config.MAX_FILES}" data-max-mb="${config.MAX_FILE_MB}">
    <span class="label" id="${prefix}-files-label">المستندات المتعلقة بالموضوع ${filesOptional ? html`<span class="opt">(اختياري — ستُنقل مستندات حجزك المجاني تلقائيًا)</span>` : ''}</span>
    <input type="file" class="upl-input" id="${prefix}-files" multiple accept="${files.ACCEPT_ATTR}" tabindex="-1" aria-hidden="true">
    <ul class="upl-list" data-list aria-live="polite"></ul>
    <button type="button" class="upl-add" data-add aria-describedby="${prefix}-files-hint">
      <span class="upl-icon">${ICON_UPLOAD}</span>
      <span class="upl-text"><strong data-add-title>ارفع ملفاتك</strong><span>صور، PDF، أو Word</span></span>
      <span class="upl-plus" aria-hidden="true">+</span>
    </button>
    <p class="hint" id="${prefix}-files-hint">اضغط + لإضافة ملف، ويمكنك إضافة أكثر من ملف (حتى ${config.MAX_FILES} ملفات، بحد ${config.MAX_FILE_MB} ميجابايت للملف). تُحفظ بشكل خاص ولا يطّلع عليها إلا المختصون في المكتب.</p>
  </div>`;
}

function renderHome({ upgrade } = {}) {
  const s = S.getAll();
  const pb = S.priceBreakdown(s);
  const pbComp = S.priceBreakdown(s, 'comprehensive');
  const rd = S.readiness();
  const instantFeature = S.instantPossible(s);
  const fd = s.free_duration_min;
  const pd = s.paid_duration_min;
  const cd = s.comp_duration_min;

  const body = html`
${rd.paidOpen && rd.mode === 'test' ? html`<div class="test-banner">بوابة الدفع في وضع الاختبار — لا تُقبل مدفوعات حقيقية حاليًا.</div>` : ''}
${siteHeader({ cta: false })}
<main>
  <section class="choose" id="choose">
    <div class="wrap">
      <h1 class="choose-title" data-fx>استشارتك القانونية تبدأ بخطوة واضحة</h1>
      <p class="choose-sub" data-fx>${ar.minutes(fd)} لتحديد الاتجاه، و${ar.minutes(pd)} لدراسة التفاصيل${s.comp_enabled ? `، و${ar.minutes(cd)} لحل متكامل` : ''}.</p>
      <div class="tiles${s.comp_enabled ? ' tiles-3' : ''}">
        <article class="tile" id="free-card" aria-labelledby="free-title" data-fx="right">
          <span class="tile-num" aria-hidden="true">01</span>
          <p class="tile-eyebrow">لمن يحتاج توجيهًا أوليًا سريعًا</p>
          <div class="tile-icon">${ICON_PHONE}</div>
          <h2 id="free-title">الاستشارة المجانية</h2>
          <p class="tile-sub">اتصال هاتفي — ${ar.minutes(fd)}</p>
          <p class="tile-price">مجانًا<small>توجيه أولي لتحديد الخطوة التالية</small></p>
          ${features([
            'اتصال هاتفي من المكتب',
            `المدة ${ar.minutes(fd)}`,
            'موضوع واحد وسؤال أساسي',
            'نتصل بك حسب ترتيب الحجوزات',
          ], [
            'لا تشمل اختيار الوقت',
            'لا تشمل مراجعة المستندات',
            'لا تشمل رأيًا مكتوبًا أو صياغة مستندات',
            'لا تشمل المتابعة بعد المكالمة',
          ])}
          ${s.free_enabled
            ? html`<button type="button" class="btn btn-outline" data-open="free">احجز استشارة مجانية</button>`
            : html`<button type="button" class="btn btn-outline" disabled>متوقفة مؤقتًا</button>`}
        </article>

        <article class="tile tile-paid tile-featured" id="paid-card" aria-labelledby="paid-title" data-fx>
          <p class="tile-ribbon">الأكثر طلبًا</p>
          <span class="tile-num" aria-hidden="true">02</span>
          <p class="tile-eyebrow">لمن يحتاج دراسة أعمق وخطوات واضحة</p>
          <div class="tile-icon">${ICON_VIDEO}</div>
          <h2 id="paid-title">الاستشارة الموسعة</h2>
          <p class="tile-sub">مكالمة مرئية — ${ar.minutes(pd)}</p>
          ${priceHtml(pb, s)}
          ${features([
            `المدة ${ar.minutes(pd)}`,
            'تختار التاريخ والوقت المناسب لك',
            'مكالمة مرئية، ويمكن مشاركة أكثر من مختص',
            'مراجعة تفصيلية للمستندات',
            `ملخص مكتوب بالرأي القانوني والخطوات العملية خلال ${ar.workDays(s.opinion_business_days)}`,
            `سؤال توضيحي خلال ${ar.hours(s.followup_hours)}`,
            'رابط آمن لاستشارتك ومستنداتك',
            'تأكيد فوري للحجز بعد الدفع',
            ...(instantFeature ? ['«استشر الآن» عند توفر مختص فعليًا'] : []),
          ], [], ['يُخصم مبلغ الاستشارة من الأتعاب عند توكيل المكتب في القضية'])}
          ${rd.paidOpen
            ? html`<button type="button" class="btn btn-gold" data-open="paid">اختر موعدك واحجز الاستشارة</button>`
            : html`<button type="button" class="btn btn-gold" disabled>الحجز الإلكتروني قيد التفعيل</button>
               <p class="tile-foot">${s.office_phone ? html`للحجز حاليًا: <span class="ltr">${s.office_phone}</span>` : 'سيُتاح الحجز والدفع الإلكتروني قريبًا.'}</p>`}
        </article>

        ${s.comp_enabled ? html`<article class="tile tile-comp" id="comp-card" aria-labelledby="comp-title" data-fx="left">
          <span class="tile-num" aria-hidden="true">03</span>
          <p class="tile-eyebrow">لمن يحتاج حلًّا متكاملًا وأولوية في التنفيذ</p>
          <div class="tile-icon">${ICON_BRIEFCASE}</div>
          <h2 id="comp-title">الاستشارة الشاملة</h2>
          <p class="tile-sub">حضوري أو مرئي — ${ar.minutes(cd)}</p>
          ${priceHtml(pbComp, s)}
          ${features([
            `المدة ${ar.minutes(cd)}`,
            'حضوريًا في المكتب أو مكالمة مرئية',
            s.comp_days_ahead > 0 ? 'أولوية الحجز: نفس اليوم أو اليوم التالي' : 'أولوية الحجز: في نفس اليوم',
            'مراجعة جميع المستندات دون حد',
            `مذكرة رأي قانوني تفصيلية موقّعة خلال ${ar.workDays(s.opinion_business_days)}`,
            'صياغة مستند واحد (إنذار، خطاب، أو رد)',
            `متابعة واستفسارات لمدة ${ar.days(s.comp_followup_days)}`,
            'رابط آمن لاستشارتك ومستنداتك',
          ])}
          ${rd.compOpen
            ? html`<button type="button" class="btn btn-outline" data-open="comp">اطلب الاستشارة الشاملة</button>`
            : html`<button type="button" class="btn btn-outline" disabled>الحجز الإلكتروني قيد التفعيل</button>
               <p class="tile-foot">${s.office_phone ? html`للحجز حاليًا: <span class="ltr">${s.office_phone}</span>` : 'سيُتاح الحجز والدفع الإلكتروني قريبًا.'}</p>`}
        </article>` : ''}
      </div>
      <div class="tiles-cta" data-fx>
        <p>طلب استشارتك قد يحميك من أخطاء مكلفة وقرارات يصعب التراجع عنها.</p>
        <p class="tiles-cta-strong">اطلب استشارتك الآن واحمِ حقوقك</p>
      </div>
    </div>
  </section>

  ${homeSocial(s)}

  <section class="booking" id="book" hidden>
    <div class="wrap narrow">
      <!-- نموذج الاستشارة المجانية -->
      <form class="panel" id="free-form" novalidate hidden>
        <div class="panel-head">
          <div><h2>حجز الاستشارة الهاتفية المجانية</h2><p>${ar.minutes(fd)} — يتصل بك المكتب خلال الفترة التي تختارها.</p></div>
          <button type="button" class="back-link" data-back>تغيير نوع الاستشارة</button>
        </div>
        ${clientFields('f', s)}
        <div class="field">
          <span class="label" id="f-day-label">${s.free_days_ahead === 1 ? 'موعد الاستشارة' : 'اختر اليوم'}</span>
          <div class="chips" id="f-days" role="group" aria-labelledby="f-day-label" ${s.free_days_ahead === 1 ? 'hidden' : ''}><span class="muted small"><span class="spinner"></span> جارٍ تحميل الأيام المتاحة…</span></div>
          ${s.free_days_ahead === 1 ? html`<p class="same-day" id="f-day-text"><span class="spinner"></span> جارٍ التحقق من فترات اليوم…</p>
          <p class="hint">الاستشارة المجانية تُحجز لنفس اليوم فقط.</p>` : ''}
        </div>
        <div class="field">
          <span class="label" id="f-period-label">اختر الفترة</span>
          <div class="period-buttons" id="f-periods" role="group" aria-labelledby="f-period-label">
            <button type="button" class="period-btn" data-period="morning" disabled><strong>صباحًا</strong><span>الفترة الصباحية</span><em data-note></em></button>
            <button type="button" class="period-btn" data-period="evening" disabled><strong>مساءً</strong><span>الفترة المسائية</span><em data-note></em></button>
          </div>
          <p class="hint">لا تُحدَّد ساعة بعينها؛ يتصل بك المكتب خلال الفترة التي تختارها بحسب ترتيب الحجوزات.</p>
        </div>
        <div id="f-full" hidden></div>
        <div class="summary" id="f-summary" hidden></div>
        ${consentBox('f')}
        <div class="alert alert-error" id="f-error" role="alert" hidden></div>
        <button type="submit" class="btn btn-primary btn-block" id="f-submit">تأكيد الحجز المجاني</button>
      </form>

      <!-- نموذج الاستشارة الموسعة -->
      ${rd.paidOpen ? html`
      <form class="panel" id="paid-form" data-pkg="extended" novalidate hidden>
        <div class="panel-head">
          <div data-pkg-show="extended"><h2>حجز الاستشارة القانونية الموسعة</h2><p>${ar.minutes(pd)} — مكالمة مرئية ومراجعة تفصيلية وملخص مكتوب بالرأي القانوني.</p></div>
          <div data-pkg-show="comprehensive"><h2>حجز الاستشارة الشاملة</h2><p>${ar.minutes(cd)} — حضوريًا في المكتب أو مكالمة مرئية، بأولوية حجز اليوم أو غدًا.</p></div>
          <button type="button" class="back-link" data-back>تغيير نوع الاستشارة</button>
        </div>
        ${upgrade ? html`<div class="alert alert-info">حجزك المجاني <strong>${upgrade.ref}</strong> يبقى قائمًا، ولن يُلغى إلا بعد نجاح الدفع وتأكيد الاستشارة الموسعة.</div>` : ''}
        <ol class="steps" id="p-steps"><li class="current">البيانات</li><li>الموعد</li><li>المراجعة</li><li>الدفع</li></ol>

        <div data-step="1">
          ${clientFields('p', s, upgrade?.prefill || {}, { email: true, upgrade })}
          <button type="button" class="btn btn-primary btn-block" data-next="2">التالي: اختيار الموعد</button>
        </div>

        <div data-step="2" hidden>
          <div class="field" data-pkg-show="comprehensive">
            <span class="label" id="p-att-label">طريقة الاستشارة</span>
            <div class="attend-buttons" role="group" aria-labelledby="p-att-label">
              <button type="button" class="period-btn" data-attendance="in_person" aria-pressed="false"><strong>حضوري</strong><span>في مقر المكتب</span></button>
              <button type="button" class="period-btn" data-attendance="video" aria-pressed="false"><strong>مرئي</strong><span>مكالمة عبر رابط خاص</span></button>
            </div>
            <div class="attend-map" id="p-att-map" hidden>
              <p>تُعقد الاستشارة في مقر المكتب${s.office_address ? html`: ${s.office_address}` : ''}.</p>
              ${s.office_map_url ? html`<a class="map-link" href="${s.office_map_url}" target="_blank" rel="noopener noreferrer">${ICON_PIN}<span>موقع مكتبنا على الخريطة</span></a>` : ''}
            </div>
          </div>
          <p class="hint" data-pkg-show="comprehensive">أولوية الحجز: تظهر مواعيد اليوم والغد المتاحة فعليًا فقط.</p>
          <div id="p-options"><p class="muted"><span class="spinner"></span> جارٍ التحقق من المواعيد المتاحة فعليًا…</p></div>
          <div id="p-pick" hidden>
            <div class="field"><span class="label">اختر التاريخ</span><div class="chips" id="p-days"></div></div>
            <div class="field"><span class="label">اختر الوقت <span class="opt">(بتوقيت السعودية)</span></span><div class="times" id="p-times"><span class="muted small">اختر التاريخ أولًا</span></div></div>
          </div>
          <div class="alert alert-error" id="p-error2" role="alert" hidden></div>
          <div class="form-actions">
            <button type="button" class="btn btn-quiet" data-prev="1">السابق</button>
            <button type="button" class="btn btn-primary" data-next="3">التالي: مراجعة الحجز</button>
          </div>
        </div>

        <div data-step="3" hidden>
          <h3>مراجعة الحجز</h3>
          <dl class="kv summary" id="p-review"></dl>
          ${[['extended', pb], ['comprehensive', pbComp]].map(([k, p]) => html`<div class="box" data-pkg-show="${k}">
            <h2>المبلغ</h2>
            <table class="price-table">
              ${s.vat_registered ? html`<tr><td>قيمة الخدمة</td><td>${S.fmtSAR(p?.subtotal)}</td></tr>
              <tr><td>ضريبة القيمة المضافة (${p?.vatRate}%)</td><td>${S.fmtSAR(p?.vat)}</td></tr>` : ''}
              <tr class="total"><td>الإجمالي المستحق</td><td>${S.fmtSAR(p?.total)}</td></tr>
            </table>
          </div>`)}
          <details class="policy"><summary>نطاق الاستشارة</summary><div class="policy-body">${paragraphs(s.scope_text)}</div></details>
          <details class="policy"><summary>سياسة الإلغاء والاسترداد</summary><div class="policy-body">${paragraphs(s.cancellation_text)}</div></details>
          <ul class="notes notes-single">
            <li>طلب الاستشارة لا يعني قبول الترافع أو التوكيل.</li>
            <li>يراجع المكتب تعارض المصالح قبل الاطلاع التفصيلي، وعند تعذّر تقديم الخدمة يُعرض موعد بديل أو استرداد كامل.</li>
            <li>الرأي القانوني تقدير مهني ولا يتضمن وعدًا بنتيجة قضائية أو ضمان نجاح.</li>
          </ul>
          ${consentBox('p')}
          <div class="form-actions">
            <button type="button" class="btn btn-quiet" data-prev="2">السابق</button>
            <button type="button" class="btn btn-primary" data-next="4">التالي: الدفع</button>
          </div>
        </div>

        <div data-step="4" hidden>
          <h3>الدفع الآمن</h3>
          <p id="p-hold-note"></p>
          <p class="muted small">تتم عملية الدفع في صفحة بوابة الدفع الآمنة (مدى وApple Pay والبطاقات بحسب الوسائل المفعّلة لدى المكتب). لا يطّلع الموقع على بيانات بطاقتك ولا يخزّنها. يُؤكَّد الحجز فقط بعد تحقق الخادم من نجاح الدفع لدى بوابة الدفع.</p>
          <div class="alert alert-error" id="p-error" role="alert" hidden></div>
          <div class="form-actions">
            <button type="button" class="btn btn-quiet" data-prev="3">السابق</button>
            <button type="submit" class="btn btn-gold" id="p-submit"><span data-pkg-show="extended">الانتقال للدفع الآمن — ${S.fmtSAR(pb?.total)}</span><span data-pkg-show="comprehensive">الانتقال للدفع الآمن — ${S.fmtSAR(pbComp?.total)}</span></button>
          </div>
        </div>
      </form>` : ''}
    </div>
  </section>

</main>

<datalist id="sa-cities">${CITIES.map((c) => html`<option value="${c}">`)}</datalist>
<footer class="site-footer">
  <div class="wrap">
    <p class="footer-name">${s.office_name}</p>
    ${s.office_license ? html`<p class="footer-license">ترخيص المحاماة رقم: <span class="ltr">${s.office_license}</span></p>` : ''}
    ${s.office_phone || s.office_email || s.office_address ? html`<p class="footer-contact">${[s.office_address, s.office_phone, s.office_email].filter(Boolean).join(' · ')}</p>` : ''}
    ${s.office_map_url ? html`<p><a class="map-link" href="${s.office_map_url}" target="_blank" rel="noopener noreferrer">${ICON_PIN}<span>موقع مكتبنا على الخريطة</span></a></p>` : ''}
    ${policiesBlock(s)}
  </div>
</footer>
${jsonScript('app-config', {
  freeSameDay: s.free_days_ahead === 1,
  paidDurationLabel: ar.minutes(pd),
  holdLabel: ar.minutes(s.hold_minutes),
  opinionDaysLabel: ar.workDays(s.opinion_business_days),
  paidOpen: rd.paidOpen,
  compOpen: rd.compOpen,
  priceLabel: pb ? S.fmtSAR(pb.total) : null,
  comp: {
    durationLabel: ar.minutes(cd),
    followupLabel: ar.days(s.comp_followup_days),
    priceLabel: pbComp ? S.fmtSAR(pbComp.total) : null,
  },
  idLabels: ID_LABELS,
  upgradeIdLast4: upgrade?.hasId ? upgrade.idLast4 : null,
  upgradeToken: upgrade?.token || null,
  openPaid: !!upgrade,
})}`;
  return page({
    title: '',
    description: 'احجز استشارة قانونية هاتفية مجانية أو استشارة موسعة بموعد محدد ورأي قانوني مكتوب.',
    body,
    scripts: ['/js/home.js?v=2'],
    noindex: !!upgrade,
    night: true,
  });
}

module.exports = { renderHome };
