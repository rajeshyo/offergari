/**
 * Search rings (1 -> 2 -> 3 km over 5 min), re-showing requests, rider-declined price goes back to the driver.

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


let phoneN = 7410000000;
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

test('search widens 1 -> 2 -> 3 km, 5 min window, declined price goes back to the driver', async () => {
  const { Landmark, Ride, User } = Models;
  const rides = require('../src/services/rideService');
  const dispatch = require('../src/services/dispatch');
  const config = require('../src/config');
  assert.strictEqual(config.searchWindowSec, 300);
  assert.strictEqual(config.counterBidSec, 60);

  const axis = await Landmark.create({ zone: 'AA-I', name: 'Axis Mall Gate 1', lat: 22.5793, lng: 88.4634 });
  const eco = await Landmark.create({ zone: 'AA-II', name: 'Eco Park Gate 1', lat: 22.603, lng: 88.4672 });

  const cfg = await api('GET', '/api/config');
  assert.deepStrictEqual(cfg.body.searchRings, { km: [1, 2, 3], stepSec: 60 });

  const r = await register('RIDER');
  const riderTok = r.body.token;
  // near: ~0.3 km, mid: ~1.6 km, far: ~2.6 km from the pickup (all on the way to the drop)
  const mk = async (lat, lng, n) => {
    const d = await register('DRIVER', { vehicleType: 'BIKE', vehicleNumber: 'WB02X' + n, upiId: 'drv' + n + '@okaxis' });
    await User.updateOne({ _id: d.body.user._id }, { $set: { isVerified: true, verificationStatus: 'APPROVED' } });
    const s = await sock(d.body.token);
    await emit(s, 'driver_status_update', { lat, lng, isOnline: true });
    return { s, id: d.body.user._id, tok: d.body.token };
  };
  const near = await mk(22.582, 88.4634, 1);
  const mid = await mk(22.5793 - 0.0144, 88.4634, 2);
  const far = await mk(22.5793 - 0.0234, 88.4634, 3);

  const rs = await sock(riderTok);
  const nearAlert = once(near.s, 'incoming_ride_alert');
  let midGot = 0;
  mid.s.on('incoming_ride_alert', () => midGot++);
  let farGot = 0;
  far.s.on('incoming_ride_alert', () => farGot++);
  const b = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE' });
  assert.ok(b.ok, JSON.stringify(b));
  assert.strictEqual(b.ride.searchRadiusKm, 1);
  const left = new Date(b.ride.searchExpiresAt).getTime() - Date.now();
  assert.ok(left > 290000 && left <= 300000, 'searches for 5 min: ' + left);
  const al = await nearAlert;
  await wait(200);
  assert.strictEqual(midGot, 0, '1.6 km driver not alerted in the first minute');
  assert.strictEqual(farGot, 0);

  // after 1 min -> 2 km ring
  await Ride.collection.updateOne({ _id: new mongoose.Types.ObjectId(b.ride._id) }, { $set: { createdAt: new Date(Date.now() - 61000) } });
  await rides.redispatchOpenSearches();
  await wait(200);
  assert.strictEqual(midGot, 1, '2 km ring reaches the 1.6 km driver');
  assert.strictEqual(farGot, 0);
  // after 2 min -> 3 km ring
  await Ride.collection.updateOne({ _id: new mongoose.Types.ObjectId(b.ride._id) }, { $set: { createdAt: new Date(Date.now() - 121000) } });
  await rides.redispatchOpenSearches();
  await wait(200);
  assert.strictEqual(farGot, 1, '3 km ring reaches the 2.6 km driver');

  // a driver who let it time out sees it again a minute later (not sooner)
  await rides.redispatchOpenSearches();
  await wait(150);
  assert.strictEqual(midGot, 1);
  dispatch.markAlerted(b.ride._id, mid.id, Date.now() - 61000);
  await rides.redispatchOpenSearches();
  await wait(200);
  assert.strictEqual(midGot, 2, 'missed request shown again');

  // near driver asks +30; rider says no -> request comes back to that driver with the declined price
  const c = await emit(near.s, 'driver_counter_bid', { rideId: al.rideId, increment: 30 });
  assert.ok(c.ok, JSON.stringify(c));
  const bidLeft = new Date(c.bid.expiresAt).getTime() - Date.now();
  assert.ok(bidLeft > 55000 && bidLeft <= 60000, 'counter offer waits 1 min');
  // while waiting on its own offer, no re-alert
  let nearAgain = 0;
  near.s.on('incoming_ride_alert', () => nearAgain++);
  dispatch.markAlerted(b.ride._id, near.id, Date.now() - 61000);
  await rides.redispatchOpenSearches();
  await wait(150);
  assert.strictEqual(nearAgain, 0, 'not re-alerted while its offer is pending');
  const declined = once(near.s, 'bid_declined');
  const back = new Promise((res) => near.s.once('incoming_ride_alert', res));
  const dcl = await emit(rs, 'rider_decline_bid', { rideId: al.rideId, driverId: near.id });
  assert.ok(dcl.ok, JSON.stringify(dcl));
  const dv = await declined;
  assert.strictEqual(dv.declinedAmount, b.ride.offeredFare + 30);
  const again = await back;
  assert.strictEqual(again.rideId, al.rideId);
  assert.strictEqual(again.declinedAmount, b.ride.offeredFare + 30);
  assert.strictEqual(again.again, true);
  // driver can now accept the rider's price
  const acc = await emit(near.s, 'accept_ride', { rideId: al.rideId });
  assert.ok(acc.ok, JSON.stringify(acc));

  // 5 min with nobody -> expired, rider told
  const rs2 = await sock((await register('RIDER')).body.token);
  const b2 = await emit(rs2, 'rider_create_bid', { pickupLandmarkId: eco._id, dropLandmarkId: axis._id, vehicleType: 'CAB' });
  assert.ok(b2.ok, JSON.stringify(b2));
  const exp = once(rs2, 'ride_expired');
  await Ride.updateOne({ _id: b2.ride._id }, { $set: { searchExpiresAt: new Date(Date.now() - 1000) } });
  await rides.expireStaleSearches();
  const e = await exp;
  assert.strictEqual(e.cancelReason, 'NO_DRIVER');

  for (const s of [near.s, mid.s, far.s, rs, rs2]) s.close();
});
