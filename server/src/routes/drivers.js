/** Driver dashboard, Toto route selection, pass recharge, penalty confirmations. */
const express = require('express');
const config = require('../config');
const { Ride, User, Route, PassRequest, DriverDocument, VehicleChangeRequest } = require('../models');
const { requireAuth, requireRole } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const { parseDataUrl } = require('../utils/image');
const { VEHICLE_TYPES } = require('../utils/pricing');
const { getSettings } = require('../services/settings');
const verification = require('../services/verification');
const tripLog = require('../services/tripLog');
const pricingConfig = require('../services/pricingConfig');
const passes = require('../services/passes');

const DOC_MAX_BYTES = 3 * 1024 * 1024;
const HEADING_HOURS = 4;
const GOING_HOME_MIN = 45; // "Going home" filter lasts 45 minutes

const router = express.Router();
router.use(requireAuth, requireRole('DRIVER'));

const normPlate = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ');

/** Midnight today in IST, as a UTC Date. */
function startOfTodayIST() {
  const now = new Date();
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 330 * 60 * 1000);
}

/** GET /api/drivers/earnings — today / week / month / last 30 days (from the trip ledger, survives ride cleanup). */
router.get('/earnings', async (req, res) => {
  res.json(await tripLog.driverEarnings(req.user._id));
});

/** GET /api/drivers/dashboard */
router.get('/dashboard', async (req, res) => {
  const d = req.user;
  const since = startOfTodayIST();
  const [today] = await Ride.aggregate([
    { $match: { driverId: d._id, status: 'COMPLETED', completedAt: { $gte: since } } },
    { $group: { _id: null, rides: { $sum: 1 }, earnings: { $sum: '$finalAgreedFare' } } },
  ]);
  const [route, pendingPass, penaltiesOwed, documents, vehicleChange, settings] = await Promise.all([
    d.assignedRouteId ? Route.findById(d.assignedRouteId).select('routeName bnRouteName') : null,
    PassRequest.findOne({ driverId: d._id, status: 'PENDING' }).sort({ createdAt: -1 }),
    User.find({ penaltyDriverId: d._id, pendingPenalty: { $gt: 0 } }).select(
      'name phone pendingPenalty penaltyPaidClaimedAt penaltyRideId'
    ),
    verification.listDocuments(d._id),
    VehicleChangeRequest.findOne({ driverId: d._id }).sort({ createdAt: -1 }).select('-rcImage').lean(),
    getSettings(),
  ]);
  // Online with no pass running and a 4-hour shift waiting: start it.
  if (d.isOnline) {
    const started = await passes.startShiftIfNeeded(d);
    if (started) d.passExpiryDate = started.passExpiryDate;
  }
  const planList = await pricingConfig.plansFor(d.vehicleType);
  const msLeft = d.passExpiryDate ? d.passExpiryDate.getTime() - Date.now() : 0;
  res.json({
    user: d.toPublic(),
    today: { rides: today?.rides || 0, earnings: today?.earnings || 0 },
    rating: Math.round((d.rating ?? 5) * 10) / 10,
    totalRides: d.totalRides,
    pass: {
      expiry: d.passExpiryDate,
      active: msLeft > 0,
      hoursLeft: Math.max(0, Math.floor(msLeft / 3600000)),
      daysLeft: Math.max(0, Math.ceil(msLeft / 86400000)),
      pendingRequest: pendingPass,
      // Object form kept for app versions up to 1.0.18 (they read plans.DAY / plans.WEEK)
      plans: Object.fromEntries(planList.map((p) => [p.key, { price: p.price, days: p.hours / 24, hours: p.hours, label: p.label }])),
      planList,
      shiftPasses: d.shiftPasses || 0,
      companyUpiId: settings.companyUpiId,
      companyUpiName: settings.companyUpiName,
    },
    route,
    penaltiesOwed,
    verification: {
      status: d.toPublic().verificationStatus,
      note: d.verificationNote,
      required: verification.requiredFor(d),
      documents,
    },
    vehicleChange,
  });
});

/** PUT /api/drivers/route  { routeId | null } — Toto Sharing drivers pick their fixed route. */
router.put('/route', async (req, res) => {
  if (req.user.vehicleType !== 'TOTO_SHARING') throw new HttpError(400, 'Routes are only for Toto Sharing');
  const { routeId } = req.body || {};
  if (routeId && !(await Route.exists({ _id: routeId, isActive: true }))) throw new HttpError(404, 'Route not found');
  req.user.assignedRouteId = routeId || null;
  await req.user.save();
  res.json({ user: req.user.toPublic() });
});

/** POST /api/drivers/pass-requests  { plan: 'SHIFT4'|'DAY'|'WEEK'|'MONTH', utr } — price from the admin chart for my vehicle */
router.post('/pass-requests', async (req, res) => {
  const { plan, utr } = req.body || {};
  const p = (await pricingConfig.plansFor(req.user.vehicleType)).find((x) => x.key === plan);
  if (!p) throw new HttpError(400, 'Choose a valid pass');
  const ref = String(utr || '').trim();
  if (!/^[A-Za-z0-9]{6,30}$/.test(ref)) throw new HttpError(400, 'Enter the 12-digit UPI transaction ID (UTR)');
  if (await PassRequest.exists({ utr: ref })) throw new HttpError(409, 'This transaction ID was already submitted');
  const pr = await PassRequest.create({ driverId: req.user._id, plan, vehicleType: req.user.vehicleType, amount: p.price, utr: ref });
  res.status(201).json({ request: pr });
});

/** GET /api/drivers/pass-requests */
router.get('/pass-requests', async (req, res) => {
  res.json({ items: await PassRequest.find({ driverId: req.user._id }).sort({ createdAt: -1 }).limit(20) });
});

/** POST /api/drivers/penalties/:riderId/confirm — driver confirms the ₹30 late-cancel fee reached their UPI. */
router.post('/penalties/:riderId/confirm', async (req, res) => {
  const r = await User.updateOne(
    { _id: req.params.riderId, penaltyDriverId: req.user._id, pendingPenalty: { $gt: 0 } },
    {
      $set: {
        pendingPenalty: 0,
        penaltyDriverUpi: '',
        penaltyDriverId: null,
        penaltyRideId: null,
        penaltyPaidClaimedAt: null,
      },
    }
  );
  if (!r.modifiedCount) throw new HttpError(404, 'No pending fee from this rider');
  require('../services/notify').notifyUser(req.params.riderId, {
    type: 'PENALTY_CLEARED',
    en: ['✅ Fee received, you can book again', `${req.user.name} confirmed your payment. Thank you!`],
    bn: ['✅ ফি পাওয়া গেছে, আবার বুক করতে পারবেন', `${req.user.name} আপনার পেমেন্ট নিশ্চিত করেছেন। ধন্যবাদ!`],
  });
  res.json({ ok: true });
});

/* ----------------------------- Documents ----------------------------- */

/** GET /api/drivers/documents — my uploaded documents (no image bytes) + verification status. */
router.get('/documents', async (req, res) => {
  res.json({
    status: req.user.toPublic().verificationStatus,
    note: req.user.verificationNote,
    required: verification.requiredFor(req.user),
    documents: await verification.listDocuments(req.user._id),
  });
});

/**
 * POST /api/drivers/documents  { type: DL|RC|ID|VEHICLE, image: dataUrl }
 * Upload or replace one document photo. Locked once the driver is approved
 * (a vehicle change goes through POST /vehicle-change instead).
 */
router.post('/documents', async (req, res) => {
  const { type, image } = req.body || {};
  res.status(201).json(await verification.uploadDocument(req.user, type, image));
});

/** GET /api/drivers/my-rate — my rate card (Saver / Peak), admin limits and the default preset. */
router.get('/my-rate', async (req, res) => {
  res.json({ rate: await require('../services/driverRates').profileOf(req.user) });
});

/** PUT /api/drivers/my-rate { mode?, saver?: {base, perKm}, peak?: {base, perKm}, outPerKm?, outNight? } */
router.put('/my-rate', async (req, res) => {
  res.json({ rate: await require('../services/driverRates').update(req.user, req.body || {}) });
});

/** PUT /api/drivers/my-rate/reset — restore the current company-recommended rates. */
router.put('/my-rate/reset', async (req, res) => {
  res.json({ rate: await require('../services/driverRates').reset(req.user) });
});

/** GET /api/drivers/my-qr — my code + booking link for passengers (QR on the phone). */
router.get('/my-qr', async (req, res) => {
  const code = await require('../services/referrals').ensureCode(req.user);
  const regulars = await User.countDocuments({ favoriteDriverId: req.user._id });
  res.json({ code, link: `${config.publicUrl}/d/${code}`, regulars });
});

/** PUT /api/drivers/home { lat, lng, name } — save my home place for "Going home". */
router.put('/home', async (req, res) => {
  const la = Number(req.body?.lat);
  const ln = Number(req.body?.lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) throw new HttpError(400, 'Choose your home area');
  req.user.homePlace = { lat: la, lng: ln, name: String(req.body?.name || 'Home').slice(0, 80) };
  await req.user.save();
  res.json({ homePlace: req.user.homePlace });
});

/**
 * PUT /api/drivers/heading  { lat, lng, name } | { clear: true } | { goingHome: true }
 * goingHome: rides towards my saved home place only, for GOING_HOME_MIN minutes.
 * "On my way": for the next 4 hours only rides along the way to this place are offered.
 */
router.put('/heading', async (req, res) => {
  const { lat, lng, name, clear, goingHome } = req.body || {};
  if (clear) {
    req.user.heading = undefined;
  } else if (goingHome) {
    const h = req.user.homePlace;
    if (!h || h.lat == null) throw new HttpError(400, 'Save your home area first', 'NO_HOME');
    req.user.heading = { lat: h.lat, lng: h.lng, name: h.name, home: true, until: new Date(Date.now() + GOING_HOME_MIN * 60000) };
  } else {
    const la = Number(lat);
    const ln = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
      throw new HttpError(400, 'Choose where you are going');
    }
    req.user.heading = { lat: la, lng: ln, name: String(name || '').slice(0, 80), until: new Date(Date.now() + HEADING_HOURS * 3600000) };
  }
  await req.user.save();
  res.json({ heading: req.user.heading || null });
});

/** GET /api/drivers/documents/:type/image — view my own uploaded photo. */
router.get('/documents/:type/image', async (req, res) => {
  const doc = await DriverDocument.findOne({ driverId: req.user._id, type: req.params.type }).select('+image');
  if (!doc) throw new HttpError(404, 'Not uploaded');
  res.set('Cache-Control', 'private, no-store').type(doc.mime).send(doc.image);
});

/* --------------------------- Vehicle change --------------------------- */

/**
 * POST /api/drivers/vehicle-change  { vehicleType, vehicleNumber, reason?, rcImage? }
 * Vehicle details are read-only; this asks an admin to switch them.
 */
router.post('/vehicle-change', async (req, res) => {
  const { vehicleType, vehicleNumber, reason, rcImage } = req.body || {};
  if (!VEHICLE_TYPES.includes(vehicleType)) throw new HttpError(400, 'Select the new vehicle type');
  const plate = normPlate(vehicleNumber);
  if (plate.length < 4) throw new HttpError(400, 'Enter the new vehicle number');
  if (vehicleType === req.user.vehicleType && plate === normPlate(req.user.vehicleNumber)) {
    throw new HttpError(400, 'That is already your current vehicle');
  }
  if (await VehicleChangeRequest.exists({ driverId: req.user._id, status: 'PENDING' })) {
    throw new HttpError(409, 'You already have a vehicle change waiting for approval', 'CHANGE_PENDING');
  }
  const doc = {
    driverId: req.user._id,
    fromType: req.user.vehicleType,
    fromNumber: req.user.vehicleNumber,
    vehicleType,
    vehicleNumber: plate,
    reason: String(reason || '').slice(0, 200),
  };
  if (rcImage) {
    const { buffer, mime } = parseDataUrl(rcImage, DOC_MAX_BYTES);
    Object.assign(doc, { rcImage: buffer, rcMime: mime });
  }
  const created = await VehicleChangeRequest.create(doc);
  const out = created.toObject();
  delete out.rcImage;
  res.status(201).json({ request: out });
});

/** DELETE /api/drivers/vehicle-change — withdraw my pending request. */
router.delete('/vehicle-change', async (req, res) => {
  await VehicleChangeRequest.deleteOne({ driverId: req.user._id, status: 'PENDING' });
  res.json({ ok: true });
});

module.exports = router;
