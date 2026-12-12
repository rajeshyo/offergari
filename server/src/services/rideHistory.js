/**
 * Ride history: each rider / driver sees their last 20 finished rides; older finished rides
 * are deleted from the database.
 *
 * A finished ride is only deleted when it is older than the last 20 for BOTH the rider and the
 * driver, and it is never deleted while:
 *  - it is linked to an unpaid late-cancellation fee (User.penaltyRideId), or
 *  - it was completed today (the driver's "today" earnings are counted from rides).
 * Rider feedback keeps its own copy of the ride (RideFeedback), so complaints survive.
 */
const { Ride, User } = require('../models');

const KEEP = 20;
const FINISHED = ['COMPLETED', 'CANCELLED'];

function startOfTodayIST() {
  const ist = new Date(Date.now() + 330 * 60 * 1000);
  ist.setUTCHours(0, 0, 0, 0);
  return new Date(ist.getTime() - 330 * 60 * 1000);
}

/** Is this ride still among the newest KEEP finished rides of that person? */
async function inTopFor(field, userId, ride) {
  if (!userId) return false;
  const newer = await Ride.countDocuments({ [field]: userId, status: { $in: FINISHED }, createdAt: { $gt: ride.createdAt } });
  return newer < KEEP;
}

/** Delete this person's finished rides beyond the newest KEEP (with the safety rules above). */
async function prune(userId, role) {
  if (!userId) return 0;
  const field = role === 'DRIVER' ? 'driverId' : 'riderId';
  const otherField = role === 'DRIVER' ? 'riderId' : 'driverId';
  const old = await Ride.find({ [field]: userId, status: { $in: FINISHED } })
    .sort({ createdAt: -1 })
    .skip(KEEP)
    .limit(200)
    .select('_id riderId driverId createdAt completedAt')
    .lean();
  if (!old.length) return 0;

  const today = startOfTodayIST();
  const penaltyRides = new Set(
    (await User.find({ penaltyRideId: { $in: old.map((r) => r._id) }, pendingPenalty: { $gt: 0 } }).select('penaltyRideId').lean()).map(
      (u) => String(u.penaltyRideId)
    )
  );
  const remove = [];
  for (const r of old) {
    if (penaltyRides.has(String(r._id))) continue;
    if (r.completedAt && r.completedAt >= today) continue;
    if (await inTopFor(otherField, r[otherField], r)) continue; // still in the other person's last 20
    remove.push(r._id);
  }
  if (remove.length) await Ride.deleteMany({ _id: { $in: remove } });
  return remove.length;
}

/** Clean up for both people of a ride that just ended. Never throws. */
function pruneAfter(ride) {
  if (!ride) return;
  Promise.all([prune(ride.riderId, 'RIDER'), prune(ride.driverId, 'DRIVER')]).catch((e) =>
    console.warn('[history] prune failed', e.message)
  );
}

/** Last KEEP finished rides of a user, with the other person's name for the list. */
async function listFor(user) {
  const isDriver = user.role === 'DRIVER';
  const field = isDriver ? 'driverId' : 'riderId';
  const items = await Ride.find({ [field]: user._id, status: { $in: FINISHED } })
    .sort({ createdAt: -1 })
    .limit(KEEP)
    .select('-bids -notifiedDriverIds -declinedByDriverIds -pickupGps -riderLive -parcel.receiverPhone')
    .populate(isDriver ? { path: 'riderId', select: 'name rating' } : { path: 'driverId', select: 'name vehicleNumber vehicleType rating' })
    .lean();
  return items.map((r) => {
    const other = isDriver ? r.riderId : r.driverId;
    return {
      _id: r._id,
      status: r.status,
      serviceType: r.serviceType,
      vehicleType: r.vehicleType,
      pickupLandmark: r.pickupLandmark,
      dropLandmark: r.dropLandmark,
      distanceKm: r.distanceKm,
      fare: r.finalAgreedFare || r.offeredFare,
      paymentMode: r.paymentMode,
      createdAt: r.createdAt,
      completedAt: r.completedAt,
      cancelledAt: r.cancelledAt,
      cancelledBy: r.cancelledBy,
      penaltyApplied: r.penaltyApplied,
      riderRating: r.riderRating ?? null,
      parcelItem: r.parcel?.itemType || null,
      other: other && typeof other === 'object' ? { name: other.name, vehicleNumber: other.vehicleNumber || '', rating: other.rating } : null,
    };
  });
}

module.exports = { prune, pruneAfter, listFor, KEEP };
