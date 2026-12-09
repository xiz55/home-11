// أثاث المكتب الواقعي: خامات PBR مولّدة إجرائياً (خشب جوز، رخام، جلد، معدن)
// كل القطع بالمتر، والواجهة الأمامية نحو +z.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// دمج قطعة أثاث ثابتة: شبكة واحدة لكل خامة (عدد رسم أقل بكثير)
const KEEP = new Set(['position', 'normal', 'uv']);
function bake(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const buckets = new Map();
  const kept = [];
  group.traverse((m) => {
    if (!m.isMesh) return;
    if (m.isInstancedMesh || m.userData.keep) {
      kept.push(m);
      return;
    }
    let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!KEEP.has(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) return;
    g.applyMatrix4(inv.clone().multiply(m.matrixWorld));
    const key = m.material.uuid;
    if (!buckets.has(key)) buckets.set(key, { mat: m.material, list: [], cast: m.castShadow, recv: m.receiveShadow, order: m.renderOrder });
    buckets.get(key).list.push(g);
  });
  const out = new THREE.Group();
  for (const b of buckets.values()) {
    const merged = mergeGeometries(b.list, false);
    b.list.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, b.mat);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.renderOrder = b.order;
    out.add(mesh);
  }
  for (const m of kept) {
    m.updateMatrixWorld(true);
    const mm = inv.clone().multiply(m.matrixWorld);
    m.parent.remove(m);
    mm.decompose(m.position, m.quaternion, m.scale);
    out.add(m);
  }
  out.userData = { ...group.userData };
  return out;
}

// ---------------------------------------------------------------------
// ضوضاء بسيطة للخامات
// ---------------------------------------------------------------------
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi);
  const b = hash(xi + 1, yi);
  const c = hash(xi, yi + 1);
  const d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4) {
  let s = 0;
  let a = 0.5;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x, y);
    x *= 2.03;
    y *= 2.03;
    a *= 0.5;
  }
  return s;
}

function canvasTexture(size, fill, srgb = true) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  fill(img.data, size);
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// خشب الجوز: عروق طولية متموجة مع حلقات خفيفة
function walnutMaps() {
  const S = 512;
  const map = canvasTexture(S, (d, n) => {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = x / n;
        const v = y / n;
        // عروق ناعمة قليلة التباين + بقع لونية واسعة (خشب جوز مصقول)
        const warp = fbm(u * 2, v * 6) * 1.4;
        const g = Math.sin((u * 9 + warp) * Math.PI * 2);
        const fine = fbm(u * 120, v * 3, 3);
        const patch = fbm(u * 2.5 + 7, v * 2.5, 3);
        let t = 0.5 + 0.1 * g + 0.16 * (fine - 0.5) + 0.35 * (patch - 0.5);
        t = Math.min(1, Math.max(0, t));
        const i = (y * n + x) * 4;
        d[i] = 70 + t * 46;
        d[i + 1] = 42 + t * 28;
        d[i + 2] = 26 + t * 14;
        d[i + 3] = 255;
      }
  });
  const rough = canvasTexture(
    S,
    (d, n) => {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const r = 90 + fbm((x / n) * 40, (y / n) * 3, 3) * 70;
          const i = (y * n + x) * 4;
          d[i] = d[i + 1] = d[i + 2] = r;
          d[i + 3] = 255;
        }
    },
    false,
  );
  return { map, rough };
}

// رخام أبيض بعروق رمادية ذهبية
function marbleMap() {
  return canvasTexture(512, (d, n) => {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = x / n;
        const v = y / n;
        const t = Math.abs(Math.sin((u * 3 + v * 2 + fbm(u * 4, v * 4, 5) * 3.2) * Math.PI));
        const vein = Math.pow(1 - t, 9);
        const vein2 = Math.pow(1 - Math.abs(Math.sin((u * 7 - v * 5 + fbm(u * 8 + 3, v * 8, 4) * 2.5) * Math.PI)), 22);
        const base = 232 + fbm(u * 10, v * 10, 3) * 18;
        const i = (y * n + x) * 4;
        d[i] = base - vein * 90 - vein2 * 40 + vein2 * 10;
        d[i + 1] = base - vein * 92 - vein2 * 45;
        d[i + 2] = base - vein * 95 - vein2 * 60 + 4;
        d[i + 3] = 255;
      }
  });
}

// تفاوت ناعم لخشونة الجلد
function leatherRough() {
  return canvasTexture(
    256,
    (d, n) => {
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const r = 110 + fbm((x / n) * 48, (y / n) * 48, 3) * 80;
          const i = (y * n + x) * 4;
          d[i] = d[i + 1] = d[i + 2] = r;
          d[i + 3] = 255;
        }
    },
    false,
  );
}

// سجادة كحلية بإطار ذهبي
function rugMap(round) {
  return canvasTexture(512, (d, n) => {
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const u = x / n - 0.5;
        const v = y / n - 0.5;
        const e = round ? 0.5 - Math.hypot(u, v) : Math.min(0.5 - Math.abs(u), 0.5 - Math.abs(v));
        const pile = fbm((x / n) * 90, (y / n) * 90, 2) * 14;
        let r = 14 + pile;
        let g = 24 + pile;
        let b = 52 + pile * 1.4;
        const band = (a, w) => e > a && e < a + w;
        if (band(0.022, 0.014) || band(0.06, 0.006)) {
          r = 168 + pile;
          g = 128 + pile;
          b = 62;
        }
        const i = (y * n + x) * 4;
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = b;
        d[i + 3] = 255;
      }
  });
}

// ---------------------------------------------------------------------
// المصنع
// ---------------------------------------------------------------------
export function createFurniture({ emblemTex = null, shadowTex = null } = {}) {
  const wood = walnutMaps();
  const W = {
    walnut: new THREE.MeshPhysicalMaterial({ map: wood.map, roughnessMap: wood.rough, roughness: 0.55, clearcoat: 0.6, clearcoatRoughness: 0.22, envMapIntensity: 0.9 }),
    walnutDark: new THREE.MeshPhysicalMaterial({ map: wood.map, color: 0x6a5a50, roughnessMap: wood.rough, roughness: 0.6, clearcoat: 0.35, clearcoatRoughness: 0.3 }),
    marble: new THREE.MeshPhysicalMaterial({ map: marbleMap(), roughness: 0.16, clearcoat: 0.8, clearcoatRoughness: 0.08, envMapIntensity: 1.1 }),
    leather: new THREE.MeshPhysicalMaterial({ color: 0x17171a, roughnessMap: leatherRough(), roughness: 0.62, sheen: 0.4, sheenRoughness: 0.5, sheenColor: new THREE.Color(0x3a3a44), clearcoat: 0.25, clearcoatRoughness: 0.45 }),
    leatherTan: new THREE.MeshPhysicalMaterial({ color: 0x5a3a22, roughnessMap: leatherRough(), roughness: 0.6, sheen: 0.3, sheenColor: new THREE.Color(0x8a6040) }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd8dde4, metalness: 1, roughness: 0.14 }),
    blackMetal: new THREE.MeshStandardMaterial({ color: 0x1a1c20, metalness: 0.8, roughness: 0.35 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc9a45c, metalness: 1, roughness: 0.22, emissive: 0x2a1c06, emissiveIntensity: 0.4 }),
    paper: new THREE.MeshStandardMaterial({ color: 0xf3eee3, roughness: 0.9 }),
    screenOff: new THREE.MeshStandardMaterial({ color: 0x05070c, metalness: 0.4, roughness: 0.15 }),
    lampGlow: new THREE.MeshBasicMaterial({ color: 0xffe4b0, toneMapped: false }),
    rugRect: new THREE.MeshStandardMaterial({ map: rugMap(false), roughness: 1 }),
    rugRound: new THREE.MeshStandardMaterial({ map: rugMap(true), roughness: 1 }),
  };
  W.walnut.map.repeat.set(1, 1);

  const box = (w, h, d, mat, r = 0.012) => new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), mat);
  const cyl = (rt, rb, h, mat, seg = 24) => new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat);
  const at = (m, x, y, z, rx = 0, ry = 0, rz = 0) => {
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    return m;
  };
  // ظل تلامس ناعم تحت القطعة
  const contactMats = new Map();
  const contactMat = (o) => {
    if (!contactMats.has(o)) contactMats.set(o, new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: o, depthWrite: false }));
    return contactMats.get(o);
  };
  const contact = (w, d, o = 0.6) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), contactMat(o));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.006;
    m.renderOrder = 1;
    return m;
  };
  const stadium = (w, d) => {
    const r = d / 2;
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + r, -r);
    s.lineTo(w / 2 - r, -r);
    s.absarc(w / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
    s.lineTo(-w / 2 + r, r);
    s.absarc(-w / 2 + r, 0, r, Math.PI / 2, (Math.PI * 3) / 2, false);
    return s;
  };
  const slab = (shape, h, mat, bevel = 0.012) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 24 });
    g.rotateX(-Math.PI / 2);
    g.translate(0, bevel, 0);
    // UV من الإحداثيات بالمتر
    const p = g.attributes.position;
    const uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.45, p.getZ(i) * 0.45);
    return new THREE.Mesh(g, mat);
  };

  // ------------------------------------------------- كرسي جلد تنفيذي
  const chairCache = new Map();
  function chair(opts = {}) {
    const key = `${opts.high !== false}:${!!opts.tan}`;
    if (!chairCache.has(key)) chairCache.set(key, bake(chairRaw(opts)));
    const tpl = chairCache.get(key);
    const g = new THREE.Group();
    tpl.children.forEach((m) => {
      const c = new THREE.Mesh(m.geometry, m.material);
      c.castShadow = m.castShadow;
      c.renderOrder = m.renderOrder;
      g.add(c);
    });
    return g;
  }
  function chairRaw({ high = true, tan = false } = {}) {
    const g = new THREE.Group();
    const L = tan ? W.leatherTan : W.leather;
    // القاعدة الخماسية والعجلات
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const leg = box(0.05, 0.035, 0.32, W.blackMetal, 0.012);
      leg.position.set(Math.sin(a) * 0.15, 0.075, Math.cos(a) * 0.15);
      leg.rotation.y = a;
      const wheel = cyl(0.028, 0.028, 0.03, W.blackMetal, 12);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(Math.sin(a) * 0.3, 0.03, Math.cos(a) * 0.3);
      g.add(leg, wheel);
    }
    g.add(at(cyl(0.032, 0.032, 0.3, W.chrome), 0, 0.24, 0));
    g.add(at(cyl(0.05, 0.05, 0.05, W.blackMetal), 0, 0.4, 0));
    // المقعد
    const seat = box(0.54, 0.1, 0.52, L, 0.045);
    seat.position.set(0, 0.47, 0.02);
    g.add(seat);
    // الظهر (مائل قليلاً)
    const backH = high ? 0.72 : 0.5;
    const back = new THREE.Group();
    back.position.set(0, 0.52, -0.23);
    back.rotation.x = -0.14;
    back.add(at(box(0.52, backH, 0.09, L, 0.045), 0, backH / 2 + 0.04, 0));
    // خياطة أفقية بارزة
    for (let k = 1; k < 4; k++) back.add(at(box(0.44, 0.012, 0.012, W.blackMetal, 0.004), 0, 0.04 + (backH * k) / 4, 0.048));
    if (high) back.add(at(box(0.36, 0.16, 0.1, L, 0.05), 0, backH + 0.04, 0.01));
    g.add(back);
    // مساند الذراعين
    for (const sx of [-1, 1]) {
      g.add(at(box(0.05, 0.2, 0.05, W.chrome, 0.015), sx * 0.29, 0.58, -0.02));
      g.add(at(box(0.07, 0.04, 0.34, L, 0.02), sx * 0.29, 0.69, 0.02));
    }
    g.add(contact(0.8, 0.8, 0.55));
    g.traverse((m) => m.isMesh && (m.castShadow = true));
    return g;
  }

  // ------------------------------------------------- طاولة الاجتماعات
  function conferenceTable(w = 3.0, d = 1.3) {
    const g = new THREE.Group();
    const top = slab(stadium(w, d), 0.06, W.walnut, 0.015);
    top.position.y = 0.72;
    g.add(top);
    // شريط ذهبي مطعّم + بطانة جلدية في الوسط
    const inl = slab(stadium(w - 0.5, d - 0.5), 0.004, W.brass, 0.001);
    inl.position.y = 0.781;
    const pad = slab(stadium(w - 0.54, d - 0.54), 0.005, W.leather, 0.001);
    pad.position.y = 0.782;
    g.add(inl, pad);
    // قاعدتان
    for (const sx of [-1, 1]) {
      const ped = box(0.42, 0.7, 0.62, W.walnutDark, 0.03);
      ped.position.set(sx * (w * 0.27), 0.37, 0);
      const band = box(0.44, 0.03, 0.64, W.brass, 0.01);
      band.position.set(sx * (w * 0.27), 0.08, 0);
      g.add(ped, band);
    }
    g.add(contact(w * 1.2, d * 1.6, 0.7));
    g.traverse((m) => m.isMesh && (m.castShadow = m.receiveShadow = true));
    return g;
  }

  // ------------------------------------------------- مكتب الاستقبال (منحني)
  function receptionDesk(r = 1.0) {
    const g = new THREE.Group();
    const arc = Math.PI * 0.95;
    const front = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1.02, 64, 1, true, -arc / 2, arc), W.walnut);
    front.material = W.walnut.clone();
    front.material.side = THREE.DoubleSide;
    front.material.map = W.walnut.map.clone();
    front.material.map.repeat.set(1.5, 0.6);
    front.material.map.needsUpdate = true;
    front.position.y = 0.51;
    g.add(front);
    // سطح رخامي على شكل قوس
    const s = new THREE.Shape();
    s.absarc(0, 0, r + 0.08, Math.PI / 2 - arc / 2, Math.PI / 2 + arc / 2, false);
    s.absarc(0, 0, r - 0.32, Math.PI / 2 + arc / 2, Math.PI / 2 - arc / 2, true);
    const topG = new THREE.ExtrudeGeometry(s, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 48 });
    topG.rotateX(-Math.PI / 2);
    const p = topG.attributes.position;
    const uv = topG.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) * 0.4, p.getZ(i) * 0.4);
    const top = new THREE.Mesh(topG, W.marble);
    top.rotation.y = Math.PI; // نحو +z
    top.position.y = 1.02;
    g.add(top);
    // شريط إضاءة ذهبي عند القاعدة
    const led = new THREE.Mesh(new THREE.TorusGeometry(r + 0.004, 0.008, 6, 64, arc), W.lampGlow);
    led.rotation.x = Math.PI / 2;
    led.rotation.z = Math.PI / 2 - arc / 2 + Math.PI;
    led.position.y = 0.05;
    g.add(led);
    // سطح العمل الداخلي
    const inner = slab(stadium(1.5, 0.5), 0.03, W.walnutDark, 0.008);
    inner.position.set(0, 0.74, -0.25);
    g.add(inner);
    // شعار المكتب على الواجهة
    if (emblemTex) {
      const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.4), new THREE.MeshBasicMaterial({ map: emblemTex, transparent: true, toneMapped: false, depthWrite: false }));
      logo.position.set(0, 0.6, r + 0.012);
      g.add(logo);
    }
    g.add(contact(2.6, 1.8, 0.6));
    return g;
  }

  // ------------------------------------------------- مكتب تنفيذي
  function execDesk({ w = 1.8, d = 0.85, monitorTex = null, lamp = true } = {}) {
    const g = new THREE.Group();
    g.add(at(box(w, 0.05, d, W.walnut, 0.012), 0, 0.75, 0));
    // جانبان ولوح أمامي
    g.add(at(box(0.05, 0.72, d - 0.04, W.walnutDark, 0.01), -w / 2 + 0.06, 0.37, 0));
    g.add(at(box(0.45, 0.72, d - 0.04, W.walnutDark, 0.015), w / 2 - 0.26, 0.37, 0));
    for (let k = 0; k < 3; k++) g.add(at(box(0.12, 0.012, 0.012, W.brass, 0.004), w / 2 - 0.26, 0.6 - k * 0.2, d / 2 - 0.015));
    g.add(at(box(w - 0.1, 0.5, 0.03, W.walnutDark, 0.01), 0, 0.47, d / 2 - 0.06));
    // بطانة جلدية ومستندات
    g.add(at(box(0.8, 0.008, 0.45, W.leather, 0.003), -0.1, 0.778, 0.12));
    for (let k = 0; k < 3; k++) g.add(at(box(0.24, 0.006, 0.32, W.paper, 0.002), 0.45 + k * 0.01, 0.78 + k * 0.007, 0.1, 0, 0.08 * k));
    // الشاشة
    const mon = new THREE.Group();
    mon.add(at(box(0.62, 0.38, 0.025, W.blackMetal, 0.01), 0, 0.3, 0));
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.585, 0.345), monitorTex ? new THREE.MeshBasicMaterial({ map: monitorTex, toneMapped: false }) : W.screenOff);
    scr.position.set(0, 0.3, 0.0135);
    scr.userData.keep = true;
    mon.add(scr);
    mon.add(at(box(0.04, 0.16, 0.03, W.chrome, 0.01), 0, 0.08, -0.03));
    mon.add(at(box(0.22, 0.012, 0.16, W.chrome, 0.005), 0, 0.006, -0.02));
    mon.position.set(-0.15, 0.775, -0.22);
    g.add(mon);
    g.userData.screen = scr;
    // مصباح مكتب نحاسي
    if (lamp) {
      const l = new THREE.Group();
      l.add(at(cyl(0.07, 0.08, 0.02, W.brass), 0, 0.01, 0));
      l.add(at(cyl(0.008, 0.008, 0.4, W.brass, 8), 0, 0.21, 0, 0, 0, 0.15));
      const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.11, 0.12, 24, 1, true), W.brass.clone());
      shade.material.side = THREE.DoubleSide;
      l.add(at(shade, -0.06, 0.42, 0.03, 0.4, 0, 0));
      l.add(at(new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), W.lampGlow), -0.06, 0.37, 0.05, -Math.PI / 2 + 0.4, 0, 0));
      l.position.set(-w / 2 + 0.22, 0.775, -0.2);
      g.add(l);
    }
    g.add(contact(w * 1.3, d * 1.6, 0.65));
    g.traverse((m) => m.isMesh && (m.castShadow = true));
    return g;
  }

  // ------------------------------------------------- مكتبة كتب قانونية
  function bookshelf(w = 2.0, h = 2.1, shelves = 5) {
    const g = new THREE.Group();
    const dep = 0.36;
    g.add(at(box(w, h, 0.03, W.walnutDark, 0.008), 0, h / 2, -dep / 2 + 0.015));
    for (const sx of [-1, 1]) g.add(at(box(0.04, h, dep, W.walnut, 0.01), sx * (w / 2 - 0.02), h / 2, 0));
    const step = (h - 0.12) / shelves;
    for (let k = 0; k <= shelves; k++) g.add(at(box(w - 0.06, 0.03, dep - 0.02, W.walnut, 0.008), 0, 0.06 + k * step, 0));
    // الكتب: مثيلات بألوان جلدية وأشرطة ذهبية
    const cols = [0x1c2a52, 0x5a1a1f, 0x1f3a2c, 0x6b4a2a, 0x2a2a30, 0x3a2a4a];
    const bookG = new THREE.BoxGeometry(1, 1, 1);
    const bookM = new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.05 });
    const N = shelves * 26;
    const books = new THREE.InstancedMesh(bookG, bookM, N);
    const bands = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), W.brass, N);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    let n = 0;
    for (let k = 0; k < shelves; k++) {
      let x = -w / 2 + 0.07;
      const y0 = 0.075 + k * step;
      while (x < w / 2 - 0.1 && n < N) {
        const bw = 0.035 + hash(n, k) * 0.03;
        const bh = step * (0.62 + hash(k, n) * 0.25);
        const tilt = hash(n * 3, k) > 0.93 ? 0.18 : 0;
        q.setFromEuler(new THREE.Euler(0, 0, tilt));
        m4.compose(new THREE.Vector3(x + bw / 2, y0 + bh / 2, 0.01), q, new THREE.Vector3(bw, bh, 0.24));
        books.setMatrixAt(n, m4);
        c.setHex(cols[Math.floor(hash(n, k * 7) * cols.length)]);
        books.setColorAt(n, c);
        m4.compose(new THREE.Vector3(x + bw / 2, y0 + bh * 0.78, 0.132), q, new THREE.Vector3(bw * 0.9, 0.012, 0.004));
        bands.setMatrixAt(n, m4);
        x += bw + 0.003 + (hash(n, 9) > 0.9 ? 0.05 : 0);
        n++;
      }
    }
    books.count = n;
    bands.count = n;
    g.add(books, bands);
    g.add(contact(w * 1.2, 1.0, 0.6));
    return g;
  }

  // ------------------------------------------------- منصة القضاء ومنبر الترافع
  function judgeBench(w = 2.4) {
    const g = new THREE.Group();
    g.add(at(box(w, 1.1, 0.62, W.walnutDark, 0.02), 0, 0.55, 0));
    // ألواح بارزة على الواجهة
    const n = 4;
    for (let k = 0; k < n; k++) {
      const px = -w / 2 + (w / n) * (k + 0.5);
      g.add(at(box(w / n - 0.12, 0.7, 0.03, W.walnut, 0.012), px, 0.52, 0.32));
      g.add(at(box(w / n - 0.2, 0.012, 0.012, W.brass, 0.004), px, 0.9, 0.34));
    }
    g.add(at(box(w + 0.08, 0.05, 0.72, W.walnut, 0.015), 0, 1.125, 0));
    g.add(contact(w * 1.3, 1.4, 0.7));
    return g;
  }
  function lectern() {
    const g = new THREE.Group();
    g.add(at(box(0.5, 0.95, 0.4, W.walnut, 0.02), 0, 0.475, 0));
    g.add(at(box(0.6, 0.04, 0.48, W.walnutDark, 0.012), 0, 1.0, 0.02, -0.22, 0, 0));
    g.add(at(box(0.46, 0.012, 0.012, W.brass, 0.004), 0, 0.85, 0.205));
    g.add(at(box(0.22, 0.005, 0.3, W.paper, 0.002), 0.05, 1.03, 0.02, -0.22, 0.1, 0));
    g.add(contact(0.9, 0.9, 0.6));
    return g;
  }

  // ------------------------------------------------- سجادة ومصباح معلّق
  function rug(w, d, round = false) {
    const m = round ? new THREE.Mesh(new THREE.CircleGeometry(w / 2, 64), W.rugRound) : new THREE.Mesh(new THREE.PlaneGeometry(w, d), W.rugRect);
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.004;
    m.receiveShadow = true;
    return m;
  }
  function pendant(h = 1.6) {
    const g = new THREE.Group();
    g.add(at(cyl(0.004, 0.004, h, W.blackMetal, 6), 0, h / 2, 0));
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.2, 0.2, 32, 1, true), W.brass.clone());
    shade.material.side = THREE.DoubleSide;
    g.add(at(shade, 0, 0, 0));
    g.add(at(new THREE.Mesh(new THREE.CircleGeometry(0.19, 24), W.lampGlow), 0, -0.095, 0, Math.PI / 2, 0, 0));
    return g;
  }
  function plant() {
    const g = new THREE.Group();
    g.add(at(cyl(0.2, 0.15, 0.5, W.blackMetal, 28), 0, 0.25, 0));
    const leafM = new THREE.MeshStandardMaterial({ color: 0x1f4a2a, roughness: 0.7, side: THREE.DoubleSide });
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2 + hash(i, 1);
      const len = 0.5 + hash(i, 2) * 0.45;
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(0.09, len), leafM);
      leaf.geometry.translate(0, len / 2, 0);
      leaf.position.set(0, 0.48, 0);
      leaf.rotation.set(0.2 + hash(i, 3) * 0.5, a, 0, 'YXZ');
      g.add(leaf);
    }
    g.add(contact(0.8, 0.8, 0.6));
    return g;
  }

  const B = (fn) => (...a) => bake(fn(...a));
  return {
    W,
    chair,
    conferenceTable: B(conferenceTable),
    receptionDesk: B(receptionDesk),
    execDesk: B(execDesk),
    bookshelf: B(bookshelf),
    judgeBench: B(judgeBench),
    lectern: B(lectern),
    rug,
    pendant: B(pendant),
    plant: B(plant),
    contact,
  };
}
