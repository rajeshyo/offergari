/**
 * Driver matching and ride-alert fan-out.
 *
 * Eligible driver = role DRIVER, verified, not blocked, online, same vehicle
 * type, active subscription pass, not on another active trip, and either
 *   - within DISPATCH_RADIUS_KM (Haversine) of the pickup landmark, or
 *   - for TOTO_SHARING: assigned to a route that serves both pickup & drop
 *     (falls back to the radius search when no route covers the trip).
 */
const config = require('../config');
const { User, Ride, Route } = require('../models');
const { haversineKm, boundingBox, round } = require('../utils/geo');
const { emitToUser } = require('../sockets/io');
const { sendPush } = require('./notify');
const { rideAlertData } = require('./rideAlertPush');

const ACTIVE = Ride.ACTIVE_STATUSES;

/** Set of driver ids currently on an accepted / arrived / in-progress trip. */
async function busyDriverIds() {
  const ids = await Ride.distinct('driverId', { status: { $in: ACTIVE }, driverId: { $ne: null } });
  return new Set(ids.map(String));
}

/** Route ids whose stop list includes both landmarks. */
async function routesServing(pickupId, dropId) {
  if (!pickupId || !dropId) return [];
  const routes = await Route.find({ isActive: true, orderedLandmarks: { $all: [pickupId, dropId] } }).select('_id');
  return routes.map((r) => r._id);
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
async function findEligibleDrivers(ride) {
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

  let candidates = [];
  let byRoute = false;
  if (ride.vehicleType === 'TOTO_SHARING') {
    const routeIds = await routesServing(pickup._id, ride.dropLandmark._id);
    if (routeIds.length) {
      byRoute = true;
      candidates = await User.find({ ...base, assignedRouteId: { $in: routeIds } });
    }
  }
  if (!byRoute) {
    const box = boundingBox(pickup.lat, pickup.lng, config.dispatchRadiusKm);
    candidates = await User.find({
      ...base,
      currentLat: { $gte: box.minLat, $lte: box.maxLat },
      currentLng: { $gte: box.minLng, $lte: box.maxLng },
    });
  }

  const busy = await busyDriverIds();
  return candidates
    .filter((d) => !busy.has(d._id.toString()))
    .map((d) => ({
      driver: d,
      distanceToPickupKm:
        d.currentLat != null ? round(haversineKm(d.currentLat, d.currentLng, pickup.lat, pickup.lng), 1) : null,
    }))
    .filter((x) => byRoute || (x.distanceToPickupKm != null && x.distanceToPickupKm <= config.dispatchRadiusKm))
    .filter((x) => byRoute || alongTheWay(x.driver, ride, x.distanceToPickupKm))
    .sort((a, b) => (a.distanceToPickupKm ?? 99) - (b.distanceToPickupKm ?? 99));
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
function alertDriver(driver, ride, rider, distanceToPickupKm) {
  const payload = alertPayload(ride, rider, distanceToPickupKm);
  emitToUser(driver._id, 'incoming_ride_alert', payload);
  sendPush(driver, { data: rideAlertData(payload), dataOnly: true, ttlSec: config.driverAlertSec });
  return payload;
}

/**
 * Alert every eligible driver who has not yet been notified for this ride.
 * @returns number of newly alerted drivers
 */
async function dispatchRide(ride, rider) {
  const eligible = await findEligibleDrivers(ride);
  const already = new Set((ride.notifiedDriverIds || []).map(String));
  const fresh = eligible.filter((e) => !already.has(e.driver._id.toString()));
  for (const { driver, distanceToPickupKm } of fresh) alertDriver(driver, ride, rider, distanceToPickupKm);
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

module.exports = { alongTheWay, findEligibleDrivers, dispatchRide, alertDriver, alertPayload, openRidesForDriver, busyDriverIds };
