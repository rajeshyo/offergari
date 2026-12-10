/** Rider-side late-cancellation penalty flow. */
const express = require('express');
const { User } = require('../models');
const { requireAuth, requireRole } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const { emitToUser } = require('../sockets/io');
const { sendPush } = require('../services/notify');

const router = express.Router();
router.use(requireAuth, requireRole('RIDER'));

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
