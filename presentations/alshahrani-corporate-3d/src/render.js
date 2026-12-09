// توليد واجهة HTML من CONTENT — دوال نقية تعمل في المتصفح وفي سكربت البناء.
import { CONTENT, CONTACT, PRICING } from './content.js';
import { CONFIG } from './config.js';
import { svgIcon } from './icons.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export const digits = (s, lang) => (lang === 'ar' ? String(s).replace(/\d/g, (d) => AR_DIGITS[d]) : String(s));
export const fmtNum = (n, lang) => {
  const s = Math.round(n).toLocaleString('en-US');
  return lang === 'ar' ? digits(s.replace(/,/g, '٬'), 'ar') : s;
};
export const pad2 = (n, lang) => digits(String(n).padStart(2, '0'), lang);
export const waLink = (text) => `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(text)}`;

// ترقيم الفصول «٠٣ / ٠٩»
export const chapterLabel = (n, lang) => `${pad2(n, lang)} / ${pad2(9, lang)}`;

const has = (v) => v !== undefined && v !== null && String(v).trim() !== '';

// ---------------------------------------------------------------------
// السعر حسب الوضع (شهري/سنوي)
// ---------------------------------------------------------------------
export function priceHTML(planId, mode, lang) {
  const L = CONTENT[lang].plans;
  const base = PRICING.plans[planId];
  const cur = `${L.currency}`;
  const vat = 1 + PRICING.vat;
  if (planId === 'enterprise') {
    return `<p class="price-main"><small>${esc(L.from)}</small> <b>${fmtNum(base, lang)}</b> <span>${esc(cur)} ${esc(L.perMonth)} · ${esc(L.beforeVat)}</span></p>
<p class="price-sub">${fmtNum(base * vat, lang)} ${esc(cur)} ${esc(L.inclVat)}</p>`;
  }
  if (mode === 'annual') {
    const m = base * (1 - PRICING.annualDiscount);
    return `<p class="price-main"><b>${fmtNum(m, lang)}</b> <span>${esc(cur)} ${esc(L.perMonth)} · ${esc(L.beforeVat)}</span></p>
<p class="price-sub">${esc(L.annualEq)} · ${fmtNum(m * vat, lang)} ${esc(cur)} ${esc(L.inclVat)}</p>
<p class="price-sub">${esc(L.yearTotal)}: ${fmtNum(m * 12, lang)} ${esc(cur)} ${esc(L.beforeVat)}</p>`;
  }
  return `<p class="price-main"><b>${fmtNum(base, lang)}</b> <span>${esc(cur)} ${esc(L.perMonth)} · ${esc(L.beforeVat)}</span></p>
<p class="price-sub">${fmtNum(base * vat, lang)} ${esc(cur)} ${esc(L.inclVat)}</p>`;
}

// ---------------------------------------------------------------------
// الشريط العلوي
// ---------------------------------------------------------------------
export function renderTop(lang) {
  const C = CONTENT[lang];
  return `<a class="brand" href="#top" data-goto="opening" aria-label="${esc(C.brand.name)}"><span class="emblem brand-mark" aria-hidden="true"></span><span>${esc(C.brand.short)}</span></a>
<span class="ch-count" id="ch-count" aria-hidden="true">${chapterLabel(1, lang)}</span>
<div class="top-actions">
  <button class="tbtn" id="btn-calm" type="button" aria-pressed="false" title="${esc(C.ui.calm)}">${esc(C.ui.calm)}</button>
  ${CONFIG.sections.sound ? `<button class="tbtn tbtn-ico" id="btn-sound" type="button" aria-pressed="false" aria-label="${esc(C.ui.sound)}" title="${esc(C.ui.sound)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path class="wave" d="M16.5 8.5a5 5 0 0 1 0 7 M19 6a8.5 8.5 0 0 1 0 12"/></svg></button>` : ''}
  <button class="tbtn tbtn-lang" id="btn-lang" type="button" lang="${lang === 'ar' ? 'en' : 'ar'}" aria-label="${esc(C.ui.langLabel)}">${esc(C.ui.lang)}</button>
  <a class="tbtn tbtn-gold" href="#s-contact" data-goto="contact">${esc(C.ui.contact)}</a>
</div>`;
}

// ---------------------------------------------------------------------
// قائمة الفصول السفلية
// ---------------------------------------------------------------------
export function renderNav(lang) {
  const C = CONTENT[lang];
  const ids = ['about', 'services', 'why', 'how', 'team', 'plans', 'contact'];
  return ids.map((id) => `<button class="chip" type="button" data-nav="${id}" data-goto="${id === 'contact' ? 'contact' : id}">${esc(C.nav[id])}</button>`).join('');
}

// ---------------------------------------------------------------------
// الأقسام
// ---------------------------------------------------------------------
function head(n, kicker, title, id, lang) {
  return `<header class="sec-head"><p class="kicker"><span class="num">${chapterLabel(n, lang)}</span>${kicker ? ` · ${esc(kicker)}` : ''}</p><h2 id="${id}">${esc(title)}</h2></header>`;
}

function opening(C, lang) {
  const L = C.license;
  const verify = has(CONTACT.licenseVerifyUrl)
    ? `<a class="badge badge-link" href="${esc(CONTACT.licenseVerifyUrl)}" target="_blank" rel="noopener">${esc(L.verify)}</a>`
    : '';
  const sba = has(L.sbaNumber) ? `<p class="sba">${esc(L.sbaLabel)}: ${esc(digits(L.sbaNumber, lang))}</p>` : '';
  return `<section id="s-opening" class="sec sec-center" data-show="opening" aria-labelledby="h-name">
  <div class="op-logo emblem" role="img" aria-label="${esc(C.brand.name)}"><span class="sheen"></span></div>
  <h1 id="h-name">${esc(C.brand.name)}</h1>
  <p class="tagline">${esc(C.brand.tagline)}</p>
  <div class="badges"><span class="badge"><span class="dot"></span>${esc(L.badge)}</span>${verify}<span class="badge">${esc(L.accredited)}</span></div>
  ${sba}
  <p class="scroll-hint"><span>${esc(C.ui.scrollHint)}</span>${svgIcon('arrow', 'ic hint-arrow')}</p>
</section>`;
}

function about(C, lang) {
  const A = C.about;
  const meta = [A.since, A.city].filter(has).map(esc).join(' • ');
  return `<section id="s-about" class="sec sec-center" data-show="about" aria-labelledby="h-about">
  <div class="glass about-card">
    ${head(2, '', A.title, 'h-about', lang)}
    <p class="lead">${esc(A.text)}</p>
    ${meta ? `<p class="meta">${meta}</p>` : ''}
    <ul class="values">${A.values.map((v, i) => `<li style="--i:${i}">${svgIcon(v.icon, 'ic ic-gold')}<span>${esc(v.text)}</span></li>`).join('')}</ul>
  </div>
  <p class="closing big-line">${esc(A.closing)}</p>
</section>`;
}

function services(C, lang) {
  const S = C.services;
  const D = S.detailLabels;
  const items = S.items
    .map(
      (it, i) => `<article class="sub svc" data-sub="s${i}" aria-labelledby="svc-${it.id}">
    <div class="svc-top"><span class="ico-big">${svgIcon(it.icon, 'ic')}</span><span class="svc-n">${pad2(i + 1, lang)}</span></div>
    <h3 id="svc-${it.id}">${esc(it.name)}</h3>
    <p class="def">${esc(it.def)}</p>
    <p class="story">${esc(it.story)}</p>
    <button class="btn btn-gold-line" type="button" data-detail="${i}">${esc(C.ui.details)}</button>
    <div class="detail-src" hidden>
      <h4>${esc(D.who)}</h4><p>${esc(it.who)}</p>
      <h4>${esc(D.includes)}</h4><ul>${it.includes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <h4>${esc(D.receive)}</h4><ul>${it.receive.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    </div>
  </article>`,
    )
    .join('');
  return `<section id="s-services" class="sec sec-side" data-show="services" aria-labelledby="h-services">
  ${head(3, S.kicker, S.title, 'h-services', lang)}
  <div class="sub" data-sub="intro"><ul class="svc-list">${S.items
    .map((it, i) => `<li><button type="button" data-goto="services:s${i}">${svgIcon(it.icon, 'ic ic-gold')}<span>${esc(it.name)}</span></button></li>`)
    .join('')}</ul></div>
  ${items}
  <nav class="subchips" aria-label="${esc(S.title)}">${S.items
    .map((it, i) => `<button type="button" class="subchip" data-goto="services:s${i}" data-subchip="s${i}">${esc(it.name)}</button>`)
    .join('')}</nav>
</section>`;
}

function walk(C) {
  return `<section id="s-walk" class="sec sec-center" data-show="walk" aria-label="${esc(C.why.walkTitle)}"><p class="mega">${esc(C.why.walkTitle)}</p></section>`;
}

function why(C, lang) {
  const W = C.why;
  const T = W.today;
  const feats = W.features
    .map(
      (f, i) => `<article class="sub feat" data-sub="f${i}" aria-labelledby="feat-${i}">
    <div class="svc-top"><span class="ico-big">${svgIcon(f.icon, 'ic')}</span><span class="svc-n">${pad2(i + 1, lang)}</span></div>
    <h3 id="feat-${i}">${esc(f.name)}</h3><p class="def">${esc(f.text)}</p></article>`,
    )
    .join('');
  const cards = T.cards
    .map(
      (c, i) => `<li class="tcard st-${c.status}" style="--i:${i}" data-card="${i}">
      <button class="tcard-main" type="button" aria-expanded="false" aria-controls="tsteps-${i}">
        <span class="t-time">${esc(c.time)}</span>
        <span class="t-text">${c.kind ? `<b>${esc(c.kind)}</b> — ` : ''}${esc(c.text)}${c.place ? ` <span class="t-place">| ${esc(c.place)}</span>` : ''}</span>
        <span class="pill">${esc(T.status[c.status])}</span>
      </button>
      <div class="tsteps" id="tsteps-${i}" hidden>
        <p class="tsteps-h">${esc(T.how)}</p>
        <ol>${c.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
      </div>
      <button class="approve" type="button" data-approve="${i}" aria-pressed="false">${esc(T.approve)}</button>
    </li>`,
    )
    .join('');
  const shows = ['open', 'f0', 'f1', 'f2', 'f3', 'f4', 'today'].map((s) => `why:${s}`).join(' ');
  return `<section id="s-why" class="sec sec-side" data-show="${shows}" aria-labelledby="h-why">
  ${head(5, '', W.title, 'h-why', lang)}
  <div class="sub" data-sub="open"><p class="big-quote">${esc(W.opening)}</p></div>
  ${feats}
  <div class="sub today" data-sub="today">
    <h3>${esc(T.title)} — <span class="today-date" data-today-date></span></h3>
    <p class="note">${esc(T.note)}</p>
    <ol class="tcards">${cards}</ol>
  </div>
</section>
<section id="s-commit" class="sec sec-center" data-show="why:commit" aria-label="${esc(W.commitment)}">
  <p class="mega gold-text">${esc(W.commitment)}</p>
  <p class="bridge">${esc(W.bridge)}</p>
</section>`;
}

function how(C, lang) {
  const H = C.how;
  const steps = H.steps
    .map(
      (s, i) => `<article class="sub step" data-sub="st${i}" aria-labelledby="step-${i}">
    <p class="step-n">${pad2(i + 1, lang)}</p><h3 id="step-${i}">${esc(s.name)}</h3><p class="def">${esc(s.text)}</p></article>`,
    )
    .join('');
  return `<section id="s-how" class="sec sec-side" data-show="how" aria-labelledby="h-how">
  ${head(6, '', H.title, 'h-how', lang)}
  <div class="sub" data-sub="title"><p class="lead">${esc(H.subtitle)}</p></div>
  ${steps}
  <nav class="timeline" aria-label="${esc(H.title)}">${H.steps
    .map((s, i) => `<button type="button" class="tl-step" data-goto="how:st${i}" data-tl="st${i}"><span class="tl-dot"></span><span class="tl-label">${esc(s.name)}</span></button>`)
    .join('')}</nav>
  <button class="btn btn-gold-line btn-sm" type="button" data-goto="how:st0">${svgIcon('replay', 'ic')}<span>${esc(H.replay)}</span></button>
</section>`;
}

function member(m, C, lang, idx) {
  const T = C.team.tabs;
  const L = C.license;
  const verify = has(CONTACT.licenseVerifyUrl)
    ? `<a class="btn btn-gold-line btn-sm" href="${esc(CONTACT.licenseVerifyUrl)}" target="_blank" rel="noopener">${esc(L.verify)}</a>`
    : '';
  const tabs = ['bio', 'edu', 'cred', 'exp', 'areas', 'verify'];
  const panels = {
    bio: `<p>${esc(m.bio)}</p>`,
    edu: `<ul class="list">${m.education.map((e) => `<li><b>${esc(e.title)}</b>${has(e.place) ? ` — ${esc(e.place)}` : ''}${has(e.year) ? ` — ${esc(e.year)}` : ''}</li>`).join('')}</ul>`,
    cred: `<ul class="list"><li><b>${esc(L.badge)}</b></li><li>${esc(m.accreditation)}</li></ul>`,
    exp: `<ul class="list">${m.experience.map((e) => `<li><b>${esc(e.title)}</b>${has(e.place) ? ` — ${esc(e.place)}` : ''}</li>`).join('')}</ul>`,
    areas: `<ul class="tags">${m.areas.map((a) => `<li>${esc(a)}</li>`).join('')}</ul>`,
    verify: `<p>${esc(L.badge)} — ${esc(C.team.verifyText)}</p>${verify}`,
  };
  const p = `m${idx}`;
  return `<article class="member" aria-labelledby="${p}-name">
    <div class="member-head"><span class="member-photo" data-photo="${esc(m.photo)}" role="img" aria-label="${esc(m.name)}"></span>
      <div><h3 id="${p}-name">${esc(m.name)}</h3><p class="role">${esc(m.role)}</p></div></div>
    <ul class="mbadges">${m.badges.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
    <div class="tabs" role="tablist" aria-label="${esc(m.name)}">${tabs
      .map((t, i) => `<button role="tab" type="button" id="${p}-tab-${t}" aria-controls="${p}-pan-${t}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}" data-tab="${t}">${esc(T[t])}</button>`)
      .join('')}</div>
    ${tabs.map((t, i) => `<div role="tabpanel" class="tabpanel" id="${p}-pan-${t}" aria-labelledby="${p}-tab-${t}" data-pan="${t}"${i === 0 ? '' : ' hidden'}>${panels[t]}</div>`).join('')}
    <div class="mtimeline" aria-label="${esc(C.team.timelineTitle)}"><span class="mtl-fill"></span>${m.timeline
      .map((t, i) => `<div class="mtl-item" style="--i:${i}"><span class="mtl-dot"></span><b>${esc(t.year)}</b><span>${esc(t.text)}</span></div>`)
      .join('')}</div>
  </article>`;
}

function team(C, lang) {
  const T = C.team;
  const many = T.members.length > 1;
  return `<section id="s-team" class="sec sec-side${many ? ' many' : ''}" data-show="team" aria-labelledby="h-team">
  ${head(7, '', T.title, 'h-team', lang)}
  <div class="members">${T.members.map((m, i) => member(m, C, lang, i)).join('')}</div>
  <div class="actions"><button class="btn btn-gold" type="button" id="btn-pdf">${svgIcon('doc', 'ic')}<span>${esc(T.pdf)}</span></button>
  <a class="btn btn-gold-line" href="${esc(waLink(C.contact.waText))}" target="_blank" rel="noopener">${svgIcon('whatsapp', 'ic')}<span>${esc(T.contact)}</span></a></div>
</section>`;
}

function plans(C, lang) {
  const P = C.plans;
  const S = P.selector;
  const cards = P.items
    .map(
      (it, i) => `<article class="plan" data-plan="${it.id}" data-idx="${i}" aria-labelledby="plan-${it.id}">
      <div class="plan-top">${svgIcon(it.icon, 'ic ic-gold')}<div><h3 id="plan-${it.id}">${esc(it.name)}</h3><p class="for">${esc(it.for)}</p></div>${has(it.badge) ? `<span class="pbadge">${esc(it.badge)}</span>` : ''}</div>
      <ul class="feats">${it.features.map((f) => `<li>${svgIcon('check', 'ic')}<span>${esc(f)}</span></li>`).join('')}</ul>
      <div class="price" data-price="${it.id}">${priceHTML(it.id, 'monthly', lang)}</div>
      <a class="btn ${it.id === 'enterprise' ? 'btn-gold-line' : 'btn-gold'} btn-sm" data-wa-plan="${it.id}" href="${esc(waLink(P.waMsgNoSize.replace('{plan}', it.name)))}" target="_blank" rel="noopener">${svgIcon('whatsapp', 'ic')}<span>${esc(it.id === 'enterprise' ? P.quote : P.request)}</span></a>
    </article>`,
    )
    .join('');
  const vat = 1 + PRICING.vat;
  const rows = P.compare.rows
    .map((r) => `<tr><th scope="row">${esc(r.label)}</th>${r.values.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`)
    .join('');
  const priceRow = `<tr><th scope="row">${esc(P.compare.price)}</th>${P.items
    .map((it) => `<td>${it.id === 'enterprise' ? `${esc(P.from)} ` : ''}${fmtNum(PRICING.plans[it.id], lang)}</td>`)
    .join('')}</tr>`;
  return `<section id="s-plans" class="sec sec-side" data-show="plans" aria-labelledby="h-plans">
  ${head(8, '', P.title, 'h-plans', lang)}
  <div class="sub" data-sub="intro"><p class="lead">${esc(P.text)}</p><p class="small">${esc(P.howSold)}</p></div>
  <div class="selector glass-in">
    <label class="sel-q" for="sel-emp">${esc(S.q)}</label>
    <div class="sel-row"><input id="sel-emp" type="range" min="1" max="251" step="1" value="10" aria-describedby="sel-out"><output id="sel-out" class="sel-out">${digits(10, lang)} ${esc(S.employees)}</output></div>
    <label class="sel-q" for="sel-rev">${esc(S.revenueQ)}</label>
    <select id="sel-rev">${S.revenue.map((r, i) => `<option value="${i}">${esc(r)}</option>`).join('')}</select>
    <p class="sel-result" id="sel-result" aria-live="polite"></p>
    <p class="tiny">${esc(S.source)}</p>
  </div>
  <div class="ptoggle" role="group" aria-label="${esc(P.toggle.monthly)} / ${esc(P.toggle.annual)}"><button type="button" data-mode="monthly" aria-pressed="true">${esc(P.toggle.monthly)}</button><button type="button" data-mode="annual" aria-pressed="false">${esc(P.toggle.annual)}</button></div>
  <div class="plans">${cards}</div>
  <p class="single">${esc(P.single.text)}: <b>${fmtNum(PRICING.single, lang)} ${esc(P.currency)}</b> ${esc(P.beforeVat)} (${fmtNum(PRICING.single * vat, lang)} ${esc(P.currency)} ${esc(P.inclVat)}) — ${esc(P.single.note)}</p>
  <details class="fold"><summary>${esc(P.compare.title)}</summary><div class="table-wrap"><table><thead><tr><td></td>${P.items.map((it) => `<th scope="col">${esc(it.name)}</th>`).join('')}</tr></thead><tbody>${rows}${priceRow}</tbody></table></div></details>
  <div class="terms-box"><p class="strip-h">${esc(P.termsTitle)}</p><ul class="terms">${P.terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>
  <p class="tiny">${esc(P.smallLine)}</p>
</section>`;
}

function contact(C, lang) {
  const K = C.contact;
  const btn = (href, icon, label, ext = false) =>
    `<a class="btn btn-contact" href="${esc(href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${svgIcon(icon, 'ic')}<span>${esc(label)}</span></a>`;
  const buttons = [
    btn(waLink(K.waText), 'whatsapp', K.whatsapp, true),
    `<a class="btn btn-contact" href="tel:${CONTACT.phoneIntl}">${svgIcon('phone', 'ic')}<span>${esc(K.call)} <bdi dir="ltr">${esc(lang === 'ar' ? CONTACT.phoneLocalAr : CONTACT.phoneLocalEn)}</bdi></span></a>`,
    `<a class="btn btn-contact" href="mailto:${CONTACT.email}">${svgIcon('mail', 'ic')}<span>${esc(K.email)} <bdi dir="ltr">${esc(CONTACT.email)}</bdi></span></a>`,
    has(CONTACT.bookingUrl) ? btn(CONTACT.bookingUrl, 'calendar', K.booking, true) : '',
    has(CONTACT.mapUrl) ? btn(CONTACT.mapUrl, 'pin', K.map, true) : '',
  ].join('');
  const city = C.about.city;
  const faq = CONFIG.sections.faq
    ? K.faq
        .filter((f) => has(f.a) && (!f.needsCity || has(city)))
        .map((f) => `<details class="fold"><summary>${esc(f.q.replace('{city}', city))}</summary><p>${esc(f.a)}</p></details>`)
        .join('')
    : '';
  return `<section id="s-contact" class="sec sec-side sec-contact" data-show="contact" aria-labelledby="h-contact">
  ${head(9, '', K.title, 'h-contact', lang)}
  <p class="big-quote gold-text">${esc(K.line1)}</p>
  <p class="lead">${esc(K.line2)}</p>
  <div class="contact-btns">${buttons}</div>
  <div class="commit-strip"><p class="strip-h">${esc(K.commitmentsTitle)}</p><ul>${K.commitments.map((c) => `<li>${svgIcon('check', 'ic')}<span>${esc(c)}</span></li>`).join('')}</ul></div>
  ${faq ? `<div class="faq"><p class="strip-h">${esc(K.faqTitle)}</p>${faq}</div>` : ''}
  <div class="actions"><button class="btn btn-gold-line btn-sm" type="button" id="btn-share">${svgIcon('share', 'ic')}<span>${esc(K.share)}</span></button>
  <button class="btn btn-gold-line btn-sm" type="button" data-goto="opening">${svgIcon('replay', 'ic')}<span>${esc(K.replay)}</span></button></div>
  <footer class="legal">${C.footer.map((f) => `<p>${esc(f)}</p>`).join('')}</footer>
</section>`;
}

export function renderSections(lang) {
  const C = CONTENT[lang];
  return [opening(C, lang), about(C, lang), services(C, lang), walk(C), why(C, lang), how(C, lang), team(C, lang), plans(C, lang), contact(C, lang)].join('\n');
}

// ---------------------------------------------------------------------
// السيرة للطباعة (PDF)
// ---------------------------------------------------------------------
export function renderCV(lang) {
  const C = CONTENT[lang];
  const m = C.team.members[0];
  const T = C.team.tabs;
  return `<div class="cv-head"><span class="emblem cv-logo"></span><div><p class="cv-office">${esc(C.brand.name)}</p><p class="cv-tag">${esc(C.brand.tagline)}</p></div></div>
<div class="cv-person"><span class="member-photo cv-photo" data-photo="${esc(m.photo)}"></span><div><h1>${esc(m.name)}</h1><p class="cv-role">${esc(m.role)}</p><p>${m.badges.map(esc).join(' • ')}</p></div></div>
<h2>${esc(T.bio)}</h2><p>${esc(m.bio)}</p>
<h2>${esc(T.edu)}</h2><ul>${m.education.map((e) => `<li>${esc(e.title)}${has(e.place) ? ` — ${esc(e.place)}` : ''}${has(e.year) ? ` — ${esc(e.year)}` : ''}</li>`).join('')}</ul>
<h2>${esc(T.cred)}</h2><ul><li>${esc(C.license.badge)}</li><li>${esc(m.accreditation)}</li></ul>
<h2>${esc(T.exp)}</h2><ul>${m.experience.map((e) => `<li>${esc(e.title)}${has(e.place) ? ` — ${esc(e.place)}` : ''}</li>`).join('')}</ul>
<h2>${esc(T.areas)}</h2><p>${m.areas.map(esc).join(' • ')}</p>
<p class="cv-contact"><bdi dir="ltr">${esc(CONTACT.phoneIntl)}</bdi> • <bdi dir="ltr">${esc(CONTACT.email)}</bdi></p>`;
}

// ---------------------------------------------------------------------
// بيانات JSON-LD (LegalService)
// ---------------------------------------------------------------------
export function jsonLd(lang) {
  const C = CONTENT[lang];
  const data = {
    '@context': 'https://schema.org',
    '@type': 'LegalService',
    name: C.brand.name,
    description: C.meta.description,
    telephone: CONTACT.phoneIntl,
    email: CONTACT.email,
    founder: { '@type': 'Person', name: C.team.members[0].name, jobTitle: C.team.members[0].role },
    knowsLanguage: ['ar', 'en'],
    makesOffer: C.services.items.map((s) => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.name, description: s.def } })),
  };
  if (CONFIG.siteUrl) {
    data.url = CONFIG.siteUrl;
    data.image = CONFIG.siteUrl.replace(/\/?$/, '/') + 'og-image.png';
  }
  if (has(C.about.city)) data.areaServed = C.about.city;
  return JSON.stringify(data);
}
