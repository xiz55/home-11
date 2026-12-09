#!/usr/bin/env node
// Turns a GLB character (e.g. from Meshy or Tripo) into an MP4 where the camera
// circles the character once: front → side → back → other side → front,
// while the character plays its animation (Idle / Talking).
//
//   node render.cjs model.glb [out.mp4] [--size 1080x1920] [--duration 12] [--fps 30]
//                   [--anim idle] [--bg f4f4f4] [--zoom 1] [--turns 1]
//
// Needs: Node, Playwright with Chromium, ffmpeg, and `npm install` here (for three.js).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const positional = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const model = positional[0];
if (!model || !fs.existsSync(model)) { console.error('usage: node render.cjs model.glb [out.mp4] [--size 1080x1920] ...'); process.exit(1); }
const out = positional[1] || path.join(path.dirname(model), path.basename(model, path.extname(model)) + '_turntable.mp4');
const [W, H] = flag('size', '1080x1920').split('x').map(Number);
const fps = Number(flag('fps', '30'));
const query = new URLSearchParams({
  record: '1', model: 'model.glb',
  duration: flag('duration', '12'), anim: flag('anim', ''), bg: flag('bg', 'f4f4f4'),
  zoom: flag('zoom', '1'), turns: flag('turns', '1'), fitloop: flag('fitloop', '1'),
});

const here = __dirname;
const threeDir = path.join(here, 'node_modules', 'three');
if (!fs.existsSync(threeDir)) { console.error('three.js missing: run `npm install` in ' + here); process.exit(1); }

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('console', m => { if (m.type() === 'error') console.error('[page]', m.text()); });
  page.on('pageerror', e => console.error('[page]', e.message));

  // Serve everything locally: the viewer, the model, and three.js in place of the CDN.
  await page.route('**/*', route => {
    const u = new URL(route.request().url());
    const cdn = u.pathname.match(/^\/npm\/three@[^/]+\/(.*)$/);
    if (u.hostname === 'cdn.jsdelivr.net' && cdn) return route.fulfill({ path: path.join(threeDir, cdn[1]), contentType: 'text/javascript' });
    if (u.hostname === 'turntable.local') {
      if (u.pathname === '/model.glb') return route.fulfill({ path: path.resolve(model), contentType: 'model/gltf-binary' });
      if (u.pathname === '/viewer.html') return route.fulfill({ path: path.join(here, 'viewer.html'), contentType: 'text/html' });
    }
    return route.abort();
  });

  await page.goto('http://turntable.local/viewer.html?' + query);
  const info = await page.evaluate(() => window.__ready);
  const frames = Math.round(info.duration * fps);
  console.log(`clip: ${info.clip ?? '(none: gentle breathing)'}  all clips: [${info.clips.join(', ')}]`);
  console.log(`rendering ${frames} frames (${info.duration.toFixed(2)} s at ${fps} fps, ${W}x${H}) → ${out}`);

  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '17', '-preset', 'slow', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', c => c === 0 ? res() : rej(new Error('ffmpeg exited ' + c))));

  const t0 = Date.now();
  for (let i = 0; i < frames; i++) {
    const url = await page.evaluate(t => window.__renderFrame(t), i / fps);
    const buf = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    if (!ff.stdin.write(buf)) await new Promise(r => ff.stdin.once('drain', r));
    if (i % fps === 0) process.stdout.write(`\r  ${i}/${frames}  (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
  }
  ff.stdin.end();
  await done;
  await browser.close();
  console.log(`\rdone in ${((Date.now() - t0) / 1000).toFixed(0)} s → ${out}`);
})().catch(e => { console.error(e); process.exit(1); });
