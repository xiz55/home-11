// رسم محتوى الشاشات الشفافة على Canvas (بعد تحميل الخطوط) بالاتجاه الصحيح للغة.
import { ICONS } from './icons.js';

export const SW = 1024;
export const SH = 640;
const PAD = 64;

const GOLD = '#E3C887';
const GOLD2 = '#C9A45C';
const IVORY = '#F3EEE3';
const HOLO = '#7CB4FF';
const MUTED = 'rgba(243,238,227,0.66)';

export function fontFor(lang, weight, size) {
  const fam = lang === 'ar' ? "'Plex Arabic', 'Plex Sans', sans-serif" : "'Plex Sans', 'Plex Arabic', sans-serif";
  return `${weight} ${size}px ${fam}`;
}
export function serifFor(lang, weight, size) {
  return lang === 'ar' ? fontFor(lang, weight, size) : `${weight} ${size}px 'Plex Serif', 'Plex Sans', serif`;
}

export function wrapLines(ctx, text, maxW) {
  const words = String(text).split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (ctx.measureText(t).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

// نص ملتف؛ يعيد y بعد آخر سطر
function para(ctx, text, x, y, maxW, lh, maxLines = 9) {
  let lines = wrapLines(ctx, text, maxW);
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    lines[maxLines - 1] += '…';
  }
  for (const l of lines) {
    ctx.fillText(l, x, y);
    y += lh;
  }
  return y;
}

export function drawIcon(ctx, name, cx, cy, size, color = GOLD, width = 1.7) {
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

function setup(ctx, lang) {
  ctx.clearRect(0, 0, SW, SH);
  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  return lang === 'ar' ? { x0: SW - PAD, dir: -1 } : { x0: PAD, dir: 1 };
}

function header(ctx, lang, title, sub) {
  const { x0 } = setup(ctx, lang);
  ctx.fillStyle = GOLD;
  ctx.font = serifFor(lang, 700, 44);
  ctx.fillText(title, x0, 92);
  if (sub) {
    ctx.fillStyle = MUTED;
    ctx.font = fontFor(lang, 500, 24);
    ctx.fillText(sub, x0, 130);
  }
  const g = ctx.createLinearGradient(PAD, 0, SW - PAD, 0);
  g.addColorStop(0, 'rgba(201,164,92,0)');
  g.addColorStop(0.5, 'rgba(227,200,135,0.85)');
  g.addColorStop(1, 'rgba(201,164,92,0)');
  ctx.fillStyle = g;
  ctx.fillRect(PAD, sub ? 152 : 118, SW - PAD * 2, 2);
  return x0;
}

// ---------------------------------------------------------------------
// وضع القائمة: عنوان + صفوف بأيقونات (الشاشة ١ والشاشة ٢)
// تعيد مواضع الصفوف لاستخدامها في الشعاع والنقر.
// ---------------------------------------------------------------------
export const LIST = { y0: 210, step: 78, h: 62 };
export function drawList(ctx, lang, { title, sub, rows, active = -1 }) {
  const x0 = header(ctx, lang, title, sub);
  const rtl = lang === 'ar';
  rows.forEach((r, i) => {
    const y = LIST.y0 + i * LIST.step;
    const on = i === active;
    const left = PAD;
    const w = SW - PAD * 2;
    ctx.save();
    roundRect(ctx, left, y - LIST.h / 2, w, LIST.h, 14);
    if (on) {
      const g = ctx.createLinearGradient(left, 0, left + w, 0);
      g.addColorStop(rtl ? 1 : 0, 'rgba(201,164,92,0.42)');
      g.addColorStop(rtl ? 0 : 1, 'rgba(124,180,255,0.10)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'rgba(227,200,135,0.9)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(243,238,227,0.05)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(201,164,92,0.25)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
    const ix = rtl ? x0 - 22 : x0 + 22;
    drawIcon(ctx, r.icon, ix, y, 34, on ? '#fff3d6' : GOLD2, 1.8);
    ctx.fillStyle = on ? '#ffffff' : IVORY;
    ctx.font = fontFor(lang, on ? 700 : 600, 30);
    ctx.textBaseline = 'middle';
    ctx.fillText(r.text, rtl ? x0 - 62 : x0 + 62, y + 2);
    ctx.textBaseline = 'alphabetic';
  });
}

// ---------------------------------------------------------------------
// وضع البند: عنوان كبير + تعريف + نقاط، ومساحة للأيقونة المجسّمة
// ---------------------------------------------------------------------
export function drawItem(ctx, lang, { kicker, title, text, bullets = [], num }) {
  const { x0 } = setup(ctx, lang);
  const rtl = lang === 'ar';
  const colW = SW * 0.56;
  // هالة الأيقونة
  const icx = rtl ? SW * 0.2 : SW * 0.8;
  const g = ctx.createRadialGradient(icx, SH * 0.5, 10, icx, SH * 0.5, 210);
  g.addColorStop(0, 'rgba(201,164,92,0.28)');
  g.addColorStop(0.6, 'rgba(124,180,255,0.06)');
  g.addColorStop(1, 'rgba(124,180,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SW, SH);
  ctx.strokeStyle = 'rgba(227,200,135,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(icx, SH * 0.5, 150, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([4, 10]);
  ctx.beginPath();
  ctx.arc(icx, SH * 0.5, 178, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  let y = 90;
  ctx.fillStyle = HOLO;
  ctx.font = fontFor(lang, 600, 26);
  ctx.fillText(`${num ? num + ' · ' : ''}${kicker || ''}`, x0, y);
  y += 78;
  // العنوان الأساسي: كبير وواضح على الشاشة نفسها
  ctx.fillStyle = GOLD;
  ctx.shadowColor = 'rgba(227,200,135,0.45)';
  ctx.shadowBlur = 18;
  ctx.font = serifFor(lang, 700, title.length > 22 ? 54 : 66);
  y = para(ctx, title, x0, y, colW, 76, 2);
  ctx.shadowBlur = 0;
  y += 8;
  ctx.fillStyle = IVORY;
  ctx.font = fontFor(lang, 600, 30);
  y = para(ctx, text, x0, y, colW, 46, 3);
  // النقاط لا تُكتب هنا: تخرج من الشاشة بطاقاتٍ مكبّرة
  if (bullets.length) {
    ctx.fillStyle = 'rgba(124,180,255,0.75)';
    ctx.font = fontFor(lang, 600, 22);
    ctx.fillText('▾', x0, SH - 48);
  }
}

// ---------------------------------------------------------------------
// بطاقة نقطة تخرج من الشاشة مكبّرة (1024×CARD_H)
// ---------------------------------------------------------------------
export const CARD_W = 1024;
export const CARD_H = 200;
export function drawCard(ctx, lang, { num, text, icon }) {
  const W = CARD_W;
  const H = CARD_H;
  const rtl = lang === 'ar';
  ctx.clearRect(0, 0, W, H);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  roundRect(ctx, 6, 6, W - 12, H - 12, 34);
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(rtl ? 1 : 0, 'rgba(36,30,14,0.95)');
  g.addColorStop(rtl ? 0 : 1, 'rgba(8,19,43,0.94)');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(227,200,135,0.95)';
  ctx.lineWidth = 4;
  ctx.stroke();
  // الرقم أو الأيقونة داخل دائرة ذهبية
  const cx = rtl ? W - 100 : 100;
  ctx.beginPath();
  ctx.arc(cx, H / 2, 58, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(201,164,92,0.22)';
  ctx.fill();
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 3;
  ctx.stroke();
  if (icon) drawIcon(ctx, icon, cx, H / 2, 62, GOLD, 2.2);
  else {
    ctx.fillStyle = GOLD;
    ctx.font = fontFor(lang, 700, 52);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(num, cx, H / 2 + 4);
  }
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff';
  const x0 = rtl ? W - 190 : 190;
  const maxW = W - 230;
  let size = 50;
  ctx.font = fontFor(lang, 700, size);
  // سطر واحد إن أمكن، وإلا سطران بخط أصغر
  while (size > 36 && ctx.measureText(text).width > maxW) {
    size -= 2;
    ctx.font = fontFor(lang, 700, size);
  }
  if (ctx.measureText(text).width <= maxW) ctx.fillText(text, x0, H / 2 + size * 0.36);
  else {
    const lines = wrapLines(ctx, text, maxW).slice(0, 2);
    const lh = size * 1.3;
    let y = H / 2 - lh / 2 + size * 0.36;
    for (const l of lines) {
      ctx.fillText(l, x0, y);
      y += lh;
    }
  }
}

// ---------------------------------------------------------------------
// لوحة «جدول اليوم»
// ---------------------------------------------------------------------
export const TODAY = { y0: 172, step: 76, h: 64 };
const STATUS_COL = { scheduled: GOLD2, working: HOLO, urgent: '#E8A33C', follow: IVORY, pending: '#d9c08a' };
export function drawToday(ctx, lang, { title, date, cards, labels, count, pulse = -1 }) {
  const x0 = header(ctx, lang, title, date);
  const rtl = lang === 'ar';
  for (let i = 0; i < Math.min(count, cards.length); i++) {
    const c = cards[i];
    const y = TODAY.y0 + i * TODAY.step + TODAY.h / 2;
    const col = STATUS_COL[c.status] || GOLD2;
    ctx.save();
    roundRect(ctx, PAD, y - TODAY.h / 2, SW - PAD * 2, TODAY.h, 12);
    ctx.fillStyle = i === pulse ? 'rgba(201,164,92,0.24)' : 'rgba(243,238,227,0.06)';
    ctx.fill();
    ctx.strokeStyle = c.status === 'urgent' ? 'rgba(232,163,60,0.9)' : 'rgba(201,164,92,0.35)';
    ctx.lineWidth = c.status === 'urgent' ? 2.5 : 1.5;
    ctx.stroke();
    // شريط الحالة
    ctx.fillStyle = col;
    ctx.fillRect(rtl ? SW - PAD - 6 : PAD, y - TODAY.h / 2 + 8, 6, TODAY.h - 16);
    ctx.restore();
    ctx.textBaseline = 'middle';
    ctx.fillStyle = col;
    ctx.font = fontFor(lang, 700, 22);
    const tx = rtl ? x0 - 22 : x0 + 22;
    ctx.fillText(c.time, tx, y);
    const tw = Math.max(150, ctx.measureText(c.time).width + 26);
    ctx.fillStyle = IVORY;
    ctx.font = fontFor(lang, 500, 22);
    const label = (c.kind ? c.kind + ' — ' : '') + c.text;
    const maxW = SW - PAD * 2 - tw - 220;
    let s = label;
    while (ctx.measureText(s).width > maxW && s.length > 8) s = s.slice(0, -2);
    if (s !== label) s += '…';
    ctx.fillText(s, rtl ? tx - tw : tx + tw, y);
    // الحالة
    ctx.font = fontFor(lang, 600, 19);
    const lab = labels[c.status];
    const pw = ctx.measureText(lab).width + 28;
    const px = rtl ? PAD + 12 : SW - PAD - 12 - pw;
    ctx.save();
    roundRect(ctx, px, y - 17, pw, 34, 17);
    ctx.strokeStyle = col;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.fillText(lab, px + pw / 2, y + 1);
    ctx.textAlign = 'start';
    ctx.textBaseline = 'alphabetic';
  }
}

// ---------------------------------------------------------------------
// شاشة الأعضاء: يمين النص، ويسار إطار الصورة (إطار ثلاثي الأبعاد مستقل)
// ---------------------------------------------------------------------
export function drawTeam(ctx, lang, { title, name, role, badges, license }) {
  const { x0 } = setup(ctx, lang);
  const rtl = lang === 'ar';
  const colW = SW * 0.54;
  ctx.fillStyle = HOLO;
  ctx.font = fontFor(lang, 600, 24);
  ctx.fillText(title, x0, 86);
  ctx.fillStyle = GOLD;
  ctx.font = serifFor(lang, 700, 44);
  let y = para(ctx, name, x0, 160, colW, 54, 2);
  ctx.fillStyle = IVORY;
  ctx.font = fontFor(lang, 500, 26);
  y = para(ctx, role, x0, y + 6, colW, 38, 2);
  ctx.fillStyle = MUTED;
  ctx.font = fontFor(lang, 600, 22);
  ctx.fillText(license, x0, y + 18);
  y += 70;
  ctx.font = fontFor(lang, 600, 21);
  for (const b of badges) {
    const w = Math.min(colW, ctx.measureText(b).width + 40);
    const bx = rtl ? x0 - w : x0;
    ctx.save();
    roundRect(ctx, bx, y - 26, w, 42, 21);
    ctx.fillStyle = 'rgba(201,164,92,0.16)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(227,200,135,0.8)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = GOLD;
    ctx.fillText(b, rtl ? x0 - 20 : x0 + 20, y + 2);
    y += 56;
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// لافتة دور (للمجسّمات الهولوغرامية)
export function drawLabel(ctx, lang, text, w = 512, h = 112) {
  ctx.clearRect(0, 0, w, h);
  ctx.direction = lang === 'ar' ? 'rtl' : 'ltr';
  ctx.font = fontFor(lang, 600, 38);
  const tw = Math.min(w - 20, ctx.measureText(text).width + 56);
  const x = (w - tw) / 2;
  roundRect(ctx, x, 22, tw, 64, 32);
  ctx.fillStyle = 'rgba(5,11,24,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(227,200,135,0.85)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = '#F3EEE3';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, 56);
}
