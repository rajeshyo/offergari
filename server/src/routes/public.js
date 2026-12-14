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
const landmarkSearch = require('../services/landmarkSearch');
const { estimateAll, RATE_CARD, isNightSurge, BID_FLOOR_RATIO } = require('../utils/pricing');

const stops = require('../services/stops');

const router = express.Router();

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

/**
 * GET /api/landmarks?q=axis&zone=...&popular=1&limit=50&lat=..&lng=..
 * Searched in server memory (services/landmarkSearch.js): no database query per keystroke.
 * lat/lng (optional) rank nearby places higher.
 */
function landmarkQuery(src) {
  const num = (v) => (v === undefined || v === null || v === '' ? undefined : Number(v));
  return {
    q: String(src.q || '').slice(0, 60),
    zone: src.zone ? String(src.zone) : undefined,
    popular: src.popular === true || src.popular === '1' || src.popular === 'true' || src.popular === 1,
    limit: Number(src.limit) || 50,
    lat: num(src.lat),
    lng: num(src.lng),
  };
}

router.get('/landmarks', requireAuth, async (req, res) => {
  const items = await landmarkSearch.search(landmarkQuery(req.query));
  res.set('Cache-Control', 'private, max-age=120'); // the phone may reuse the same answer for 2 minutes
  res.json({ items });
});

/**
 * POST /api/landmarks/search { q, zone?, popular?, limit?, lat?, lng? } — same as GET, used by the app:
 * one fixed address means the browser's CORS pre-check (OPTIONS) is sent once per 2 hours
 * instead of before every search.
 */
router.post('/landmarks/search', requireAuth, async (req, res) => {
  res.json({ items: await landmarkSearch.search(landmarkQuery(req.body || {})) });
});

/** GET /api/landmarks/zones */
router.get('/landmarks/zones', requireAuth, async (_req, res) => {
  res.set('Cache-Control', 'private, max-age=600');
  res.json({ zones: await landmarkSearch.zones() });
});

/** GET /api/landmarks/nearest?lat=..&lng=..&limit=5 — auto-detect pickup via Haversine. */
router.get('/landmarks/nearest', requireAuth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new HttpError(400, 'lat & lng required');
  const limit = Math.min(Number(req.query.limit) || 5, 20);
  res.json({ items: await landmarkSearch.nearest(lat, lng, limit) });
});

/**
 * GET /api/fares/estimate?pickupId=..&dropId=..  (saved places)
 *   or ?pickupLat=..&pickupLng=..&dropLat=..&dropLng=..  (exact map pins; ids and pins can be mixed)
 * Recommended fare for every vehicle type.
 */
router.get('/fares/estimate', requireAuth, async (req, res) => {
  const q = req.query;
  const pt = (lat, lng) => (lat !== undefined && lng !== undefined ? { lat, lng } : null);
  const [pickup, drop] = await Promise.all([
    stops.resolveStop({ id: q.pickupId, point: pt(q.pickupLat, q.pickupLng) }, 'pickup'),
    stops.resolveStop({ id: q.dropId, point: pt(q.dropLat, q.dropLng) }, 'drop'),
  ]);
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
