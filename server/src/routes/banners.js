/**
 * Advertisement banners for the rider home / driver dashboard (public read; managed in /api/admin/banners).
 *   GET  /api/banners?for=rider|driver  active banners for that screen (never cached: admin edits show up on the next refresh)
 *   GET  /api/banners/:id/image  the picture (cached for a year; the URL changes when it is edited)
 *   POST /api/banners/:id/click  count a tap (for showing advertisers how many people opened it)
 */
const express = require('express');
const mongoose = require('mongoose');
const { AdBanner } = require('../models');
const { HttpError } = require('../utils/errors');

const router = express.Router();

/** Public JSON for one banner. */
function view(b) {
  return {
    _id: b._id,
    title: b.title,
    link: b.link,
    imageUrl: `/api/banners/${b._id}/image?v=${new Date(b.updatedAt).getTime()}`,
  };
}

function activeFilter(now = new Date(), audience) {
  return {
    isActive: true,
    ...(audience ? { audience: { $in: ['all', audience, null] } } : {}),
    $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gte: now } }] }],
  };
}

router.get('/', async (req, res) => {
  const audience = ['rider', 'driver'].includes(req.query.for) ? req.query.for : undefined;
  const items = await AdBanner.find(activeFilter(new Date(), audience)).sort({ sortOrder: 1, createdAt: -1 }).limit(20).lean();
  res.set('Cache-Control', 'no-cache'); // tiny list; always fresh so admin changes (links!) reach phones
  res.json({ items: items.map(view) });
});

router.get('/:id/image', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Not found');
  const b = await AdBanner.findById(req.params.id).select('+image mime').lean();
  if (!b) throw new HttpError(404, 'Not found');
  res.set('Content-Type', b.mime);
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.set('Cross-Origin-Resource-Policy', 'cross-origin'); // the app runs on another origin
  res.send(Buffer.from(b.image.buffer || b.image));
});

router.post('/:id/click', async (req, res) => {
  if (mongoose.isValidObjectId(req.params.id)) await AdBanner.updateOne({ _id: req.params.id }, { $inc: { clicks: 1 } });
  res.json({ ok: true });
});

module.exports = { router, view, activeFilter };
