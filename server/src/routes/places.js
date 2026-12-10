/**
 * Place requests: riders and drivers suggest a pickup/drop point that is not
 * in the landmark list yet. Near-duplicate suggestions (within 150 m) are merged
 * and counted as votes; an admin approves them into real landmarks.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const { Landmark, PlaceRequest } = require('../models');
const { requireAuth } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const { haversineKm, boundingBox } = require('../utils/geo');

const router = express.Router();
router.use(requireAuth);

const MERGE_KM = 0.15;
const EXISTS_KM = 0.08;
// Kolkata metro area (generous box) — keeps typos and far-away pins out.
const AREA = { minLat: 22.2, maxLat: 23.1, minLng: 88.0, maxLng: 88.75 };

const limiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 15, standardHeaders: true, legacyHeaders: false });

/** POST /api/places/requests { name, bnName?, zone?, lat, lng, note? } */
router.post('/requests', limiter, async (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 80);
  const bnName = String(req.body?.bnName || '').trim().slice(0, 80);
  const zone = String(req.body?.zone || '').trim().slice(0, 60);
  const note = String(req.body?.note || '').trim().slice(0, 200);
  const lat = Number(req.body?.lat);
  const lng = Number(req.body?.lng);
  if (name.length < 3) throw new HttpError(400, 'Enter the place name (at least 3 letters)', 'PLACE_NAME');
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new HttpError(400, 'Location is required', 'PLACE_GPS');
  if (lat < AREA.minLat || lat > AREA.maxLat || lng < AREA.minLng || lng > AREA.maxLng) {
    throw new HttpError(400, 'This location is outside our service area', 'PLACE_OUTSIDE');
  }

  // Already a landmark right here?
  const box = boundingBox(lat, lng, 0.3);
  const nearLm = await Landmark.find({
    isActive: true,
    lat: { $gte: box.minLat, $lte: box.maxLat },
    lng: { $gte: box.minLng, $lte: box.maxLng },
  }).lean();
  const existing = nearLm.find((l) => haversineKm(lat, lng, l.lat, l.lng) <= EXISTS_KM);
  if (existing) {
    return res.status(200).json({ status: 'EXISTS', landmark: existing });
  }

  const who = { userId: req.user._id, role: req.user.role, at: new Date() };
  const pending = await PlaceRequest.find({
    status: 'PENDING',
    lat: { $gte: box.minLat, $lte: box.maxLat },
    lng: { $gte: box.minLng, $lte: box.maxLng },
  });
  const twin = pending.find((p) => haversineKm(lat, lng, p.lat, p.lng) <= MERGE_KM);
  if (twin) {
    if (!twin.requestedBy.some((r) => String(r.userId) === String(req.user._id))) {
      twin.requestedBy.push(who);
      twin.votes = twin.requestedBy.length;
      if (note && !twin.note) twin.note = note;
      await twin.save();
    }
    return res.status(200).json({ status: 'MERGED', request: twin });
  }

  const created = await PlaceRequest.create({ name, bnName, zone, lat, lng, note, requestedBy: [who], votes: 1 });
  res.status(201).json({ status: 'CREATED', request: created });
});

/** GET /api/places/requests/mine */
router.get('/requests/mine', async (req, res) => {
  const items = await PlaceRequest.find({ 'requestedBy.userId': req.user._id })
    .select('-requestedBy')
    .sort({ createdAt: -1 })
    .limit(30)
    .lean();
  res.json({ items });
});

module.exports = router;
