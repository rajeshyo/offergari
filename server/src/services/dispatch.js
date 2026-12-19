/**
 * Driver matching and ride-alert fan-out.
 *
 * Eligible drivers are verified, online, available, and inside the current wave radius.
 */
const config = require('../config');
const { User, Ride } = require('../models');
const { haversineKm, boundingBox, round } = require('../utils/geo');
const { emitToUser } = require('../sockets/io');
const { sendPush } = require('./notify');
const { rideAlertData } = require('./rideAlertPush');
const promotions = require('./promotions');

const ACTIVE = Ride.ACTIVE_STATUSES;

/**
 * Wave-by-wave search (config.searchWaves): 0.5 km -> 1.2 km (+ Rs 10 pickup fuel bonus) -> 3 km / 5 km at night.
 * The wave is stored on the ride (ride.wave) and moved on by advanceWave() at its scheduled time.
 */
const WAVES = config.searchWaves;
const LAST_WAVE = WAVES.length - 1;
function searchRadiusKm(ride) {
  const w = WAVES[Math.min(LAST_WAVE, Math.max(0, ride.wave || 0))];
  const start = new Date(ride.dispatchedAt || ride.createdAt || Date.now());
  const ist = new Date(start.getTime() + 330 * 60000);
  const minute = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const km = w.nightKm && (minute >= 22 * 60 + 1 || minute <= 4 * 60 + 59) ? w.nightKm : w.km;
  return km;
}
/** A trip that gets the gold "long trip" alert. */
const isLongTrip = (ride) => ride.tripType === 'OUTSTATION' || (ride.distanceKm || 0) > config.longTripKm;

/** rideId:driverId -> last time this driver was alerted for this ride (to re-show missed requests). */
const lastAlert = new Map();
function markAlerted(rideId, driverId, at = Date.now()) {
  lastAlert.set(String(rideId) + ':' + String(driverId), at);
  if (lastAlert.size > 20000) {
    const cut = Date.now() - 30 * 60 * 1000;
    for (const [k, t] of lastAlert) if (t < cut) lastAlert.delete(k);
  }
}

/** Set of driver ids currently on an accepted / arrived / in-progress trip. */
async function busyDriverIds() {
  const ids = await Ride.distinct('driverId', { status: { $in: ACTIVE }, driverId: { $ne: null } });
  return new Set(ids.map(String));
}

/** Parcel jobs (booked as BIKE) also go to E-Bike drivers. */
const PARCEL_VEHICLES = ['BIKE', 'E_BIKE'];

/** "On my way" drivers: pickup close by, drop closer to where they are going, roughly the same direction. */
const HEADING_PICKUP_KM = 1.5;
const HEADING_MAX_ANGLE = 60;

function bearingDeg(aLat, aLng, bLat, bLng) {
  const r = Math.PI / 180;
  const y = Math.sin((bLng - aLng) * r) * Math.cos(bLat * r);
  const x = Math.cos(aLat * r) * Math.sin(bLat * r) - Math.sin(aLat * r) * Math.cos(bLat * r) * Math.cos((bLng - aLng) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

/** True if the ride suits a driver's "On my way" place (or the driver has none set). */
function alongTheWay(driver, ride, distanceToPickupKm) {
  const h = driver.heading;
  if (!h || h.lat == null || !h.until || new Date(h.until).getTime() < Date.now()) return true;
  const p = ride.pickupLandmark;
  const d = ride.dropLandmark;
  if (!p || !d || d.lat == null) return false;
  if (distanceToPickupKm == null || distanceToPickupKm > HEADING_PICKUP_KM) return false;
  if (haversineKm(d.lat, d.lng, h.lat, h.lng) >= haversineKm(p.lat, p.lng, h.lat, h.lng)) return false;
  let diff = Math.abs(bearingDeg(p.lat, p.lng, d.lat, d.lng) - bearingDeg(p.lat, p.lng, h.lat, h.lng));
  if (diff > 180) diff = 360 - diff;
  return diff <= HEADING_MAX_ANGLE;
}

/**
 * @returns {Promise<Array<{driver: any, distanceToPickupKm: number}>>}
 */
async function findEligibleDrivers(ride, { radiusKm } = {}) {
  const now = new Date();
  const pickup = ride.pickupLandmark;
  const base = {
    role: 'DRIVER',
    isVerified: true,
    isBlocked: false,
    isOnline: true,
    vehicleType: ride.serviceType === 'PARCEL' && ride.vehicleType === 'BIKE' ? { $in: PARCEL_VEHICLES } : ride.vehicleType,
    passExpiryDate: { $gt: now },
    _id: { $nin: ride.declinedByDriverIds || [] },
  };

  const radius = radiusKm ?? searchRadiusKm(ride);
  const box = boundingBox(pickup.lat, pickup.lng, radius);
  const candidates = await User.find({
    ...base,
    currentLat: { $gte: box.minLat, $lte: box.maxLat },
    currentLng: { $gte: box.minLng, $lte: box.maxLng },
  });

  const busy = await busyDriverIds();
  const available = candidates
    .filter((d) => !busy.has(d._id.toString()))
    .map((driver) => {
      const exactDistance = haversineKm(driver.currentLat, driver.currentLng, pickup.lat, pickup.lng);
      return { driver, exactDistance, distanceToPickupKm: round(exactDistance, 1) };
    })
    .filter((entry) => entry.exactDistance <= radius)
    .filter((entry) => alongTheWay(entry.driver, ride, entry.distanceToPickupKm));
  const rates = require('./driverRates');
  const priced = await Promise.all(available.map(async (entry) => ({
    ...entry,
    rateFare: await rates.fareFor(entry.driver, ride),
  })));
  return priced.sort((a, b) => a.rateFare - b.rateFare || a.exactDistance - b.exactDistance);
}

/** Rate ranges for estimates, using the same nearby and available-driver filters as dispatch. */
async function estimateDriverRates(rideEstimates, radiusKm = 5) {
  if (!rideEstimates.length) return [];
  const pickup = rideEstimates[0].pickupLandmark;
  const radius = Math.min(radiusKm, 5);
  const box = boundingBox(pickup.lat, pickup.lng, radius);
  const [busy, candidates] = await Promise.all([
    busyDriverIds(),
    User.find({
      role: 'DRIVER',
      isVerified: true,
      isBlocked: false,
      isOnline: true,
      passExpiryDate: { $gt: new Date() },
      vehicleType: { $in: rideEstimates.map((r) => r.vehicleType) },
      currentLat: { $gte: box.minLat, $lte: box.maxLat },
      currentLng: { $gte: box.minLng, $lte: box.maxLng },
    }),
  ]);
  const nearby = candidates
    .filter((driver) => !busy.has(driver._id.toString()))
    .map((driver) => {
      const exactDistance = haversineKm(driver.currentLat, driver.currentLng, pickup.lat, pickup.lng);
      return { driver, exactDistance, distanceToPickupKm: round(exactDistance, 1) };
    })
    .filter((entry) => entry.exactDistance <= radius);
  const rates = require('./driverRates');
  return Promise.all(rideEstimates.map(async (ride) => {
    const quotes = await Promise.all(
      nearby
        .filter((entry) => entry.driver.vehicleType === ride.vehicleType && alongTheWay(entry.driver, ride, entry.distanceToPickupKm))
        .map((entry) => rates.fareFor(entry.driver, ride))
    );
    const ordered = quotes.sort((a, b) => a - b);
    const middle = Math.floor(ordered.length / 2);
    const median = ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
    return {
      vehicleType: ride.vehicleType,
      count: quotes.length,
      ...(quotes.length
        ? {
            min: ordered[0],
            max: ordered[ordered.length - 1],
            recommended: Math.round(median / 5) * 5,
          }
        : {}),
    };
  }));
}

async function marketRateSummary(ride, radiusKm = 5) {
  const entries = await findEligibleDrivers(ride, { radiusKm });
  if (!entries.length) return null;
  const ordered = entries.map((entry) => entry.rateFare).sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  const median = ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
  return {
    min: ordered[0],
    max: ordered[ordered.length - 1],
    count: ordered.length,
    recommended: Math.round(median / 5) * 5,
  };
}

/** Card shown on the driver's incoming-ride alert. */
function alertPayload(ride, rider, distanceToPickupKm) {
  return {
    rideId: ride._id.toString(),
    vehicleType: ride.vehicleType,
    pickup: ride.pickupLandmark,
    drop: ride.dropLandmark,
    viaStops: ride.viaStops || [],
    landmarkNote: ride.landmarkNote,
    hasExactPickup: !!ride.pickupGps,
    distanceKm: ride.distanceKm,
    offeredFare: ride.offeredFare,
    recommendedFare: ride.recommendedFare,
    paymentMode: ride.paymentMode,
    isNightSurge: ride.isNightSurge,
    distanceToPickupKm,
    riderName: rider?.name || 'Rider',
    riderRating: rider?.rating ?? 5,
    riderVip: !!rider?.vipUntil && new Date(rider.vipUntil).getTime() > Date.now(),
    alertExpiresAt: new Date(Date.now() + config.driverAlertSec * 1000).toISOString(),
    longTrip: isLongTrip(ride),
    fuelBonus: ride.fuelBonus || 0,
    searchExpiresAt: ride.searchExpiresAt,
    serviceType: ride.serviceType || 'RIDE',
    tripType: ride.tripType || 'CITY',
    outstation: ride.tripType === 'OUTSTATION' ? ride.outstation : null,
    // Receiver phone is shared only with the driver who gets the job.
    parcel: ride.parcel && ride.parcel.itemType ? { itemType: ride.parcel.itemType, description: ride.parcel.description } : null,
    scheduledAt: ride.scheduledAt || null,
  };
}

/** Socket.IO alert + high-priority FCM push to one driver. */
async function alertDriver(driver, ride, rider, distanceToPickupKm, extra = null) {
  markAlerted(ride._id, driver._id);
  const myRateFare = await require('./driverRates').counterFor(driver, ride).catch(() => null);
  const payload = { ...alertPayload(ride, rider, distanceToPickupKm), myRateFare, ...(extra || {}) };
  emitToUser(driver._id, 'incoming_ride_alert', payload);
  sendPush(driver, { data: rideAlertData(payload), dataOnly: true, ttlSec: config.driverAlertSec });
  return payload;
}

/**
 * Alert every eligible driver who has not yet been notified for this ride.
 * @returns number of newly alerted drivers
 */
/**
 * Move to the next wave only when its scheduled start time arrives.
 * Entering the fuel-bonus wave adds the bonus to the offer once.
 * Returns true when the wave changed.
 */
async function advanceWave(ride, rider) {
  if (ride.status !== 'BIDDING') return false;
  const now = Date.now();
  const start = new Date(ride.dispatchedAt || ride.createdAt || now).getTime();
  const elapsed = (now - start) / 1000;
  let target = ride.wave || 0;
  while (target < LAST_WAVE && elapsed >= WAVES[target + 1].fromSec) target++;
  if (target === (ride.wave || 0)) return false;

  let bonus = 0;
  if (!ride.fuelBonus) for (let i = (ride.wave || 0) + 1; i <= target; i++) bonus += WAVES[i].fuelBonus || 0;
  const update = { $set: { wave: target } };
  if (bonus) {
    update.$set.fuelBonus = bonus;
    update.$inc = { offeredFare: bonus };
    if (ride.promoPercent) {
      update.$set.memberPromoFare = ride.offeredFare + bonus;
      update.$set.standardMeterFare = promotions.standardMeterFare(ride.offeredFare + bonus, ride.promoPercent);
    }
  }
  const saved = await Ride.findOneAndUpdate({ _id: ride._id, status: 'BIDDING', wave: ride.wave || 0 }, update, { new: true });
  if (!saved) return false;
  ride.wave = saved.wave;
  ride.fuelBonus = saved.fuelBonus;
  ride.offeredFare = saved.offeredFare;
  ride.memberPromoFare = saved.memberPromoFare;
  ride.standardMeterFare = saved.standardMeterFare;
  const info = {
    rideId: ride._id.toString(),
    wave: saved.wave,
    radiusKm: searchRadiusKm(saved),
    fuelBonus: saved.fuelBonus || 0,
    offeredFare: saved.offeredFare,
  };
  emitToUser(ride.riderId, 'search_wave', info);
  if (bonus) {
    for (const id of ride.notifiedDriverIds || []) {
      emitToUser(id, 'ride_updated', { rideId: info.rideId, offeredFare: saved.offeredFare, searchExpiresAt: saved.searchExpiresAt, fuelBonus: info.fuelBonus });
    }
  }
  return true;
}

async function dispatchRide(ride, rider) {
  await advanceWave(ride, rider);
  let eligible = await findEligibleDrivers(ride);
  const already = new Set((ride.notifiedDriverIds || []).map(String));
  const fresh = eligible.filter((e) => !already.has(e.driver._id.toString()));
  const fav = (d) => (ride.favoriteDriverId && d._id.equals(ride.favoriteDriverId) ? { favorite: true } : null);
  await Promise.all(fresh.map(({ driver, distanceToPickupKm }) => alertDriver(driver, ride, rider, distanceToPickupKm, fav(driver))));

  // Drivers who saw it earlier but let it time out get it again (until someone takes the ride).
  // Not those waiting on their own counter offer, and not those who tapped "skip".
  const now = Date.now();
  const waiting = new Set(
    (ride.bids || []).filter((b) => b.status === 'PENDING' && (!b.expiresAt || new Date(b.expiresAt).getTime() > now)).map((b) => String(b.driverId))
  );
  for (const { driver, distanceToPickupKm } of eligible) {
    const id = driver._id.toString();
    if (!already.has(id) || waiting.has(id)) continue;
    const last = lastAlert.get(ride._id.toString() + ':' + id) || 0;
    if (now - last >= config.realertSec * 1000) await alertDriver(driver, ride, rider, distanceToPickupKm, { again: true, ...(fav(driver) || {}) });
  }
  if (fresh.length) {
    await Ride.updateOne(
      { _id: ride._id },
      { $addToSet: { notifiedDriverIds: { $each: fresh.map((e) => e.driver._id) } } }
    );
    fresh.forEach((e) => ride.notifiedDriverIds.push(e.driver._id));
  }
  return fresh.length;
}

/** Open BIDDING requests a driver could still respond to (used on going online / app resume). */
async function openRidesForDriver(driver) {
  if (driver.role !== 'DRIVER' || !driver.isOnline || !driver.hasActivePass() || !driver.isVerified) return [];
  if ((await busyDriverIds()).has(driver._id.toString())) return [];
  const rides = await Ride.find({
    status: 'BIDDING',
    ...(PARCEL_VEHICLES.includes(driver.vehicleType)
      ? { $or: [{ vehicleType: driver.vehicleType }, { serviceType: 'PARCEL', vehicleType: 'BIKE' }] }
      : { vehicleType: driver.vehicleType }),
    searchExpiresAt: { $gt: new Date() },
    declinedByDriverIds: { $ne: driver._id },
  })
    .sort({ createdAt: -1 })
    .limit(20)
    .populate('riderId', 'name rating vipUntil');

  const out = [];
  for (const ride of rides) {
    const eligible = await findEligibleDrivers(ride);
    const me = eligible.find((e) => e.driver._id.equals(driver._id));
    if (!me) continue;
    out.push({ ride, rider: ride.riderId, distanceToPickupKm: me.distanceToPickupKm });
  }
  // VIP riders (rewarded for referring friends) are shown first.
  const vip = (o) => (o.rider?.vipUntil && new Date(o.rider.vipUntil).getTime() > Date.now() ? 1 : 0);
  return out.sort((a, b) => vip(b) - vip(a));
}

module.exports = { searchRadiusKm, advanceWave, isLongTrip, markAlerted, alongTheWay, findEligibleDrivers, estimateDriverRates, marketRateSummary, dispatchRide, alertDriver, alertPayload, openRidesForDriver, busyDriverIds };
