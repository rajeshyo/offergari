/**
 * Driver passes.
 *  - 24-hour / 7-day / 30-day passes (and referral rewards) extend passExpiryDate from
 *    max(now, current expiry).
 *  - 4-hour shift passes are banked (User.shiftPasses) and the 4 hours start only when the
 *    driver goes online without another pass running. A trip already accepted always finishes
 *    normally; an expired pass only stops new ride requests.
 */
const { User } = require('../models');
const { HttpError } = require('../utils/errors');
const { PASS_KINDS } = require('./pricingConfig');

const HOUR = 3600 * 1000;

/** Add hours to a driver's pass from max(now, expiry). */
async function extendHours(driverId, hours) {
  const d = await User.findOne({ _id: driverId, ...User.DRIVER_Q() });
  if (!d) throw new HttpError(404, 'Driver not found');
  const from = Math.max(Date.now(), d.passExpiryDate?.getTime() || 0);
  d.passExpiryDate = new Date(from + hours * HOUR);
  await d.save();
  return d;
}

const extendDays = (driverId, days) => extendHours(driverId, days * 24);

/** An approved recharge: SHIFT4 is banked, the others extend the pass now. */
async function grant(driverId, plan) {
  const kind = PASS_KINDS[plan];
  if (!kind) throw new HttpError(400, 'Unknown pass');
  if (plan === 'SHIFT4') {
    const d = await User.findOneAndUpdate({ _id: driverId, ...User.DRIVER_Q() }, { $inc: { shiftPasses: 1 } }, { new: true });
    if (!d) throw new HttpError(404, 'Driver not found');
    return d;
  }
  return extendHours(driverId, kind.hours);
}

/**
 * No pass running but a banked 4-hour shift: start it now (atomic, so two calls can't start two).
 * @returns the updated driver, or null if nothing was started
 */
async function startShiftIfNeeded(driver) {
  const now = new Date();
  if (driver.passExpiryDate && driver.passExpiryDate > now) return null;
  if (!(driver.shiftPasses > 0)) return null;
  return User.findOneAndUpdate(
    {
      _id: driver._id,
      shiftPasses: { $gt: 0 },
      $or: [{ passExpiryDate: null }, { passExpiryDate: { $exists: false } }, { passExpiryDate: { $lte: now } }],
    },
    { $inc: { shiftPasses: -1 }, $set: { passExpiryDate: new Date(now.getTime() + PASS_KINDS.SHIFT4.hours * HOUR) } },
    { new: true }
  );
}

module.exports = { extendHours, extendDays, grant, startShiftIfNeeded };
