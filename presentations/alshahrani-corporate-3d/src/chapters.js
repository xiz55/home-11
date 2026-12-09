// CHAPTERS — تحويل أطوال CONFIG إلى نسب تمرير (٠–١) لكل فصل وكل مقطع داخلي.
import { CONFIG } from './config.js';

export function buildChapters() {
  const list = CONFIG.chapters.map((c) => ({ ...c, len: c.subs ? c.subs.reduce((s, x) => s + x[1], 0) : c.vh }));
  const total = list.reduce((s, c) => s + c.len, 0);
  let acc = 0;
  const byId = {};
  for (const c of list) {
    c.p0 = acc / total;
    acc += c.len;
    c.p1 = acc / total;
    c.subSpans = [];
    if (c.subs) {
      let a = c.p0 * total;
      for (const [id, len] of c.subs) {
        c.subSpans.push({ id, p0: a / total, p1: (a + len) / total });
        a += len;
      }
    }
    byId[c.id] = c;
  }
  return { list, byId, total };
}

export const CH = buildChapters();

// أين نحن؟ الفصل والمقطع والتقدم داخلهما
export function locate(p) {
  const L = CH.list;
  let c = L[L.length - 1];
  for (const x of L) if (p < x.p1) { c = x; break; }
  const chT = (p - c.p0) / (c.p1 - c.p0);
  let sub = null;
  let subT = 0;
  let subIdx = -1;
  if (c.subSpans.length) {
    subIdx = c.subSpans.length - 1;
    for (let i = 0; i < c.subSpans.length; i++) if (p < c.subSpans[i].p1) { subIdx = i; break; }
    const s = c.subSpans[subIdx];
    sub = s.id;
    subT = (p - s.p0) / (s.p1 - s.p0);
  }
  return { ch: c.id, n: c.n, nav: c.nav, chT: Math.min(1, Math.max(0, chT)), sub, subIdx, subT: Math.min(1, Math.max(0, subT)) };
}

// نقطة الهدف للانتقال: منتصف منطقة الثبات
export function targetP(token) {
  const [id, sub] = token.split(':');
  const c = CH.byId[id];
  if (!c) return 0;
  if (sub) {
    const s = c.subSpans.find((x) => x.id === sub);
    if (s) return s.p0 + (s.p1 - s.p0) * 0.5;
  }
  if (id === 'opening') return 0;
  if (c.subSpans.length) {
    const s = c.subSpans[0];
    return s.p0 + (s.p1 - s.p0) * 0.5;
  }
  return c.p0 + (c.p1 - c.p0) * (id === 'contact' ? 0.7 : 0.5);
}
