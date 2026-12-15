/** Feedback & Support: riders and drivers send a problem / complaint; admins review it (routes/admin.js). */
const express = require('express');
const { SupportTicket, Ride } = require('../models');
const { requireAuth } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const { getIO } = require('../sockets/io');

const router = express.Router();
router.use(requireAuth);

const OPEN_LIMIT = 5;

/** POST /api/support  { category, message, rideId? } */
router.post('/', async (req, res) => {
  const u = req.user;
  if (!['RIDER', 'DRIVER'].includes(u.role)) throw new HttpError(403, 'Riders and drivers only');
  const message = String(req.body?.message || '').trim();
  if (message.length < 5) throw new HttpError(400, 'Please describe the problem (at least 5 letters)');
  const category = SupportTicket.CATEGORIES.includes(req.body?.category) ? req.body.category : 'OTHER';
  if ((await SupportTicket.countDocuments({ userId: u._id, status: 'OPEN' })) >= OPEN_LIMIT) {
    throw new HttpError(429, 'You already have 5 open requests. Please wait for a reply.');
  }
  let rideId = null;
  let againstUserId = null;
  if (req.body?.rideId) {
    const ride = await Ride.findOne({ _id: req.body.rideId, $or: [{ riderId: u._id }, { driverId: u._id }] }).select('riderId driverId');
    if (!ride) throw new HttpError(404, 'Ride not found');
    rideId = ride._id;
    againstUserId = ride.riderId.equals(u._id) ? ride.driverId : ride.riderId;
  }
  const t = await SupportTicket.create({ userId: u._id, role: u.role, category, message: message.slice(0, 1000), rideId, againstUserId });
  getIO()?.to('admins').emit('support_new', { id: t._id });
  res.status(201).json({ ticket: t });
});

/** GET /api/support — my requests (latest first) */
router.get('/', async (req, res) => {
  res.json({ items: await SupportTicket.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(30).lean() });
});

module.exports = router;
