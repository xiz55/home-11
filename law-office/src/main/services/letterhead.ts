// الترويسة الافتراضية للمستندات المطبوعة (سند الاستلام، الاستشارة المكتوبة) عند عدم رفع ورق المكتب:
// شعار المكتب واسمه ورقم الترخيص في الأعلى، وبيانات التواصل في الأسفل (من «بيانات المكتب» في الإعدادات).
import type { Ctx } from '../context';
import { escapeHtml as e } from '../../shared/text';
import { readSetting } from './settings';
import fs from 'node:fs';
import path from 'node:path';

// الشعار يُقرأ من ملف الصورة (لا يُضمَّن نصًا في الشيفرة)
let emblem: string | null = null;
export function loadEmblem(file: string) {
  try {
    emblem = `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
  } catch {
    emblem = null;
  }
}
function emblemUrl(): string {
  if (emblem === null) loadEmblem(path.join(process.cwd(), 'src', 'renderer', 'assets', 'brand', 'emblem.png'));
  return emblem ?? '';
}

export function defaultLetterhead(ctx: Ctx) {
  const name = readSetting(ctx.db, 'office.name');
  const license = readSetting(ctx.db, 'office.license');
  const phone = readSetting(ctx.db, 'office.phone');
  const email = readSetting(ctx.db, 'office.email');
  const address = readSetting(ctx.db, 'office.address');
  const EMBLEM_DATA_URL = emblemUrl();
  const header = `<div class="dlh-head">
  <img class="dlh-logo" src="${EMBLEM_DATA_URL}" alt="">
  <div class="dlh-title">
    <div class="dlh-name">${e(name)}</div>
    ${license ? `<div class="dlh-lic">ترخيص رقم / <bdi dir="ltr">${e(license)}</bdi></div>` : ''}
  </div>
</div>
<div class="dlh-rule"><span></span></div>`;
  const contact = [phone && `<span>☎ <bdi dir="ltr">${e(phone)}</bdi></span>`, email && `<span>✉ <bdi dir="ltr">${e(email)}</bdi></span>`, address && `<span>${e(address)}</span>`].filter(Boolean).join('<i>|</i>');
  const footer = `<div class="dlh-rule"><span></span></div><div class="dlh-foot">${contact || e(name)}</div>`;
  const decor = `<div class="dlh-corner tl"></div><div class="dlh-corner br"></div><img class="dlh-wm" src="${EMBLEM_DATA_URL}" alt="">`;
  const css = `
.dlh-head { display: flex; align-items: center; gap: 4mm; }
.dlh-logo { width: 20mm; height: auto; }
.dlh-title { border-right: 1px solid #B8954F; padding-right: 4mm; }
.dlh-name { font-size: 13pt; font-weight: 700; color: #1B2119; line-height: 1.5; }
.dlh-lic { font-size: 9.5pt; color: #7A5F2C; margin-top: 1mm; }
.dlh-rule { position: relative; height: 0; border-top: 1px solid #B8954F; margin: 3mm 0; }
.dlh-rule span { position: absolute; left: 50%; top: -1.6mm; width: 2.6mm; height: 2.6mm; background: #B8954F; transform: translateX(-50%) rotate(45deg); }
.dlh-foot { text-align: center; font-size: 10pt; color: #1B2119; display: flex; justify-content: center; gap: 4mm; flex-wrap: wrap; }
.dlh-foot i { color: #B8954F; font-style: normal; }
.dlh-corner { position: fixed; width: 0; height: 0; z-index: 0; }
.dlh-corner.tl { top: 0; left: 0; border-top: 22mm solid #1F2A1C; border-right: 22mm solid transparent; }
.dlh-corner.tl::after { content: ''; position: absolute; top: -22mm; left: 0; width: 31mm; height: 1.6mm; background: #B8954F; transform: rotate(-45deg); transform-origin: 0 0; translate: 0 22mm; }
.dlh-corner.br { bottom: 0; right: 0; border-bottom: 22mm solid #1F2A1C; border-left: 22mm solid transparent; }
.dlh-wm { position: fixed; left: 14mm; bottom: 40mm; width: 70mm; opacity: 0.06; z-index: 0; }
.dlh-frame { position: fixed; inset: 5mm; border: 0.6mm solid #B8954F; border-radius: 1mm; z-index: 0; }`;
  return { header, footer, decor: decor + '<div class="dlh-frame"></div>', css };
}
