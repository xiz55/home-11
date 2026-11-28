'use strict';
const { html, paragraphs, jsonScript } = require('../html');
const ar = require('../ar');
const { page, siteHeader } = require('./layout');
const S = require('../settings');
const files = require('../files');
const config = require('../config');

function priceHtml(pb, s) {
  if (!pb) return html`<span class="price">يُعلن السعر قريبًا</span>`;
  return html`<span class="price">${S.fmtSAR(pb.total)}</span>
    <span class="price-note">${s.vat_registered ? `شامل ضريبة القيمة المضافة ${pb.vatRate}%` : 'السعر الإجمالي'}</span>`;
}

function policiesBlock(s) {
  return html`
  <details class="policy" id="policy-privacy"><summary>سياسة الخصوصية</summary><div class="policy-body">${paragraphs(s.privacy_text)}</div></details>
  <details class="policy" id="policy-terms"><summary>شروط الخدمة</summary><div class="policy-body">${paragraphs(s.terms_text)}</div></details>
  <details class="policy" id="policy-scope"><summary>نطاق الاستشارة</summary><div class="policy-body">${paragraphs(s.scope_text)}</div></details>
  <details class="policy" id="policy-cancel"><summary>سياسة الإلغاء والاسترداد</summary><div class="policy-body">${paragraphs(s.cancellation_text)}</div></details>`;
}

function consentBox(name) {
  return html`<label class="consent"><input type="checkbox" name="consent" value="yes" required data-${name}-consent>
    <span>اطلعت على <a href="#policy-privacy" data-open-policy="policy-privacy">سياسة الخصوصية</a> و<a href="#policy-terms" data-open-policy="policy-terms">شروط الخدمة</a> وأوافق عليها، وأعلم أن طلب الاستشارة لا يعني قبول الترافع أو التوكيل.</span></label>`;
}

function clientFields(prefix, s, prefill = {}, { email = false } = {}) {
  return html`
  <div class="grid-2">
    <div class="field">
      <label for="${prefix}-name">الاسم</label>
      <input class="input" id="${prefix}-name" name="name" autocomplete="name" required minlength="2" maxlength="80" value="${prefill.name || ''}">
    </div>
    <div class="field">
      <label for="${prefix}-phone">رقم الجوال السعودي</label>
      <input class="input" id="${prefix}-phone" name="phone" type="tel" inputmode="tel" dir="ltr" autocomplete="tel" placeholder="05XXXXXXXX" required maxlength="16" value="${prefill.phone || ''}">
    </div>
  </div>
  ${email ? html`<div class="field">
      <label for="${prefix}-email">البريد الإلكتروني <span class="opt">(اختياري — لاستلام التأكيد والتذكير)</span></label>
      <input class="input" id="${prefix}-email" name="email" type="email" dir="ltr" autocomplete="email" maxlength="120" value="${prefill.email || ''}">
    </div>` : ''}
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
    <label for="${prefix}-other">اسم الطرف الآخر <span class="opt">(اختياري — لمراجعة تعارض المصالح قبل الاطلاع التفصيلي)</span></label>
    <input class="input" id="${prefix}-other" name="other_party" maxlength="200" value="${prefill.otherParty || ''}">
  </div>
  <div class="field">
    <label for="${prefix}-files">المستندات <span class="opt">(اختياري)</span></label>
    <span class="file-pick"><input class="file-native" id="${prefix}-files" name="files" type="file" multiple accept="${files.ACCEPT_ATTR}" aria-describedby="${prefix}-files-hint">
      <span class="file-btn" aria-hidden="true">اختيار الملفات</span><span class="file-names" data-file-names>لم يتم اختيار ملفات</span></span>
    <p class="hint" id="${prefix}-files-hint">حتى ${config.MAX_FILES} ملفات، بحد ${config.MAX_FILE_MB} ميجابايت للملف. الأنواع: ${files.ALLOWED_LABEL}. تُحفظ بشكل خاص ولا يطّلع عليها إلا المختصون في المكتب.</p>
  </div>`;
}

function renderHome({ upgrade } = {}) {
  const s = S.getAll();
  const pb = S.priceBreakdown(s);
  const rd = S.readiness();
  const instantFeature = S.instantPossible(s);
  const fd = s.free_duration_min;
  const pd = s.paid_duration_min;

  const body = html`
${rd.paidOpen && rd.mode === 'test' ? html`<div class="test-banner">بوابة الدفع في وضع الاختبار — لا تُقبل مدفوعات حقيقية حاليًا.</div>` : ''}
${siteHeader()}
<main>
  <section class="hero">
    <div class="wrap hero-inner">
      <div>
        <h1>استشارتك القانونية تبدأ <span class="gold">بخطوة واضحة</span></h1>
        <p class="lead">اختر استشارة هاتفية أولية مجانية، أو احجز استشارة موسعة بموعد محدد ومراجعة تفصيلية ورأي مكتوب.</p>
        <p class="hero-line">${ar.minutes(fd)} لتحديد الاتجاه، و${ar.minutes(pd)} لدراسة التفاصيل.</p>
        <div class="hero-actions">
          <a class="btn btn-gold" href="#paid-card">الاستشارة الموسعة</a>
          <a class="btn btn-light" href="#free-card">الاستشارة المجانية</a>
        </div>
      </div>
      <div class="hero-logo"><img src="/img/logo.jpg" alt="شعار مكتب المحامي محمد إبراهيم الشهراني" width="264" height="268"></div>
    </div>
  </section>

  <section class="section" id="choose">
    <div class="wrap">
      <h2 class="section-title">اختر نوع الاستشارة</h2>
      <p class="section-sub">اختر استشارة أولية مجانية، أو استشارة موسعة ومفصّلة.</p>
      <div class="cards">
        <article class="card" id="free-card" aria-labelledby="free-title">
          <h3 id="free-title">الاستشارة الهاتفية المجانية</h3>
          <p class="card-desc">توجيه أولي يساعدك على فهم موضوعك وتحديد الخطوة التالية.</p>
          <div class="price-row"><span class="price">مجانًا</span><span class="price-note">اتصال هاتفي من المكتب</span></div>
          <ul class="features">
            <li>اتصال هاتفي فقط.</li>
            <li>المدة: ${ar.minutes(fd)}.</li>
            <li>موضوع قانوني واحد وسؤال أساسي.</li>
            <li>اطلاع أولي على المستندات المرفقة بالقدر الذي يسمح به وقت الاستشارة، دون دراسة تفصيلية.</li>
            <li>تختار الفترة: صباحًا أو مساءً فقط.</li>
            <li>يتصل المكتب بك بحسب ترتيب الحجوزات خلال الفترة المختارة.</li>
            <li class="no">لا تتضمن رأيًا قانونيًا مكتوبًا أو صياغة مستندات.</li>
          </ul>
          ${s.free_enabled
            ? html`<button type="button" class="btn btn-outline btn-block" data-open="free">احجز استشارة مجانية</button>`
            : html`<button type="button" class="btn btn-outline btn-block" disabled>الحجز المجاني متوقف مؤقتًا</button>`}
        </article>

        <article class="card card-paid" id="paid-card" aria-labelledby="paid-title">
          <span class="badge">لمن يحتاج دراسة أعمق وخطوات واضحة</span>
          <h3 id="paid-title">الاستشارة القانونية الموسعة</h3>
          <p class="card-desc">وقت كافٍ لفهم التفاصيل، ومناقشة الخيارات، والحصول على رأي قانوني مكتوب.</p>
          <div class="price-row">${priceHtml(pb, s)}</div>
          <ul class="features">
            <li>المدة: ${ar.minutes(pd)}.</li>
            <li>اختيار التاريخ والوقت من المواعيد المتاحة.</li>
            <li>مكالمة مرئية مع إمكانية مشاركة أكثر من عضو مختص من المكتب بحسب حاجة الموضوع وتوافر الفريق.</li>
            <li>مراجعة تفصيلية للمستندات المرتبطة بنطاق الاستشارة.</li>
            <li>استشارة مكتوبة تتضمن ملخص الوقائع، والرأي القانوني، والخيارات، والخطوات المقترحة.</li>
            <li>إرسال الاستشارة المكتوبة خلال ${ar.workDays(s.opinion_business_days)} من تاريخ الاستشارة.</li>
            <li>إمكانية إرسال سؤال توضيحي واحد متعلق بالاستشارة خلال ${ar.hours(s.followup_hours)} من استلام الرأي المكتوب.</li>
            <li>رابط آمن للاطلاع على ملخص الاستشارة ومستنداتك الخاصة.</li>
            <li>تأكيد فوري للحجز بعد نجاح الدفع.</li>
            ${instantFeature ? html`<li>خيار «استشر الآن» عندما يكون أحد المختصين متاحًا فعليًا.</li>` : ''}
          </ul>
          ${rd.paidOpen
            ? html`<button type="button" class="btn btn-gold btn-block" data-open="paid">اختر موعدك واحجز الاستشارة</button>`
            : html`<button type="button" class="btn btn-gold btn-block" disabled>الحجز الإلكتروني قيد التفعيل</button>
               <p class="card-foot">${s.office_phone ? html`للحجز حاليًا تواصل مع المكتب: <span class="ltr">${s.office_phone}</span>` : 'سيُتاح الحجز والدفع الإلكتروني قريبًا.'}</p>`}
        </article>
      </div>
    </div>
  </section>

  <section class="section section-alt" aria-labelledby="compare-title">
    <div class="wrap narrow">
      <h2 class="section-title" id="compare-title">الفرق بين الخدمتين</h2>
      <p class="section-sub">اختر وقتك، وناقش مستنداتك، واحصل على رأي مكتوب.</p>
      <table class="compare">
        <thead><tr><th scope="col"><span class="sr-only">البند</span></th><th scope="col">المجانية</th><th scope="col" class="hl">الموسعة</th></tr></thead>
        <tbody>
          <tr><th scope="row">المدة</th><td>${ar.minutes(fd)}</td><td class="hl">${ar.minutes(pd)}</td></tr>
          <tr><th scope="row">وسيلة التواصل</th><td>اتصال هاتفي من المكتب</td><td class="hl">مكالمة مرئية بمشاركة المختصين المعيّنين</td></tr>
          <tr><th scope="row">اختيار الموعد</th><td>فترة صباحية أو مسائية</td><td class="hl">تاريخ ووقت محددان${instantFeature ? '، أو فورًا عند توفر مختص' : ''}</td></tr>
          <tr><th scope="row">مراجعة المستندات</th><td>اطلاع أولي بحدود وقت المكالمة</td><td class="hl">مراجعة تفصيلية ضمن نطاق الاستشارة</td></tr>
          <tr><th scope="row">الرأي المكتوب</th><td>لا يتضمن</td><td class="hl">رأي مكتوب خلال ${ar.workDays(s.opinion_business_days)}</td></tr>
          <tr><th scope="row">المتابعة</th><td>—</td><td class="hl">سؤال توضيحي واحد خلال ${ar.hours(s.followup_hours)}</td></tr>
        </tbody>
      </table>
      ${rd.paidOpen ? html`<div class="compare-cta"><p>تحتاج أكثر من توجيه أولي؟ احجز استشارة موسعة.</p>
        <button type="button" class="btn btn-primary" data-open="paid">اختر موعدك واحجز الاستشارة</button></div>` : ''}
    </div>
  </section>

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
          <span class="label" id="f-day-label">اختر اليوم</span>
          <div class="chips" id="f-days" role="group" aria-labelledby="f-day-label"><span class="muted small"><span class="spinner"></span> جارٍ تحميل الأيام المتاحة…</span></div>
        </div>
        <div class="field">
          <span class="label" id="f-period-label">اختر الفترة</span>
          <div class="period-buttons" id="f-periods" role="group" aria-labelledby="f-period-label">
            <button type="button" class="period-btn" data-period="morning" disabled><strong>صباحًا</strong><span data-window></span><em data-note></em></button>
            <button type="button" class="period-btn" data-period="evening" disabled><strong>مساءً</strong><span data-window></span><em data-note></em></button>
          </div>
          <p class="hint">لا تُحدَّد ساعة بعينها؛ يتصل المكتب بحسب ترتيب الحجوزات خلال الفترة. جميع الأوقات بتوقيت السعودية.</p>
        </div>
        <div id="f-full" hidden></div>
        <div class="summary" id="f-summary" hidden></div>
        ${consentBox('f')}
        <div class="alert alert-error" id="f-error" role="alert" hidden></div>
        <button type="submit" class="btn btn-primary btn-block" id="f-submit">تأكيد الحجز المجاني</button>
      </form>

      <!-- نموذج الاستشارة الموسعة -->
      ${rd.paidOpen ? html`
      <form class="panel" id="paid-form" novalidate hidden>
        <div class="panel-head">
          <div><h2>حجز الاستشارة القانونية الموسعة</h2><p>${ar.minutes(pd)} — مكالمة مرئية ومراجعة تفصيلية ورأي مكتوب.</p></div>
          <button type="button" class="back-link" data-back>تغيير نوع الاستشارة</button>
        </div>
        ${upgrade ? html`<div class="alert alert-info">حجزك المجاني <strong>${upgrade.ref}</strong> يبقى قائمًا، ولن يُلغى إلا بعد نجاح الدفع وتأكيد الاستشارة الموسعة.</div>` : ''}
        <ol class="steps" id="p-steps"><li class="current">البيانات</li><li>الموعد</li><li>المراجعة</li><li>الدفع</li></ol>

        <div data-step="1">
          ${clientFields('p', s, upgrade?.prefill || {}, { email: true })}
          <button type="button" class="btn btn-primary btn-block" data-next="2">التالي: اختيار الموعد</button>
        </div>

        <div data-step="2" hidden>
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
          <div class="box">
            <h2>المبلغ</h2>
            <table class="price-table">
              ${s.vat_registered ? html`<tr><td>قيمة الخدمة</td><td>${S.fmtSAR(pb?.subtotal)}</td></tr>
              <tr><td>ضريبة القيمة المضافة (${pb?.vatRate}%)</td><td>${S.fmtSAR(pb?.vat)}</td></tr>` : ''}
              <tr class="total"><td>الإجمالي المستحق</td><td>${S.fmtSAR(pb?.total)}</td></tr>
            </table>
            ${!s.vat_registered ? html`<p class="hint">لا تُطبَّق ضريبة القيمة المضافة على هذا السعر.</p>` : ''}
          </div>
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
            <button type="submit" class="btn btn-gold" id="p-submit">الانتقال للدفع الآمن — ${S.fmtSAR(pb?.total)}</button>
          </div>
        </div>
      </form>` : ''}
    </div>
  </section>

  <section class="section" aria-labelledby="notes-title">
    <div class="wrap narrow">
      <h2 class="section-title" id="notes-title">قبل الحجز</h2>
      <ul class="notes notes-top">
        <li>طلب الاستشارة أو حجزها لا يعني قبول الترافع أو التوكيل في الموضوع.</li>
        <li>لا نعد بنتيجة قضائية أو ضمان نجاح؛ الرأي القانوني تقدير مهني وفق المعطيات المقدّمة.</li>
        <li>يراجع المكتب تعارض المصالح قبل الاطلاع التفصيلي على موضوعك.</li>
        <li>جميع المواعيد بتوقيت السعودية، ولكل حجز رابط خاص لمتابعته دون إنشاء حساب.</li>
      </ul>
    </div>
  </section>
</main>

<footer class="site-footer">
  <div class="wrap footer-grid">
    <div>
      <h4>${s.office_name}</h4>
      ${s.office_address ? html`<p>${s.office_address}</p>` : ''}
      ${s.office_phone ? html`<p>الهاتف: <span class="ltr">${s.office_phone}</span></p>` : ''}
      ${s.office_email ? html`<p>البريد: <a href="mailto:${s.office_email}" class="ltr">${s.office_email}</a></p>` : ''}
      ${s.office_license ? html`<p>${s.office_license}</p>` : ''}
    </div>
    <div>${policiesBlock(s)}</div>
  </div>
  <div class="wrap"><p class="copy">جميع الحقوق محفوظة — ${s.office_name}</p></div>
</footer>
${jsonScript('app-config', {
  paidDurationLabel: ar.minutes(pd),
  holdLabel: ar.minutes(s.hold_minutes),
  opinionDaysLabel: ar.workDays(s.opinion_business_days),
  paidOpen: rd.paidOpen,
  priceLabel: pb ? S.fmtSAR(pb.total) : null,
  upgradeToken: upgrade?.token || null,
  openPaid: !!upgrade,
})}`;
  return page({
    title: '',
    description: 'احجز استشارة قانونية هاتفية مجانية أو استشارة موسعة بموعد محدد ورأي قانوني مكتوب.',
    body,
    scripts: ['/js/home.js?v=1'],
    noindex: !!upgrade,
  });
}

module.exports = { renderHome };
