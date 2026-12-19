/**
 * End-to-end ride flow over real HTTP + Socket.IO against an in-memory MongoDB.
 * Run: npm test   (first run downloads a MongoDB binary for mongodb-memory-server)
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const { io: connect } = require('socket.io-client');

let mongod, server, base, Models, rides;

const api = async (method, path, body, token) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

const sock = (token) =>
  new Promise((resolve, reject) => {
    const s = connect(base, { auth: { token }, transports: ['websocket'], forceNew: true });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });

const emit = (s, ev, payload) => new Promise((resolve) => s.emit(ev, payload, resolve));
const once = (s, ev, ms = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), ms);
    s.once(ev, (d) => {
      clearTimeout(t);
      resolve(d);
    });
  });

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  Models = require('../src/models');
  await Promise.all(Object.values(Models).map((m) => m.init()));
  rides = require('../src/services/rideService');
  const { createApp, corsOrigin } = require('../src/app');
  const { initSockets } = require('../src/sockets');
  server = http.createServer(createApp());
  initSockets(server, corsOrigin);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  require('../src/sockets/io').getIO()?.close();
  server?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

test('full bidding -> PIN -> complete flow, plus late-cancel penalty', async (t) => {
  const { Landmark, User, Ride } = Models;
  const axis = await Landmark.create({ zone: 'AA-I', name: 'Axis Mall Gate 1', lat: 22.5793, lng: 88.4634 });
  const eco = await Landmark.create({ zone: 'AA-II', name: 'Eco Park Gate 1', lat: 22.603, lng: 88.4672 });

  // --- register ---
  const rider = await api('POST', '/api/auth/register', { name: 'Riya', phone: '+91 98300 00001', password: 'secret1' });
  assert.strictEqual(rider.status, 201, JSON.stringify(rider.body));
  assert.strictEqual(rider.body.user.phone, '9830000001');

  const regDriver = (phone, extra = {}) =>
    api('POST', '/api/auth/register', {
      name: 'Driver ' + phone.slice(-1),
      phone,
      password: 'secret1',
      role: 'DRIVER',
      vehicleType: 'BIKE',
      vehicleNumber: 'WB02AB000' + phone.slice(-1),
      upiId: `d${phone.slice(-1)}@okaxis`,
      ...extra,
    });
  const d1 = await regDriver('9830000002');
  const d2 = await regDriver('9830000003');
  assert.strictEqual(d1.status, 201, JSON.stringify(d1.body));
  const trialDays = (new Date(d1.body.user.passExpiryDate) - Date.now()) / 86400000;
  assert.ok(trialDays > 14.9 && trialDays <= 15, '15-day trial, got ' + trialDays);

  const login = await api('POST', '/api/auth/login', { phone: '9830000002', password: 'secret1', role: 'RIDER' });
  assert.strictEqual(login.status, 409, 'role mismatch is rejected');

  const rs = await sock(rider.body.token);
  const s1 = await sock(d1.body.token);
  const s2 = await sock(d2.body.token);
  t.after(() => [rs, s1, s2].forEach((s) => s.close()));

  // --- unverified driver cannot go online ---
  let r = await emit(s1, 'driver_status_update', { lat: 22.581, lng: 88.465, isOnline: true });
  assert.strictEqual(r.code, 'NOT_VERIFIED');
  await User.updateMany({ role: 'DRIVER' }, { $set: { isVerified: true } });

  // --- expired pass cannot go online ---
  await User.updateOne({ phone: '9830000003' }, { $set: { passExpiryDate: new Date(Date.now() - 1000) } });
  r = await emit(s2, 'driver_status_update', { lat: 22.58, lng: 88.464, isOnline: true });
  assert.strictEqual(r.code, 'PASS_EXPIRED');
  await User.updateOne({ phone: '9830000003' }, { $set: { passExpiryDate: new Date(Date.now() + 86400000) } });

  assert.ok((await emit(s1, 'driver_status_update', { lat: 22.581, lng: 88.465, isOnline: true })).ok);
  assert.ok((await emit(s2, 'driver_status_update', { lat: 22.58, lng: 88.464, isOnline: true })).ok);

  // --- nearest landmark ---
  const near = await api('GET', '/api/landmarks/nearest?lat=22.5795&lng=88.4636', null, rider.body.token);
  assert.strictEqual(near.body.items[0].name, 'Axis Mall Gate 1');

  // --- fare estimate & bid floor ---
  const est = await api('GET', `/api/fares/estimate?pickupId=${axis._id}&dropId=${eco._id}`, null, rider.body.token);
  assert.strictEqual(est.status, 200, JSON.stringify(est.body));
  const bike = est.body.estimates.find((e) => e.vehicleType === 'BIKE');
  assert.ok(bike.recommendedFare >= 25);
  assert.strictEqual(bike.promo.code, 'WELCOME20', 'new riders receive the welcome promo in their estimate');
  assert.ok(bike.promo.standardMeterFare >= bike.promo.memberPromoFare);
  r = await emit(rs, 'rider_create_bid', {
    pickupLandmarkId: axis._id,
    dropLandmarkId: eco._id,
    vehicleType: 'BIKE',
    offeredFare: bike.minOffer - 1,
  });
  assert.strictEqual(r.code, 'BELOW_FLOOR');

  // --- create ride: both drivers alerted ---
  const alert1 = once(s1, 'incoming_ride_alert');
  const alert2 = once(s2, 'incoming_ride_alert');
  r = await emit(rs, 'rider_create_bid', {
    pickupLandmarkId: axis._id,
    dropLandmarkId: eco._id,
    vehicleType: 'BIKE',
    offeredFare: bike.recommendedFare,
    paymentMode: 'UPI',
    landmarkNote: 'Tower 2 gate',
  });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.driversAlerted, 2);
  const rideId = r.ride._id;
  const a1 = await alert1;
  await alert2;
  assert.strictEqual(a1.rideId, rideId);
  assert.ok(a1.distanceToPickupKm < 3);
  assert.strictEqual(a1.startPin, undefined, 'drivers never see the PIN');

  // --- counter bid ---
  const counter = once(rs, 'rider_receive_counter');
  r = await emit(s1, 'driver_counter_bid', { rideId, increment: 20 });
  assert.ok(r.ok, r.error);
  const bid = await counter;
  assert.strictEqual(bid.amount, bike.recommendedFare + 20);
  assert.ok(new Date(bid.expiresAt) > new Date());

  // --- rider accepts driver 1's counter; driver 2 sees ride_taken ---
  const taken = once(s2, 'ride_taken');
  const confirmedDriver = once(s1, 'ride_confirmed');
  r = await emit(rs, 'accept_ride', { rideId, driverId: bid.driverId });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.ride.finalAgreedFare, bike.recommendedFare + 20);
  const pin = r.ride.startPin;
  assert.ok(pin >= 1000 && pin <= 9999);
  assert.strictEqual((await taken).rideId, rideId);
  const dView = await confirmedDriver;
  assert.strictEqual(dView.startPin, undefined);
  assert.strictEqual(dView.rider.name, 'Riya');

  // driver 2 can no longer accept
  r = await emit(s2, 'accept_ride', { rideId });
  assert.strictEqual(r.code, 'RIDE_TAKEN');

  // --- arrive, wrong PIN, right PIN, complete ---
  assert.ok((await emit(s1, 'driver_arrived', { rideId })).ok);
  r = await emit(s1, 'driver_start_trip', { rideId, pin: pin === 1234 ? 4321 : 1234 });
  assert.strictEqual(r.code, 'WRONG_PIN');
  const riderStarted = once(rs, 'ride_status');
  assert.ok((await emit(s1, 'driver_start_trip', { rideId, pin })).ok);
  assert.strictEqual((await riderStarted).status, 'IN_PROGRESS');
  r = await emit(rs, 'complete_ride', { rideId });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.ride.status, 'COMPLETED');
  assert.strictEqual(r.ride.driver.upiId, 'd2@okaxis');
  assert.strictEqual((await User.findOne({ phone: '9830000002' })).totalRides, 1);

  const rate = await api('POST', `/api/rides/${rideId}/rate`, { rating: 4 }, rider.body.token);
  assert.strictEqual(rate.status, 200);

  // --- second ride: driver 2 accepts the offer directly, rider cancels late ---
  r = await emit(rs, 'rider_create_bid', {
    pickupLandmarkId: axis._id,
    dropLandmarkId: eco._id,
    vehicleType: 'BIKE',
    offeredFare: bike.recommendedFare,
  });
  assert.ok(r.ok, r.error);
  const ride2 = r.ride._id;
  r = await emit(s2, 'accept_ride', { rideId: ride2 });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.ride.finalAgreedFare, bike.recommendedFare);

  await Ride.updateOne({ _id: ride2 }, { $set: { acceptedAt: new Date(Date.now() - 6 * 60 * 1000) } });
  r = await emit(rs, 'cancel_ride', { rideId: ride2, reason: 'changed plans' });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.penalty, true);

  const pen = await api('GET', '/api/riders/penalty', null, rider.body.token);
  assert.strictEqual(pen.body.penalty.amount, 30);
  assert.strictEqual(pen.body.penalty.driverUpi, 'd3@okaxis');
  assert.match(pen.body.penalty.upiLink, /^upi:\/\/pay\?pa=d3%40okaxis/);

  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE' });
  assert.strictEqual(r.code, 'PENALTY_PENDING');

  assert.strictEqual((await api('POST', '/api/riders/penalty/claim-paid', {}, rider.body.token)).status, 200);
  const dash = await api('GET', '/api/drivers/dashboard', null, d2.body.token);
  assert.strictEqual(dash.body.penaltiesOwed.length, 1);
  const conf = await api('POST', `/api/drivers/penalties/${rider.body.user._id}/confirm`, {}, d2.body.token);
  assert.strictEqual(conf.status, 200);

  // --- unlocked; early cancel is free ---
  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE' });
  assert.ok(r.ok, r.error);
  const ride3 = r.ride._id;
  assert.ok((await emit(s1, 'accept_ride', { rideId: ride3 })).ok);
  r = await emit(rs, 'cancel_ride', { rideId: ride3 });
  assert.strictEqual(r.penalty, false);

  // --- search expiry ---
  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE' });
  await Ride.updateOne({ _id: r.ride._id }, { $set: { searchExpiresAt: new Date(Date.now() - 1000) } });
  const expired = once(rs, 'ride_expired');
  await rides.expireStaleSearches();
  assert.strictEqual((await expired).cancelReason, 'NO_DRIVER');
});
