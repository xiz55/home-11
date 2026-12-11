// الختم الإلكتروني للمكتب: يُولَّد من «بيانات المكتب» (الاسم ورقم سجل المنشأة) وشعار المكتب،
// ويُضاف تلقائيًا في مكان الختم في كل مستند مطبوع أو PDF. لا تُحفظ صورة الختم ولا رقم السجل في الشيفرة.
import type { Ctx } from '../context';
import { escapeHtml as e } from '../../shared/text';
import { readSetting } from './settings';
import { emblemDataUrl } from './letterhead';

export const STAMP_INKS = {
  navy: { label: 'كحلي (لون الشعار)', ink: '#1F2A44', rough: false },
  gold: { label: 'ذهبي', ink: '#8C6A2F', rough: false },
  ink: { label: 'أزرق حبر (مظهر ختم حقيقي)', ink: '#24356E', rough: true },
} as const;

export interface StampOptions {
  top: string;
  bottom: string;
  crNo: string;
  color: keyof typeof STAMP_INKS;
}

export function stampOptions(ctx: Ctx, evenIfDisabled = false): StampOptions | null {
  if (!evenIfDisabled && readSetting(ctx.db, 'stamp.enabled') === false) return null;
  const name = String(readSetting(ctx.db, 'office.name') ?? '').trim();
  // «مكتب المحامي فلان للمحاماة والتوثيق…» ← الأعلى: «مكتب المحامي فلان»
  const cut = name.search(/\sلل/);
  const top = String(readSetting(ctx.db, 'stamp.top') ?? '').trim() || (cut > 0 ? name.slice(0, cut) : name);
  const bottom = String(readSetting(ctx.db, 'stamp.bottom') ?? '').trim() || 'للمحاماة والاستشارات القانونية';
  const color = (readSetting(ctx.db, 'stamp.color') as StampOptions['color']) || 'navy';
  return { top, bottom, crNo: String(readSetting(ctx.db, 'office.crNo') ?? '').trim(), color: color in STAMP_INKS ? color : 'navy' };
}

let seq = 0;
/** SVG الختم (مربع 400×400، يُحدد حجمه بالـ CSS). يستعمل خط المستند (IBM Plex Sans Arabic). */
export function stampSvg(o: StampOptions, emblem = emblemDataUrl()): string {
  const { ink, rough } = STAMP_INKS[o.color];
  const id = `st${++seq}`;
  // حجم الخط حسب طول النص ليملأ القوس دون أن يتجاوزه
  const fit = (s: string, arc: number, max: number) => Math.max(14, Math.min(max, Math.floor(arc / Math.max(1, s.length * 0.5))));
  const topSize = fit(o.top, 380, 27);
  const bottomSize = fit(o.bottom, 360, 23);
  const star = (x: number) => `<polygon transform="translate(${x} 200)" points="0,-9 2.6,-2.8 9,-2.8 3.8,1.2 5.8,7.5 0,3.6 -5.8,7.5 -3.8,1.2 -9,-2.8 -2.6,-2.8"/>`;
  const center = o.crNo
    ? `<rect x="125" y="96" width="150" height="116" stroke="none" mask="url(#${id}m)"/>
    <line x1="130" y1="218" x2="270" y2="218" stroke-width="1.4"/>
    <text x="200" y="240" text-anchor="middle" font-size="17" font-weight="600" stroke="none">سجل المنشأة</text>
    <text x="200" y="270" text-anchor="middle" font-size="24" font-weight="700" stroke="none" letter-spacing="1.5" direction="ltr">${e(o.crNo)}</text>`
    : `<rect x="110" y="110" width="180" height="180" stroke="none" mask="url(#${id}m)"/>`;
  const maskImg = o.crNo ? `x="135" y="100" width="130" height="108"` : `x="118" y="122" width="164" height="156"`;
  return `<svg class="stamp-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" role="img" aria-label="ختم ${e(o.top)}">
<defs>
  <path id="${id}t" d="M 62 200 A 138 138 0 0 1 338 200"/>
  <path id="${id}b" d="M 48 200 A 152 152 0 0 0 352 200"/>
  <mask id="${id}m" style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="400"><image href="${emblem}" ${maskImg} preserveAspectRatio="xMidYMid meet"/></mask>
  ${rough ? `<filter id="${id}r"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.9 1.35"/><feComposite in="SourceGraphic" operator="in"/></filter>` : ''}
</defs>
<g fill="${ink}" stroke="${ink}" font-family="'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif"${rough ? ` filter="url(#${id}r)"` : ''}>
  <circle cx="200" cy="200" r="192" fill="none" stroke-width="7"/>
  <circle cx="200" cy="200" r="181" fill="none" stroke-width="1.6"/>
  <circle cx="200" cy="200" r="117" fill="none" stroke-width="1.6"/>
  <circle cx="200" cy="200" r="110" fill="none" stroke-width="4"/>
  <text font-size="${topSize}" font-weight="600" stroke="none"><textPath href="#${id}t" startOffset="50%" text-anchor="middle">${e(o.top)}</textPath></text>
  <text font-size="${bottomSize}" font-weight="500" stroke="none"><textPath href="#${id}b" startOffset="50%" text-anchor="middle" dominant-baseline="hanging">${e(o.bottom)}</textPath></text>
  <g stroke="none">${star(38)}${star(362)}</g>
  ${center}
</g></svg>`;
}

/** الختم جاهزًا للمستند، أو null إذا أُوقف من الإعدادات */
export function officeStamp(ctx: Ctx): string | null {
  const o = stampOptions(ctx);
  return o ? stampSvg(o) : null;
}

/** معاينة الختم في الإعدادات (صفحة HTML صغيرة بخط المستندات) */
export function stampPreviewHtml(o: StampOptions, fontCss: string): string {
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<style>${fontCss} html,body{margin:0;background:#fff;height:100%} body{display:grid;place-items:center} .stamp-svg{width:92vmin;height:92vmin;transform:rotate(-6deg)}</style>
</head><body>${stampSvg(o)}</body></html>`;
}
