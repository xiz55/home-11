// تخزين محلي بسيط في مجلد data/: سجل كل محادثة، والإجراءات المعلقة بانتظار التأكيد، وحالة الجدولة.
// الملفات محلية على جهاز المكتب فقط، والمجلد مستثنى من git.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export class Store {
  constructor(dir, { historyMessages = 30 } = {}) {
    this.dir = dir;
    this.max = historyMessages;
    fs.mkdirSync(path.join(dir, 'history'), { recursive: true, mode: 0o700 });
    this.statePath = path.join(dir, 'state.json');
    this.state = this.readJson(this.statePath, { lastSeq: null, sent: {}, digests: {}, pending: {} });
  }

  readJson(f, def) {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch {
      return def;
    }
  }

  writeJson(f, v) {
    fs.writeFileSync(`${f}.tmp`, JSON.stringify(v), { mode: 0o600 });
    fs.renameSync(`${f}.tmp`, f);
  }

  saveState() {
    this.writeJson(this.statePath, this.state);
  }

  histFile(chat) {
    return path.join(this.dir, 'history', `${createHash('sha256').update(chat).digest('hex').slice(0, 24)}.json`);
  }

  /** سجل المحادثة: [{role:'user'|'assistant', content:string}] */
  history(chat) {
    return this.readJson(this.histFile(chat), []);
  }

  append(chat, ...msgs) {
    const h = [...this.history(chat), ...msgs].slice(-this.max);
    // يبدأ السجل دائمًا برسالة مستخدم (متطلب الواجهة)
    while (h.length && h[0].role !== 'user') h.shift();
    this.writeJson(this.histFile(chat), h);
  }

  clear(chat) {
    fs.rmSync(this.histFile(chat), { force: true });
    delete this.state.pending[chat];
    this.saveState();
  }

  // ———— إجراءات بانتظار التأكيد (واحد لكل محادثة) ————
  setPending(chat, p, minutes) {
    this.state.pending[chat] = { ...p, id: randomUUID(), expires: Date.now() + minutes * 60_000 };
    this.saveState();
    return this.state.pending[chat];
  }

  takePending(chat) {
    const p = this.state.pending[chat];
    delete this.state.pending[chat];
    this.saveState();
    if (!p || p.expires < Date.now()) return null;
    return p;
  }

  hasPending(chat) {
    const p = this.state.pending[chat];
    return !!p && p.expires >= Date.now();
  }

  // ———— التذكيرات المرسلة (لمنع التكرار) ————
  wasSent(key) {
    return !!this.state.sent[key];
  }

  markSent(key) {
    this.state.sent[key] = Date.now();
    // تنظيف ما مضى عليه أكثر من 10 أيام
    const cut = Date.now() - 10 * 86400_000;
    for (const [k, t] of Object.entries(this.state.sent)) if (t < cut) delete this.state.sent[k];
    this.saveState();
  }
}
