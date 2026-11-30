'use strict';
// /api/integration/v1 — واجهة برنامج إدارة المكتب (قراءة فقط، بمفتاح ربط)
const express = require('express');
const I = require('../integration');
const S = require('../settings');
const files = require('../files');
const { rateLimit } = require('../security');

const router = express.Router();
router.use(rateLimit({ windowMs: 60000, max: 300, key: (req) => `int:${req.ip}`, message: 'طلبات كثيرة' }));
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const t = I.authenticate(req);
  if (!t) return res.status(401).json({ error: 'مفتاح الربط غير صالح أو أُلغي', code: 'UNAUTHENTICATED' });
  req.integration = t;
  next();
});

router.get('/ping', (req, res) => {
  res.json({ ok: true, apiVersion: I.API_VERSION, office: S.getSetting('office_name'), serverTime: new Date().toISOString(), tokenName: req.integration.name });
});

router.get('/changes', (req, res) => {
  res.json(I.changes(req.query.since, req.query.limit, S.siteUrl(req)));
});

router.get('/documents/:id', (req, res) => {
  const id = Number(req.params.id);
  const doc = Number.isSafeInteger(id) ? I.documentFor(id) : null;
  if (!doc) return res.status(404).json({ error: 'غير موجود' });
  if (doc.sha256) res.setHeader('X-Content-SHA256', doc.sha256);
  files.sendDoc(res, doc);
});

router.use((req, res) => res.status(404).json({ error: 'غير موجود' }));

module.exports = router;
