const express = require('express');
const rateLimit = require('express-rate-limit');
const config = require('../config');
const { User } = require('../models');
const { startSession, endAllSessions, requireAuth } = require('../middleware/auth');
const { HttpError } = require('../utils/errors');
const { VEHICLE_TYPES } = require('../utils/pricing');
const { parseDataUrl } = require('../utils/image');
const referrals = require('../services/referrals');
const notify = require('../services/notify');

const router = express.Router();
const limiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false });
// Forgot-password guesses are limited much harder than logins.
const resetLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
const PHOTO_MAX_BYTES = 200 * 1024;

const PHONE_RE = /^[6-9]\d{9}$/;
const UPI_RE = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;

/** Strip +91 / 0 prefixes and spaces. */
const normalisePhone = (p) => String(p || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');

/** POST /api/auth/register */
router.post('/register', limiter, async (req, res) => {
  const { name, password, role = 'RIDER', vehicleType, vehicleNumber, upiId } = req.body || {};
  const phone = normalisePhone(req.body?.phone);
  if (!name || String(name).trim().length < 2) throw new HttpError(400, 'Enter your name');
  if (!PHONE_RE.test(phone)) throw new HttpError(400, 'Enter a valid 10-digit mobile number');
  if (!password || String(password).length < 6) throw new HttpError(400, 'Password must be at least 6 characters');
  if (!['RIDER', 'DRIVER'].includes(role)) throw new HttpError(400, 'Invalid role');
  // New app versions send acceptTerms; older installed versions don't send it at all.
  const accept = req.body?.acceptTerms;
  if (accept !== undefined && accept !== true) throw new HttpError(400, 'Please tick "I agree" to the Terms & Conditions');
  if (await User.exists({ phone })) throw new HttpError(409, 'This number is already registered. Please login.');

  // Optional friend's referral code (same role only). A wrong code is an error so the user can fix it.
  let favoriteDriver = null;
  if (role === 'RIDER' && req.body?.referralCode) {
    const d = await User.findOne({ referralCode: String(req.body.referralCode).trim().toUpperCase() }).select('role partTime isBlocked');
    if (d && !d.isBlocked && (d.role === 'DRIVER' || d.partTime)) favoriteDriver = d;
  }
  const referrer = favoriteDriver ? null : await referrals.findReferrer(req.body?.referralCode, role);

  const doc = { name: String(name).trim(), phone, password: String(password), role };
  if (referrer) Object.assign(doc, { referredBy: referrer._id, referralState: 'PENDING' });
  if (favoriteDriver) doc.favoriteDriverId = favoriteDriver._id;
  if (accept === true) Object.assign(doc, { termsAcceptedAt: new Date(), termsVersion: String(req.body?.termsVersion || '').slice(0, 20) });
  if (role === 'DRIVER') {
    if (!VEHICLE_TYPES.includes(vehicleType)) throw new HttpError(400, 'Select your vehicle type');
    if (!vehicleNumber || String(vehicleNumber).trim().length < 4) throw new HttpError(400, 'Enter your vehicle number');
    if (!UPI_RE.test(String(upiId || '').trim())) throw new HttpError(400, 'Enter a valid UPI ID (e.g. name@okaxis)');
    Object.assign(doc, {
      vehicleType,
      vehicleNumber: String(vehicleNumber).trim(),
      upiId: String(upiId).trim(),
      isVerified: false,
      passExpiryDate: new Date(Date.now() + config.freeTrialDays * 24 * 60 * 60 * 1000),
    });
  }
  const user = await User.create(doc);
  await referrals.ensureCode(user).catch(() => null);
  if (referrer) referrals.onJoined(referrer, user).catch(() => null);
  res.status(201).json({ token: await startSession(user), user: user.toPublic() });
});

/** POST /api/auth/login  { phone, password, role? } */
router.post('/login', limiter, async (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const { password, role } = req.body || {};
  let user = await User.findOne({ phone }).select('+password');
  if (!user || !(await user.comparePassword(String(password || '')))) {
    throw new HttpError(401, 'Wrong mobile number or password');
  }
  if (user.isBlocked) throw new HttpError(403, 'Your account is blocked. Contact support.');
  // Part-timer logging in from the other tab: switch mode when it is safe to (else keep the current mode).
  if (user.partTime && ['RIDER', 'DRIVER'].includes(role) && role !== user.role) {
    const dual = require('../services/dualMode');
    const blocked = await dual.blockers(user, role);
    if (!blocked.length) user = await dual.switchMode(user, role);
  }
  if (role && role !== user.role && user.role !== 'ADMIN' && !user.partTime) {
    throw new HttpError(
      409,
      user.role === 'DRIVER' ? 'This number is registered as a Driver' : 'This number is registered as a Passenger',
      'ROLE_MISMATCH'
    );
  }
  if (role && role !== 'ADMIN' && user.role === 'ADMIN') throw new HttpError(409, 'Use the admin panel', 'ROLE_MISMATCH');
  res.json({ token: await startSession(user), user: user.toPublic() });
});

/** GET /api/auth/me */
router.get('/me', requireAuth, (req, res) => res.json({ user: req.user.toPublic() }));

/**
 * PATCH /api/auth/me  { name?, upiId?, photo? }
 * Mobile number, vehicle type and vehicle number are registration details and are
 * NOT editable here: drivers request a vehicle change (POST /api/drivers/vehicle-change).
 * `photo` is a small JPEG data URL (the app resizes it to ~320px), or '' to remove.
 */
router.patch('/me', requireAuth, async (req, res) => {
  const { name, upiId, photo } = req.body || {};
  if (name !== undefined) {
    const n = String(name).trim();
    if (n.length < 2) throw new HttpError(400, 'Enter your name');
    req.user.name = n;
  }
  if (photo !== undefined) {
    if (photo === '' || photo === null) req.user.photoUrl = '';
    else {
      parseDataUrl(photo, PHOTO_MAX_BYTES); // validates type + size
      req.user.photoUrl = String(photo);
    }
  }
  if (req.user.role === 'DRIVER' && upiId !== undefined) {
    if (!UPI_RE.test(String(upiId).trim())) throw new HttpError(400, 'Invalid UPI ID');
    req.user.upiId = String(upiId).trim();
  }
  await req.user.save();
  res.json({ user: req.user.toPublic() });
});

/** POST /api/auth/change-password  { currentPassword, newPassword } */
router.post('/change-password', requireAuth, limiter, async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 6) throw new HttpError(400, 'New password must be at least 6 characters');
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(String(currentPassword || '')))) throw new HttpError(400, 'Current password is wrong');
  user.password = String(newPassword);
  await user.save();
  res.json({ ok: true });
});

/**
 * POST /api/auth/forgot-password  { phone, name, vehicleNumber?, newPassword }
 * There is no SMS/OTP provider yet, so the account is confirmed with the details given
 * at registration: full name (any case / spacing), plus the vehicle number for drivers.
 * Then the password in the database is replaced with the new one.
 */
const normName = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const normPlate = (s) => String(s || '').replace(/[^a-z0-9]/gi, '').toUpperCase();

router.post('/forgot-password', resetLimiter, async (req, res) => {
  const phone = normalisePhone(req.body?.phone);
  const { name, vehicleNumber, newPassword } = req.body || {};
  if (!PHONE_RE.test(phone)) throw new HttpError(400, 'Enter a valid 10-digit mobile number');
  if (!newPassword || String(newPassword).length < 6) throw new HttpError(400, 'New password must be at least 6 characters');
  const user = await User.findOne({ phone }).select('+password');
  const mismatch = new HttpError(400, 'These details do not match our records', 'DETAILS_MISMATCH');
  if (!user || user.role === 'ADMIN') throw mismatch;
  if (normName(user.name) !== normName(name)) throw mismatch;
  if (user.role === 'DRIVER') {
    if (!vehicleNumber) throw new HttpError(400, 'Drivers must also enter their vehicle number', 'NEED_VEHICLE');
    if (normPlate(user.vehicleNumber) !== normPlate(vehicleNumber)) throw mismatch;
  }
  if (user.isBlocked) throw new HttpError(403, 'Your account is blocked. Contact support.');
  user.password = String(newPassword);
  await user.save();
  await endAllSessions(user._id); // every device must log in again with the new password
  res.json({ ok: true, role: user.role });
});

/** POST /api/auth/fcm-token  { token, lang? } — called on login, when a driver goes online and when the language changes. */
router.post('/fcm-token', requireAuth, async (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) throw new HttpError(400, 'token required');
  // A device token belongs to one account at a time.
  await User.updateMany({ fcmToken: token, _id: { $ne: req.user._id } }, { $set: { fcmToken: '' } });
  const current = await User.findById(req.user._id).select('fcmToken');
  const set = { fcmToken: token };
  if (req.body?.lang === 'en' || req.body?.lang === 'bn') set.lang = req.body.lang;
  await User.updateOne({ _id: req.user._id }, { $set: set });
  await notify.syncAppUpdateToken(current?.fcmToken || '', token);
  res.json({ ok: true });
});

module.exports = router;
