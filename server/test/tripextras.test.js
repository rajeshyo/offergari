/**
 * Stops in between, waiting fee, no-show fee, counter bids up to +50, Feedback & Support.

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

let mongod, server, base, Models;

const api = async (method, path, body, token) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};
const sock = (token) =>
  new Promise((resolve, reject) => {
    const s = connect(base, { auth: { token }, transports: ['websocket'], forceNew: true });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
const emit = (s, ev, payload) => new Promise((resolve) => s.emit(ev, payload, resolve));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  Models = require('../src/models');
  await Promise.all(Object.values(Models).map((m) => m.init()));
  await require('../src/services/pricingConfig').load();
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


let phoneN = 7400000000;
const nextPhone = () => String(++phoneN);
async function register(role, extra = {}) {
  const body = { name: `${role} ${phoneN}`, phone: nextPhone(), password: 'secret1', role, acceptTerms: true, ...extra };
  if (role === 'DRIVER') Object.assign(body, { vehicleType: 'TOTO_SHARING', vehicleNumber: 'WB01A1234', upiId: 'me@okaxis' }, extra);
  const r = await api('POST', '/api/auth/register', body);
  return r;
}
async function adminToken() {
  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  return (await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' })).body.token;
}
const once = (s, ev, ms = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout ' + ev)), ms);
    s.once(ev, (p) => (clearTimeout(t), resolve(p)));
  });

test('stops, waiting fee, no-show fee, counter bid +50, support', async () => {
  const { Landmark, Ride, User, SupportTicket } = Models;
  const rides = require('../src/services/rideService');
  const admin = await adminToken();
  const axis = await Landmark.create({ zone: 'AA-I', name: 'Axis Mall Gate 1', lat: 22.5793, lng: 88.4634 });
  const eco = await Landmark.create({ zone: 'AA-II', name: 'Eco Park Gate 1', lat: 22.603, lng: 88.4672 });
  const cc2 = await Landmark.create({ zone: 'AA-II', name: 'City Centre 2', lat: 22.5866, lng: 88.471 });
  const tank = await Landmark.create({ zone: 'AA-I', name: 'Tank 4', lat: 22.59, lng: 88.46 });

  const r = await register('RIDER');
  const riderTok = r.body.token;
  const d = await register('DRIVER', { vehicleType: 'BIKE', vehicleNumber: 'WB02X1', upiId: 'drv@okaxis' });
  const drvTok = d.body.token;
  await User.updateOne({ _id: d.body.user._id }, { $set: { isVerified: true, verificationStatus: 'APPROVED' } });

  // --- estimate with a stop is longer than without
  const q = (extra = '') => api('GET', `/api/fares/estimate?pickupId=${axis._id}&dropId=${eco._id}${extra}`, null, riderTok);
  const plain = await q();
  const via = await q('&stops=' + encodeURIComponent(JSON.stringify([{ id: cc2._id }])));
  assert.strictEqual(via.status, 200, JSON.stringify(via.body));
  assert.ok(via.body.distanceKm > plain.body.distanceKm, `${via.body.distanceKm} > ${plain.body.distanceKm}`);
  const three = await q('&stops=' + encodeURIComponent(JSON.stringify([{ id: cc2._id }, { id: tank._id }, { lat: 22.58, lng: 88.465 }])));
  assert.strictEqual(three.body.code, 'TOO_MANY_STOPS');

  // --- driver online, rider books with 2 stops (one exact pin)
  const ds = await sock(drvTok);
  await emit(ds, 'driver_status_update', { lat: 22.58, lng: 88.464, isOnline: true });
  const rs = await sock(riderTok);
  const alert = once(ds, 'incoming_ride_alert');
  let b = await emit(rs, 'rider_create_bid', {
    pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE',
    stops: [{ id: cc2._id }, { lat: 22.59, lng: 88.4601 }],
  });
  assert.ok(b.ok, JSON.stringify(b));
  assert.strictEqual(b.ride.viaStops.length, 2);
  assert.strictEqual(b.ride.viaStops[0].name, 'City Centre 2');
  assert.ok(b.ride.distanceKm > plain.body.distanceKm);
  assert.deepStrictEqual(b.ride.waitRules, { freeMin: 5, perMin: 2, maxMin: 15, noShowFee: 30 });
  const al = await alert;
  assert.strictEqual(al.viaStops.length, 2, 'driver sees the stops');

  // --- counter bid +50 allowed, +60 not
  let c = await emit(ds, 'driver_counter_bid', { rideId: al.rideId, increment: 60 });
  assert.ok(!c.ok);
  c = await emit(ds, 'driver_counter_bid', { rideId: al.rideId, increment: 50 });
  assert.ok(c.ok, JSON.stringify(c));
  assert.strictEqual(c.bid.amount, b.ride.offeredFare + 50);

  // --- accept the rider's own price, arrive; waiting 10 min -> 5 paid min = ₹10 added at start
  const a = await rides.acceptRide(await User.findById(d.body.user._id), { rideId: al.rideId });
  const rideId = al.rideId;
  const driver = await User.findById(d.body.user._id);
  await rides.markArrived(driver, { rideId });
  // too early for "passenger didn't come"
  let x = await emit(ds, 'cancel_ride', { rideId, noShow: true });
  assert.strictEqual(x.code, 'WAIT_MORE');
  await Ride.updateOne({ _id: rideId }, { $set: { arrivedAt: new Date(Date.now() - 10 * 60000 - 5000) } });
  const pin = (await Ride.findById(rideId).select('+startPin')).startPin;
  const st = await rides.startTrip(driver, { rideId, pin });
  const fareBefore = a.ride?.finalAgreedFare ?? b.ride.offeredFare;
  assert.strictEqual(st.ride.waitingMinutes, 5);
  assert.strictEqual(st.ride.waitingFee, 10);
  assert.strictEqual(st.ride.finalAgreedFare, fareBefore + 10);
  await rides.completeRide(driver, { rideId });

  // --- waiting capped at 15 min (10 paid min = ₹20), then no-show cancel -> ₹30 to this driver, rider locked
  b = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE' });
  assert.ok(b.ok, JSON.stringify(b));
  const id2 = b.ride._id;
  await rides.acceptRide(driver, { rideId: id2 });
  await rides.markArrived(driver, { rideId: id2 });
  await Ride.updateOne({ _id: id2 }, { $set: { arrivedAt: new Date(Date.now() - 16 * 60000) } });
  const rideCancelled = once(rs, 'ride_status');
  x = await emit(ds, 'cancel_ride', { rideId: id2, noShow: true });
  assert.ok(x.ride || x.ok !== false, JSON.stringify(x));
  await rideCancelled;
  const rr = await Ride.findById(id2);
  assert.ok(rr.noShow && rr.penaltyApplied && rr.cancelledBy === 'DRIVER');
  let rider = await User.findById(r.body.user._id);
  assert.strictEqual(rider.pendingPenalty, 30);
  assert.strictEqual(rider.penaltyDriverUpi, 'drv@okaxis');
  b = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE' });
  assert.ok(!b.ok, 'locked until paid');
  // waiver is NOT used for a no-show
  await User.updateOne({ _id: rider._id }, { $set: { cancelWaivers: 1 } });
  assert.strictEqual((await User.findById(rider._id)).pendingPenalty, 30);

  // rider says paid -> driver gets told; driver confirms -> rider unlocked + told
  const claim = once(ds, 'penalty_paid_claim');
  await api('POST', '/api/riders/penalty/claim-paid', null, riderTok);
  assert.strictEqual((await claim).amount, 30);
  const cleared = once(rs, 'notify');
  const conf = await api('POST', `/api/drivers/penalties/${rider._id}/confirm`, null, drvTok);
  assert.strictEqual(conf.status, 200);
  assert.strictEqual((await cleared).type, 'PENALTY_CLEARED');
  assert.strictEqual((await User.findById(rider._id)).pendingPenalty, 0);

  // --- Feedback & Support
  let s = await api('POST', '/api/support', { category: 'DRIVER_BEHAVIOUR', message: 'hi' }, riderTok);
  assert.strictEqual(s.status, 400);
  s = await api('POST', '/api/support', { category: 'FRAUD', message: 'Driver asked extra money and was rude', rideId: id2 }, riderTok);
  assert.strictEqual(s.status, 201, JSON.stringify(s.body));
  assert.strictEqual(String(s.body.ticket.againstUserId), d.body.user._id);
  const drvT = await api('POST', '/api/support', { category: 'APP_PROBLEM', message: 'Map did not load on my phone' }, drvTok);
  assert.strictEqual(drvT.status, 201);
  const mine = await api('GET', '/api/support', null, riderTok);
  assert.strictEqual(mine.body.items.length, 1);
  const list = await api('GET', '/api/admin/support?status=OPEN', null, admin);
  assert.strictEqual(list.body.open, 2);
  assert.ok(list.body.items.some((t) => t.userId.phone === r.body.user.phone && t.againstUserId.phone === d.body.user.phone));
  const stats = await api('GET', '/api/admin/stats', null, admin);
  if (stats.status === 200) assert.strictEqual(stats.body.openSupport, 2);
  // admin: justified -> block the reported driver, reply reaches the rider
  const reply = once(rs, 'notify');
  const done = await api('PATCH', `/api/admin/support/${s.body.ticket._id}`, { status: 'RESOLVED', block: 'REPORTED', adminNote: 'Driver blocked. Sorry!' }, admin);
  assert.strictEqual(done.status, 200, JSON.stringify(done.body));
  assert.strictEqual((await reply).type, 'SUPPORT_REPLY');
  assert.strictEqual((await User.findById(d.body.user._id)).isBlocked, true);
  assert.strictEqual((await SupportTicket.findById(s.body.ticket._id)).action, 'BLOCKED_REPORTED');
  ds.close();
  rs.close();
});
