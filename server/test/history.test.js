/**
 * Ride history (last 20 + cleanup), changeable star rating, rider feedback for the admin.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongod, server, base, Models;

const api = async (method, path, body, token) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  Models = require('../src/models');
  await Promise.all(Object.values(Models).map((m) => m.init()));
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

const DAY = 24 * 3600 * 1000;
const lm = (name) => ({ _id: new mongoose.Types.ObjectId(), zone: 'Salt Lake', name, bnName: name, lat: 22.58, lng: 88.43 });

/** A finished ride 3+ days old; bigger i = newer. */
async function makeRide(riderId, driverId, i, extra = {}) {
  const at = new Date(Date.now() - 3 * DAY - (1000 - i) * 60000);
  const r = await Models.Ride.create({
    riderId,
    driverId,
    vehicleType: 'BIKE',
    pickupLandmark: lm('P' + i),
    dropLandmark: lm('D' + i),
    offeredFare: 50 + i,
    finalAgreedFare: 50 + i,
    status: 'COMPLETED',
    completedAt: at,
    ...extra,
  });
  await Models.Ride.collection.updateOne({ _id: r._id }, { $set: { createdAt: at } });
  return r;
}

const newDriver = (name, phone, extra = {}) =>
  Models.User.create({ name, phone, password: 'secret1', role: 'DRIVER', vehicleType: 'BIKE', vehicleNumber: 'WB 01 A ' + phone.slice(-2), upiId: 'd@okaxis', ...extra });
const userId = (b) => b.user._id || b.user.id;

test('history shows last 20 and cleans up older rides safely', async () => {
  const rider = (await api('POST', '/api/auth/register', { name: 'Hist Rider', phone: '9830000401', password: 'secret1' })).body;
  const other = (await api('POST', '/api/auth/register', { name: 'Few Rides', phone: '9830000402', password: 'secret1' })).body;
  const driver = await newDriver('Hist Driver', '9830000403');
  const rid = userId(rider);
  const oid = userId(other);

  const otherRide = await makeRide(oid, driver._id, 0); // oldest for the driver, but the other rider's only ride
  const rides = [];
  for (let i = 1; i <= 25; i++) rides.push(await makeRide(rid, driver._id, i));
  // ride #2 has an unpaid late-cancel fee -> must be kept
  await Models.User.updateOne({ _id: rid }, { $set: { pendingPenalty: 30, penaltyRideId: rides[1]._id } });

  let r = await api('GET', '/api/rides/history', null, rider.token);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.items.length, 20);
  assert.strictEqual(r.body.items[0].fare, 75, 'newest first');
  assert.strictEqual(r.body.items[0].other.name, 'Hist Driver');

  assert.strictEqual(await Models.Ride.countDocuments({ riderId: rid }), 21, 'last 20 + the penalty ride');
  assert.ok(await Models.Ride.exists({ _id: rides[1]._id }), 'penalty ride kept');
  assert.ok(!(await Models.Ride.exists({ _id: rides[0]._id })), 'old ride deleted');
  assert.ok(await Models.Ride.exists({ _id: otherRide._id }), "kept: still in the other rider's last 20");

  const dTok = (await api('POST', '/api/auth/login', { phone: '9830000403', password: 'secret1', role: 'DRIVER' })).body.token;
  r = await api('GET', '/api/rides/history', null, dTok);
  assert.strictEqual(r.body.items.length, 20);
  assert.strictEqual(r.body.items[0].other.name, 'Hist Rider');

  // rides completed today are never deleted (driver's "today" earnings)
  const d2 = await newDriver('Busy Driver', '9830000404');
  for (let i = 1; i <= 23; i++) await makeRide(oid, d2._id, 300 + i, { completedAt: new Date() });
  const busyTok = (await api('POST', '/api/auth/login', { phone: '9830000404', password: 'secret1', role: 'DRIVER' })).body.token;
  r = await api('GET', '/api/rides/history', null, busyTok);
  assert.strictEqual(r.body.items.length, 20);
  assert.strictEqual(await Models.Ride.countDocuments({ driverId: d2._id }), 23, "today's rides kept");
});

test('rider rates with stars (can change), sends optional feedback, admin reviews it', async () => {
  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  const admin = (await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' })).body.token;
  const rider = (await api('POST', '/api/auth/register', { name: 'Rate Rider', phone: '9830000411', password: 'secret1' })).body;
  const driver = await newDriver('Rate Driver', '9830000412', { rating: 4, ratingCount: 4 });
  const ride = await makeRide(userId(rider), driver._id, 1, { completedAt: new Date() });

  let r = await api('POST', `/api/rides/${ride._id}/rate`, { rating: 1 }, rider.token);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  let d = await Models.User.findById(driver._id);
  assert.strictEqual(d.ratingCount, 5);
  assert.strictEqual(d.rating, 3.4); // (16 + 1) / 5
  await api('POST', `/api/rides/${ride._id}/rate`, { rating: 5 }, rider.token); // changed mind
  d = await Models.User.findById(driver._id);
  assert.strictEqual(d.ratingCount, 5, 'not counted twice');
  assert.strictEqual(d.rating, 4.2); // (16 + 5) / 5

  r = await api('POST', `/api/rides/${ride._id}/feedback`, { tags: [], comment: '  ' }, rider.token);
  assert.strictEqual(r.body.saved, false, 'empty feedback = skip');
  r = await api('POST', `/api/rides/${ride._id}/feedback`, { tags: ['NO_HELMET', 'NOT_CLEAN', 'BOGUS'], comment: 'No helmet given, seat dirty' }, rider.token);
  assert.strictEqual(r.body.saved, true);
  await api('POST', `/api/rides/${ride._id}/rate`, { rating: 2 }, rider.token);

  r = await api('GET', '/api/admin/stats', null, admin);
  assert.strictEqual(r.body.newFeedback, 1);
  r = await api('GET', '/api/admin/feedback?status=NEW', null, admin);
  assert.strictEqual(r.body.items.length, 1);
  const fb = r.body.items[0];
  assert.deepStrictEqual(fb.tags, ['NO_HELMET', 'NOT_CLEAN']);
  assert.strictEqual(fb.rating, 2, 'rating follows the latest star');
  assert.strictEqual(fb.hasProblem, true);
  assert.strictEqual(fb.driver.vehicleNumber, driver.vehicleNumber);
  assert.strictEqual(fb.rider.phone, '9830000411');
  assert.strictEqual(fb.ride.pickup, 'P1');
  r = await api('GET', '/api/admin/feedback?q=' + encodeURIComponent('Rate Driver'), null, admin);
  assert.strictEqual(r.body.items.length, 1);

  // the evidence survives the ride being cleaned up
  await Models.Ride.deleteOne({ _id: ride._id });
  r = await api('POST', `/api/admin/feedback/${fb._id}/review`, { note: 'Warned the driver' }, admin);
  assert.ok(r.body.ok);
  r = await api('GET', '/api/admin/feedback?status=REVIEWED', null, admin);
  assert.strictEqual(r.body.items[0].adminNote, 'Warned the driver');
  assert.strictEqual(r.body.items[0].ride.fare, 51);

  const stranger = (await api('POST', '/api/auth/register', { name: 'Stranger Das', phone: '9830000413', password: 'secret1' })).body.token;
  r = await api('POST', `/api/rides/${new mongoose.Types.ObjectId()}/feedback`, { comment: 'hi' }, stranger);
  assert.strictEqual(r.status, 404);
});
