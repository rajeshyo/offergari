/**
 * Driver document verification.
 *
 *   NOT_SUBMITTED ──(all required docs uploaded)──▶ PENDING ──admin approve──▶ APPROVED (isVerified = true)
 *        ▲                                            │
 *        └────────── re-upload rejected docs ◀── REJECTED (admin note)
 *
 * Only APPROVED drivers can go online or receive ride requests (see dispatch + sockets).
 */
const config = require('../config');
const { User, DriverDocument } = require('../models');
const { HttpError } = require('../utils/errors');
const { parseDataUrl } = require('../utils/image');

const REQUIRED = DriverDocument.REQUIRED_DOCS;
const requiredFor = (user) => DriverDocument.requiredFor(user);
const DOC_MAX_BYTES = 3 * 1024 * 1024;
const isDriverish = (u) => !!u && (u.role === 'DRIVER' || u.partTime === true);

/** Document list for one driver, without image bytes. */
async function listDocuments(driverId) {
  return DriverDocument.find({ driverId }).select('-image').sort({ type: 1 }).lean();
}

/** Recalculate a not-yet-approved driver's status after an upload. */
async function refreshStatus(driverId) {
  const driver = await User.findById(driverId);
  if (!isDriverish(driver) || driver.isVerified) return driver;
  const REQUIRED = requiredFor(driver);
  const docs = await listDocuments(driverId);
  const ok = (t) => docs.some((d) => d.type === t && d.status !== 'REJECTED');
  const anyRejected = docs.some((d) => d.status === 'REJECTED');
  let status;
  if (REQUIRED.every(ok)) status = 'PENDING';
  else status = anyRejected || driver.verificationStatus === 'REJECTED' ? 'REJECTED' : 'NOT_SUBMITTED';
  if (driver.verificationStatus !== status) {
    driver.verificationStatus = status;
    if (status === 'PENDING') driver.verificationNote = '';
    await driver.save();
  }
  return driver;
}

/** Admin approves: every document approved, driver can now go online. */
async function approveDriver(driverId) {
  await DriverDocument.updateMany({ driverId }, { $set: { status: 'APPROVED', note: '', reviewedAt: new Date() } });
  let d = await User.findOneAndUpdate(
    { _id: driverId, ...User.DRIVER_Q() },
    { $set: { isVerified: true, verificationStatus: 'APPROVED', verificationNote: '' } },
    { new: true }
  );
  // Part-timer approved for the first time: free trial starts now (once per account).
  if (d?.partTime && !d.partTimeTrialAt) {
    const from = Math.max(Date.now(), d.passExpiryDate?.getTime() || 0);
    d = await User.findOneAndUpdate(
      { _id: d._id, partTimeTrialAt: null },
      { $set: { partTimeTrialAt: new Date(), passExpiryDate: new Date(from + config.freeTrialDays * 86400000) } },
      { new: true }
    ) || d;
    const { notifyUser } = require('./notify');
    notifyUser(d, {
      type: 'PARTTIME_APPROVED',
      en: ['✅ You can drive now!', `Open the menu → "Switch to Driver Mode". Your ${config.freeTrialDays}-day free trial has started.`],
      bn: ['✅ এখন আপনি চালাতে পারবেন!', `মেনু খুলে "ড্রাইভার মোডে যান" চাপুন। ${config.freeTrialDays} দিনের ফ্রি ট্রায়াল শুরু হয়েছে।`],
    });
  }
  // A referred driver who already has 3 trips now earns the referrer's reward.
  if (d) require('./referrals').checkDriver(d._id).catch(() => null);
  return d;
}

/**
 * Admin rejects with a reason. `rejectTypes` marks specific documents to re-upload
 * (others stay as they are). The driver is taken offline.
 */
async function rejectDriver(driverId, note, rejectTypes = []) {
  const now = new Date();
  if (rejectTypes.length) {
    await DriverDocument.updateMany(
      { driverId, type: { $in: rejectTypes } },
      { $set: { status: 'REJECTED', note, reviewedAt: now } }
    );
  }
  return User.findOneAndUpdate(
    { _id: driverId, ...User.DRIVER_Q() },
    { $set: { isVerified: false, isOnline: false, verificationStatus: 'REJECTED', verificationNote: note || '' } },
    { new: true }
  );
}

/**
 * Upload or replace one document photo for a driver / part-timer (locked once approved).
 * @returns {{ status, documents }}
 */
async function uploadDocument(user, type, image) {
  if (!DriverDocument.DOC_TYPES.includes(type)) throw new HttpError(400, 'Unknown document type');
  if (user.isVerified) {
    throw new HttpError(409, 'Your documents are already approved. Contact support to change them.', 'DOCS_LOCKED');
  }
  const { buffer, mime } = parseDataUrl(image, DOC_MAX_BYTES);
  await DriverDocument.findOneAndUpdate(
    { driverId: user._id, type },
    { $set: { image: buffer, mime, size: buffer.length, status: 'PENDING', note: '', reviewedAt: null } },
    { upsert: true, setDefaultsOnInsert: true }
  );
  const driver = await refreshStatus(user._id);
  return { status: driver.toPublic().verificationStatus, documents: await listDocuments(user._id) };
}

module.exports = { REQUIRED, requiredFor, listDocuments, refreshStatus, approveDriver, rejectDriver, uploadDocument };
