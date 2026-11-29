'use strict';
// حسابات المكتب على تيك توك وسناب شات (تُضبط من لوحة الإدارة).
// شعارات المنصات من مكتبة Simple Icons (رخصة CC0).
const { html, raw } = require('../html');

const ICONS = {
  tiktok: raw('<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg>'),
  snapchat: raw('<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M12.206.793c.99 0 4.347.276 5.93 3.821.529 1.193.403 3.219.299 4.847l-.003.06c-.012.18-.022.345-.03.51.075.045.203.09.401.09.3-.016.659-.12 1.033-.301.165-.088.344-.104.464-.104.182 0 .359.029.509.09.45.149.734.479.734.838.015.449-.39.839-1.213 1.168-.089.029-.209.075-.344.119-.45.135-1.139.36-1.333.81-.09.224-.061.524.12.868l.015.015c.06.136 1.526 3.475 4.791 4.014.255.044.435.27.42.509 0 .075-.015.149-.045.225-.24.569-1.273.988-3.146 1.271-.059.091-.12.375-.164.57-.029.179-.074.36-.134.553-.076.271-.27.405-.555.405h-.03c-.135 0-.313-.031-.538-.074-.36-.075-.765-.135-1.273-.135-.3 0-.599.015-.913.074-.6.104-1.123.464-1.723.884-.853.599-1.826 1.288-3.294 1.288-.06 0-.119-.015-.18-.015h-.149c-1.468 0-2.427-.675-3.279-1.288-.599-.42-1.107-.779-1.707-.884-.314-.045-.629-.074-.928-.074-.54 0-.958.089-1.272.149-.211.043-.391.074-.54.074-.374 0-.523-.224-.583-.42-.061-.192-.09-.389-.135-.567-.046-.181-.105-.494-.166-.57-1.918-.222-2.95-.642-3.189-1.226-.031-.063-.052-.15-.055-.225-.015-.243.165-.465.42-.509 3.264-.54 4.73-3.879 4.791-4.02l.016-.029c.18-.345.224-.645.119-.869-.195-.434-.884-.658-1.332-.809-.121-.029-.24-.074-.346-.119-1.107-.435-1.257-.93-1.197-1.273.09-.479.674-.793 1.168-.793.146 0 .27.029.383.074.42.194.789.3 1.104.3.234 0 .384-.06.465-.105l-.046-.569c-.098-1.626-.225-3.651.307-4.837C7.392 1.077 10.739.807 11.727.807l.419-.015h.06z"/></svg>'),
};

const PLATFORMS = [
  { key: 'tiktok', setting: 'social_tiktok', name: 'تيك توك', hosts: ['tiktok.com'], url: (h) => `https://www.tiktok.com/@${h}` },
  { key: 'snapchat', setting: 'social_snapchat', name: 'سناب شات', hosts: ['snapchat.com'], url: (h) => `https://www.snapchat.com/add/${h}` },
];

/** يقبل اسم المستخدم (@name أو name) أو رابط الحساب، ويعيد القيمة المخزّنة أو يرمي خطأ */
function normalizeAccount(input, platform) {
  const v = String(input || '').trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) {
    let u;
    try {
      u = new URL(v);
    } catch {
      return null;
    }
    const okHost = platform.hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
    if (u.protocol !== 'https:' || !okHost) return null;
    // إزالة معاملات التتبع من روابط المشاركة
    u.search = '';
    u.hash = '';
    const m = u.pathname.match(platform.key === 'tiktok' ? /^\/@([A-Za-z0-9._-]{2,30})\/?$/ : /^\/add\/([A-Za-z0-9._-]{2,30})\/?$/);
    if (m) return m[1];
    return u.toString().slice(0, 200);
  }
  const h = v.replace(/^@/, '');
  return /^[A-Za-z0-9._-]{2,30}$/.test(h) ? h : null;
}

function accounts(s) {
  return PLATFORMS.map((p) => {
    const v = s[p.setting];
    if (!v) return null;
    const isUrl = /^https:\/\//.test(v);
    let handle = isUrl ? null : `@${v}`;
    if (isUrl) {
      const m = v.match(/tiktok\.com\/@([^/?#]+)/) || v.match(/snapchat\.com\/(?:add\/|@)([^/?#]+)/);
      if (m) handle = `@${decodeURIComponent(m[1])}`;
    }
    return { ...p, href: isUrl ? v : p.url(v), handle, icon: ICONS[p.key] };
  }).filter(Boolean);
}

function links(list) {
  return html`<div class="social-links">${list.map((a) => html`<a class="social-link" href="${a.href}" target="_blank" rel="noopener noreferrer" aria-label="حسابنا على ${a.name}">
      <span class="social-icon ${a.key}">${a.icon}</span>
      <span class="social-name">${a.name}</span>
      ${a.handle ? html`<span class="social-handle ltr">${a.handle}</span>` : ''}
    </a>`)}</div>`;
}

/** شريط المتابعة في الصفحة الرئيسية: الأيقونات ثم جملة الدعوة */
function homeSocial(s) {
  const list = accounts(s);
  if (!list.length) return '';
  return html`<section class="social-strip" aria-label="حساباتنا على وسائل التواصل">
    <div class="wrap">
      ${links(list)}
      <p class="social-title">ثقافتك القانونية تبدأ من هنا</p>
      <p class="social-text">نقدّم الاستشارات ونرد على أسئلتكم القانونية عبر حساباتنا لزيادة الوعي القانوني. تابعنا لتبقى على اطلاع بحقوقك.</p>
    </div>
  </section>`;
}

/** بطاقة المتابعة بعد الحجز */
function bookingSocial(s) {
  const list = accounts(s);
  if (!list.length) return '';
  return html`<div class="social-card">
    <h2>ثقافتك القانونية تبدأ من هنا</h2>
    <p class="social-text">تابع حساباتنا للرد على أسئلتك القانونية، ومحتوى توعوي يعزز ثقافتك القانونية.</p>
    ${links(list)}
  </div>`;
}

module.exports = { PLATFORMS, normalizeAccount, accounts, homeSocial, bookingSocial };
