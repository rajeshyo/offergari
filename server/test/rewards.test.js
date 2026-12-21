/**
 * Recharge chart (4 passes per vehicle, admin-editable), 4-hour shift pass, referral codes
 * (driver days, rider late-cancel waivers + VIP), partner coupons and web push subscriptions.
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

let phoneN = 7000000000;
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

test('recharge chart: 4 passes per vehicle, admin edits prices, 4-hour shift starts on going online', async () => {
  const admin = await adminToken();
  const d = await register('DRIVER');
  assert.strictEqual(d.status, 201);
  const tok = d.body.token;

  // Both Toto types use the Toto row of the chart.
  let dash = await api('GET', '/api/drivers/dashboard', null, tok);
  const list = dash.body.pass.planList;
  assert.deepStrictEqual(list.map((p) => [p.key, p.price]), [['SHIFT4', 9], ['DAY', 25], ['WEEK', 129], ['MONTH', 399]]);
  assert.ok(dash.body.pass.plans.MONTH, 'old apps still get plans keyed by name');

  // Admin changes the Toto 24-hour price -> every Toto driver sees it at once.
  let r = await api('PUT', '/api/admin/pricing', { passPrices: { TOTO: { DAY: 27 } }, cityRates: { BIKE: { perKm: 8 } }, outstation: { rates: { CAB: 13 } } }, admin);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.pricing.passPrices.TOTO.DAY, 27);
  dash = await api('GET', '/api/drivers/dashboard', null, tok);
  assert.strictEqual(dash.body.pass.planList.find((p) => p.key === 'DAY').price, 27);
  const cfg = await api('GET', '/api/config');
  assert.strictEqual(cfg.body.outstation.rates.CAB, 13);
  // City fares: the rider app's rate card and the fare estimate both use the new per-km rate.
  assert.strictEqual(cfg.body.rateCard.BIKE.perKm, 8);
  r = await api('PUT', '/api/admin/pricing', { cityRates: { BIKE: { base: 30, perKm: 10, min: 50 } } }, admin);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  const { calculateFare } = require('../src/utils/pricing');
  const at = new Date('2026-12-16T06:00:00Z'); // daytime IST, no night surge
  assert.strictEqual(calculateFare('BIKE', 10, at).recommendedFare, 130, 'base 30 + 10/km x 10 km');
  assert.strictEqual(calculateFare('BIKE', 1, at).recommendedFare, 50, 'never below the minimum');
  assert.deepStrictEqual((await api('GET', '/api/config')).body.rateCard.BIKE, { ...cfg.body.rateCard.BIKE, base: 30, perKm: 10, min: 50 });
  r = await api('PUT', '/api/admin/pricing', { passPrices: { TOTO: { DAY: -5 } } }, admin);
  assert.strictEqual(r.status, 400);
  r = await api('POST', '/api/admin/pricing/reset', {}, admin);
  assert.strictEqual(r.body.pricing.passPrices.TOTO.DAY, 25);
  assert.strictEqual(r.body.pricing.cityRates.BIKE.perKm, 7);

  // Buy a 4-hour shift: price comes from the chart, approve banks it.
  const { User } = Models;
  await User.updateOne({ _id: d.body.user._id }, { $set: { isVerified: true, passExpiryDate: new Date(Date.now() - 1000) } });
  r = await api('POST', '/api/drivers/pass-requests', { plan: 'SHIFT4', utr: 'UTR4HOUR01' }, tok);
  assert.strictEqual(r.status, 201);
  assert.strictEqual(r.body.request.amount, 9);
  r = await api('POST', `/api/admin/pass-requests/${r.body.request._id}/approve`, {}, admin);
  assert.strictEqual(r.status, 200);
  let u = await User.findById(d.body.user._id);
  assert.strictEqual(u.shiftPasses, 1);
  assert.ok(u.passExpiryDate < new Date(), 'shift is banked, not started');

  // Going online starts the 4 hours.
  const s = await sock(tok);
  const notes = [];
  s.on('notify', (n) => notes.push(n));
  const on = await emit(s, 'driver_status_update', { lat: 22.58, lng: 88.46, isOnline: true });
  assert.ok(on.ok, JSON.stringify(on));
  u = await User.findById(d.body.user._id);
  assert.strictEqual(u.shiftPasses, 0);
  const left = u.passExpiryDate.getTime() - Date.now();
  assert.ok(left > 3.9 * 3600e3 && left <= 4 * 3600e3, `about 4 h left, got ${left}`);
  await wait(200);
  assert.ok(notes.some((n) => n.type === 'SHIFT_STARTED'));
  s.close();

  // A 30-day pass adds 30 days on top of what is left.
  r = await api('POST', '/api/drivers/pass-requests', { plan: 'MONTH', utr: 'UTRMONTH01' }, tok);
  assert.strictEqual(r.body.request.amount, 399);
  await api('POST', `/api/admin/pass-requests/${r.body.request._id}/approve`, {}, admin);
  const u2 = await User.findById(d.body.user._id);
  const added = u2.passExpiryDate.getTime() - u.passExpiryDate.getTime();
  assert.ok(Math.abs(added - 30 * 86400e3) < 5000);
});

test('driver referral: code at sign-up, +3 days after approval and 3 trips, only once', async () => {
  const { User } = Models;
  const admin = await adminToken();
  const ref = await register('DRIVER');
  const code = ref.body.user.referralCode;
  assert.match(code, /^[A-Z2-9]{6}$/);

  // Wrong code / wrong role -> clear error.
  assert.strictEqual((await register('DRIVER', { referralCode: 'ZZZZZZ' })).body.code, 'BAD_REFERRAL');
  // A rider using a DRIVER's code is not a referral: that driver becomes the rider's favourite driver.
  const viaQr = await register('RIDER', { referralCode: code });
  assert.strictEqual(viaQr.status, 201, JSON.stringify(viaQr.body));
  assert.strictEqual(String((await Models.User.findById(viaQr.body.user._id)).favoriteDriverId), String(ref.body.user._id));

  const friend = await register('DRIVER', { referralCode: code.toLowerCase() });
  assert.strictEqual(friend.status, 201);
  const before = (await User.findById(ref.body.user._id)).passExpiryDate.getTime();

  let me = await api('GET', '/api/referrals/me', null, ref.body.token);
  assert.strictEqual(me.body.code, code);
  assert.strictEqual(me.body.joined, 1);
  assert.strictEqual(me.body.friends[0].state, 'PENDING');

  // 3 trips but not approved: nothing yet. Approval then rewards.
  await User.updateOne({ _id: friend.body.user._id }, { $set: { totalRides: 3 } });
  assert.strictEqual(await require('../src/services/referrals').checkDriver(friend.body.user._id), false);
  const r = await api('PATCH', `/api/admin/drivers/${friend.body.user._id}/verify`, { isVerified: true }, admin);
  assert.strictEqual(r.status, 200);
  await wait(300);
  const after = (await User.findById(ref.body.user._id)).passExpiryDate.getTime();
  assert.ok(Math.abs(after - before - 3 * 86400e3) < 5000, 'referrer got +3 days');
  // Second trigger does nothing.
  assert.strictEqual(await require('../src/services/referrals').checkDriver(friend.body.user._id), false);

  me = await api('GET', '/api/referrals/me', null, ref.body.token);
  assert.strictEqual(me.body.rewarded, 1);
  assert.strictEqual(me.body.friends[0].state, 'REWARDED');
  const list = await api('GET', '/api/admin/referrals', null, admin);
  assert.ok(list.body.items.some((i) => i._id === friend.body.user._id && i.referredBy.referralCode === code));
});

test('rider referral: waiver every 2 friends skips the late-cancel fee; VIP every 3; coupons unlock', async () => {
  const { User, Ride } = Models;
  const referrals = require('../src/services/referrals');
  const admin = await adminToken();
  const ref = await register('RIDER');
  const code = ref.body.user.referralCode;

  // Partner coupons.
  let c = await api('POST', '/api/admin/coupons', { partner: 'Tea Stall', title: '10% off', code: 'TEA10', unlockType: 'REFERRALS', unlockCount: 2 }, admin);
  assert.strictEqual(c.status, 201);
  await api('POST', '/api/admin/coupons', { partner: 'Bakery', title: 'Free cookie', code: 'COOKIE', unlockType: 'FREE' }, admin);
  let coupons = (await api('GET', '/api/coupons', null, ref.body.token)).body.coupons;
  assert.strictEqual(coupons.find((x) => x.partner === 'Tea Stall').code, null, 'locked coupon hides its code');
  assert.strictEqual(coupons.find((x) => x.partner === 'Bakery').code, 'COOKIE');

  const friends = [];
  for (let i = 0; i < 3; i++) friends.push(await register('RIDER', { referralCode: code }));
  for (const f of friends) {
    await User.updateOne({ _id: f.body.user._id }, { $set: { totalRides: 1 } });
    assert.strictEqual(await referrals.checkRider(f.body.user._id), true);
  }
  let u = await User.findById(ref.body.user._id);
  assert.strictEqual(u.cancelWaivers, 1, '2 friends -> 1 waiver');
  assert.ok(u.vipUntil > new Date(Date.now() + 29 * 86400e3), '3 friends -> VIP 30 days');
  coupons = (await api('GET', '/api/coupons', null, ref.body.token)).body.coupons;
  assert.strictEqual(coupons.find((x) => x.partner === 'Tea Stall').code, 'TEA10');

  // VIP shows on the driver alert.
  const { alertPayload } = require('../src/services/dispatch');
  const lm = { name: 'A', lat: 22.5, lng: 88.4 };
  const ride = await Ride.create({ riderId: u._id, vehicleType: 'BIKE', pickupLandmark: lm, dropLandmark: { ...lm, name: 'B' }, offeredFare: 50, distanceKm: 2, status: 'BIDDING' });
  assert.strictEqual(alertPayload(ride, u, 1).riderVip, true);

  // Late cancel (accepted 10 min ago) uses the waiver instead of the ₹30 fee.
  const drv = await register('DRIVER');
  await Ride.updateOne({ _id: ride._id }, { $set: { status: 'ACCEPTED', driverId: drv.body.user._id, acceptedAt: new Date(Date.now() - 10 * 60e3) } });
  const out = await require('../src/services/rideService').cancelRide(u, { rideId: ride._id });
  assert.strictEqual(out.penalty, false);
  assert.strictEqual(out.waiverUsed, true);
  u = await User.findById(ref.body.user._id);
  assert.strictEqual(u.cancelWaivers, 0);
  assert.ok(!u.pendingPenalty);
});

test('rider-cancelled rides issue a scratch card that expires 24 hours after reveal', async () => {
  const rider = await register('RIDER');
  const { Ride, ScratchCard } = Models;
  const landmark = { name: 'A', lat: 22.5, lng: 88.4 };
  const ride = await Ride.create({
    riderId: rider.body.user._id,
    vehicleType: 'BIKE',
    pickupLandmark: landmark,
    dropLandmark: { ...landmark, name: 'B' },
    offeredFare: 50,
    distanceKm: 2,
    status: 'BIDDING',
  });

  await require('../src/services/rideService').cancelRide(
    await Models.User.findById(rider.body.user._id),
    { rideId: ride._id }
  );

  const card = await ScratchCard.findOne({ rideId: ride._id });
  assert.ok(card, 'rider cancellation creates a scratch card');
  let response = await api('GET', `/api/rides/${ride._id}/scratch-card`, null, rider.body.token);
  assert.strictEqual(response.status, 200, JSON.stringify(response.body));
  response = await api('POST', `/api/rides/${ride._id}/scratch-card/reveal`, {}, rider.body.token);
  assert.strictEqual(response.status, 200, JSON.stringify(response.body));
  const expiresIn = new Date(response.body.scratchCard.expiresAt).getTime() - Date.now();
  assert.ok(expiresIn > 23 * 60 * 60 * 1000 && expiresIn <= 24 * 60 * 60 * 1000, `expected 24-hour expiry, got ${expiresIn} ms`);

  const promotions = require('../src/services/promotions');
  const available = await promotions.availableForRider(rider.body.user._id, 0, 2);
  assert.strictEqual(available.code, response.body.scratchCard.code, 'scratch reward takes priority over the welcome promo');

  const nextRide = await Ride.create({
    riderId: rider.body.user._id,
    vehicleType: 'BIKE',
    pickupLandmark: landmark,
    dropLandmark: { ...landmark, name: 'C' },
    offeredFare: 50,
    distanceKm: 2,
  });
  await promotions.attachToRide(rider.body.user._id, 0, nextRide);
  assert.strictEqual(nextRide.promoCode, response.body.scratchCard.code);
  assert.strictEqual((await ScratchCard.findOne({ rideId: ride._id })).status, 'USED');
});

test('web push: public key, subscribe, one browser belongs to one account, bad subscription rejected', async () => {
  const key = await api('GET', '/api/push/web-key');
  assert.match(key.body.publicKey, /^[A-Za-z0-9_-]{80,}$/);
  const a = await register('RIDER');
  const b = await register('RIDER');
  const sub = { endpoint: 'https://push.example.test/abc', keys: { p256dh: 'BPk', auth: 'xyz' } };
  assert.strictEqual((await api('POST', '/api/push/web-subscribe', { subscription: sub }, a.body.token)).status, 200);
  assert.strictEqual((await api('POST', '/api/push/web-subscribe', { subscription: sub }, b.body.token)).status, 200);
  const { User } = Models;
  const ua = await User.findById(a.body.user._id).select('+webPushSubs');
  const ub = await User.findById(b.body.user._id).select('+webPushSubs');
  assert.strictEqual(ua.webPushSubs.length, 0);
  assert.strictEqual(ub.webPushSubs.length, 1);
  assert.strictEqual((await api('POST', '/api/push/web-subscribe', { subscription: { endpoint: 'http://x' } }, a.body.token)).status, 400);
  // Not leaked in the user's profile.
  const me = await api('GET', '/api/auth/me', null, b.body.token);
  assert.strictEqual(me.body.user.webPushSubs, undefined);
});
