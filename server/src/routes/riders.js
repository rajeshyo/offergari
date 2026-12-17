/** Rider-side late-cancellation penalty flow. */
const express = require('express');
const { User } = require('../models');
const { requireAuth, requireRole } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const config = require('../config');
const { emitToUser } = require('../sockets/io');
const { sendPush } = require('../services/notify');

const router = express.Router();
router.use(requireAuth, requireRole('RIDER'));

/** Public card of a driver for the rider (no phone number). */
const favCard = (d) =>
  d ? { _id: d._id, name: d.name, vehicleType: d.vehicleType, vehicleNumber: d.vehicleNumber, rating: d.rating ?? 5, code: d.referralCode } : null;
const DRIVER_FIELDS = 'name vehicleType vehicleNumber rating referralCode role partTime isBlocked';

/** GET /api/riders/favorite-driver — the driver whose QR I scanned (gets my requests first). */
router.get('/favorite-driver', async (req, res) => {
  const d = req.user.favoriteDriverId ? await User.findById(req.user.favoriteDriverId).select(DRIVER_FIELDS) : null;
  res.json({ driver: d && !d.isBlocked ? favCard(d) : null, firstSec: config.favoriteFirstSec });
});

/** PUT /api/riders/favorite-driver { code } — scanned a driver's QR / opened their link / typed their code. */
router.put('/favorite-driver', async (req, res) => {
  const raw = String(req.body?.code || '').trim();
  // Accept the bare code or the whole link (…/d/CODE).
  const code = (raw.match(/\/d\/([A-Za-z0-9]+)/)?.[1] || raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) throw new HttpError(400, "Scan the driver's QR or type their code");
  const d = await User.findOne({ referralCode: code }).select(DRIVER_FIELDS);
  if (!d || d.isBlocked || !(d.role === 'DRIVER' || d.partTime)) throw new HttpError(404, 'Driver code not found', 'BAD_DRIVER_CODE');
  if (d._id.equals(req.user._id)) throw new HttpError(400, 'This is your own code');
  req.user.favoriteDriverId = d._id;
  await req.user.save();
  require('../services/notify')
    .notifyUser(d, {
      type: 'FAVORITE_ADDED',
      en: ['⭐ New regular passenger', `${req.user.name} saved you as their driver. You will see their ride requests first.`],
      bn: ['⭐ নতুন নিয়মিত যাত্রী', `${req.user.name} আপনাকে তাঁর ড্রাইভার হিসেবে রেখেছেন। তাঁর রাইড আগে আপনি দেখবেন।`],
    })
    .catch(() => null);
  res.json({ driver: favCard(d), firstSec: config.favoriteFirstSec });
});

/** DELETE /api/riders/favorite-driver */
router.delete('/favorite-driver', async (req, res) => {
  req.user.favoriteDriverId = null;
  await req.user.save();
  res.json({ driver: null });
});

/** GET /api/riders/penalty — amount, driver UPI and a ready-made UPI pay link. */
router.get('/penalty', async (req, res) => {
  const u = req.user;
  if (!u.pendingPenalty) return res.json({ penalty: null });
  const driver = u.penaltyDriverId ? await User.findById(u.penaltyDriverId).select('name phone upiId') : null;
  const upi = u.penaltyDriverUpi || driver?.upiId || '';
  const upiLink = upi
    ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(driver?.name || 'Driver')}` +
      `&am=${u.pendingPenalty}&cu=INR&tn=${encodeURIComponent('OfferGari cancellation fee')}`
    : '';
  res.json({
    penalty: {
      amount: u.pendingPenalty,
      driverName: driver?.name || '',
      driverPhone: driver?.phone || '',
      driverUpi: upi,
      upiLink,
      paidClaimedAt: u.penaltyPaidClaimedAt,
    },
  });
});

/** POST /api/riders/penalty/claim-paid — rider says "I've paid"; the driver must confirm to unlock. */
router.post('/penalty/claim-paid', async (req, res) => {
  const u = req.user;
  if (!u.pendingPenalty) throw new HttpError(400, 'No pending fee');
  u.penaltyPaidClaimedAt = new Date();
  await u.save();
  if (u.penaltyDriverId) {
    emitToUser(u.penaltyDriverId, 'penalty_paid_claim', { riderId: u._id, riderName: u.name, amount: u.pendingPenalty });
    const driver = await User.findById(u.penaltyDriverId);
    sendPush(driver, {
      title: 'Cancellation fee paid? • ফি পেয়েছেন?',
      body: `${u.name} says they paid ₹${u.pendingPenalty} to your UPI. Please confirm in the app.`,
      data: { type: 'PENALTY_CLAIM' },
    });
  }
  res.json({ ok: true });
});

module.exports = router;
