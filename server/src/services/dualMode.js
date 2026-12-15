/**
 * Dual mode: a rider (passenger) can also drive part-time with the same account.
 *
 *   RIDER ──apply (vehicle, number, UPI, helmet pledge)──▶ partTime = true, docs NOT_SUBMITTED
 *         ──upload SELFIE + ID + DL + RC (E-Bike: SELFIE + ID + VEHICLE)──▶ PENDING
 *         ──admin approves──▶ isVerified, free trial starts, "Switch to Driver Mode" in the menu
 *
 * Switching flips User.role, so every existing rider / driver check keeps working unchanged.
 * rating / ratingCount / totalRides belong to the mode in use; the other mode's numbers wait in
 * otherStats and are swapped back on the next switch.
 * Part-timers get passenger rides AND parcel jobs like any driver of their vehicle type.
 */
const { User, Ride } = require('../models');
const { HttpError } = require('../utils/errors');
const verification = require('./verification');
const { requiredFor } = verification;
const config = require('../config');
const pricingConfig = require('./pricingConfig');

const PART_TIME_VEHICLES = ['E_BIKE', 'BIKE', 'CAB', 'CAB_AC', 'CAB_XL'];
const TWO_WHEELERS = ['E_BIKE', 'BIKE'];
const UPI_RE = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;
const SCHEDULE_GUARD_MIN = 60;

const normPlate = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ');

/** Lowest 4-hour pass price among these vehicles (shown as "from ₹x"). */
async function cheapestShift(types) {
  const prices = await Promise.all(types.map(async (t) => (await pricingConfig.plansFor(t)).find((p) => p.key === 'SHIFT4')?.price));
  const ok = prices.filter((p) => typeof p === 'number');
  return ok.length ? Math.min(...ok) : null;
}

/** What the app needs to show the right menu item / onboarding step. */
async function status(user) {
  const u = user.toPublic();
  return {
    partTime: !!user.partTime,
    mode: user.role,
    canApply: user.role === 'RIDER' && !user.partTime,
    vehicleType: user.vehicleType || null,
    vehicleNumber: user.vehicleNumber || '',
    upiId: user.upiId || '',
    helmetPledge: !!user.helmetPledge,
    status: user.partTime ? u.verificationStatus : 'NOT_APPLIED',
    note: user.verificationNote || '',
    required: user.partTime ? requiredFor(user) : [],
    documents: user.partTime ? await verification.listDocuments(user._id) : [],
    passExpiryDate: user.passExpiryDate || null,
    vehicles: PART_TIME_VEHICLES,
    trialDays: config.freeTrialDays,
    shiftPrice: await cheapestShift(user.partTime ? [user.vehicleType] : PART_TIME_VEHICLES),
  };
}

/** Rider applies (or edits the application before approval). */
async function apply(user, { vehicleType, vehicleNumber, upiId, helmet } = {}) {
  if (user.role !== 'RIDER') throw new HttpError(403, 'Switch to Rider Mode first');
  if (user.partTime && user.isVerified) {
    throw new HttpError(409, 'You are already approved. Contact support to change your vehicle.', 'DOCS_LOCKED');
  }
  if (!PART_TIME_VEHICLES.includes(vehicleType)) throw new HttpError(400, 'Choose your vehicle');
  const plate = normPlate(vehicleNumber);
  if (plate.length < 4) throw new HttpError(400, 'Enter your vehicle number');
  const upi = String(upiId || '').trim();
  if (!UPI_RE.test(upi)) throw new HttpError(400, 'Enter a valid UPI ID (e.g. name@okaxis)');
  if (TWO_WHEELERS.includes(vehicleType) && helmet !== true) {
    throw new HttpError(400, 'Promise to carry a helmet for you and your passenger', 'HELMET_REQUIRED');
  }
  user.partTime = true;
  if (!user.partTimeAt) user.partTimeAt = new Date();
  user.vehicleType = vehicleType;
  user.vehicleNumber = plate;
  user.upiId = upi;
  user.helmetPledge = TWO_WHEELERS.includes(vehicleType);
  user.isVerified = false;
  user.isOnline = false;
  if (!user.verificationStatus) user.verificationStatus = 'NOT_SUBMITTED';
  await user.save();
  await verification.refreshStatus(user._id); // a vehicle change can change the required docs
  return status(await User.findById(user._id));
}

/** Reasons a switch is not allowed right now (empty = OK). */
async function blockers(user, to) {
  if (to === 'DRIVER') {
    if (!user.isVerified) return [['NOT_APPROVED', 'Your documents are not approved yet']];
    const out = [];
    const ride = await Ride.exists({ riderId: user._id, status: { $in: ['BIDDING', ...Ride.ACTIVE_STATUSES] } });
    if (ride) out.push(['RIDE_ACTIVE', 'Finish or cancel your current ride first']);
    const soon = new Date(Date.now() + SCHEDULE_GUARD_MIN * 60000);
    if (await Ride.exists({ riderId: user._id, status: 'SCHEDULED', scheduledAt: { $lte: soon } })) {
      out.push(['SCHEDULED_SOON', 'You have a booked ride within the next hour']);
    }
    if (user.pendingPenalty > 0) out.push(['PENALTY_PENDING', `Pay the ₹${user.pendingPenalty} late-cancellation fee first`]);
    return out;
  }
  if (await Ride.exists({ driverId: user._id, status: { $in: Ride.ACTIVE_STATUSES } })) {
    return [['TRIP_ACTIVE', 'Finish your current trip first']];
  }
  return [];
}

/**
 * Switch a part-timer between RIDER and DRIVER mode. Always goes offline.
 * @returns the updated user
 */
async function switchMode(user, to) {
  if (!['RIDER', 'DRIVER'].includes(to)) throw new HttpError(400, 'Choose Rider or Driver mode');
  if (!user.partTime) throw new HttpError(403, 'Apply to drive part-time first', 'NOT_PART_TIME');
  if (user.role === to) return user;
  const [first] = await blockers(user, to);
  if (first) throw new HttpError(409, first[1], first[0]);
  const other = user.otherStats || {};
  const updated = await User.findOneAndUpdate(
    { _id: user._id, role: user.role, partTime: true },
    {
      $set: {
        role: to,
        isOnline: false,
        rating: other.rating ?? 5,
        ratingCount: other.ratingCount ?? 0,
        totalRides: other.totalRides ?? 0,
        otherStats: { rating: user.rating ?? 5, ratingCount: user.ratingCount ?? 0, totalRides: user.totalRides ?? 0 },
      },
    },
    { new: true }
  );
  if (!updated) throw new HttpError(409, 'Mode changed on another screen, try again');
  return updated;
}

module.exports = { PART_TIME_VEHICLES, status, apply, switchMode, blockers };
