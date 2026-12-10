// البناء: ينتج dist/ (index.html + frames + img + fonts).
// الإطارات تُصدَّر من Blender (scene/*.py) ثم تُحوَّل هنا إلى WebP في assets/frames.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { CONTENT, CONTACT, PRICING } from '../alshahrani-corporate-3d/src/content.js';
import { header, sections, esc } from './src/render.js';

const here = path.dirname(new URL(import.meta.url).pathname);
const dist = path.join(here, 'dist');
const frames = path.join(here, 'assets/frames');
const SEQ = process.env.SEQ; // مجلد إطارات Blender الخام (اختياري)
const SHOT_NAMES = ['lobby', 'orbit', 'office', 'meeting', 'window'];

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

// ---- frames: JPEG (Blender) -> WebP ----
const SHOTS = {};
for (const s of SHOT_NAMES) {
  const dst = path.join(frames, s);
  if (SEQ && fs.existsSync(path.join(SEQ, s))) {
    fs.mkdirSync(dst, { recursive: true });
    const files = fs.readdirSync(path.join(SEQ, s)).filter((f) => f.endsWith('.jpg')).sort();
    for (const f of files) {
      const out = path.join(dst, f.replace(/^f/, '').replace('.jpg', '.webp'));
      if (fs.existsSync(out) && fs.statSync(out).mtimeMs > fs.statSync(path.join(SEQ, s, f)).mtimeMs) continue;
      await sharp(path.join(SEQ, s, f)).webp({ quality: 70, effort: 5 }).toFile(out);
    }
  }
  if (!fs.existsSync(dst)) continue;
  const list = fs.readdirSync(dst).filter((f) => f.endsWith('.webp')).sort();
  // يجب أن تكون متتابعة بلا فجوات
  let n = 0;
  while (list.includes(String(n).padStart(3, '0') + '.webp')) n++;
  if (!n) continue;
  SHOTS[s] = n;
  fs.cpSync(dst, path.join(dist, 'frames', s), { recursive: true });
}
console.log('shots', SHOTS);
// camera paths exported from Blender (for the live overlay)
const CAMS = {};
const camDir = path.join(here, 'assets/cams');
if (fs.existsSync(camDir)) for (const f of fs.readdirSync(camDir)) if (f.endsWith('.json')) {
  const k = f.replace('.json', '');
  if (SHOTS[k]) CAMS[k] = JSON.parse(fs.readFileSync(path.join(camDir, f), 'utf8'));
}

// ---- images ----
const img = path.join(dist, 'img');
fs.mkdirSync(img);
const corpImg = path.join(here, '../alshahrani-corporate-3d/assets/img');
fs.copyFileSync(path.join(corpImg, 'emblem.webp'), path.join(img, 'emblem.webp'));
fs.copyFileSync(path.join(corpImg, 'man1.webp'), path.join(img, 'man1.webp'));
fs.copyFileSync(path.join(corpImg, 'favicon.png'), path.join(img, 'favicon.png'));
fs.copyFileSync(path.join(corpImg, 'og-image.png'), path.join(img, 'og-image.png'));
// first frame as poster (also the no-JS background)
if (SHOTS.lobby) fs.copyFileSync(path.join(frames, 'lobby/000.webp'), path.join(img, 'poster.webp'));

// ---- fonts ----
const fdir = path.join(dist, 'fonts');
fs.mkdirSync(fdir);
const nm = path.join(here, 'node_modules/@fontsource');
const faces = [];
const face = (family, pkg, sub, w, range) => {
  const file = `${pkg}-${sub}-${w}-normal.woff2`;
  fs.copyFileSync(path.join(nm, pkg, 'files', file), path.join(fdir, file));
  faces.push(`@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:swap;src:url(fonts/${file}) format('woff2');unicode-range:${range}}`);
};
const AR = 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0898-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC';
const LA = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
for (const w of [400, 500, 600]) face('Reem Kufi', 'reem-kufi', 'arabic', w, AR);
for (const w of [400, 500, 600]) face('Reem Kufi', 'reem-kufi', 'latin', w, LA);
for (const w of [400, 600]) face('Noto Naskh Arabic', 'noto-naskh-arabic', 'arabic', w, AR);
for (const w of [400, 600]) face('Noto Serif', 'noto-serif', 'latin', w, LA);

// ---- bundle ----
const js = await build({
  entryPoints: [path.join(here, 'src/app.js')],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  write: false,
});
const css = fs.readFileSync(path.join(here, 'src/style.css'), 'utf8');

const L = CONTENT.ar;
const ogUrl = process.env.OG_URL || '';
const html = `<!doctype html>
<html lang="ar" dir="rtl" data-ch="opening">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(L.meta.title)}</title>
<meta name="description" content="${esc(L.meta.description)}">
<meta name="theme-color" content="#0b1524">
<meta property="og:title" content="${esc(L.meta.title)}">
<meta property="og:description" content="${esc(L.meta.description)}">
<meta property="og:type" content="website">
<meta property="og:image" content="${ogUrl ? ogUrl.replace(/\/?$/, '/') : ''}img/og-image.png">
<link rel="icon" href="img/favicon.png">
<link rel="preload" as="image" href="img/poster.webp">
<link rel="preload" as="font" type="font/woff2" href="fonts/reem-kufi-arabic-600-normal.woff2" crossorigin>
<style>${faces.join('')}
${css}
html:not(.live) body::before{content:'';position:fixed;inset:0;background:url(img/poster.webp) center/cover;opacity:.25;z-index:-1}</style>
<script>document.documentElement.classList.add('js');window.__SHOTS=${JSON.stringify(SHOTS)};window.__CAMS=${JSON.stringify(CAMS)};</script>
</head>
<body>
<canvas id="film" aria-hidden="true"></canvas>
<div class="veil" aria-hidden="true"></div>
<canvas id="holo" aria-hidden="true"></canvas>
<header id="hd">${header(L)}</header>
<main id="main">
${sections(L, PRICING, CONTACT)}
</main>
<dialog id="dlg" aria-label="${esc(L.ui.details)}"></dialog>
<script>${js.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')}</script>
</body>
</html>`;
fs.writeFileSync(path.join(dist, 'index.html'), html);
const size = (d) => fs.readdirSync(d, { recursive: true }).reduce((s, f) => { const p = path.join(d, f); return s + (fs.statSync(p).isFile() ? fs.statSync(p).size : 0); }, 0);
console.log('dist', (size(dist) / 1e6).toFixed(1), 'MB; html', (html.length / 1e3).toFixed(0), 'KB');
