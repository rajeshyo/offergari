/**
 * Ride lifecycle state machine. Used by the Socket.IO handlers and the REST API.
 *
 *   BIDDING ──accept──▶ ACCEPTED ──arrived──▶ ARRIVED ──PIN──▶ IN_PROGRESS ──▶ COMPLETED
 *      │                    │                    │
 *      └──── cancel / search timeout ────────────┴──────────▶ CANCELLED
 *
 * Every state change uses a conditional findOneAndUpdate on the current status,
 * so two drivers racing to accept the same ride can never both win.
 */
const crypto = require('crypto');
const config = require('../config');
const { User, Ride } = require('../models');
const { HttpError } = require('../utils/errors');
const { calculateFare, roadDistanceKm, routeDistanceKm, minAllowedOffer } = require('../utils/pricing');
const { haversineKm, round } = require('../utils/geo');
const { emitToUser } = require('../sockets/io');
const { sendPush } = require('./notify');
const dispatch = require('./dispatch');
const history = require('./rideHistory');
const tripLog = require('./tripLog');
const promotions = require('./promotions');

/** Pick the push text in the user's app language. */
const say = (user, en, bn) => (user?.lang === 'bn' ? bn : en);

const ACTIVE = Ride.ACTIVE_STATUSES;
const DRIVER_PUBLIC = 'name phone rating totalRides vehicleType vehicleNumber upiId photoUrl currentLat currentLng';
const RIDER_PUBLIC = 'name phone rating totalRides photoUrl';

const stops = require('./stops');
const referrals = require('./referrals');
const outstation = require('./outstation');
const { OUTSTATION_TYPES } = require('../utils/pricing');
const randomPin = () => crypto.randomInt(1000, 10000);

/** Rider GPS is only useful to the driver when the rider is actually at / near the pickup. */
const GPS_MAX_FROM_PICKUP_KM = 1.5;
function gpsNear(pickup, lat, lng, accuracy) {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) return null;
  if (haversineKm(la, ln, pickup.lat, pickup.lng) > GPS_MAX_FROM_PICKUP_KM) return null;
  const acc = Number(accuracy);
  return { lat: la, lng: ln, accuracy: Number.isFinite(acc) ? Math.round(acc) : null, at: new Date() };
}
const idStr = (v) => (v && v._id ? v._id.toString() : v ? v.toString() : null);

/* ------------------------------------------------------------------ */
/*  Client payload shapes                                             */
/* ------------------------------------------------------------------ */

const WAIT_RULES = { freeMin: config.waitFreeMinutes, perMin: config.waitFeePerMinute, maxMin: config.waitMaxMinutes, noShowFee: config.lateCancelPenalty };

/** Paid waiting minutes and fee for a driver who waited from arrivedAt until `until`. */
function waitingCharge(arrivedAt, until = new Date()) {
  if (!arrivedAt) return { minutes: 0, fee: 0 };
  const waited = Math.floor((until - new Date(arrivedAt)) / 60000);
  const paid = Math.max(0, Math.min(waited, config.waitMaxMinutes) - config.waitFreeMinutes);
  return { minutes: paid, fee: paid * config.waitFeePerMinute };
}

function driverCard(d, ride) {
  if (!d) return null;
  const card = {
    _id: d._id,
    name: d.name,
    phone: d.phone,
    rating: round(d.rating ?? 5, 1),
    totalRides: d.totalRides,
    vehicleType: d.vehicleType,
    vehicleNumber: d.vehicleNumber,
    upiId: d.upiId,
    photoUrl: d.photoUrl,
    currentLat: d.currentLat,
    currentLng: d.currentLng,
  };
  if (ride && d.currentLat != null) {
    card.distanceToPickupKm = round(
      haversineKm(d.currentLat, d.currentLng, ride.pickupLandmark.lat, ride.pickupLandmark.lng),
      1
    );
  }
  return card;
}

const riderCard = (r) =>
  r ? { _id: r._id, name: r.name, phone: r.phone, rating: round(r.rating ?? 5, 1), photoUrl: r.photoUrl } : null;

const baseRide = (ride) => ({
  _id: ride._id,
  status: ride.status,
  vehicleType: ride.vehicleType,
  pickupLandmark: ride.pickupLandmark,
  dropLandmark: ride.dropLandmark,
  viaStops: ride.viaStops || [],
  landmarkNote: ride.landmarkNote,
  pickupGps: ride.pickupGps || null,
  riderLive: ride.riderLive || null,
  distanceKm: ride.distanceKm,
  recommendedFare: ride.recommendedFare,
  offeredFare: ride.offeredFare,
  standardMeterFare: ride.standardMeterFare,
  memberPromoFare: ride.memberPromoFare,
  promoCode: ride.promoCode,
  promoPercent: ride.promoPercent,
  promoExpiresAt: ride.promoExpiresAt,
  finalAgreedFare: ride.finalAgreedFare,
  paymentMode: ride.paymentMode,
  isNightSurge: ride.isNightSurge,
  searchExpiresAt: ride.searchExpiresAt,
  searchRadiusKm: ride.status === 'BIDDING' ? dispatch.searchRadiusKm(ride) : null,
  wave: ride.wave || 0,
  fuelBonus: ride.fuelBonus || 0,
  favoriteFirst: false,
  favoriteUntil: null,
  acceptedAt: ride.acceptedAt,
  arrivedAt: ride.arrivedAt,
  startedAt: ride.startedAt,
  completedAt: ride.completedAt,
  cancelledBy: ride.cancelledBy,
  cancelReason: ride.cancelReason,
  penaltyApplied: ride.penaltyApplied,
  noShow: !!ride.noShow,
  waitingMinutes: ride.waitingMinutes || 0,
  waitingFee: ride.waitingFee || 0,
  waitRules: WAIT_RULES,
  riderRating: ride.riderRating,
  createdAt: ride.createdAt,
  serviceType: ride.serviceType || 'RIDE',
  tripType: ride.tripType || 'CITY',
  outstation: ride.outstation?.roundTrip !== undefined ? ride.outstation : null,
  parcel: ride.parcel && ride.parcel.itemType ? ride.parcel : null,
  scheduledAt: ride.scheduledAt || null,
  dispatchedAt: ride.dispatchedAt || null,
});

/** Rider view: includes the start PIN and the assigned driver. */
async function riderView(ride) {
  const withPin = ride.startPin !== undefined ? ride : await Ride.findById(ride._id).select('+startPin');
  const driver = ride.driverId ? await User.findById(idStr(ride.driverId)).select(DRIVER_PUBLIC) : null;
  return { ...baseRide(ride), startPin: withPin?.startPin ?? null, driver: driverCard(driver, ride) };
}

/** Driver view: never includes the start PIN. */
async function driverView(ride) {
  const rider = await User.findById(idStr(ride.riderId)).select(RIDER_PUBLIC);
  const driver = ride.driverId ? await User.findById(idStr(ride.driverId)).select(DRIVER_PUBLIC) : null;
  return { ...baseRide(ride), rider: riderCard(rider), driver: driverCard(driver, ride) };
}

/** Push both parties their own view of the ride. */
async function broadcastStatus(ride, event = 'ride_status') {
  emitToUser(ride.riderId, event, await riderView(ride));
  if (ride.driverId) emitToUser(ride.driverId, event, await driverView(ride));
}

/* ------------------------------------------------------------------ */
/*  Guards                                                            */
/* ------------------------------------------------------------------ */

async function activeRideFor(user) {
  const field = user.role === 'DRIVER' ? 'driverId' : 'riderId';
  const statuses = user.role === 'DRIVER' ? ACTIVE : ['BIDDING', ...ACTIVE];
  return Ride.findOne({ [field]: user._id, status: { $in: statuses } }).sort({ createdAt: -1 });
}

function assertRole(user, role) {
  if (user.role !== role) throw new HttpError(403, `Only a ${role.toLowerCase()} can do this`);
}

async function loadRide(rideId) {
  const ride = await Ride.findById(rideId);
  if (!ride) throw new HttpError(404, 'Ride not found');
  return ride;
}

function assertDriverCanWork(driver) {
  if (!driver.isVerified) throw new HttpError(403, 'Your account is awaiting admin verification', 'NOT_VERIFIED');
  if (!driver.hasActivePass()) throw new HttpError(402, 'Your subscription pass has expired', 'PASS_EXPIRED');
}

/* ------------------------------------------------------------------ */
/*  Rider: create a ride request                                      */
/* ------------------------------------------------------------------ */

const SCHEDULE_MIN_LEAD_MIN = 20;
const SCHEDULE_MAX_DAYS = 7;
const SCHEDULE_MAX_UPCOMING = 3;
const SCHEDULE_DISPATCH_LEAD_MIN = 10;
const SCHEDULED_SEARCH_SEC = 600;
const PARCEL_ITEMS = ['DOCUMENTS', 'FOOD', 'CLOTHES', 'ELECTRONICS', 'MEDICINE', 'OTHER'];

function parseSchedule(value, now) {
  if (value == null || value === '') return null;
  const at = new Date(value);
  if (Number.isNaN(at.getTime())) throw new HttpError(400, 'Invalid schedule time');
  if (at.getTime() < now.getTime() + SCHEDULE_MIN_LEAD_MIN * 60 * 1000) {
    throw new HttpError(400, `Schedule at least ${SCHEDULE_MIN_LEAD_MIN} minutes ahead`, 'SCHEDULE_TOO_SOON');
  }
  if (at.getTime() > now.getTime() + SCHEDULE_MAX_DAYS * 86400 * 1000) {
    throw new HttpError(400, `You can schedule up to ${SCHEDULE_MAX_DAYS} days ahead`, 'SCHEDULE_TOO_FAR');
  }
  return at;
}

function parseParcel(p) {
  const parcel = p || {};
  const itemType = PARCEL_ITEMS.includes(parcel.itemType) ? parcel.itemType : 'OTHER';
  const receiverName = String(parcel.receiverName || '').trim().slice(0, 60);
  const receiverPhone = String(parcel.receiverPhone || '').replace(/\D/g, '').slice(-10);
  if (receiverName.length < 2) throw new HttpError(400, 'Receiver name is required', 'PARCEL_RECEIVER');
  if (!/^[6-9]\d{9}$/.test(receiverPhone)) throw new HttpError(400, 'Enter a valid 10-digit receiver phone', 'PARCEL_RECEIVER');
  return { itemType, description: String(parcel.description || '').trim().slice(0, 120), receiverName, receiverPhone };
}

async function createRide(rider, input) {
  assertRole(rider, 'RIDER');
  if (rider.pendingPenalty > 0) {
    throw new HttpError(
      402,
      `Pay the ₹${rider.pendingPenalty} late-cancellation fee to unlock bookings`,
      'PENALTY_PENDING'
    );
  }
  const now = new Date();
  const scheduledAt = parseSchedule(input?.scheduledAt, now);
  if (scheduledAt) {
    const upcoming = await Ride.countDocuments({ riderId: rider._id, status: 'SCHEDULED' });
    if (upcoming >= SCHEDULE_MAX_UPCOMING) {
      throw new HttpError(409, `You can have at most ${SCHEDULE_MAX_UPCOMING} scheduled rides`, 'SCHEDULE_LIMIT');
    }
  } else if (await activeRideFor(rider)) {
    throw new HttpError(409, 'You already have a ride in progress', 'ACTIVE_RIDE');
  }
  const serviceType = input?.serviceType === 'PARCEL' ? 'PARCEL' : 'RIDE';
  const parcel = serviceType === 'PARCEL' ? parseParcel(input?.parcel) : undefined;

  const { pickupLandmarkId, dropLandmarkId, offeredFare, paymentMode = 'CASH', landmarkNote = '' } =
    input || {};
  const { pickupLat, pickupLng, pickupAccuracy } = input || {};
  if (!(pickupLandmarkId || input?.pickupPoint) || !(dropLandmarkId || input?.dropPoint)) {
    throw new HttpError(400, 'Pickup and drop are required');
  }
  const isOutstation = serviceType === 'RIDE' && input?.tripType === 'OUTSTATION';
  let pickup;
  let drop;
  let trip = null;
  if (isOutstation) {
    if (!OUTSTATION_TYPES.includes(input?.vehicleType)) {
      throw new HttpError(400, 'Outstation trips are by Cab Non AC, Cab AC or Cab XL', 'BAD_VEHICLE');
    }
    trip = await outstation.quote(
      { pickupId: pickupLandmarkId, pickupPoint: input?.pickupPoint, dropId: dropLandmarkId, dropPoint: input?.dropPoint, roundTrip: input?.roundTrip, returnAt: input?.returnAt },
      scheduledAt || now
    );
    ({ pickup, drop } = trip);
  } else {
    // Each stop is a saved place (id) or an exact map pin ({lat, lng}).
    [pickup, drop] = await Promise.all([
      stops.resolveStop({ id: pickupLandmarkId, point: input?.pickupPoint }, 'pickup'),
      stops.resolveStop({ id: dropLandmarkId, point: input?.dropPoint }, 'drop'),
    ]);
  }
  if (haversineKm(pickup.lat, pickup.lng, drop.lat, drop.lng) < 0.05) {
    throw new HttpError(400, 'Pickup and drop must differ');
  }
  // Stops in between (city trips only)
  const via = isOutstation ? [] : await stops.resolveVia(input?.stops, config.maxStops);

  // Parcels go by bike only.
  const vehicleType = serviceType === 'PARCEL' ? 'BIKE' : input?.vehicleType;
  const distanceKm = trip ? trip.distanceKm : routeDistanceKm([pickup, ...via, drop]);
  let fare;
  try {
    fare = trip ? trip.estimates.find((e) => e.vehicleType === vehicleType) : calculateFare(vehicleType, distanceKm, scheduledAt || now);
  } catch {
    fare = null;
  }
  if (!fare) throw new HttpError(400, 'Choose a vehicle type', 'BAD_VEHICLE');
  const market = await dispatch.marketRateSummary({
    vehicleType,
    serviceType,
    tripType: trip ? 'OUTSTATION' : 'CITY',
    pickupLandmark: pickup,
    dropLandmark: drop,
    viaStops: via,
    distanceKm,
    isNightSurge: fare.isNightSurge,
    declinedByDriverIds: [],
  });
  if (market) {
    fare.recommendedFare = Math.max(fare.recommendedFare, market.recommended);
    fare.minOffer = minAllowedOffer(fare.recommendedFare);
  }
  const offer = Math.round(Number(offeredFare ?? fare.recommendedFare));
  if (!Number.isFinite(offer)) throw new HttpError(400, 'Invalid fare');
  if (offer < fare.minOffer) {
    throw new HttpError(400, `Minimum offer for this trip is ₹${fare.minOffer}`, 'BELOW_FLOOR');
  }
  if (!['CASH', 'UPI'].includes(paymentMode)) throw new HttpError(400, 'Invalid payment mode');

  const ride = await Ride.create({
    riderId: rider._id,
    vehicleType,
    pickupLandmark: pickup,
    dropLandmark: drop,
    viaStops: via.length ? via : undefined,
    landmarkNote: String(landmarkNote).slice(0, 120),
    pickupGps: scheduledAt ? undefined : gpsNear(pickup, pickupLat, pickupLng, pickupAccuracy),
    serviceType,
    parcel,
    tripType: trip ? 'OUTSTATION' : 'CITY',
    outstation: trip ? { roundTrip: trip.roundTrip, returnAt: trip.returnAt || undefined, nights: trip.nights } : undefined,
    scheduledAt: scheduledAt || undefined,
    distanceKm,
    recommendedFare: fare.recommendedFare,
    offeredFare: offer,
    paymentMode,
    isNightSurge: fare.isNightSurge,
    status: scheduledAt ? 'SCHEDULED' : 'BIDDING',
    searchExpiresAt: scheduledAt ? undefined : new Date(now.getTime() + config.searchWindowSec * 1000),
  });

  await promotions.attachToRide(rider._id, rider.totalRides || 0, ride);
  if (scheduledAt) return { ride: await riderView(ride), driversAlerted: 0, scheduled: true };
  await markFavoriteDriver(ride, rider);
  const driversAlerted = await dispatch.dispatchRide(ride, rider);
  return { ride: await riderView(ride), driversAlerted };
}

/**
 * Mark a saved driver on the request without bypassing the active dispatch wave or ranking.
 */
async function markFavoriteDriver(ride, rider) {
  if (!rider?.favoriteDriverId) return;
  const all = await dispatch.findEligibleDrivers(ride);
  if (!all.some((e) => e.driver._id.equals(rider.favoriteDriverId))) return;
  ride.favoriteDriverId = rider.favoriteDriverId;
  await Ride.updateOne({ _id: ride._id }, { $set: { favoriteDriverId: ride.favoriteDriverId } });
}

/** Rider raises the offer (+₹10 boost) and re-alerts drivers. The 5-minute search limit stays. */
async function boostRide(rider, { rideId, amount = 10 }) {
  assertRole(rider, 'RIDER');
  const inc = Math.max(5, Math.min(100, Math.round(Number(amount) || 10)));
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, riderId: rider._id, status: 'BIDDING' },
    {
      $inc: { offeredFare: inc },
    },
    { new: true }
  );
  if (!ride) throw new HttpError(409, 'This ride is no longer searching');
  if (ride.promoPercent) {
    ride.memberPromoFare = ride.offeredFare;
    ride.standardMeterFare = promotions.standardMeterFare(ride.offeredFare, ride.promoPercent);
    await Ride.updateOne(
      { _id: ride._id, offeredFare: ride.offeredFare },
      { $set: { memberPromoFare: ride.memberPromoFare, standardMeterFare: ride.standardMeterFare } }
    );
  }

  // Tell already-alerted drivers the new price, then alert any newly eligible drivers.
  for (const id of ride.notifiedDriverIds) {
    emitToUser(id, 'ride_updated', {
      rideId: ride._id.toString(),
      offeredFare: ride.offeredFare,
      searchExpiresAt: ride.searchExpiresAt,
    });
  }
  const driversAlerted = await dispatch.dispatchRide(ride, rider);
  return { ride: await riderView(ride), driversAlerted };
}

/* ------------------------------------------------------------------ */
/*  Driver: counter bid / accept offer                                */
/* ------------------------------------------------------------------ */

async function counterBid(driver, { rideId, increment, myRate = false }) {
  assertRole(driver, 'DRIVER');
  assertDriverCanWork(driver);
  const inc = Number(increment);
  if (!myRate && ![10, 20, 30, 40, 50].includes(inc)) throw new HttpError(400, 'Counter bid must be +₹10 to +₹50');

  const ride = await loadRide(rideId);
  if (ride.status !== 'BIDDING') throw new HttpError(409, 'Ride already taken', 'RIDE_TAKEN');
  if (!ride.notifiedDriverIds.some((id) => id.equals(driver._id))) {
    throw new HttpError(403, 'This ride was not offered to you');
  }
  if (await activeRideFor(driver)) throw new HttpError(409, 'Finish your current trip first');

  let amount = ride.offeredFare + inc;
  if (myRate) {
    // 1-tap "counter with my rate": the price comes from the driver's own rate card (server-side).
    amount = await require('./driverRates').counterFor(driver, ride);
    if (!amount) throw new HttpError(409, "Your rate is not above the rider's offer: just accept it", 'RATE_NOT_HIGHER');
  }
  const distanceToPickupKm =
    driver.currentLat != null
      ? round(haversineKm(driver.currentLat, driver.currentLng, ride.pickupLandmark.lat, ride.pickupLandmark.lng), 1)
      : null;
  const reason = distanceToPickupKm !== null && distanceToPickupKm >= 0.5
    ? 'FAR_PICKUP'
    : myRate && driver.myRate?.mode === 'PEAK'
      ? 'PEAK_TRAFFIC'
      : ride.isNightSurge
        ? 'NIGHT_SURGE'
        : 'DRIVER_RATE';
  const expiresAt = new Date(Date.now() + config.counterBidSec * 1000);

  // Replace any previous bid from this driver.
  await Ride.updateOne({ _id: ride._id, status: 'BIDDING' }, { $pull: { bids: { driverId: driver._id } } });
  const updated = await Ride.findOneAndUpdate(
    { _id: ride._id, status: 'BIDDING' },
    { $push: { bids: { driverId: driver._id, amount, distanceToPickupKm, reason, expiresAt, status: 'PENDING' } } },
    { new: true }
  );
  if (!updated) throw new HttpError(409, 'Ride already taken', 'RIDE_TAKEN');

  const bid = {
    rideId: ride._id.toString(),
    driverId: driver._id.toString(),
    driver: driverCard(driver, ride),
    amount,
    distanceToPickupKm,
    reason,
    expiresAt: expiresAt.toISOString(),
  };
  emitToUser(ride.riderId, 'rider_receive_counter', bid);
  User.findById(ride.riderId)
    .select('fcmToken lang')
    .then((rider) =>
      sendPush(rider, {
        title: say(rider, `New offer: ₹${amount}`, `নতুন অফার: ₹${amount}`),
        body: say(
          rider,
          `${driver.name} (${driver.vehicleNumber}) wants to take your ride. Open the app to accept.`,
          `${driver.name} (${driver.vehicleNumber}) আপনার রাইড নিতে চায়। অ্যাপ খুলে গ্রহণ করুন।`
        ),
        data: { type: 'NEW_OFFER', rideId: ride._id.toString() },
        tag: `offer-${ride._id}`,
        ttlSec: config.counterBidSec,
      })
    )
    .catch(() => null);
  return { bid };
}

/**
 * Lock a ride to a driver.
 *  - Rider accepting a driver's counter bid: { rideId, driverId }
 *  - Driver accepting the rider's offered fare: { rideId }
 */
async function acceptRide(actor, { rideId, driverId }) {
  const ride = await loadRide(rideId);
  if (ride.status !== 'BIDDING') throw new HttpError(409, 'Ride already taken', 'RIDE_TAKEN');

  let driver;
  let fare;
  if (actor.role === 'RIDER') {
    if (!ride.riderId.equals(actor._id)) throw new HttpError(403, 'Not your ride');
    const bid = ride.bids.find((b) => b.driverId.toString() === String(driverId) && b.status === 'PENDING');
    if (!bid) throw new HttpError(404, 'Offer not found');
    if (bid.expiresAt && bid.expiresAt.getTime() < Date.now()) throw new HttpError(410, 'This offer has expired');
    driver = await User.findById(bid.driverId);
    fare = bid.amount;
  } else if (actor.role === 'DRIVER') {
    driver = actor;
    if (!ride.notifiedDriverIds.some((id) => id.equals(driver._id))) {
      throw new HttpError(403, 'This ride was not offered to you');
    }
    fare = ride.offeredFare;
  } else {
    throw new HttpError(403, 'Not allowed');
  }

  if (!driver || driver.isBlocked || !driver.isOnline) throw new HttpError(409, 'Driver is no longer available');
  assertDriverCanWork(driver);
  if (await activeRideFor(driver)) throw new HttpError(409, 'Driver is on another trip');

  const now = new Date();
  const confirmed = await Ride.findOneAndUpdate(
    { _id: ride._id, status: 'BIDDING' },
    {
      $set: {
        status: 'ACCEPTED',
        driverId: driver._id,
        finalAgreedFare: fare,
        ...(ride.promoPercent
          ? {
              memberPromoFare: fare,
              standardMeterFare: promotions.standardMeterFare(fare, ride.promoPercent),
            }
          : {}),
        startPin: randomPin(),
        acceptedAt: now,
        'bids.$[mine].status': 'ACCEPTED',
      },
    },
    { new: true, arrayFilters: [{ 'mine.driverId': driver._id }] }
  ).select('+startPin');
  if (!confirmed) throw new HttpError(409, 'Ride already taken', 'RIDE_TAKEN');

  // Everyone else's card disappears.
  for (const id of confirmed.notifiedDriverIds) {
    if (!id.equals(driver._id)) emitToUser(id, 'ride_taken', { rideId: confirmed._id.toString() });
  }
  await broadcastStatus(confirmed, 'ride_confirmed');

  const rider = await User.findById(confirmed.riderId);
  sendPush(rider, {
    title: say(rider, 'Driver confirmed', 'ড্রাইভার কনফার্মড'),
    body: say(
      rider,
      `${driver.name} (${driver.vehicleNumber}) is coming. Fare ₹${fare}`,
      `${driver.name} (${driver.vehicleNumber}) আসছেন। ভাড়া ₹${fare}`
    ),
    data: { type: 'RIDE_CONFIRMED', rideId: confirmed._id.toString() },
    tag: `offer-${confirmed._id}`, // replaces any "new offer" notification
  });
  if (actor.role === 'RIDER') {
    sendPush(driver, {
      title: 'Ride confirmed • রাইড কনফার্মড',
      body: `Go to ${confirmed.pickupLandmark.name}. Fare ₹${fare}`,
      data: { type: 'RIDE_CONFIRMED', rideId: confirmed._id.toString() },
      urgent: true,
    });
  }
  return {
    ride: actor.role === 'RIDER' ? await riderView(confirmed) : await driverView(confirmed),
  };
}

/** Rider declines one driver's counter offer. */
async function declineBid(rider, { rideId, driverId }) {
  assertRole(rider, 'RIDER');
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, riderId: rider._id, status: 'BIDDING' },
    { $set: { 'bids.$[b].status': 'DECLINED' } },
    { new: true, arrayFilters: [{ 'b.driverId': driverId, 'b.status': 'PENDING' }] }
  );
  if (!ride) throw new HttpError(409, 'This ride is no longer searching');
  const bid = ride.bids.find((b) => String(b.driverId) === String(driverId) && b.status === 'DECLINED');
  const declinedAmount = bid ? bid.amount : null;
  emitToUser(driverId, 'bid_declined', {
    rideId: ride._id.toString(),
    declinedAmount,
    offeredFare: ride.offeredFare,
    alertExpiresAt: new Date(Date.now() + config.driverAlertSec * 1000).toISOString(),
  });
  // Show the request to that driver again: "rider said no to ₹X, make a better price or accept ₹Y".
  const driver = await User.findById(driverId);
  if (driver && driver.isOnline && !driver.isBlocked && !(await activeRideFor(driver))) {
    const d =
      driver.currentLat != null
        ? round(haversineKm(driver.currentLat, driver.currentLng, ride.pickupLandmark.lat, ride.pickupLandmark.lng), 1)
        : null;
    await dispatch.alertDriver(driver, ride, rider, d, { declinedAmount, again: true }).catch(() => null);
  }
  return { ok: true };
}

/** Driver swipes away an incoming request: never alert them for it again. */
async function ignoreRide(driver, { rideId }) {
  assertRole(driver, 'DRIVER');
  await Ride.updateOne({ _id: rideId }, { $addToSet: { declinedByDriverIds: driver._id } });
  return { ok: true };
}

/* ------------------------------------------------------------------ */
/*  Trip progress                                                     */
/* ------------------------------------------------------------------ */

async function markArrived(driver, { rideId }) {
  assertRole(driver, 'DRIVER');
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, driverId: driver._id, status: 'ACCEPTED' },
    { $set: { status: 'ARRIVED', arrivedAt: new Date() } },
    { new: true }
  );
  if (!ride) throw new HttpError(409, 'Cannot mark arrived now');
  await broadcastStatus(ride);
  const rider = await User.findById(ride.riderId);
  sendPush(rider, {
    title: say(rider, '🚖 Your driver has arrived', '🚖 আপনার ড্রাইভার পৌঁছে গেছেন'),
    body: say(
      rider,
      `${driver.name} (${driver.vehicleNumber}) is waiting at ${ride.pickupLandmark.name}. Share your PIN to start.`,
      `${driver.name} (${driver.vehicleNumber}) ${ride.pickupLandmark.bnName || ride.pickupLandmark.name}${ride.pickupLandmark.pin ? "" : "-এ"} অপেক্ষা করছেন। শুরু করতে PIN বলুন।`
    ),
    data: { type: 'DRIVER_ARRIVED', rideId: ride._id.toString() },
    urgent: true,
  });
  return { ride: await driverView(ride) };
}

async function startTrip(driver, { rideId, pin }) {
  assertRole(driver, 'DRIVER');
  const ride = await Ride.findOne({ _id: rideId, driverId: driver._id }).select('+startPin');
  if (!ride) throw new HttpError(404, 'Ride not found');
  if (!['ACCEPTED', 'ARRIVED'].includes(ride.status)) throw new HttpError(409, 'Trip cannot be started now');
  if (Number(pin) !== ride.startPin) throw new HttpError(400, 'Wrong PIN. Ask the rider again.', 'WRONG_PIN');

  const now = new Date();
  const wait = waitingCharge(ride.arrivedAt, now);
  const set = { status: 'IN_PROGRESS', startedAt: now, arrivedAt: ride.arrivedAt || now };
  if (wait.fee > 0) {
    Object.assign(set, {
      waitingMinutes: wait.minutes,
      waitingFee: wait.fee,
      finalAgreedFare: (ride.finalAgreedFare ?? ride.offeredFare) + wait.fee,
    });
  }
  const started = await Ride.findOneAndUpdate({ _id: ride._id, status: { $in: ['ACCEPTED', 'ARRIVED'] } }, { $set: set }, { new: true });
  if (!started) throw new HttpError(409, 'Trip cannot be started now');
  await broadcastStatus(started);
  User.findById(started.riderId)
    .select('fcmToken lang')
    .then((rider) =>
      sendPush(rider, {
        title: say(rider, 'Trip started', 'যাত্রা শুরু হয়েছে'),
        body: say(
          rider,
          `On the way to ${started.dropLandmark.name}. Have a safe ride!`,
          `${started.dropLandmark.bnName || started.dropLandmark.name}-এর পথে। নিরাপদে যাত্রা করুন!`
        ),
        data: { type: 'TRIP_STARTED', rideId: started._id.toString() },
      })
    )
    .catch(() => null);
  return { ride: await driverView(started) };
}

/** Either party may complete an in-progress trip. */
async function completeRide(actor, { rideId }) {
  const field = actor.role === 'DRIVER' ? 'driverId' : 'riderId';
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, [field]: actor._id, status: 'IN_PROGRESS' },
    { $set: { status: 'COMPLETED', completedAt: new Date() } },
    { new: true }
  );
  if (!ride) throw new HttpError(409, 'Only a trip in progress can be completed');
  await User.updateMany({ _id: { $in: [ride.riderId, ride.driverId] } }, { $inc: { totalRides: 1 } });
  try {
    await promotions.issueScratchCard(ride);
  } catch (err) {
    console.error('[promotions] scratch card creation failed:', err?.message);
  }
  await broadcastStatus(ride);
  await tripLog.record(ride);
  // Referral rewards (driver: approved + 3 trips; rider: first trip) and ride-count coupons.
  referrals.checkDriver(ride.driverId).catch(() => null);
  referrals.checkRider(ride.riderId).catch(() => null);
  User.findById(ride.riderId).select('totalRides').lean()
    .then((r) => r && require('./coupons').notifyUnlocked(ride.riderId, 'RIDES', r.totalRides || 0))
    .catch(() => null);
  if (actor.role === 'DRIVER') {
    const fare = ride.finalAgreedFare ?? ride.offeredFare;
    User.findById(ride.riderId)
      .select('fcmToken lang')
      .then((rider) =>
        sendPush(rider, {
          title: say(rider, `Trip complete • Pay ₹${fare}`, `যাত্রা শেষ • ₹${fare} দিন`),
          body: say(
            rider,
            `You reached ${ride.dropLandmark.name}. Please pay the driver and rate your ride.`,
            `আপনি ${ride.dropLandmark.bnName || ride.dropLandmark.name}-এ পৌঁছেছেন। ড্রাইভারকে ভাড়া দিন ও রেটিং দিন।`
          ),
          data: { type: 'TRIP_COMPLETED', rideId: ride._id.toString() },
          ttlSec: 3600,
        })
      )
      .catch(() => null);
  }
  history.pruneAfter(ride);
  return { ride: actor.role === 'DRIVER' ? await driverView(ride) : await riderView(ride) };
}

/**
 * Cancel a ride.
 *  - Rider, while BIDDING: free.
 *  - Rider, after a driver accepted: free within LATE_CANCEL_MINUTES, otherwise
 *    bookings lock until ₹LATE_CANCEL_PENALTY is paid to that driver's UPI and
 *    the driver confirms receipt.
 *  - Driver, before the trip starts: free (rider is notified to search again).
 */
async function cancelRide(actor, { rideId, reason = '', noShow = false }) {
  const ride = await loadRide(rideId);
  const now = new Date();
  let penalty = false;
  let isNoShow = false;

  if (actor.role === 'RIDER') {
    if (!ride.riderId.equals(actor._id)) throw new HttpError(403, 'Not your ride');
    if (!['SCHEDULED', 'BIDDING', 'ACCEPTED', 'ARRIVED'].includes(ride.status)) {
      throw new HttpError(409, 'A trip in progress cannot be cancelled');
    }
    if (ride.status !== 'BIDDING' && ride.acceptedAt) {
      penalty = now - ride.acceptedAt > config.lateCancelMinutes * 60 * 1000;
    }
  } else if (actor.role === 'DRIVER') {
    if (!ride.driverId || !ride.driverId.equals(actor._id)) throw new HttpError(403, 'Not your ride');
    if (!['ACCEPTED', 'ARRIVED'].includes(ride.status)) throw new HttpError(409, 'This trip cannot be cancelled now');
    // Passenger didn't come: after waiting the full time at pickup the driver cancels and the rider owes the fee.
    if (noShow) {
      const waitedMin = ride.arrivedAt ? (now - ride.arrivedAt) / 60000 : 0;
      if (ride.status !== 'ARRIVED' || waitedMin < config.waitMaxMinutes) {
        throw new HttpError(409, `You can mark "passenger didn't come" after waiting ${config.waitMaxMinutes} minutes at pickup`, 'WAIT_MORE');
      }
      penalty = true;
      isNoShow = true;
    }
  } else if (actor.role !== 'ADMIN') {
    throw new HttpError(403, 'Not allowed');
  }

  const prevStatus = ride.status;
  const cancelled = await Ride.findOneAndUpdate(
    { _id: ride._id, status: prevStatus },
    {
      $set: {
        status: 'CANCELLED',
        cancelledAt: now,
        cancelledBy: actor.role,
        cancelReason: isNoShow ? 'Passenger did not come' : String(reason).slice(0, 200),
        penaltyApplied: penalty,
        noShow: isNoShow,
      },
    },
    { new: true }
  );
  if (!cancelled) throw new HttpError(409, 'Ride status changed, please refresh');

  if (actor.role === 'RIDER') {
    try {
      await promotions.issueScratchCard(cancelled);
    } catch (err) {
      console.error('[promotions] scratch card creation failed:', err?.message);
    }
  }

  // A free late-cancel earned by referring friends is used up instead of the fee.
  let waiverUsed = false;
  if (penalty && !isNoShow) {
    const w = await User.updateOne({ _id: cancelled.riderId, cancelWaivers: { $gt: 0 } }, { $inc: { cancelWaivers: -1 } });
    if (w.modifiedCount) {
      waiverUsed = true;
      penalty = false;
      await Ride.updateOne({ _id: cancelled._id }, { $set: { penaltyApplied: false } });
      cancelled.penaltyApplied = false;
    }
  }
  if (penalty) {
    const driver = await User.findById(cancelled.driverId);
    await User.updateOne(
      { _id: cancelled.riderId },
      {
        $set: {
          pendingPenalty: config.lateCancelPenalty,
          penaltyDriverUpi: driver?.upiId || '',
          penaltyDriverId: cancelled.driverId,
          penaltyRideId: cancelled._id,
          penaltyPaidClaimedAt: null,
        },
      }
    );
  }

  if (prevStatus === 'SCHEDULED') {
    emitToUser(cancelled.riderId, 'ride_status', await riderView(cancelled));
  } else if (prevStatus === 'BIDDING') {
    for (const id of cancelled.notifiedDriverIds) emitToUser(id, 'ride_taken', { rideId: cancelled._id.toString() });
    emitToUser(cancelled.riderId, 'ride_status', await riderView(cancelled));
  } else {
    await broadcastStatus(cancelled);
    const otherId = actor.role === 'DRIVER' ? cancelled.riderId : cancelled.driverId;
    const other = await User.findById(otherId);
    sendPush(other, {
      title: say(other, 'Ride cancelled', 'রাইড বাতিল'),
      body:
        isNoShow
          ? say(
              other,
              `Your driver waited ${config.waitMaxMinutes} min at pickup. Pay the ₹${config.lateCancelPenalty} no-show fee to book again.`,
              `ড্রাইভার ${config.waitMaxMinutes} মিনিট অপেক্ষা করেছেন। আবার বুক করতে ₹${config.lateCancelPenalty} জরিমানা দিন।`
            )
          : actor.role === 'DRIVER'
          ? say(other, 'Your driver cancelled. Please search again.', 'আপনার ড্রাইভার বাতিল করেছেন। আবার খুঁজুন।')
          : say(
              other,
              `The rider cancelled.${penalty ? ` A ₹${config.lateCancelPenalty} fee will be paid to your UPI.` : ''}`,
              `যাত্রী বাতিল করেছেন।${penalty ? ` ₹${config.lateCancelPenalty} জরিমানা আপনার UPI-তে দেওয়া হবে।` : ''}`
            ),
      data: { type: 'RIDE_CANCELLED', rideId: cancelled._id.toString() },
    });
  }
  await tripLog.record(cancelled);
  history.pruneAfter(cancelled);
  return { ride: actor.role === 'DRIVER' ? await driverView(cancelled) : await riderView(cancelled), penalty, waiverUsed };
}

/**
 * Rider rates the driver after a completed trip (running average).
 * Tapping a different star later replaces the earlier rating instead of counting twice.
 */
async function rateDriver(rider, { rideId, rating }) {
  const r = Math.round(Number(rating));
  if (!(r >= 1 && r <= 5)) throw new HttpError(400, 'Rating must be 1-5');
  const before = await Ride.findOne({ _id: rideId, riderId: rider._id, status: 'COMPLETED' }).select('riderRating driverId');
  if (!before) throw new HttpError(409, 'Ride already rated or not completed');
  const old = before.riderRating;
  if (old === r) return { ok: true, rating: r };
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, riderId: rider._id, status: 'COMPLETED', riderRating: old === undefined ? { $exists: false } : old },
    { $set: { riderRating: r } },
    { new: true }
  );
  if (!ride) throw new HttpError(409, 'Ride status changed, please refresh');
  const driver = await User.findById(ride.driverId);
  if (driver) {
    const count = driver.ratingCount || 0;
    if (old === undefined || count === 0) {
      driver.rating = round(((driver.rating ?? 5) * count + r) / (count + 1), 2);
      driver.ratingCount = count + 1;
    } else {
      driver.rating = round(Math.min(5, Math.max(1, ((driver.rating ?? 5) * count - old + r) / count)), 2);
    }
    await driver.save();
  }
  await require('../models').RideFeedback.updateOne({ rideId: ride._id }, { $set: { rating: r } });
  return { ok: true, rating: r };
}

/* ------------------------------------------------------------------ */
/*  Background sweeper                                                */
/* ------------------------------------------------------------------ */

/** Cancel BIDDING rides whose 90s search window ran out with nobody accepted. */
/**
 * Rider shares live GPS while waiting for the driver (ACCEPTED / ARRIVED).
 * Stored on the ride and forwarded to the driver as `rider_location`.
 */
async function updateRiderLocation(rider, { rideId, lat, lng, accuracy }) {
  assertRole(rider, 'RIDER');
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) {
    throw new HttpError(400, 'Invalid location');
  }
  const acc = Number(accuracy);
  const point = { lat: la, lng: ln, accuracy: Number.isFinite(acc) ? Math.round(acc) : null, at: new Date() };
  const ride = await Ride.findOneAndUpdate(
    { _id: rideId, riderId: rider._id, status: { $in: ['ACCEPTED', 'ARRIVED'] } },
    { $set: { riderLive: point } },
    { new: true }
  );
  if (!ride) return { shared: false }; // trip started / ended: stop quietly
  if (ride.driverId) {
    const driver = await User.findById(ride.driverId).select('currentLat currentLng');
    emitToUser(ride.driverId, 'rider_location', {
      rideId: ride._id.toString(),
      ...point,
      distanceKm: driver?.currentLat != null ? round(haversineKm(driver.currentLat, driver.currentLng, la, ln), 2) : null,
    });
  }
  return { shared: true };
}

async function expireStaleSearches() {
  const stale = await Ride.find({ status: 'BIDDING', searchExpiresAt: { $lt: new Date() } }).limit(200);
  for (const ride of stale) {
    const expired = await Ride.findOneAndUpdate(
      { _id: ride._id, status: 'BIDDING' },
      { $set: { status: 'CANCELLED', cancelledBy: 'SYSTEM', cancelReason: 'NO_DRIVER', cancelledAt: new Date() } },
      { new: true }
    );
    if (!expired) continue;
    for (const id of expired.notifiedDriverIds) emitToUser(id, 'ride_taken', { rideId: expired._id.toString() });
    history.pruneAfter(expired);
    emitToUser(expired.riderId, 'ride_expired', await riderView(expired));
  }
}

/** Upcoming scheduled rides of a rider (soonest first). */
async function scheduledRidesFor(rider) {
  const items = await Ride.find({ riderId: rider._id, status: 'SCHEDULED' }).sort({ scheduledAt: 1 }).limit(10);
  return Promise.all(items.map((r) => riderView(r)));
}

/**
 * Turn scheduled rides that are due (≤10 min away) into live searches.
 * A rider who is busy on another trip or owes a penalty gets the booking cancelled with a reason.
 */
async function dispatchDueScheduled() {
  const now = new Date();
  const due = await Ride.find({
    status: 'SCHEDULED',
    scheduledAt: { $lte: new Date(now.getTime() + SCHEDULE_DISPATCH_LEAD_MIN * 60 * 1000) },
  })
    .sort({ scheduledAt: 1 })
    .limit(100);
  for (const ride of due) {
    const rider = await User.findById(ride.riderId);
    let reason = '';
    if (!rider || rider.isBlocked) reason = 'ACCOUNT_BLOCKED';
    else if (rider.pendingPenalty > 0) reason = 'PENALTY_PENDING';
    else {
      const busy = await Ride.exists({
        riderId: ride.riderId,
        _id: { $ne: ride._id },
        status: { $in: ['BIDDING', ...ACTIVE] },
      });
      if (busy) reason = 'RIDER_BUSY';
    }
    if (reason) {
      const c = await Ride.findOneAndUpdate(
        { _id: ride._id, status: 'SCHEDULED' },
        { $set: { status: 'CANCELLED', cancelledBy: 'SYSTEM', cancelReason: reason, cancelledAt: now } },
        { new: true }
      );
      if (c) {
        emitToUser(c.riderId, 'ride_status', await riderView(c));
        sendPush(rider, {
          title: 'Scheduled ride cancelled • নির্ধারিত রাইড বাতিল',
          body: reason === 'RIDER_BUSY' ? 'You were on another trip at that time.' : 'Please clear your pending dues and book again.',
          data: { type: 'RIDE_CANCELLED', rideId: c._id.toString() },
        });
      }
      continue;
    }
    const live = await Ride.findOneAndUpdate(
      { _id: ride._id, status: 'SCHEDULED' },
      { $set: { status: 'BIDDING', dispatchedAt: now, searchExpiresAt: new Date(now.getTime() + SCHEDULED_SEARCH_SEC * 1000) } },
      { new: true }
    );
    if (!live) continue;
    const alerted = await dispatch.dispatchRide(live, rider);
    emitToUser(live.riderId, 'scheduled_ride_started', { ride: await riderView(live), driversAlerted: alerted });
    sendPush(rider, {
      title: live.serviceType === 'PARCEL' ? 'Finding a parcel rider • পার্সেল' : 'Finding your scheduled ride • রাইড খোঁজা হচ্ছে',
      body: `${live.pickupLandmark.name} → ${live.dropLandmark.name}`,
      data: { type: 'SCHEDULED_STARTED', rideId: live._id.toString() },
    });
  }
}

/** Retry dispatch for live searches so drivers who come online later still see them. */
async function redispatchOpenSearches() {
  const open = await Ride.find({ status: 'BIDDING', searchExpiresAt: { $gt: new Date() } }).limit(100);
  for (const ride of open) {
    const rider = await User.findById(ride.riderId).select('name rating vipUntil');
    await dispatch.dispatchRide(ride, rider).catch(() => 0);
  }
}

module.exports = {
  scheduledRidesFor,
  dispatchDueScheduled,
  redispatchOpenSearches,
  updateRiderLocation,
  riderView,
  driverView,
  activeRideFor,
  createRide,
  boostRide,
  counterBid,
  acceptRide,
  declineBid,
  ignoreRide,
  markArrived,
  startTrip,
  completeRide,
  cancelRide,
  rateDriver,
  expireStaleSearches,
  minAllowedOffer,
};
