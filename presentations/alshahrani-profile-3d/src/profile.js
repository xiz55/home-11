// بروفايل مكتب المحامي محمد إبراهيم الشهراني — تجربة ثلاثية الأبعاد (Three.js + Shaders) يتحكم فيها التمرير (GSAP + ScrollTrigger).
// مبنية على محرك صفحة /intro في موقع المكتب: ذرات ذهبية تتجمع لتشكّل الشعار ← رسالة المكتب ← نفق بثلاثة فصول
// (خدماتنا، لماذا نحن: الأصفار، كيف نعمل) ← الوعد ← الختام.
// البناء: npm run build  (يُنتج dist/index.html ملفًا واحدًا مستقلًا)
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
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

// يُستبدل عند البناء بالشعار مضمّنًا (data URI) حتى يعمل الملف من القرص مباشرة
const EMBLEM_URL = '__EMBLEM__';

// ---------- محتوى البروفايل ----------
// type: service | zero | step ؛ chapter: عنوان الفصل الظاهر أعلى البطاقة وفي العدّاد
const CHAPTERS = [
  {
    name: 'خدماتنا',
    type: 'service',
    items: [
      ['التقاضي والترافع', 'أمام المحاكم العامة والتجارية والعمالية والجزائية والاستئناف'],
      ['العقود وحوكمتها', 'صياغة محكمة ومراجعة تكشف المخاطر وسجل حوكمة لكل نسخة'],
      ['تأسيس الشركات', 'عقود التأسيس والأنظمة الأساس ولوائح الحوكمة'],
      ['القضايا العمالية', 'للمنشآت والعاملين: العقود والمستحقات والنزاعات'],
      ['الأحوال الشخصية', 'قضايا الأسرة والحضانة والنفقة والتركات بسرية تامة'],
      ['القضايا العقارية', 'نزاعات الملكية والإيجار والمقاولات وتوثيق الصفقات'],
      ['التحكيم والتسوية الودية', 'حلول أسرع وأقل كلفة من التقاضي'],
      ['التنفيذ وتحصيل الحقوق', 'متابعة طلبات التنفيذ حتى تصل حقوقك إليك'],
      ['الملكية الفكرية', 'حماية العلامات التجارية وحقوق المؤلف'],
      ['الاستشارات القانونية', 'للأفراد والشركات، حضوريًا وعن بُعد'],
    ],
  },
  {
    name: 'لماذا نحن: صفر',
    type: 'zero',
    items: [
      ['تأخير في حضور الجلسات', 'رصد كل موعد فور قيده وتنبيه متدرّج حتى الحضور'],
      ['تأخير في مراجعة الدوائر الحكومية', 'جدولة آلية للمواعيد وتتبّع كل معاملة'],
      ['ثغرات في العقود وحوكمتها', 'تحليل كل بند وسجل يحفظ كل نسخة وتعديل'],
      ['مهلة نظامية فائتة', 'مدد الاعتراض والاستئناف تُحتسب آليًا من التبليغ'],
      ['مستند مفقود', 'أرشيف رقمي مشفّر يُستدعى منه أي ملف في ثوانٍ'],
      ['تعارض مصالح غير مكتشف', 'فحص كل موكّل وكل خصم قبل قبول أي قضية'],
      ['موكّل ينتظر خبرًا', 'تقارير دورية بمستجدات قضيته تصله تلقائيًا'],
    ],
  },
  {
    name: 'كيف نعمل',
    type: 'step',
    items: [
      ['الرصد', 'كل موعد ومهلة ومستند يدخل النظام لحظة وروده', 'الذكاء الاصطناعي'],
      ['التحليل', 'قراءة المستندات والعقود واستخراج المخاطر في دقائق', 'الذكاء الاصطناعي'],
      ['التنبيه', 'تنبيهات مبكرة ومتدرّجة للفريق قبل كل استحقاق', 'الذكاء الاصطناعي'],
      ['المراجعة والقرار', 'كل مخرَج يعتمده محامٍ مختص، والقرار بشري دائمًا', 'المحامي'],
      ['التنفيذ والتوثيق', 'الترافع والتمثيل، وتوثيق كل خطوة في ملفك', 'المحامي'],
    ],
  },
];
const CARDS = [];
CHAPTERS.forEach((ch, ci) =>
  ch.items.forEach(([title, line, who], k) => CARDS.push({ title, line, who, type: ch.type, chapter: ch.name, ci, k, first: k === 0 })),
);

// مواضع النفق: البطاقات تبدأ عند CARD_Z0 بفاصل CARD_GAP، ومسافة إضافية بين الفصول
const CAM_Z0 = 6;
const CARD_Z0 = -6;
const CARD_GAP = 4.6;
const CHAPTER_GAP = 7;
const zOf = (card, i) => CARD_Z0 - i * CARD_GAP - card.ci * CHAPTER_GAP;
const LAST_Z = zOf(CARDS[CARDS.length - 1], CARDS.length - 1);
const TRAVEL = CAM_Z0 - LAST_Z + 2;

const GOLD = new Color('#cdb07a');
const CREAM = new Color('#f3ead6');

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, t) => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const CAPTURE = params.has('capture');
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches && !CAPTURE;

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
    gl_PointSize = min(uSize * uPR * (1. + aRand * .9) * (6. / max(.1, -mv.z)), 14. * uPR);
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
    gl_PointSize = min(uSize * uPR * (.6 + aRand) * (6. / max(.1, -mv.z)), 10. * uPR);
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

// ---------- البطاقات (نص عربي مرسوم على Canvas) ----------
const CW = 680;
const CH = 420;
const FONT = '"Plex Arabic", Tahoma, sans-serif';

// يلف السطر على عرض محدد (سطران كحد أقصى) ويُرجع الأسطر
function wrap(g, text, max) {
  const words = text.split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (g.measureText(t).width > max && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 2);
}

// يصغّر الخط حتى يتسع العنوان في سطر واحد
function fitFont(g, text, weight, size, max) {
  let s = size;
  do {
    g.font = `${weight} ${s}px ${FONT}`;
    s -= 2;
  } while (g.measureText(text).width > max && s > 30);
}

function cardTexture(card, i) {
  const c = document.createElement('canvas');
  c.width = CW;
  c.height = CH;
  const g = c.getContext('2d');
  g.beginPath();
  g.roundRect(6, 6, CW - 12, CH - 12, 34);
  const grad = g.createLinearGradient(0, 0, CW, CH);
  grad.addColorStop(0, card.type === 'zero' ? '#2a3925' : i % 3 === 0 ? '#2a3925' : '#1f2a1c');
  grad.addColorStop(1, '#141b12');
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = card.type === 'zero' ? 6 : 5;
  g.strokeStyle = 'rgba(205,176,122,.85)';
  g.stroke();

  // رأس البطاقة: اسم الفصل (يمين) ورقم البطاقة داخل الفصل (يسار)
  g.direction = 'rtl';
  g.textAlign = 'right';
  g.fillStyle = '#cdb07a';
  g.font = `600 26px ${FONT}`;
  g.fillText(card.type === 'step' ? `كيف نعمل · ${card.who}` : card.chapter, CW - 44, 70);
  g.direction = 'ltr';
  g.textAlign = 'left';
  g.fillStyle = 'rgba(205,176,122,.55)';
  g.font = `600 24px ${FONT}`;
  g.fillText(String(card.k + 1).padStart(2, '0'), 44, 70);
  g.fillStyle = 'rgba(205,176,122,.35)';
  g.fillRect(44, 92, CW - 88, 1.5);

  g.direction = 'rtl';
  g.textAlign = 'center';
  let y = 200;
  if (card.type === 'zero' || card.type === 'step') {
    // رقم كبير: "0" للأصفار، ورقم المرحلة لطريقة العمل
    g.fillStyle = '#cdb07a';
    g.font = `700 ${card.type === 'zero' ? 120 : 92}px ${FONT}`;
    g.direction = 'ltr';
    g.fillText(card.type === 'zero' ? '0' : String(card.k + 1).padStart(2, '0'), CW / 2, card.type === 'zero' ? 210 : 196);
    g.direction = 'rtl';
    y = 268;
    g.fillStyle = '#f3ead6';
    fitFont(g, card.title, 700, 46, CW - 100);
  } else {
    y = 222;
    g.fillStyle = '#f3ead6';
    fitFont(g, card.title, 700, 64, CW - 100);
  }
  g.fillText(card.title, CW / 2, y);

  g.fillStyle = 'rgba(243,234,214,.7)';
  g.font = `500 26px ${FONT}`;
  wrap(g, card.line, CW - 120).forEach((ln, j) => g.fillText(ln, CW / 2, y + (card.type === 'service' ? 64 : 52) + j * 38));

  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

async function start() {
  const stage = $('#stage');
  const ui = {
    title: $('#intro-title'),
    statement: $('#statement'),
    promise: $('#promise'),
    cta: $('#intro-cta'),
    replay: $('#intro-replay'),
    hint: $('#intro-hint'),
    bar: $('#intro-bar'),
    counter: $('#intro-counter'),
    chapter: $('#c-chapter'),
    num: $('#c-num'),
    total: $('#c-total'),
    label: $('#c-label'),
  };
  if (!webglOk()) {
    document.body.classList.add('no-webgl');
    return;
  }
  if (reduced) document.body.classList.add('reduced');
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (!reduced) scrollTo(0, 0);
  try {
    await document.fonts.load(`700 62px ${FONT}`);
    await document.fonts.load(`600 30px ${FONT}`);
    await document.fonts.load(`500 26px ${FONT}`);
  } catch {
    /* الخط الاحتياطي */
  }
  const img = await loadImage(EMBLEM_URL);

  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x0d120c, 1);
  stage.appendChild(renderer.domElement);
  const scene = new Scene();
  const camera = new PerspectiveCamera(45, 1, 0.05, 220);

  const visible = (aspect) => {
    const h = 2 * 6 * Math.tan((45 * Math.PI) / 360);
    return { h, w: h * aspect };
  };
  const v0 = visible(innerWidth / innerHeight);
  const logoW = Math.min(v0.w * 0.78, v0.h * 0.46 * (img.naturalWidth / img.naturalHeight));
  const COUNT = innerWidth < 700 ? 9000 : 15000;
  const { target, color } = emblemPoints(img, COUNT, logoW);
  const startPos = new Float32Array(COUNT * 3);
  const rand = new Float32Array(COUNT);
  for (let n = 0; n < COUNT; n++) {
    const r = 4 + Math.random() * 7;
    const th = Math.random() * Math.PI * 2;
    const ph = Math.acos(2 * Math.random() - 1);
    startPos[n * 3] = r * Math.sin(ph) * Math.cos(th);
    startPos[n * 3 + 1] = r * Math.sin(ph) * Math.sin(th);
    startPos[n * 3 + 2] = r * Math.cos(ph) - 2;
    rand[n] = Math.random();
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(target.slice(), 3));
  geo.setAttribute('aStart', new BufferAttribute(startPos, 3));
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

  // نجوم النفق على طول الرحلة كلها
  const STARS = 3600;
  const sPos = new Float32Array(STARS * 3);
  const sRand = new Float32Array(STARS);
  for (let n = 0; n < STARS; n++) {
    const a = Math.random() * Math.PI * 2;
    const r = 0.9 + Math.random() * 5.5;
    sPos[n * 3] = Math.cos(a) * r;
    sPos[n * 3 + 1] = Math.sin(a) * r;
    sPos[n * 3 + 2] = 4 - Math.random() * (TRAVEL + 30);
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

  // البطاقات
  const cards = [];
  const cardW = Math.min(v0.w * 0.66, 2.5);
  const plane = new PlaneGeometry(cardW, cardW * (CH / CW));
  CARDS.forEach((card, i) => {
    const m = new Mesh(plane, new MeshBasicMaterial({ map: cardTexture(card, i), transparent: true, opacity: 0, depthWrite: false }));
    const a = i * 2.35;
    const rad = Math.min(v0.w * 0.3, 1.2);
    m.position.set(Math.cos(a) * rad, Math.sin(a) * rad * 1.15, zOf(card, i));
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

  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / innerWidth - 0.5) * 2;
    pointer.y = (e.clientY / innerHeight - 0.5) * 2;
  });

  // ---------- الخط الزمني المرتبط بالتمرير ----------
  // العنوان يختفي ← الشعار ينفجر وتظهر رسالة المكتب ← النفق بفصوله الثلاثة ← الوعد ← الختام
  const st = { title: 1, explode: 0, statement: 0, travel: 0, promise: 0, cta: 0 };
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    paused: true,
    onUpdate: () => {
      if (ui.bar) ui.bar.style.transform = `scaleX(${tl.progress().toFixed(4)})`;
    },
  });
  tl.to(st, { title: 0, duration: 0.03 }, 0)
    .to(st, { explode: 1, duration: 0.08, ease: 'power2.in' }, 0.02)
    .to(st, { statement: 1, duration: 0.025 }, 0.085)
    .to(st, { statement: 0, duration: 0.025 }, 0.135)
    .to(st, { travel: 1, duration: 0.7, ease: 'power1.inOut' }, 0.155)
    .to(st, { promise: 1, duration: 0.025 }, 0.86)
    .to(st, { promise: 0, duration: 0.02 }, 0.925)
    .to(st, { cta: 1, duration: 0.04 }, 0.945)
    .to({}, { duration: 0.015 }, 0.985);

  if (reduced) {
    st.title = 0;
    st.cta = 1;
  } else if (!CAPTURE) {
    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.create({ trigger: '#scroll', start: 'top top', end: 'bottom bottom', scrub: 0.8, animation: tl });
  }

  if (ui.total) ui.total.textContent = '/ ' + String(CARDS.length).padStart(3, '0');
  let lastCard = -1;
  function renderAt(t) {
    const morph = reduced ? 1 : clamp((t - 0.3) / 2.7);
    const p = tl.progress();
    const { explode, travel, cta, promise } = st;
    pMat.uniforms.uMorph.value = morph;
    pMat.uniforms.uExplode.value = explode;
    pMat.uniforms.uTime.value = t;
    logo.rotation.y = Math.sin(t * 0.7) * 0.22 * (1 - explode) * morph;
    logo.rotation.x = Math.sin(t * 0.5) * 0.06 * (1 - explode);
    sMat.uniforms.uFade.value = smooth(0.05, 0.6, explode) * (1 - 0.75 * Math.max(cta, promise * 0.6));
    pointer.sx += (pointer.x - pointer.sx) * 0.05;
    pointer.sy += (pointer.y - pointer.sy) * 0.05;
    camera.position.set(pointer.sx * 0.35, -pointer.sy * 0.25, CAM_Z0 - travel * TRAVEL);
    camera.rotation.z = Math.sin(t * 0.8) * 0.04 * travel * (1 - travel) * 4;
    camera.lookAt(pointer.sx * 0.1, -pointer.sy * 0.05, camera.position.z - 6);

    const cardsIn = smooth(0, 0.03, travel);
    const dim = 1 - 0.7 * Math.max(cta, promise);
    let current = -1;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const dz = camera.position.z - c.position.z;
      c.material.opacity = cardsIn * dim * smooth(40, 14, dz) * smooth(-0.5, 2.2, dz);
      if (current < 0 && dz > 1.6) current = i;
    }
    if (current < 0) current = cards.length - 1;
    if (ui.counter) {
      ui.counter.style.opacity = String(reduced ? 0 : cardsIn * (1 - smooth(0, 0.6, Math.max(cta, promise))));
      if (current !== lastCard) {
        lastCard = current;
        const card = CARDS[current];
        ui.num.textContent = String(current + 1).padStart(3, '0');
        ui.label.textContent = card.type === 'zero' ? '0 ' + card.title : card.title;
        ui.chapter.textContent = card.chapter;
      }
    }

    if (ui.title) ui.title.style.opacity = String(reduced ? 1 : smooth(2.8, 3.6, t) * st.title);
    if (ui.hint) ui.hint.style.opacity = String(reduced ? 0 : smooth(3.2, 4.0, t) * (1 - smooth(0, 0.02, p)));
    if (ui.statement) ui.statement.style.opacity = String(reduced ? 0 : st.statement);
    if (ui.promise) ui.promise.style.opacity = String(reduced ? 0 : promise);
    if (ui.cta) {
      ui.cta.style.opacity = String(cta);
      const on = cta > 0.5;
      ui.cta.classList.toggle('on', on);
      ui.cta.inert = !on;
    }
    renderer.render(scene, camera);
  }

  window.__introRenderAt = (t, progress = 0) => {
    tl.progress(progress);
    renderAt(t);
  };
  window.__introReady = true;
  if (CAPTURE) return;

  let t0 = performance.now();
  if (reduced) {
    renderAt(4);
    addEventListener('resize', () => {
      resize();
      renderAt(4);
    });
    return;
  }
  addEventListener('resize', resize);
  ui.replay?.addEventListener('click', () => {
    scrollTo(0, 0);
    ScrollTrigger.update();
    ScrollTrigger.getAll()[0]?.getTween()?.progress(1);
    t0 = performance.now();
  });
  gsap.ticker.add(() => renderAt((performance.now() - t0) / 1000));
}

start().catch((e) => {
  console.error(e);
  document.body.classList.add('no-webgl');
});
