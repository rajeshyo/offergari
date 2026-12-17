/**
 * Outstation trips (city -> another town): pickup inside the OfferGari area, drop anywhere on the
 * map, one way or round trip, cabs only. Used by the fare estimate and by booking, so both agree.
 */
const { HttpError } = require('../utils/errors');
const stops = require('./stops');
const places = require('./places');
const {
  OUTSTATION_MIN_TRIP_KM,
  OUTSTATION_MAX_TRIP_KM,
  outstationNights,
  outstationDays,
  estimateOutstation,
} = require('../utils/pricing');

const RETURN_MIN_MS = 2 * 3600 * 1000; // return at least 2 hours after the start
const RETURN_MAX_DAYS = 15;

/**
 * @param {object} q { pickupId, pickupPoint, dropId, dropPoint, roundTrip, returnAt }
 * @param {Date} startAt trip start (now, or the scheduled time)
 */
async function quote(q, startAt = new Date()) {
  const [pickup, drop] = await Promise.all([
    stops.resolveStop({ id: q.pickupId, point: q.pickupPoint }, 'pickup'),
    stops.resolveOutstationDrop({ id: q.dropId, point: q.dropPoint }),
  ]);
  const distanceKm = await places.roadKm(pickup, drop);
  if (distanceKm < OUTSTATION_MIN_TRIP_KM) {
    throw new HttpError(400, `Outstation is for trips over ${OUTSTATION_MIN_TRIP_KM} km. Book a city ride instead.`, 'TOO_SHORT');
  }
  if (distanceKm > OUTSTATION_MAX_TRIP_KM) {
    throw new HttpError(400, `Outstation trips can be up to ${OUTSTATION_MAX_TRIP_KM} km`, 'TOO_FAR');
  }

  const roundTrip = q.roundTrip === true || q.roundTrip === 'true' || q.roundTrip === '1' || q.roundTrip === 1;
  let returnAt = null;
  if (roundTrip) {
    returnAt = q.returnAt ? new Date(q.returnAt) : null;
    if (!returnAt || Number.isNaN(returnAt.getTime())) throw new HttpError(400, 'Choose the return date and time', 'RETURN_REQUIRED');
    if (returnAt.getTime() < startAt.getTime() + RETURN_MIN_MS) {
      throw new HttpError(400, 'Return must be at least 2 hours after the start', 'BAD_RETURN');
    }
    if (returnAt.getTime() > startAt.getTime() + RETURN_MAX_DAYS * 86400000) {
      throw new HttpError(400, `Round trips can be up to ${RETURN_MAX_DAYS} days`, 'BAD_RETURN');
    }
  }
  const nights = roundTrip ? outstationNights(startAt, returnAt) : 0;
  const days = roundTrip ? outstationDays(startAt, returnAt) : 1;
  return {
    pickup,
    drop,
    distanceKm,
    roundTrip,
    returnAt,
    nights,
    days,
    estimates: estimateOutstation(distanceKm, { roundTrip, nights, days }),
  };
}

module.exports = { quote, RETURN_MAX_DAYS };
