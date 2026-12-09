// =====================================================================
// المسرح ثلاثي الأبعاد: القاعة الدائرية، الشعار العائم، المحطات الخمس،
// الشاشات الشفافة، المقدّمان، المكتب الرقمي، أعمدة الباقات، ومسار الكاميرا.
// =====================================================================
import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CONFIG } from './config.js';
import { CONTENT, PRICING } from './content.js';
import { CH } from './chapters.js';
import { ICONS } from './icons.js';
import * as SC from './screens.js';
import { digits, pad2 } from './render.js';
import { createFurniture } from './furniture.js';

const DEG = Math.PI / 180;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

const COL = {
  gold: new THREE.Color(CONFIG.colors.gold2),
  gold3: new THREE.Color(CONFIG.colors.gold3),
  holo: new THREE.Color(CONFIG.colors.holo),
  navy: new THREE.Color(CONFIG.colors.navy2),
  bg: new THREE.Color(CONFIG.colors.bg),
};

// إطار محلي لكل محطة: x يمين الكاميرا، y أعلى، z نحو الكاميرا (نحو مركز القاعة)
function stationFrame(angleDeg, R) {
  const a = angleDeg * DEG;
  const f = V(Math.sin(a), 0, Math.cos(a));
  const r = V(-Math.cos(a), 0, Math.sin(a));
  const c = f.clone().multiplyScalar(R);
  return {
    a,
    f,
    r,
    c,
    local(x, y, z) {
      return c.clone().addScaledVector(r, x).add(V(0, y, 0)).addScaledVector(f, -z);
    },
    yaw: a + Math.PI, // اتجاه يواجه مركز القاعة
  };
}

const ST = CONFIG.stations.angles.map((a) => stationFrame(a, CONFIG.stations.radius));

// ---------------------------------------------------------------------
// الشيدرات
// ---------------------------------------------------------------------
const TAIL = `
#include <tonemapping_fragment>
#include <colorspace_fragment>`;

const VS_UV = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;

// الشاشة الزجاجية: إقلاع بمسح من الأسفل، خطوط مسح خافتة، وميض، توهج حواف
const FS_SCREEN = `
uniform sampler2D map; uniform float uBoot, uTime, uOpacity, uMirror;
varying vec2 vUv;
void main(){
  vec4 t = texture2D(map, vUv);
  float front = uBoot * 1.08;
  float vis = 1.0 - smoothstep(front - 0.05, front, vUv.y);
  float edge = exp(-abs(vUv.y - front) * 70.0) * step(uBoot, 0.995) * step(0.001, uBoot);
  float scan = 0.965 + 0.035 * sin(vUv.y * 720.0 + uTime * 2.5);
  float flick = 0.975 + 0.025 * sin(uTime * 31.0) * sin(uTime * 7.3);
  vec3 glass = vec3(0.012, 0.03, 0.075);
  vec2 d = min(vUv, 1.0 - vUv);
  float rim = exp(-min(d.x * 1.6, d.y) * 55.0);
  vec3 col = glass + t.rgb * t.a * scan * flick;
  col += vec3(0.79, 0.64, 0.36) * rim * 0.35;
  col += vec3(0.48, 0.71, 1.0) * edge * 1.2;
  float a = (0.58 * (1.0 - t.a) + t.a) * vis + edge * 0.6 + rim * 0.2 * vis;
  if (uMirror > 0.5) a *= 0.16 * (1.0 - smoothstep(0.0, 0.55, vUv.y));
  gl_FragColor = vec4(col, clamp(a, 0.0, 1.0) * uOpacity);
  ${TAIL}
}`;

// المقدّم: صورة مفرغة + إضاءة حافة زرقاء من جهة الشاشة (من حواف قناة الشفافية) + تدرج لوني
const FS_PRESENTER = `
uniform sampler2D map; uniform vec2 uTexel; uniform float uOpacity, uHolo, uTime, uMirror, uReveal, uBack;
uniform vec3 uRim;
varying vec2 vUv;
void main(){
  vec4 t = texture2D(map, vUv);
  float aL = texture2D(map, vUv - vec2(uTexel.x * 9.0, 0.0)).a;
  float aL2 = texture2D(map, vUv - vec2(uTexel.x * 4.0, -uTexel.y * 3.0)).a;
  float rim = clamp(t.a - min(aL, aL2), 0.0, 1.0);
  vec3 c = t.rgb;
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, c * vec3(0.9, 0.95, 1.06), 0.55);
  c = mix(c, vec3(l) * vec3(0.55, 0.65, 0.95), 0.06);
  c += uRim * rim * 0.85;
  float a = t.a;
  // المنظر الخلفي: البشت الأسود بحواف ذهبية، والشماغ على الرأس
  if (uBack > 0.001 && uHolo < 0.5) {
    float head = smoothstep(0.815, 0.85, vUv.y);
    float chk = max(step(0.86, fract(vUv.x * 64.0)), step(0.86, fract(vUv.y * 110.0)));
    vec3 shemagh = mix(vec3(0.93, 0.91, 0.88), vec3(0.62, 0.09, 0.11), chk * 0.85);
    shemagh *= 0.8 + 0.2 * smoothstep(0.82, 0.98, vUv.y);
    float fold = 0.5 + 0.5 * sin(vUv.x * 26.0 + sin(vUv.y * 5.0) * 1.6);
    vec3 bisht = vec3(0.018, 0.02, 0.028) * (0.85 + 0.3 * fold) + vec3(0.03, 0.035, 0.05) * smoothstep(0.3, 0.8, vUv.y);
    vec3 bk = mix(bisht, shemagh, head);
    bk += vec3(0.89, 0.70, 0.36) * rim * 0.8 * (1.0 - head);
    bk += uRim * rim * 0.22;
    c = mix(c, bk, uBack);
  }
  if (uHolo > 0.5) {
    float aN = (texture2D(map, vUv + vec2(uTexel.x * 5.0, 0.0)).a + texture2D(map, vUv - vec2(uTexel.x * 5.0, 0.0)).a
      + texture2D(map, vUv + vec2(0.0, uTexel.y * 5.0)).a + texture2D(map, vUv - vec2(0.0, uTexel.y * 5.0)).a) * 0.25;
    float e = clamp(t.a - aN, 0.0, 1.0) * 3.0;
    float scan = 0.6 + 0.4 * sin(vUv.y * 260.0 - uTime * 3.0);
    c = mix(vec3(0.48, 0.71, 1.0), vec3(0.89, 0.78, 0.53), smoothstep(0.2, 0.9, vUv.y)) * (0.16 + e * 1.6) * (0.75 + 0.25 * scan);
    a = t.a * (0.32 + e) * (0.8 + 0.2 * scan);
  }
  float reveal = smoothstep(uReveal - 0.08, uReveal, vUv.y);
  a *= 1.0 - reveal;
  c += vec3(0.89, 0.78, 0.53) * exp(-abs(vUv.y - uReveal) * 60.0) * step(uReveal, 0.99) * t.a;
  if (uMirror > 0.5) a *= 0.2 * (1.0 - smoothstep(0.0, 0.35, vUv.y));
  if (a * uOpacity < 0.004) discard;
  gl_FragColor = vec4(c, a * uOpacity);
  ${TAIL}
}`;

// مجسّم هولوغرامي شفاف مضيء بلا ملامح
const VS_HOLO = `
varying vec3 vN; varying vec3 vV; varying float vY;
void main(){
  vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y;
  vec4 mv = viewMatrix * w; vV = -mv.xyz; vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * mv;
}`;
const FS_HOLO = `
uniform float uOpacity, uTime, uHi; uniform vec3 uColor, uGold;
varying vec3 vN; varying vec3 vV; varying float vY;
void main(){
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
  float scan = 0.7 + 0.3 * sin(vY * 95.0 - uTime * 4.0);
  vec3 col = mix(uColor, uGold, uHi * 0.75) * (0.22 + fres * 1.6) * scan;
  float a = (0.1 + fres * 0.85) * uOpacity * (0.85 + 0.15 * scan) * (0.75 + uHi * 0.5);
  gl_FragColor = vec4(col, a);
  ${TAIL}
}`;

// الأرضية الرخامية الداكنة مع حلقات ذهبية متوهجة ومسار المشي
const VS_FLOOR = `varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;
const FS_FLOOR = `
uniform float uTime, uIgnite, uPath, uWalkR, uStR, uAll;
uniform vec2 uSt[5]; uniform float uStGlow[5];
varying vec3 vW;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=a*n(p); p*=2.03; a*=0.5; } return s; }
void main(){
  vec2 p = vW.xz; float r = length(p);
  float m = fbm(p * 0.28);
  float vein = 1.0 - smoothstep(0.0, 0.05, abs(sin(p.x * 0.45 + p.y * 0.3 + m * 6.0)));
  vec3 col = vec3(0.016, 0.03, 0.06) + vec3(0.02, 0.025, 0.04) * m + vec3(0.05, 0.045, 0.04) * vein * 0.5;
  float ign = smoothstep(r - 3.0, r, uIgnite * 34.0);
  vec3 gold = vec3(0.79, 0.62, 0.33);
  float ring = exp(-abs(r - uWalkR) * 16.0) * (0.45 + 0.9 * uPath);
  ring += exp(-abs(r - 2.3) * 22.0) * 0.5;
  ring += exp(-abs(r - (uStR + 2.7)) * 18.0) * 0.45;
  ring += exp(-abs(r - 18.0) * 10.0) * 0.2;
  float dash = step(0.5, fract(atan(p.x, p.y) * 30.0 / 6.2832 - uTime * 0.05));
  ring += exp(-abs(r - (uWalkR + 0.35)) * 30.0) * dash * 0.35 * uPath;
  float pads = 0.0;
  for (int i = 0; i < 5; i++) {
    float d = length(p - uSt[i]);
    float g = max(uStGlow[i], uAll);
    pads += exp(-abs(d - 1.9) * 18.0) * (0.25 + g) + exp(-abs(d - 2.4) * 30.0) * 0.25 * g;
    vec2 dir = normalize(uSt[i]); vec2 q = p - dir * dot(p, dir);
    float onSpoke = step(uWalkR, dot(p, dir)) * step(dot(p, dir), uStR - 2.0);
    pads += exp(-length(q) * 28.0) * onSpoke * (0.2 + 0.6 * uPath);
  }
  col += gold * (ring + pads) * ign;
  col += vec3(0.05, 0.08, 0.16) * exp(-r * 0.12) * 0.7;
  col *= smoothstep(34.0, 20.0, r);
  gl_FragColor = vec4(col, 0.9);
  ${TAIL}
}`;

// الغبار الذهبي المتصاعد
const VS_DUST = `
uniform float uTime, uSize; attribute float aSeed; varying float vA;
void main(){
  vec3 p = position;
  p.y = mod(p.y + uTime * (0.12 + aSeed * 0.25), 11.0);
  p.x += sin(uTime * 0.3 + aSeed * 30.0) * 0.4;
  p.z += cos(uTime * 0.25 + aSeed * 20.0) * 0.4;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * (0.6 + aSeed) / -mv.z;
  vA = smoothstep(0.0, 1.5, p.y) * (1.0 - smoothstep(8.0, 11.0, p.y)) * (0.35 + 0.65 * aSeed);
  gl_Position = projectionMatrix * mv;
}`;
const FS_DUST = `
uniform float uOpacity; varying float vA;
void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d) * vA * uOpacity;
  gl_FragColor = vec4(vec3(0.95, 0.8, 0.5), a); ${TAIL} }`;

// أشعة الضوء الحجمية الخافتة
const FS_CONE = `
uniform float uOpacity; varying vec2 vUv;
void main(){ float a = pow(vUv.y, 1.6) * 0.09 * uOpacity * (0.6 + 0.4 * sin(vUv.x * 6.2832 * 3.0) * 0.5 + 0.2);
  gl_FragColor = vec4(vec3(0.95, 0.82, 0.55), a); ${TAIL} }`;

// شعاع من طرف الإصبع إلى البند النشط
const FS_BEAM = `
uniform float uOpacity, uTime; varying vec2 vUv;
void main(){ float flow = 0.55 + 0.45 * sin(vUv.y * 40.0 - uTime * 9.0);
  vec3 c = mix(vec3(0.89, 0.75, 0.45), vec3(0.55, 0.75, 1.0), vUv.y);
  float a = uOpacity * flow * (0.55 + 0.45 * smoothstep(0.0, 0.15, vUv.y));
  gl_FragColor = vec4(c * 1.6, a); ${TAIL} }`;

const FS_GLOW = `
uniform float uOpacity; uniform vec3 uColor; varying vec2 vUv;
void main(){ float d = length(vUv - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 2.2) * uOpacity;
  gl_FragColor = vec4(uColor, a); ${TAIL} }`;

const FS_RING = `
uniform float uOpacity; uniform vec3 uColor; varying vec2 vUv;
void main(){ float d = length(vUv - 0.5) * 2.0; float a = exp(-abs(d - 0.8) * 22.0) * uOpacity;
  gl_FragColor = vec4(uColor, a); ${TAIL} }`;

const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

function glowMat(color, opacity = 1) {
  return new THREE.ShaderMaterial({ uniforms: { uOpacity: { value: opacity }, uColor: { value: new THREE.Color(color) } }, vertexShader: VS_UV, fragmentShader: FS_GLOW, ...additive });
}

// ---------------------------------------------------------------------
// المواد العامة
// ---------------------------------------------------------------------
const MAT = {
  gold: new THREE.MeshStandardMaterial({ color: 0xc9a45c, metalness: 1, roughness: 0.28, emissive: 0x4a3410, emissiveIntensity: 0.55 }),
  goldBright: new THREE.MeshStandardMaterial({ color: 0xe3c887, metalness: 1, roughness: 0.22, emissive: 0x7a5a20, emissiveIntensity: 0.9 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0b1a3d, metalness: 0.3, roughness: 0.12, transparent: true, opacity: 0.38, depthWrite: false, envMapIntensity: 0.8 }),
  glassDark: new THREE.MeshStandardMaterial({ color: 0x08142c, metalness: 0.4, roughness: 0.2, transparent: true, opacity: 0.6, depthWrite: false }),
  edge: new THREE.LineBasicMaterial({ color: 0xc9a45c, transparent: true, opacity: 0.85 }),
  edgeDim: new THREE.LineBasicMaterial({ color: 0xa07838, transparent: true, opacity: 0.5 }),
  column: new THREE.MeshStandardMaterial({ color: 0x101a2c, metalness: 0.55, roughness: 0.45 }),
};

function glassBox(w, h, d, mat = MAT.glass, edge = MAT.edge) {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 2;
  g.add(m);
  g.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge));
  return g;
}

// ---------------------------------------------------------------------
// الأيقونات المجسّمة: SVGLoader → أنابيب ذهبية على مسارات الخط
// ---------------------------------------------------------------------
const iconGeoCache = {};
function iconGeometry(name) {
  if (iconGeoCache[name]) return iconGeoCache[name];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${ICONS[name]}"/></svg>`;
  const data = new SVGLoader().parse(svg);
  const geos = [];
  const r = 0.85;
  for (const path of data.paths) {
    for (const sp of path.subPaths) {
      const pts = sp.getPoints(10);
      if (pts.length < 2) continue;
      const cp = new THREE.CurvePath();
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (a.distanceTo(b) < 1e-3) continue;
        cp.add(new THREE.LineCurve3(V(a.x, -a.y, 0), V(b.x, -b.y, 0)));
      }
      if (!cp.curves.length) continue;
      geos.push(new THREE.TubeGeometry(cp, Math.max(4, cp.curves.length * 3), r, 7, false));
      for (const q of [pts[0], pts[pts.length - 1]]) {
        const s = new THREE.SphereGeometry(r, 8, 6);
        s.translate(q.x, -q.y, 0);
        geos.push(s);
      }
    }
  }
  const merged = mergeGeometries(geos.map((g) => g.toNonIndexed()), false);
  merged.translate(-12, 12, 0);
  merged.scale(1 / 24, 1 / 24, 1 / 24);
  merged.computeVertexNormals();
  iconGeoCache[name] = merged;
  return merged;
}
function iconMesh(name, size, mat = MAT.goldBright) {
  const m = new THREE.Mesh(iconGeometry(name), mat);
  m.scale.setScalar(size);
  return m;
}

// ---------------------------------------------------------------------
// خامة نصية من Canvas
// ---------------------------------------------------------------------
function canvasTex(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { c, ctx: c.getContext('2d'), tex };
}

function imageTex(img) {
  const t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function radialTex(inner = 'rgba(0,0,0,0.75)', size = 256) {
  const { c, ctx, tex } = canvasTex(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------
// الشاشة الشفافة (مع إعادة إقلاع ناعمة عند تبدّل المحتوى)
// ---------------------------------------------------------------------
function makeScreen(w, h, reflections) {
  // دقة مضاعفة لنص واضح جداً
  const { ctx, tex } = canvasTex(SC.SW * 2, SC.SH * 2);
  tex.anisotropy = 8;
  const paint = (draw) => {
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    draw(ctx);
    tex.needsUpdate = true;
  };
  const uniforms = { map: { value: tex }, uBoot: { value: 0 }, uTime: { value: 0 }, uOpacity: { value: 0 }, uMirror: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VS_UV, fragmentShader: FS_SCREEN, transparent: true, depthWrite: false, toneMapped: false });
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.renderOrder = 5;
  group.add(mesh);
  // توهج خلفي
  const glow = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.7, h * 2), glowMat(CONFIG.colors.holo, 0));
  glow.position.z = -0.08;
  glow.renderOrder = 1;
  group.add(glow);
  // زوايا الإطار البارزة + إطار رفيع
  const cw = Math.min(w, h) * 0.16;
  const pts = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1]) {
      const x = (sx * w) / 2;
      const y = (sy * h) / 2;
      pts.push(x, y, 0.01, x - sx * cw, y, 0.01, x, y, 0.01, x, y - sy * cw, 0.01);
    }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const cornerMat = new THREE.LineBasicMaterial({ color: 0xe3c887, transparent: true, opacity: 0 });
  const corners = new THREE.LineSegments(cg, cornerMat);
  group.add(corners);
  const frameMat = new THREE.LineBasicMaterial({ color: 0xc9a45c, transparent: true, opacity: 0 });
  const frame = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([V(-w / 2, -h / 2, 0.005), V(w / 2, -h / 2, 0.005), V(w / 2, h / 2, 0.005), V(-w / 2, h / 2, 0.005)]),
    frameMat,
  );
  group.add(frame);
  // انعكاس خفيف على الأرضية
  let mirror = null;
  if (reflections) {
    const mu = { ...uniforms, uMirror: { value: 1 } };
    mirror = new THREE.Mesh(mesh.geometry, new THREE.ShaderMaterial({ uniforms: mu, vertexShader: VS_UV, fragmentShader: FS_SCREEN, transparent: true, depthWrite: false, toneMapped: false }));
    mirror.renderOrder = -1;
  }
  const s = {
    group,
    mesh,
    mirror,
    ctx,
    tex,
    uniforms,
    w,
    h,
    key: null,
    pending: null,
    vis: 0,
    request(key, draw) {
      if (key === s.key && !s.pending) return;
      if (s.pending && s.pending.key === key) return;
      if (s.key === null || uniforms.uOpacity.value < 0.02) {
        paint(draw);
        s.key = key;
        s.pending = null;
        uniforms.uBoot.value = 0;
        return;
      }
      s.pending = { key, draw };
    },
    // إعادة الرسم بلا إعادة إقلاع (لتغيّر بسيط داخل نفس الوضع)
    redraw(key, draw) {
      paint(draw);
      s.key = key;
    },
    update(dt, t, vis, onBoot) {
      s.vis = vis;
      uniforms.uTime.value = t;
      uniforms.uOpacity.value = vis;
      glow.material.uniforms.uOpacity.value = vis * 0.22;
      cornerMat.opacity = vis;
      frameMat.opacity = vis * 0.45;
      if (s.pending) {
        uniforms.uBoot.value = Math.max(0, uniforms.uBoot.value - dt * 3.5);
        if (uniforms.uBoot.value <= 0) {
          paint(s.pending.draw);
          s.key = s.pending.key;
          s.pending = null;
          if (onBoot) onBoot();
        }
      } else if (vis > 0.05) {
        const before = uniforms.uBoot.value;
        uniforms.uBoot.value = Math.min(1, before + dt * 1.25);
        if (before === 0 && onBoot) onBoot();
      } else {
        uniforms.uBoot.value = 0;
      }
      group.visible = vis > 0.003;
      if (mirror) mirror.visible = group.visible;
    },
  };
  return s;
}

// ---------------------------------------------------------------------
// المقدّم: مستوى بالنسبة الحقيقية للصورة، القدمان على الأرض، ظل تلامس، انعكاس
// ---------------------------------------------------------------------
function makePresenter(img, cfg, holo, reflections, shadowTex) {
  const tex = imageTex(img);
  const H = cfg.height;
  const W = (H * img.width) / img.height;
  const geo = new THREE.PlaneGeometry(W, H);
  geo.translate(0, H / 2, 0);
  const uniforms = {
    map: { value: tex },
    uTexel: { value: new THREE.Vector2(1 / img.width, 1 / img.height) },
    uOpacity: { value: 0 },
    uHolo: { value: holo ? 1 : 0 },
    uTime: { value: 0 },
    uMirror: { value: 0 },
    uReveal: { value: 1.2 },
    uBack: { value: 0 },
    uRim: { value: new THREE.Color(0.42, 0.62, 1.0) },
  };
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader: VS_UV, fragmentShader: FS_PRESENTER, transparent: true, depthWrite: false, toneMapped: false });
  if (holo) mat.blending = THREE.AdditiveBlending;
  const group = new THREE.Group();
  const plane = new THREE.Mesh(geo, mat);
  plane.renderOrder = 4;
  group.add(plane);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.25, 0.7), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0, 0.012, 0.05);
  shadow.renderOrder = 3;
  group.add(shadow);
  let mirror = null;
  if (reflections) {
    mirror = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { ...uniforms, uMirror: { value: 1 } }, vertexShader: VS_UV, fragmentShader: FS_PRESENTER, transparent: true, depthWrite: false, toneMapped: false }));
    mirror.scale.y = -1;
    mirror.renderOrder = -1;
    group.add(mirror);
  }
  const tipLocal = V((cfg.tipUV[0] - 0.5) * W, cfg.tipUV[1] * H, 0.02);
  return { group, plane, uniforms, shadow, tipLocal, W, H };
}

// ---------------------------------------------------------------------
// مجسّم هولوغرامي (واقف أو جالس)
// ---------------------------------------------------------------------
function makeHoloMat() {
  return new THREE.ShaderMaterial({
    uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uHi: { value: 0 }, uColor: { value: COL.holo.clone() }, uGold: { value: COL.gold3.clone() } },
    vertexShader: VS_HOLO,
    fragmentShader: FS_HOLO,
    ...additive,
    side: THREE.DoubleSide,
  });
}
function holoFigure(mat, seated = false) {
  const g = new THREE.Group();
  const bodyLen = seated ? 0.36 : 0.86;
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, bodyLen, 6, 14), mat);
  body.position.y = seated ? 0.78 : 0.19 + bodyLen / 2 + 0.05;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), mat);
  head.position.y = body.position.y + bodyLen / 2 + 0.36;
  const sh = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.38, 4, 10), mat);
  sh.rotation.z = Math.PI / 2;
  sh.position.y = body.position.y + bodyLen / 2 + 0.08;
  g.add(body, head, sh);
  if (seated) {
    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.34, 4, 10), mat);
    legs.rotation.x = Math.PI / 2;
    legs.position.set(0, 0.5, 0.22);
    g.add(legs);
  }
  return g;
}

// =====================================================================
// إنشاء المسرح
// =====================================================================
export async function createStage({ canvas, assets, tier: tier0 = 1, onBoot }) {
  let tier = tier0;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: tier > 0, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(COL.bg, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const dprFor = (t) => Math.min(window.devicePixelRatio || 1, t === 2 ? CONFIG.pixelRatioMax : t === 1 ? 1.5 : 1);
  renderer.setPixelRatio(dprFor(tier));

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(COL.bg, 0.034);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera(40, 1, 0.08, 120);
  const reflections = tier > 0;

  // تحميل الصور
  const loadImg = (src) =>
    new Promise((res) => {
      if (!src) return res(null);
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
  const [imgEmblem, imgMan1, imgMan2, imgPhoto] = await Promise.all([
    loadImg(assets.emblem),
    loadImg(assets[CONFIG.presenters[0].asset]),
    loadImg(assets[CONFIG.presenters[1].asset]),
    loadImg(assets.mohammed),
  ]);

  // مجسّمات GLB (اختيارية): المحامي، والأعضاء الجالسون
  const gltfLoader = new GLTFLoader();
  gltfLoader.setMeshoptDecoder(MeshoptDecoder);
  const loadGLB = async (uri) => {
    if (!uri) return null;
    try {
      const buf = await (await fetch(uri)).arrayBuffer();
      return await gltfLoader.parseAsync(buf, '');
    } catch (e) {
      console.warn('GLB', e);
      return null;
    }
  };
  const gLawyer = await loadGLB(assets.lawyer);
  // الأعضاء الجالسون: تُحمَّل في الخلفية دون تأخير البداية
  const seatedKeys = Object.keys(assets).filter((k) => /^seated\d+$/.test(k)).sort();
  const seatedP = seatedKeys.length ? Promise.all(seatedKeys.map((k) => loadGLB(assets[k]))).then((l) => l.filter(Boolean)) : Promise.resolve([]);
  // يُضبط المجسّم على ارتفاع محدد، والقدمان على الأرض، والمركز في الوسط
  function normalizeModel(obj, height) {
    obj.updateMatrixWorld(true);
    const b = new THREE.Box3().setFromObject(obj);
    const sz = b.getSize(V());
    const k = height / Math.max(0.01, sz.y);
    const wrap = new THREE.Group();
    obj.scale.multiplyScalar(k);
    obj.position.set(-((b.min.x + b.max.x) / 2) * k, -b.min.y * k, -((b.min.z + b.max.z) / 2) * k);
    wrap.add(obj);
    obj.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true;
      m.frustumCulled = false;
      const ms = Array.isArray(m.material) ? m.material : [m.material];
      ms.forEach((mt) => {
        if (mt.map) mt.map.anisotropy = 8;
        mt.envMapIntensity = 0.9;
      });
    });
    return wrap;
  }
  const mixers = [];
  function lawyerModel(cfg) {
    const src = gLawyer.scene;
    const obj = cloneSkinned(src);
    const wrap = normalizeModel(obj, cfg.height);
    if (gLawyer.animations.length) {
      const mixer = new THREE.AnimationMixer(obj);
      const clip = gLawyer.animations.find((a) => /idle|talk|breath/i.test(a.name)) || gLawyer.animations[0];
      const act = mixer.clipAction(clip);
      act.time = Math.random() * clip.duration;
      act.play();
      mixers.push(mixer);
    }
    // اليد اليمنى (للشعاع) إن وُجد هيكل عظمي
    let hand = null;
    obj.traverse((n) => {
      if (!hand && n.isBone && /right.?hand|hand.?r\b|r.?hand/i.test(n.name)) hand = n;
    });
    return { wrap, hand };
  }

  // ---------------- الإضاءة ----------------
  scene.add(new THREE.AmbientLight(0x8fa6d8, 0.35));
  scene.add(new THREE.HemisphereLight(0x3c5a9a, 0x1a1408, 0.6));
  const key = new THREE.DirectionalLight(0xffe2b0, 1.1);
  key.position.set(6, 14, 4);
  scene.add(key);
  const stLights = ST.map((s) => {
    const l = new THREE.PointLight(0xe3c887, 0, 9, 1.6);
    l.position.copy(s.local(0, 3.2, 1.5));
    scene.add(l);
    return l;
  });
  const centerLight = new THREE.PointLight(0xe3c887, 6, 12, 1.5);
  centerLight.position.set(0, 4, 0);
  scene.add(centerLight);
  // إضاءة المكتب الرقمي: بقعة دافئة فوق طاولة الاجتماعات + إضاءة ملء
  const offSpot = new THREE.SpotLight(0xffe0b0, 0, 10, 0.75, 0.55, 2);
  offSpot.position.copy(ST[2].local(0, 4.2, -0.4));
  offSpot.target.position.copy(ST[2].local(0, 0, -0.6));
  scene.add(offSpot, offSpot.target);
  if (tier0 >= 2) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    offSpot.castShadow = true;
    offSpot.shadow.mapSize.set(1024, 1024);
    offSpot.shadow.bias = -0.0002;
    offSpot.shadow.normalBias = 0.02;
    offSpot.shadow.radius = 3;
    offSpot.shadow.focus = 0.95;
    // الأثاث ثابت: تُرسم خريطة الظل مرة واحدة ثم تُجمَّد
    offSpot.shadow.autoUpdate = false;
  }
  const offFill = new THREE.PointLight(0xfff0d8, 0, 14, 2);
  offFill.position.copy(ST[2].local(0, 3.2, 2.6));
  scene.add(offFill);

  // ---------------- الأرضية ----------------
  const floorU = {
    uTime: { value: 0 },
    uIgnite: { value: 0 },
    uPath: { value: 0 },
    uWalkR: { value: CONFIG.stations.walkRadius },
    uStR: { value: CONFIG.stations.radius },
    uAll: { value: 0 },
    uSt: { value: ST.map((s) => new THREE.Vector2(s.c.x, s.c.z)) },
    uStGlow: { value: [0, 0, 0, 0, 0] },
  };
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(36, 96),
    new THREE.ShaderMaterial({ uniforms: floorU, vertexShader: VS_FLOOR, fragmentShader: FS_FLOOR, transparent: true }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.renderOrder = 0;
  scene.add(floor);

  // ---------------- الأعمدة البعيدة (مستوحاة من عمود الشعار) ----------------
  const colGroup = new THREE.Group();
  const shaft = new THREE.CylinderGeometry(0.55, 0.62, 9, 20, 1, true);
  const capG = new THREE.BoxGeometry(1.7, 0.35, 1.7);
  const ringG = new THREE.TorusGeometry(0.6, 0.035, 6, 32);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.17;
    const g = new THREE.Group();
    g.position.set(Math.sin(a) * 23, 0, Math.cos(a) * 23);
    const s = new THREE.Mesh(shaft, MAT.column);
    s.position.y = 4.5;
    const cap = new THREE.Mesh(capG, MAT.column);
    cap.position.y = 9.15;
    const base = new THREE.Mesh(capG, MAT.column);
    base.position.y = 0.17;
    const r1 = new THREE.Mesh(ringG, MAT.gold);
    r1.rotation.x = Math.PI / 2;
    r1.position.y = 8.8;
    const r2 = r1.clone();
    r2.position.y = 0.45;
    g.add(s, cap, base, r1, r2);
    colGroup.add(g);
  }
  scene.add(colGroup);

  // ---------------- أشعة الضوء الحجمية ----------------
  const coneMat = new THREE.ShaderMaterial({ uniforms: { uOpacity: { value: 1 } }, vertexShader: VS_UV, fragmentShader: FS_CONE, ...additive, side: THREE.DoubleSide });
  const cones = new THREE.Group();
  for (const p of [V(0, 0, 0), ...ST.map((s) => s.c)]) {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 2.8, 13, 32, 1, true), coneMat);
    c.position.set(p.x, 6.5, p.z);
    cones.add(c);
  }
  scene.add(cones);

  // ---------------- الغبار الذهبي ----------------
  const DUST_N = 1500;
  const dPos = new Float32Array(DUST_N * 3);
  const dSeed = new Float32Array(DUST_N);
  for (let i = 0; i < DUST_N; i++) {
    const r = Math.sqrt(Math.random()) * 20;
    const a = Math.random() * Math.PI * 2;
    dPos[i * 3] = Math.sin(a) * r;
    dPos[i * 3 + 1] = Math.random() * 11;
    dPos[i * 3 + 2] = Math.cos(a) * r;
    dSeed[i] = Math.random();
  }
  const dGeo = new THREE.BufferGeometry();
  dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dGeo.setAttribute('aSeed', new THREE.BufferAttribute(dSeed, 1));
  const dustU = { uTime: { value: 0 }, uSize: { value: 26 * renderer.getPixelRatio() }, uOpacity: { value: 1 } };
  const dust = new THREE.Points(dGeo, new THREE.ShaderMaterial({ uniforms: dustU, vertexShader: VS_DUST, fragmentShader: FS_DUST, ...additive }));
  scene.add(dust);

  // ---------------- الشعار الذهبي العائم في المركز ----------------
  const emblemGroup = new THREE.Group();
  emblemGroup.position.set(0, 3.25, 0);
  const EW = 3.4;
  const EH = imgEmblem ? (EW * imgEmblem.height) / imgEmblem.width : EW * 0.86;
  const emblemMat = new THREE.MeshBasicMaterial({ map: imgEmblem ? imageTex(imgEmblem) : null, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const emblem = new THREE.Mesh(new THREE.PlaneGeometry(EW, EH), emblemMat);
  emblem.renderOrder = 6;
  const emblemGlow = new THREE.Mesh(new THREE.PlaneGeometry(EW * 2.2, EW * 2.2), glowMat(CONFIG.colors.gold, 0.35));
  emblemGlow.position.z = -0.1;
  emblemGroup.add(emblemGlow, emblem);
  const emblemRing = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.02, 8, 96), MAT.gold);
  emblemRing.rotation.x = Math.PI / 2;
  emblemRing.position.set(0, 0.6, 0);
  scene.add(emblemRing, emblemGroup);

  const shadowTex = radialTex('rgba(0,0,0,0.8)');

  // ================= المحطتان ١ و٢: المقدّم + الشاشة =================
  // المقدّم ثابت في مكانه، والكاميرا تدور حوله ٣٦٠°، والشاشة الهولوغرامية تلتفت للزائر
  const PRES_L = V(0.95, 0, 0.3);
  // موضع الشاشة نسبةً إلى المحامي في إطار يواجه الكاميرا (x يمين الكاميرا، z نحوها)
  const SCR = { w: 3.3, h: 2.06, x: -2.45, y: 1.9, z: -0.75 };
  const CARD_WW = 1.72;
  const SCR_NARROW_X = -2.05;
  const AIM = V(-1.2, 1.45, -0.35); // نقطة النظر: بين المحامي والشاشة
  function presenterSet(si, img, cfg, holo) {
    const s = ST[si];
    const set = { si };
    if (gLawyer) {
      // مجسّم ثلاثي الأبعاد حقيقي: يبقى في مكانه والكاميرا تدور حوله
      const { wrap, hand } = lawyerModel(cfg);
      const group = new THREE.Group();
      wrap.rotation.y = CONFIG.lawyerModel.yawOffset || 0;
      group.add(wrap);
      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0 }));
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.012;
      group.add(shadow);
      const tipNode = hand || new THREE.Object3D();
      if (!hand) {
        tipNode.position.set(-0.3, cfg.height * 0.6, 0.15);
        group.add(tipNode);
      }
      set.presenter = { group, plane: tipNode, tipLocal: V(), shadow, uniforms: { uOpacity: { value: 0 }, uTime: { value: 0 }, uReveal: { value: 0 }, uBack: { value: 0 } }, model: wrap };
      set.model = true;
      holo = false;
    } else set.presenter = makePresenter(img, cfg, holo, reflections, shadowTex);
    set.presenter.group.position.copy(s.local(PRES_L.x, 0, PRES_L.z));
    set.baseYaw = s.yaw;
    set.holo = holo;
    set.screenYaw = s.yaw;
    scene.add(set.presenter.group);
    // منصة تدور مع الزائر: الشاشة دائماً بجانب المحامي ومواجهة للعين
    set.rig = new THREE.Group();
    set.rig.position.copy(set.presenter.group.position);
    set.rig.rotation.y = s.yaw;
    set.rigYaw = s.yaw;
    scene.add(set.rig);
    set.screen = makeScreen(SCR.w, SCR.h, reflections);
    set.screen.group.position.set(SCR.x, SCR.y, SCR.z);
    set.screen.group.rotation.y = 0.12;
    set.rig.add(set.screen.group);
    if (set.screen.mirror) {
      set.screen.mirror.position.set(SCR.x, -SCR.y, SCR.z);
      set.screen.mirror.rotation.y = 0.12;
      set.screen.mirror.scale.y = -1;
      set.rig.add(set.screen.mirror);
    }
    // بطاقات النقاط التي تخرج من الشاشة مكبّرة
    set.cards = [];
    for (let i = 0; i < 4; i++) {
      const { ctx, tex } = canvasTex(SC.CARD_W, SC.CARD_H);
      tex.anisotropy = 8;
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CARD_WW, (CARD_WW * SC.CARD_H) / SC.CARD_W), mat);
      mesh.renderOrder = 7;
      mesh.visible = false;
      set.screen.group.add(mesh);
      set.cards.push({ mesh, ctx, tex, mat, on: 0 });
    }
    set.cardsKey = null;
    set.cardsBorn = 0;
    set.cardsData = null;
    // حامل الأيقونة المجسّمة أمام الشاشة
    set.iconHolder = new THREE.Group();
    set.screen.group.add(set.iconHolder);
    set.icon = null;
    set.iconName = null;
    return set;
  }
  const man1 = imgMan1;
  const man2 = imgMan2 || imgMan1;
  const set1 = presenterSet(0, man1, CONFIG.presenters[0], !man1);
  const set2 = presenterSet(1, man2, CONFIG.presenters[1], !imgMan2);

  // الشعاع + حلقة النبض
  const beamU = { uOpacity: { value: 0 }, uTime: { value: 0 } };
  const beamGeo = new THREE.CylinderGeometry(0.006, 0.006, 1, 6, 1, true);
  beamGeo.translate(0, 0.5, 0);
  beamGeo.rotateX(Math.PI / 2);
  const beam = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({ uniforms: beamU, vertexShader: VS_UV, fragmentShader: FS_BEAM, ...additive }));
  beam.renderOrder = 8;
  scene.add(beam);
  const pulseU = { uOpacity: { value: 0 }, uColor: { value: COL.gold3.clone() } };
  const pulse = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.ShaderMaterial({ uniforms: pulseU, vertexShader: VS_UV, fragmentShader: FS_RING, ...additive }));
  pulse.renderOrder = 9;
  scene.add(pulse);
  const tipGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), glowMat(CONFIG.colors.gold3, 0));
  scene.add(tipGlow);

  // ================= المحطة ٣: المكتب الرقمي =================
  let office = null;
  function buildOffice() {
    const s = ST[2];
    const o = { zones: [], figures: [], labels: [], hits: [] };
    const root = new THREE.Group();
    root.position.copy(s.c);
    root.rotation.y = s.yaw;
    scene.add(root);
    o.root = root;
    // محاور root تطابق الإطار المحلي للمحطة (x يمين الكاميرا، z نحو الكاميرا)
    const L = (x, y, z) => V(x, y, z);
    const zonesLocal = [V(3.6, 0, 1.4), V(3.4, 0, -2.4), V(0, 0, -0.6), V(-3.4, 0, -2.4), V(-3.6, 0, 1.4), V(0, 0, -5.0)];
    o.zonesLocal = zonesLocal;
    const roleKeys = ['reception', 'lead', 'team', 'researcher', 'advocate', 'monitor'];
    const plate = (x, z, r) => {
      const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.03, r, 64), new THREE.MeshBasicMaterial({ color: 0xc9a45c, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2;
      m.position.copy(L(x, 0.015, z));
      root.add(m);
    };
    const add = (obj, x, y, z, ry = 0) => {
      obj.position.copy(L(x, y, z));
      obj.rotation.y = ry;
      root.add(obj);
      return obj;
    };
    const mats = roleKeys.map(() => makeHoloMat());
    o.mats = mats;
    const F = createFurniture({ emblemTex: emblemMat.map, shadowTex });
    o.F = F;
    // مقاعد يجلس عليها الأعضاء (تُستبدل بمجسّمات GLB حين تتوفر)
    o.seats = [];
    const seat = (x, z, ry, matIdx, chairOpts) => {
      const c = add(F.chair(chairOpts), x, 0, z, ry);
      o.seats.push({ x, z, ry, chair: c, matIdx });
      return c;
    };
    // ١) الاستقبال: مكتب منحني بسطح رخامي وشعار المكتب
    {
      const [x, , z] = zonesLocal[0].toArray();
      add(F.rug(3.4, 3.4, true), x, 0, z);
      add(F.receptionDesk(1.0), x, 0, z + 0.15);
      seat(x, z - 0.4, 0, 0, { high: false });
      add(F.plant(), x + 1.35, 0, z - 0.6);
    }
    // ٢) مكتب المحامي المسؤول
    {
      const [x, , z] = zonesLocal[1].toArray();
      add(F.rug(3.2, 2.6), x, 0, z + 0.1);
      const { ctx, tex } = canvasTex(512, 320);
      drawMonitor(ctx, -1);
      tex.needsUpdate = true;
      const desk = add(F.execDesk({ monitorTex: tex }), x, 0, z);
      desk.rotation.y = Math.PI; // الشاشة نحو المحامي، والواجهة نحو الزائر
      seat(x, z - 0.72, 0, 1);
      add(F.chair({ high: false, tan: true }), x - 0.45, 0, z + 0.85, Math.PI);
      add(F.chair({ high: false, tan: true }), x + 0.45, 0, z + 0.85, Math.PI);
      add(F.bookshelf(2.2, 2.2, 5), x, 0, z - 1.55);
    }
    // ٣) قاعة الاجتماعات: طاولة جوز بيضاوية وكراسي جلد ومصابيح معلّقة
    {
      const [x, , z] = zonesLocal[2].toArray();
      add(F.rug(4.8, 3.5), x, 0, z);
      add(F.conferenceTable(3.0, 1.3), x, 0, z);
      const spots = [[-0.75, 1.02], [0.75, 1.02], [-0.75, -1.02], [0.75, -1.02], [-1.95, 0], [1.95, 0]];
      spots.forEach(([dx, dz], i) => {
        const cx = x + dx;
        const cz = z + dz;
        const ry = Math.atan2(x + dx * 0.4 - cx, z - cz);
        const c = seat(cx, cz, ry, 2);
        if (i === 1) c.userData.empty = true; // مقعد الموكّل شاغر
      });
      for (let k = -1; k <= 1; k++) add(F.pendant(1.2), x + k * 0.85, 2.25, z);
      // الملف ينفتح: خط زمني ومستندات طافية
      const tl = new THREE.Group();
      const tlLine = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.012, 0.012), MAT.goldBright);
      tl.add(tlLine);
      o.docs = [];
      for (let i = 0; i < 5; i++) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), MAT.goldBright);
        dot.position.x = -0.9 + i * 0.45;
        tl.add(dot);
        const doc = new THREE.Group();
        const page = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.34), new THREE.MeshBasicMaterial({ color: 0xf3eee3, transparent: true, opacity: 0, side: THREE.DoubleSide }));
        const lines = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.2), glowMat(CONFIG.colors.gold, 0));
        lines.position.z = 0.002;
        doc.add(page, lines);
        doc.position.set(-0.9 + i * 0.45, 0.32 + (i % 2) * 0.12, 0);
        doc.userData = { page, lines, i };
        tl.add(doc);
        o.docs.push(doc);
      }
      tl.position.copy(L(x, 1.45, z));
      tl.scale.setScalar(0.001);
      root.add(tl);
      o.timeline = tl;
    }
    // ٤) البحث والصياغة: مكتبة قانونية ومكتب عمل
    {
      const [x, , z] = zonesLocal[3].toArray();
      add(F.rug(3.2, 2.6), x, 0, z + 0.1);
      add(F.bookshelf(2.4, 2.2, 5), x, 0, z - 1.3);
      const desk = add(F.execDesk({ w: 1.6, lamp: true }), x, 0, z);
      desk.rotation.y = Math.PI;
      seat(x, z - 0.72, 0, 3);
      o.pages = [];
      for (let i = 0; i < 3; i++) {
        const pg = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.4), glowMat(CONFIG.colors.holo, 0.35));
        add(pg, x - 0.4 + i * 0.32, 1.45 + i * 0.08, z - 0.1, 0);
        o.pages.push(pg);
      }
    }
    // ٥) الترافع: منصة قضاء خشبية ومنبر
    {
      const [x, , z] = zonesLocal[4].toArray();
      add(F.rug(3.6, 3.2), x, 0, z);
      add(F.judgeBench(2.4), x, 0, z - 1.1);
      const bscale = iconMesh('scale', 0.5);
      add(bscale, x, 1.65, z - 1.1);
      o.benchIcon = bscale;
      add(F.lectern(), x + 0.2, 0, z + 0.55, Math.PI);
      add(holoFigure(mats[4]), x + 0.2, 0, z + 1.0, Math.PI);
    }
    // ٦) مركز المتابعة: شاشات جدارية ومكتب
    {
      const [x, , z] = zonesLocal[5].toArray();
      add(F.rug(3.8, 2.6), x, 0, z + 0.3);
      o.monitors = [];
      for (let i = -1; i <= 1; i++) {
        const { ctx, tex } = canvasTex(512, 320);
        drawMonitor(ctx, i);
        tex.needsUpdate = true;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.69), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
        const pos = L(x + i * 1.18, 1.75, z - 0.6 + Math.abs(i) * 0.3);
        m.position.copy(pos);
        m.rotation.y = -i * 0.35;
        root.add(m);
        o.monitors.push(m);
        const bez = F.W.blackMetal;
        const frame = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.75, 0.04), bez);
        frame.position.copy(pos).add(V(0, 0, -0.03));
        frame.rotation.y = m.rotation.y;
        root.add(frame);
      }
      add(F.execDesk({ w: 2.4, lamp: false }), x, 0, z + 0.25, Math.PI);
      seat(x, z + 0.95, Math.PI, 5);
    }
    // الأعضاء: هولوغرام جالس على كل مقعد (عدا الشاغر)، ويُستبدل بمجسّم حقيقي إن توفر
    o.seats.forEach((st) => {
      if (st.chair.userData.empty) return;
      const f = holoFigure(mats[st.matIdx], true);
      add(f, st.x, 0.06, st.z, st.ry);
      st.figure = f;
    });
    seatedP.then((list) => {
      if (!list.length) return;
      let n = 0;
      o.seats.forEach((st) => {
        if (!st.figure) return;
        const g = list[n++ % list.length];
        const obj = cloneSkinned(g.scene);
        const wrap = normalizeModel(obj, CONFIG.seated.height);
        if (g.animations.length) {
          const mixer = new THREE.AnimationMixer(obj);
          const act = mixer.clipAction(g.animations[0]);
          act.time = Math.random() * g.animations[0].duration;
          act.play();
          mixers.push(mixer);
        }
        root.remove(st.figure);
        if (CONFIG.seated.includesChair) st.chair.visible = false;
        add(wrap, st.x, 0, st.z, st.ry + (CONFIG.seated.yawOffset || 0));
        st.figure = wrap;
      });
      o.shadowDone = false;
    });
    // الملف الذهبي
    const file = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.025, 0.25), MAT.goldBright);
    const lidPivot = new THREE.Group();
    lidPivot.position.set(0, 0.015, -0.125);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.02, 0.25), MAT.gold);
    lid.position.set(0, 0, 0.125);
    lidPivot.add(lid);
    const fglow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), glowMat(CONFIG.colors.gold3, 0.5));
    fglow.rotation.x = -Math.PI / 2;
    file.add(base, lidPivot, fglow);
    root.add(file);
    o.file = file;
    o.lid = lidPivot;
    o.L = L;
    // لافتات الأدوار + مناطق النقر
    roleKeys.forEach((rk, i) => {
      const { ctx, tex } = canvasTex(512, 112);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, opacity: 0, toneMapped: false }));
      sp.scale.set(1.35, 0.3, 1);
      const z = zonesLocal[i];
      sp.position.copy(L(z.x, i === 2 ? 2.45 : 2.25, z.z));
      sp.renderOrder = 12;
      root.add(sp);
      o.labels.push({ sp, ctx, tex, key: rk });
      const hit = new THREE.Mesh(new THREE.CylinderGeometry(i === 2 ? 2.2 : 1.0, i === 2 ? 2.2 : 1.0, 2.2, 12), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.copy(L(z.x, 1.1, z.z));
      hit.userData = { role: rk, idx: i };
      root.add(hit);
      o.hits.push(hit);
    });
    o.drawLabels = (lang) => o.labels.forEach((l) => {
      SC.drawLabel(l.ctx, lang, CONTENT[lang].how.roles[l.key]);
      l.tex.needsUpdate = true;
    });
    return o;
  }
  function drawMonitor(ctx, i) {
    ctx.clearRect(0, 0, 512, 320);
    ctx.fillStyle = 'rgba(8,20,44,0.85)';
    ctx.fillRect(0, 0, 512, 320);
    ctx.strokeStyle = 'rgba(227,200,135,0.8)';
    ctx.lineWidth = 3;
    ctx.strokeRect(4, 4, 504, 312);
    if (i === -1) {
      // تقويم
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 7; c++) {
          ctx.fillStyle = (r * 7 + c) % 5 === 0 ? 'rgba(201,164,92,0.75)' : 'rgba(124,180,255,0.18)';
          ctx.fillRect(30 + c * 66, 50 + r * 64, 54, 50);
        }
    } else if (i === 0) {
      // خط زمني للمهل
      ctx.strokeStyle = 'rgba(227,200,135,0.9)';
      ctx.beginPath();
      ctx.moveTo(40, 160);
      ctx.lineTo(472, 160);
      ctx.stroke();
      [80, 180, 300, 430].forEach((x, k) => {
        ctx.fillStyle = k === 2 ? '#E8A33C' : '#E3C887';
        ctx.beginPath();
        ctx.arc(x, 160, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(124,180,255,0.35)';
        ctx.fillRect(x - 40, k % 2 ? 190 : 80, 80, 40);
      });
    } else {
      // أشرطة متابعة
      [0.8, 0.55, 0.92, 0.4, 0.7].forEach((v, k) => {
        ctx.fillStyle = 'rgba(124,180,255,0.2)';
        ctx.fillRect(40, 50 + k * 50, 430, 26);
        ctx.fillStyle = 'rgba(201,164,92,0.85)';
        ctx.fillRect(40, 50 + k * 50, 430 * v, 26);
      });
    }
  }

  // ================= المحطة ٤: شاشة أعضاء المكتب =================
  let teamSet = null;
  function buildTeam() {
    const s = ST[3];
    const t = {};
    t.screen = makeScreen(3.4, 2.12, reflections);
    t.screen.group.position.copy(s.local(0, 1.95, 0));
    t.screen.group.lookAt(s.local(0.2, 1.9, 6));
    scene.add(t.screen.group);
    if (t.screen.mirror) {
      t.screen.mirror.position.copy(t.screen.group.position).setY(-1.95);
      t.screen.mirror.quaternion.copy(t.screen.group.quaternion);
      t.screen.mirror.scale.y = -1;
      scene.add(t.screen.mirror);
    }
    // إطار الصورة: ألوان طبيعية بلا تشويش؛ خطوط المسح على الإطار فقط
    const ph = new THREE.Group();
    const PW = 1.02;
    const PH = 1.28;
    let photoTex;
    if (imgPhoto) photoTex = coverTex(imgPhoto, PW / PH);
    else {
      const { ctx, tex } = canvasTex(408, 512);
      drawSilhouette(ctx, 408, 512);
      tex.needsUpdate = true;
      photoTex = tex;
    }
    const photoMat = new THREE.MeshBasicMaterial({ map: photoTex, transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
    const photo = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), photoMat);
    photo.position.z = 0.03;
    photo.renderOrder = 7;
    const fr = new THREE.Group();
    const bar = (w, h, x, y) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.03), MAT.goldBright);
      m.position.set(x, y, 0.035);
      fr.add(m);
    };
    const T = 0.03;
    bar(PW + T * 2, T, 0, PH / 2 + T / 2);
    bar(PW + T * 2, T, 0, -PH / 2 - T / 2);
    bar(T, PH, -PW / 2 - T / 2, 0);
    bar(T, PH, PW / 2 + T / 2, 0);
    const flash = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), glowMat(CONFIG.colors.gold3, 0));
    flash.position.z = 0.05;
    ph.add(photo, fr, flash);
    t.screen.group.add(ph);
    t.photo = ph;
    t.photoMat = photoMat;
    t.flash = flash;
    return t;
  }
  function coverTex(img, aspect) {
    const { ctx, tex } = canvasTex(512, Math.round(512 / aspect));
    const W = 512;
    const H = Math.round(512 / aspect);
    const s = Math.max(W / img.width, H / img.height);
    const w = img.width * s;
    const h = img.height * s;
    ctx.drawImage(img, (W - w) / 2, (H - h) * 0.25, w, h);
    tex.needsUpdate = true;
    return tex;
  }
  function drawSilhouette(ctx, w, h) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, '#13264d');
    g.addColorStop(1, '#070f22');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(201,164,92,0.22)';
    ctx.strokeStyle = 'rgba(227,200,135,0.85)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, h * 0.38, w * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(w * 0.12, h);
    ctx.quadraticCurveTo(w * 0.14, h * 0.62, w / 2, h * 0.6);
    ctx.quadraticCurveTo(w * 0.86, h * 0.62, w * 0.88, h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // ================= المحطة ٥: منصة الباقات =================
  let plansSet = null;
  function buildPlans() {
    const s = ST[4];
    const p = { cols: [] };
    const root = new THREE.Group();
    root.position.copy(s.c);
    root.rotation.y = s.yaw;
    scene.add(root);
    const L = (x, y, z) => V(x, y, z);
    const disk = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 3.75, 0.16, 80), MAT.glassDark);
    disk.position.copy(L(0, 0.08, -0.5));
    root.add(disk);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.025, 6, 96), MAT.goldBright);
    rim.rotation.x = Math.PI / 2;
    rim.position.copy(L(0, 0.17, -0.5));
    root.add(rim);
    const X = [2.4, 0.8, -0.8, -2.4];
    const Hh = [1.3, 1.9, 2.5, 3.1];
    const icons = CONTENT.ar.plans.items.map((x) => x.icon);
    X.forEach((x, i) => {
      const g = new THREE.Group();
      const h = Hh[i];
      const geo = new THREE.BoxGeometry(0.72, h, 0.72);
      const mat = new THREE.MeshStandardMaterial({ color: 0x0b1a3d, metalness: 0.3, roughness: 0.1, transparent: true, opacity: 0.42, depthWrite: false, emissive: 0xc9a45c, emissiveIntensity: 0 });
      const box = new THREE.Mesh(geo, mat);
      box.position.y = h / 2 + 0.16;
      const edgeMat = new THREE.LineBasicMaterial({ color: 0xc9a45c, transparent: true, opacity: 0.7 });
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat);
      edges.position.copy(box.position);
      const core = new THREE.Mesh(new THREE.PlaneGeometry(0.5, h * 1.1), glowMat(CONFIG.colors.gold3, 0.12));
      core.position.copy(box.position);
      const icon = iconMesh(icons[i], 0.5);
      icon.position.y = h + 0.65;
      const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), glowMat(CONFIG.colors.gold3, 0.2));
      halo.position.y = icon.position.y;
      g.add(box, edges, core, halo, icon);
      g.position.copy(L(x, 0, -0.5));
      root.add(g);
      p.cols.push({ g, mat, edgeMat, core, icon, halo, h, x });
    });
    p.L = L;
    return p;
  }

  // =====================================================================
  // مسار الكاميرا: مفاتيح لكل فصل ومقطع مع منطقة ثبات للقراءة
  // =====================================================================
  let KEYS = [];
  let keysLang = 'ar';
  function buildKeys(narrow) {
    const K = [];
    const S = (si, x, y, z) => ST[si].local(x, y, z);
    const W = CH.byId;
    const push = (p, pos, tgt, fov = 40, piv = null) => K.push({ p, pos, tgt, fov, piv });
    // لقطة ثبات: مفتاحان داخل المقطع مع انجراف بطيء
    const hold = (span, a, b, fov = 40, k0 = 0.2, k1 = 0.8) => {
      const l = span.p1 - span.p0;
      push(span.p0 + l * k0, a[0], a[1], fov);
      push(span.p0 + l * k1, b[0], b[1], fov);
    };
    const sub = (ch, id) => W[ch].subSpans.find((x) => x.id === id);
    const cs = W.opening;
    // الافتتاحية ومن نحن: أمام الشعار
    push(0, V(0, 2.75, -9.2), V(0, 1.95, 0), 36);
    push(W.about.p1, V(0.3, 3.0, -7.6), V(0, 2.55, 0), 36);
    // الدخول عبر عمود الشعار
    const en = W.entry;
    push(lerp(en.p0, en.p1, 0.5), V(0, 3.05, -1.1), V(0, 2.9, 3), 44);
    push(lerp(en.p0, en.p1, 0.72), V(0, 2.4, 1.6), V(0, 1.7, 9), 46);
    // المحطة ١
    // مدار حول المحامي: deg = 0 أمام، 90 يساره، 180 خلفه، 270 يمينه
    const PIVW = [0, 1].map((si) => S(si, PRES_L.x, 0, PRES_L.z));
    const rot = (si, th, x, y, z) => S(si, PRES_L.x + x * Math.cos(th) + z * Math.sin(th), y, PRES_L.z - x * Math.sin(th) + z * Math.cos(th));
    // على الجوال: الشاشة أقرب للمحامي والنظر أميل إليها
    // الإنجليزية: تخطيط معكوس (المحامي يساراً والشاشة يميناً) لأن اللوحة على اليمين
    const mir = lang === 'ar' ? 1 : -1;
    keysLang = lang;
    const aimX = (narrow ? -1.45 : AIM.x) * mir;
    const scrX = (narrow ? SCR_NARROW_X : SCR.x) * mir + PRES_L.x;
    const orb = (si, deg, dist, h) => {
      const th = deg * DEG;
      return [rot(si, th, aimX, h, AIM.z + dist), rot(si, th, aimX, AIM.y, AIM.z)];
    };
    const ohold = (span, si, d0, d1, dist, h, fov = 42, k0 = 0.22, k1 = 0.8) => {
      const l = span.p1 - span.p0;
      const A = orb(si, d0, dist, h);
      const B = orb(si, d1, dist * 0.97, h + 0.05);
      push(span.p0 + l * k0, A[0], A[1], fov, PIVW[si]);
      push(span.p0 + l * k1, B[0], B[1], fov, PIVW[si]);
    };
    // يسار ← خلف ← يمين ← أمام، ثم لمسة أخيرة
    const ANG = [90, 180, 270, 360, 405];
    // المحطة ١
    ohold(sub('services', 'intro'), 0, 0, -10, 6.4, 1.75, 42, 0.35, 0.85);
    for (let i = 0; i < 5; i++) ohold(sub('services', 's' + i), 0, ANG[i], ANG[i] + 12, 5.7, 1.7 + (i % 2) * 0.15);
    // المشي إلى المحطة ٢
    const wk = W.walk;
    const midA = (CONFIG.stations.angles[0] + CONFIG.stations.angles[1]) / 2;
    const midF = stationFrame(midA, CONFIG.stations.walkRadius + 0.2);
    const ahead = stationFrame(midA + 16, CONFIG.stations.radius - 2);
    push(lerp(wk.p0, wk.p1, 0.5), midF.c.clone().setY(1.85), ahead.c.clone().setY(1.5), 46);
    // المحطة ٢
    ohold(sub('why', 'open'), 1, 0, 10, 6.4, 1.75, 42, 0.35, 0.85);
    for (let i = 0; i < 5; i++) ohold(sub('why', 'f' + i), 1, ANG[i], ANG[i] + 12, 5.7, 1.7 + (i % 2) * 0.15);
    const tdz = narrow ? 1.25 : 0;
    hold(sub('why', 'today'), [S(1, scrX + 0.05, 1.95, 3.9 + tdz), S(1, scrX, 1.88, -0.45)], [S(1, scrX - 0.05, 1.93, 3.6 + tdz), S(1, scrX, 1.88, -0.45)], 40, 0.12, 0.9);
    hold(sub('why', 'commit'), [S(1, 0, 2.3, 7.6), S(1, 0, 1.7, 0)], [S(1, 0, 2.8, 8.4), S(1, 0, 1.8, 0)], 42, 0.25, 0.85);
    // المحطة ٣: المكتب الرقمي
    const Z = [V(3.6, 0, 1.4), V(3.4, 0, -2.4), V(0, 0, -0.6), V(-3.4, 0, -2.4), V(-3.6, 0, 1.4), V(0, 0, -5.0)];
    hold(sub('how', 'title'), [S(2, 0, 4.6, 9.0), S(2, 0, 0.6, -1.4)], [S(2, 0.4, 5.0, 8.6), S(2, 0, 0.5, -1.6)], 50, 0.45, 0.9);
    const zs = (i, ox, oy, oz) => S(2, Z[i].x + ox, oy, Z[i].z + oz);
    const zt = (i, y = 1.0) => S(2, Z[i].x, y, Z[i].z);
    hold(sub('how', 'st0'), [zs(0, -0.9, 2.3, 4.1), zt(0)], [zs(0, -0.6, 2.2, 3.8), zt(0)], 42, 0.35, 0.85);
    hold(sub('how', 'st1'), [zs(1, -0.9, 2.4, 3.9), zt(1)], [zs(1, -0.6, 2.3, 3.6), zt(1)], 42, 0.35, 0.85);
    {
      const sp = sub('how', 'st2');
      const l = sp.p1 - sp.p0;
      push(sp.p0 + l * 0.25, zs(2, 1.6, 3.1, 3.2), zt(2, 1.05), 44);
      push(sp.p0 + l * 0.55, zs(2, 0.2, 2.8, 3.0), zt(2, 1.2), 44);
      push(sp.p0 + l * 0.85, zs(2, -1.5, 2.6, 2.9), zt(2, 1.15), 44);
    }
    hold(sub('how', 'st3'), [zs(3, 0.9, 2.4, 3.9), zt(3)], [zs(3, 0.6, 2.3, 3.6), zt(3)], 42, 0.35, 0.85);
    hold(sub('how', 'st4'), [zs(4, 0.9, 2.3, 4.1), zt(4)], [zs(4, 0.6, 2.2, 3.8), zt(4, 1.1)], 42, 0.35, 0.85);
    hold(sub('how', 'st5'), [zs(5, 0, 2.3, 4.6), zt(5, 1.3)], [zs(5, 0.3, 2.2, 4.3), zt(5, 1.3)], 44, 0.35, 0.85);
    // المحطة ٤: الأعضاء
    const tm = W.team.subSpans;
    {
      const wsp = tm[0];
      const mA = (CONFIG.stations.angles[2] + CONFIG.stations.angles[3]) / 2;
      push(lerp(wsp.p0, wsp.p1, 0.35), stationFrame(mA, CONFIG.stations.walkRadius).c.setY(2.0), stationFrame(mA + 18, CONFIG.stations.radius - 2).c.setY(1.7), 46);
      push(wsp.p1 - (wsp.p1 - wsp.p0) * 0.1, S(3, 0.1, 1.85, 6.0), S(3, -0.15, 1.9, 0), 40);
      for (let i = 1; i < tm.length; i++) {
        const sp = tm[i];
        const o = (i % 2 ? 1 : -1) * 0.3;
        hold(sp, [S(3, o, 1.85, 5.9), S(3, -0.15, 1.9, 0)], [S(3, o + 0.12, 1.88, 5.8), S(3, -0.15, 1.9, 0)]);
      }
    }
    // المحطة ٥: الباقات
    {
      const X = [2.4, 0.8, -0.8, -2.4];
      const Hh = [1.3, 1.9, 2.5, 3.1];
      const intro = sub('plans', 'intro');
      const mA = (CONFIG.stations.angles[3] + CONFIG.stations.angles[4]) / 2;
      push(lerp(intro.p0, intro.p1, 0.3), stationFrame(mA, CONFIG.stations.walkRadius).c.setY(2.3), stationFrame(mA + 18, CONFIG.stations.radius - 2).c.setY(1.6), 46);
      push(lerp(intro.p0, intro.p1, 0.8), S(4, 0, 2.7, 7.6), S(4, 0, 1.5, -0.5), 44);
      for (let i = 0; i < 4; i++) {
        const sp = sub('plans', 'p' + i);
        hold(sp, [S(4, X[i] * 0.7 + 0.3, Hh[i] * 0.55 + 1.3, 4.6), S(4, X[i], Hh[i] * 0.72, -0.5)], [S(4, X[i] * 0.7 + 0.1, Hh[i] * 0.55 + 1.4, 4.4), S(4, X[i], Hh[i] * 0.75, -0.5)], 42);
      }
    }
    // الختام: لقطة واسعة للقاعة ثم يتقدم الشعار
    const ct = W.contact;
    push(lerp(ct.p0, ct.p1, 0.35), V(0, 13, -12), V(0, 1, 1), 52);
    push(lerp(ct.p0, ct.p1, 0.75), V(0, 17.5, -10.5), V(0, 2.4, 0.5), 54);
    push(1, V(0, 17.8, -10.2), V(0, 2.6, 0.4), 54);
    K.sort((a, b) => a.p - b.p);
    // الجوال: مسافة أبعد وعدسة أوسع ليظهر الرجل والشاشة معاً
    if (narrow) {
      for (const k of K) {
        const far = k.p < W.entry.p0 || k.p > W.contact.p0 + 0.002 ? 1.12 : 1.42;
        k.pos = k.tgt.clone().add(k.pos.clone().sub(k.tgt).multiplyScalar(far));
        k.fov = Math.min(66, k.fov + 12);
      }
    }
    return K;
  }

  const tmpA = V();
  const tmpB = V();
  function poseAt(p, out) {
    const K = KEYS;
    let i = 0;
    while (i < K.length - 1 && K[i + 1].p <= p) i++;
    const a = K[i];
    const b = K[Math.min(i + 1, K.length - 1)];
    const t = b.p > a.p ? easeIO(clamp((p - a.p) / (b.p - a.p))) : 0;
    const ra = Math.hypot(a.pos.x, a.pos.z);
    const rb = Math.hypot(b.pos.x, b.pos.z);
    if (a.piv && a.piv === b.piv) {
      // دوران حول المحامي (أقصر قوس)
      const c = a.piv;
      const aa = Math.atan2(a.pos.x - c.x, a.pos.z - c.z);
      let ab = Math.atan2(b.pos.x - c.x, b.pos.z - c.z);
      while (ab - aa > Math.PI) ab -= Math.PI * 2;
      while (ab - aa < -Math.PI) ab += Math.PI * 2;
      const an = lerp(aa, ab, t);
      const r = lerp(Math.hypot(a.pos.x - c.x, a.pos.z - c.z), Math.hypot(b.pos.x - c.x, b.pos.z - c.z), t);
      out.pos.set(c.x + Math.sin(an) * r, lerp(a.pos.y, b.pos.y, t), c.z + Math.cos(an) * r);
      // نقطة النظر تدور معها أيضاً
      const ta = Math.atan2(a.tgt.x - c.x, a.tgt.z - c.z);
      let tb = Math.atan2(b.tgt.x - c.x, b.tgt.z - c.z);
      while (tb - ta > Math.PI) tb -= Math.PI * 2;
      while (tb - ta < -Math.PI) tb += Math.PI * 2;
      const tan = lerp(ta, tb, t);
      const tr = lerp(Math.hypot(a.tgt.x - c.x, a.tgt.z - c.z), Math.hypot(b.tgt.x - c.x, b.tgt.z - c.z), t);
      out.tgt.set(c.x + Math.sin(tan) * tr, lerp(a.tgt.y, b.tgt.y, t), c.z + Math.cos(tan) * tr);
      out.fov = lerp(a.fov, b.fov, t);
      return out;
    } else if (ra > 2.5 && rb > 2.5 && Math.abs(ra - rb) < 4) {
      // حركة على مسار دائري حول مركز القاعة (dolly على المسار الذهبي)
      const aa = Math.atan2(a.pos.x, a.pos.z);
      let ab = Math.atan2(b.pos.x, b.pos.z);
      while (ab - aa > Math.PI) ab -= Math.PI * 2;
      while (ab - aa < -Math.PI) ab += Math.PI * 2;
      const an = lerp(aa, ab, t);
      const r = lerp(ra, rb, t);
      out.pos.set(Math.sin(an) * r, lerp(a.pos.y, b.pos.y, t), Math.cos(an) * r);
    } else out.pos.lerpVectors(a.pos, b.pos, t);
    out.tgt.lerpVectors(a.tgt, b.tgt, t);
    out.fov = lerp(a.fov, b.fov, t);
    return out;
  }
  // الوضع الهادئ: أقرب منطقة ثبات
  function calmAnchor(p) {
    const K = KEYS;
    let best = K[0];
    let bd = 9;
    for (let i = 0; i < K.length - 1; i++) {
      const m = (K[i].p + K[i + 1].p) / 2;
      const d = Math.abs(p - m);
      if (d < bd) {
        bd = d;
        best = { p: m, i };
      }
    }
    return best.p ?? 0;
  }

  // =====================================================================
  // الحالة الحية
  // =====================================================================
  const cam = { pos: V(0, 3.3, -9), tgt: V(0, 3.2, 0), fov: 36 };
  const cur = { pos: V(0, 3.3, -9), tgt: V(0, 3.2, 0), fov: 36 };
  let lang = 'ar';
  let narrow = false;
  let size = { w: 1, h: 1 };
  const view = { x: 0, y: 0 };
  let composer = null;
  let bloom = null;

  function setupComposer() {
    if (tier < 2) {
      composer = null;
      return;
    }
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(size.w, size.h), 0.55, 0.6, 0.82);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    composer.setSize(size.w, size.h);
  }

  function resize(w, h) {
    size = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const n = w / h < 0.9;
    if (n !== narrow || !KEYS.length) {
      narrow = n;
      KEYS = buildKeys(narrow);
    }
    if (composer) composer.setSize(w, h);
  }

  function setTier(t) {
    tier = t;
    renderer.setPixelRatio(dprFor(t));
    dGeo.setDrawRange(0, t === 2 ? DUST_N : t === 1 ? 800 : 300);
    dustU.uSize.value = 26 * renderer.getPixelRatio();
    cones.visible = t > 0;
    setupComposer();
    resize(size.w, size.h);
  }

  // ---------------- رسم الشاشات حسب الحالة ----------------
  const today = { count: -1, pulse: -1 };
  function todayDate(l) {
    const d = new Date();
    try {
      const g = new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-gregory-nu-arab' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
      const hj = new Intl.DateTimeFormat(l === 'ar' ? 'ar-SA-u-ca-islamic-umalqura-nu-arab' : 'en-u-ca-islamic-umalqura', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
      return `${g} — ${hj}`;
    } catch (e) {
      return d.toDateString();
    }
  }

  // نقطة قصيرة واضحة: بلا التفاصيل بين القوسين
  const shortPoint = (x) => String(x).replace(/\s*[(（][^)）]*[)）]\s*/g, ' ').trim();
  const featurePoints = (x) => {
    const parts = String(x).split(/[،؛:.]|, |; /).map((v) => v.trim()).filter((v) => v.length > 3);
    return parts.slice(0, 4);
  };
  function screen1Content(loc) {
    const C = CONTENT[lang];
    const S = C.services;
    if (loc.ch === 'services' && loc.sub && loc.sub[0] === 's') {
      const i = +loc.sub.slice(1);
      const it = S.items[i];
      return {
        key: `${lang}:svc:${i}`,
        mode: 'item',
        icon: it.icon,
        draw: (ctx) => SC.drawItem(ctx, lang, { kicker: S.title, title: it.name, text: it.def, bullets: it.includes, num: pad2(i + 1, lang) }),
        cards: it.includes.slice(0, 4).map((x, j) => ({ num: digits(j + 1, lang), text: shortPoint(x) })),
      };
    }
    const active = loc.ch === 'services' && loc.sub === 'intro' ? Math.min(4, Math.floor(clamp((loc.subT - 0.3) / 0.6) * 5)) : -1;
    return {
      key: `${lang}:list:${active}`,
      mode: 'list',
      active,
      cards: active >= 0 ? [{ icon: S.items[active].icon, text: S.items[active].name }] : null,
      cardLayout: 'row',
      soft: true,
      rowY: SC.LIST.y0 + Math.max(0, active) * SC.LIST.step,
      draw: (ctx) => SC.drawList(ctx, lang, { title: S.title, sub: C.brand.name, rows: S.items.map((x) => ({ icon: x.icon, text: x.name })), active }),
    };
  }
  function screen2Content(loc) {
    const C = CONTENT[lang];
    const W = C.why;
    if (loc.ch === 'why' && loc.sub && loc.sub[0] === 'f') {
      const i = +loc.sub.slice(1);
      const f = W.features[i];
      return {
        key: `${lang}:feat:${i}`,
        mode: 'item',
        icon: f.icon,
        draw: (ctx) => SC.drawItem(ctx, lang, { kicker: W.title, title: f.name, text: f.text, bullets: [], num: pad2(i + 1, lang) }),
        cards: featurePoints(f.text).map((x, j) => ({ num: digits(j + 1, lang), text: x })),
      };
    }
    if (loc.ch === 'why' && (loc.sub === 'today' || loc.sub === 'commit')) {
      const count = loc.sub === 'commit' ? 6 : Math.min(6, Math.floor(clamp(loc.subT / 0.7) * 6.99));
      return {
        key: `${lang}:today`,
        mode: 'today',
        count,
        draw: (ctx) => SC.drawToday(ctx, lang, { title: W.today.title, date: todayDate(lang), cards: W.today.cards, labels: W.today.status, count: today.count, pulse: today.pulse }),
      };
    }
    const fa = loc.ch === 'why' && loc.sub === 'open' ? Math.min(4, Math.floor(clamp((loc.subT - 0.3) / 0.6) * 5)) : -1;
    return {
      key: `${lang}:flist:${fa}`,
      mode: 'list',
      active: fa,
      cards: fa >= 0 ? [{ icon: W.features[fa].icon, text: W.features[fa].name }] : null,
      cardLayout: 'row',
      soft: true,
      rowY: SC.LIST.y0 + Math.max(0, fa) * SC.LIST.step,
      draw: (ctx) => SC.drawList(ctx, lang, { title: W.title, sub: W.opening, rows: W.features.map((x) => ({ icon: x.icon, text: x.name })), active: fa }),
    };
  }

  function setIcon(set, name, t) {
    if (set.iconName === name) return;
    set.iconName = name;
    if (set.icon) set.iconHolder.remove(set.icon);
    set.icon = null;
    if (!name) return;
    set.icon = iconMesh(name, 0.62);
    set.icon.userData.born = t;
    set.iconHolder.add(set.icon);
  }

  // موضع صف داخل الشاشة (للشعاع والنقر)
  function rowLocal(screen, y, xFrac) {
    return V((xFrac - 0.5) * screen.w, (0.5 - y / SC.SH) * screen.h, 0.02);
  }

  // ---------------------------------------------------------------------
  // التحديث لكل إطار
  // ---------------------------------------------------------------------
  const tmpPose = { pos: V(), tgt: V(), fov: 40 };
  let calmP = null;
  let calmFade = 0;
  let calmSwap = null;
  const camPrev = V();

  function update(st) {
    const { p, t, dt, loc } = st;
    for (const m of mixers) m.update(Math.min(dt, 0.05));
    lang = st.lang;
    if (KEYS.length && keysLang !== lang) KEYS = buildKeys(narrow);
    // ----- الكاميرا -----
    if (st.calm) {
      const anc = calmAnchor(p);
      if (calmP === null) calmP = anc;
      if (Math.abs(anc - calmP) > 1e-6 && calmSwap === null) calmSwap = anc;
      if (calmSwap !== null) {
        calmFade = Math.min(1, calmFade + dt * 3.2);
        if (calmFade >= 1) {
          calmP = calmSwap;
          calmSwap = null;
          poseAt(calmP, tmpPose);
          cur.pos.copy(tmpPose.pos);
          cur.tgt.copy(tmpPose.tgt);
          cur.fov = tmpPose.fov;
        }
      } else calmFade = Math.max(0, calmFade - dt * 2.4);
      poseAt(calmP, tmpPose);
      cur.pos.lerp(tmpPose.pos, 1 - Math.exp(-dt * 6));
      cur.tgt.lerp(tmpPose.tgt, 1 - Math.exp(-dt * 6));
      cur.fov = lerp(cur.fov, tmpPose.fov, 1 - Math.exp(-dt * 6));
    } else {
      calmP = null;
      calmSwap = null;
      calmFade = Math.max(0, calmFade - dt * 3);
      poseAt(p, tmpPose);
      cur.pos.copy(tmpPose.pos);
      cur.tgt.copy(tmpPose.tgt);
      cur.fov = tmpPose.fov;
    }
    camera.position.copy(cur.pos);
    // تنفّس خفيف جداً (بلا اهتزاز)
    if (!st.calm) camera.position.y += Math.sin(t * 0.5) * 0.015;
    camera.lookAt(cur.tgt);
    camera.fov = cur.fov;
    // إزاحة مركز الصورة لترك مساحة للوحات النص
    const tx = st.side * 0.2 * size.w;
    const ty = st.sheet * 0.19 * size.h;
    const k = 1 - Math.exp(-dt * 4);
    view.x = lerp(view.x, tx, k);
    view.y = lerp(view.y, ty, k);
    if (Math.abs(view.x) > 0.5 || Math.abs(view.y) > 0.5) camera.setViewOffset(size.w, size.h, view.x, view.y, size.w, size.h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camPrev.copy(camera.position);

    const ch = loc.ch;
    const W = CH.byId;
    const inRange = (a, b) => p >= a && p <= b;

    // ----- القاعة -----
    floorU.uTime.value = t;
    floorU.uIgnite.value = smooth(lerp(W.entry.p0, W.entry.p1, 0.45), W.entry.p1 + 0.02, p);
    const walking = ch === 'walk' || (ch === 'how' && loc.sub === 'title') || (ch === 'team' && loc.sub === 'walk') || (ch === 'plans' && loc.sub === 'intro');
    floorU.uPath.value = lerp(floorU.uPath.value, walking ? 1 : 0.15, 1 - Math.exp(-dt * 2));
    const fin = smooth(W.contact.p0, lerp(W.contact.p0, W.contact.p1, 0.5), p);
    floorU.uAll.value = fin * 0.9;
    const stAct = [
      smooth(W.entry.p1 - 0.01, W.services.p0 + 0.01, p) * (1 - smooth(W.walk.p0, W.walk.p1, p)),
      smooth(W.walk.p0, W.walk.p1, p) * (1 - smooth(W.how.p0, W.how.p0 + 0.01, p)),
      smooth(W.how.p0, W.how.p0 + 0.01, p) * (1 - smooth(W.team.p0, W.team.p0 + 0.01, p)),
      smooth(W.team.p0, W.team.p0 + 0.012, p) * (1 - smooth(W.plans.p0, W.plans.p0 + 0.01, p)),
      smooth(W.plans.p0, W.plans.p0 + 0.015, p) * (1 - smooth(W.contact.p0, W.contact.p0 + 0.02, p)),
    ];
    stAct.forEach((v, i) => {
      floorU.uStGlow.value[i] = v;
      stLights[i].intensity = (v * 9 + fin * 4) * (st.ignite ?? 1);
    });
    dustU.uTime.value = st.calm ? t * 0.4 : t;
    coneMat.uniforms.uOpacity.value = 0.5 + floorU.uIgnite.value * 0.5;

    // الشعار العائم: يواجه الكاميرا، يتلاشى حين نعبره، ويتقدّم في الختام
    const camDist = camera.position.distanceTo(emblemGroup.position);
    const fadeNear = smooth(0.7, 2.6, camDist);
    emblemGroup.position.set(0, 3.25 + Math.sin(t * 0.7) * 0.06, 0);
    if (fin > 0) emblemGroup.position.lerp(camera.position.clone().lerp(V(0, 3.25, 0), 0.62), smooth(lerp(W.contact.p0, W.contact.p1, 0.45), W.contact.p1, p) * 0.85);
    emblemGroup.quaternion.copy(camera.quaternion);
    emblemMat.opacity = fadeNear * (p < W.entry.p1 ? 1 : 0.75 + fin * 0.25);
    emblemGlow.material.uniforms.uOpacity.value = 0.3 * fadeNear + fin * 0.25;
    emblemRing.rotation.z = t * 0.1;

    // ----- المحطة ١ -----
    const vis1 = smooth(lerp(W.entry.p0, W.entry.p1, 0.62), W.entry.p1, p) * (1 - smooth(W.walk.p0, lerp(W.walk.p0, W.walk.p1, 0.45), p));
    const c1 = screen1Content(loc);
    if (c1.soft && set1.screen.key && set1.screen.key.startsWith(`${lang}:list`)) {
      if (set1.screen.key !== c1.key) set1.screen.redraw(c1.key, c1.draw);
    }
    else set1.screen.request(c1.key, c1.draw);
    updateSet(set1, vis1, c1, st, t, dt);

    // ----- المحطة ٢ -----
    const vis2 = smooth(lerp(W.walk.p0, W.walk.p1, 0.55), W.walk.p1, p) * (1 - smooth(W.how.p0, lerp(W.how.p0, W.how.p1, 0.06), p));
    const c2 = screen2Content(loc);
    if (c2.mode === 'today') {
      if (c2.count !== today.count) {
        if (c2.count > today.count && today.count >= 0) {
          today.pulse = c2.count - 1;
          st.onAlert && st.onAlert();
        }
        today.count = c2.count;
        if (set2.screen.key === c2.key) set2.screen.redraw(c2.key, c2.draw);
      }
    } else today.count = -1;
    if (c2.soft && set2.screen.key && set2.screen.key.startsWith(`${lang}:flist`)) {
      if (set2.screen.key !== c2.key) set2.screen.redraw(c2.key, c2.draw);
    } else set2.screen.request(c2.key, c2.draw);
    updateSet(set2, vis2, c2, st, t, dt);

    // الشعاع: من المقدّم النشط
    const act = vis1 > vis2 ? set1 : set2;
    const actC = vis1 > vis2 ? c1 : c2;
    const actVis = Math.max(vis1, vis2);
    if (actVis > 0.05 && act.screen.uniforms.uBoot.value > 0.6) {
      const tip = act.presenter.plane.localToWorld(act.presenter.tipLocal.clone());
      let tl;
      const rtl = lang === 'ar';
      if (actC.mode === 'list') {
        const i = actC.active >= 0 ? actC.active : Math.floor((t * 0.6) % 5);
        tl = rowLocal(act.screen, SC.LIST.y0 + i * SC.LIST.step, rtl ? 0.82 : 0.2);
      } else if (actC.mode === 'today') {
        const i = Math.max(0, today.count - 1);
        tl = rowLocal(act.screen, SC.TODAY.y0 + i * SC.TODAY.step + SC.TODAY.h / 2, rtl ? 0.84 : 0.16);
      } else tl = act.iconHolder.position.clone();
      let target = act.screen.group.localToWorld(tl);
      // يشير المحامي إلى أحدث بطاقة خرجت من الشاشة
      const shown = act.cards.filter((c) => c.mesh.visible && c.on > 0.6);
      if (shown.length) {
        const c = shown[shown.length - 1];
        // الحافة الأقرب للمحامي (يمين الكاميرا)
        target = c.mesh.localToWorld(V(CARD_WW * 0.5 * (rtl ? 1 : -1), 0, 0.01));
      }
      const d = target.clone().sub(tip);
      beam.position.copy(tip);
      beam.lookAt(target);
      beam.scale.set(1, 1, d.length());
      beamU.uOpacity.value = actVis * 0.85;
      beamU.uTime.value = t;
      pulse.position.copy(target);
      pulse.quaternion.copy(camera.quaternion);
      const kk = (t * 1.1) % 1;
      pulse.scale.setScalar(0.6 + kk * 1.6);
      pulseU.uOpacity.value = actVis * (1 - kk);
      tipGlow.position.copy(tip);
      tipGlow.quaternion.copy(camera.quaternion);
      tipGlow.material.uniforms.uOpacity.value = actVis * 0.9;
    } else {
      beamU.uOpacity.value = 0;
      pulseU.uOpacity.value = 0;
      tipGlow.material.uniforms.uOpacity.value = 0;
    }

    // ----- المحطة ٣ -----
    if (office) updateOffice(st, p, loc, t, dt);
    // ----- المحطة ٤ -----
    if (teamSet) {
      const vt = smooth(W.team.p0, W.team.subSpans[0].p1 - 0.004, p) * (1 - smooth(W.plans.p0, W.plans.p0 + 0.012, p));
      const C = CONTENT[lang];
      const m = C.team.members[0];
      teamSet.screen.request(`${lang}:team`, (ctx) =>
        SC.drawTeam(ctx, lang, { title: C.team.title, name: m.name, role: m.role, badges: m.badges, license: C.license.badge }),
      );
      teamSet.screen.update(dt, t, vt);
      const rtl = lang === 'ar';
      teamSet.photo.position.set((rtl ? -0.27 : 0.27) * teamSet.screen.w, 0, 0.02);
      const rv = smooth(0.55, 0.95, teamSet.screen.uniforms.uBoot.value) * vt;
      teamSet.photoMat.opacity = rv;
      teamSet.photo.scale.setScalar(0.85 + 0.15 * rv);
      teamSet.flash.material.uniforms.uOpacity.value = Math.sin(clamp(rv) * Math.PI) * 0.9;
    }
    // ----- المحطة ٥ -----
    if (plansSet) {
      const vp = smooth(W.plans.p0, W.plans.p0 + 0.02, p);
      plansSet.cols.forEach((c, i) => {
        const on = st.activePlan === i ? 1 : 0;
        c.on = lerp(c.on ?? 0, on, 1 - Math.exp(-dt * 4));
        c.mat.emissiveIntensity = c.on * 0.55;
        c.mat.opacity = 0.32 + c.on * 0.25;
        c.edgeMat.opacity = 0.45 + c.on * 0.55;
        c.core.material.uniforms.uOpacity.value = 0.08 + c.on * 0.4;
        c.halo.material.uniforms.uOpacity.value = 0.12 + c.on * 0.55;
        c.icon.rotation.y = Math.sin(t * 0.6 + i) * 0.5 + (st.calm ? 0 : t * 0.0);
        c.icon.position.y = c.h + 0.65 + Math.sin(t * 1.2 + i) * 0.05;
      });
      plansSet.vis = vp;
    }
  }

  const wrapPI = (d) => {
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  };
  const tmpDir = V();
  const tmpTo = V();
  const cP0 = V();
  const cP1 = V();
  const easeOutBack = (x) => 1 + 2.2 * Math.pow(x - 1, 3) + 1.2 * Math.pow(x - 1, 2);

  function updateSet(set, vis, content, st, t, dt) {
    set.screen.update(dt, t, vis, () => st.onBoot && st.onBoot());
    const pr = set.presenter;
    pr.uniforms.uOpacity.value = vis;
    pr.uniforms.uTime.value = t;
    pr.uniforms.uReveal.value = lerp(-0.05, 1.12, smooth(0, 0.9, vis));
    pr.shadow.material.opacity = vis * 0.85;
    pr.group.visible = vis > 0.003;
    // المحامي يواجه عدسة الكاميرا، ومن الخلف يظهر ظهره، ومن الجانبين يستدير
    const to = tmpTo.copy(camera.position).sub(pr.group.position);
    const yawCam = Math.atan2(to.x, to.z);
    const phi = wrapPI(yawCam - set.baseYaw);
    const sx = set.holo ? 1 : 0.4 + 0.6 * Math.pow(Math.abs(Math.cos(phi)), 0.8);
    const mir = lang === 'ar' ? 1 : -1;
    if (set.model) {
      // جسم حقيقي: يلتفت قليلاً نحو الزائر فقط، فيظهر ظهره وجانباه فعلاً مع دوران الكاميرا
      const turn = clamp(phi, -25 * DEG, 25 * DEG) * (1 - smooth(60 * DEG, 120 * DEG, Math.abs(phi)));
      pr.group.rotation.y = set.baseYaw + turn;
      pr.model.visible = vis > 0.02;
      pr.model.scale.setScalar(lerp(0.97, 1, smooth(0, 1, vis)));
    } else {
      pr.group.rotation.y = yawCam;
      pr.group.scale.x = sx * mir;
      pr.uniforms.uBack.value = set.holo ? 0 : smooth(80 * DEG, 100 * DEG, Math.abs(phi));
    }
    // المنصة (الشاشة والبطاقات) تدور مع الزائر حول المحامي
    // تتبع اتجاه نظر الكاميرا لتبقى الشاشة موازية للعدسة (قريبة أو بعيدة)
    camera.getWorldDirection(tmpDir);
    const yawView = Math.atan2(-tmpDir.x, -tmpDir.z);
    set.rigYaw += wrapPI(yawView - set.rigYaw) * (1 - Math.exp(-dt * 8));
    set.rig.rotation.y = set.rigYaw;
    const sx_ = (narrow ? SCR_NARROW_X : SCR.x) * mir;
    set.screen.group.position.x = sx_;
    set.screen.group.rotation.y = 0.12 * mir;
    if (set.screen.mirror) set.screen.mirror.position.x = sx_;
    // الأيقونة المجسّمة
    const rtl = lang === 'ar';
    setIcon(set, content.mode === 'item' && vis > 0.05 && !set.screen.pending ? content.icon : null, t);
    if (set.icon) {
      set.iconHolder.position.set((rtl ? -0.3 : 0.3) * set.screen.w, 0.05, 0.28);
      const age = clamp((t - set.icon.userData.born) / 0.9);
      const s = 0.62 * easeIO(age) * vis * smooth(0.5, 1, set.screen.uniforms.uBoot.value);
      set.icon.scale.setScalar(Math.max(0.0001, s));
      set.icon.rotation.y = Math.sin(t * 0.7) * 0.45;
      set.icon.position.y = Math.sin(t * 1.1) * 0.03;
    }
    // ----- البطاقات المكبّرة -----
    const cards = content.cards || null;
    const ready = vis > 0.05 && !set.screen.pending && set.screen.key === content.key && set.screen.uniforms.uBoot.value > 0.55;
    const ckey = cards ? `${content.key}:c` : null;
    if (ready && ckey !== set.cardsKey) {
      // أعِد الرسم فقط بعد انسحاب البطاقات السابقة
      if (set.cards.every((c) => c.on < 0.05)) {
        set.cardsKey = ckey;
        set.cardsBorn = t;
        set.cardsData = cards ? { layout: content.cardLayout, rowY: content.rowY } : null;
        if (cards)
          cards.slice(0, 4).forEach((cd, i) => {
            SC.drawCard(set.cards[i].ctx, lang, cd);
            set.cards[i].tex.needsUpdate = true;
          });
        set.cards.forEach((c, i) => (c.n = cards ? (i < cards.length ? 1 : 0) : 0));
      }
    }
    const live = ready && ckey === set.cardsKey && set.cardsData;
    const W2 = set.screen.w;
    const H2 = set.screen.h;
    set.cards.forEach((c, i) => {
      const go = live && c.n && t - set.cardsBorn > 0.35 + i * 0.32;
      c.on = clamp(c.on + (go ? dt * 1.6 : -dt * 3.5));
      const vis_ = c.on > 0.001 && vis > 0.01;
      c.mesh.visible = vis_;
      if (!vis_ || !set.cardsData) return;
      const e = easeOutBack(c.on);
      const p0 = cP0;
      const p1 = cP1;
      let s1;
      if (set.cardsData.layout === 'row') {
        // صف القائمة النشط يخرج من مكانه مكبّراً نحو الزائر
        const y = (0.5 - set.cardsData.rowY / SC.SH) * H2;
        p0.set(0, y, 0.02);
        p1.set(0, y, 0.75);
        s1 = 1.45;
      } else {
        const cx = (rtl ? 0.16 : -0.16) * W2;
        p0.set(cx, -0.55, 0.02);
        p1.set(cx, -0.26 - i * 0.37, 0.62 + i * 0.04);
        s1 = 1;
      }
      c.mesh.position.lerpVectors(p0, p1, e);
      c.mesh.position.y += Math.sin(t * 1.3 + i) * 0.012 * c.on;
      c.mesh.scale.setScalar(Math.max(0.001, lerp(0.35, s1, e)));
      c.mat.opacity = smooth(0, 0.35, c.on) * vis;
    });
  }

  function updateOffice(st, p, loc, t, dt) {
    const o = office;
    const W = CH.byId;
    const vis = smooth(W.how.p0 - 0.004, W.how.p0 + 0.012, p) * (1 - smooth(W.team.p0 + 0.004, W.team.subSpans[0].p1, p));
    o.root.visible = vis > 0.003;
    offSpot.intensity = vis * 150;
    offFill.intensity = vis * 70;
    if (vis > 0.003 && !o.shadowDone) {
      offSpot.shadow.needsUpdate = true;
      o.shadowDone = true;
    }
    if (!o.root.visible) return;
    let step = -1;
    let stepT = 0;
    if (loc.ch === 'how' && loc.sub && loc.sub.startsWith('st')) {
      step = +loc.sub.slice(2);
      stepT = loc.subT;
    } else if (loc.ch === 'how') step = -1;
    else step = 5;
    o.mats.forEach((m, i) => {
      m.uniforms.uOpacity.value = vis;
      m.uniforms.uTime.value = t;
      const hi = i === step || i === st.pickedRole ? 1 : 0;
      m.uniforms.uHi.value = lerp(m.uniforms.uHi.value, hi, 1 - Math.exp(-dt * 4));
    });
    o.labels.forEach((l, i) => {
      const on = i === step || i === st.pickedRole;
      l.sp.material.opacity = vis * (on ? 1 : 0.4);
      const sc = on ? 1.1 : 0.85;
      l.sp.scale.set(1.35 * sc, 0.3 * sc, 1);
    });
    o.monitors.forEach((m) => (m.material.opacity = vis * 0.9));
    o.pages.forEach((pg, i) => {
      pg.material.uniforms.uOpacity.value = vis * (step === 3 ? 0.5 : 0.18);
      pg.position.y = pg.userData.y0 ?? (pg.userData.y0 = pg.position.y);
      pg.position.y = pg.userData.y0 + Math.sin(t * 1.3 + i) * 0.04;
    });
    if (o.benchIcon) o.benchIcon.rotation.y = Math.sin(t * 0.5) * 0.4;
    // الملف الذهبي ينتقل بين المحطات والكاميرا تتبعه
    const Z = o.zonesLocal;
    const deskY = [1.1, 0.8, 0.82, 0.8, 1.1, 0.8];
    const dz = [0.75, 0.1, 0, 0.1, 0.55, 0.25];
    const zp = (i) => o.L(Z[i].x + (i === 2 || i === 4 ? (i === 4 ? 0.2 : 0) : 0.15), deskY[i], Z[i].z + dz[i]);
    let pos;
    if (step < 0) {
      pos = zp(0).add(V(0, 0.35 + Math.sin(t * 1.5) * 0.04, 0));
    } else {
      const prev = Math.max(0, step - 1);
      const k = step === 0 ? 1 : easeIO(clamp(stepT / 0.3));
      const a = zp(prev);
      const b = zp(step);
      pos = a.clone().lerp(b, k);
      pos.y += Math.sin(k * Math.PI) * 0.7 + 0.03;
    }
    o.file.position.lerp(pos, 1 - Math.exp(-dt * 8));
    o.file.rotation.y = Math.sin(t * 0.8) * 0.3;
    const open = step === 2 ? smooth(0.22, 0.4, stepT) * (1 - smooth(0.9, 1, stepT)) : 0;
    o.lid.rotation.x = -open * 1.9;
    o.timeline.scale.setScalar(Math.max(0.001, open));
    o.docs.forEach((d, i) => {
      const a = smooth(0.3 + i * 0.08, 0.42 + i * 0.08, stepT) * open;
      d.userData.page.material.opacity = a * 0.85;
      d.userData.lines.material.uniforms.uOpacity.value = a * 0.9;
      d.rotation.y = Math.sin(t * 0.9 + i) * 0.35;
      d.position.y = 0.32 + (i % 2) * 0.12 + Math.sin(t * 1.2 + i) * 0.03;
    });
  }

  // ---------------------------------------------------------------------
  // اللغة: إعادة رسم كل النصوص فوراً
  // ---------------------------------------------------------------------
  function setLang(l) {
    lang = l;
    set1.screen.key = null;
    set2.screen.key = null;
    today.count = -1;
    if (teamSet) teamSet.screen.key = null;
    if (office) office.drawLabels(l);
  }

  // ---------------------------------------------------------------------
  // النقر داخل المشهد
  // ---------------------------------------------------------------------
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pick(clientX, clientY, rect) {
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const targets = [];
    if (set1.screen.vis > 0.5) targets.push(set1.screen.mesh);
    if (set2.screen.vis > 0.5) targets.push(set2.screen.mesh);
    if (office && office.root.visible) targets.push(...office.hits);
    const hit = ray.intersectObjects(targets, false)[0];
    if (!hit) return null;
    if (hit.object.userData.role) return { type: 'role', role: hit.object.userData.role, idx: hit.object.userData.idx };
    const isOne = hit.object === set1.screen.mesh;
    const set = isOne ? set1 : set2;
    if (!set.screen.key || !set.screen.key.includes('list')) return { type: 'screen', which: isOne ? 1 : 2 };
    const y = (1 - hit.uv.y) * SC.SH;
    const i = Math.round((y - SC.LIST.y0) / SC.LIST.step);
    if (i >= 0 && i < 5 && Math.abs(y - (SC.LIST.y0 + i * SC.LIST.step)) < SC.LIST.h / 2 + 6) return { type: 'goto', token: isOne ? `services:s${i}` : `why:f${i}` };
    return null;
  }

  // ---------------------------------------------------------------------
  // الإنشاء الكسول للمحطات البعيدة
  // ---------------------------------------------------------------------
  function buildRest() {
    if (!office) {
      office = buildOffice();
      office.drawLabels(lang);
      office.root.visible = false;
    }
    if (!teamSet) teamSet = buildTeam();
    if (!plansSet) plansSet = buildPlans();
    // تجميع الشيدرات مسبقاً حتى لا يتوقف العرض عند أول ظهور للمكتب
    if (renderer.compileAsync && !precompiled) {
      precompiled = true;
      const vis = [office.root, teamSet.root, plansSet.root].filter(Boolean).map((r) => [r, r.visible]);
      vis.forEach(([r]) => (r.visible = true));
      renderer.compileAsync(scene, camera).catch(() => {});
      vis.forEach(([r, v]) => (r.visible = v));
    }
  }
  let precompiled = false;

  function render() {
    if (composer) composer.render();
    else renderer.render(scene, camera);
  }

  setupComposer();
  setTier(tier);

  return {
    renderer,
    camera,
    resize,
    update,
    render,
    pick,
    setLang,
    setTier,
    buildRest,
    get tier() {
      return tier;
    },
    get calmFade() {
      return calmFade;
    },
    todayDate,
  };
}
