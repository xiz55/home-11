// RENDER — يبني أقسام الصفحة من المحتوى (يُستخدم في البناء للعربية، وفي المتصفح عند تبديل اللغة).
import { ICONS } from '../../alshahrani-corporate-3d/src/icons.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const icon = (n, cls = 'ic') =>
  ICONS[n] ? `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[n]}"/></svg>` : '';

const digits = (L, n) => (L.lang === 'ar' ? String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]) : String(n));
export const money = (L, n) => digits(L, Math.round(n).toLocaleString('en-US')).replace(/,/g, L.lang === 'ar' ? '٬' : ',');

// كل فصل: مدته بالشاشات، واللقطة التي يعرضها، ومدى إطاراتها
export const TIMELINE = [
  { id: 'opening', vh: 2.2, shot: 'lobby', f: [0, 30], dim: 0.15 },
  { id: 'about', vh: 1.6, shot: 'lobby', f: [30, 47], dim: 0.45 },
  { id: 'services', vh: 9, shot: 'orbit', f: [0, 119], dim: 0.12 },
  { id: 'why', vh: 6, shot: 'meeting', f: [0, 59], dim: 0.15 },
  { id: 'today', vh: 2.2, shot: 'meeting', f: [59, 52], dim: 0.3 },
  { id: 'how', vh: 3, shot: 'office', f: [47, 20], dim: 0.62 },
  { id: 'team', vh: 1.8, shot: 'window', f: [0, 18], dim: 0.35 },
  { id: 'plans', vh: 2.4, shot: 'window', f: [18, 47], dim: 0.82 },
  { id: 'contact', vh: 1.4, shot: 'window', f: [47, 47], dim: 0.55 },
];

export function header(L) {
  const n = L.nav;
  const links = [
    ['about', n.about], ['services', n.services], ['why', n.why], ['how', n.how], ['team', n.team], ['plans', n.plans],
  ];
  return `
  <a class="brand" href="#opening" aria-label="${esc(L.brand.name)}">
    <img src="img/emblem.webp" alt="" width="40" height="35">
    <span>${esc(L.brand.short)}</span>
  </a>
  <nav class="chapters" aria-label="${esc(L.ui.chapters)}">
    ${links.map(([id, t]) => `<a href="#${id}" data-nav="${id}">${esc(t)}</a>`).join('')}
  </nav>
  <div class="hd-actions">
    <button class="lang" type="button" data-lang aria-label="${esc(L.ui.langLabel)}">${esc(L.ui.lang)}</button>
    <a class="hd-cta" href="#contact">${esc(L.ui.contact)}</a>
  </div>
  <div class="progress" aria-hidden="true"><i></i></div>`;
}

function opening(L) {
  const name = L.brand.name;
  // «مكتب المحامي» سطر صغير، والاسم سطر كبير
  const m = L.lang === 'ar' ? name.match(/^(مكتب المحامي)\s+(.+)$/) : name.match(/^(Law Office of)\s+(.+)$/);
  const pre = m ? m[1] : '';
  const main = m ? m[2] : name;
  return `
  <div class="pin op">
    <h1 class="op-name"><span class="op-pre">${esc(pre)}</span><span class="op-main">${esc(main)}</span></h1>
    <p class="op-tag">${esc(L.brand.tagline)}</p>
    <p class="op-lic">${esc(L.license.badge)}<span class="sep" aria-hidden="true"></span>${esc(L.license.accredited)}</p>
    <p class="op-hint" aria-hidden="true">${esc(L.ui.scrollHint)}<i></i></p>
  </div>`;
}

function about(L) {
  const a = L.about;
  return `
  <div class="pin col">
    <h2>${esc(a.title)}</h2>
    <p class="lead">${esc(a.text)}</p>
    <ul class="values">${a.values.map((v) => `<li>${icon(v.icon)}<span>${esc(v.text)}</span></li>`).join('')}</ul>
    <p class="closing">${esc(a.closing)}</p>
  </div>`;
}

function services(L) {
  const s = L.services;
  return `
  <div class="pin col wide">
    <p class="kicker">${esc(s.kicker)}</p>
    <h2>${esc(s.title)}</h2>
    <ol class="svc" role="list">
      ${s.items
        .map(
          (it, i) => `
        <li data-i="${i}">
          <button type="button" class="svc-name" data-svc="${i}" aria-haspopup="dialog">${icon(it.icon)}<span>${esc(it.name)}</span></button>
          <p class="svc-def">${esc(it.def)}</p>
        </li>`
        )
        .join('')}
    </ol>
    <p class="svc-more">${esc(L.ui.details)}</p>
    <div class="cap" aria-live="polite"></div>
  </div>`;
}

function why(L) {
  const w = L.why;
  return `
  <div class="pin col">
    <h2>${esc(w.title)}</h2>
    <p class="why-open">${esc(w.opening)}</p>
    <ul class="feat" role="list">
      ${w.features.map((f, i) => `<li data-i="${i}">${icon(f.icon)}<h3>${esc(f.name)}</h3><p>${esc(f.text)}</p></li>`).join('')}
    </ul>
    <p class="commit">${esc(w.commitment)}</p>
    <div class="cap" aria-live="polite"></div>
  </div>`;
}

function today(L) {
  const t = L.why.today;
  return `
  <div class="pin col wide">
    <h2>${esc(t.title)}</h2>
    <p class="note">${esc(t.note)}</p>
    <ul class="agenda" role="list">
      ${t.cards
        .map(
          (c, i) => `
        <li class="st-${c.status}">
          <details>
            <summary>
              <span class="ag-time">${esc(c.time)}</span>
              <span class="ag-text">${c.kind ? `<b>${esc(c.kind)}</b> ` : ''}${esc(c.text)}${c.place ? `<small>${esc(c.place)}</small>` : ''}</span>
              <span class="ag-st">${esc(t.status[c.status])}</span>
            </summary>
            <ol class="ag-steps">${c.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>
          </details>
        </li>`
        )
        .join('')}
    </ul>
    <p class="bridge">${esc(L.why.bridge)}</p>
    <div class="cap" aria-live="polite"><p>${esc(L.why.today.note)}</p><p>${esc(L.why.bridge)}</p></div>
  </div>`;
}

function how(L) {
  const h = L.how;
  return `
  <div class="pin col wide">
    <h2>${esc(h.title)}</h2>
    <p class="lead">${esc(h.subtitle)}</p>
    <ol class="steps" role="list">
      ${h.steps.map((s, i) => `<li data-i="${i}"><span class="n">${digits(L, i + 1)}</span><h3>${esc(s.name)}</h3><p>${esc(s.text)}</p></li>`).join('')}
    </ol>
  </div>`;
}

function team(L) {
  const t = L.team;
  const m = t.members[0];
  return `
  <div class="pin tm">
    <figure class="tm-photo"><img src="img/man1.webp" alt="${esc(m.name)}" width="762" height="1400" loading="lazy" decoding="async"></figure>
    <div class="tm-body">
      <p class="kicker">${esc(t.title)}</p>
      <h2>${esc(m.name)}</h2>
      <p class="tm-role">${esc(m.role)}</p>
      <p class="tm-bio">${esc(m.bio)}</p>
      <dl class="tm-facts">
        <div><dt>${esc(t.tabs.cred)}</dt><dd>${esc(m.license)}<br>${esc(m.accreditation)}</dd></div>
        <div><dt>${esc(t.tabs.edu)}</dt><dd>${m.education.map((e) => `${esc(e.title)}${e.place ? `، ${esc(e.place)}` : ''} (${esc(e.year)})`).join('<br>')}</dd></div>
        <div><dt>${esc(t.tabs.exp)}</dt><dd>${m.experience.map((e) => `${esc(e.title)}، ${esc(e.place)}`).join('<br>')}</dd></div>
        <div><dt>${esc(t.tabs.areas)}</dt><dd>${m.areas.map(esc).join('، ')}</dd></div>
      </dl>
    </div>
  </div>`;
}

export function planPrice(L, P, id, annual) {
  const base = P.plans[id];
  const m = annual ? base * (1 - P.annualDiscount) : base;
  return { pre: money(L, m), vat: money(L, m * (1 + P.vat)) };
}

function plans(L, P) {
  const p = L.plans;
  const sel = p.selector;
  return `
  <div class="pin col full">
    <div class="pl-head">
      <div>
        <h2>${esc(p.title)}</h2>
        <p class="lead">${esc(p.text)}</p>
      </div>
      <div class="pl-controls">
        <label class="size">
          <span>${esc(sel.q)}</span>
          <input type="range" min="1" max="300" value="20" step="1" data-size aria-valuetext="">
          <output data-size-out></output>
        </label>
        <div class="seg" role="group" aria-label="${esc(p.toggle.monthly)} / ${esc(p.toggle.annual)}">
          <button type="button" aria-pressed="true" data-bill="m">${esc(p.toggle.monthly)}</button>
          <button type="button" aria-pressed="false" data-bill="a">${esc(p.toggle.annual)}</button>
        </div>
      </div>
    </div>
    <ul class="plans" role="list">
      ${p.items
        .map((it) => {
          const pr = planPrice(L, P, it.id, false);
          return `
        <li data-plan="${it.id}">
          <h3>${esc(it.name)}</h3>
          <p class="for">${esc(it.for)}</p>
          <p class="price"><b data-pre>${pr.pre}</b> <span>${esc(p.currency)} ${esc(p.perMonth)}</span></p>
          <p class="vat"><span data-vat>${pr.vat}</span> ${esc(p.currency)} ${esc(p.inclVat)}</p>
          <ul class="pf">${it.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
          <a class="btn" data-wa-plan="${esc(it.name)}" href="#">${esc(it.id === 'enterprise' ? p.quote : p.request)}</a>
        </li>`;
        })
        .join('')}
    </ul>
    <p class="fine">${esc(p.smallLine)} ${esc(p.single.text)}: ${money(L, P.single)} ${esc(p.currency)}، ${esc(p.single.note)}.</p>
  </div>`;
}

function contact(L, C) {
  const c = L.contact;
  const wa = `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(c.waText)}`;
  return `
  <div class="pin col ct">
    <h2>${esc(c.title)}</h2>
    <p class="ct-line">${esc(c.line1)}</p>
    <p class="lead">${esc(c.line2)}</p>
    <div class="ct-actions">
      <a class="btn solid" href="${wa}" target="_blank" rel="noopener">${icon('whatsapp')}<span>${esc(c.whatsapp)}</span></a>
      <a class="btn" href="tel:${C.phoneIntl}">${icon('phone')}<span dir="ltr">${esc(L.lang === 'ar' ? C.phoneLocalAr : C.phoneLocalEn)}</span></a>
      <a class="btn" href="mailto:${C.email}">${icon('mail')}<span>${esc(C.email)}</span></a>
    </div>
    <h3>${esc(c.commitmentsTitle)}</h3>
    <ul class="commits">${c.commitments.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <footer class="foot">${L.footer.slice(0, 3).map((x) => `<p>${esc(x)}</p>`).join('')}</footer>
  </div>`;
}

export function sections(L, P, C) {
  const map = {
    opening: () => opening(L),
    about: () => about(L),
    services: () => services(L),
    why: () => why(L),
    today: () => today(L),
    how: () => how(L),
    team: () => team(L),
    plans: () => plans(L, P),
    contact: () => contact(L, C),
  };
  return TIMELINE.map(
    (t) => `<section id="${t.id}" class="ch ch-${t.id}" style="--vh:${t.vh}" data-ch="${t.id}">${map[t.id]()}</section>`
  ).join('\n');
}

export function serviceDialog(L, i) {
  const it = L.services.items[i];
  const d = L.services.detailLabels;
  return `
  <div class="dlg-in">
    <button type="button" class="dlg-x" data-close aria-label="${esc(L.ui.close)}">×</button>
    <p class="kicker">${esc(L.services.kicker)}</p>
    <h2>${esc(it.name)}</h2>
    <p class="lead">${esc(it.story)}</p>
    <h3>${esc(d.who)}</h3><p>${esc(it.who)}</p>
    <h3>${esc(d.includes)}</h3><ul>${it.includes.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
    <h3>${esc(d.receive)}</h3><ul>${it.receive.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  </div>`;
}
