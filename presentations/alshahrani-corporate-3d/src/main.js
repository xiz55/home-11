// =====================================================================
// نقطة البدء: شاشة التحميل (الشعار يتشكّل من غبار ذهبي)، التمرير، حلقة الرسم.
// بروفايل مكتب المحامي محمد إبراهيم الشهراني — نسخة الشركات والمنشآت.
// =====================================================================
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CONTENT } from './content.js';
import { CH, locate, targetP } from './chapters.js';
import { createUI, store } from './ui.js';

gsap.registerPlugin(ScrollTrigger);

// الصور المضمّنة (يستبدلها سكربت البناء): emblem, man1, man2?, mohammed?
const ASSETS = '__ASSETS__';

const $ = (s) => document.querySelector(s);
const html = document.documentElement;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

// ------------------------------- اللغة -------------------------------
function initialLang() {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'en' || q === 'ar') return q;
  const s = store.get('lang');
  return s === 'en' ? 'en' : 'ar';
}

let stage = null;
let lang = initialLang();
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const live = { p: 0, target: 0, calm: reduced, pickedRole: -1, pickedUntil: 0 };

const ui = createUI({
  onGoto: (token, soft) => goTo(token, soft),
  onLang: (l) => setLang(l),
  onCalm: (v) => (live.calm = v),
});
ui.mount(lang);
if (reduced) ui.setCalm(true);

function setLang(l) {
  if (l === lang) return;
  lang = l;
  store.set('lang', l);
  ui.mount(l);
  if (stage) stage.setLang(l);
  const u = new URL(location.href);
  u.searchParams.set('lang', l);
  history.replaceState(null, '', u);
  ui.update(locate(live.p), live.p);
}

function maxScroll() {
  return Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
}
function goTo(token, soft) {
  if (html.classList.contains('static')) return ui.scrollToSection(token);
  const p = targetP(token);
  window.scrollTo({ top: Math.round(p * maxScroll()), behavior: soft ? 'smooth' : 'auto' });
}

// ------------------------------- WebGL -------------------------------
function webglOK() {
  try {
    const c = document.createElement('canvas');
    return !!(window.WebGL2RenderingContext && c.getContext('webgl2')) || !!c.getContext('webgl');
  } catch (e) {
    return false;
  }
}

function goStatic() {
  html.classList.add('static');
  html.classList.remove('loading');
  $('#loader')?.remove();
  ui.toast(CONTENT[lang].ui.noWebgl, 5000);
}

// ---------------- شاشة التحميل: الشعار يتشكّل من الغبار ----------------
function loaderAnim(img, getReal) {
  const cv = $('#loader-cv');
  const ctx = cv.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = Math.min(window.innerWidth * 0.7, 340);
  const H = (W * img.height) / img.width;
  cv.width = W * dpr;
  cv.height = H * dpr;
  cv.style.width = W + 'px';
  cv.style.height = H + 'px';
  const off = document.createElement('canvas');
  const SW = 150;
  const SH = Math.round((SW * img.height) / img.width);
  off.width = SW;
  off.height = SH;
  const o = off.getContext('2d');
  o.drawImage(img, 0, 0, SW, SH);
  const data = o.getImageData(0, 0, SW, SH).data;
  const parts = [];
  for (let y = 0; y < SH; y += 2)
    for (let x = 0; x < SW; x += 2) {
      const i = (y * SW + x) * 4;
      if (data[i + 3] < 120) continue;
      const u = x / SW;
      const v = y / SH;
      // الترتيب: الريشة ← العمود ← كفتا الميزان ← الكتاب
      let g = 2;
      if (v >= 0.8) g = 3;
      else if (v < 0.2 && Math.abs(u - 0.5) < 0.1) g = 0;
      else if (Math.abs(u - 0.5) < 0.13 || (u > 0.2 && u < 0.8 && v > 0.3)) g = 1;
      const gold = data[i] > data[i + 2] + 30;
      parts.push({
        tx: (x / SW) * W,
        ty: (y / SH) * H,
        sx: W / 2 + (Math.random() - 0.5) * W * 2.2,
        sy: H / 2 + (Math.random() - 0.5) * H * 2.2,
        g,
        d: Math.random() * 0.25,
        c: gold ? `rgba(${data[i]},${data[i + 1]},${data[i + 2]},` : 'rgba(243,238,227,',
      });
    }
  const t0 = performance.now();
  const pctEl = $('#loader-pct');
  let raf = 0;
  let done = false;
  return new Promise((resolve) => {
    function frame(now) {
      const t = (now - t0) / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      for (const q of parts) {
        const k = clamp((t - q.g * 0.42 - q.d) / 0.85);
        const e = 1 - Math.pow(1 - k, 3);
        const x = q.sx + (q.tx - q.sx) * e;
        const y = q.sy + (q.ty - q.sy) * e;
        ctx.fillStyle = q.c + (0.15 + 0.85 * k).toFixed(2) + ')';
        ctx.fillRect(x, y, 1.6, 1.6);
      }
      const formed = clamp((t - 0.2) / 2.2);
      const real = getReal();
      const pct = Math.round(Math.min(formed, real) * 100);
      pctEl.textContent = lang === 'ar' ? String(pct).replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]) + '٪' : pct + '%';
      if (formed >= 1 && real >= 1 && !done) {
        done = true;
        $('#loader').classList.add('formed');
        setTimeout(resolve, 450);
      }
      if (!done || t < 4) raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
    setTimeout(() => cancelAnimationFrame(raf), 9000);
  });
}

// -------------------------------- البدء --------------------------------
async function boot() {
  if (!webglOK()) return goStatic();
  html.classList.add('loading');
  let real = 0.05;
  const emblem = new Image();
  emblem.src = ASSETS.emblem;
  await emblem.decode().catch(() => {});
  const loader = loaderAnim(emblem, () => real);

  // الخطوط قبل رسم نصوص الشاشات
  try {
    await Promise.all(
      ['500', '600', '700'].map((w) => document.fonts.load(`${w} 32px 'Plex Arabic'`, 'عربي')).concat([document.fonts.load("600 32px 'Plex Sans'", 'A'), document.fonts.load("600 32px 'Plex Serif'", 'A')]),
    );
  } catch (e) {
    /* نتابع بالخط الاحتياطي */
  }
  real = 0.35;

  const coarse = matchMedia('(pointer: coarse)').matches || window.innerWidth < 820;
  const tier = coarse ? 1 : 2;
  try {
    const { createStage } = await import('./stage.js');
    stage = await createStage({ canvas: $('#stage'), assets: ASSETS, tier });
    if (/[?&]debug\b/.test(location.search)) window.__stage = stage;
  } catch (e) {
    console.error(e);
    return goStatic();
  }
  real = 0.8;
  stage.setLang(lang);

  // طول التمرير الكلي من CONFIG
  const unit = CSS.supports('height', '1svh') ? 'svh' : 'vh';
  $('#scroll').style.height = `${CH.total}${unit}`;

  const resize = () => stage.resize(window.innerWidth, window.innerHeight);
  resize();
  window.addEventListener('resize', () => {
    resize();
    ScrollTrigger.refresh();
  });

  ScrollTrigger.create({
    trigger: '#scroll',
    start: 'top top',
    end: 'bottom bottom',
    onUpdate: (self) => (live.target = self.progress),
  });
  live.target = live.p = window.scrollY / maxScroll();

  // أول إطار
  stage.update(frameState(0, 0.016));
  stage.render();
  real = 1;
  await loader;
  html.classList.remove('loading');
  $('#loader').classList.add('gone');
  setTimeout(() => $('#loader')?.remove(), 1200);
  // المحطات البعيدة تُبنى بعد ظهور الصفحة
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 400));
  idle(() => stage.buildRest(), { timeout: 1500 });

  bindPointer();
  requestAnimationFrame(loop);
}

function frameState(t, dt) {
  const loc = locate(live.p);
  const u = ui.update(loc, live.p);
  if (live.pickedUntil && t > live.pickedUntil) {
    live.pickedRole = -1;
    live.pickedUntil = 0;
  }
  return {
    p: live.p,
    t,
    dt,
    loc,
    lang,
    calm: live.calm,
    side: u.side,
    sheet: u.sheet,
    activePlan: u.activePlan,
    pickedRole: live.pickedRole,
    onBoot: () => ui.sound('boot'),
    onAlert: () => ui.sound('alert'),
  };
}

// ------------------------------ الحلقة ------------------------------
let last = performance.now();
const t0 = last;
const fps = { n: 0, acc: 0, checks: 0 };
const W = CH.byId;
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const t = (now - t0) / 1000;
  // تنعيم التمرير (scrub)
  const k = live.calm ? 1 : 1 - Math.exp(-dt * 4.2);
  live.p += (live.target - live.p) * k;
  if (Math.abs(live.target - live.p) < 1e-5) live.p = live.target;
  if (live.p > W.services.p1 - 0.02) stage.buildRest();
  stage.update(frameState(t, dt));
  stage.render();
  // طبقات الواجهة فوق المشهد
  const p = live.p;
  const canvasOp = 0.78 + 0.22 * smooth(W.entry.p0, W.entry.p0 + (W.entry.p1 - W.entry.p0) * 0.4, p);
  $('#stage').style.opacity = canvasOp.toFixed(3);
  const flash = Math.exp(-Math.pow((p - (W.entry.p0 + (W.entry.p1 - W.entry.p0) * 0.55)) / 0.004, 2));
  $('#flash').style.opacity = (flash * 0.85).toFixed(3);
  $('#calmfade').style.opacity = stage.calmFade.toFixed(3);
  // درجات الجودة التلقائية
  fps.n++;
  fps.acc += dt;
  if (fps.acc > 2.5) {
    const f = fps.n / fps.acc;
    if (f < 32 && stage.tier > 0 && fps.checks < 3) stage.setTier(stage.tier - 1);
    fps.checks++;
    fps.n = 0;
    fps.acc = 0;
  }
  requestAnimationFrame(loop);
}

// --------------------- النقر داخل المشهد + السحب الأفقي ---------------------
function bindPointer() {
  const cv = $('#stage');
  let down = null;
  window.addEventListener('pointerdown', (e) => {
    if (e.target.closest('#sections .sec.on, #topbar, #nav, dialog, #toast')) return;
    down = { x: e.clientX, y: e.clientY, t: performance.now() };
  });
  window.addEventListener('pointerup', (e) => {
    if (!down) return;
    const dx = e.clientX - down.x;
    const dy = e.clientY - down.y;
    const fast = performance.now() - down.t < 600;
    down = null;
    const loc = locate(live.p);
    // سحب أفقي على الجوال للتنقل بين الخدمات
    if (fast && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.4 && loc.ch === 'services') {
      const cur = loc.sub && loc.sub[0] === 's' ? +loc.sub.slice(1) : -1;
      const fwd = html.dir === 'rtl' ? dx > 0 : dx < 0;
      const nx = Math.max(0, Math.min(4, cur + (fwd ? 1 : -1)));
      goTo(`services:s${nx}`);
      return;
    }
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) return;
    const hit = stage.pick(e.clientX, e.clientY, cv.getBoundingClientRect());
    if (!hit) return;
    if (hit.type === 'goto') goTo(hit.token);
    else if (hit.type === 'role') {
      live.pickedRole = hit.idx;
      live.pickedUntil = (performance.now() - t0) / 1000 + 4;
      ui.roleToast(hit.role);
    }
  });
  // مفاتيح الأسهم والمسافة تعمل طبيعياً لأن التمرير حقيقي
}

boot();
