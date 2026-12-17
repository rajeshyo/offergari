/** Admin panel API (admin.offergadi.in). Every route requires an ADMIN JWT. */
const express = require('express');
const { User, Ride, Landmark, Route, PassRequest, DriverDocument, VehicleChangeRequest, PlaceRequest } = require('../models');
const { emitToUser } = require('../sockets/io');
const { sendPush, notifyUser } = require('../services/notify');
const passes = require('../services/passes');
const pricingConfig = require('../services/pricingConfig');
const referrals = require('../services/referrals');
const verification = require('../services/verification');
const tripLog = require('../services/tripLog');
const { getSettings, updateSettings } = require('../services/settings');
const { requireAuth, requireRole } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const { parseCsv } = require('../utils/csv');
const { getIO } = require('../sockets/io');
const config = require('../config');
const rides = require('../services/rideService');
const releases = require('../services/appRelease');
const { AppRelease, RideFeedback, AdBanner, Coupon, SupportTicket } = require('../models');
const { parseDataUrl } = require('../utils/image');
const banners = require('./banners');

const router = express.Router();
router.use(requireAuth, requireRole('ADMIN'));

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DAY = 24 * 60 * 60 * 1000;
const truthy = (v) => v === true || ['1', 'true', 'yes', 'y'].includes(String(v).trim().toLowerCase());

/** Extend a driver's pass from max(now, current expiry). */
const extendPass = (driverId, days) => passes.extendDays(driverId, days);

/* ------------------------------- Stats ------------------------------- */

router.get('/stats', async (_req, res) => {
  const since = new Date(Date.now() - DAY);
  const now = new Date();
  const [
    riders,
    drivers,
    onlineDrivers,
    pendingVerification,
    activeRides,
    searching,
    completed24h,
    cancelled24h,
    gmv,
    pendingPasses,
    expiredPasses,
    landmarks,
    blocked,
    penalties,
    vehicleChanges,
    pendingPlaces,
    scheduledRides,
    newFeedback,
  ] = await Promise.all([
    User.countDocuments({ role: 'RIDER' }),
    User.countDocuments({ role: 'DRIVER' }),
    User.countDocuments({ role: 'DRIVER', isOnline: true }),
    User.countDocuments({ ...User.DRIVER_Q(), isVerified: false, verificationStatus: 'PENDING' }),
    Ride.countDocuments({ status: { $in: Ride.ACTIVE_STATUSES } }),
    Ride.countDocuments({ status: 'BIDDING' }),
    Ride.countDocuments({ status: 'COMPLETED', completedAt: { $gte: since } }),
    Ride.countDocuments({ status: 'CANCELLED', cancelledAt: { $gte: since } }),
    Ride.aggregate([
      { $match: { status: 'COMPLETED', completedAt: { $gte: since } } },
      { $group: { _id: null, total: { $sum: '$finalAgreedFare' } } },
    ]),
    PassRequest.countDocuments({ status: 'PENDING' }),
    User.countDocuments({ role: 'DRIVER', passExpiryDate: { $lt: now } }),
    Landmark.countDocuments({}),
    User.countDocuments({ isBlocked: true }),
    User.countDocuments({ pendingPenalty: { $gt: 0 } }),
    VehicleChangeRequest.countDocuments({ status: 'PENDING' }),
    PlaceRequest.countDocuments({ status: 'PENDING' }),
    Ride.countDocuments({ status: 'SCHEDULED' }),
    RideFeedback.countDocuments({ status: 'NEW', hasProblem: true }),
  ]);
  const startToday = new Date(new Date(tripLog.istDay() + 'T00:00:00Z').getTime() - 330 * 60 * 1000);
  const [summary, passToday, newRidersToday, newDriversToday] = await Promise.all([
    tripLog.adminSummary(),
    PassRequest.aggregate([
      { $match: { status: 'APPROVED', reviewedAt: { $gte: startToday } } },
      { $group: { _id: null, n: { $sum: 1 }, total: { $sum: '$amount' } } },
    ]),
    User.countDocuments({ role: 'RIDER', createdAt: { $gte: startToday } }),
    User.countDocuments({ role: 'DRIVER', createdAt: { $gte: startToday } }),
  ]);
  const openSupport = await SupportTicket.countDocuments({ status: 'OPEN' });
  res.json({
    openSupport,
    today: {
      ...summary.today,
      passCount: passToday[0]?.n || 0,
      passIncome: passToday[0]?.total || 0,
      newRiders: newRidersToday,
      newDrivers: newDriversToday,
    },
    yesterday: summary.yesterday,
    last7: summary.last7,
    riders,
    drivers,
    onlineDrivers,
    pendingVerification,
    activeRides,
    searching,
    completed24h,
    cancelled24h,
    gmv24h: gmv[0]?.total || 0,
    pendingPasses,
    expiredPasses,
    landmarks,
    blocked,
    penalties,
    vehicleChanges,
    pendingPlaces,
    scheduledRides,
    newFeedback,
  });
});

/* ----------------------------- Landmarks ----------------------------- */

router.get('/landmarks', async (req, res) => {
  const filter = {};
  if (req.query.zone) filter.zone = req.query.zone;
  if (req.query.q) {
    const re = new RegExp(escapeRe(String(req.query.q)), 'i');
    filter.$or = [{ name: re }, { bnName: re }, { zone: re }];
  }
  const items = await Landmark.find(filter).sort({ zone: 1, name: 1 }).limit(1000).lean();
  res.json({ items, zones: (await Landmark.distinct('zone')).sort() });
});

const landmarkFields = (b) => {
  const out = {};
  for (const k of ['zone', 'name', 'bnName']) if (b[k] !== undefined) out[k] = String(b[k]).trim();
  for (const k of ['lat', 'lng']) if (b[k] !== undefined) out[k] = Number(b[k]);
  for (const k of ['isPopular', 'isActive']) if (b[k] !== undefined) out[k] = truthy(b[k]);
  return out;
};

router.post('/landmarks', async (req, res) => {
  res.status(201).json({ item: await Landmark.create(landmarkFields(req.body || {})) });
});

router.put('/landmarks/:id', async (req, res) => {
  const item = await Landmark.findByIdAndUpdate(req.params.id, { $set: landmarkFields(req.body || {}) }, {
    new: true,
    runValidators: true,
  });
  if (!item) throw new HttpError(404, 'Landmark not found');
  res.json({ item });
});

router.delete('/landmarks/:id', async (req, res) => {
  await Route.updateMany({}, { $pull: { orderedLandmarks: req.params.id } });
  await Landmark.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
});

/* ------------------------------ Ad banners ---------------------------- */

const BANNER_MAX_BYTES = 900 * 1024;

/** Validate admin input; image is a data: URL (required when creating). */
function bannerFields(b, creating) {
  const out = {};
  if (b.title !== undefined) out.title = String(b.title || '').trim().slice(0, 80);
  if (b.link !== undefined) {
    const link = String(b.link || '').trim();
    if (link && !/^https?:\/\/[^\s]+\.[^\s]+/i.test(link) && !/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(link)) {
      throw new HttpError(400, 'Link must start with http:// or https:// (for example https://myshop.com), or be mailto:name@example.com');
    }
    out.link = link;
  }
  if (b.isActive !== undefined) out.isActive = truthy(b.isActive);
  if (b.audience !== undefined) {
    if (!['all', 'rider', 'driver'].includes(b.audience)) throw new HttpError(400, 'Show to must be all, rider or driver');
    out.audience = b.audience;
  }
  if (b.sortOrder !== undefined) out.sortOrder = Number(b.sortOrder) || 0;
  for (const k of ['startsAt', 'endsAt']) {
    if (b[k] !== undefined) {
      const d = b[k] ? new Date(b[k]) : null;
      if (d && Number.isNaN(d.getTime())) throw new HttpError(400, 'Invalid date');
      out[k] = d;
    }
  }
  if (b.image) {
    const { buffer, mime } = parseDataUrl(b.image, BANNER_MAX_BYTES);
    out.image = buffer;
    out.mime = mime;
  } else if (creating) throw new HttpError(400, 'Choose a banner image');
  return out;
}

const adminBannerView = (b) => ({
  ...banners.view(b),
  isActive: b.isActive,
  audience: b.audience || 'all',
  sortOrder: b.sortOrder,
  startsAt: b.startsAt,
  endsAt: b.endsAt,
  clicks: b.clicks,
  createdAt: b.createdAt,
  updatedAt: b.updatedAt,
});

/** GET /api/admin/banners — all banners, with tap counts. */
router.get('/banners', async (_req, res) => {
  const items = await AdBanner.find().sort({ sortOrder: 1, createdAt: -1 }).lean();
  res.json({ items: items.map(adminBannerView) });
});

/** POST /api/admin/banners { image (data URL), title?, link?, isActive?, sortOrder?, startsAt?, endsAt? } */
router.post('/banners', async (req, res) => {
  const b = await AdBanner.create(bannerFields(req.body || {}, true));
  res.status(201).json({ item: adminBannerView(b.toObject()) });
});

/** PUT /api/admin/banners/:id — any of the fields above; image only when replacing it. */
router.put('/banners/:id', async (req, res) => {
  const b = await AdBanner.findByIdAndUpdate(req.params.id, { $set: bannerFields(req.body || {}, false) }, { new: true }).lean();
  if (!b) throw new HttpError(404, 'Banner not found');
  res.json({ item: adminBannerView(b) });
});

router.delete('/banners/:id', async (req, res) => {
  await AdBanner.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
});

/** POST /api/admin/landmarks/import  { csv } — columns: zone,name,bnName,lat,lng,isPopular. Upserts on zone+name. */
router.post('/landmarks/import', async (req, res) => {
  const rows = parseCsv(req.body?.csv);
  if (!rows.length) throw new HttpError(400, 'CSV is empty');
  let upserted = 0;
  const errors = [];
  for (const [i, r] of rows.entries()) {
    const zone = r.zone;
    const name = r.name;
    const lat = Number(r.lat);
    const lng = Number(r.lng);
    if (!zone || !name || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      errors.push({ line: i + 2, error: 'zone, name, lat and lng are required' });
      continue;
    }
    await Landmark.updateOne(
      { zone, name },
      { $set: { zone, name, bnName: r.bnname || r.bn_name || '', lat, lng, isPopular: truthy(r.ispopular), isActive: true } },
      { upsert: true }
    );
    upserted++;
  }
  res.json({ upserted, errors });
});

/* ------------------------------- Routes ------------------------------ */

router.get('/routes', async (_req, res) => {
  const items = await Route.find().populate('orderedLandmarks', 'name zone').sort({ routeName: 1 }).lean();
  const counts = await User.aggregate([
    { $match: { role: 'DRIVER', assignedRouteId: { $ne: null } } },
    { $group: { _id: '$assignedRouteId', n: { $sum: 1 } } },
  ]);
  for (const it of items) it.driverCount = counts.find((c) => c._id.equals(it._id))?.n || 0;
  res.json({ items });
});

const routeFields = (b) => {
  const out = {};
  if (b.routeName !== undefined) out.routeName = String(b.routeName).trim();
  if (b.bnRouteName !== undefined) out.bnRouteName = String(b.bnRouteName).trim();
  if (Array.isArray(b.orderedLandmarks)) out.orderedLandmarks = b.orderedLandmarks;
  if (b.isActive !== undefined) out.isActive = truthy(b.isActive);
  return out;
};

router.post('/routes', async (req, res) => {
  const f = routeFields(req.body || {});
  if (!f.orderedLandmarks || f.orderedLandmarks.length < 2) throw new HttpError(400, 'A route needs at least 2 stops');
  res.status(201).json({ item: await Route.create(f) });
});

router.put('/routes/:id', async (req, res) => {
  const item = await Route.findByIdAndUpdate(req.params.id, { $set: routeFields(req.body || {}) }, { new: true });
  if (!item) throw new HttpError(404, 'Route not found');
  res.json({ item });
});

router.delete('/routes/:id', async (req, res) => {
  await User.updateMany({ assignedRouteId: req.params.id }, { $set: { assignedRouteId: null } });
  await Route.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
});

/* ------------------------------ Drivers ------------------------------ */

router.get('/drivers', async (req, res) => {
  const filter = { $and: [User.DRIVER_Q()] };
  const { status, q, vehicleType } = req.query;
  if (status === 'parttime') filter.partTime = true;
  if (status === 'pending') Object.assign(filter, { isVerified: false, verificationStatus: 'PENDING' });
  if (status === 'incomplete') Object.assign(filter, { isVerified: false, verificationStatus: { $in: ['NOT_SUBMITTED', 'REJECTED'] } });
  if (status === 'verified') filter.isVerified = true;
  if (status === 'online') filter.isOnline = true;
  if (status === 'expired') filter.passExpiryDate = { $lt: new Date() };
  if (vehicleType) filter.vehicleType = vehicleType;
  if (q) {
    const re = new RegExp(escapeRe(String(q)), 'i');
    filter.$and.push({ $or: [{ name: re }, { phone: re }, { vehicleNumber: re }] });
  }
  const items = await User.find(filter).sort({ createdAt: -1 }).limit(500).populate('assignedRouteId', 'routeName').lean();
  const counts = await DriverDocument.aggregate([
    { $match: { driverId: { $in: items.map((d) => d._id) } } },
    { $group: { _id: '$driverId', n: { $sum: 1 } } },
  ]);
  for (const d of items) {
    if (d.isVerified) d.verificationStatus = 'APPROVED';
    d.documentCount = counts.find((c) => c._id.equals(d._id))?.n || 0;
  }
  res.json({ items });
});

const notifyApproved = (d) =>
  notifyUser(d, {
    type: 'DOCS_APPROVED',
    en: ['✅ Documents approved', 'You can go online now and start getting rides.'],
    bn: ['✅ ডকুমেন্ট অনুমোদিত', 'এখন অনলাইন হয়ে রাইড নিতে পারবেন।'],
  });
const notifyRejected = (d, note) =>
  notifyUser(d, {
    type: 'DOCS_REJECTED',
    en: ['⚠️ Please re-upload your documents', note || 'Some documents need to be fixed.'],
    bn: ['⚠️ ডকুমেন্ট আবার আপলোড করুন', note || 'কিছু ডকুমেন্ট ঠিক করতে হবে।'],
  });

/** PATCH /api/admin/drivers/:id/verify  { isVerified, note? } — approve, or revoke approval. */
router.patch('/drivers/:id/verify', async (req, res) => {
  const approve = truthy(req.body?.isVerified ?? true);
  const d = approve
    ? await verification.approveDriver(req.params.id)
    : await verification.rejectDriver(req.params.id, String(req.body?.note || 'Approval revoked by admin'));
  if (!d) throw new HttpError(404, 'Driver not found');
  getIO()?.in(`user:${d._id}`).emit('verification_changed', { status: d.verificationStatus, note: d.verificationNote });
  if (approve && !d.partTime) notifyApproved(d); // part-timers get their own message (verification.approveDriver)
  if (!approve) notifyRejected(d, d.verificationNote);
  res.json({ item: d.toPublic() });
});

/** GET /api/admin/drivers/:id/documents */
router.get('/drivers/:id/documents', async (req, res) => {
  const d = await User.findOne({ _id: req.params.id, ...User.DRIVER_Q() });
  if (!d) throw new HttpError(404, 'Driver not found');
  res.json({ driver: d.toPublic(), required: verification.requiredFor(d), documents: await verification.listDocuments(d._id) });
});

/** GET /api/admin/documents/:docId/image */
router.get('/documents/:docId/image', async (req, res) => {
  const doc = await DriverDocument.findById(req.params.docId).select('+image');
  if (!doc) throw new HttpError(404, 'Document not found');
  res.set('Cache-Control', 'private, no-store').type(doc.mime).send(doc.image);
});

/** POST /api/admin/drivers/:id/reject  { note, rejectTypes?: ['DL', ...] } */
router.post('/drivers/:id/reject', async (req, res) => {
  const note = String(req.body?.note || '').trim();
  if (!note) throw new HttpError(400, 'Write a reason so the driver knows what to fix');
  const types = (Array.isArray(req.body?.rejectTypes) ? req.body.rejectTypes : []).filter((t) =>
    DriverDocument.DOC_TYPES.includes(t)
  );
  const d = await verification.rejectDriver(req.params.id, note, types);
  if (!d) throw new HttpError(404, 'Driver not found');
  getIO()?.in(`user:${d._id}`).emit('verification_changed', { status: 'REJECTED', note });
  notifyRejected(d, note);
  res.json({ item: d.toPublic() });
});

/** POST /api/admin/drivers/:id/extend-pass  { days } */
router.post('/drivers/:id/extend-pass', async (req, res) => {
  const days = Number(req.body?.days);
  if (!(days > 0 && days <= 365)) throw new HttpError(400, 'days must be 1-365');
  res.json({ item: (await extendPass(req.params.id, days)).toPublic() });
});

/* -------------------------- Vehicle changes -------------------------- */

router.get('/vehicle-changes', async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  const items = await VehicleChangeRequest.find(filter)
    .select('-rcImage')
    .sort({ createdAt: -1 })
    .limit(300)
    .populate('driverId', 'name phone vehicleType vehicleNumber')
    .lean();
  const withRc = await VehicleChangeRequest.find({ _id: { $in: items.map((i) => i._id) }, rcImage: { $exists: true } }).select('_id');
  const has = new Set(withRc.map((r) => String(r._id)));
  for (const it of items) it.hasRc = has.has(String(it._id));
  res.json({ items });
});

router.get('/vehicle-changes/:id/rc', async (req, res) => {
  const r = await VehicleChangeRequest.findById(req.params.id).select('+rcImage');
  if (!r?.rcImage) throw new HttpError(404, 'No RC photo');
  res.set('Cache-Control', 'private, no-store').type(r.rcMime).send(r.rcImage);
});

/** Approve: the driver's vehicle type/number change; a new RC photo replaces the old one. */
router.post('/vehicle-changes/:id/approve', async (req, res) => {
  const r = await VehicleChangeRequest.findOne({ _id: req.params.id, status: 'PENDING' }).select('+rcImage');
  if (!r) throw new HttpError(409, 'Request already reviewed');
  const busy = await Ride.exists({ driverId: r.driverId, status: { $in: Ride.ACTIVE_STATUSES } });
  if (busy) throw new HttpError(409, 'The driver is on a trip right now. Try again after it ends.');
  const set = { vehicleType: r.vehicleType, vehicleNumber: r.vehicleNumber, isOnline: false };
  if (r.vehicleType !== 'TOTO_SHARING') set.assignedRouteId = null;
  const d = await User.findOneAndUpdate({ _id: r.driverId, ...User.DRIVER_Q() }, { $set: set }, { new: true });
  if (!d) throw new HttpError(404, 'Driver not found');
  if (r.rcImage) {
    await DriverDocument.findOneAndUpdate(
      { driverId: r.driverId, type: 'RC' },
      { $set: { image: r.rcImage, mime: r.rcMime, size: r.rcImage.length, status: 'APPROVED', note: '', reviewedAt: new Date() } },
      { upsert: true }
    );
  }
  r.status = 'APPROVED';
  r.reviewedAt = new Date();
  await r.save();
  getIO()?.in(`user:${d._id}`).emit('vehicle_changed', { vehicleType: d.vehicleType, vehicleNumber: d.vehicleNumber });
  res.json({ ok: true, driver: d.toPublic() });
});

router.post('/vehicle-changes/:id/reject', async (req, res) => {
  const r = await VehicleChangeRequest.findOneAndUpdate(
    { _id: req.params.id, status: 'PENDING' },
    { $set: { status: 'REJECTED', note: String(req.body?.note || ''), reviewedAt: new Date() } },
    { new: true }
  ).select('-rcImage');
  if (!r) throw new HttpError(409, 'Request already reviewed');
  res.json({ request: r });
});

/* ------------------------------ Settings ----------------------------- */

const UPI_RE = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;

router.get('/settings', async (_req, res) => res.json({ settings: await getSettings() }));

/** PUT /api/admin/settings  { companyUpiId, companyUpiName, supportWhatsApp } */
router.put('/settings', async (req, res) => {
  const b = req.body || {};
  const patch = {};
  if (b.companyUpiId !== undefined) {
    const v = String(b.companyUpiId).trim();
    if (!UPI_RE.test(v)) throw new HttpError(400, 'Enter a valid UPI ID, e.g. yourname@okaxis');
    patch.companyUpiId = v;
  }
  if (b.companyUpiName !== undefined) {
    const v = String(b.companyUpiName).trim();
    if (v.length < 2) throw new HttpError(400, 'Enter the account holder name shown in UPI apps');
    patch.companyUpiName = v.slice(0, 60);
  }
  if (b.supportWhatsApp !== undefined) {
    let v = String(b.supportWhatsApp).replace(/\D/g, '');
    if (v.length === 10) v = '91' + v;
    if (!/^91[6-9]\d{9}$/.test(v)) throw new HttpError(400, 'Enter a valid 10-digit WhatsApp number');
    patch.supportWhatsApp = v;
  }
  res.json({ settings: await updateSettings(patch) });
});

/* --------------------------- Pass requests --------------------------- */

router.get('/pass-requests', async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  const items = await PassRequest.find(filter)
    .sort({ createdAt: -1 })
    .limit(300)
    .populate('driverId', 'name phone vehicleNumber vehicleType passExpiryDate')
    .lean();
  res.json({ items });
});

router.post('/pass-requests/:id/approve', async (req, res) => {
  const pr = await PassRequest.findOneAndUpdate(
    { _id: req.params.id, status: 'PENDING' },
    { $set: { status: 'APPROVED', reviewedAt: new Date() } },
    { new: true }
  );
  if (!pr) throw new HttpError(409, 'Request already reviewed');
  const d = await passes.grant(pr.driverId, pr.plan);
  const k = pricingConfig.PASS_KINDS[pr.plan];
  notifyUser(d, pr.plan === 'SHIFT4'
    ? { type: 'PASS_APPROVED', en: ['✅ 4-hour shift pass approved', 'The 4 hours start when you go online.'], bn: ['✅ ৪ ঘণ্টার শিফট পাস অনুমোদিত', 'অনলাইন হলেই ৪ ঘণ্টা শুরু হবে।'] }
    : { type: 'PASS_APPROVED', en: [`✅ ${k.label} approved`, 'Your pass is active. Go online to get rides.'], bn: [`✅ ${k.bn} অনুমোদিত`, 'আপনার পাস চালু। রাইড পেতে অনলাইন হন।'] });
  res.json({ request: pr, driver: d.toPublic() });
});

router.post('/pass-requests/:id/reject', async (req, res) => {
  const pr = await PassRequest.findOneAndUpdate(
    { _id: req.params.id, status: 'PENDING' },
    { $set: { status: 'REJECTED', reviewedAt: new Date() } },
    { new: true }
  );
  if (!pr) throw new HttpError(409, 'Request already reviewed');
  notifyUser(pr.driverId, { type: 'PASS_REJECTED', en: ['❌ Recharge not approved', `We could not find payment for UTR ${pr.utr}. Check the ID and try again.`], bn: ['❌ রিচার্জ অনুমোদিত হয়নি', `UTR ${pr.utr}-এর পেমেন্ট পাওয়া যায়নি। আইডি দেখে আবার চেষ্টা করুন।`] });
  res.json({ request: pr });
});

/* ------------------------- Feedback & Support ------------------------ */

const PERSON = 'name phone role isBlocked vehicleType vehicleNumber';

/** GET /api/admin/support?status=OPEN|RESOLVED|REJECTED */
router.get('/support', async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  const items = await SupportTicket.find(filter)
    .sort({ createdAt: -1 })
    .limit(300)
    .populate('userId', PERSON)
    .populate('againstUserId', PERSON)
    .populate('rideId', 'status pickupLandmark.name dropLandmark.name finalAgreedFare offeredFare createdAt cancelledBy noShow')
    .lean();
  const open = await SupportTicket.countDocuments({ status: 'OPEN' });
  res.json({ items, open });
});

/**
 * PATCH /api/admin/support/:id  { status: RESOLVED|REJECTED, adminNote, block?: 'REPORTED'|'REPORTER' }
 * Marks the request done, optionally blocks the reported person (or the reporter, for a false complaint),
 * and sends the reporter the admin's reply.
 */
router.patch('/support/:id', async (req, res) => {
  const t = await SupportTicket.findById(req.params.id);
  if (!t) throw new HttpError(404, 'Request not found');
  const status = ['RESOLVED', 'REJECTED', 'OPEN'].includes(req.body?.status) ? req.body.status : 'RESOLVED';
  const note = String(req.body?.adminNote || '').trim().slice(0, 500);
  const block = req.body?.block;
  let blockId = null;
  if (block === 'REPORTED') {
    if (!t.againstUserId) throw new HttpError(400, 'No other person on this request');
    blockId = t.againstUserId;
    t.action = 'BLOCKED_REPORTED';
  } else if (block === 'REPORTER') {
    blockId = t.userId;
    t.action = 'BLOCKED_REPORTER';
  }
  if (blockId) {
    const u = await User.findOneAndUpdate({ _id: blockId, role: { $ne: 'ADMIN' } }, { $set: { isBlocked: true, isOnline: false } }, { new: true });
    if (!u) throw new HttpError(404, 'User not found');
    getIO()?.in(`user:${u._id}`).disconnectSockets(true);
  }
  t.status = status;
  t.adminNote = note;
  t.resolvedAt = status === 'OPEN' ? null : new Date();
  await t.save();
  if (status !== 'OPEN' && t.action !== 'BLOCKED_REPORTER') {
    notifyUser(t.userId, {
      type: 'SUPPORT_REPLY',
      en: [status === 'RESOLVED' ? '✅ Your support request is resolved' : 'ℹ️ Reply to your support request', note || 'Thank you for telling us.'],
      bn: [status === 'RESOLVED' ? '✅ আপনার সমস্যার সমাধান হয়েছে' : 'ℹ️ আপনার অনুরোধের উত্তর', note || 'জানানোর জন্য ধন্যবাদ।'],
    });
  }
  res.json({ ticket: t });
});

/* ------------------------------- Users ------------------------------- */

router.get('/users', async (req, res) => {
  const filter = {};
  const { role, q, flag } = req.query;
  if (role) filter.role = role;
  if (flag === 'blocked') filter.isBlocked = true;
  if (flag === 'penalty') filter.pendingPenalty = { $gt: 0 };
  if (q) {
    const re = new RegExp(escapeRe(String(q)), 'i');
    filter.$or = [{ name: re }, { phone: re }];
  }
  const items = await User.find(filter).sort({ createdAt: -1 }).limit(500).lean();
  res.json({ items });
});

router.patch('/users/:id/block', async (req, res) => {
  const isBlocked = truthy(req.body?.isBlocked ?? true);
  if (isBlocked && String(req.params.id) === String(req.user._id)) throw new HttpError(400, 'You cannot block yourself');
  const set = isBlocked ? { isBlocked, isOnline: false } : { isBlocked };
  const u = await User.findByIdAndUpdate(req.params.id, { $set: set }, { new: true });
  if (!u) throw new HttpError(404, 'User not found');
  if (isBlocked) getIO()?.in(`user:${u._id}`).disconnectSockets(true);
  res.json({ item: u.toPublic() });
});

router.post('/users/:id/clear-penalty', async (req, res) => {
  const u = await User.findByIdAndUpdate(
    req.params.id,
    {
      $set: { pendingPenalty: 0, penaltyDriverUpi: '', penaltyDriverId: null, penaltyRideId: null, penaltyPaidClaimedAt: null },
    },
    { new: true }
  );
  if (!u) throw new HttpError(404, 'User not found');
  res.json({ item: u.toPublic() });
});

/** POST /api/admin/users/:id/reset-password  { password } — used for WhatsApp "forgot password" support. */
router.post('/users/:id/reset-password', async (req, res) => {
  const pw = String(req.body?.password || '');
  if (pw.length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  const u = await User.findById(req.params.id);
  if (!u) throw new HttpError(404, 'User not found');
  u.password = pw;
  await u.save();
  res.json({ ok: true });
});

/* ------------------------------- Rides ------------------------------- */

/* --------------------------- Rider feedback ---------------------------- */

/** GET /api/admin/feedback?status=NEW|REVIEWED|&problem=1&q=phone/name/vehicle */
router.get('/feedback', async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.problem === '1') filter.hasProblem = true;
  const q = String(req.query.q || '').trim();
  if (q) {
    const re = new RegExp(escapeRe(q), 'i');
    filter.$or = [{ 'rider.name': re }, { 'rider.phone': re }, { 'driver.name': re }, { 'driver.phone': re }, { 'driver.vehicleNumber': re }];
  }
  const items = await RideFeedback.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ items });
});

/** POST /api/admin/feedback/:id/review { note } */
router.post('/feedback/:id/review', async (req, res) => {
  const fb = await RideFeedback.findByIdAndUpdate(
    req.params.id,
    { $set: { status: 'REVIEWED', adminNote: String(req.body?.note || '').slice(0, 500), reviewedAt: new Date() } },
    { new: true }
  );
  if (!fb) throw new HttpError(404, 'Not found');
  res.json({ ok: true });
});

/* ---------------------------- Android app ----------------------------- */

router.get('/app-releases', async (_req, res) => {
  const items = await AppRelease.find().sort({ versionCode: -1 }).lean();
  res.json({ items: items.map(releases.publicView) });
});

/** POST /api/admin/app-releases?versionName=1.0.5&versionCode=5&notes=...  body = the raw .apk file */
router.post(
  '/app-releases',
  express.raw({ type: () => true, limit: '100mb' }),
  async (req, res) => {
    const rel = await releases.upload({
      buffer: req.body,
      versionName: req.query.versionName,
      versionCode: req.query.versionCode,
      notes: req.query.notes,
      adminId: req.user._id,
    });
    res.status(201).json({ release: releases.publicView(rel) });
  }
);

router.delete('/app-releases/:id', async (req, res) => {
  await releases.remove(req.params.id);
  res.json({ ok: true });
});

/* --------------------------- Place requests --------------------------- */

router.get('/place-requests', async (req, res) => {
  const filter = { status: req.query.status || 'PENDING' };
  const items = await PlaceRequest.find(filter)
    .sort({ votes: -1, createdAt: -1 })
    .limit(300)
    .populate('requestedBy.userId', 'name phone role')
    .lean();
  res.json({ items });
});

async function tellRequesters(pr, title, body) {
  const users = await User.find({ _id: { $in: pr.requestedBy.map((r) => r.userId) } });
  for (const u of users) {
    emitToUser(u._id, 'place_request_update', { requestId: String(pr._id), status: pr.status, name: pr.name });
    sendPush(u, { title, body, data: { type: 'PLACE_REQUEST', requestId: String(pr._id) } });
  }
}

/** POST /api/admin/place-requests/:id/approve { name?, bnName?, zone, lat?, lng?, isPopular? } */
router.post('/place-requests/:id/approve', async (req, res) => {
  const pr = await PlaceRequest.findById(req.params.id);
  if (!pr) throw new HttpError(404, 'Request not found');
  if (pr.status !== 'PENDING') throw new HttpError(409, 'Already reviewed');
  const b = req.body || {};
  const name = String(b.name || pr.name).trim();
  const zone = String(b.zone || pr.zone || '').trim();
  if (!zone) throw new HttpError(400, 'Choose a zone for this place');
  const lat = Number(b.lat ?? pr.lat);
  const lng = Number(b.lng ?? pr.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new HttpError(400, 'Invalid location');
  if (await Landmark.exists({ zone, name })) throw new HttpError(409, 'A landmark with this name already exists in that zone');
  const lm = await Landmark.create({
    name,
    bnName: String(b.bnName ?? pr.bnName ?? '').trim(),
    zone,
    lat,
    lng,
    isPopular: truthy(b.isPopular),
    isActive: true,
  });
  pr.status = 'APPROVED';
  pr.landmarkId = lm._id;
  pr.name = name;
  pr.zone = zone;
  pr.reviewedAt = new Date();
  await pr.save();
  await tellRequesters(pr, 'Place added • নতুন জায়গা যোগ হয়েছে', `"${name}" is now in the location list. Thank you!`);
  res.json({ request: pr, landmark: lm });
});

router.post('/place-requests/:id/reject', async (req, res) => {
  const pr = await PlaceRequest.findOneAndUpdate(
    { _id: req.params.id, status: 'PENDING' },
    { $set: { status: 'REJECTED', reviewNote: String(req.body?.note || '').slice(0, 200), reviewedAt: new Date() } },
    { new: true }
  );
  if (!pr) throw new HttpError(404, 'Request not found or already reviewed');
  await tellRequesters(pr, 'Place request • জায়গার অনুরোধ', `"${pr.name}" could not be added.${pr.reviewNote ? ' ' + pr.reviewNote : ''}`);
  res.json({ request: pr });
});

router.get('/rides', async (req, res) => {
  const filter = {};
  if (req.query.status === 'active') filter.status = { $in: ['BIDDING', ...Ride.ACTIVE_STATUSES] };
  else if (req.query.status === 'parcel') filter.serviceType = 'PARCEL';
  else if (req.query.status) filter.status = req.query.status;
  const items = await Ride.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(Number(req.query.limit) || 100, 500))
    .select('-bids -notifiedDriverIds -declinedByDriverIds')
    .populate('riderId', 'name phone')
    .populate('driverId', 'name phone vehicleNumber')
    .lean();
  res.json({ items });
});

router.post('/rides/:id/cancel', async (req, res) => {
  res.json(await rides.cancelRide(req.user, { rideId: req.params.id, reason: req.body?.reason || 'Cancelled by admin' }));
});

/* ------------------------- Prices (pass chart + fares) ------------------------- */

/** GET /api/admin/pricing — pass prices per vehicle group, city fares and outstation rates. */
router.get('/pricing', async (_req, res) => {
  res.json({
    pricing: await pricingConfig.getPricing(),
    groups: pricingConfig.PASS_GROUPS,
    kinds: pricingConfig.PASS_KINDS,
    defaults: { passPrices: pricingConfig.DEFAULT_PASS_PRICES },
  });
});

/** PUT /api/admin/pricing  { passPrices?, cityRates?, outstation? } — new prices apply to every driver at once. */
router.put('/pricing', async (req, res) => {
  const pricing = await pricingConfig.updatePricing(req.body || {});
  getIO()?.emit('prices_changed', {}); // open rider screens refresh their fares
  res.json({ pricing });
});

router.post('/pricing/reset', async (_req, res) => {
  const pricing = await pricingConfig.resetPricing();
  getIO()?.emit('prices_changed', {});
  res.json({ pricing });
});

/* ------------------------------ Referrals ------------------------------ */

/** GET /api/admin/referrals?role=DRIVER|RIDER — who referred whom, and reward state. */
router.get('/referrals', async (req, res) => {
  const filter = { referredBy: { $ne: null } };
  if (['DRIVER', 'RIDER'].includes(req.query.role)) filter.role = req.query.role;
  const items = await User.find(filter)
    .select('name phone role isVerified verificationStatus totalRides referralState referralRewardedAt referredBy createdAt')
    .populate('referredBy', 'name phone role referralCode cancelWaivers vipUntil')
    .sort({ createdAt: -1 })
    .limit(500)
    .lean();
  const { start } = referrals.istMonth();
  const top = await User.aggregate([
    { $match: { referredBy: { $ne: null }, referralState: 'REWARDED', referralRewardedAt: { $gte: start } } },
    { $group: { _id: '$referredBy', count: { $sum: 1 } } },
    { $sort: { count: -1 } },
    { $limit: 10 },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } },
    { $unwind: '$u' },
    { $project: { count: 1, name: '$u.name', phone: '$u.phone', role: '$u.role', referralCode: '$u.referralCode' } },
  ]);
  res.json({ items, topThisMonth: top, rules: referrals.RULES });
});

/* ---------------------------- Partner coupons ---------------------------- */

const couponFields = (b = {}) => {
  const out = {};
  for (const k of ['partner', 'title', 'details', 'code']) if (b[k] !== undefined) out[k] = String(b[k]).trim();
  if (b.unlockType !== undefined) out.unlockType = b.unlockType;
  if (b.unlockCount !== undefined) out.unlockCount = Math.max(0, Math.round(Number(b.unlockCount) || 0));
  if (b.repeat !== undefined) out.repeat = b.repeat === true || b.repeat === 'true' || b.repeat === 'on';
  if (b.validUntil !== undefined) out.validUntil = b.validUntil ? new Date(b.validUntil) : null;
  if (b.isActive !== undefined) out.isActive = truthy(b.isActive);
  if (b.sortOrder !== undefined) out.sortOrder = Number(b.sortOrder) || 0;
  if (out.validUntil && Number.isNaN(out.validUntil.getTime())) throw new HttpError(400, 'Invalid valid-until date');
  return out;
};

router.get('/coupons', async (_req, res) => {
  res.json({ items: await Coupon.find().sort({ sortOrder: 1, createdAt: -1 }).lean() });
});
router.post('/coupons', async (req, res) => {
  res.status(201).json({ item: await Coupon.create(couponFields(req.body)) });
});
router.patch('/coupons/:id', async (req, res) => {
  const item = await Coupon.findByIdAndUpdate(req.params.id, { $set: couponFields(req.body) }, { new: true, runValidators: true });
  if (!item) throw new HttpError(404, 'Coupon not found');
  res.json({ item });
});
router.delete('/coupons/:id', async (req, res) => {
  await Coupon.deleteOne({ _id: req.params.id });
  res.json({ ok: true });
});

module.exports = router;
