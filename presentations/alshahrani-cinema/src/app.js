// APP — مشغّل اللقطات السينمائية مع التمرير + التفاعل وتبديل اللغة.
import { CONTENT, CONTACT, PRICING } from '../../alshahrani-corporate-3d/src/content.js';
import { TIMELINE, header, sections, serviceDialog, planPrice, money } from './render.js';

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
  const order = ['lobby', 'office', 'meeting', 'window'].filter((s) => SHOTS[s]);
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
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = Math.round(innerWidth * dpr);
  cv.height = Math.round(innerHeight * dpr);
  dirty = true;
}
function drawCover(im, alpha, focusX) {
  if (!im) return;
  const W = cv.width, H = cv.height;
  const s = Math.max(W / im.naturalWidth, H / im.naturalHeight);
  const w = im.naturalWidth * s, h = im.naturalHeight * s;
  // على الشاشات الضيقة نحرّك مركز الصورة نحو موضوع اللقطة
  const x = (W - w) * focusX, y = (H - h) / 2;
  ctx.globalAlpha = alpha;
  ctx.drawImage(im, x, y, w, h);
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
  render();
  ui(s, t, y);
}

let lastKey = '';
function render() {
  const key = `${shown.shot}|${shown.f.toFixed(2)}|${mix.toFixed(2)}|${shown.dim.toFixed(3)}|${cv.width}`;
  if (key === lastKey && !dirty) return;
  lastKey = key;
  dirty = false;
  const fx = innerWidth < 760 ? 0.5 : 0.5;
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#0b1524';
  ctx.fillRect(0, 0, cv.width, cv.height);
  if (prevShot && mix < 1) drawCover(nearest(prevShot, Math.round(prevF)), 1, fx);
  const i0 = Math.floor(shown.f);
  const fr = shown.f - i0;
  const a = nearest(shown.shot, i0);
  drawCover(a, mix, fx);
  // مزج الإطار التالي لنعومة الحركة بين الإطارات
  if (fr > 0.02 && !reduce) {
    const nb = SHOTS[shown.shot] || 0;
    const b = nb ? getFrame(shown.shot, Math.min(nb - 1, i0 + 1)) : null;
    if (b && b._ok) drawCover(b, mix * fr, fx);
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
