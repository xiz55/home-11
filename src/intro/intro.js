// تجربة افتتاحية ثلاثية الأبعاد (WebGL عبر Three.js):
// ذرات ذهبية تتجمع لتشكّل شعار المكتب ← تنفجر ← نفق تطير فيه بطاقات الاستشارات ← دعوة للحجز.
// تُبنى بـ: npm run build:intro  (الناتج public/js/intro.bundle.js)
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';

const EMBLEM_URL = '/img/emblem.png';
const TOTAL = 12; // ثوانٍ
const CARDS = [
  'أحوال شخصية وأسرة', 'عمالي', 'تجاري وشركات', 'عقاري وإيجارات', 'جزائي', 'إداري',
  'تنفيذ', 'توثيق وعقود', 'استشارة مجانية', 'استشارة موسعة', 'رأي قانوني مكتوب', 'متابعة وسؤال توضيحي',
];
const GOLD = new Color('#cdb07a');
const CREAM = new Color('#f3ead6');

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a, b, t) => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches && !CAPTURE;

// ---------- WebGL متاح؟ ----------
function webglOk() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// ---------- نقاط الشعار من الصورة ----------
function emblemPoints(img, count, width) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, w, h).data;
  const cand = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] > 140) cand.push(i);
    }
  }
  const scale = width / w;
  const target = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  const tmp = new Color();
  for (let n = 0; n < count; n++) {
    const i = cand[(Math.random() * cand.length) | 0];
    const px = (i / 4) % w;
    const py = ((i / 4) / w) | 0;
    target[n * 3] = (px - w / 2 + Math.random() - 0.5) * scale;
    target[n * 3 + 1] = -(py - h / 2 + Math.random() - 0.5) * scale;
    target[n * 3 + 2] = (Math.random() - 0.5) * 0.08;
    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    // الأجزاء الداكنة من الشعار تظهر بلون عاجي على الخلفية الداكنة، والذهبية تُشرق قليلًا
    if (lum < 0.3) tmp.copy(CREAM).multiplyScalar(0.85);
    else tmp.setRGB(r, g, b).lerp(GOLD, 0.25).multiplyScalar(1.25);
    color[n * 3] = tmp.r;
    color[n * 3 + 1] = tmp.g;
    color[n * 3 + 2] = tmp.b;
  }
  return { target, color };
}

const PARTICLE_VS = /* glsl */ `
  attribute vec3 aStart;
  attribute vec3 aTarget;
  attribute vec3 aColor;
  attribute float aRand;
  uniform float uMorph;
  uniform float uExplode;
  uniform float uTime;
  uniform float uSize;
  uniform float uPR;
  varying vec3 vColor;
  varying float vAlpha;
  float ease(float t) { return t < .5 ? 4. * t * t * t : 1. - pow(-2. * t + 2., 3.) / 2.; }
  void main() {
    float d = clamp(uMorph * 1.4 - aRand * 0.4, 0., 1.);
    float m = ease(d);
    vec3 p = mix(aStart, aTarget, m);
    p += vec3(sin(uTime * 1.3 + aRand * 40.), cos(uTime * 1.1 + aRand * 30.), sin(uTime * .9 + aRand * 20.)) * 0.012 * m;
    vec3 dir = normalize(vec3(aTarget.xy * 1.2 + (aRand - .5) * .8, .5 + aRand));
    float e = uExplode;
    p += dir * (e * e * 16. * (.35 + aRand));
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPR * (1. + aRand * .9) * (6. / max(.1, -mv.z));
    vColor = aColor;
    vAlpha = mix(.3, 1., m) * (1. - smoothstep(.75, 1., e));
  }
`;
const PARTICLE_FS = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - .5);
    if (r > .5) discard;
    gl_FragColor = vec4(vColor, smoothstep(.5, .05, r) * vAlpha);
  }
`;
const STAR_VS = /* glsl */ `
  attribute float aRand;
  uniform float uSize;
  uniform float uPR;
  uniform float uFade;
  varying float vAlpha;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uSize * uPR * (.6 + aRand) * (6. / max(.1, -mv.z));
    vAlpha = uFade * smoothstep(60., 8., -mv.z) * (.4 + aRand * .6);
  }
`;
const STAR_FS = /* glsl */ `
  varying float vAlpha;
  void main() {
    float r = length(gl_PointCoord - .5);
    if (r > .5) discard;
    gl_FragColor = vec4(vec3(.93, .87, .74), smoothstep(.5, 0., r) * vAlpha);
  }
`;

// ---------- بطاقات الاستشارات (نص عربي مرسوم على Canvas) ----------
function cardTexture(text, i) {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 380;
  const g = c.getContext('2d');
  const R = 34;
  g.beginPath();
  g.roundRect(6, 6, 628, 368, R);
  const grad = g.createLinearGradient(0, 0, 640, 380);
  grad.addColorStop(0, i % 3 === 0 ? '#2a3925' : '#1f2a1c');
  grad.addColorStop(1, '#141b12');
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(205,176,122,.85)';
  g.stroke();
  g.direction = 'rtl';
  g.textAlign = 'center';
  g.fillStyle = '#cdb07a';
  g.font = '600 30px "Plex Arabic", Tahoma, sans-serif';
  g.fillText('مكتب المحامي محمد الشهراني', 320, 92);
  g.fillStyle = '#f3ead6';
  g.font = '700 62px "Plex Arabic", Tahoma, sans-serif';
  g.fillText(text, 320, 215);
  g.fillStyle = 'rgba(243,234,214,.65)';
  g.font = '500 28px "Plex Arabic", Tahoma, sans-serif';
  g.fillText('استشارتك القانونية تبدأ بخطوة واضحة', 320, 300);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

async function start() {
  const stage = $('#stage');
  const ui = { title: $('#intro-title'), cta: $('#intro-cta'), replay: $('#intro-replay'), hint: $('#intro-hint') };
  if (!webglOk()) {
    document.body.classList.add('no-webgl');
    return;
  }
  try {
    await document.fonts.load('700 62px "Plex Arabic"');
    await document.fonts.load('600 30px "Plex Arabic"');
  } catch {
    /* الخط الاحتياطي */
  }
  const img = await loadImage(EMBLEM_URL);

  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x0d120c, 1);
  stage.appendChild(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.05, 200);

  // حجم الشعار بحسب الشاشة (يناسب الجوال العمودي والكمبيوتر)
  const visible = (aspect) => {
    const h = 2 * 6 * Math.tan((45 * Math.PI) / 360);
    return { h, w: h * aspect };
  };
  const aspect0 = innerWidth / innerHeight;
  const v0 = visible(aspect0);
  const logoW = Math.min(v0.w * 0.78, v0.h * 0.46 * (img.naturalWidth / img.naturalHeight));
  const COUNT = innerWidth < 700 ? 9000 : 15000;
  const { target, color } = emblemPoints(img, COUNT, logoW);
  const start = new Float32Array(COUNT * 3);
  const rand = new Float32Array(COUNT);
  for (let n = 0; n < COUNT; n++) {
    const r = 4 + Math.random() * 7;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    start[n * 3] = r * Math.sin(ph) * Math.cos(th);
    start[n * 3 + 1] = r * Math.sin(ph) * Math.sin(th);
    start[n * 3 + 2] = r * Math.cos(ph) - 2;
    rand[n] = Math.random();
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(target.slice(), 3));
  geo.setAttribute('aStart', new BufferAttribute(start, 3));
  geo.setAttribute('aTarget', new BufferAttribute(target, 3));
  geo.setAttribute('aColor', new BufferAttribute(color, 3));
  geo.setAttribute('aRand', new BufferAttribute(rand, 1));
  const pr = renderer.getPixelRatio();
  const pMat = new ShaderMaterial({
    vertexShader: PARTICLE_VS,
    fragmentShader: PARTICLE_FS,
    uniforms: { uMorph: { value: 0 }, uExplode: { value: 0 }, uTime: { value: 0 }, uSize: { value: innerWidth < 700 ? 2.3 : 2.0 }, uPR: { value: pr } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const logo = new Group();
  const particles = new Points(geo, pMat);
  particles.frustumCulled = false;
  logo.add(particles);
  logo.position.y = v0.h * 0.08;
  scene.add(logo);

  // نجوم النفق
  const STARS = 2200;
  const sPos = new Float32Array(STARS * 3);
  const sRand = new Float32Array(STARS);
  for (let n = 0; n < STARS; n++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.9 + Math.random() * 5.5;
    sPos[n * 3] = Math.cos(a) * r;
    sPos[n * 3 + 1] = Math.sin(a) * r;
    sPos[n * 3 + 2] = 4 - Math.random() * 80;
    sRand[n] = Math.random();
  }
  const sGeo = new BufferGeometry();
  sGeo.setAttribute('position', new BufferAttribute(sPos, 3));
  sGeo.setAttribute('aRand', new BufferAttribute(sRand, 1));
  const sMat = new ShaderMaterial({
    vertexShader: STAR_VS,
    fragmentShader: STAR_FS,
    uniforms: { uSize: { value: 2.2 }, uPR: { value: pr }, uFade: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const stars = new Points(sGeo, sMat);
  stars.frustumCulled = false;
  scene.add(stars);

  // بطاقات تطير في النفق
  const cards = [];
  const cardW = Math.min(v0.w * 0.62, 2.4);
  const plane = new PlaneGeometry(cardW, cardW * (380 / 640));
  CARDS.forEach((text, i) => {
    const m = new Mesh(plane, new MeshBasicMaterial({ map: cardTexture(text, i), transparent: true, opacity: 0, depthWrite: false }));
    const a = i * 2.35;
    const rad = Math.min(v0.w * 0.32, 1.25);
    m.position.set(Math.cos(a) * rad, Math.sin(a) * rad * 1.15, -6 - i * 4.6);
    m.rotation.z = Math.sin(a) * 0.12;
    m.rotation.y = -Math.cos(a) * 0.35;
    scene.add(m);
    cards.push(m);
  });

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / innerWidth - 0.5) * 2;
    pointer.y = (e.clientY / innerHeight - 0.5) * 2;
  });

  // ---------- الخط الزمني ----------
  function renderAt(t) {
    const morph = reduced ? 1 : clamp((t - 0.3) / 2.7);
    const explode = reduced ? 0 : clamp((t - 5.0) / 1.5);
    const travel = reduced ? 0 : ease(clamp((t - 5.3) / 5.2));
    pMat.uniforms.uMorph.value = morph;
    pMat.uniforms.uExplode.value = explode;
    pMat.uniforms.uTime.value = t;
    logo.rotation.y = Math.sin(t * 0.7) * 0.22 * (1 - explode) * morph;
    logo.rotation.x = Math.sin(t * 0.5) * 0.06 * (1 - explode);
    sMat.uniforms.uFade.value = smooth(4.7, 5.6, t) * (1 - smooth(11.2, 12, t));
    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;
    camera.position.set(pointer.sx * 0.35, -pointer.sy * 0.25, 6 - travel * 58);
    camera.rotation.z = Math.sin(t * 0.8) * 0.04 * travel * (1 - travel) * 4;
    camera.lookAt(pointer.sx * 0.1, -pointer.sy * 0.05, camera.position.z - 6);
    for (const c of cards) {
      const dz = camera.position.z - c.position.z; // موجب = البطاقة أمام الكاميرا
      c.material.opacity = travel > 0 ? smooth(40, 14, dz) * smooth(-0.5, 2.2, dz) : 0;
    }
    if (ui.title) ui.title.style.opacity = String(reduced ? 1 : smooth(2.8, 3.6, t) * (1 - smooth(4.6, 5.2, t)));
    if (ui.hint) ui.hint.style.opacity = String(reduced ? 0 : smooth(0.4, 1.2, t) * (1 - smooth(2.4, 3.0, t)));
    const ctaOn = reduced || t >= 10.3;
    if (ui.cta) {
      ui.cta.style.opacity = String(reduced ? 1 : smooth(10.3, 11.2, t));
      ui.cta.classList.toggle('on', ctaOn);
    }
    renderer.render(scene, camera);
  }

  // تصوير إطار محدد (للفيديو)، أو تشغيل عادي
  window.__introRenderAt = renderAt;
  window.__introReady = true;
  if (CAPTURE) return;
  let t0 = performance.now();
  ui.replay?.addEventListener('click', () => {
    t0 = performance.now();
  });
  const loop = (now) => {
    renderAt(Math.min(TOTAL + 2, (now - t0) / 1000));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

start().catch((e) => {
  console.error(e);
  document.body.classList.add('no-webgl');
});
