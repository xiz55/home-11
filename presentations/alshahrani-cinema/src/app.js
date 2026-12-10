// APP — مشغّل اللقطات السينمائية مع التمرير + التفاعل وتبديل اللغة.
import { CONTENT, CONTACT, PRICING } from '../../alshahrani-corporate-3d/src/content.js';
import { TIMELINE, header, sections, serviceDialog, planPrice, money } from './render.js';
import { createHolo, drawList, drawItem, drawToday } from './holo.js';

const SHOTS = window.__SHOTS || {}; // { lobby: 48, ... } يحقنه البناء
const root = document.documentElement;
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
let L = CONTENT[root.lang === 'en' ? 'en' : 'ar'];

// ---------------- frames ----------------
const cache = {};
function frameSrc(shot, i) {
  return `frames/${shot}/${String(i).padStart(3, '0')}.webp`;
}
function getFrame(shot, i) {
  const c = (cache[shot] ||= []);
  if (!c[i]) {
    const im = new Image();
    im.decoding = 'async';
    im.src = frameSrc(shot, i);
    im.onload = () => { im._ok = true; dirty = true; };
    c[i] = im;
  }
  return c[i];
}
// أقرب إطار محمَّل
function nearest(shot, i) {
  const n = SHOTS[shot] || 0;
  for (let d = 0; d < n; d++) {
    for (const j of [i - d, i + d]) {
      if (j >= 0 && j < n) {
        const im = getFrame(shot, j);
        if (im._ok) return im;
      }
    }
    if (d > 6) break;
  }
  return null;
}
// تحميل تدريجي: كل رابع إطار أولاً ثم البقية، بدءاً بلقطة الافتتاح
function preload() {
  const order = ['lobby', 'orbit', 'meeting', 'office', 'window'].filter((s) => SHOTS[s]);
  const q = [];
  for (const step of [8, 4, 2, 1]) for (const s of order) for (let i = 0; i < SHOTS[s]; i += step) q.push([s, i]);
  let k = 0;
  const pump = () => {
    let started = 0;
    while (k < q.length && started < 6) {
      const [s, i] = q[k++];
      const c = (cache[s] ||= []);
      if (c[i]) continue;
      const im = getFrame(s, i);
      started++;
      im.addEventListener('load', pump, { once: true });
      im.addEventListener('error', pump, { once: true });
    }
  };
  pump();
}

// ---------------- canvas ----------------
const cv = document.getElementById('film');
const ctx = cv.getContext('2d', { alpha: false });
let dirty = true;
const hv = document.getElementById('holo');
let holo = null;
try {
  if (hv && window.__CAMS) holo = createHolo(hv, { cams: window.__CAMS, photo: 'img/man1.webp' });
} catch (e) { holo = null; }
if (holo) root.classList.add('holo');
let fontsReady = false;
Promise.all(['600 60px "Reem Kufi"', '500 40px "Reem Kufi"', '400 30px "Reem Kufi"', '400 30px "Noto Naskh Arabic"', '400 30px "Noto Serif"']
  .map((f) => (document.fonts ? document.fonts.load(f) : Promise.resolve())))
  .catch(() => {})
  .then(() => { fontsReady = true; });
// على الشاشات الطولية تُعرض فصول المحامي والشاشة في شريط سينمائي كامل العرض
let band = false;
function coverRect() {
  const W = innerWidth, H = innerHeight;
  if (band) {
    const w = W * 1.5, h = (w * 9) / 16;
    return { x: W * 0.5 - w * 0.44, y: Math.max(56, H * 0.38 - h / 2), w, h, W, H };
  }
  const s = Math.max(W / 1280, H / 720);
  const w = 1280 * s, h = 720 * s;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h, W, H };
}
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(innerWidth * dpr);
  cv.height = Math.round(innerHeight * dpr);
  if (holo) holo.resize(innerWidth, innerHeight, Math.min(1.75, dpr));
  dirty = true;
}
function drawCover(im, alpha) {
  if (!im) return;
  const W = cv.width, H = cv.height;
  const k = W / innerWidth;
  if (band) {
    // خلفية معتمة بالمشهد نفسه ثم الشريط
    const s = Math.max(W / 1280, H / 720);
    ctx.globalAlpha = alpha * 0.28;
    ctx.drawImage(im, (W - 1280 * s) / 2, (H - 720 * s) / 2, 1280 * s, 720 * s);
  }
  const r = coverRect();
  ctx.globalAlpha = alpha;
  ctx.drawImage(im, r.x * k, r.y * k, r.w * k, r.h * k);
}

// ---------------- scroll model ----------------
let secs = [];
function measure() {
  secs = TIMELINE.map((t) => {
    const el = document.getElementById(t.id);
    return { ...t, el, top: el.offsetTop, h: el.offsetHeight };
  });
}
function state(y) {
  const vh = innerHeight;
  let s = secs[secs.length - 1];
  for (const x of secs) if (y < x.top + x.h - vh * 0.5) { s = x; break; }
  const span = Math.max(1, s.h - vh);
  const t = Math.min(1, Math.max(0, (y - s.top) / span));
  return { s, t };
}
const lerp = (a, b, t) => a + (b - a) * t;

let shown = { shot: 'lobby', f: 0, dim: 0.15 };
let prevShot = null, prevF = 0, mix = 1;

function frame() {
  requestAnimationFrame(frame);
  if (!secs.length) return;
  const y = scrollY;
  const { s, t } = state(y);
  const target = lerp(s.f[0], s.f[1], t);
  if (s.shot !== shown.shot) {
    prevShot = shown.shot;
    prevF = shown.f;
    mix = 0;
    shown.shot = s.shot;
    shown.f = target;
  }
  const k = reduce ? 1 : 0.14;
  shown.f += (target - shown.f) * k;
  shown.dim += (s.dim - shown.dim) * 0.08;
  if (mix < 1) mix = Math.min(1, mix + (reduce ? 1 : 0.06));
  band = innerWidth / innerHeight < 0.9 && !!window.__CAMS && !!window.__CAMS[s.shot];
  root.classList.toggle('band', band);
  render();
  ui(s, t, y);
  if (holo) {
    holo.setView(coverRect());
    const live = fontsReady && mix > 0.98 && window.__CAMS[shown.shot];
    holo.set(live ? holoDesc(s, t) : null);
    if (live) holo.setCamera(shown.shot, shown.f);
    holo.update();
  }
}

// ---------------- holo content per chapter ----------------
const DIG = (n) => (L.lang === 'ar' ? String(n).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]) : String(n));
function phase(t, intro, n) {
  if (t < intro) return { i: -1, k: t / intro };
  const u = (t - intro) / (1 - intro);
  const i = Math.min(n - 1, Math.floor(u * n));
  return { i, k: u * n - i };
}
let capKey = '';
function cap(el, html, key) {
  if (key === capKey) return;
  capKey = key;
  const c = el.querySelector('.cap');
  if (c) c.innerHTML = html;
}
function holoDesc(s, t) {
  const lang = L.lang;
  const rtl = lang === 'ar';
  if (s.id === 'services') {
    const S = L.services;
    const { i, k } = phase(t, 0.12, S.items.length);
    if (i < 0) {
      const act = Math.min(S.items.length - 1, Math.floor(k * S.items.length));
      cap(s.el, `<p>${S.kicker}</p>`, 'svc-intro' + lang);
      return {
        anchor: 'orbit',
        screen: { key: 'svc-list' + lang, draw: (c) => drawList(c, lang, { kicker: S.kicker, title: S.title, rows: S.items.map((x) => ({ text: x.name, icon: x.icon })), active: -1 }) },
        beam: { type: 'row', i: act, n: S.items.length, rtl },
      };
    }
    const it = S.items[i];
    const count = Math.min(4, 1 + Math.floor(k * 4.6));
    cap(s.el, `<p>${it.def}</p><button type="button" class="cap-btn" data-svc="${i}">${L.ui.details}</button>`, 'svc' + i + lang);
    return {
      anchor: 'orbit',
      screen: { key: 'svc' + i + lang, draw: (c) => drawItem(c, lang, { kicker: `${DIG(i + 1)} / ${DIG(S.items.length)}`, title: it.name, text: it.def, icon: it.icon }) },
      cards: { key: 'svc' + i + lang, lang, count, items: it.includes.slice(0, 4).map((x, j) => ({ text: x.replace(/\s*\(.*?\)\s*/g, ' ').trim(), num: DIG(j + 1) })) },
      beam: { type: 'card', i: count - 1, rtl },
    };
  }
  if (s.id === 'why') {
    const Wy = L.why;
    const { i } = phase(t, 0.14, Wy.features.length);
    const feats = Wy.features.map((f) => ({ text: f.name, icon: f.icon }));
    if (i < 0) {
      cap(s.el, `<p>${Wy.opening}</p>`, 'why-open' + lang);
      return { anchor: 'meeting', screen: { key: 'why-list' + lang, draw: (c) => drawList(c, lang, { kicker: Wy.opening, title: Wy.title, rows: feats, active: -1 }) } };
    }
    const f = Wy.features[i];
    cap(s.el, `<p>${Wy.commitment}</p>`, 'why-c' + lang);
    return {
      anchor: 'meeting',
      screen: { key: 'why' + i + lang, draw: (c) => drawItem(c, lang, { kicker: Wy.opening, title: f.name, text: f.text, icon: f.icon }) },
      cards: { key: 'why-cards' + lang, lang, count: i + 1, items: feats },
    };
  }
  if (s.id === 'today') {
    const T = L.why.today;
    let date = '';
    try {
      const d = new Date();
      date = new Intl.DateTimeFormat(rtl ? 'ar-SA-u-ca-gregory' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d) + '  |  ' +
        new Intl.DateTimeFormat(rtl ? 'ar-SA-u-ca-islamic-umalqura' : 'en-GB-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
    } catch (e) {}
    const urgent = T.cards.find((c) => c.status === 'urgent');
    const count = Math.min(6, 1 + Math.floor(t * 7));
    return {
      anchor: 'meeting',
      screen: { key: 'today' + lang, draw: (c) => drawToday(c, lang, { title: T.title, date, line: rtl ? `${DIG(T.cards.length)} مهام اليوم، وكلها تحت المتابعة` : `${T.cards.length} items today, all under watch`, alert: urgent ? urgent.text : '' }) },
      cards: { key: 'today-cards' + lang, lang, count, items: T.cards.map((c) => ({ text: `${c.time}  ${c.kind ? c.kind + ': ' : ''}${c.text}`.replace(/\s+/g, ' '), icon: { scheduled: 'calendar', working: 'contract', urgent: 'bell', follow: 'replay', pending: 'check' }[c.status] || 'doc' })) },
    };
  }
  return null;
}

let lastKey = '';
function render() {
  const key = `${shown.shot}|${shown.f.toFixed(2)}|${mix.toFixed(2)}|${shown.dim.toFixed(3)}|${cv.width}|${band}`;
  if (key === lastKey && !dirty) return;
  lastKey = key;
  dirty = false;
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0b1524';
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (prevShot && mix < 1) drawCover(nearest(prevShot, Math.round(prevF)), 1);
  const i0 = Math.floor(shown.f);
  const fr = shown.f - i0;
  const a = nearest(shown.shot, i0);
  drawCover(a, mix);
  // مزج الإطار التالي لنعومة الحركة بين الإطارات
  if (fr > 0.02 && !reduce) {
    const nb = SHOTS[shown.shot] || 0;
    const b = nb ? getFrame(shown.shot, Math.min(nb - 1, i0 + 1)) : null;
    if (b && b._ok) drawCover(b, mix * fr);
  }
  ctx.globalAlpha = 1;
  root.style.setProperty('--dim', shown.dim.toFixed(3));
}

// ---------------- UI state per chapter ----------------
let activeCh = '';
function ui(s, t, y) {
  if (s.id !== activeCh) {
    activeCh = s.id;
    document.querySelectorAll('[data-nav]').forEach((a) => a.toggleAttribute('aria-current', a.dataset.nav === s.id || (s.id === 'today' && a.dataset.nav === 'why')));
    root.dataset.ch = s.id;
  }
  const max = document.documentElement.scrollHeight - innerHeight;
  root.style.setProperty('--prog', (y / Math.max(1, max)).toFixed(4));
  // المؤشر النشط داخل الفصول متعددة الخطوات
  const stepOf = (n) => Math.min(n - 1, Math.floor(t * n * 0.999));
  if (s.id === 'services') setStep(s.el, '.svc > li', stepOf(5));
  if (s.id === 'why') setStep(s.el, '.feat > li', stepOf(5));
  if (s.id === 'how') setStep(s.el, '.steps > li', stepOf(6));
  if (s.id === 'opening') root.style.setProperty('--op', t.toFixed(3));
}
function setStep(el, sel, i) {
  if (el._step === i) return;
  el._step = i;
  el.querySelectorAll(sel).forEach((li, k) => {
    li.classList.toggle('on', k === i);
    li.classList.toggle('past', k < i);
  });
}

// ---------------- interactions ----------------
const dlg = document.getElementById('dlg');
function bind() {
  document.querySelectorAll('[data-svc]').forEach((b) =>
    b.addEventListener('click', () => {
      dlg.innerHTML = serviceDialog(L, +b.dataset.svc);
      dlg.showModal();
      dlg.querySelector('[data-close]').focus();
    })
  );
  document.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => setLang(L.lang === 'ar' ? 'en' : 'ar')));
  // الباقات
  let annual = false;
  const size = document.querySelector('[data-size]');
  const out = document.querySelector('[data-size-out]');
  const cat = (n) => (n <= 5 ? 'micro' : n <= 49 ? 'small' : n <= 249 ? 'medium' : 'large');
  const planFor = { micro: 'foundation', small: 'growth', medium: 'expansion', large: 'enterprise' };
  const upd = () => {
    const n = +size.value;
    const c = cat(n);
    const sel = L.plans.selector;
    const label = n >= 300 ? sel.over : `${money(L, n)} ${sel.employees}`;
    out.innerHTML = `<b>${label}</b><span>${sel.categories[c]}</span>`;
    size.setAttribute('aria-valuetext', `${label}، ${sel.categories[c]}`);
    document.querySelectorAll('[data-plan]').forEach((li) => {
      li.classList.toggle('fit', li.dataset.plan === planFor[c]);
      const pr = planPrice(L, PRICING, li.dataset.plan, annual);
      li.querySelector('[data-pre]').textContent = pr.pre;
      li.querySelector('[data-vat]').textContent = pr.vat;
      const a = li.querySelector('[data-wa-plan]');
      const msg = L.plans.waMsg.replace('{plan}', a.dataset.waPlan).replace('{n}', n >= 300 ? sel.over : money(L, n));
      a.href = `https://wa.me/${CONTACT.whatsapp}?text=${encodeURIComponent(msg)}`;
      a.target = '_blank';
      a.rel = 'noopener';
    });
  };
  size?.addEventListener('input', upd);
  document.querySelectorAll('[data-bill]').forEach((b) =>
    b.addEventListener('click', () => {
      annual = b.dataset.bill === 'a';
      document.querySelectorAll('[data-bill]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      upd();
    })
  );
  if (size) upd();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('.cap-btn');
  if (b) {
    dlg.innerHTML = serviceDialog(L, +b.dataset.svc);
    dlg.showModal();
  }
});
dlg.addEventListener('click', (e) => {
  if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
});

function setLang(lang) {
  const y = scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight);
  L = CONTENT[lang];
  root.lang = lang;
  root.dir = L.dir;
  document.title = L.meta.title;
  document.getElementById('hd').innerHTML = header(L);
  document.getElementById('main').innerHTML = sections(L, PRICING, CONTACT);
  activeCh = '';
  capKey = '';
  bind();
  measure();
  scrollTo(0, y * (document.documentElement.scrollHeight - innerHeight));
  try { localStorage.setItem('lang', lang); } catch (e) {}
}

// ---------------- boot ----------------
resize();
addEventListener('resize', () => { resize(); measure(); });
bind();
let saved = null;
try { saved = localStorage.getItem('lang'); } catch (e) {}
const qp = new URLSearchParams(location.search).get('lang');
if (qp === 'en' || qp === 'ar') saved = qp;
if (saved === 'en' && L.lang !== 'en') setLang('en');
measure();
document.fonts?.ready.then(measure);
addEventListener('load', measure);
preload();
root.classList.add('live');
requestAnimationFrame(frame);
