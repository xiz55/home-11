'use strict';
const { userError } = require('./files');

const ID_TYPES = { national: 'هوية وطنية', iqama: 'إقامة', passport: 'جواز سفر' };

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

/** تحقق رقم الهوية الوطنية/الإقامة السعودية (10 أرقام، خوارزمية Luhn) */
function validSaudiId(id) {
  if (!/^[12]\d{9}$/.test(id)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const d = Number(id[i]);
    if (i % 2 === 0) {
      const x = d * 2;
      sum += Math.floor(x / 10) + (x % 10);
    } else sum += d;
  }
  return sum % 10 === 0;
}

/** يعيد { idType, idNumber } أو يرمي خطأ */
function identity(body, { optional = false } = {}) {
  const idType = String(body.id_type || '');
  let raw = toLatinDigits(body.id_number).replace(/[\s-]/g, '');
  if (!raw && optional) return { idType: null, idNumber: null };
  if (!ID_TYPES[idType]) throw userError('اختر نوع الهوية: هوية وطنية أو إقامة أو جواز سفر');
  if (!raw) throw userError(`رقم ${ID_TYPES[idType] === 'إقامة' ? 'الإقامة' : ID_TYPES[idType] === 'جواز سفر' ? 'جواز السفر' : 'الهوية الوطنية'} مطلوب`);
  if (idType === 'national') {
    if (!/^1\d{9}$/.test(raw)) throw userError('رقم الهوية الوطنية يتكون من 10 أرقام ويبدأ بالرقم 1');
    if (!validSaudiId(raw)) throw userError('رقم الهوية الوطنية غير صحيح، تأكد من كتابته');
  } else if (idType === 'iqama') {
    if (!/^2\d{9}$/.test(raw)) throw userError('رقم الإقامة يتكون من 10 أرقام ويبدأ بالرقم 2');
    if (!validSaudiId(raw)) throw userError('رقم الإقامة غير صحيح، تأكد من كتابته');
  } else {
    raw = raw.toUpperCase();
    if (!/^[A-Z0-9]{6,15}$/.test(raw)) throw userError('رقم جواز السفر يتكون من 6 إلى 15 حرفًا لاتينيًا أو رقمًا');
  }
  return { idType, idNumber: raw };
}

function text(v, { min = 0, max = 2000, label }) {
  const s = String(v ?? '').replace(/\r\n/g, '\n').trim();
  if (s.length < min) throw userError(min <= 1 ? `${label} مطلوب` : `${label}: الحد الأدنى ${min} حرفًا`);
  if (s.length > max) throw userError(`${label}: الحد الأقصى ${max} حرف`);
  return s;
}

function clientFields(body, settings, { optionalId = false } = {}) {
  const name = text(body.name, { min: 2, max: 80, label: 'الاسم' });
  const phone = normalizeSaudiMobile(body.phone);
  if (!phone) throw userError('رقم الجوال غير صحيح. اكتبه بصيغة 05XXXXXXXX');
  const city = text(body.city, { min: 2, max: 60, label: 'المدينة' });
  const { idType, idNumber } = identity(body, { optional: optionalId });
  const category = String(body.category || '');
  if (!settings.categories.includes(category)) throw userError('اختر تصنيف الموضوع');
  const description = text(body.description, { min: 20, max: 3000, label: 'وصف المشكلة' });
  const otherParty = text(body.other_party, { min: 0, max: 200, label: 'اسم الطرف الآخر' }) || null;
  let email = String(body.email || '').trim() || null;
  if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120)) throw userError('البريد الإلكتروني غير صحيح');
  if (body.consent !== 'yes') throw userError('يلزم الموافقة على سياسة الخصوصية وشروط الخدمة');
  return { name, phone, city, idType, idNumber, category, description, otherParty, email };
}

module.exports = { ID_TYPES, toLatinDigits, normalizeSaudiMobile, displayPhone, text, clientFields, identity, validSaudiId };
