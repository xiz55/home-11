// ملفات جاهزة للمتصفح (رابط الجوال): يُنشأ الملف على جهاز المكتب نفسه بنفس ورق المكتب والتنسيق،
// ثم يُرسل للمتصفح ليفتحه المستخدم أو يطبعه أو يحفظه على جهازه. لا يُطبع ولا يُحفظ شيء على جهاز المكتب.
import type { Ctx } from '../context';
import { AppError } from '../errors';
import { fmtDateTime } from '../../shared/dates';
import { logActivity } from './activity';
import { requirePerm } from './access';
import { receiptHtml } from './receipts';
import { opinionHtml } from './opinionDoc';
import { contractHtml } from './contractDoc';
import { renderReport, type ReportInput } from './reports';
import { buildOfficeReport, officeReportSheets, renderOfficeReportHtml } from './officeReport';
import { buildXlsx } from './xlsx';

export interface WebFile {
  name: string;
  mime: string;
  bytes: Uint8Array;
}

const safeName = (s: string) => s.replace(/[\\/:*?"<>|]/g, ' ').trim();

async function pdf(ctx: Ctx, html: string, opts?: { landscape?: boolean; footer?: string }) {
  if (!ctx.platform.htmlToPdf) throw new AppError('INTERNAL', 'إنشاء PDF غير متاح على هذا الخادم');
  return new Uint8Array(await ctx.platform.htmlToPdf(html, opts));
}

export async function receiptFile(ctx: Ctx, input: { id: string }): Promise<WebFile> {
  const r = receiptHtml(ctx, input);
  const bytes = await pdf(ctx, r.html);
  logActivity(ctx, { action: 'export', entityType: 'payment', entityId: input.id, summary: `تنزيل سند استلام ${r.no} PDF (من المتصفح)` });
  return { name: `سند استلام ${r.no.replace(/[\\/]/g, '-')}.pdf`, mime: 'application/pdf', bytes };
}

export async function opinionFile(ctx: Ctx, input: { id: string }): Promise<WebFile> {
  const r = opinionHtml(ctx, input);
  const bytes = await pdf(ctx, r.html);
  logActivity(ctx, { action: 'export', entityType: 'consultation', entityId: input.id, clientId: r.clientId, summary: `تنزيل PDF (من المتصفح): ${r.title}` });
  return { name: `${safeName(r.title)}.pdf`, mime: 'application/pdf', bytes };
}

export async function contractFile(ctx: Ctx, input: { contractId: string }): Promise<WebFile> {
  const r = contractHtml(ctx, input);
  const bytes = await pdf(ctx, r.html);
  logActivity(ctx, { action: 'export', entityType: 'contract', entityId: input.contractId, summary: `تنزيل PDF (من المتصفح): ${r.title}` });
  return { name: `${safeName(r.title)}.pdf`, mime: 'application/pdf', bytes };
}

export async function reportFile(ctx: Ctx, input: ReportInput): Promise<WebFile> {
  const r = renderReport(ctx, input);
  const bytes = await pdf(ctx, r.html);
  logActivity(ctx, { action: 'export', entityType: 'report', caseId: input.caseId, clientId: input.clientId, summary: `تنزيل تقرير PDF (من المتصفح): ${r.title}` });
  return { name: `${safeName(r.title)}.pdf`, mime: 'application/pdf', bytes };
}

export async function officeReportFile(ctx: Ctx, input: Parameters<typeof buildOfficeReport>[1] & { format: 'pdf' | 'xlsx' }): Promise<WebFile> {
  requirePerm(ctx, 'reports.officeExport', 'لا تملك صلاحية طباعة التقرير الشامل أو تصديره');
  const r = buildOfficeReport(ctx, input);
  const base = `التقرير الشامل للمكتب ${r.meta.end}`;
  const bytes =
    input.format === 'pdf'
      ? await pdf(ctx, renderOfficeReportHtml(r), { landscape: true, footer: `${r.meta.title} — ${r.meta.confidential} — استُخرج ${fmtDateTime(r.meta.generatedAt)}` })
      : new Uint8Array(await buildXlsx(officeReportSheets(r), { title: r.meta.title, createdAt: r.meta.generatedAt }));
  logActivity(ctx, { action: 'export', entityType: 'office_report', summary: `تنزيل التقرير الشامل ${input.format === 'pdf' ? 'PDF' : 'Excel'} (من المتصفح) — ${r.meta.periodLabel}` });
  return {
    name: `${base}.${input.format}`,
    mime: input.format === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes,
  };
}
