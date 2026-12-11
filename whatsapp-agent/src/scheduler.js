// المهام المجدولة (كل دقيقة): ملخص الأسبوع، التذكير قبل المواعيد، والتبليغ بالمهام الجديدة.
// الرسائل المجدولة تُبنى مباشرة من بيانات البرنامج (دون Claude): أدق وأسرع ودون تكلفة.
import { riyadh, addDays, riyadhToDate, fmtDate, fmtTime, fmtLead } from './time.js';

const KIND = { hearing: 'جلسة', consultation: 'استشارة', meeting: 'اجتماع', task: 'مهمة', deadline: 'موعد نهائي' };
const KIND_PL = { hearing: 'جلسات', consultation: 'استشارات', meeting: 'اجتماعات', task: 'مهام', deadline: 'مواعيد نهائية' };
const SKIP = new Set(['cancelled', 'done', 'held', 'no_show', 'postponed', 'adjourned_done']);

/** لحظة بدء الحدث. */
export function eventStart(e) {
  if (e.startsAt) return new Date(e.startsAt);
  return riyadhToDate(e.date, e.time || '09:00');
}

/** نص ملخص الأسبوع. */
export function buildDigest(events, from, to) {
  const act = events.filter((e) => !SKIP.has(e.status));
  const count = (k) => act.filter((e) => e.kind === k).length;
  const lines = [`📅 *ملخص أسبوع المكتب* (${fmtDate(from)} – ${fmtDate(to)})`, ''];
  const totals = ['hearing', 'meeting', 'consultation', 'task', 'deadline'].filter((k) => count(k)).map((k) => `${count(k)} ${KIND_PL[k]}`);
  lines.push(totals.length ? `عندكم هذا الأسبوع: ${totals.join('، ')}.` : 'لا توجد مواعيد مسجلة هذا الأسبوع.');
  const byPerson = new Map();
  for (const e of act) {
    const k = e.responsible || 'دون مسؤول';
    if (!byPerson.has(k)) byPerson.set(k, []);
    byPerson.get(k).push(e);
  }
  for (const [who, list] of [...byPerson.entries()].sort((a, b) => (a[0] === 'دون مسؤول' ? 1 : b[0] === 'دون مسؤول' ? -1 : a[0].localeCompare(b[0], 'ar')))) {
    lines.push('', `👤 *${who}* (${list.length})`);
    for (const e of list.sort((a, b) => eventStart(a) - eventStart(b)))
      lines.push(`• ${KIND[e.kind] ?? e.kind}: ${e.title.replace(/^جلسة: /, '')} — ${fmtDate(e.date)}${e.time ? ` ${fmtTime(e.time)}` : ''}${e.location ? ` — ${e.location}` : ''}`);
  }
  if (byPerson.has('دون مسؤول')) lines.push('', '⚠️ توجد بنود دون مسؤول؛ حددوا المسؤول عنها من البرنامج.');
  return lines.join('\n');
}

export class Scheduler {
  /** @param {{ office: any, store: any, cfg: any, log: any, send: (text: string, mentions?: string[]) => Promise<void>, agent: any, now?: () => Date }} d */
  constructor(d) {
    this.d = d;
    this.now = d.now ?? (() => new Date());
    this.timer = null;
    this.busy = false;
  }

  start() {
    this.timer = setInterval(() => void this.tick(), 60_000);
    void this.tick();
  }
  stop() {
    clearInterval(this.timer);
  }

  owner() {
    return this.d.cfg.ownerNumber;
  }

  mentionFor(name) {
    const m = this.d.office.members.find((x) => x.name === name);
    return m ? { tag: `@${m.phone}`, jid: `${m.phone}@s.whatsapp.net` } : null;
  }

  async tick() {
    if (this.busy || !this.d.cfg.groupId) return;
    this.busy = true;
    try {
      await this.weeklyDigest();
      await this.reminders();
      await this.newTasks();
    } catch (e) {
      this.d.log.warn({ ev: 'scheduler_error', err: String(e.message).slice(0, 120) }, 'خطأ في الجدولة');
    } finally {
      this.busy = false;
    }
  }

  async weeklyDigest() {
    const { cfg, store, office } = this.d;
    const t = riyadh(this.now());
    if (t.weekday !== cfg.digestDay || t.time < cfg.digestTime || store.state.digests[t.date]) return;
    const to = addDays(t.date, 6);
    const ev = await office.call(this.owner(), 'calendar.events', { from: t.date, to }, 'group');
    await this.d.send(buildDigest(ev, t.date, to));
    store.state.digests[t.date] = true;
    store.saveState();
    this.d.log.info({ ev: 'weekly_digest', count: ev.length }, 'أُرسل ملخص الأسبوع');
  }

  async reminders() {
    const { cfg, store, office } = this.d;
    const now = this.now();
    const t = riyadh(now);
    const ev = await office.call(this.owner(), 'calendar.events', { from: t.date, to: addDays(t.date, 3) }, 'group');
    for (const e of ev) {
      if (SKIP.has(e.status)) continue;
      const start = eventStart(e);
      const left = (start.getTime() - now.getTime()) / 60_000;
      if (left <= 0) continue;
      for (const off of cfg.remind[e.kind] ?? []) {
        const key = `${e.kind}:${e.id}:${e.date}:${e.time ?? ''}:${off}`;
        // نافذة الإرسال: حين يحين وقت التذكير، وقبل أن يحين تذكير أقرب
        if (left > off || store.wasSent(key)) continue;
        const shorter = (cfg.remind[e.kind] ?? []).filter((o) => o < off && left <= o);
        if (shorter.length) {
          store.markSent(key);
          continue;
        }
        const m = e.responsible ? this.mentionFor(e.responsible) : null;
        const when = e.kind === 'task' || e.kind === 'deadline' ? `الاستحقاق ${fmtDate(e.date)}${e.time ? ` ${fmtTime(e.time)}` : ''}` : `${fmtDate(e.date)} ${fmtTime(e.time)} (${fmtLead(Math.round(left))})`;
        const text = [`⏰ *تذكير ${KIND[e.kind] ?? ''}*: ${e.title.replace(/^جلسة: /, '')}`, when, e.location ? `المكان: ${e.location}` : null, e.responsible ? `المسؤول: ${m ? m.tag : e.responsible}` : 'دون مسؤول محدد']
          .filter(Boolean)
          .join('\n');
        await this.d.send(text, m ? [m.jid] : []);
        store.markSent(key);
        this.d.log.info({ ev: 'reminder', kind: e.kind, off }, 'تذكير');
      }
    }
  }

  async newTasks() {
    const { store, office, agent } = this.d;
    if (store.state.lastSeq === null) {
      store.state.lastSeq = (await office.changes(-1)).maxSeq;
      store.saveState();
      return;
    }
    const ch = await office.changes(store.state.lastSeq);
    for (const e of ch.events) {
      if (agent?.createdTaskIds.has(e.id)) continue;
      const m = e.assigneeName ? this.mentionFor(e.assigneeName) : null;
      const text = [
        `📌 *مهمة جديدة*: ${e.title}`,
        e.fileNo || e.caseTitle ? `القضية: ${[e.fileNo, e.caseTitle].filter(Boolean).join(' — ')}` : null,
        e.dueDate ? `الاستحقاق: ${fmtDate(e.dueDate)}${e.dueTime ? ` ${fmtTime(e.dueTime)}` : ''}` : null,
        `المسؤول: ${m ? m.tag : e.assigneeName || 'غير محدد'}`,
        e.createdBy ? `أضافها: ${e.createdBy}` : null,
      ]
        .filter(Boolean)
        .join('\n');
      await this.d.send(text, m ? [m.jid] : []);
    }
    store.state.lastSeq = ch.maxSeq;
    store.saveState();
  }
}
