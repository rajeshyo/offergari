/**
 * Driver document verification.
 *
 *   NOT_SUBMITTED ──(all required docs uploaded)──▶ PENDING ──admin approve──▶ APPROVED (isVerified = true)
 *        ▲                                            │
 *        └────────── re-upload rejected docs ◀── REJECTED (admin note)
 *
 * Only APPROVED drivers can go online or receive ride requests (see dispatch + sockets).
 */
const { User, DriverDocument } = require('../models');

const REQUIRED = DriverDocument.REQUIRED_DOCS;

/** Document list for one driver, without image bytes. */
async function listDocuments(driverId) {
  return DriverDocument.find({ driverId }).select('-image').sort({ type: 1 }).lean();
}

/** Recalculate a not-yet-approved driver's status after an upload. */
async function refreshStatus(driverId) {
  const driver = await User.findById(driverId);
  if (!driver || driver.role !== 'DRIVER' || driver.isVerified) return driver;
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
  const d = await User.findOneAndUpdate(
    { _id: driverId, role: 'DRIVER' },
    { $set: { isVerified: true, verificationStatus: 'APPROVED', verificationNote: '' } },
    { new: true }
  );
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
    { _id: driverId, role: 'DRIVER' },
    { $set: { isVerified: false, isOnline: false, verificationStatus: 'REJECTED', verificationNote: note || '' } },
    { new: true }
  );
}

module.exports = { REQUIRED, listDocuments, refreshStatus, approveDriver, rejectDriver };
