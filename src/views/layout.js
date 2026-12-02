'use strict';
const { html, raw } = require('../html');
const S = require('../settings');

// night: الواجهة العامة بألوان التجربة الافتتاحية (خلفية داكنة وغبار ذهبي وبطاقات بإطار ذهبي)
function page({ title, body, scripts = [], styles = [], bodyClass = '', noindex = false, description = '', night = false }) {
  const s = S.getAll();
  const fullTitle = title ? `${title} | ${s.office_name}` : s.office_name;
  return html`<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${fullTitle}</title>
${description ? html`<meta name="description" content="${description}">` : ''}
${noindex ? raw('<meta name="robots" content="noindex, nofollow">') : ''}
<meta name="theme-color" content="${night ? '#0d120c' : '#2a3925'}">
<link rel="icon" type="image/png" href="/img/favicon.png">
<link rel="preload" href="/fonts/ibm-plex-sans-arabic-arabic-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/fonts/ibm-plex-sans-arabic-arabic-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/css/site.css?v=2">
${night ? raw('<link rel="stylesheet" href="/css/night.css?v=1">\n<script src="/js/fx.js?v=1"></script>') : ''}
${styles.map((h) => html`<link rel="stylesheet" href="${h}">`)}
</head>
<body class="${bodyClass}">
${night ? raw('<canvas id="dust" class="dust" aria-hidden="true"></canvas>') : ''}
${body}
${scripts.map((src) => html`<script src="${src}" defer></script>`)}
</body>
</html>`.toString();
}

function siteHeader({ cta = true } = {}) {
  const license = S.getSetting('office_license');
  return html`<header class="site-header">
  <div class="wrap header-inner">
    <a class="brand" href="/" aria-label="الصفحة الرئيسية">
      <img src="/img/emblem-light.png" alt="" width="58" height="50">
      <span class="brand-text"><strong>مكتب المحامي محمد إبراهيم الشهراني</strong><small>للمحاماة والتوثيق والاستشارات القانونية</small>${license ? html`<small class="brand-license">ترخيص المحاماة رقم: <span class="ltr">${license}</span></small>` : ''}</span>
    </a>
    ${cta ? html`<a class="btn btn-primary btn-sm header-cta" href="/#choose">احجز استشارة</a>` : ''}
  </div>
</header>`;
}

module.exports = { page, siteHeader };
