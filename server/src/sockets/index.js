/**
 * Socket.IO gateway. Every client authenticates with its JWT
 * (`io(url, { auth: { token } })`) and joins the room `user:<id>`.
 *
 * Client -> server events (all take an ack callback: ({ ok, error, code, ...data }) ):
 *   driver_status_update  { lat, lng, isOnline }          driver goes online/offline, location ping
 *   rider_create_bid      { pickupLandmarkId, dropLandmarkId, vehicleType, offeredFare, paymentMode, landmarkNote }
 *   rider_boost           { rideId, amount? }              +₹10 boost
 *   driver_counter_bid    { rideId, increment: 10|20|30 }
 *   accept_ride           { rideId, driverId? }            rider accepts a bid / driver accepts the offer
 *   rider_decline_bid     { rideId, driverId }
 *   driver_ignore_ride    { rideId }
 *   driver_arrived        { rideId }
 *   driver_start_trip     { rideId, pin }
 *   complete_ride         { rideId }
 *   cancel_ride           { rideId, reason? }
 *   rider_location        { rideId, lat, lng, accuracy? }  rider's live GPS while waiting for pickup
 *
 * Server -> client events:
 *   incoming_ride_alert, ride_updated, ride_taken, bid_declined, rider_location   (driver)
 *   rider_receive_counter, ride_expired, driver_location               (rider)
 *   ride_confirmed, ride_status                                         (both)
 */
const { Server } = require('socket.io');
const { setIO, emitToUser } = require('./io');
const { userFromToken, SINGLE_DEVICE_ROLES } = require('../middleware/auth');
const rides = require('../services/rideService');
const dispatch = require('../services/dispatch');
const { User, Ride } = require('../models');
const passes = require('../services/passes');
const { notifyUser } = require('../services/notify');
const { haversineKm, round } = require('../utils/geo');
const { HttpError } = require('../utils/errors');

/** Wrap a handler so errors become `{ ok:false, error }` acks instead of crashing. */
const handle = (socket, event, fn) => {
  socket.on(event, async (payload, ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    try {
      // Re-load the user so blocks / pass changes take effect immediately.
      const user = await User.findById(socket.data.userId).select('+activeSessionId');
      if (!user || user.isBlocked) throw new HttpError(403, 'Account blocked');
      if (SINGLE_DEVICE_ROLES.includes(user.role) && socket.data.sid !== user.activeSessionId) {
        socket.emit('session_replaced', { message: 'You logged in on another device' });
        socket.disconnect(true);
        throw new HttpError(401, 'You have logged in on another device', 'SESSION_REPLACED');
      }
      const result = await fn(user, payload || {});
      reply({ ok: true, ...(result || {}) });
    } catch (err) {
      if (!err.status) console.error(`[socket] ${event}`, err);
      reply({ ok: false, error: err.status ? err.message : 'Server error', code: err.code });
    }
  });
};

const validCoord = (lat, lng) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Driver online toggle + live location. */
async function driverStatusUpdate(driver, { lat, lng, isOnline }) {
  if (driver.role !== 'DRIVER') throw new HttpError(403, 'Drivers only');
  const set = { locationUpdatedAt: new Date() };
  const la = Number(lat);
  const ln = Number(lng);
  if (validCoord(la, ln)) Object.assign(set, { currentLat: la, currentLng: ln });

  const goingOnline = isOnline === true && !driver.isOnline;
  if (isOnline === true) {
    if (!driver.isVerified) throw new HttpError(403, 'Awaiting admin verification', 'NOT_VERIFIED');
    // No pass running but a 4-hour shift pass is waiting: its 4 hours start now.
    const started = await passes.startShiftIfNeeded(driver);
    if (started) {
      driver.passExpiryDate = started.passExpiryDate;
      const end = started.passExpiryDate.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
      notifyUser(started, { type: 'SHIFT_STARTED', en: ['🎟️ 4-hour shift started', `Your shift pass runs until ${end}.`], bn: ['🎟️ ৪ ঘণ্টার শিফট শুরু', `আপনার শিফট পাস ${end} পর্যন্ত চলবে।`] });
    }
    if (!driver.passExpiryDate || driver.passExpiryDate.getTime() < Date.now()) {
      throw new HttpError(402, 'Subscription pass expired. Recharge to go online.', 'PASS_EXPIRED');
    }
    set.isOnline = true;
  } else if (isOnline === false) {
    if (await rides.activeRideFor(driver)) throw new HttpError(409, 'Finish your current trip before going offline');
    set.isOnline = false;
  }

  const updated = await User.findByIdAndUpdate(driver._id, { $set: set }, { new: true });

  // Forward live location to the rider of an active trip.
  if (set.currentLat != null) {
    const active = await Ride.findOne({ driverId: driver._id, status: { $in: ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'] } });
    if (active) {
      const target = active.status === 'IN_PROGRESS' ? active.dropLandmark : active.pickupLandmark;
      emitToUser(active.riderId, 'driver_location', {
        rideId: active._id.toString(),
        lat: set.currentLat,
        lng: set.currentLng,
        distanceKm: round(haversineKm(set.currentLat, set.currentLng, target.lat, target.lng), 1),
      });
    }
  }

  // Just came online: show any open nearby requests straight away.
  if (goingOnline) {
    const open = await dispatch.openRidesForDriver(updated);
    for (const { ride, rider, distanceToPickupKm } of open) {
      await Ride.updateOne({ _id: ride._id }, { $addToSet: { notifiedDriverIds: updated._id } });
      emitToUser(updated._id, 'incoming_ride_alert', dispatch.alertPayload(ride, rider, distanceToPickupKm));
    }
  }

  return { isOnline: updated.isOnline, passExpiryDate: updated.passExpiryDate };
}

function initSockets(httpServer, corsOrigin) {
  const io = new Server(httpServer, { cors: { origin: corsOrigin, credentials: true }, pingInterval: 20000 });
  setIO(io);

  io.use(async (socket, next) => {
    try {
      const user = await userFromToken(socket.handshake.auth?.token);
      socket.data.userId = user._id.toString();
      socket.data.role = user.role;
      socket.data.sid = user.$locals.sid;
      next();
    } catch (err) {
      const e = new Error(err.message || 'Unauthorized');
      e.data = { code: err.code };
      next(e);
    }
  });

  io.on('connection', (socket) => {
    socket.join(`user:${socket.data.userId}`);
    if (socket.data.role === 'ADMIN') socket.join('admins');

    handle(socket, 'driver_status_update', driverStatusUpdate);
    handle(socket, 'rider_create_bid', (u, p) => rides.createRide(u, p));
    handle(socket, 'rider_boost', (u, p) => rides.boostRide(u, p));
    handle(socket, 'driver_counter_bid', (u, p) => rides.counterBid(u, p));
    handle(socket, 'accept_ride', (u, p) => rides.acceptRide(u, p));
    handle(socket, 'rider_decline_bid', (u, p) => rides.declineBid(u, p));
    handle(socket, 'driver_ignore_ride', (u, p) => rides.ignoreRide(u, p));
    handle(socket, 'driver_arrived', (u, p) => rides.markArrived(u, p));
    handle(socket, 'driver_start_trip', (u, p) => rides.startTrip(u, p));
    handle(socket, 'complete_ride', (u, p) => rides.completeRide(u, p));
    handle(socket, 'cancel_ride', (u, p) => rides.cancelRide(u, p));
    handle(socket, 'rider_location', (u, p) => rides.updateRiderLocation(u, p));
  });

  return io;
}

module.exports = { initSockets, driverStatusUpdate };
