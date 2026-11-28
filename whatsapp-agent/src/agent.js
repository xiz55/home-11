// عقل الوكيل: Claude مع أدوات برنامج المكتب، وسجل لكل محادثة، وتأكيد إلزامي (في الكود) قبل التعديلات المهمة.
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { TOOL_DEFS, confirmationNeeded, runTool } from './tools.js';
import { riyadh, dayName } from './time.js';

export const NO_REPLY = '<لا_رد>';
const CONFIRM_RE = /^\s*(تأكيد|تاكيد|أكد|اكد|أؤكد|نعم\s*أكد|نعم\s*اكد|موافق|تم\s*التأكيد)\s*[.!]?\s*$/;
const CANCEL_RE = /^\s*(إلغاء|الغاء|ألغ|الغ|لا|تراجع)\s*[.!]?\s*$/;

/** تعليمات صاحب المكتب الخاصة من prompt.md (تُقرأ عند كل رسالة، فالتعديل يسري دون إعادة تشغيل). */
function customPrompt(file) {
  try {
    // تُتجاهل التعليقات <!-- --> والأسطر المعطلة التي تبدأ بـ #
    const t = file
      ? fs
          .readFileSync(file, 'utf8')
          .replace(/<!--[\s\S]*?-->/g, '')
          .split('\n')
          .filter((l) => !l.trim().startsWith('#'))
          .join('\n')
          .trim()
      : '';
    return t ? `\n\nتعليمات صاحب المكتب (التزم بها ما لم تخالف قواعد الأمان أعلاه):\n${t}` : '';
  } catch {
    return '';
  }
}

function systemPrompt({ now, members, context, senderName }) {
  const t = riyadh(now);
  return `أنت «سكرتير المكتب»: مساعد قانوني إداري لمكتب محاماة سعودي، تعمل عبر واتساب ومرتبط ببرنامج إدارة المكتب.
اليوم ${dayName(t.date)} ${t.date}، الساعة ${t.time} بتوقيت الرياض. كل التواريخ والأوقات بتوقيت الرياض والتقويم الميلادي.
أعضاء المكتب: ${members.map((m) => m.name).join('، ') || '—'}.
${context === 'group' ? `أنت في قروب المكتب. المرسل الحالي: ${senderName}.` : `أنت في محادثة خاصة مع ${senderName}.`}

القواعد:
- اكتب بالعربية الفصحى المبسطة، بأسلوب مهني ومختصر يناسب واتساب (أسطر قصيرة، دون جداول Markdown). استخدم *نجمة* للخط العريض عند الحاجة فقط.
- اعتمد على الأدوات للحصول على البيانات. لا تختلق أسماء أو أرقام قضايا أو مواعيد. إن لم تجد شيئًا فقل ذلك.
- عند تطابق الاسم مع أكثر من قضية أو عميل، اسأل للتحديد ولا تختر بنفسك.
- لا تذكر الأتعاب أو المبالغ أو المدفوعات في القروب أبدًا.
- لا يوجد حذف. «الإلغاء» يكون بتغيير الحالة إلى ملغى.
- بعض التعديلات (تغيير موعد أو مسؤول، أو إلغاء/تأجيل) يطلب النظام تأكيدها: إن أعادت الأداة needs_confirmation فاشرح التغيير المطلوب باختصار واطلب من أحد الأعضاء الرد بكلمة «تأكيد» أو «إلغاء». لا تدّعِ أنه نُفّذ.
- بعد أي إضافة أو تعديل ناجح، أكد ما تم في سطر أو سطرين.
${context === 'group' ? `- إن كانت الرسالة حديثًا جانبيًا بين الأعضاء لا يحتاج تدخلك (تحية عابرة، نقاش لا يخصك)، فأجب بالنص ${NO_REPLY} فقط ولا شيء غيره.` : ''}`;
}

export class Agent {
  /**
   * @param {{ office: import('./office.js').Office, store: import('./store.js').Store, cfg: any, log: any, client?: any, now?: () => Date }} d
   */
  constructor(d) {
    this.d = d;
    this.client = d.client ?? new Anthropic({ apiKey: d.cfg.anthropicKey });
    this.now = d.now ?? (() => new Date());
    /** معرّفات مهام أنشأها الوكيل (لا يُعاد التبليغ عنها كمهمة جديدة) */
    this.createdTaskIds = new Set();
  }

  /** يعالج رسالة نصية واردة ويعيد نص الرد (أو null للصمت). */
  async handle({ chat, phone, senderName, text, context }) {
    const { store, cfg, log } = this.d;
    const trimmed = text.trim();
    if (trimmed === '/جديد') {
      store.clear(chat);
      return 'تم مسح سجل المحادثة. نبدأ من جديد.';
    }
    // تأكيد أو إلغاء إجراء معلق — يُنفّذ في الكود مباشرة دون النموذج
    if (store.hasPending(chat) && CONFIRM_RE.test(trimmed)) {
      const p = store.takePending(chat);
      try {
        const res = await runTool(this.d.office, p.tool, p.input, { phone, context, now: this.now() });
        log.info({ ev: 'confirmed_action', tool: p.tool }, 'تنفيذ إجراء مؤكد');
        store.append(chat, { role: 'user', content: `[${senderName}]: تأكيد` }, { role: 'assistant', content: `نُفّذ: ${p.summary}` });
        void res;
        return `✅ تم بتأكيد ${senderName}: ${p.summary}`;
      } catch (e) {
        log.warn({ ev: 'confirmed_action_failed', tool: p.tool }, 'فشل الإجراء المؤكد');
        return `تعذر التنفيذ: ${e.message}`;
      }
    }
    if (store.hasPending(chat) && CANCEL_RE.test(trimmed)) {
      store.takePending(chat);
      return 'تم إلغاء الطلب، ولم يُنفّذ أي تعديل.';
    }

    const members = this.d.office.members;
    const messages = [...store.history(chat), { role: 'user', content: `[${senderName}]: ${trimmed}` }];
    let reply = '';
    for (let i = 0; i < 8; i++) {
      const res = await this.client.messages.create({
        model: cfg.model,
        max_tokens: 1200,
        system: systemPrompt({ now: this.now(), members, context, senderName }) + customPrompt(cfg.promptFile),
        tools: TOOL_DEFS,
        messages,
      });
      const toolUses = res.content.filter((b) => b.type === 'tool_use');
      reply = res.content
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('\n')
        .trim();
      if (res.stop_reason !== 'tool_use' || !toolUses.length) break;
      messages.push({ role: 'assistant', content: res.content });
      const results = [];
      for (const tu of toolUses) {
        results.push({ type: 'tool_result', tool_use_id: tu.id, ...(await this.execTool(chat, tu.name, tu.input, { phone, context, senderName })) });
      }
      messages.push({ role: 'user', content: results });
    }
    if (!reply || reply.includes(NO_REPLY)) {
      if (context === 'dm') reply = reply.replace(NO_REPLY, '').trim() || 'تم.';
      else return null;
    }
    store.append(chat, { role: 'user', content: `[${senderName}]: ${trimmed}` }, { role: 'assistant', content: reply });
    return reply;
  }

  async execTool(chat, name, input, { phone, context, senderName }) {
    const { store, cfg, log } = this.d;
    const need = confirmationNeeded(name, input);
    if (need) {
      const summary = `${need}: ${JSON.stringify(input)}`;
      store.setPending(chat, { tool: name, input, summary: describe(name, input), requestedBy: senderName }, cfg.confirmMinutes);
      log.info({ ev: 'pending_confirmation', tool: name }, 'إجراء بانتظار التأكيد');
      return { content: JSON.stringify({ status: 'needs_confirmation', reason: need, summary, expires_in_minutes: cfg.confirmMinutes }) };
    }
    try {
      const r = await runTool(this.d.office, name, input, { phone, context, now: this.now() });
      if (name === 'create_task' && r?.id) this.createdTaskIds.add(r.id);
      log.info({ ev: 'tool', tool: name, ok: true }, 'أداة');
      return { content: JSON.stringify(r) };
    } catch (e) {
      log.info({ ev: 'tool', tool: name, ok: false, code: e.code }, 'أداة');
      return { content: JSON.stringify({ error: e.message, fields: e.fields }), is_error: true };
    }
  }
}

/** وصف عربي مختصر للإجراء المعلق (يظهر في رسالة التنفيذ). */
export function describe(tool, i) {
  const parts = [];
  if (i.date) parts.push(`التاريخ ${i.date}`);
  if (i.time || i.start_time) parts.push(`الوقت ${i.time ?? i.start_time}${i.end_time ? `–${i.end_time}` : ''}`);
  if (i.due_date) parts.push(`الاستحقاق ${i.due_date}${i.due_time ? ` ${i.due_time}` : ''}`);
  if (i.assignee_name || i.responsible_name) parts.push(`المسؤول ${i.assignee_name ?? i.responsible_name}`);
  if (i.status) parts.push(`الحالة ${i.status}`);
  const what = { update_task: 'تعديل مهمة', update_consultation: 'تعديل استشارة', update_meeting: 'تعديل اجتماع' }[tool] ?? tool;
  return `${what} (${parts.join('، ') || 'تعديل'})`;
}
