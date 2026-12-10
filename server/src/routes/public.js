/**
 * Read-only lookup endpoints used by the app before / during booking:
 * runtime config, landmark search, nearest landmark, fare estimates, toto routes.
 */
const express = require('express');
const config = require('../config');
const { Landmark, Route } = require('../models');
const { requireAuth } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const { getSettings } = require('../services/settings');
const { nearest, round, boundingBox } = require('../utils/geo');
const { estimateAll, RATE_CARD, isNightSurge, BID_FLOOR_RATIO } = require('../utils/pricing');

const router = express.Router();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** GET /api/config — values the app needs at runtime. */
router.get('/config', async (_req, res) => {
  const settings = await getSettings();
  res.json({
    supportWhatsApp: settings.supportWhatsApp,
    companyUpiId: settings.companyUpiId,
    companyUpiName: settings.companyUpiName,
    passPlans: config.passPlans,
    rateCard: RATE_CARD,
    bidFloorRatio: BID_FLOOR_RATIO,
    lateCancelMinutes: config.lateCancelMinutes,
    lateCancelPenalty: config.lateCancelPenalty,
    searchWindowSec: config.searchWindowSec,
    counterBidSec: config.counterBidSec,
    driverAlertSec: config.driverAlertSec,
    isNightSurge: isNightSurge(),
  });
});

/** GET /api/landmarks?q=axis&zone=...&popular=1&limit=50 */
router.get('/landmarks', requireAuth, async (req, res) => {
  const { q, zone, popular } = req.query;
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const filter = { isActive: true };
  if (zone) filter.zone = String(zone);
  if (popular === '1' || popular === 'true') filter.isPopular = true;
  if (q && String(q).trim()) {
    const re = new RegExp(escapeRe(String(q).trim()), 'i');
    filter.$or = [{ name: re }, { bnName: re }, { zone: re }];
  }
  const items = await Landmark.find(filter).sort({ isPopular: -1, zone: 1, name: 1 }).limit(limit).lean();
  res.json({ items });
});

/** GET /api/landmarks/zones */
router.get('/landmarks/zones', requireAuth, async (_req, res) => {
  res.json({ zones: (await Landmark.distinct('zone', { isActive: true })).sort() });
});

/** GET /api/landmarks/nearest?lat=..&lng=..&limit=5 — auto-detect pickup via Haversine. */
router.get('/landmarks/nearest', requireAuth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new HttpError(400, 'lat & lng required');
  const limit = Math.min(Number(req.query.limit) || 5, 20);

  // Widen the search box until something is found (max ~20 km).
  let pool = [];
  for (const km of [1, 3, 8, 20]) {
    const b = boundingBox(lat, lng, km);
    pool = await Landmark.find({
      isActive: true,
      lat: { $gte: b.minLat, $lte: b.maxLat },
      lng: { $gte: b.minLng, $lte: b.maxLng },
    }).lean();
    if (pool.length >= limit) break;
  }
  const ranked = [];
  const rest = [...pool];
  while (rest.length && ranked.length < limit) {
    const best = nearest(lat, lng, rest);
    ranked.push({ ...best.item, distanceKm: round(best.distanceKm, 2) });
    rest.splice(rest.indexOf(best.item), 1);
  }
  res.json({ items: ranked });
});

/** GET /api/fares/estimate?pickupId=..&dropId=.. — recommended fare for every vehicle type. */
router.get('/fares/estimate', requireAuth, async (req, res) => {
  const [pickup, drop] = await Promise.all([
    Landmark.findById(req.query.pickupId).lean(),
    Landmark.findById(req.query.dropId).lean(),
  ]);
  if (!pickup || !drop) throw new HttpError(400, 'Unknown pickup or drop');
  const estimates = estimateAll(pickup, drop);
  res.json({ distanceKm: estimates[0].distanceKm, isNightSurge: estimates[0].isNightSurge, estimates });
});

/** GET /api/routes — Toto-sharing fixed routes. */
router.get('/routes', requireAuth, async (_req, res) => {
  const items = await Route.find({ isActive: true })
    .populate('orderedLandmarks', 'name bnName zone lat lng')
    .sort({ routeName: 1 })
    .lean();
  res.json({ items });
});

module.exports = router;
