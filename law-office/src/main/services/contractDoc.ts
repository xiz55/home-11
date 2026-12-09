// عقد أتعاب المحاماة المطبوع: نموذج بفراغات يُعبأ ثم يُطبع على ورق المكتب (الأطراف، التمهيد، البنود، جدول الأقساط بالهجري والميلادي).
import fs from 'node:fs';
import type { Ctx } from '../context';
import { AppError } from '../errors';
import { escapeHtml as e } from '../../shared/text';
import { fmtDate, hijriOf, hijriShort, weekdayName, todayRiyadh } from '../../shared/dates';
import { fmtAmount } from '../../shared/money';
import { amountToArabicWords, numberToArabicWords } from '../../shared/tafqeet';
import type { ContractDoc } from '../../shared/schemas';
import { requirePerm, requireUser } from './access';
import { readSetting } from './settings';
import { reportFontCssText } from './reports';
import { letterheadPages } from './letterhead';
import { logActivity } from './activity';
import { createContract, getContract, saveFeeItem } from './finance';
import { officeStamp } from './stamp';

/** البنود العامة بعد بند الأتعاب وقبل الختام — قابلة للتعديل في كل عقد */
export const DEFAULT_CLAUSES_BEFORE_FEES = [
  'يلتزم الطرف الثاني بتقديم كافة المستندات والبيانات والمعلومات الصحيحة واللازمة للسير في الدعوى، ويُقر بصحتها ويتحمّل وحده مسؤوليتها، ولا يتحمّل الطرف الأول أي مسؤولية تترتب على عدم صحتها أو نقصها أو التأخر في تقديمها، كما يتعهد الطرف الثاني بتزويد الطرف الأول بما يستجد لديه من مستندات أو معلومات مؤثرة في سير الدعوى فور علمه بها. ولا يتحمّل الطرف الأول أي مسؤولية عن فوات المواعيد النظامية متى كان فواتها سابقًا لتاريخ توقيع هذا العقد، أو كان بسبب تأخر الطرف الثاني في تزويده بالمستندات أو في إصدار الوكالة.',
  'يلتزم الطرف الثاني بإصدار وكالة للطرف الأول من الجهة المختصة خلال (ثلاثة أيام) من تاريخ توقيع هذا العقد، تخوّله إنجاز كافة المهام الموكلة إليه بموجب هذا العقد، ويكون له فيها -على وجه الخصوص- حق المرافعة والمدافعة أمام المحاكم والجهات القضائية المختصة، وتقديم الاعتراضات، ومراجعة الجهات الحكومية ذات العلاقة، والإقرار، وحق توكيل الغير وعزله، وللطرف الأول حق توكيل غيره ممن يراه مناسبًا وفقًا لتقديره وتحت مسؤوليته. ويلتزم الطرف الثاني بعدم إلغاء الوكالة أو تقييدها قبل إنجاز المهام محل هذا العقد، وإلا عُدّ ذلك إخلالًا يترتب عليه ما ورد في بند استحقاق الأتعاب.',
  'يتعهد الطرف الثاني بالحضور لدى المحكمة أو الجهة المختصة متى طُلب حضوره لأداء اليمين أو الاستجواب أو غير ذلك، ولا يتحمّل الطرف الأول أي أثر يترتب على تخلّفه عن الحضور.',
];
export const DEFAULT_CLAUSES_AFTER_FEES = [
  'في حال انتهاء الدعوى صلحًا أو بالتنازل عنها أو تركها، أو اتفاق الخصوم على وقفها، أو عزل الطرف الثاني للطرف الأول أو إلغائه الوكالة أو تقييدها، أو توكيله شخصًا آخر، أو عدم التزامه بسداد الدفعات الموضحة في بند الأتعاب في مواعيدها المتفق عليها، أو إعاقته مواصلة الطرف الأول لمهامه دون مسوّغ شرعي قبل إنجاز المهام الموكلة إليه، أو اتخاذه أي تصرف يُخل بحقوقه؛ فيستحق الطرف الأول كامل أتعابه الواردة في بند الأتعاب، وتحلّ جميع الأقساط المتبقية فورًا، ويحق له التوقف عن السير في الدعوى، ويُعد توقيع الطرف الثاني على هذا العقد إقرارًا منه بذلك.',
  'هذا العقد ملزم للطرفين، ولا ينقضي إلا في إحدى الحالات الآتية "حصرًا":\nأ- إنجاز المهام محل هذا العقد.\nب- وفاة الطرف الأول.\nج- إذا تغيّب الطرف الأول عن جلستين متتاليتين دون أن يُنيب غيره بالحضور، ودون عذر خارج عن إرادته تقبله المحكمة المختصة.\nد- الاتفاق الرضائي المكتوب بين الطرفين.\nهـ- إذا تعذّر استكمال العمل المناط بالطرف الأول بسبب قرارات ذات سيادة، كصدور أوامر ملكية أو أنظمة أو تعاميم جديدة بتواريخ لاحقة لتاريخ توقيع هذا العقد.',
  'في حال وفاة الطرف الثاني -لا قدّر الله- يسري هذا العقد على ورثته من بعده، وإذا رغب الورثة في توكيل شخص آخر أو عدم السير في الدعوى فإن الطرف الأول يستحق كامل أتعابه.',
  'الأتعاب الواردة في بند الأتعاب لا تشمل أتعاب الخبراء، ولا أي رسوم أو تكاليف قضائية أو حكومية إن وُجدت، ولا مصاريف السفر والإقامة إذا استلزمت الدعوى الحضور خارج منطقة عسير، ويتحمّلها الطرف الثاني وحده، ويلتزم بسدادها عند طلبها أو بتعويض الطرف الأول عنها إن دفعها نيابةً عنه.',
  'يلتزم الطرف الأول بالمحافظة على سرية المعلومات والمستندات والوثائق المتعلقة بالطرف الثاني التي يطّلع عليها لتنفيذ هذا العقد، ويتعهد باستخدامها في أغراض تنفيذ هذا العقد فقط وبما يحفظ حقوق الطرف الثاني، كما يتعهد أثناء تنفيذ هذا العقد وبعد انتهائه بعدم الإفصاح عن أي بيانات أو معلومات أو مستندات للغير، وعدم استغلالها بأي طريقة كانت، إلا ما تقتضيه إجراءات الدعوى أو يُلزم به النظام.',
  'يُعد رقم الجوال الموضح لكل طرف في صدر هذا العقد عنوانًا معتمدًا للمراسلات والإشعارات بين الطرفين، ويُعد الإبلاغ عبر الرسائل النصية أو تطبيق "واتساب" منتجًا لآثاره النظامية، ويلتزم كل طرف بإشعار الطرف الآخر كتابةً بأي تغيير يطرأ عليه، وإلا عُدّ الإبلاغ على الرقم المذكور صحيحًا ومنتجًا لآثاره.',
  'في حال نشوء أي خلاف حول تفسير هذا العقد أو تنفيذه يُسعى إلى حلّه وديًا خلال (خمسة عشر يومًا) من تاريخ إشعار أحد الطرفين للآخر به، فإن تعذّر ذلك تختص محاكم محافظة خميس مشيط بالنظر فيه، ويخضع هذا العقد للأنظمة المعمول بها في المملكة العربية السعودية، ومنها نظام المحاماة ولائحته التنفيذية.',
];
export const DEFAULT_FEE_TERMS =
  'ويُعتمد التاريخ الميلادي في تحديد مواعيد الاستحقاق، ويكون السداد نقدًا مقابل سند قبض، أو بالتحويل إلى الحساب البنكي الذي يحدده الطرف الأول. وفي حال تأخر الطرف الثاني عن سداد أي قسط مدة تزيد على (خمسة عشر يومًا) من تاريخ استحقاقه، تحلّ جميع الأقساط المتبقية وتصبح واجبة السداد فورًا دفعة واحدة، دون حاجة إلى إنذار أو حكم قضائي. ولا يؤثر صدور الحكم أو انتهاء الدعوى قبل حلول مواعيد الأقساط على استحقاقها.';

const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر', 'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر', 'الثامن عشر', 'التاسع عشر', 'العشرون', 'الحادي والعشرون', 'الثاني والعشرون', 'الثالث والعشرون', 'الرابع والعشرون', 'الخامس والعشرون'];
export const INSTALLMENT_LABELS = ['الدفعة المقدمة', 'القسط الأول', 'القسط الثاني', 'القسط الثالث', 'القسط الرابع', 'القسط الخامس', 'القسط السادس', 'القسط السابع', 'القسط الثامن', 'القسط التاسع', 'القسط العاشر', 'القسط الحادي عشر', 'القسط الثاني عشر'];

/** مسودة العقد الافتراضية: من بيانات المكتب والعميل والعقد المسجل */
export function defaultContractDoc(ctx: Ctx, contractId: string | null, clientId: string | null): ContractDoc {
  const owner = ctx.db.get<{ display_name: string }>("SELECT display_name FROM users WHERE role = 'owner' AND active = 1 ORDER BY created_at LIMIT 1");
  let total = 0;
  let scope = '';
  let installments: ContractDoc['installments'] = [];
  if (contractId) {
    const g = getContract(ctx, { id: contractId });
    clientId = g.contract.clientId;
    total = g.contract.fixedAmount ?? 0;
    scope = g.contract.scope ?? '';
    installments = g.feeItems.filter((i) => i.itemKind === 'installment').map((i) => ({ label: i.title, amount: i.amount, due: i.dueDate }));
  }
  const c = clientId ? ctx.db.get<{ name: string; id_type: string | null; id_number: string | null; phone: string | null }>('SELECT name, id_type, id_number, phone FROM clients WHERE id = ?', [clientId]) : null;
  return {
    date: todayRiyadh(ctx.now()),
    party1: { name: readSetting(ctx.db, 'office.name'), license: readSetting(ctx.db, 'office.license') || null, rep: owner ? `المالك ومدير المكتب المحامي/ ${owner.display_name}` : null, mobile: readSetting(ctx.db, 'office.phone') || null },
    party2: { name: c?.name ?? '', nationality: 'سعودي الجنسية', idLabel: c?.id_type || 'رقم الهوية الوطنية', idNumber: c?.id_number ?? null, mobile: c?.phone ?? null, extra: null },
    preamble: null,
    scope,
    total,
    feeType: 'مبلغًا مقطوعًا',
    installments: installments.length ? installments : total ? [{ label: 'دفعة واحدة عند توقيع العقد', amount: total, due: todayRiyadh(ctx.now()) }] : [],
    feeTerms: DEFAULT_FEE_TERMS,
    clauses: [...DEFAULT_CLAUSES_BEFORE_FEES, ...DEFAULT_CLAUSES_AFTER_FEES],
  };
}

export function getContractDoc(ctx: Ctx, input: { contractId: string }) {
  requireUser(ctx);
  requirePerm(ctx, 'fees.view');
  getContract(ctx, { id: input.contractId });
  const r = ctx.db.get<{ doc: string | null }>('SELECT doc FROM contracts WHERE id = ?', [input.contractId]);
  return { saved: !!r?.doc, doc: r?.doc ? (JSON.parse(r.doc) as ContractDoc) : defaultContractDoc(ctx, input.contractId, null) };
}

export function contractDocDefaults(ctx: Ctx, input: { clientId?: string | null }) {
  requirePerm(ctx, 'fees.manage');
  return defaultContractDoc(ctx, null, input.clientId ?? null);
}

function checkTotals(doc: ContractDoc) {
  const sum = doc.installments.reduce((a, i) => a + i.amount, 0);
  if (doc.installments.length && sum !== doc.total) throw new AppError('VALIDATION', `مجموع الأقساط (${fmtAmount(sum)}) لا يساوي إجمالي الأتعاب (${fmtAmount(doc.total)})`, { total: 'المجموع غير مطابق' });
}

export function saveContractDoc(ctx: Ctx, input: { contractId: string; doc: ContractDoc }) {
  requirePerm(ctx, 'fees.manage', 'لا تملك صلاحية تعديل العقود');
  getContract(ctx, { id: input.contractId });
  checkTotals(input.doc);
  ctx.db.run('UPDATE contracts SET doc = ?, updated_at = ?, updated_by = ? WHERE id = ?', [JSON.stringify(input.doc), ctx.now().toISOString(), ctx.user!.id, input.contractId]);
  logActivity(ctx, { action: 'update', entityType: 'contract', entityId: input.contractId, summary: `تعديل نص عقد الأتعاب: ${input.doc.party2.name}` });
  return { ok: true };
}

/** عقد جديد من النموذج: يُسجل في «الأتعاب» بأقساطه، ويُحفظ نصه */
export function createContractFromDoc(ctx: Ctx, input: { clientId: string; title: string; doc: ContractDoc; caseIds: string[] }) {
  requirePerm(ctx, 'fees.manage', 'لا تملك صلاحية تسجيل العقود');
  checkTotals(input.doc);
  let id = '';
  ctx.db.tx(() => {
    id = createContract(ctx, {
      clientId: input.clientId,
      kind: 'fee',
      parentContractId: null,
      title: input.title,
      contractNo: null,
      signedOn: input.doc.date,
      startDate: input.doc.date,
      endDate: null,
      scope: input.doc.scope,
      feeType: 'fixed',
      fixedAmount: input.doc.total,
      percentage: null,
      percentageBasis: null,
      status: 'active',
      notes: null,
      caseIds: input.caseIds,
    }).id;
    for (const it of input.doc.installments) saveFeeItem(ctx, { id: null, contractId: id, title: it.label || 'دفعة', amount: it.amount, dueDate: it.due ?? null, notes: null, itemKind: 'installment', basis: null });
    ctx.db.run('UPDATE contracts SET doc = ? WHERE id = ?', [JSON.stringify(input.doc), id]);
  });
  return { id };
}

const para = (t: string | null | undefined) => (t ? e(t).replace(/\n/g, '<br>') : '');
const riyal = (h: number) => fmtAmount(h).replace(/\s*ر\.س$/, '').replace(/\.00$/, '');

export function contractHtml(ctx: Ctx, input: { contractId: string }) {
  const { doc: d } = getContractDoc(ctx, input);
  const hij = (x: string) => hijriShort(x).replace(' هـ', '');
  const head = `
<div class="basm">بسم الله الرحمن الرحيم</div>
<h1>عقد أتعاب محاماة</h1>
<div class="parties">
  <p>بعون الله وتوفيقه تم الاتفاق في يوم ${e(weekdayName(d.date))} بتاريخ <bdi dir="ltr">${e(hij(d.date))}</bdi>هـ الموافق <bdi dir="ltr">${e(fmtDate(d.date))}</bdi>م بين كل من:</p>
  <p><b>أولًا:</b> ${e(d.party1.name)}${d.party1.license ? `، ترخيص رقم (<bdi dir="ltr">${e(d.party1.license)}</bdi>)` : ''}${d.party1.rep ? `، ويمثله ${e(d.party1.rep)}` : ''}${d.party1.mobile ? `، الجوال: <bdi dir="ltr">${e(d.party1.mobile)}</bdi>` : ''} <b>(طرف أول)</b></p>
  <p><b>ثانيًا:</b> ${e(d.party2.name)}${d.party2.nationality ? `، ${e(d.party2.nationality)}` : ''}${d.party2.idNumber ? `، ${e(d.party2.idLabel || 'رقم الهوية')}: <bdi dir="ltr">${e(d.party2.idNumber)}</bdi>` : ''}${d.party2.extra ? `، ${e(d.party2.extra)}` : ''}${d.party2.mobile ? `، الجوال: <bdi dir="ltr">${e(d.party2.mobile)}</bdi>` : ''} <b>(طرف ثاني)</b></p>
</div>`;
  const preamble = `<h2 class="center">تمهيد</h2><p class="j">حيث إن الطرف الأول محامٍ مرخّص له من وزارة العدل بمزاولة مهنة المحاماة${d.party1.license ? ` بموجب الترخيص رقم (<bdi dir="ltr">${e(d.party1.license)}</bdi>)` : ''} الصادر من وزارة العدل بالمملكة العربية السعودية، ولديه الخبرة الكافية واللازمة في اتخاذ كافة الإجراءات القضائية والنظامية، وفي إقامة الدعاوى والمطالبات أمام المحاكم بكافة أنواعها وبمختلف درجاتها، والتمثيل القانوني والنظامي عمومًا. وحيث إن الطرف الثاني قد رغب في توكيل مكتب محاماة للمرافعة والمدافعة عنه${d.preamble ? `، وأبدى رغبته في توكيل الطرف الأول في ${para(d.preamble)}` : ''}؛ فقد التقت إرادة الطرفين -وهما بكامل أهليتهما المعتبرة شرعًا ونظامًا- على ما يلي:</p>`;
  const before = d.clauses.slice(0, DEFAULT_CLAUSES_BEFORE_FEES.length);
  const after = d.clauses.slice(DEFAULT_CLAUSES_BEFORE_FEES.length);
  const list: { title: string; body: string }[] = [
    { title: '', body: 'يُعد التمهيد والمقدمة أعلاه جزءًا لا يتجزأ من هذا العقد، ومكمّلًا ومفسّرًا لأحكامه، وتُعد البيانات ووسائل التواصل الموضحة في المقدمة منتجةً لآثارها النظامية.' },
    { title: '"نطاق العقد"', body: `${para(d.scope)}${/بذل عناية/.test(d.scope) ? '' : '<br>ويلتزم الطرف الأول بذلك التزام الحريص ببذل العناية اللازمة من خلاله ومن خلال كافة المحامين التابعين له، ويُقر الطرف الثاني بأن التزام الطرف الأول هو التزام ببذل عناية لا بتحقيق نتيجة.'}` },
    ...before.filter(Boolean).map((b) => ({ title: '', body: para(b) })),
  ];
  const feeIndex = list.length;
  const rows = d.installments
    .map((i) => `<tr><td>${e(i.label)}</td><td><bdi dir="ltr">${e(riyal(i.amount))}</bdi> ريال</td><td>${i.due ? `<bdi dir="ltr">${e(fmtDate(i.due))}</bdi>م` : '—'}</td><td>${i.due ? `<bdi dir="ltr">${e(hij(i.due))}</bdi>هـ` : '—'}</td></tr>`)
    .join('');
  const words = amountToArabicWords(d.total).replace(/^فقط /, '').replace(/ لا غير$/, '');
  list.push({
    title: ': أتعاب المحاماة',
    body: `اتفق الطرفان على أن تكون أتعاب الطرف الأول عن الدعوى الموضحة تفاصيلها في البند الثاني ${e(d.feeType)} قدره (<bdi dir="ltr">${e(riyal(d.total))}</bdi>) ريال (${e(words)} فقط لا غير)${d.installments.length ? '، تُسدَّد على النحو الآتي:' : '.'}
${d.installments.length ? `<table class="inst"><thead><tr><th>الدفعة</th><th>المبلغ</th><th>تاريخ الاستحقاق</th><th>الموافق</th></tr></thead><tbody>${rows}<tr class="tot"><td>الإجمالي</td><td><bdi dir="ltr">${e(riyal(d.total))}</bdi> ريال</td><td colspan="2">${e(words)} فقط لا غير</td></tr></tbody></table>` : ''}
${para(d.feeTerms)}`,
  });
  list.push(...after.filter(Boolean).map((b) => ({ title: '', body: para(b) })));
  const n = list.length + 1;
  list.push({ title: '', body: `حُرّر هذا العقد من نسختين أصليتين، ويتكوّن من (${e(numberToArabicWords(n).replace(/^واحد$/, 'بند واحد'))}) بندًا، واستلم كل طرف نسخة أصلية واحدة للعمل بموجبها، ويُقر الطرفان بقراءتها والعلم بمحتواها علمًا نافيًا للجهالة، وبتوقيعهما على كافة صفحاتها تصبح ساريةَ النفاذ والمفعول فورًا.` });
  const clausesHtml = list
    .map((c, i) => `<section class="cl"><h3>البند ${ORD[i] ?? i + 1}${i === feeIndex ? c.title : c.title ? ` ${c.title}` : ''}</h3><div class="j">${c.body}</div></section>`)
    .join('');
  const stamp = officeStamp(ctx);
  const sign = `
<p class="center">والله الموفق،،،</p>
<table class="sign"><tr><td><b>(الطرف الأول)</b><div>${e(d.party1.name)}</div>${d.party1.license ? `<div>ترخيص رقم: <bdi dir="ltr">${e(d.party1.license)}</bdi></div>` : ''}<div class="sl">التوقيع: ..............................</div><div class="sl">الختم:</div>${stamp ? `<div class="cstamp">${stamp}</div>` : ''}</td>
<td><b>(الطرف الثاني)</b><div>${e(d.party2.name)}</div>${d.party2.idNumber ? `<div>${e(d.party2.idLabel || 'رقم الهوية')}: <bdi dir="ltr">${e(d.party2.idNumber)}</bdi></div>` : ''}<div class="sl">التوقيع: ..............................</div></td></tr></table>`;
  const page = letterheadPages(ctx, head + preamble + clausesHtml + sign, `<div class="psign"><span>توقيع الطرف الأول: ............</span><span>توقيع الطرف الثاني: ............</span></div>`);
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>عقد أتعاب — ${e(d.party2.name)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">
<style>
${reportFontCssText()}
${page.css}
* { box-sizing: border-box; }
body { font-family: 'IBM Plex Sans Arabic', 'Segoe UI', Tahoma, sans-serif; color: #1B2119; font-size: 11pt; line-height: 1.85; }
.basm { text-align: center; font-size: 12.5pt; font-weight: 600; }
h1 { text-align: center; font-size: 17pt; margin: 1mm 0 4mm; text-decoration: underline; text-decoration-color: #B8954F; text-underline-offset: 6px; }
.parties { border: 1px solid #B8954F; border-radius: 3mm; padding: 2mm 5mm; background: rgba(250, 247, 240, 0.85); margin-bottom: 4mm; }
.parties p { margin: 1mm 0; }
h2.center { text-align: center; font-size: 12.5pt; margin: 3mm 0 1mm; letter-spacing: 2px; color: #2A3925; }
.center { text-align: center; }
.j { text-align: justify; }
.cl { margin: 0 0 2.5mm; }
h3 { font-size: 11.5pt; margin: 0 0 0.5mm; color: #2A3925; break-after: avoid; page-break-after: avoid; }
table.inst { width: 100%; border-collapse: collapse; margin: 2mm 0; font-size: 10.5pt; break-inside: avoid; page-break-inside: avoid; }
table.inst th { background: #2A3925; color: #fff; padding: 1.2mm 2mm; border: 1px solid #2A3925; }
table.inst td { border: 1px solid #CFCBBD; padding: 1.2mm 2mm; text-align: center; background: rgba(255,255,255,0.9); }
table.inst tr.tot td { background: #F3ECDD; font-weight: 700; }
table.sign { width: 100%; margin-top: 6mm; break-inside: avoid; page-break-inside: avoid; }
table.sign td { width: 50%; text-align: center; vertical-align: top; line-height: 2.1; }
.cstamp { width: 36mm; height: 36mm; margin: 0 auto; } .cstamp svg { width: 100%; height: 100%; transform: rotate(-6deg); }
.sl { margin-top: 3mm; }
.psign { display: flex; justify-content: space-between; font-size: 9.5pt; color: #646D5F; padding: 2mm 20mm 0; }
</style></head><body>${page.html}</body></html>`;
  return { html, title: `عقد أتعاب — ${d.party2.name}`, hasLetterhead: page.hasLetterhead };
}

export async function contractDocOutput(ctx: Ctx, input: { contractId: string; action: 'preview' | 'print' | 'pdf' }) {
  const r = contractHtml(ctx, input);
  if (input.action === 'preview') return { html: r.html, hasLetterhead: r.hasLetterhead, saved: false };
  if (input.action === 'print') {
    if (!ctx.platform.printHtml) throw new AppError('INTERNAL', 'الطباعة غير متاحة على هذا الجهاز');
    await ctx.platform.printHtml(r.html);
  } else {
    if (!ctx.platform.htmlToPdf) throw new AppError('INTERNAL', 'الحفظ PDF غير متاح على هذا الجهاز');
    const dest = await ctx.platform.showSaveFile({ title: 'حفظ العقد PDF', defaultName: `${r.title.replace(/[\\/:*?"<>|]/g, ' ')}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!dest) return { html: null, hasLetterhead: r.hasLetterhead, saved: false };
    fs.writeFileSync(dest.toLowerCase().endsWith('.pdf') ? dest : dest + '.pdf', await ctx.platform.htmlToPdf(r.html));
  }
  logActivity(ctx, { action: 'export', entityType: 'contract', entityId: input.contractId, summary: `${input.action === 'print' ? 'طباعة' : 'حفظ PDF'}: ${r.title}` });
  return { html: null, hasLetterhead: r.hasLetterhead, saved: true };
}
