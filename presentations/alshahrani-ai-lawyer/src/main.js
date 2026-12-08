// المحامي يدير الذكاء الاصطناعي — بروفايل ثلاثي الأبعاد لمكتب المحامي محمد إبراهيم الشهراني.
// Three.js (مجسّمات وشيدرات) + GSAP ScrollTrigger: المحامي ثابت أمام شاشة ذكاء اصطناعي شفافة،
// يختار بيده بندًا بعد بند، فتظهر بجانبه لوحة شفافة تشرحه، والكاميرا تدور حوله مع التمرير.
// البناء: npm run build  ← dist/index.html ملف واحد مستقل.
import {
  AdditiveBlending,
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  FogExp2,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  LatheGeometry,
  Line,
  LineBasicMaterial,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  Raycaster,
  RingGeometry,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
  BoxGeometry,
  ACESFilmicToneMapping,
} from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

// ======================================================================
// المحتوى
// ======================================================================
const ITEMS = [
  {
    name: 'إدارة المواعيد',
    desc: 'يرصد النظام كل جلسة وموعد لحظة قيده، والمحامي يعتمد الجدول.',
    bullets: ['تقويم موحّد للجلسات والمراجعات', 'تنبيهات متدرّجة قبل كل موعد', 'المحامي يرتّب الأولويات ويعتمدها'],
    zero: 'تأخير في حضور الجلسات',
  },
  {
    name: 'إدارة الحجوزات',
    desc: 'حجز الاستشارة وتأكيدها وتذكير الموكّل في خطوات واضحة.',
    bullets: ['حجز حضوري أو عن بُعد', 'تأكيد وتذكير آلي للموكّل', 'المحامي يحدد مواعيد الاستقبال'],
    zero: 'موعد متضارب أو منسي',
  },
  {
    name: 'القضايا',
    desc: 'ملف رقمي لكل قضية، يحلّل مستنداتها ويُطلع الموكّل على جديدها.',
    bullets: ['تحليل المستندات واستخراج الجوهري', 'أرشيف مشفّر لكل ملف', 'تقارير دورية للموكّل'],
    zero: 'مستند مفقود',
  },
  {
    name: 'العقود وحوكمتها',
    desc: 'مراجعة كل بند ومطابقته للأنظمة، وسجل حوكمة لكل نسخة.',
    bullets: ['كشف الثغرات والمخاطر', 'مكتبة بنود معتمدة', 'سجل لكل نسخة وتعديل'],
    zero: 'ثغرات في العقود',
  },
  {
    name: 'المهل والالتزامات',
    desc: 'مدد الاعتراض والاستئناف والتزامات العقود تُحتسب وتُتابع آليًا.',
    bullets: ['احتساب المهلة من تاريخ التبليغ', 'تتبّع مواعيد التجديد والسداد', 'تصعيد تلقائي قبل الاستحقاق'],
    zero: 'مهلة نظامية فائتة',
  },
  {
    name: 'القرار القانوني',
    desc: 'الذكاء الاصطناعي يرصد ويحلّل ويقترح، والمحامي وحده يقرّر.',
    bullets: ['لا إجراء دون اعتماد المحامي', 'مراجعة بشرية لكل مخرَج', 'المسؤولية والتوقيع للمحامي'],
    zero: 'قرار بلا مراجعة محامٍ',
  },
];

const EMBLEM_URL = '__EMBLEM__';
const FONT = '"Plex Arabic", Tahoma, sans-serif';
const BLUE = '#3b82f6';
const BLUE_2 = '#7cb4ff';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a, b, t) => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const $ = (s) => document.querySelector(s);
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function webglOk() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

// ======================================================================
// مسار الكاميرا: مواضع حول المحامي (r نصف القطر، th الزاوية بالدرجات، y الارتفاع، ty/tz الهدف)
// th = 0 أمام المحامي مباشرة. الزوايا مطلقة حتى تدور الكاميرا في اتجاه محدد ولا تخترق المجسّم.
// ======================================================================
const CH_CENTERS = [0.18, 0.31, 0.44, 0.57, 0.7, 0.83];
const DWELL = 0.045;
const SHOTS = [
  { r: 3.1, th: 28, y: 1.7, ty: 1.45, tz: 0.85 }, // المواعيد: أمامي يمين قريب
  { r: 3.2, th: 88, y: 1.55, ty: 1.4, tz: 0.7 }, // الحجوزات: الجانب
  { r: 3.2, th: 272, y: 1.6, ty: 1.4, tz: 0.7 }, // القضايا: الجانب الآخر عبر الخلف
  { r: 2.5, th: 195, y: 1.95, ty: 1.45, tz: 0.95 }, // العقود: من خلف الكتف
  { r: 3.1, th: 140, y: 4.0, ty: 1.15, tz: 0.6 }, // المهل: من الأعلى
  { r: 2.6, th: 385, y: 1.05, ty: 1.55, tz: 0.35 }, // القرار: من الأمام بزاوية منخفضة
];
const KEYS = [
  [0, { r: 8.5, th: -12, y: 2.6, ty: 1.2, tz: 0.4 }],
  [0.08, { r: 5.2, th: 30, y: 2.0, ty: 1.35, tz: 0.5 }],
];
SHOTS.forEach((s, i) => {
  const c = CH_CENTERS[i];
  KEYS.push([c - DWELL, s]);
  KEYS.push([c + DWELL, { ...s, th: s.th + 9, r: s.r * 0.95 }]);
});
KEYS.push([0.93, { r: 7.6, th: 420, y: 3.0, ty: 1.2, tz: 0.4 }]);
KEYS.push([1, { r: 8.6, th: 440, y: 3.4, ty: 1.15, tz: 0.4 }]);

function shotAt(p) {
  let i = 0;
  while (i < KEYS.length - 2 && p > KEYS[i + 1][0]) i++;
  const [t0, a] = KEYS[i];
  const [t1, b] = KEYS[i + 1];
  const k = ease(clamp((p - t0) / (t1 - t0)));
  const out = {};
  for (const key of ['r', 'th', 'y', 'ty', 'tz']) out[key] = MathUtils.lerp(a[key], b[key], k);
  return out;
}

// مدى ظهور فصل i (0..1) حسب تقدّم التمرير
function chapterAct(i, p) {
  const c = CH_CENTERS[i];
  return smooth(c - DWELL - 0.03, c - DWELL + 0.005, p) * (1 - smooth(c + DWELL - 0.005, c + DWELL + 0.03, p));
}

// ======================================================================
// الشاشة والألواح (نص عربي مرسوم على Canvas)
// ======================================================================
const SW = 1024;
const SH = 640;
const ROW0 = 136;
const ROW_STEP = 80;
const ROW_H = 62;

function wrap(g, text, max, maxLines = 3) {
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
  return lines.slice(0, maxLines);
}

function drawScreen(canvas, sel) {
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, SW, SH);
  g.beginPath();
  g.roundRect(8, 8, SW - 16, SH - 16, 28);
  g.fillStyle = 'rgba(6,18,46,0.62)';
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(110,170,255,0.85)';
  g.stroke();
  // زوايا مضيئة
  g.strokeStyle = BLUE_2;
  g.lineWidth = 6;
  for (const [x, y, dx, dy] of [[22, 22, 1, 1], [SW - 22, 22, -1, 1], [22, SH - 22, 1, -1], [SW - 22, SH - 22, -1, -1]]) {
    g.beginPath();
    g.moveTo(x, y + dy * 46);
    g.lineTo(x, y);
    g.lineTo(x + dx * 46, y);
    g.stroke();
  }
  g.direction = 'rtl';
  g.textAlign = 'center';
  g.fillStyle = '#ffffff';
  g.font = `700 40px ${FONT}`;
  g.fillText('مساعد المكتب الذكي', SW / 2, 74);
  g.fillStyle = BLUE_2;
  g.font = `500 22px ${FONT}`;
  g.fillText('يعمل بإشراف المحامي واعتماده', SW / 2, 106);

  ITEMS.forEach((it, i) => {
    const y = ROW0 + i * ROW_STEP;
    const x = 212;
    const w = 600;
    g.beginPath();
    g.roundRect(x, y, w, ROW_H, 16);
    if (i === sel) {
      const gr = g.createLinearGradient(x, 0, x + w, 0);
      gr.addColorStop(0, 'rgba(37,99,235,0.95)');
      gr.addColorStop(1, 'rgba(96,165,250,0.95)');
      g.fillStyle = gr;
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#dbeafe';
      g.stroke();
    } else {
      g.fillStyle = 'rgba(255,255,255,0.06)';
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = 'rgba(120,170,255,0.38)';
      g.stroke();
    }
    g.fillStyle = i === sel ? '#ffffff' : '#cfe0ff';
    g.font = `${i === sel ? 700 : 600} 31px ${FONT}`;
    g.fillText(it.name, SW / 2, y + 42);
  });
}

const PW = 820;
const PH = 1000;
function drawPanel(i) {
  const it = ITEMS[i];
  const c = document.createElement('canvas');
  c.width = PW;
  c.height = PH;
  const g = c.getContext('2d');
  g.beginPath();
  g.roundRect(8, 8, PW - 16, PH - 16, 36);
  const bg = g.createLinearGradient(0, 0, 0, PH);
  bg.addColorStop(0, 'rgba(10,28,70,0.86)');
  bg.addColorStop(1, 'rgba(3,8,22,0.9)');
  g.fillStyle = bg;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(110,170,255,0.8)';
  g.stroke();
  g.fillStyle = BLUE;
  g.fillRect(60, 8, PW - 120, 6);

  g.direction = 'rtl';
  g.textAlign = 'right';
  const R = PW - 60;
  g.fillStyle = BLUE_2;
  g.font = `600 26px ${FONT}`;
  g.fillText('يديره المحامي', R, 84);
  g.direction = 'ltr';
  g.textAlign = 'left';
  g.fillStyle = 'rgba(124,180,255,0.7)';
  g.fillText(`${String(i + 1).padStart(2, '0')} / 06`, 60, 84);

  g.direction = 'rtl';
  g.textAlign = 'right';
  g.fillStyle = '#ffffff';
  g.font = `700 62px ${FONT}`;
  g.fillText(it.name, R, 176);
  g.fillStyle = '#b9cbef';
  g.font = `500 30px ${FONT}`;
  wrap(g, it.desc, PW - 120, 2).forEach((ln, k) => g.fillText(ln, R, 236 + k * 46));

  it.bullets.forEach((b, k) => {
    const y = 366 + k * 70;
    g.fillStyle = BLUE;
    g.beginPath();
    g.arc(R - 10, y - 10, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#e6eeff';
    g.font = `600 31px ${FONT}`;
    g.fillText(b, R - 34, y);
  });

  g.fillStyle = 'rgba(110,170,255,0.35)';
  g.fillRect(60, 600, PW - 120, 2);
  g.textAlign = 'center';
  g.fillStyle = BLUE_2;
  g.font = `700 190px ${FONT}`;
  g.direction = 'ltr';
  g.fillText('0', PW / 2, 820);
  g.direction = 'rtl';
  g.fillStyle = '#ffffff';
  g.font = `700 38px ${FONT}`;
  g.fillText(it.zero, PW / 2, 900);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ======================================================================
// الشيدرات
// ======================================================================
const SCREEN_VS = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }
`;
const SCREEN_FS = /* glsl */ `
  uniform sampler2D map;
  uniform float uTime;
  uniform float uBoot;
  uniform float uOpacity;
  varying vec2 vUv;
  float hash(float n) { return fract(sin(n) * 43758.5453); }
  void main() {
    vec4 tex = texture2D(map, vUv);
    // تشغيل الشاشة: مسح من الأسفل للأعلى مع خط ضوء
    float reveal = step(vUv.y, uBoot * 1.1);
    float edgeLine = smoothstep(0.03, 0., abs(vUv.y - uBoot * 1.1)) * step(uBoot, .99);
    float scan = .82 + .18 * sin(vUv.y * 520. + uTime * 5.);
    float flick = .94 + .06 * hash(floor(uTime * 24.));
    vec3 col = tex.rgb * scan * flick + vec3(.15, .4, 1.) * .05;
    col += vec3(.5, .75, 1.) * edgeLine;
    float a = (tex.a * .95 + .05) * reveal + edgeLine;
    gl_FragColor = vec4(col, clamp(a, 0., 1.) * uOpacity);
  }
`;
const FLOOR_VS = /* glsl */ `
  varying vec3 vPos;
  void main() { vPos = (modelMatrix * vec4(position, 1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.); }
`;
const FLOOR_FS = /* glsl */ `
  uniform float uTime;
  uniform float uPulse;
  uniform float uLight;
  varying vec3 vPos;
  void main() {
    vec2 p = vPos.xz - vec2(0., .4);
    float r = length(p);
    float rr = r * 1.6;
    float ring = 1. - min(abs(fract(rr - .5) - .5) / fwidth(rr), 1.);
    float a = atan(p.y, p.x) / 6.28318 * 36.;
    float spoke = (1. - min(abs(fract(a - .5) - .5) / fwidth(a), 1.)) * smoothstep(.6, 1.6, r);
    float wave = smoothstep(.18, 0., abs(r - mod(uTime * .9, 8.)));
    float core = exp(-r * r * 1.6);
    vec3 navy = vec3(.06, .16, .42);
    vec3 blue = vec3(.25, .55, 1.);
    vec3 col = navy * (ring * .9 + spoke * .35) + blue * (wave * .5 + core * .45 + uPulse * smoothstep(.25, 0., abs(r - 1.4 - uPulse * 3.)) );
    float fade = smoothstep(7.5, 1.5, r);
    gl_FragColor = vec4(col * uLight, fade * uLight * (ring * .8 + spoke * .3 + wave * .6 + core * .7 + .02));
  }
`;
const DUST_VS = /* glsl */ `
  attribute float aRand;
  uniform float uTime;
  uniform float uPR;
  uniform float uLight;
  varying float vA;
  void main() {
    vec3 p = position;
    p.y = mod(p.y + uTime * (.08 + aRand * .18), 6.);
    p.x += sin(uTime * .3 + aRand * 20.) * .15;
    vec4 mv = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min((1.5 + aRand * 2.5) * uPR * (5. / max(.2, -mv.z)), 9. * uPR);
    vA = uLight * (.25 + aRand * .6) * smoothstep(0., .6, p.y) * smoothstep(6., 4.5, p.y);
  }
`;
const DUST_FS = /* glsl */ `
  varying float vA;
  void main() {
    float r = length(gl_PointCoord - .5);
    if (r > .5) discard;
    gl_FragColor = vec4(.55, .75, 1., smoothstep(.5, 0., r) * vA);
  }
`;

// ======================================================================
// المحامي: ثوب، بشت، غترة وعقال، حقيبة
// ======================================================================
function lathe(points, segs = 48, phiStart = 0, phiLength = Math.PI * 2) {
  return new LatheGeometry(points.map(([r, y]) => new Vector2(r, y)), segs, phiStart, phiLength);
}

function buildLawyer() {
  const man = new Group();
  const white = new MeshStandardMaterial({ color: 0xeef1f6, roughness: 0.88, metalness: 0 });
  const cloth = new MeshStandardMaterial({ color: 0xf6f7fa, roughness: 0.92, side: DoubleSide });
  const bishtMat = new MeshStandardMaterial({ color: 0x0b1222, roughness: 0.78, metalness: 0.05, side: DoubleSide });
  const gold = new MeshStandardMaterial({ color: 0xc9a45c, roughness: 0.35, metalness: 0.8, emissive: 0x3a2a08, emissiveIntensity: 0.4 });
  const skin = new MeshStandardMaterial({ color: 0xb98a66, roughness: 0.7 });
  const dark = new MeshStandardMaterial({ color: 0x15110e, roughness: 0.8 });
  const black = new MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.5, metalness: 0.2 });
  const leather = new MeshStandardMaterial({ color: 0x101420, roughness: 0.45, metalness: 0.25 });

  // الثوب
  const thobe = new Mesh(
    lathe([[0, 0.0], [0.2, 0.0], [0.255, 0.04], [0.25, 0.4], [0.235, 0.8], [0.22, 1.05], [0.215, 1.2], [0.21, 1.32], [0.19, 1.42], [0.12, 1.49], [0.06, 1.52], [0, 1.53]]),
    white,
  );
  thobe.scale.z = 0.72;
  man.add(thobe);
  // ياقة الثوب
  const collar = new Mesh(new CylinderGeometry(0.058, 0.062, 0.05, 24, 1, true), white);
  collar.position.y = 1.54;
  man.add(collar);

  // البشت (مفتوح من الأمام) وحاشيته الذهبية
  const PH0 = 0.5;
  const bishtProfile = [[0.27, 0.1], [0.29, 0.4], [0.28, 0.8], [0.265, 1.1], [0.25, 1.3], [0.235, 1.42], [0.17, 1.5], [0.1, 1.53]];
  const bisht = new Mesh(lathe(bishtProfile, 56, PH0, Math.PI * 2 - PH0 * 2), bishtMat);
  bisht.scale.z = 0.76;
  man.add(bisht);
  for (const phi of [PH0, Math.PI * 2 - PH0]) {
    const pts = bishtProfile.map(([r, y]) => new Vector3(Math.sin(phi) * r * 1.01, y, Math.cos(phi) * r * 0.76 * 1.01));
    man.add(new Mesh(new TubeGeometry(new CatmullRomCurve3(pts), 48, 0.011, 6), gold));
  }
  // حاشية أسفل البشت
  const hem = new Mesh(new TorusGeometry(0.27, 0.008, 6, 64, Math.PI * 2 - PH0 * 2), gold);
  hem.rotation.x = Math.PI / 2;
  hem.rotation.z = -(Math.PI / 2 - PH0);
  hem.scale.y = 0.76;
  hem.position.y = 0.1;
  man.add(hem);

  // الحذاء
  for (const x of [-0.08, 0.08]) {
    const shoe = new Mesh(new SphereGeometry(0.06, 16, 10), black);
    shoe.scale.set(0.8, 0.45, 1.5);
    shoe.position.set(x, 0.02, 0.17);
    man.add(shoe);
  }

  // الرقبة والرأس
  const neck = new Mesh(new CylinderGeometry(0.048, 0.052, 0.12, 16), skin);
  neck.position.y = 1.58;
  man.add(neck);
  const head = new Group();
  head.position.set(0, 1.7, 0.01);
  man.add(head);
  const face = new Mesh(new SphereGeometry(0.105, 32, 24), skin);
  face.scale.set(0.9, 1.1, 0.98);
  head.add(face);
  const beard = new Mesh(new SphereGeometry(0.098, 24, 16, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55), dark);
  beard.scale.set(0.92, 1.02, 1.0);
  beard.position.set(0, -0.012, 0.008);
  head.add(beard);
  const moustache = new Mesh(new BoxGeometry(0.06, 0.012, 0.02), dark);
  moustache.position.set(0, -0.03, 0.094);
  head.add(moustache);
  for (const x of [-0.033, 0.033]) {
    const eye = new Mesh(new SphereGeometry(0.011, 10, 8), dark);
    eye.position.set(x, 0.018, 0.092);
    head.add(eye);
    const brow = new Mesh(new BoxGeometry(0.03, 0.006, 0.01), dark);
    brow.position.set(x, 0.04, 0.094);
    brow.rotation.z = x > 0 ? -0.12 : 0.12;
    head.add(brow);
  }
  const nose = new Mesh(new ConeGeometry(0.014, 0.04, 10), skin);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, -0.002, 0.108);
  head.add(nose);

  // الغترة: غطاء الرأس وتنسدل على الكتفين، مفتوحة للوجه
  const cap = new Mesh(new SphereGeometry(0.12, 32, 20, 0, Math.PI * 2, 0, Math.PI * 0.56), cloth);
  cap.scale.set(1, 1.1, 1.06);
  cap.position.y = 0.006;
  head.add(cap);
  const drape = new Mesh(lathe([[0.12, 0.03], [0.128, -0.04], [0.148, -0.11], [0.19, -0.18], [0.235, -0.25], [0.25, -0.3]], 48, 0.78, Math.PI * 2 - 1.56), cloth);
  drape.scale.z = 0.92;
  head.add(drape);
  // العقال: حلقتان سوداوان
  for (const [y, rad] of [[0.085, 0.098], [0.062, 0.104]]) {
    const agal = new Mesh(new TorusGeometry(rad, 0.012, 10, 40), black);
    agal.rotation.x = Math.PI / 2 - 0.14;
    agal.position.set(0, y, -0.006);
    head.add(agal);
  }

  // الذراع الأيمن (يشير إلى الشاشة): مجموعة عند الكتف تمتد على +Z ليصوّبها lookAt
  function arm() {
    const g = new Group();
    const sleeve = new Mesh(new CylinderGeometry(0.05, 0.062, 0.58, 16), white);
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.z = 0.29;
    g.add(sleeve);
    const hand = new Mesh(new SphereGeometry(0.045, 16, 12), skin);
    hand.scale.set(0.85, 0.7, 1.15);
    hand.position.z = 0.62;
    g.add(hand);
    return { g, hand };
  }
  const right = arm();
  right.g.position.set(-0.225, 1.4, 0.0);
  const finger = new Mesh(new CylinderGeometry(0.011, 0.012, 0.09, 8), skin);
  finger.rotation.x = Math.PI / 2;
  finger.position.z = 0.69;
  right.g.add(finger);
  const fingertip = new Object3D();
  fingertip.position.z = 0.74;
  right.g.add(fingertip);
  man.add(right.g);

  // الذراع الأيسر يمسك الحقيبة
  const left = arm();
  left.g.position.set(0.225, 1.4, 0.0);
  man.add(left.g);
  left.g.lookAt(new Vector3(0.34, 0.75, 0.12));
  man.updateMatrixWorld(true);
  const handPos = new Vector3();
  left.hand.getWorldPosition(handPos);

  const bag = new Group();
  const body = new Mesh(new BoxGeometry(0.4, 0.28, 0.1), leather);
  bag.add(body);
  const flap = new Mesh(new BoxGeometry(0.402, 0.1, 0.102), new MeshStandardMaterial({ color: 0x161b2a, roughness: 0.4, metalness: 0.3 }));
  flap.position.y = 0.09;
  bag.add(flap);
  for (const x of [-0.11, 0.11]) {
    const clasp = new Mesh(new BoxGeometry(0.035, 0.03, 0.012), gold);
    clasp.position.set(x, 0.045, 0.055);
    bag.add(clasp);
  }
  const handle = new Mesh(new TorusGeometry(0.05, 0.01, 8, 20, Math.PI), black);
  handle.position.y = 0.14;
  bag.add(handle);
  bag.position.set(handPos.x + 0.02, handPos.y - 0.2, handPos.z);
  bag.rotation.y = Math.PI / 2 - 0.25;
  man.add(bag);

  return { man, head, rightArm: right.g, fingertip };
}

// ======================================================================
// التشغيل
// ======================================================================
async function start() {
  const stage = $('#stage');
  const ui = {
    bar: $('#bar'),
    intro: $('#intro'),
    hint: $('#hint'),
    statement: $('#statement'),
    caption: $('#caption'),
    capNum: $('#cap-num'),
    capName: $('#cap-name'),
    capZero: $('#cap-zero'),
    chips: [...document.querySelectorAll('.chip')],
    nav: $('#nav'),
    finale: $('#finale'),
    replay: $('#replay'),
  };
  if (!webglOk()) {
    document.body.classList.add('no-webgl');
    return;
  }
  if (reduced) document.body.classList.add('reduced');
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  if (!reduced) scrollTo(0, 0);
  try {
    await Promise.all([document.fonts.load(`700 40px ${FONT}`), document.fonts.load(`600 30px ${FONT}`), document.fonts.load(`500 26px ${FONT}`)]);
  } catch {
    /* الخط الاحتياطي */
  }

  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setClearColor(0x020409, 1);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  stage.appendChild(renderer.domElement);
  const scene = new Scene();
  scene.fog = new FogExp2(0x020409, 0.055);
  const camera = new PerspectiveCamera(42, 1, 0.05, 120);
  const pr = renderer.getPixelRatio();

  // الإضاءة: باردة زرقاء مع ضوء أبيض رئيسي
  const amb = new AmbientLight(0x1a2a55, 0.6);
  const hemi = new HemisphereLight(0x3a5fb0, 0x000000, 0.7);
  const key = new DirectionalLight(0xdfe8ff, 1.6);
  key.position.set(2.5, 5, 4);
  const rimA = new PointLight(0x3b82f6, 14, 9, 1.6);
  rimA.position.set(-2.2, 2.6, -2.2);
  const rimB = new PointLight(0x1d4ed8, 10, 9, 1.6);
  rimB.position.set(2.4, 1.8, -1.8);
  const screenLight = new PointLight(0x60a5fa, 6, 4, 1.4);
  screenLight.position.set(0, 1.45, 0.75);
  scene.add(amb, hemi, key, rimA, rimB, screenLight);
  const lights = [
    [amb, 0.6],
    [hemi, 0.7],
    [key, 1.6],
    [rimA, 14],
    [rimB, 10],
  ];

  // الأرضية والظل
  const floorMat = new ShaderMaterial({
    vertexShader: FLOOR_VS,
    fragmentShader: FLOOR_FS,
    uniforms: { uTime: { value: 0 }, uPulse: { value: 0 }, uLight: { value: 0 } },
    transparent: true,
    depthWrite: false,
  });
  const floor = new Mesh(new CircleGeometry(8, 96), floorMat);
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);
  const shadow = new Mesh(
    new CircleGeometry(0.55, 40),
    new ShaderMaterial({
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `varying vec2 vUv; void main(){ float d = length(vUv - .5) * 2.; gl_FragColor = vec4(0.,0.,0., smoothstep(1., .1, d) * .75); }`,
      transparent: true,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  scene.add(shadow);

  // غبار ضوئي يصعد
  const DUST = innerWidth < 700 ? 900 : 1600;
  const dPos = new Float32Array(DUST * 3);
  const dRand = new Float32Array(DUST);
  for (let n = 0; n < DUST; n++) {
    const a = Math.random() * Math.PI * 2;
    const r = 1 + Math.random() * 7;
    dPos[n * 3] = Math.cos(a) * r;
    dPos[n * 3 + 1] = Math.random() * 6;
    dPos[n * 3 + 2] = Math.sin(a) * r;
    dRand[n] = Math.random();
  }
  const dGeo = new BufferGeometry();
  dGeo.setAttribute('position', new BufferAttribute(dPos, 3));
  dGeo.setAttribute('aRand', new BufferAttribute(dRand, 1));
  const dMat = new ShaderMaterial({
    vertexShader: DUST_VS,
    fragmentShader: DUST_FS,
    uniforms: { uTime: { value: 0 }, uPR: { value: pr }, uLight: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const dust = new Points(dGeo, dMat);
  dust.frustumCulled = false;
  scene.add(dust);

  // المحامي
  const { man, head, rightArm, fingertip } = buildLawyer();
  scene.add(man);

  // الشاشة: لوحان متقابلان يشتركان في نفس الرسم، فتُقرأ من الأمام ومن خلف المحامي
  const screen = new Group();
  screen.position.set(0, 1.42, 1.0);
  scene.add(screen);
  const sCanvas = document.createElement('canvas');
  sCanvas.width = SW;
  sCanvas.height = SH;
  drawScreen(sCanvas, -1);
  const sTex = new CanvasTexture(sCanvas);
  sTex.anisotropy = 4;
  const sMat = new ShaderMaterial({
    vertexShader: SCREEN_VS,
    fragmentShader: SCREEN_FS,
    uniforms: { map: { value: sTex }, uTime: { value: 0 }, uBoot: { value: 0 }, uOpacity: { value: 1 } },
    transparent: true,
    depthWrite: false,
  });
  const SWW = 1.5;
  const SHH = SWW * (SH / SW);
  const sGeo = new PlaneGeometry(SWW, SHH);
  const toLawyer = new Mesh(sGeo, sMat);
  toLawyer.rotation.y = Math.PI;
  const toViewer = new Mesh(sGeo, sMat);
  screen.add(toLawyer, toViewer);
  // إطار ضوئي رفيع حول الشاشة
  const screenFrame = new Mesh(new PlaneGeometry(SWW + 0.05, SHH + 0.05), new MeshBasicMaterial({ color: 0x1e3a8a, transparent: true, opacity: 0.18, side: DoubleSide, depthWrite: false, blending: AdditiveBlending }));
  screenFrame.position.z = -0.002;
  screen.add(screenFrame);

  // نواة الذكاء الاصطناعي فوق الشاشة
  const core = new Group();
  core.position.set(0, 2.32, 1.0);
  scene.add(core);
  const coreMat = new MeshBasicMaterial({ color: 0x60a5fa, wireframe: true, transparent: true, opacity: 0.85, blending: AdditiveBlending, depthWrite: false });
  const ico = new Mesh(new IcosahedronGeometry(0.14, 1), coreMat);
  const glow = new Mesh(new SphereGeometry(0.075, 20, 14), new MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.9, blending: AdditiveBlending, depthWrite: false }));
  const ringMat = new MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.7, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const ring1 = new Mesh(new TorusGeometry(0.24, 0.005, 8, 80), ringMat);
  const ring2 = new Mesh(new TorusGeometry(0.3, 0.004, 8, 80), ringMat);
  core.add(ico, glow, ring1, ring2);

  // شعاع الاختيار من إصبع المحامي إلى البند، وحلقة عند البند
  const beamGeo = new BufferGeometry().setFromPoints([new Vector3(), new Vector3()]);
  const beamMat = new LineBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false });
  const beam = new Line(beamGeo, beamMat);
  beam.frustumCulled = false;
  scene.add(beam);
  const tapMat = new MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const tap = new Mesh(new RingGeometry(0.03, 0.045, 32), tapMat);
  scene.add(tap);

  // حلقة الختام حول المحامي
  const haloMat = new MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const halo = new Mesh(new RingGeometry(1.2, 1.26, 96), haloMat);
  halo.rotation.x = -Math.PI / 2;
  halo.position.set(0, 0.02, 0.4);
  scene.add(halo);

  // اللوحة الشفافة الشارحة بجانب الشاشة (تواجه الكاميرا دائمًا)
  const panelTex = ITEMS.map((_, i) => drawPanel(i));
  const PWW = 1.0;
  const panelMat = new MeshBasicMaterial({ map: panelTex[0], transparent: true, opacity: 0, depthWrite: false, depthTest: false });
  const panel = new Mesh(new PlaneGeometry(PWW, PWW * (PH / PW)), panelMat);
  panel.renderOrder = 10;
  scene.add(panel);
  let panelIdx = 0;
  let panelVis = 0;

  // مواضع البنود على الشاشة (لتصويب اليد والنقر)
  const itemLocal = ITEMS.map((_, i) => {
    const v = 1 - (ROW0 + i * ROW_STEP + ROW_H / 2) / SH;
    return new Vector3(0, (v - 0.5) * SHH, 0);
  });
  const itemWorld = (i) => screen.localToWorld(itemLocal[i].clone());

  function resize() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.8 ? 52 : 42;
    camera.updateProjectionMatrix();
  }
  resize();
  addEventListener('resize', resize);

  // ---------- التمرير (GSAP + ScrollTrigger) ----------
  const st = { p: 0 };
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'none' } });
  tl.to(st, { p: 1, duration: 1 });
  if (reduced) st.p = 1;
  else {
    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.create({
      trigger: '#scroll',
      start: 'top top',
      end: 'bottom bottom',
      scrub: 1.2,
      animation: tl,
      onUpdate: (s) => ui.bar && (ui.bar.style.transform = `scaleX(${s.progress.toFixed(4)})`),
    });
  }

  // الانتقال إلى بند معيّن (من شرائح الأسفل أو بالنقر على الشاشة)
  function goTo(i) {
    const max = document.documentElement.scrollHeight - innerHeight;
    window.scrollTo({ top: CH_CENTERS[i] * max, behavior: 'smooth' });
  }
  ui.chips.forEach((c, i) => c.addEventListener('click', () => goTo(i)));
  const ray = new Raycaster();
  const ndc = new Vector2();
  renderer.domElement.addEventListener('pointerdown', (e) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects([toViewer, toLawyer])[0];
    if (!hit || !hit.uv) return;
    const y = (1 - hit.uv.y) * SH;
    const i = Math.floor((y - ROW0 + (ROW_STEP - ROW_H) / 2) / ROW_STEP);
    if (i >= 0 && i < ITEMS.length) goTo(i);
  });
  ui.replay?.addEventListener('click', () => scrollTo({ top: 0, behavior: 'auto' }));

  // ---------- حلقة الرسم ----------
  const center = new Vector3(0, 0, 0.5);
  const camTarget = new Vector3();
  const tmpQ = new Quaternion();
  const aimer = new Object3D();
  rightArm.parent.add(aimer);
  aimer.position.copy(rightArm.position);
  const restAim = new Vector3(-0.42, 0.85, 0.3);
  const headAim = new Vector3(0, 1.5, 2);
  const headLook = new Vector3(0, 1.5, 2);
  const camRight = new Vector3();
  const camUp = new Vector3();
  const camFwd = new Vector3();
  const tip = new Vector3();
  let screenSel = -1;
  let lastCap = -2;
  const t0 = performance.now();
  let tPrev = 0;

  function frame() {
    const t = (performance.now() - t0) / 1000;
    const dt = Math.min(0.1, t - tPrev);
    tPrev = t;
    const p = st.p;
    const narrow = camera.aspect < 0.9;

    // الظهور الأول: الإضاءة ثم تشغيل الشاشة
    const light = reduced ? 1 : smooth(0.2, 2.2, t);
    lights.forEach(([l, v]) => (l.intensity = v * light));
    floorMat.uniforms.uLight.value = light;
    dMat.uniforms.uLight.value = light;
    const boot = reduced ? 1 : smooth(1.4, 2.8, t);
    sMat.uniforms.uBoot.value = boot;
    sMat.uniforms.uTime.value = t;
    floorMat.uniforms.uTime.value = t;
    dMat.uniforms.uTime.value = t;
    core.scale.setScalar(0.001 + smooth(2.2, 3.2, t));
    ico.rotation.set(t * 0.4, t * 0.6, 0);
    ring1.rotation.set(Math.PI / 2 + Math.sin(t * 0.7) * 0.4, t * 0.9, 0);
    ring2.rotation.set(Math.PI / 2 + Math.cos(t * 0.5) * 0.5, -t * 0.7, 0.3);
    glow.scale.setScalar(1 + Math.sin(t * 3) * 0.12);

    // البند النشط
    let active = -1;
    let act = 0;
    for (let i = 0; i < ITEMS.length; i++) {
      const a = chapterAct(i, p);
      if (a > act) {
        act = a;
        active = i;
      }
    }
    const sel = act > 0.35 ? active : -1;
    if (sel !== screenSel) {
      screenSel = sel;
      drawScreen(sCanvas, sel);
      sTex.needsUpdate = true;
    }

    // الكاميرا
    const s = shotAt(p);
    const rMul = narrow ? 1.45 : 1;
    const th = MathUtils.degToRad(s.th);
    camera.position.set(center.x + Math.sin(th) * s.r * rMul, s.y + (narrow ? 0.25 : 0), center.z + Math.cos(th) * s.r * rMul);
    camTarget.set(0, s.ty, s.tz);
    // انزياح الهدف نحو اللوحة الشارحة حتى تظهر مع الشاشة
    camera.matrixWorld.extractBasis(camRight, camUp, camFwd);
    if (!narrow) camTarget.addScaledVector(camRight, -0.55 * act);
    else camTarget.addScaledVector(camUp, 0.35 * act);
    camera.lookAt(camTarget);
    camera.updateMatrixWorld();
    camera.matrixWorld.extractBasis(camRight, camUp, camFwd);

    // يد المحامي تصوّب نحو البند، والرأس يتبعها
    const aimAt = active >= 0 && act > 0.15 ? itemWorld(active) : restAim;
    aimer.lookAt(man.localToWorld(aimAt.clone()));
    tmpQ.copy(aimer.quaternion);
    rightArm.quaternion.slerp(tmpQ, 0.08);
    headAim.copy(active >= 0 && act > 0.15 ? itemWorld(active) : new Vector3(0, 1.55, 2.2));
    headLook.lerp(headAim, 0.05);
    head.lookAt(headLook);

    // الشعاع والحلقة عند البند
    fingertip.getWorldPosition(tip);
    if (active >= 0) {
      const target = itemWorld(active);
      const pos = beamGeo.attributes.position;
      pos.setXYZ(0, tip.x, tip.y, tip.z);
      pos.setXYZ(1, target.x, target.y, target.z);
      pos.needsUpdate = true;
      const pulse = 0.55 + 0.45 * Math.sin(t * 6);
      beamMat.opacity = act * 0.8 * pulse;
      tap.position.copy(target);
      tap.quaternion.copy(camera.quaternion);
      const k = (t * 1.2) % 1;
      tap.scale.setScalar(1 + k * 3);
      tapMat.opacity = act * (1 - k);
      screenLight.intensity = (6 + act * 6) * light;
    } else {
      beamMat.opacity = 0;
      tapMat.opacity = 0;
      screenLight.intensity = 6 * light;
    }

    // اللوحة الشارحة
    const pTarget = active === panelIdx ? act : 0;
    panelVis += (pTarget - panelVis) * Math.min(1, dt * 7);
    if (active >= 0 && active !== panelIdx && panelVis < 0.04) {
      panelIdx = active;
      panelMat.map = panelTex[active];
      panelMat.needsUpdate = true;
    }
    const pAct = panelVis;
    panelMat.opacity = pAct;
    // اللوحة مثبّتة في مجال رؤية الكاميرا لتبقى مقروءة من كل زاوية
    const PD = 3.2;
    const viewH = 2 * PD * Math.tan((camera.fov * Math.PI) / 360);
    const viewW = viewH * camera.aspect;
    const pH0 = PWW * (PH / PW);
    const ps = narrow ? Math.min((viewW * 0.62) / PWW, (viewH * 0.34) / pH0) : Math.min((viewH * 0.66) / pH0, (viewW * 0.3) / PWW);
    const pw = PWW * ps, ph = pH0 * ps;
    const base = camera.position.clone().addScaledVector(camFwd, -PD);
    if (!narrow) {
      base.addScaledVector(camRight, -(viewW / 2 - pw / 2 - viewW * 0.05));
      base.addScaledVector(camUp, viewH * 0.04);
    } else {
      base.addScaledVector(camUp, viewH / 2 - ph / 2 - viewH * 0.09);
    }
    panel.position.copy(base).addScaledVector(camRight, -(1 - pAct) * 0.25);
    panel.quaternion.copy(camera.quaternion);
    panel.scale.setScalar(ps * (0.94 + 0.06 * pAct));
    panel.visible = pAct > 0.01;

    // الختام
    const fin = smooth(0.9, 0.96, p);
    haloMat.opacity = fin * (0.55 + 0.25 * Math.sin(t * 2));
    halo.scale.setScalar(1 + fin * 0.6 + Math.sin(t * 1.5) * 0.03);
    floorMat.uniforms.uPulse.value = fin;

    // واجهة HTML
    const introA = reduced ? 0 : smooth(2.6, 3.4, t) * (1 - smooth(0.0, 0.035, p));
    ui.intro.style.opacity = introA.toFixed(3);
    ui.hint.style.opacity = (reduced ? 0 : smooth(3.4, 4.2, t) * (1 - smooth(0, 0.02, p))).toFixed(3);
    ui.statement.style.opacity = (smooth(0.045, 0.07, p) * (1 - smooth(0.1, 0.12, p))).toFixed(3);
    ui.caption.style.opacity = act.toFixed(3);
    if (active !== lastCap && active >= 0) {
      lastCap = active;
      ui.capNum.textContent = `${String(active + 1).padStart(2, '0')} / 06`;
      ui.capName.textContent = ITEMS[active].name;
      ui.capZero.textContent = ITEMS[active].zero;
      const ch = ui.chips[active];
      if (ch && ui.nav.scrollWidth > ui.nav.clientWidth) {
        const nr = ui.nav.getBoundingClientRect(), cr = ch.getBoundingClientRect();
        ui.nav.scrollBy({ left: cr.left + cr.width / 2 - (nr.left + nr.width / 2), behavior: 'smooth' });
      }
    }
    ui.chips.forEach((c, i) => c.classList.toggle('on', i === sel));
    ui.nav.style.opacity = (reduced ? 1 : smooth(0.1, 0.13, p) * (1 - smooth(0.88, 0.91, p))).toFixed(3);
    ui.nav.inert = !(p > 0.1 && p < 0.9);
    const finA = reduced ? 1 : smooth(0.93, 0.975, p);
    ui.finale.style.opacity = finA.toFixed(3);
    ui.finale.classList.toggle('on', finA > 0.5);

    renderer.render(scene, camera);
  }
  gsap.ticker.add(frame);
}

start().catch((e) => {
  console.error(e);
  document.body.classList.add('no-webgl');
});
