// الاستشارة المكتوبة جاهزة للطباعة أو PDF على ورق المكتب (تتكرر الترويسة والتذييل في كل صفحة).
import fs from 'node:fs';
import type { Ctx } from '../context';
import { AppError, notFound } from '../errors';
import { escapeHtml as e } from '../../shared/text';
import { fmtDate, hijriOf } from '../../shared/dates';
import { getConsultation } from './appointments';
import { readSetting } from './settings';
import { reportFontCssText } from './reports';
import { logActivity } from './activity';
import { defaultLetterhead } from './letterhead';
import { officeStamp } from './stamp';

const para = (t: string | null | undefined) => (t ? e(t).replace(/\n/g, '<br>') : '');

export function opinionHtml(ctx: Ctx, input: { id: string }) {
  const row = ctx.db.get<{ consultation_id: string }>('SELECT consultation_id FROM consultation_opinions WHERE id = ?', [input.id]);
  if (!row) throw notFound('الاستشارة المكتوبة');
  const g = getConsultation(ctx, { id: row.consultation_id });
  const o = g.opinions.find((x) => x.id === input.id)!;
  const stamp = officeStamp(ctx);
  const c = g.consultation;
  const st = o.structured;
  const lh = readSetting(ctx.db, 'office.letterhead');
  const dl = lh ? null : defaultLetterhead(ctx);
  const office = readSetting(ctx.db, 'office.name');
  const date = o.opinionDate ?? c.startsAt.slice(0, 10);
  const ORD = ['أولًا', 'ثانيًا', 'ثالثًا', 'رابعًا', 'خامسًا', 'سادسًا', 'سابعًا', 'ثامنًا', 'تاسعًا', 'عاشرًا', 'حادي عشر', 'ثاني عشر', 'ثالث عشر', 'رابع عشر', 'خامس عشر', 'سادس عشر'];
  const NTH = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة'];
  let n = 0;
  const sec = (title: string, body: string) => (body ? `<section class="sec"><h2><span>${ORD[n++] ?? n}:</span> ${e(title)}</h2><div class="txt">${body}</div></section>` : '');
  const tbl = (heads: string[], rows: (string | null | undefined)[][]) =>
    rows.length ? `<table class="grid"><thead><tr>${heads.map((h) => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${para(c) || '—'}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '';
  const lvl = (l: string | null | undefined) => (l ? `<span class="lvl ${/عال/.test(l) ? 'hi' : /متوسط/.test(l) ? 'md' : 'lo'}">${e(l)}</span>` : '—');
  const detailed = !!st && (st.variant ? st.variant === 'detailed' : !!(st.summary || st.issues?.length || st.documents?.length || st.lawRefs?.length || st.risks?.length || st.analysis?.some(Boolean)));
  // المختصرة: عناوين بسيطة دون ترقيم (النموذج السابق)
  const ssec = (title: string, body: string) => (body ? `<section class="sec"><h2 class="simple">${e(title)}</h2><div class="txt">${body}</div></section>` : '');
  let content = '';
  if (st && !detailed) {
    content = [
      ssec('موضوع الاستشارة', para(st.subject || c.title)),
      ssec('الوقائع', para(st.facts)),
      ssec('المسائل محل الاستشارة', para(st.questions)),
      st.laws?.length ? ssec('الأنظمة ذات العلاقة', `<ul class="laws">${st.laws.map((l) => `<li>${e(l)}</li>`).join('')}</ul>`) : '',
      ssec('السند النظامي', para(st.legalBasis)),
      ssec('الرأي القانوني', para(st.opinion)),
      ssec('التوصيات', para(st.recommendations)),
      st.disclaimer
        ? `<p class="disc">هذه الاستشارة مبنية على الوقائع والمستندات المقدمة من طالب الاستشارة حتى تاريخها، وعلى الأنظمة السارية وقت إعدادها، ولا تُعد حكمًا قضائيًا. ويتغير الرأي بتغير الوقائع أو ظهور مستندات جديدة.</p>`
        : '',
    ].join('');
  } else if (st) {
    const docs = (st.documents ?? []).filter((d) => d.name);
    const issues = (st.issues ?? []).filter(Boolean);
    const refs = (st.lawRefs ?? []).filter((l) => l.law);
    const analysis = (st.analysis ?? []).map((a, i) => ({ a, i })).filter((x) => x.a);
    const risks = (st.risks ?? []).filter((r) => r.risk);
    const alts = (st.alternatives ?? []).filter((r) => r.option);
    const plan = (st.plan ?? []).filter((r) => r.step);
    const exp = (st.exposure ?? []).filter((r) => r.item);
    content = [
      sec('الملخص التنفيذي', para(st.summary)),
      sec('الوقائع كما وردت من طالب الاستشارة', para(st.facts)),
      sec('المستندات محل الدراسة', tbl(['م', 'المستند', 'الحالة', 'ملاحظة'], docs.map((d, i) => [String(i + 1), d.name, d.status, d.note]))),
      sec('المسائل القانونية محل الاستشارة', issues.length ? `<ol class="issues">${issues.map((x) => `<li>${para(x)}</li>`).join('')}</ol>` : para(st.questions || st.subject || c.title)),
      sec(
        'الإطار النظامي المنطبق',
        [tbl(['النظام', 'المادة', 'مضمونها ووجه الانطباق'], refs.map((l) => [l.law, l.article, l.note])), !refs.length && st.laws?.length ? `<ul class="laws">${st.laws.map((l) => `<li>${e(l)}</li>`).join('')}</ul>` : '', para(st.legalBasis)].filter(Boolean).join(''),
      ),
      sec('التحليل القانوني', analysis.map(({ a, i }) => `<div class="issue"><h3>المسألة ${NTH[i] ?? i + 1}${issues[i] ? `: ${e(issues[i].split('\n')[0].slice(0, 160))}` : ''}</h3><div>${para(a)}</div></div>`).join('')),
      sec('الرأي القانوني', para(st.opinion)),
      sec('المخاطر وتقييمها', risks.length ? `<table class="grid"><thead><tr><th>الخطر</th><th>الدرجة</th><th>الملاحظة والمعالجة</th></tr></thead><tbody>${risks.map((r) => `<tr><td>${para(r.risk)}</td><td>${lvl(r.level)}</td><td>${para(r.note) || '—'}</td></tr>`).join('')}</tbody></table>` : ''),
      sec('البدائل الاستراتيجية', tbl(['البديل', 'المزايا', 'العيوب'], alts.map((r) => [r.option, r.pros, r.cons]))),
      sec('خطة العمل والجدول الزمني', tbl(['م', 'الإجراء', 'المدة / الموعد', 'المسؤول'], plan.map((r, i) => [String(i + 1), r.step, r.when, r.owner]))),
      sec('التقدير المالي للتعرض', tbl(['البند', 'المبلغ التقديري', 'لصالحك / عليك'], exp.map((r) => [r.item, r.amount, r.direction]))),
      sec('التوصيات', para(st.recommendations)),
      sec('التحفظات والافتراضات', para(st.reservations)),
      st.disclaimer
        ? `<p class="disc">هذه الاستشارة مبنية على الوقائع والمستندات المقدمة من طالب الاستشارة حتى تاريخها، وعلى الأنظمة السارية وقت إعدادها، ولا تُعد حكمًا قضائيًا. ويتغير الرأي بتغير الوقائع أو ظهور مستندات جديدة.</p>`
        : '',
    ].join('');
  } else content = sec('نص الاستشارة', para(o.body));
  if (!content.trim()) throw new AppError('VALIDATION', 'لا يوجد نص لهذه الاستشارة المكتوبة بعد');
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${e(o.title)} — ${e(c.refNo)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<style>
${reportFontCssText()}
@page { size: A4; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif; color: #1B2119; font-size: 12pt; line-height: 1.9; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.lh { position: fixed; top: 0; left: 0; width: 210mm; height: 297mm; z-index: -1; }
.lh img { width: 100%; height: 100%; object-fit: fill; }
table.page { width: 210mm; border-collapse: collapse; }
thead td { height: ${lh ? '44mm' : 'auto'}; padding: ${lh ? '0' : '12mm 20mm 4mm'}; vertical-align: top; }
tfoot td { height: ${lh ? '34mm' : '26mm'}; }
.dlh-fixed-foot { position: fixed; bottom: 10mm; left: 20mm; right: 20mm; z-index: 1; }
${dl ? dl.css : ''}
td.body { padding: 0 22mm; vertical-align: top; }
.plain-head { text-align: center; border-bottom: 2px solid #B8954F; padding-bottom: 6px; margin-bottom: 8mm; font-size: 13pt; font-weight: 600; }
h1 { text-align: center; font-size: 19pt; margin: 0 0 4mm; }
.meta { width: 100%; border-collapse: collapse; margin: 0 0 6mm; font-size: 11pt; }
.meta th, .meta td { border: 1px solid #CFCBBD; padding: 2mm 3mm; text-align: right; }
.meta th { background: rgba(245, 247, 242, 0.92); width: 32mm; font-weight: 600; white-space: nowrap; }
.meta td { background: rgba(255, 255, 255, 0.85); }
.sec { margin: 0 0 5mm; }
h2 { font-size: 12.5pt; margin: 0 0 2mm; color: #fff; background: #2A3925; padding: 1.2mm 3mm; border-radius: 1mm; break-after: avoid; page-break-after: avoid; }
h2 span { color: #E6CF9E; }
h2.simple { color: #2A3925; background: none; border-radius: 0; padding: 0 0 1mm; border-bottom: 1px solid #D4D1C4; font-size: 13pt; }
h3 { font-size: 11.5pt; margin: 2mm 0 1mm; color: #2A3925; }
.issue { margin-bottom: 3mm; padding-inline-start: 3mm; border-inline-start: 2px solid #B8954F; }
ol.issues { margin: 0; padding-inline-start: 6mm; }
table.grid { width: 100%; border-collapse: collapse; font-size: 10.5pt; margin: 1mm 0 2mm; }
table.grid th { background: #EDF0E8; color: #2A3925; font-weight: 600; border: 1px solid #CFCBBD; padding: 1.5mm 2mm; text-align: right; }
table.grid td { border: 1px solid #CFCBBD; padding: 1.5mm 2mm; vertical-align: top; background: rgba(255,255,255,0.9); }
table.grid tr { break-inside: avoid; page-break-inside: avoid; }
.lvl { display: inline-block; padding: 0 2mm; border-radius: 2mm; font-weight: 600; font-size: 9.5pt; }
.lvl.hi { background: #FBECEA; color: #9A2D2A; }
.lvl.md { background: #FBF3DD; color: #7F5D10; }
.lvl.lo { background: #EBF4EC; color: #2E6B3C; }
.txt { text-align: justify; }
ul.laws { margin: 0; padding-inline-start: 6mm; }
.disc { font-size: 9.5pt; color: #646D5F; border-top: 1px dashed #D4D1C4; padding-top: 2mm; margin-top: 6mm; }
.sign { display: flex; justify-content: space-between; margin-top: 10mm; break-inside: avoid; page-break-inside: avoid; }
.sign .l { font-weight: 600; margin-bottom: 12mm; }
.sign .line { width: 65mm; border-bottom: 1px dashed #646D5F; }
.sign .stamp { width: 34mm; height: 34mm; border: 1px dashed #B5B1A2; border-radius: 50%; margin-top: -8mm; }
.stamp.has { border: none; border-radius: 0; } .stamp.has svg { width: 100%; height: 100%; transform: rotate(-6deg); }
</style></head><body>
${lh ? `<div class="lh"><img src="${lh}" alt=""></div>` : `${dl!.decor}<div class="dlh-fixed-foot">${dl!.footer}</div>`}
<table class="page"><thead><tr><td>${dl ? dl.header : ''}</td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td class="body">
<h1>${e(o.title)}</h1>
<table class="meta">
  <tr><th>الرقم المرجعي</th><td style="white-space:nowrap"><bdi dir="ltr">${e(c.refNo)}</bdi></td><th>${detailed ? 'تاريخ الإصدار' : 'التاريخ'}</th><td><bdi dir="ltr">${e(fmtDate(date))}</bdi> م — ${e(hijriOf(date))}</td></tr>
  <tr><th>${detailed ? 'الجهة الطالبة' : 'طالب الاستشارة'}</th><td>${e(c.clientName ?? '—')}</td><th>${detailed ? 'نوع الاستشارة' : 'نوع القضية'}</th><td>${e(st?.caseType || c.category || '—')}</td></tr>
  ${detailed && (st?.subject || c.title) ? `<tr><th>الموضوع</th><td colspan="3">${e(st?.subject || c.title)}</td></tr>` : ''}
</table>
${content}
<div class="sign">
  <div><div class="l">${e(o.authorName ? `المحامي / ${o.authorName}` : 'المحامي')}</div><div class="line"></div><div style="font-size:9.5pt;color:#646D5F">التوقيع</div></div>
  <div><div class="l">الختم</div>${stamp ? `<div class="stamp has">${stamp}</div>` : '<div class="stamp"></div>'}</div>
</div>
</td></tr></tbody></table>
</body></html>`;
  return { html, title: `${o.title} — ${c.refNo}`, hasLetterhead: !!lh, clientId: c.clientId as string | null };
}

export async function opinionOutput(ctx: Ctx, input: { id: string; action: 'preview' | 'print' | 'pdf' }) {
  const r = opinionHtml(ctx, input);
  if (input.action === 'preview') return { html: r.html, hasLetterhead: r.hasLetterhead, saved: false };
  if (input.action === 'print') {
    if (!ctx.platform.printHtml) throw new AppError('INTERNAL', 'الطباعة غير متاحة على هذا الجهاز');
    await ctx.platform.printHtml(r.html);
  } else {
    if (!ctx.platform.htmlToPdf) throw new AppError('INTERNAL', 'الحفظ PDF غير متاح على هذا الجهاز');
    const dest = await ctx.platform.showSaveFile({ title: 'حفظ الاستشارة PDF', defaultName: `${r.title.replace(/[\\/:*?"<>|]/g, ' ')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!dest) return { html: null, hasLetterhead: r.hasLetterhead, saved: false };
    fs.writeFileSync(dest.toLowerCase().endsWith('.pdf') ? dest : dest + '.pdf', await ctx.platform.htmlToPdf(r.html));
  }
  logActivity(ctx, { action: 'export', entityType: 'consultation', entityId: input.id, clientId: r.clientId, summary: `${input.action === 'print' ? 'طباعة' : 'حفظ PDF'}: ${r.title}` });
  return { html: null, hasLetterhead: r.hasLetterhead, saved: true };
}
