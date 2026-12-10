/** Public Android app download: GET /api/app/latest (info) and GET /api/app/download (the APK). */
const express = require('express');
const releases = require('../services/appRelease');

const router = express.Router();

router.get('/latest', async (_req, res) => {
  res.set('Cache-Control', 'no-cache');
  res.json({ release: releases.publicView(await releases.latest()) || null });
});

router.get('/download', async (_req, res) => {
  await releases.streamLatest(res);
});

module.exports = router;
