// الاتصال بواتساب عبر Baileys (جهاز مرتبط برمز QR). الجلسة تُحفظ في مجلد auth/ وتُستعاد تلقائيًا،
// مع إعادة الاتصال عند الانقطاع. يرد فقط على: رقم صاحب المكتب في الخاص، والقروب المحدد (من الأعضاء المربوطين).
import makeWASocket, { Browsers, DisconnectReason, fetchLatestBaileysVersion, isJidGroup, jidNormalizedUser, useMultiFileAuthState } from 'baileys';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import { normalizePhone } from './config.js';
import { maskPhone } from './log.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** نص الرسالة (نص عادي، أو نص ممتد، أو تعليق على صورة/مستند). */
export function messageText(m) {
  const msg = m.message?.ephemeralMessage?.message ?? m.message?.viewOnceMessageV2?.message ?? m.message;
  if (!msg) return null;
  return msg.conversation ?? msg.extendedTextMessage?.text ?? msg.imageMessage?.caption ?? msg.documentMessage?.caption ?? msg.videoMessage?.caption ?? null;
}

export function isVoice(m) {
  const msg = m.message?.ephemeralMessage?.message ?? m.message;
  return !!msg?.audioMessage;
}

/** هل ذُكر الوكيل أو رُدّ على رسالته؟ (لوضع mention في القروب) */
function addressedToMe(m, myJid) {
  const ctx = (m.message?.extendedTextMessage ?? m.message?.ephemeralMessage?.message?.extendedTextMessage)?.contextInfo;
  const me = jidNormalizedUser(myJid);
  return !!ctx && ((ctx.mentionedJid ?? []).some((j) => jidNormalizedUser(j) === me) || (ctx.participant && jidNormalizedUser(ctx.participant) === me));
}

export class WhatsApp {
  /** @param {{ cfg: any, log: any, office: any, agent: any, onReady?: () => void, listGroupsAndExit?: boolean }} d */
  constructor(d) {
    this.d = d;
    this.sock = null;
    this.retry = 0;
    this.ready = false;
  }

  async start() {
    const { cfg, log } = this.d;
    const { state, saveCreds } = await useMultiFileAuthState(cfg.authDir);
    const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));
    const sock = makeWASocket({
      auth: state,
      version,
      browser: Browsers.windows('سكرتير المكتب'),
      // سجل Baileys الداخلي مكتوم (قد يحتوي محتوى رسائل)
      logger: pino({ level: 'silent' }),
      markOnlineOnConnect: false,
      syncFullHistory: false,
    });
    this.sock = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', (u) => void this.onConnection(u));
    sock.ev.on('messages.upsert', (u) => void this.onMessages(u));
  }

  async onConnection({ connection, lastDisconnect, qr }) {
    const { log } = this.d;
    if (qr) {
      console.log('\nامسح رمز QR من واتساب في الجوال: الإعدادات ← الأجهزة المرتبطة ← ربط جهاز\n');
      qrcode.generate(qr, { small: true });
    }
    if (connection === 'open') {
      this.retry = 0;
      this.ready = true;
      log.info({ ev: 'connected' }, 'متصل بواتساب');
      if (this.d.listGroupsAndExit) {
        await this.printGroups();
        process.exit(0);
      }
      this.d.onReady?.();
    }
    if (connection === 'close') {
      this.ready = false;
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        log.error({ ev: 'logged_out' }, 'أُلغي ربط الجهاز من الجوال. احذف مجلد auth ثم شغّل البرنامج وامسح QR من جديد.');
        process.exit(1);
      }
      // إعادة الاتصال تلقائيًا بانتظار متزايد (حتى دقيقة)
      const wait = Math.min(60_000, 2000 * 2 ** this.retry++);
      log.warn({ ev: 'disconnected', code, retryInMs: wait }, 'انقطع الاتصال؛ إعادة المحاولة');
      await sleep(wait);
      await this.start().catch((e) => log.error({ ev: 'reconnect_failed', err: String(e.message).slice(0, 120) }, 'فشل إعادة الاتصال'));
    }
  }

  async printGroups() {
    const groups = await this.sock.groupFetchAllParticipating();
    const list = Object.values(groups).map((g) => ({ id: g.id, subject: g.subject, size: g.participants?.length ?? 0 }));
    console.log('\nالقروبات التي يشارك فيها هذا الرقم (انسخ المعرّف إلى ALLOWED_GROUP_ID في ملف .env):');
    for (const g of list) console.log(`  ${g.id}   ${g.subject}   (${g.size} عضو)`);
    console.log('');
    return list;
  }

  /** رقم المرسل الحقيقي (مع دعم معرّفات LID الجديدة في القروبات). */
  async senderPhone(m) {
    const k = m.key;
    const cands = [k.participantAlt, k.participant, k.remoteJidAlt, k.remoteJid].filter(Boolean);
    for (const j of cands) if (String(j).endsWith('@s.whatsapp.net')) return normalizePhone(j.split('@')[0].split(':')[0]);
    const lid = k.participant ?? k.remoteJid;
    if (lid?.endsWith('@lid')) {
      const pn = await this.sock.signalRepository?.lidMapping?.getPNForLID?.(lid).catch(() => null);
      if (pn) return normalizePhone(pn.split('@')[0].split(':')[0]);
    }
    return null;
  }

  async onMessages({ messages, type }) {
    if (type !== 'notify') return;
    for (const m of messages) {
      try {
        await this.handle(m);
      } catch (e) {
        this.d.log.error({ ev: 'handle_error', err: String(e.message).slice(0, 160) }, 'خطأ في معالجة رسالة');
      }
    }
  }

  async handle(m) {
    const { cfg, log, office, agent } = this.d;
    if (!m.message || m.key.fromMe) return;
    const chat = m.key.remoteJid;
    const group = isJidGroup(chat);
    // القبول: القروب المحدد فقط، أو الخاص من رقم صاحب المكتب فقط
    if (group && chat !== cfg.groupId) return;
    const phone = await this.senderPhone(m);
    if (!phone) return;
    if (!group && phone !== cfg.ownerNumber) return;
    // أمر خاص لصاحب المكتب: معرّفات القروبات
    const text = messageText(m);
    if (!group && text?.trim() === '/القروبات') {
      const list = await this.printGroups();
      return this.reply(chat, list.length ? list.map((g) => `${g.subject}\n${g.id}`).join('\n\n') : 'هذا الرقم ليس عضوًا في أي قروب.', m);
    }
    if (!office.members.length || Date.now() - (this.membersAt ?? 0) > 10 * 60_000) {
      await office.refreshMembers();
      this.membersAt = Date.now();
    }
    const member = office.memberByPhone(phone);
    if (!member) {
      log.info({ ev: 'ignored_unknown', who: maskPhone(phone) }, 'تجاهل رقم غير مربوط');
      return;
    }
    if (isVoice(m)) return this.reply(chat, 'الرسائل الصوتية غير مفعّلة حاليًا. اكتب طلبك من فضلك.', m);
    if (!text) return;
    if (group && cfg.groupMode === 'mention' && !addressedToMe(m, this.sock.user?.id) && text.trim() !== '/جديد') return;
    log.info({ ev: 'incoming', ctx: group ? 'group' : 'dm', len: text.length }, 'رسالة');
    await this.sock.readMessages([m.key]).catch(() => undefined);
    const typing = this.typing(chat);
    let reply;
    try {
      reply = await agent.handle({ chat, phone, senderName: member.name, text, context: group ? 'group' : 'dm' });
    } catch (e) {
      log.error({ ev: 'agent_error', err: String(e.message).slice(0, 160) }, 'خطأ من Claude أو البرنامج');
      reply = 'تعذر إكمال الطلب الآن. حاول بعد قليل.';
    }
    await typing.stop(reply ?? '');
    if (reply) await this.reply(chat, reply, m);
  }

  /** «يكتب الآن…» مع تأخير طبيعي يتناسب مع طول الرد. */
  typing(chat) {
    const started = Date.now();
    const sock = this.sock;
    void sock.presenceSubscribe(chat).catch(() => undefined);
    void sock.sendPresenceUpdate('composing', chat).catch(() => undefined);
    const keep = setInterval(() => void sock.sendPresenceUpdate('composing', chat).catch(() => undefined), 8000);
    return {
      async stop(text) {
        clearInterval(keep);
        if (text) {
          const want = Math.min(6000, 1200 + text.length * 18);
          const elapsed = Date.now() - started;
          if (elapsed < want) await sleep(want - elapsed);
        }
        await sock.sendPresenceUpdate('paused', chat).catch(() => undefined);
      },
    };
  }

  async reply(chat, text, quoted) {
    await this.sock.sendMessage(chat, { text }, quoted ? { quoted } : undefined);
  }

  /** رسالة إلى القروب (للمجدولات) مع إشارة للأعضاء. */
  async sendToGroup(text, mentions = []) {
    if (!this.ready || !this.d.cfg.groupId) return;
    const t = this.typing(this.d.cfg.groupId);
    await t.stop(text);
    await this.sock.sendMessage(this.d.cfg.groupId, { text, mentions });
  }
}
