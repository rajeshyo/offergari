/**
 * Wave-by-wave search + fuel bonus, favourite driver (QR), driver rate card, going home, streak vouchers.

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


const sinceSec = (Ride, id, sec) =>
  Ride.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(id)) }, { $set: { createdAt: new Date(Date.now() - sec * 1000) } });

test('waves 0.5 -> 1.2 (+Rs 10 fuel bonus) -> 3 km on schedule; declined price goes back to the driver', async () => {
  const { Landmark, Ride, User } = Models;
  const rides = require('../src/services/rideService');
  const config = require('../src/config');
  assert.deepStrictEqual(config.searchWaves.map((w) => w.km), [0.5, 1.2, 3]);
  assert.strictEqual(config.counterBidSec, 60);
  assert.strictEqual(config.waitFreeMinutes, 5);

  const axis = await Landmark.create({ zone: 'AA-I', name: 'Axis Mall Gate 1', lat: 22.5793, lng: 88.4634 });
  const eco = await Landmark.create({ zone: 'AA-II', name: 'Eco Park Gate 1', lat: 22.603, lng: 88.4672 });

  const mk = async (vehicleType, kmSouth, n) => {
    const d = await register('DRIVER', { vehicleType, vehicleNumber: 'WB02X' + n, upiId: 'drv' + n + '@okaxis' });
    await User.updateOne({ _id: d.body.user._id }, { $set: { isVerified: true, verificationStatus: 'APPROVED' } });
    const s = await sock(d.body.token);
    await emit(s, 'driver_status_update', { lat: 22.5793 - kmSouth / 111, lng: 88.4634, isOnline: true });
    const got = [];
    s.on('incoming_ride_alert', (a) => got.push(a));
    return { s, id: d.body.user._id, tok: d.body.token, got };
  };
  const near = await mk('BIKE', 0.3, 1);
  const mid = await mk('BIKE', 1.0, 2);
  const far = await mk('BIKE', 2.2, 3);
  const edge = await mk('BIKE', 2.8, 4);

  const r = await register('RIDER');
  const rs = await sock(r.body.token);
  const waves = [];
  rs.on('search_wave', (w) => waves.push(w));
  const b = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE' });
  assert.ok(b.ok, JSON.stringify(b));
  const offer0 = b.ride.offeredFare;
  assert.strictEqual(b.ride.searchRadiusKm, 0.5);
  assert.strictEqual(b.ride.fuelBonus, 0);
  await wait(250);
  assert.deepStrictEqual([near.got.length, mid.got.length, far.got.length, edge.got.length], [1, 0, 0, 0], 'wave 1: 500 m only');
  assert.strictEqual(near.got[0].longTrip, false);
  assert.ok(near.got[0].myRateFare === null || near.got[0].myRateFare > offer0);

  const nearUpdate = once(near.s, 'ride_updated');
  await sinceSec(Ride, b.ride._id, 13);
  await rides.redispatchOpenSearches();
  await wait(250);
  assert.strictEqual(mid.got.length, 1, 'wave 2 reaches 1.0 km');
  assert.strictEqual(far.got.length, 0);
  assert.strictEqual(mid.got[0].offeredFare, offer0 + 10, 'fuel bonus in the offer');
  assert.strictEqual(mid.got[0].fuelBonus, 10);
  assert.deepStrictEqual(waves.at(-1), { rideId: b.ride._id, wave: 1, radiusKm: 1.2, fuelBonus: 10, offeredFare: offer0 + 10 });
  assert.strictEqual((await nearUpdate).offeredFare, offer0 + 10, 'already-alerted driver sees the new fare');

  await sinceSec(Ride, b.ride._id, 26);
  await rides.redispatchOpenSearches();
  await wait(250);
  assert.strictEqual(far.got.length, 1, 'wave 3 reaches 2.2 km');
  assert.strictEqual(edge.got.length, 1, 'wave 3 reaches 2.8 km');
  await sinceSec(Ride, b.ride._id, 61);
  await rides.redispatchOpenSearches();
  await wait(250);
  assert.strictEqual(edge.got.length, 1, 'there is no additional 2.5 km wave');
  assert.strictEqual((await Ride.findById(b.ride._id)).offeredFare, offer0 + 10, 'bonus added only once');

  // declined counter goes back to the same driver
  const c = await emit(near.s, 'driver_counter_bid', { rideId: b.ride._id, increment: 30 });
  assert.ok(c.ok, JSON.stringify(c));
  const back = once(near.s, 'bid_declined');
  assert.ok((await emit(rs, 'rider_decline_bid', { rideId: b.ride._id, driverId: near.id })).ok);
  assert.strictEqual((await back).declinedAmount, offer0 + 40);
  await wait(200);
  assert.strictEqual(near.got.at(-1).declinedAmount, offer0 + 40);
  await emit(rs, 'cancel_ride', { rideId: b.ride._id });

  // Empty waves preserve their scheduled delays: the only cab is 2.2 km away.
  const cab = await mk('CAB', 2.2, 5);
  const r2 = await register('RIDER');
  const rs2 = await sock(r2.body.token);
  const b2 = await emit(rs2, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'CAB' });
  assert.ok(b2.ok, JSON.stringify(b2));
  await wait(250);
  assert.strictEqual(cab.got.length, 0, 'an empty wave does not skip its scheduled delay');
  assert.strictEqual((await Ride.findById(b2.ride._id)).wave, 0);
  await sinceSec(Ride, b2.ride._id, 26);
  await rides.redispatchOpenSearches();
  await wait(250);
  assert.strictEqual(cab.got.length, 1, 'wave 3 reaches 2.2 km after 26 seconds');
  assert.strictEqual(cab.got[0].fuelBonus, 10);
  assert.strictEqual((await Ride.findById(b2.ride._id)).wave, 2);
  await emit(rs2, 'cancel_ride', { rideId: b2.ride._id });

  // 5 minutes with nobody -> expired
  const exp = once(rs2, 'ride_expired');
  const b3 = await emit(rs2, 'rider_create_bid', { pickupLandmarkId: eco._id, dropLandmarkId: axis._id, vehicleType: 'CAB_XL' });
  const left = new Date(b3.ride.searchExpiresAt).getTime() - Date.now();
  assert.ok(left > 290000 && left <= 300000, 'searches for 5 min');
  await Ride.updateOne({ _id: b3.ride._id }, { $set: { searchExpiresAt: new Date(Date.now() - 1000) } });
  await rides.expireStaleSearches();
  assert.strictEqual((await exp).cancelReason, 'NO_DRIVER');

  for (const x of [near, mid, far, edge, cab]) x.s.close();
  rs.close();
  rs2.close();
});

test('saved driver stays within wave rules; my rate card + 1-tap counter; going home; long trip', async () => {
  const { Landmark, Ride, User } = Models;
  const rides = require('../src/services/rideService');
  const admin = await adminToken();
  const a = await Landmark.create({ zone: 'AA-I', name: 'Uniworld Gate', lat: 22.5793, lng: 88.4634 });
  const bLm = await Landmark.create({ zone: 'AA-II', name: 'Sukhobrishti Gate', lat: 22.603, lng: 88.4672 });
  const farLm = await Landmark.create({ zone: 'X', name: 'Far Point', lat: 22.6793, lng: 88.4634 }); // ~11 km north

  const mk = async (kmSouth, n) => {
    const d = await register('DRIVER', { vehicleType: 'E_BIKE', vehicleNumber: 'WB09E' + n, upiId: 'e' + n + '@okaxis' });
    await User.updateOne({ _id: d.body.user._id }, { $set: { isVerified: true, verificationStatus: 'APPROVED' } });
    const s = await sock(d.body.token);
    await emit(s, 'driver_status_update', { lat: 22.5793 - kmSouth / 111, lng: 88.4634, isOnline: true });
    const got = [];
    s.on('incoming_ride_alert', (x) => got.push(x));
    return { s, id: d.body.user._id, tok: d.body.token, got };
  };
  const fav = await mk(0.2, 1);
  const other = await mk(1.0, 2); // outside wave 1

  // driver's QR + link
  const qr = await api('GET', '/api/drivers/my-qr', null, fav.tok);
  assert.match(qr.body.link, /\/d\/[A-Z2-9]{6}$/);
  // rider scans it (whole link accepted)
  const r = await register('RIDER');
  const put = await api('PUT', '/api/riders/favorite-driver', { code: qr.body.link }, r.body.token);
  assert.strictEqual(put.status, 200, JSON.stringify(put.body));
  assert.strictEqual(put.body.driver.vehicleNumber, 'WB09E1');
  assert.strictEqual((await api('PUT', '/api/riders/favorite-driver', { code: 'NOPE99' }, r.body.token)).body.code, 'BAD_DRIVER_CODE');
  assert.strictEqual((await api('GET', '/api/drivers/my-qr', null, fav.tok)).body.regulars, 1);

  // rate card: defaults (preset = city fare), save Peak, switch
  let rate = (await api('GET', '/api/drivers/my-rate', null, fav.tok)).body.rate;
  assert.strictEqual(rate.isDefault, true);
  assert.strictEqual(rate.mode, 'SAVER');
  assert.ok(rate.saver.base <= rate.limits.city.preset.base && rate.peak.base >= rate.limits.city.preset.base);
  const bad = await api('PUT', '/api/drivers/my-rate', { peak: { perKm: 999 } }, fav.tok);
  assert.strictEqual(bad.status, 400);
  const customized = await api(
    'PUT',
    '/api/drivers/my-rate',
    { saver: { base: rate.limits.city.maxBase, perKm: rate.limits.city.maxPerKm }, peak: { base: rate.limits.city.maxBase, perKm: rate.limits.city.maxPerKm } },
    fav.tok
  );
  assert.strictEqual(customized.status, 200, JSON.stringify(customized.body));
  const reset = await api('PUT', '/api/drivers/my-rate/reset', {}, fav.tok);
  assert.strictEqual(reset.status, 200, JSON.stringify(reset.body));
  assert.deepStrictEqual(reset.body.rate.saver, reset.body.rate.limits.city.preset);
  assert.deepStrictEqual(reset.body.rate.peak, reset.body.rate.limits.city.preset);
  rate = (await api('GET', '/api/drivers/my-rate', null, fav.tok)).body.rate;
  assert.deepStrictEqual(rate.saver, rate.limits.city.preset, 'reset persists after reloading the rate card');
  assert.deepStrictEqual(rate.peak, rate.limits.city.preset, 'reset persists after reloading the rate card');
  rate = (await api('PUT', '/api/drivers/my-rate', { mode: 'PEAK', peak: { base: rate.limits.city.maxBase, perKm: rate.limits.city.maxPerKm } }, fav.tok)).body.rate;
  assert.strictEqual(rate.mode, 'PEAK');
  assert.strictEqual(rate.outPerKm, null, 'no outstation for e-bikes');

  // The saved driver is alerted only because it is inside wave 1; its status never bypasses the radius.
  const rs = await sock(r.body.token);
  const bk = await emit(rs, 'rider_create_bid', { pickupLandmarkId: a._id, dropLandmarkId: bLm._id, vehicleType: 'E_BIKE' });
  assert.ok(bk.ok, JSON.stringify(bk));
  assert.strictEqual(bk.ride.favoriteFirst, false);
  await wait(250);
  assert.strictEqual(fav.got.length, 1);
  assert.strictEqual(fav.got[0].favorite, true);
  assert.strictEqual(other.got.length, 0, 'the 1 km driver waits for wave 2');
  assert.ok(fav.got[0].myRateFare > bk.ride.offeredFare, 'peak rate is above the offer');
  // 1-tap counter with my rate
  const c = await emit(fav.s, 'driver_counter_bid', { rideId: bk.ride._id, myRate: true });
  assert.ok(c.ok, JSON.stringify(c));
  assert.strictEqual(c.bid.amount, fav.got[0].myRateFare);
  // Wave 2 reaches the other driver after the scheduled delay.
  await sinceSec(Ride, bk.ride._id, 13);
  await rides.redispatchOpenSearches();
  await wait(250);
  assert.strictEqual(other.got.length, 1);
  await emit(rs, 'cancel_ride', { rideId: bk.ride._id });

  // long trip (> 8 km) -> gold alert flag
  const lt = await emit(rs, 'rider_create_bid', { pickupLandmarkId: a._id, dropLandmarkId: farLm._id, vehicleType: 'E_BIKE' });
  assert.ok(lt.ok, JSON.stringify(lt));
  await wait(250);
  assert.strictEqual(fav.got.at(-1).longTrip, true);
  await emit(rs, 'cancel_ride', { rideId: lt.ride._id });

  // going home: save home once, then 45-minute filter
  assert.strictEqual((await api('PUT', '/api/drivers/heading', { goingHome: true }, other.tok)).body.code, 'NO_HOME');
  await api('PUT', '/api/drivers/home', { lat: 22.62, lng: 88.45, name: 'Ghuni' }, other.tok);
  const h = (await api('PUT', '/api/drivers/heading', { goingHome: true }, other.tok)).body.heading;
  assert.strictEqual(h.home, true);
  assert.strictEqual(h.name, 'Ghuni');
  const mins = (new Date(h.until).getTime() - Date.now()) / 60000;
  assert.ok(mins > 44 && mins <= 45, String(mins));

  // admin limits are validated
  const lim = await api('PUT', '/api/admin/pricing', { driverRates: { BIKE: { minBase: 50, maxBase: 10 } } }, admin);
  assert.strictEqual(lim.status, 400);
  const ok = await api('PUT', '/api/admin/pricing', { outstation: { limits: { CAB: { min: 11, max: 15 } }, nightMin: 250, nightMax: 300, kmPerDay: 250 } }, admin);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  assert.strictEqual(ok.body.pricing.outstation.limits.CAB.max, 15);

  fav.s.close();
  other.s.close();
  rs.close();
});

test('5-ride streak voucher: one voucher every N rides, each used once', async () => {
  const { User } = Models;
  const admin = await adminToken();
  const cp = await api('POST', '/api/admin/coupons', { partner: 'Ghuni Cafe', title: 'Free tea', code: 'TEA5', unlockType: 'RIDES', unlockCount: 5, repeat: true }, admin);
  assert.strictEqual(cp.status, 201, JSON.stringify(cp.body));
  const r = await register('RIDER');
  await User.updateOne({ _id: r.body.user._id }, { $set: { totalRides: 12 } });
  let list = (await api('GET', '/api/coupons', null, r.body.token)).body.coupons;
  let v = list.find((x) => x.partner === 'Ghuni Cafe');
  assert.deepStrictEqual([v.repeat, v.available, v.progress, v.code], [true, 2, 2, 'TEA5']);
  assert.ok((await api('POST', `/api/coupons/${v._id}/use`, {}, r.body.token)).body.usedAt);
  assert.ok((await api('POST', `/api/coupons/${v._id}/use`, {}, r.body.token)).body.usedAt);
  const third = await api('POST', `/api/coupons/${v._id}/use`, {}, r.body.token);
  assert.strictEqual(third.body.code, 'NOT_UNLOCKED');
  v = (await api('GET', '/api/coupons', null, r.body.token)).body.coupons.find((x) => x.partner === 'Ghuni Cafe');
  assert.deepStrictEqual([v.available, v.usedCount, v.unlocked], [0, 2, false]);
});
