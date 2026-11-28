'use strict';
// قوالب HTML آمنة: كل القيم المُدرجة تُهرَّب تلقائيًا ما لم تُغلَّف بـ raw().

class Raw {
  constructor(s) {
    this.s = String(s);
  }
  toString() {
    return this.s;
  }
}
const raw = (s) => new Raw(s);

function esc(v) {
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function render(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return new Raw(out);
}

/** نص متعدد الأسطر إلى فقرات آمنة */
function paragraphs(text) {
  if (!text) return raw('');
  return raw(
    String(text)
      .split(/\n{2,}/)
      .map((p) => `<p>${esc(p.trim()).replace(/\n/g, '<br>')}</p>`)
      .join(''),
  );
}

/** JSON آمن داخل <script type="application/json"> */
function jsonScript(id, obj) {
  const s = JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
  return raw(`<script type="application/json" id="${esc(id)}">${s}</script>`);
}

module.exports = { html, raw, esc, render, paragraphs, jsonScript, Raw };
