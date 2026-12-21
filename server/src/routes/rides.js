/**
 * Ride REST endpoints. Live actions (create, bid, accept, start, complete,
 * cancel) go over Socket.IO; these endpoints mirror them for reliability and
 * let the app re-sync after a reconnect or when opened from a push.
 */
const express = require('express');
const { Ride, User } = require('../models');
const { requireAuth, requireRole } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const rides = require('../services/rideService');
const dispatch = require('../services/dispatch');
const history = require('../services/rideHistory');
const feedback = require('../services/feedback');
const promotions = require('../services/promotions');
const mongoose = require('mongoose');

const router = express.Router();
router.use(requireAuth);

const view = (user, ride) => (user.role === 'DRIVER' ? rides.driverView(ride) : rides.riderView(ride));

/** GET /api/rides/current — the caller's searching or active ride (or null). */
router.get('/current', async (req, res) => {
  const ride = await rides.activeRideFor(req.user);
  if (!ride) return res.json({ ride: null });
  const out = await view(req.user, ride);
  if (req.user.role === 'RIDER' && ride.status === 'BIDDING') {
    // Include still-valid counter bids so the bidding screen can be restored.
    const now = Date.now();
    const pending = ride.bids.filter((b) => b.status === 'PENDING' && b.expiresAt?.getTime() > now);
    const drivers = await User.find({ _id: { $in: pending.map((b) => b.driverId) } });
    out.bids = pending.map((b) => {
      const d = drivers.find((x) => x._id.equals(b.driverId));
      return {
        rideId: ride._id.toString(),
        driverId: b.driverId.toString(),
        amount: b.amount,
        reason: b.reason,
        distanceToPickupKm: b.distanceToPickupKm,
        expiresAt: b.expiresAt,
        driver: d && {
          _id: d._id,
          name: d.name,
          rating: d.rating,
          vehicleNumber: d.vehicleNumber,
          vehicleType: d.vehicleType,
          photoUrl: d.photoUrl,
          totalRides: d.totalRides,
        },
      };
    });
  }
  res.json({ ride: out });
});

/** GET /api/rides/history — last 20 finished rides (older ones are cleaned up). */
router.get('/history', async (req, res) => {
  await history.prune(req.user._id, req.user.role).catch(() => 0);
  res.json({ items: await history.listFor(req.user), keep: history.KEEP });
});

/** GET /api/rides/scheduled — (rider) upcoming scheduled bookings. */
router.get('/scheduled', requireRole('RIDER'), async (req, res) => {
  res.json({ items: await rides.scheduledRidesFor(req.user) });
});

/** GET /api/rides/open-requests — (driver) open nearby requests, e.g. after tapping a push. */
router.get('/open-requests', requireRole('DRIVER'), async (req, res) => {
  const open = await dispatch.openRidesForDriver(req.user);
  for (const { ride } of open) {
    await Ride.updateOne({ _id: ride._id }, { $addToSet: { notifiedDriverIds: req.user._id } });
  }
  res.json({ items: open.map((o) => dispatch.alertPayload(o.ride, o.rider, o.distanceToPickupKm)) });
});

router.get('/:id/scratch-card', requireRole('RIDER'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Ride not found');
  const ride = await Ride.findOne({
    _id: req.params.id,
    riderId: req.user._id,
    $or: [{ status: 'COMPLETED' }, { status: 'CANCELLED', cancelledBy: 'RIDER' }],
  });
  if (!ride) throw new HttpError(404, 'Eligible ride not found');
  const card = (await promotions.scratchForRide(req.user._id, ride._id)) || (await promotions.issueScratchCard(ride));
  res.json({ scratchCard: promotions.publicScratchCard(card) });
});

router.post('/:id/scratch-card/reveal', requireRole('RIDER'), async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Ride not found');
  const ride = await Ride.findOne({
    _id: req.params.id,
    riderId: req.user._id,
    $or: [{ status: 'COMPLETED' }, { status: 'CANCELLED', cancelledBy: 'RIDER' }],
  });
  if (!ride) throw new HttpError(404, 'Eligible ride not found');
  let card = await promotions.scratchForRide(req.user._id, ride._id);
  if (!card) card = await promotions.issueScratchCard(ride);
  const result = await promotions.revealScratchCard(req.user._id, ride._id);
  if (!result) throw new HttpError(404, 'Scratch card not found');
  if (result.expired) throw new HttpError(410, 'This scratch card has expired', 'PROMO_EXPIRED');
  if (result.used) throw new HttpError(409, 'This scratch card was already used', 'PROMO_USED');
  res.json({ scratchCard: promotions.publicScratchCard(result) });
});

/** GET /api/rides/:id */
router.get('/:id', async (req, res) => {
  const ride = await Ride.findById(req.params.id);
  if (!ride) throw new HttpError(404, 'Ride not found');
  const mine = ride.riderId.equals(req.user._id) || (ride.driverId && ride.driverId.equals(req.user._id));
  if (!mine && req.user.role !== 'ADMIN') throw new HttpError(403, 'Not your ride');
  res.json({ ride: await view(req.user, ride) });
});

/* REST mirrors of the socket actions */
router.post('/', requireRole('RIDER'), async (req, res) => res.status(201).json(await rides.createRide(req.user, req.body)));
router.post('/:id/boost', async (req, res) => res.json(await rides.boostRide(req.user, { ...req.body, rideId: req.params.id })));
router.post('/:id/counter', async (req, res) => res.json(await rides.counterBid(req.user, { ...req.body, rideId: req.params.id })));
router.post('/:id/accept', async (req, res) => res.json(await rides.acceptRide(req.user, { ...req.body, rideId: req.params.id })));
router.post('/:id/decline', async (req, res) => res.json(await rides.declineBid(req.user, { ...req.body, rideId: req.params.id })));
router.post('/:id/arrived', async (req, res) => res.json(await rides.markArrived(req.user, { rideId: req.params.id })));
router.post('/:id/start', async (req, res) => res.json(await rides.startTrip(req.user, { ...req.body, rideId: req.params.id })));
router.post('/:id/complete', async (req, res) => res.json(await rides.completeRide(req.user, { rideId: req.params.id })));
router.post('/:id/cancel', async (req, res) => res.json(await rides.cancelRide(req.user, { ...req.body, rideId: req.params.id })));
/** POST /api/rides/:id/feedback { tags?: string[], comment?: string } — optional rider feedback, seen by admin. */
router.post('/:id/feedback', requireRole('RIDER'), async (req, res) =>
  res.json(await feedback.submit(req.user, { ...req.body, rideId: req.params.id }))
);
router.post('/:id/rate', requireRole('RIDER'), async (req, res) =>
  res.json(await rides.rateDriver(req.user, { ...req.body, rideId: req.params.id }))
);

module.exports = router;
