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
export function emblemDataUrl(): string {
  return emblemUrl();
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

/** يلف محتوى مستند طويل بورق المكتب: الترويسة والتذييل في كل صفحة (المرفوع أو الجاهز). */
export function letterheadPages(ctx: Ctx, inner: string, perPageFoot = '') {
  const lh = readSetting(ctx.db, 'office.letterhead');
  const dl = lh ? null : defaultLetterhead(ctx);
  const css = `
@page { size: A4; margin: 0; }
html, body { margin: 0; padding: 0; }
body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.lh-bg { position: fixed; top: 0; left: 0; width: 210mm; height: 297mm; z-index: -1; }
.lh-bg img { width: 100%; height: 100%; object-fit: fill; }
table.lh-page { width: 210mm; border-collapse: collapse; }
table.lh-page > thead > tr > td { height: ${lh ? '44mm' : 'auto'}; padding: ${lh ? '0' : '12mm 20mm 4mm'}; vertical-align: top; }
table.lh-page > tfoot > tr > td { height: ${lh ? '34mm' : '26mm'}; vertical-align: top; }
table.lh-page > tbody > tr > td.lh-body { padding: 0 20mm; vertical-align: top; }
.dlh-fixed-foot { position: fixed; bottom: 10mm; left: 20mm; right: 20mm; z-index: 1; }
${dl ? dl.css : ''}`;
  const html = `${lh ? `<div class="lh-bg"><img src="${lh}" alt=""></div>` : `${dl!.decor}<div class="dlh-fixed-foot">${dl!.footer}</div>`}
<table class="lh-page"><thead><tr><td>${dl ? dl.header : ''}</td></tr></thead><tfoot><tr><td>${perPageFoot}</td></tr></tfoot><tbody><tr><td class="lh-body">${inner}</td></tr></tbody></table>`;
  return { css, html, hasLetterhead: !!lh };
}
