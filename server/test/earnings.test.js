/**
 * Trip ledger: driver earnings report, admin "today" figures, push language.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongod, server, base, Models, tripLog, rides;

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
  tripLog = require('../src/services/tripLog');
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

const DAY = 24 * 3600 * 1000;
const lm = (name) => ({ _id: new mongoose.Types.ObjectId(), zone: 'Salt Lake', name, bnName: name, lat: 22.58, lng: 88.43 });
const ride = (riderId, driverId, fare, at, extra = {}) =>
  Models.Ride.create({
    riderId,
    driverId,
    vehicleType: 'BIKE',
    pickupLandmark: lm('P'),
    dropLandmark: lm('D'),
    offeredFare: fare,
    finalAgreedFare: fare,
    distanceKm: 5,
    status: 'COMPLETED',
    completedAt: at,
    ...extra,
  });

test('ledger: driver earnings survive ride cleanup; admin today figures', async () => {
  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  const admin = (await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' })).body.token;
  const rider = (await api('POST', '/api/auth/register', { name: 'Earn Rider', phone: '9830000501', password: 'secret1' })).body;
  const riderId = rider.user._id || rider.user.id;
  const driver = await Models.User.create({
    name: 'Earn Driver', phone: '9830000502', password: 'secret1', role: 'DRIVER', vehicleType: 'BIKE', vehicleNumber: 'WB 01 E 02', upiId: 'd@okaxis',
  });
  const dTok = (await api('POST', '/api/auth/login', { phone: '9830000502', password: 'secret1', role: 'DRIVER' })).body.token;

  // old rides (before the ledger existed): 10 days ago and 40 days ago, plus a cancelled one
  await ride(riderId, driver._id, 100, new Date(Date.now() - 10 * DAY), { paymentMode: 'UPI' });
  await ride(riderId, driver._id, 70, new Date(Date.now() - 40 * DAY));
  await ride(riderId, driver._id, 0, null, { status: 'CANCELLED', cancelledBy: 'RIDER', cancelledAt: new Date() });
  assert.strictEqual(await tripLog.backfill(), 3);
  assert.strictEqual(await tripLog.backfill(), 0, 'backfill is idempotent');

  // a live trip completed through the normal flow today
  const live = await ride(riderId, driver._id, 80, null, { status: 'IN_PROGRESS', startedAt: new Date() });
  await rides.completeRide(driver, { rideId: live._id });
  await rides.completeRide(driver, { rideId: live._id }).catch(() => null); // second call fails, no double count

  // the rides get cleaned up; earnings must not change
  await Models.Ride.deleteMany({ driverId: driver._id });

  const r = await api('GET', '/api/drivers/earnings', null, dTok);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const e = r.body;
  assert.deepStrictEqual(e.today, { trips: 1, amount: 80, km: 5 });
  assert.strictEqual(e.allTime.trips, 3);
  assert.strictEqual(e.allTime.amount, 250);
  assert.strictEqual(e.last30.length, 30);
  assert.strictEqual(e.last30.at(-1).amount, 80, 'last entry is today');
  assert.strictEqual(e.last30.reduce((a, d) => a + d.amount, 0), 180, '10-day-old ride inside, 40-day-old outside');
  const today = tripLog.istDay();
  const tenAgo = tripLog.istDay(new Date(Date.now() - 10 * DAY));
  const expectMonth = 80 + (tenAgo >= today.slice(0, 8) + '01' ? 100 : 0);
  assert.strictEqual(e.month.amount, expectMonth);
  assert.strictEqual(e.month.cash, 80);
  assert.strictEqual(e.month.upi, expectMonth - 80);
  assert.strictEqual(e.week.amount, 80 + (tenAgo >= tripLog.weekStart(today) ? 100 : 0));

  // riders can't see it
  assert.strictEqual((await api('GET', '/api/drivers/earnings', null, rider.token)).status, 403);

  // admin dashboard
  await Models.PassRequest.create({ driverId: driver._id, plan: 'DAY', amount: 35, utr: 'UTR123456', status: 'APPROVED', reviewedAt: new Date() });
  const s = (await api('GET', '/api/admin/stats', null, admin)).body;
  assert.strictEqual(s.today.completed, 1);
  assert.strictEqual(s.today.revenue, 80);
  assert.strictEqual(s.today.cancelled, 1);
  assert.strictEqual(s.today.passIncome, 35);
  assert.strictEqual(s.today.newRiders, 1);
  assert.strictEqual(s.today.newDrivers, 1);
  assert.strictEqual(s.last7.length, 7);
  assert.strictEqual(s.last7.at(-1).day, today);
  assert.ok('newFeedback' in s && 'yesterday' in s);
});

test('push language is saved with the device token', async () => {
  const u = (await api('POST', '/api/auth/register', { name: 'Lang Rider', phone: '9830000511', password: 'secret1' })).body;
  let r = await api('POST', '/api/auth/fcm-token', { token: 'tok-abc', lang: 'bn' }, u.token);
  assert.strictEqual(r.status, 200);
  let doc = await Models.User.findOne({ phone: '9830000511' });
  assert.strictEqual(doc.lang, 'bn');
  assert.strictEqual(doc.fcmToken, 'tok-abc');
  await api('POST', '/api/auth/fcm-token', { token: 'tok-abc', lang: 'xx' }, u.token);
  doc = await Models.User.findOne({ phone: '9830000511' });
  assert.strictEqual(doc.lang, 'bn', 'unknown language ignored');
});
