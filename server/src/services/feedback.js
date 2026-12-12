/** Rider feedback about a driver after a trip: optional tags + text, kept for the admin. */
const { Ride, User, RideFeedback } = require('../models');
const { FEEDBACK_TAGS, PROBLEM_TAGS } = require('../models/RideFeedback');
const { HttpError } = require('../utils/errors');

async function submit(rider, { rideId, tags, comment }) {
  const ride = await Ride.findOne({ _id: rideId, riderId: rider._id, status: 'COMPLETED' }).lean();
  if (!ride) throw new HttpError(404, 'Ride not found');
  const cleanTags = [...new Set((Array.isArray(tags) ? tags : []).filter((t) => FEEDBACK_TAGS.includes(t)))];
  const text = String(comment || '').trim().slice(0, 1000);
  if (!cleanTags.length && !text) return { ok: true, saved: false }; // nothing to save (same as skip)
  const driver = ride.driverId ? await User.findById(ride.driverId).select('name phone vehicleNumber').lean() : null;
  const doc = await RideFeedback.findOneAndUpdate(
    { rideId: ride._id },
    {
      $set: {
        riderId: rider._id,
        driverId: ride.driverId,
        rating: ride.riderRating,
        tags: cleanTags,
        comment: text,
        hasProblem: cleanTags.some((t) => PROBLEM_TAGS.includes(t)) || (ride.riderRating != null && ride.riderRating <= 2),
        status: 'NEW',
        ride: {
          pickup: ride.pickupLandmark?.name,
          drop: ride.dropLandmark?.name,
          vehicleType: ride.vehicleType,
          serviceType: ride.serviceType,
          fare: ride.finalAgreedFare || ride.offeredFare,
          paymentMode: ride.paymentMode,
          distanceKm: ride.distanceKm,
          startedAt: ride.startedAt,
          completedAt: ride.completedAt,
        },
        rider: { name: rider.name, phone: rider.phone },
        driver: driver ? { name: driver.name, phone: driver.phone, vehicleNumber: driver.vehicleNumber } : {},
      },
    },
    { upsert: true, new: true }
  );
  return { ok: true, saved: true, id: doc._id };
}

module.exports = { submit, FEEDBACK_TAGS };
