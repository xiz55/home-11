'use strict';
const path = require('node:path');
const express = require('express');
const config = require('./src/config');
const sec = require('./src/security');
const publicRoutes = require('./src/routes/public');
const adminRoutes = require('./src/routes/admin');
const integrationRoutes = require('./src/routes/integration');
const jobs = require('./src/jobs');
const { renderMessage } = require('./src/views/booking');

const app = express();
app.disable('x-powered-by');
if (config.TRUST_PROXY) {
  const n = Number(config.TRUST_PROXY);
  app.set('trust proxy', Number.isNaN(n) ? config.TRUST_PROXY : n);
}
app.use(sec.securityHeaders);
app.use(sec.cookieParser);

// حماية إضافية: رفض طلبات POST القادمة من أصل مختلف (عدا إشعارات مزوّد الدفع)
app.use((req, res, next) => {
  if (req.method !== 'POST' || req.path.startsWith('/webhooks/')) return next();
  const origin = req.get('origin');
  const site = req.get('sec-fetch-site');
  if (site === 'cross-site' || site === 'same-site') return res.status(403).type('text/plain; charset=utf-8').send('طلب مرفوض');
  if (!origin || origin === 'null') return next();
  try {
    if (new URL(origin).host === req.get('host')) return next();
  } catch {
    /* ignore */
  }
  res.status(403).type('text/plain; charset=utf-8').send('طلب مرفوض');
});

app.use(
  express.static(path.join(config.ROOT, 'public'), {
    index: false,
    maxAge: config.isProd ? '7d' : 0,
    setHeaders: (res, p) => {
      if (p.endsWith('.woff2')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  }),
);

app.get('/healthz', (_req, res) => res.json({ ok: true }));
app.use('/api/integration/v1', integrationRoutes);
app.use('/admin', adminRoutes);
app.use('/', publicRoutes);

app.use((req, res) => {
  res.status(404).type('html').send(renderMessage({ title: 'الصفحة غير موجودة', message: 'الصفحة المطلوبة غير موجودة.', kind: 'warn' }));
});
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  console.error(err);
  if (res.headersSent) return;
  const status = err.status || err.statusCode || 500;
  if (req.path.startsWith('/api/')) return res.status(status).json({ error: status === 500 ? 'حدث خطأ غير متوقع' : 'طلب غير صالح' });
  res.status(status).type('html').send(renderMessage({ title: 'حدث خطأ', message: 'تعذّر إتمام الطلب. حاول مرة أخرى.', kind: 'error' }));
});

if (require.main === module) {
  app.listen(config.PORT, config.HOST, () => {
    console.log(`الموقع يعمل على http://localhost:${config.PORT}  (لوحة الإدارة: /admin)`);
  });
  jobs.start();
}

module.exports = app;
