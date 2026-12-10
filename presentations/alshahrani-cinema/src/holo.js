// HOLO — الطبقة الحيّة فوق اللقطات المصوّرة: المحامي الواقف، والشاشة الزجاجية الشفافة،
// والبطاقات التي تخرج منها مكبّرة يميناً ويساراً، والشعاع من إصبعه إلى البند النشط.
// الكاميرا هنا نسخة مطابقة لكاميرا Blender في كل إطار (cams.json)، فتلتصق العناصر بالمشهد.
import * as THREE from 'three';
import { ICONS } from '../../alshahrani-corporate-3d/src/icons.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const B2T = (x, y, z) => V(x, z, -y); // Blender (Z-up) -> three (Y-up)
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const easeOutBack = (x) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2);

const GOLD = '#E2C48D';
const GOLD2 = '#C8A063';
const IVORY = '#F1EADC';
const KUFI = "'Reem Kufi', 'Noto Naskh Arabic', serif";
const NASKH = (lang) => (lang === 'ar' ? "'Noto Naskh Arabic', serif" : "'Noto Serif', serif");

// ---------------------------------------------------------------------
// canvas drawing
// ---------------------------------------------------------------------
export const SW = 1280;
export const SH = 800;
const CW = 1024;
const CH = 220;

function icon(ctx, name, cx, cy, size, color = GOLD, width = 1.6) {
  const d = ICONS[name];
  if (!d) return;
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(d));
  ctx.restore();
}
function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/);
  const out = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
function fit(ctx, text, maxW, size, min, fam, weight = 500) {
  let s = size;
  ctx.font = `${weight} ${s}px ${fam}`;
  while (s > min && ctx.measureText(text).width > maxW) { s -= 2; ctx.font = `${weight} ${s}px ${fam}`; }
  return s;
}
function base(ctx, lang) {
  ctx.clearRect(0, 0, SW, SH);
  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  return { rtl: lang === 'ar', x0: lang === 'ar' ? SW - 90 : 90 };
}

// شاشة «قائمة»: عنوان كبير جداً + بنود بأيقونات، والبند النشط يضيء
export function drawList(ctx, lang, { kicker, title, rows, active = -1 }) {
  const { rtl, x0 } = base(ctx, lang);
  ctx.fillStyle = GOLD2;
  ctx.font = `400 30px ${KUFI}`;
  ctx.fillText(kicker || '', x0, 110);
  ctx.fillStyle = IVORY;
  ctx.shadowColor = 'rgba(226,196,141,0.35)';
  ctx.shadowBlur = 10;
  const s = fit(ctx, title, SW - 180, 96, 60, KUFI, 600);
  ctx.fillText(title, x0, 110 + s + 14);
  ctx.shadowBlur = 0;
  let y = 330;
  const step = Math.min(92, 440 / rows.length);
  rows.forEach((r, i) => {
    const on = i === active;
    if (on) {
      ctx.fillStyle = 'rgba(200,160,99,0.2)';
      ctx.fillRect(60, y - step * 0.5, SW - 120, step * 0.92);
      ctx.fillStyle = GOLD;
      ctx.fillRect(rtl ? SW - 66 : 60, y - step * 0.5, 6, step * 0.92);
    }
    const ic = rtl ? SW - 130 : 130;
    icon(ctx, r.icon, ic, y - 2, 46, on ? GOLD : GOLD2, 1.5);
    ctx.fillStyle = on ? '#fff' : 'rgba(241,234,220,0.78)';
    ctx.font = `${on ? 600 : 500} ${on ? 48 : 42}px ${KUFI}`;
    ctx.fillText(r.text, rtl ? SW - 190 : 190, y + 16);
    y += step;
  });
}

// شاشة «بند»: أيقونة كبيرة بهالة + اسم كبير + تعريف
export function drawItem(ctx, lang, { kicker, title, text, icon: ic }) {
  const { rtl, x0 } = base(ctx, lang);
  const icx = rtl ? 260 : SW - 260;
  const g = ctx.createRadialGradient(icx, SH * 0.5, 10, icx, SH * 0.5, 240);
  g.addColorStop(0, 'rgba(200,160,99,0.32)');
  g.addColorStop(1, 'rgba(200,160,99,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SW, SH);
  ctx.strokeStyle = 'rgba(226,196,141,0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(icx, SH * 0.5, 170, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([5, 12]);
  ctx.beginPath();
  ctx.arc(icx, SH * 0.5, 205, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  icon(ctx, ic, icx, SH * 0.5, 190, GOLD, 1.3);
  const colW = SW * 0.56;
  let y = 150;
  ctx.fillStyle = GOLD2;
  ctx.font = `400 32px ${KUFI}`;
  ctx.fillText(kicker || '', x0, y);
  y += 40;
  ctx.fillStyle = IVORY;
  ctx.shadowColor = 'rgba(226,196,141,0.35)';
  ctx.shadowBlur = 10;
  ctx.font = `600 84px ${KUFI}`;
  const tl = wrap(ctx, title, colW);
  const ts = tl.length > 2 ? 64 : 84;
  ctx.font = `600 ${ts}px ${KUFI}`;
  for (const l of wrap(ctx, title, colW).slice(0, 3)) { y += ts * 1.12; ctx.fillText(l, x0, y); }
  ctx.shadowBlur = 0;
  y += 30;
  ctx.fillStyle = 'rgba(241,234,220,0.9)';
  ctx.font = `400 36px ${NASKH(lang)}`;
  for (const l of wrap(ctx, text, colW).slice(0, 4)) { y += 58; ctx.fillText(l, x0, y); }
}

// شاشة «اليوم»: التاريخ وعدد المهام وتنبيه نابض
export function drawToday(ctx, lang, { title, date, line, alert }) {
  const { x0 } = base(ctx, lang);
  ctx.fillStyle = GOLD2;
  ctx.font = `400 34px ${KUFI}`;
  ctx.fillText(date, x0, 130);
  ctx.fillStyle = IVORY;
  ctx.shadowColor = 'rgba(226,196,141,0.35)';
  ctx.shadowBlur = 10;
  fit(ctx, title, SW - 180, 120, 70, KUFI, 600);
  ctx.fillText(title, x0, 290);
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(241,234,220,0.88)';
  ctx.font = `400 40px ${NASKH(lang)}`;
  ctx.fillText(line, x0, 400);
  ctx.fillStyle = 'rgba(232,163,60,0.18)';
  ctx.fillRect(70, 480, SW - 140, 150);
  ctx.fillStyle = '#F0B36A';
  ctx.font = `500 42px ${KUFI}`;
  const lines = wrap(ctx, alert, SW - 240).slice(0, 2);
  lines.forEach((l, i) => ctx.fillText(l, x0 - (lang === 'ar' ? 20 : -20), 545 + i * 58));
}

// بطاقة تخرج من الشاشة
export function drawCard(ctx, lang, { text, icon: ic, num }) {
  const rtl = lang === 'ar';
  ctx.clearRect(0, 0, CW, CH);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  const r = 40;
  ctx.beginPath();
  ctx.roundRect(6, 6, CW - 12, CH - 12, r);
  const g = ctx.createLinearGradient(0, 0, CW, 0);
  g.addColorStop(rtl ? 1 : 0, 'rgba(46,34,16,0.94)');
  g.addColorStop(rtl ? 0 : 1, 'rgba(10,22,44,0.92)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(226,196,141,0.95)';
  ctx.lineWidth = 4;
  ctx.stroke();
  const cx = rtl ? CW - 110 : 110;
  ctx.beginPath();
  ctx.arc(cx, CH / 2, 62, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(200,160,99,0.22)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  ctx.stroke();
  if (ic) icon(ctx, ic, cx, CH / 2, 66, GOLD, 2);
  else {
    ctx.fillStyle = GOLD;
    ctx.font = `600 58px ${KUFI}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(num, cx, CH / 2 + 4);
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#fff';
  const x0 = rtl ? CW - 205 : 205;
  const maxW = CW - 250;
  let s = 52;
  ctx.font = `500 ${s}px ${KUFI}`;
  while (s > 38 && ctx.measureText(text).width > maxW) { s -= 2; ctx.font = `500 ${s}px ${KUFI}`; }
  if (ctx.measureText(text).width <= maxW) ctx.fillText(text, x0, CH / 2 + s * 0.36);
  else {
    const lines = wrap(ctx, text, maxW).slice(0, 2);
    const lh = s * 1.25;
    let y = CH / 2 - lh / 2 + s * 0.36;
    for (const l of lines) { ctx.fillText(l, x0, y); y += lh; }
  }
}

// ---------------------------------------------------------------------
// shaders
// ---------------------------------------------------------------------
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`;
const FS_SCREEN = `
uniform sampler2D map; uniform float uBoot, uTime, uOp; uniform vec2 uSize;
varying vec2 vUv;
void main(){
  vec4 t = texture2D(map, vUv);
  vec2 px = vUv * uSize;
  float d = min(min(px.x, uSize.x - px.x), min(px.y, uSize.y - px.y));
  float edge = 1.0 - smoothstep(0.0, 0.0045, d);
  // زوايا إطار بارزة
  vec2 c = min(px, uSize - px);
  float corner = step(c.x, 0.12) * step(c.y, 0.12) * (1.0 - smoothstep(0.0, 0.011, d));
  float reveal = 1.0 - smoothstep(uBoot - 0.02, uBoot, vUv.y);
  float line = exp(-abs(vUv.y - uBoot) * 90.0) * step(uBoot, 1.0);
  float scan = 0.93 + 0.07 * sin(vUv.y * 520.0 - uTime * 3.0);
  float flick = 0.97 + 0.03 * sin(uTime * 23.0);
  vec3 glass = mix(vec3(0.02, 0.05, 0.11), vec3(0.05, 0.09, 0.18), vUv.y);
  vec3 col = glass + t.rgb * scan * flick;
  col = mix(col, vec3(0.86, 0.70, 0.44), clamp(edge * 0.8 + corner, 0.0, 1.0));
  col += vec3(0.95, 0.82, 0.6) * line * 1.2;
  float a = (0.5 * (1.0 - t.a) + t.a) * reveal + edge * 0.6 + corner * 0.9 + line * 0.8;
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uOp);
  #include <colorspace_fragment>
}`;
const FS_PRESENTER = `
uniform sampler2D map; uniform vec2 uTexel; uniform float uOp, uBack, uReveal;
varying vec2 vUv;
void main(){
  vec4 t = texture2D(map, vUv);
  float aL = texture2D(map, vUv - vec2(uTexel.x * 9.0, 0.0)).a;
  float aR = texture2D(map, vUv + vec2(uTexel.x * 9.0, 0.0)).a;
  float rimL = clamp(t.a - aL, 0.0, 1.0);
  float rimR = clamp(t.a - aR, 0.0, 1.0);
  vec3 c = t.rgb;
  // دمج لوني مع إضاءة المشهد الدافئة
  c *= vec3(1.0, 0.95, 0.86) * 0.9;
  c += vec3(0.95, 0.75, 0.45) * rimR * 0.35 + vec3(0.55, 0.7, 1.0) * rimL * 0.5;
  float a = t.a;
  if (uBack > 0.001) {
    float head = smoothstep(0.81, 0.85, vUv.y);
    float fold = 0.5 + 0.5 * sin(vUv.x * 30.0 + sin(vUv.y * 6.0) * 1.8);
    vec3 bisht = vec3(0.016, 0.017, 0.02) * (0.8 + 0.35 * fold) + vec3(0.03, 0.028, 0.026) * smoothstep(0.3, 0.8, vUv.y);
    float agal = smoothstep(0.905, 0.915, vUv.y) * (1.0 - smoothstep(0.935, 0.945, vUv.y));
    vec3 ghutra = vec3(0.86, 0.85, 0.82) * (0.78 + 0.22 * (0.5 + 0.5 * sin(vUv.x * 40.0 + vUv.y * 8.0)));
    ghutra = mix(ghutra, vec3(0.02), agal);
    float thobe = 1.0 - smoothstep(0.055, 0.085, vUv.y);
    // تظليل أسطواني: الأطراف أغمق
    float wl = texture2D(map, vUv - vec2(uTexel.x * 34.0, 0.0)).a;
    float wr = texture2D(map, vUv + vec2(uTexel.x * 34.0, 0.0)).a;
    float body = 0.55 + 0.45 * min(wl, wr);
    ghutra *= mix(0.62, 1.0, smoothstep(0.81, 0.9, vUv.y)) * 0.82;
    vec3 bk = mix(bisht, ghutra, head);
    bk = mix(bk, vec3(0.5, 0.48, 0.45) * (0.7 + 0.3 * smoothstep(0.0, 0.07, vUv.y)), thobe);
    bk *= body;
    bk += vec3(0.89, 0.70, 0.36) * (rimL + rimR) * 0.35 * (1.0 - head) * (1.0 - thobe);
    c = mix(c, bk, uBack);
  }
  a *= 1.0 - smoothstep(uReveal - 0.06, uReveal, vUv.y);
  c += vec3(0.95, 0.8, 0.55) * exp(-abs(vUv.y - uReveal) * 70.0) * step(uReveal, 0.99) * t.a;
  if (a * uOp < 0.004) discard;
  gl_FragColor = vec4(c, a * uOp);
  #include <colorspace_fragment>
}`;

function radialTex(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------------------------------------------------------------------
// the overlay
// ---------------------------------------------------------------------
export function createHolo(canvas, { cams, photo, aspect = 16 / 9 }) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, aspect, 0.05, 200);
  const clock = new THREE.Clock();

  // anchors in Blender coordinates
  const ANCH = {
    orbit: { at: B2T(0, 2.0, 0), presenter: true, scr: { x: -1.62, y: 1.32, z: 0.25, w: 2.05 }, cards: 'flank' },
    meeting: { at: B2T(0, 4.0, 0), presenter: false, scr: { x: -0.1, y: 1.22, z: 0.0, w: 1.6 }, cards: 'pillars' },
  };

  // ---- presenter ----
  const ptex = new THREE.TextureLoader().load(photo, (t) => {
    pmat.uniforms.uTexel.value.set(1 / t.image.width, 1 / t.image.height);
  });
  ptex.colorSpace = THREE.SRGBColorSpace;
  ptex.anisotropy = 4;
  const PH = 1.8;
  const PW = PH * (762 / 1400);
  const pgeo = new THREE.PlaneGeometry(PW, PH);
  pgeo.translate(0, PH / 2, 0);
  const pmat = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS_PRESENTER, transparent: true, depthWrite: false,
    uniforms: { map: { value: ptex }, uTexel: { value: new THREE.Vector2(1 / 762, 1 / 1400) }, uOp: { value: 0 }, uBack: { value: 0 }, uReveal: { value: 1.2 } },
  });
  const presenter = new THREE.Mesh(pgeo, pmat);
  presenter.renderOrder = 2;
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.9), new THREE.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,0.7)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.005;
  const pg = new THREE.Group();
  pg.add(shadow, presenter);
  scene.add(pg);
  const TIP = [0.02, 0.742];

  // ---- rig: screen + cards, faces the lens ----
  const rig = new THREE.Group();
  scene.add(rig);
  const sc = document.createElement('canvas');
  sc.width = SW;
  sc.height = SH;
  const sctx = sc.getContext('2d');
  const stex = new THREE.CanvasTexture(sc);
  stex.colorSpace = THREE.SRGBColorSpace;
  stex.anisotropy = 8;
  const smat = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS_SCREEN, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { map: { value: stex }, uBoot: { value: 0 }, uTime: { value: 0 }, uOp: { value: 0 }, uSize: { value: new THREE.Vector2(1.6, 1) } },
  });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(1, SH / SW), smat);
  screen.renderOrder = 3;
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.5 * SH / SW), new THREE.MeshBasicMaterial({ map: radialTex('rgba(120,160,230,0.22)', 'rgba(120,160,230,0)'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.position.z = -0.05;
  const sg = new THREE.Group();
  sg.add(glow, screen);
  rig.add(sg);

  const cards = [];
  for (let i = 0; i < 6; i++) {
    const c = document.createElement('canvas');
    c.width = CW;
    c.height = CH;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, CH / CW), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
    m.renderOrder = 4 + i;
    m.visible = false;
    rig.add(m);
    cards.push({ mesh: m, ctx: c.getContext('2d'), tex, on: 0, target: 0, born: 0 });
  }

  // ---- beam + pulse ring ----
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xf0d6a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 8, 1, true), beamMat);
  beam.renderOrder = 10;
  const beamGlow = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0x9cc0ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  beam.add(beamGlow);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.05, 0.065, 48), new THREE.MeshBasicMaterial({ color: 0xf0d6a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  ring.renderOrder = 11;
  scene.add(beam, ring);

  // ---- state ----
  let anchor = null;
  let vis = 0;
  let visTarget = 0;
  let screenKey = '';
  let pendingDraw = null;
  let boot = 0;
  let cardsKey = '';
  let cardsWanted = null;
  let beamTo = null; // {type:'row', i, n} | {type:'card', i}
  const view = { x: 0, y: 0, w: 1, h: 1, W: 1, H: 1 };

  function setView(rect) { Object.assign(view, rect); }

  function setCamera(shot, f) {
    const C = cams[shot];
    if (!C) return false;
    const n = C.cams.length;
    const i0 = clamp(Math.floor(f), 0, n - 1);
    const i1 = Math.min(n - 1, i0 + 1);
    const k = clamp(f - i0, 0, 1);
    const a = C.cams[i0];
    const b = C.cams[i1];
    const m = a.map((v, j) => lerp(v, b[j], k));
    camera.position.copy(B2T(m[0], m[1], m[2]));
    camera.up.set(0, 1, 0);
    camera.lookAt(B2T(m[3], m[4], m[5]));
    const hf = 2 * Math.atan(C.sensor / 2 / m[6]);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(hf / 2) / C.aspect));
    camera.aspect = C.aspect;
    camera.setViewOffset(view.w, view.h, -view.x, -view.y, view.W, view.H);
    camera.updateProjectionMatrix();
    return true;
  }

  // desc: { anchor, vis, screen:{key, draw(ctx)}, cards:{key, items:[{text,icon,num}]}|null, beam }
  function set(desc) {
    visTarget = desc && desc.anchor ? 1 : 0;
    if (!desc || !desc.anchor) return;
    if (anchor !== desc.anchor) {
      anchor = desc.anchor;
      const A = ANCH[anchor];
      pg.position.copy(A.at);
      rig.position.copy(A.at);
      pg.visible = A.presenter;
      const s = A.scr;
      sg.position.set(s.x, s.y, s.z);
      sg.scale.setScalar(s.w);
      smat.uniforms.uSize.value.set(1, SH / SW);
      screenKey = '';
      cardsKey = '';
      cards.forEach((c) => { c.on = 0; c.target = 0; });
    }
    if (desc.screen && desc.screen.key !== screenKey) {
      screenKey = desc.screen.key;
      pendingDraw = desc.screen.draw;
    }
    cardsWanted = desc.cards || null;
    beamTo = desc.beam || null;
  }

  // card target positions in rig space
  function cardSlot(i, n) {
    const A = ANCH[anchor];
    const s = A.scr;
    if (A.cards === 'flank') {
      // خارجة من الشاشة: يساراً ويميناً ونحو الزائر
      const left = i % 2 === 0;
      const row = Math.floor(i / 2);
      return {
        p: left ? V(s.x - s.w * 0.5 + 0.72, s.y + 0.52 - row * 0.5, s.z + 0.5) : V(0.52, row ? 0.55 : 1.98, s.z + 0.5),
        r: left ? 0.3 : -0.3,
        w: left ? 0.95 : 0.82,
      };
    }
    // pillars: تتراكم حول الشاشة
    const left = i % 2 === 0;
    const row = Math.floor(i / 2);
    return { p: V(left ? s.x - s.w * 0.5 - 0.38 : s.x + s.w * 0.5 + 0.38, s.y + 0.48 - row * 0.4, s.z + 0.6), r: left ? 0.28 : -0.28, w: 0.95 };
  }

  const tmp = V();
  const tmp2 = V();
  const dir = V();
  function update() {
    const dt = Math.min(0.05, clock.getDelta());
    const t = clock.elapsedTime;
    vis += (visTarget - vis) * (1 - Math.exp(-dt * 5));
    canvas.style.opacity = vis > 0.002 ? '1' : '0';
    if (vis < 0.002) return;

    // screen reboot: collapse, redraw, boot from the bottom
    if (pendingDraw) {
      boot = Math.max(0, boot - dt * 4);
      if (boot <= 0.001) {
        pendingDraw(sctx);
        stex.needsUpdate = true;
        pendingDraw = null;
      }
    } else boot = Math.min(1.02, boot + dt * 1.1);
    smat.uniforms.uBoot.value = boot;
    smat.uniforms.uTime.value = t;
    smat.uniforms.uOp.value = vis;

    // rig faces the image plane
    camera.getWorldDirection(dir);
    rig.rotation.y = Math.atan2(-dir.x, -dir.z);

    // presenter billboards; back view when the camera is behind him
    if (pg.visible) {
      tmp.copy(camera.position).sub(pg.position);
      const yawCam = Math.atan2(tmp.x, tmp.z);
      let phi = yawCam; // he faces +z (toward the start camera)
      phi = Math.atan2(Math.sin(phi), Math.cos(phi));
      presenter.rotation.y = yawCam;
      presenter.scale.x = 0.42 + 0.58 * Math.pow(Math.abs(Math.cos(phi)), 0.8);
      pmat.uniforms.uBack.value = smooth(0.42 * Math.PI, 0.58 * Math.PI, Math.abs(phi));
      pmat.uniforms.uOp.value = vis;
      pmat.uniforms.uReveal.value = lerp(-0.05, 1.12, smooth(0, 0.85, vis));
      shadow.material.opacity = vis;
    }

    // cards
    const ready = !pendingDraw && boot > 0.75;
    const ck = cardsWanted ? cardsWanted.key : '';
    if (ck !== cardsKey) {
      cards.forEach((c) => (c.target = 0));
      if (cards.every((c) => c.on < 0.04)) {
        if (ready || !cardsWanted) {
          cardsKey = ck;
          if (cardsWanted) {
            cardsWanted.items.slice(0, cards.length).forEach((it, i) => {
              drawCard(cards[i].ctx, cardsWanted.lang, it);
              cards[i].tex.needsUpdate = true;
              cards[i].born = t + i * 0.22;
            });
          }
        }
      }
    }
    const n = cardsWanted && ck === cardsKey ? Math.min(cards.length, cardsWanted.items.length) : 0;
    const shown = cardsWanted && cardsWanted.count != null ? Math.min(n, cardsWanted.count) : n;
    cards.forEach((c, i) => {
      if (i < shown && t > c.born) c.target = 1;
      else c.target = 0;
      c.on += (c.target - c.on) * (1 - Math.exp(-dt * (c.target ? 3.2 : 7)));
      const m = c.mesh;
      m.visible = c.on > 0.01 && anchor;
      if (!m.visible) return;
      const slot = cardSlot(i, n);
      const e = easeOutBack(clamp(c.on));
      m.position.set(lerp(sg.position.x, slot.p.x, e), lerp(sg.position.y, slot.p.y, e), lerp(sg.position.z, slot.p.z, e));
      m.rotation.y = slot.r * e;
      m.scale.setScalar(Math.max(0.001, slot.w * lerp(0.15, 1, e)));
      m.material.opacity = clamp(c.on * 1.4) * vis;
    });

    // beam from his fingertip to the active row or newest card
    let target = null;
    if (beamTo && pg.visible && !pendingDraw && boot > 0.9) {
      if (beamTo.type === 'row') {
        const step = Math.min(92, 440 / beamTo.n) / SH;
        const v = 330 / SH + beamTo.i * step;
        const u = 0.5 + (beamTo.rtl ? 0.36 : -0.36);
        rig.updateMatrixWorld();
        target = tmp2.set(u - 0.5, (0.5 - v) * (SH / SW), 0.01);
        target.applyMatrix4(screen.matrixWorld);
      } else if (beamTo.type === 'card' && cards[beamTo.i] && cards[beamTo.i].on > 0.6) {
        const m = cards[beamTo.i].mesh;
        m.updateMatrixWorld();
        target = tmp2.set(beamTo.rtl ? 0.42 : -0.42, 0, 0.01).applyMatrix4(m.matrixWorld);
      }
    }
    const bOn = target ? 1 : 0;
    beamMat.opacity += (bOn * 0.9 * vis - beamMat.opacity) * (1 - Math.exp(-dt * 6));
    beamGlow.material.opacity = beamMat.opacity * 0.35;
    ring.material.opacity = beamMat.opacity * (0.6 + 0.4 * Math.sin(t * 5));
    beam.visible = ring.visible = beamMat.opacity > 0.01;
    if (target && pg.visible) {
      presenter.updateMatrixWorld();
      const tip = tmp.set((TIP[0] - 0.5) * PW, TIP[1] * PH, 0.02).applyMatrix4(presenter.matrixWorld);
      const len = tip.distanceTo(target);
      beam.position.copy(tip).add(target).multiplyScalar(0.5);
      beam.scale.set(1, len, 1);
      beam.quaternion.setFromUnitVectors(V(0, 1, 0), dir.copy(target).sub(tip).normalize());
      ring.position.copy(target);
      ring.quaternion.copy(camera.quaternion);
      ring.scale.setScalar(1 + 0.25 * Math.sin(t * 5));
    }
    renderer.render(scene, camera);
  }

  function resize(W, H, dpr) {
    renderer.setPixelRatio(dpr);
    renderer.setSize(W, H, false);
  }

  return { set, setView, setCamera, update, resize, get active() { return vis > 0.002; } };
}
