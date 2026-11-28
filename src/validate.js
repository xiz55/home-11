'use strict';
const { userError } = require('./files');

function toLatinDigits(s) {
  return String(s ?? '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/** يقبل 05xxxxxxxx أو 5xxxxxxxx أو +9665xxxxxxxx ويعيد 9665xxxxxxxx */
function normalizeSaudiMobile(input) {
  let s = toLatinDigits(input).replace(/[\s\-()]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  if (s.startsWith('00')) s = s.slice(2);
  if (/^9665\d{8}$/.test(s)) return s;
  if (/^05\d{8}$/.test(s)) return '966' + s.slice(1);
  if (/^5\d{8}$/.test(s)) return '966' + s;
  return null;
}
function displayPhone(p) {
  if (!p) return '';
  const local = '0' + String(p).slice(3);
  return `${local.slice(0, 3)} ${local.slice(3, 6)} ${local.slice(6)}`;
}

function text(v, { min = 0, max = 2000, label }) {
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  if (s.length < min) throw userError(min <= 1 ? `${label} مطلوب` : `${label}: الحد الأدنى ${min} حرفًا`);
  if (s.length > max) throw userError(`${label}: الحد الأقصى ${max} حرف`);
  return s;
}

function clientFields(body, settings) {
  const name = text(body.name, { min: 2, max: 80, label: 'الاسم' });
  const phone = normalizeSaudiMobile(body.phone);
  if (!phone) throw userError('رقم الجوال غير صحيح. اكتبه بصيغة 05XXXXXXXX');
  const category = String(body.category || '');
  if (!settings.categories.includes(category)) throw userError('اختر تصنيف الموضوع');
  const description = text(body.description, { min: 20, max: 3000, label: 'وصف المشكلة' });
  const otherParty = text(body.other_party, { min: 0, max: 200, label: 'اسم الطرف الآخر' }) || null;
  let email = String(body.email || '').trim() || null;
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120)) throw userError('البريد الإلكتروني غير صحيح');
  if (body.consent !== 'yes') throw userError('يلزم الموافقة على سياسة الخصوصية وشروط الخدمة');
  return { name, phone, category, description, otherParty, email };
}

module.exports = { toLatinDigits, normalizeSaudiMobile, displayPhone, text, clientFields };
