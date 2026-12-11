// سند استلام لدفعة أتعاب: نسختان (للعميل وللمكتب) على ورق المكتب الرسمي، بالتاريخين الميلادي والهجري
// والمبلغ رقمًا وكتابة، ومكان للتوقيع والختم. ورق المكتب يرفعه صاحب المكتب مرة واحدة من الإعدادات.
import fs from 'node:fs';
import type { Ctx } from '../context';
import { AppError, notFound } from '../errors';
import { escapeHtml as e } from '../../shared/text';
import { fmtAmount } from '../../shared/money';
import { fmtDate, hijriOf } from '../../shared/dates';
import { amountToArabicWords } from '../../shared/tafqeet';
import { requireOwner, requirePerm, requireUser } from './access';
import { readSetting, writeSetting } from './settings';
import { listPayments } from './finance';
import { reportFontCssText } from './reports';
import { logActivity } from './activity';
import { defaultLetterhead } from './letterhead';
import { officeStamp } from './stamp';

/** يستخرج أكبر صورة JPEG من ملف PDF (ورق المكتب المصدَّر من Word يكون صورة صفحة كاملة). */
export function jpegFromPdf(buf: Buffer): Buffer | null {
  let best: Buffer | null = null;
  let i = 0;
  for (;;) {
    const s = buf.indexOf('stream', i, 'latin1');
    if (s < 0) break;
    const dict = buf.subarray(Math.max(0, s - 600), s).toString('latin1');
    let start = s + 6;
    if (buf[start] === 0x0d) start++;
    if (buf[start] === 0x0a) start++;
    const end = buf.indexOf('endstream', start, 'latin1');
    if (end < 0) break;
    if (/\/DCTDecode/.test(dict.slice(dict.lastIndexOf('<<'))) && buf[start] === 0xff && buf[start + 1] === 0xd8) {
      let stop = end;
      while (stop > start && (buf[stop - 1] === 0x0a || buf[stop - 1] === 0x0d)) stop--;
      const img = buf.subarray(start, stop);
      if (!best || img.length > best.length) best = Buffer.from(img);
    }
    i = end + 9;
  }
  return best;
}

/** تحويل ملف ورق المكتب (PDF أو JPG أو PNG) إلى صورة data URL */
export function letterheadUrlFrom(buf: Buffer) {
  if (buf.length > 15 * 1024 * 1024) throw new AppError('VALIDATION', 'الملف كبير جدًا. اختر ملفًا أصغر من 15 ميجابايت.');
  let url: string;
  if (buf.subarray(0, 4).toString('latin1') === '%PDF') {
    const jpg = jpegFromPdf(buf);
    if (!jpg) throw new AppError('VALIDATION', 'تعذر استخراج ورق المكتب من ملف PDF هذا. صدّره من Word كصورة (JPG أو PNG) ثم اختره.');
    url = `data:image/jpeg;base64,${jpg.toString('base64')}`;
  } else if (buf[0] === 0xff && buf[1] === 0xd8) url = `data:image/jpeg;base64,${buf.toString('base64')}`;
  else if (buf.subarray(1, 4).toString('latin1') === 'PNG') url = `data:image/png;base64,${buf.toString('base64')}`;
  else throw new AppError('VALIDATION', 'صيغة غير مدعومة. اختر PDF أو JPG أو PNG.');
  if (url.length > 4 * 1024 * 1024) throw new AppError('VALIDATION', 'صورة ورق المكتب كبيرة جدًا. صدّرها بحجم أصغر ثم أعد المحاولة.');
  return url;
}

/** رفع ورق المكتب من المتصفح (رابط الجوال): الملف يصل كبايتات */
export function uploadLetterhead(ctx: Ctx, input: { bytes: Uint8Array }) {
  requireOwner(ctx);
  const url = letterheadUrlFrom(Buffer.from(input.bytes));
  writeSetting(ctx.db, 'office.letterhead', url, ctx.now().toISOString());
  logActivity(ctx, { action: 'update', entityType: 'settings', summary: 'تحديث ورق المكتب الرسمي (من المتصفح)' });
  return { letterhead: url };
}

export async function pickLetterhead(ctx: Ctx) {
  requireOwner(ctx);
  const file = await ctx.platform.showOpenFile({ title: 'اختر ورق المكتب (PDF أو صورة)', filters: [{ name: 'ورق المكتب', extensions: ['pdf', 'jpg', 'jpeg', 'png'] }] });
  if (!file) return { letterhead: readSetting(ctx.db, 'office.letterhead') };
  const url = letterheadUrlFrom(fs.readFileSync(file));
  writeSetting(ctx.db, 'office.letterhead', url, ctx.now().toISOString());
  logActivity(ctx, { action: 'update', entityType: 'settings', summary: 'تحديث ورق المكتب الرسمي' });
  return { letterhead: url };
}

export function clearLetterhead(ctx: Ctx) {
  requireOwner(ctx);
  writeSetting(ctx.db, 'office.letterhead', null, ctx.now().toISOString());
  return { letterhead: null };
}

/** رقم السند: تسلسلي لكل سنة حسب ترتيب تسجيل الدفعات (ثابت على كل الأجهزة لأن الدفعات لا تُحذف) */
function receiptNo(ctx: Ctx, paymentId: string, paidOn: string) {
  const y = paidOn.slice(0, 4);
  const n = ctx.db.get<{ n: number }>(
    `SELECT count(*) AS n FROM payments p, (SELECT created_at, id FROM payments WHERE id = ?) me
     WHERE substr(p.paid_on, 1, 4) = ? AND (p.created_at < me.created_at OR (p.created_at = me.created_at AND p.id <= me.id))`,
    [paymentId, y],
  )!.n;
  return `RC-${y}/${String(n).padStart(4, '0')}`;
}

export function receiptHtml(ctx: Ctx, input: { id: string }) {
  requireUser(ctx);
  requirePerm(ctx, 'fees.view');
  const raw = ctx.db.get<{ client_id: string }>('SELECT client_id FROM payments WHERE id = ?', [input.id]);
  const p = raw ? listPayments(ctx, { clientId: raw.client_id }).find((x) => x.id === input.id) : null;
  if (!p) throw notFound('الدفعة');
  if (p.voided) throw new AppError('VALIDATION', 'هذه الدفعة ملغاة؛ لا يُصدر لها سند استلام.');
  const stamp = officeStamp(ctx);
  const c = ctx.db.get<{ name: string; id_type: string | null; id_number: string | null }>('SELECT name, id_type, id_number FROM clients WHERE id = ?', [p.clientId])!;
  const office = readSetting(ctx.db, 'office.name');
  const license = readSetting(ctx.db, 'office.license');
  const lh = readSetting(ctx.db, 'office.letterhead');
  const dl = lh ? null : defaultLetterhead(ctx);
  const no = p.referenceNo || receiptNo(ctx, p.id, p.paidOn);
  const forWhat = [p.feeItemTitle ? `${p.feeItemTitle} — ` : '', `أتعاب: ${p.contractTitle}`, p.isAdvance ? ' (دفعة مقدمة)' : ''].join('');
  const copy = (label: string) => `
<section class="page">
  ${lh ? `<img class="lh" src="${lh}" alt="">` : `${dl!.decor}<div class="dlh-top">${dl!.header}</div><div class="dlh-bottom">${dl!.footer}</div>`}
  <div class="body">
    <div class="copy">${e(label)}</div>
    <h1>سند استلام</h1>
    <div class="meta">
      <div>رقم السند: <bdi dir="ltr">${e(no)}</bdi></div>
      <div>التاريخ: <bdi dir="ltr">${e(fmtDate(p.paidOn))}</bdi> م — الموافق ${e(hijriOf(p.paidOn))}</div>
    </div>
    <div class="amount-box"><span>المبلغ</span><b><bdi dir="ltr">${e(fmtAmount(p.amount))}</bdi></b></div>
    <table>
      <tr><th>استلمنا من</th><td>${e(c.name)}${c.id_number ? ` <span class="sub">(${e(c.id_type ?? 'الهوية')}: <bdi dir="ltr">${e(c.id_number)}</bdi>)</span>` : ''}</td></tr>
      <tr><th>مبلغًا وقدره</th><td>${e(amountToArabicWords(p.amount))}</td></tr>
      <tr><th>وذلك عن</th><td>${e(forWhat)}</td></tr>
      <tr><th>طريقة الدفع</th><td>${e(p.method ?? '—')}</td></tr>
      ${p.notes ? `<tr><th>ملاحظات</th><td>${e(p.notes)}</td></tr>` : ''}
    </table>
    <div class="sign">
      <div><div class="l">المستلم</div><div class="line"></div><div class="l2">الاسم والتوقيع</div></div>
      <div><div class="l">الختم</div>${stamp ? `<div class="stamp has">${stamp}</div>` : '<div class="stamp"></div>'}</div>
    </div>
  </div>
</section>`;
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>سند استلام ${e(no)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<style>
${reportFontCssText()}
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif; color: #1B2119; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { position: relative; width: 210mm; height: 297mm; overflow: hidden; page-break-after: always; break-after: page; }
.page:last-child { page-break-after: auto; break-after: auto; }
.lh { position: absolute; inset: 0; width: 210mm; height: 297mm; object-fit: fill; z-index: 0; }
.body { position: relative; z-index: 1; padding: 46mm 22mm 0 22mm; }
${dl ? dl.css : ''}
.dlh-top { position: absolute; top: 12mm; left: 20mm; right: 20mm; z-index: 1; }
.dlh-bottom { position: absolute; bottom: 12mm; left: 20mm; right: 20mm; z-index: 1; }
.page .dlh-corner, .page .dlh-wm, .page .dlh-frame { position: absolute; }
.copy { display: inline-block; border: 1px solid #B8954F; color: #7A5F2C; border-radius: 14px; padding: 2px 14px; font-size: 10pt; font-weight: 600; }
h1 { text-align: center; font-size: 22pt; margin: 4mm 0 6mm; letter-spacing: 1px; }
.meta { display: flex; justify-content: space-between; gap: 10mm; font-size: 11pt; margin-bottom: 6mm; }
.amount-box { display: flex; align-items: center; justify-content: space-between; border: 2px solid #2A3925; border-radius: 8px; padding: 4mm 6mm; margin-bottom: 6mm; font-size: 13pt; }
.amount-box b { font-size: 18pt; }
table { width: 100%; border-collapse: collapse; font-size: 12pt; }
th, td { border: 1px solid #CFCBBD; padding: 3.2mm 4mm; text-align: right; vertical-align: top; }
th { width: 34mm; background: rgba(245, 247, 242, 0.9); font-weight: 600; white-space: nowrap; }
td { background: rgba(255, 255, 255, 0.85); line-height: 1.8; }
.sub { color: #646D5F; font-size: 10pt; }
.sign { display: flex; justify-content: space-between; margin-top: 16mm; padding: 0 6mm; }
.sign .l { font-weight: 600; font-size: 12pt; margin-bottom: 14mm; }
.sign .line { width: 70mm; border-bottom: 1px dashed #646D5F; }
.sign .l2 { color: #646D5F; font-size: 9.5pt; margin-top: 2mm; }
.sign .stamp { width: 38mm; height: 38mm; border: 1px dashed #B5B1A2; border-radius: 50%; margin-top: -10mm; }
.stamp.has { border: none; border-radius: 0; } .stamp.has svg { width: 100%; height: 100%; transform: rotate(-6deg); }
</style></head><body>${copy('نسخة العميل')}${copy('نسخة المكتب')}</body></html>`;
  return { html, no, hasLetterhead: !!lh };
}

export async function receiptOutput(ctx: Ctx, input: { id: string; action: 'preview' | 'print' | 'pdf' }) {
  const r = receiptHtml(ctx, input);
  if (input.action === 'preview') return { html: r.html, no: r.no, hasLetterhead: r.hasLetterhead, saved: false };
  if (input.action === 'print') {
    if (!ctx.platform.printHtml) throw new AppError('INTERNAL', 'الطباعة غير متاحة على هذا الجهاز');
    await ctx.platform.printHtml(r.html);
  } else {
    if (!ctx.platform.htmlToPdf) throw new AppError('INTERNAL', 'الحفظ PDF غير متاح على هذا الجهاز');
    const dest = await ctx.platform.showSaveFile({ title: 'حفظ سند الاستلام PDF', defaultName: `سند استلام ${r.no.replace(/[\\/]/g, '-')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!dest) return { html: null, no: r.no, hasLetterhead: r.hasLetterhead, saved: false };
    fs.writeFileSync(dest.toLowerCase().endsWith('.pdf') ? dest : dest + '.pdf', await ctx.platform.htmlToPdf(r.html));
  }
  logActivity(ctx, { action: 'export', entityType: 'payment', entityId: input.id, summary: `${input.action === 'print' ? 'طباعة' : 'حفظ'} سند استلام ${r.no}` });
  return { html: null, no: r.no, hasLetterhead: r.hasLetterhead, saved: true };
}
