// بناء ملف واحد مستقل: dist/index.html (+ og-image.png)
import { build } from 'esbuild';
import { readFileSync, writeFileSync, existsSync, mkdirSync, copyFileSync } from 'node:fs';
import { CONTENT } from './src/content.js';
import { CONFIG } from './src/config.js';
import { renderTop, renderNav, renderSections, renderCV, jsonLd, esc } from './src/render.js';

const root = new URL('.', import.meta.url).pathname;
const p = (f) => root + f;
const MIME = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', woff2: 'font/woff2' };
const dataURI = (file) => `data:${MIME[file.split('.').pop()]};base64,${readFileSync(file).toString('base64')}`;
const findImg = (name) => {
  for (const ext of ['webp', 'png', 'jpg', 'jpeg']) if (existsSync(p(`assets/img/${name}.${ext}`))) return p(`assets/img/${name}.${ext}`);
  return null;
};

// ---- الصور
const assets = { emblem: dataURI(p('assets/img/emblem.webp')) };
for (const n of ['man1', 'man2', 'mohammed']) {
  const f = findImg(n);
  if (f) assets[n] = dataURI(f);
  else console.log(`ℹ︎ لا يوجد ${n} — سيُستخدم البديل`);
}

// ---- المجسّمات ثلاثية الأبعاد (اختيارية): assets/models/lawyer.glb و seated1..5.glb
async function glbURI(file) {
  let buf = readFileSync(file);
  try {
    const { NodeIO } = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
    const { dedup, prune, weld, simplify, meshopt, textureCompress, resample } = await import('@gltf-transform/functions');
    const { MeshoptEncoder, MeshoptSimplifier } = await import('meshoptimizer');
    await MeshoptEncoder.ready;
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
    const doc = await io.readBinary(buf);
    const ops = [dedup(), prune(), weld(), resample(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.6, error: 0.0008 })];
    try {
      const sharp = (await import('sharp')).default;
      ops.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1536, 1536], quality: 86 }));
    } catch {}
    ops.push(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    await doc.transform(...ops);
    const out = await io.writeBinary(doc);
    console.log(`  ${file.split('/').pop()}: ${(buf.length / 1e6).toFixed(1)}MB → ${(out.length / 1e6).toFixed(1)}MB`);
    buf = Buffer.from(out);
  } catch (e) {
    console.log(`  ${file.split('/').pop()}: بلا ضغط (${e.message.slice(0, 80)})`);
  }
  return `data:model/gltf-binary;base64,${buf.toString('base64')}`;
}
if (existsSync(p('assets/models/lawyer.glb'))) assets.lawyer = await glbURI(p('assets/models/lawyer.glb'));
for (let i = 1; i <= 5; i++) if (existsSync(p(`assets/models/seated${i}.glb`))) assets[`seated${i}`] = await glbURI(p(`assets/models/seated${i}.glb`));

// ---- الخطوط
const AR_RANGE = 'U+0600-06FF, U+0750-077F, U+0870-088E, U+0890-0891, U+0898-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC';
const LAT_RANGE = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const face = (fam, file, w, range) => `@font-face{font-family:'${fam}';src:url(${dataURI(file)}) format('woff2');font-weight:${w};font-style:normal;font-display:swap;unicode-range:${range}}`;
const fonts = [];
for (const w of [500, 600, 700]) {
  fonts.push(face('Plex Arabic', p(`assets/fonts/ibm-plex-sans-arabic-arabic-${w}-normal.woff2`), w, AR_RANGE));
  fonts.push(face('Plex Arabic', p(`assets/fonts/ibm-plex-sans-arabic-latin-${w}-normal.woff2`), w, LAT_RANGE));
  fonts.push(face('Plex Sans', p(`node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${w}-normal.woff2`), w, LAT_RANGE));
}
for (const w of [500, 600]) fonts.push(face('Plex Serif', p(`node_modules/@fontsource/ibm-plex-serif/files/ibm-plex-serif-latin-${w}-normal.woff2`), w, LAT_RANGE));

// ---- الحزمة
const res = await build({
  entryPoints: [p('src/main.js')], bundle: true, format: 'iife', minify: true, write: false,
  target: ['es2020', 'safari15'], legalComments: 'none', charset: 'utf8',
});
let js = res.outputFiles[0].text;
if (!/["']__ASSETS__["']/.test(js)) throw new Error('لم يُعثر على العنصر النائب __ASSETS__ في الحزمة');
js = js.replace(/["']__ASSETS__["']/, () => JSON.stringify(assets));
js = js.replace(/<\/script/gi, '<\\/script');

// ---- القالب (العربية مُصيّرة مسبقاً)
const lang = 'ar';
const C = CONTENT[lang];
const site = (CONFIG.siteUrl || '').replace(/\/?$/, CONFIG.siteUrl ? '/' : '');
const ogImg = site ? site + 'og-image.png' : 'og-image.png';
let sections = renderSections(lang);
let cv = renderCV(lang);
if (assets.mohammed) {
  sections = sections.replace(/data-photo="mohammed"/g, 'data-photo="mohammed" data-has');
  cv = cv.replace(/data-photo="mohammed"/g, 'data-photo="mohammed" data-has');
}
const fill = {
  __TITLE__: esc(C.meta.title),
  __DESC__: esc(C.meta.description),
  __OGIMG__: esc(ogImg),
  __OGURL__: site ? `<meta property="og:url" content="${esc(site)}"><link rel="canonical" href="${esc(site)}">` : '',
  __FAVICON__: dataURI(p('assets/img/favicon.png')),
  __JSONLD__: JSON.stringify(jsonLd(lang)).replace(/</g, '\\u003c'),
  __FONTS__: fonts.join('\n'),
  __EMBLEM__: assets.emblem,
  __PHOTO_VAR__: assets.mohammed ? `--photo: url("${assets.mohammed}");` : '',
  __PROGRESS__: esc(C.ui.progress),
  __CHAPTERS__: esc(C.ui.chapters),
  __CLOSE__: esc(C.ui.close),
  __TOP__: renderTop(lang),
  __SECTIONS__: sections,
  __NAV__: renderNav(lang),
  __CV__: cv,
};
let html = readFileSync(p('src/index.html'), 'utf8');
// ترتيب الاستبدال: الحزمة أخيراً حتى لا تُمسّ نصوصها
for (const [k, v] of Object.entries(fill)) html = html.split(k).join(v);
html = html.replace('__BUNDLE__', () => js);

mkdirSync(p('dist'), { recursive: true });
writeFileSync(p('dist/index.html'), html);
copyFileSync(p('assets/img/og-image.png'), p('dist/og-image.png'));
console.log(`✓ dist/index.html  ${(html.length / 1024 / 1024).toFixed(2)} MB`);
