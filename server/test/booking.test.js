/**
 * Single-device login, scheduled rides, parcel (bike) booking and place requests.
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';
process.env.GEO_OFFLINE = '1'; // never call OpenStreetMap services from tests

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

async function readyDriver(phone, vehicleType) {
  const r = await api('POST', '/api/auth/register', {
    name: 'Driver ' + phone.slice(-2),
    phone,
    password: 'secret1',
    role: 'DRIVER',
    vehicleType,
    vehicleNumber: 'WB 02 AB ' + phone.slice(-4),
    upiId: 'd' + phone.slice(-2) + '@okaxis',
  });
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  await Models.User.updateOne(
    { phone },
    { $set: { isVerified: true, verificationStatus: 'APPROVED', passExpiryDate: new Date(Date.now() + 86400000) } }
  );
  return r.body.token;
}

test('one device per account', async (t) => {
  await api('POST', '/api/auth/register', { name: 'Solo', phone: '9830000101', password: 'secret1' });
  const a = await api('POST', '/api/auth/login', { phone: '9830000101', password: 'secret1' });
  const s1 = await sock(a.body.token);
  t.after(() => s1.close());
  const kicked = once(s1, 'session_replaced');
  const b = await api('POST', '/api/auth/login', { phone: '9830000101', password: 'secret1' });
  assert.strictEqual(b.status, 200);
  await kicked;

  let r = await api('GET', '/api/auth/me', null, a.body.token);
  assert.strictEqual(r.status, 401);
  assert.strictEqual(r.body.code, 'SESSION_REPLACED');
  r = await api('GET', '/api/auth/me', null, b.body.token);
  assert.strictEqual(r.status, 200);
  assert.ok(!('activeSessionId' in r.body.user));

  // old token cannot open a socket any more
  await assert.rejects(sock(a.body.token));
  const s2 = await sock(b.body.token);
  s2.close();
});

test('scheduled ride, parcel booking, place requests', async (t) => {
  const { Landmark, Ride } = Models;
  const axis = await Landmark.create({ zone: 'AA-I', name: 'Axis Mall Gate 1', lat: 22.5793, lng: 88.4634 });
  const eco = await Landmark.create({ zone: 'AA-II', name: 'Eco Park Gate 1', lat: 22.603, lng: 88.4672 });

  const rider = await api('POST', '/api/auth/register', { name: 'Riya', phone: '9830000201', password: 'secret1' });
  const rtok = rider.body.token;
  const rs = await sock(rtok);
  t.after(() => rs.close());

  const btok = await readyDriver('9830000202', 'BIKE');
  const bs = await sock(btok);
  t.after(() => bs.close());
  let r = await emit(bs, 'driver_status_update', { lat: 22.58, lng: 88.464, isOnline: true });
  assert.ok(r.ok, JSON.stringify(r));

  // --- scheduling rules ---
  const soon = new Date(Date.now() + 5 * 60000).toISOString();
  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'CAB', scheduledAt: soon });
  assert.strictEqual(r.code, 'SCHEDULE_TOO_SOON');
  const far = new Date(Date.now() + 9 * 86400000).toISOString();
  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'CAB', scheduledAt: far });
  assert.strictEqual(r.code, 'SCHEDULE_TOO_FAR');

  const at = new Date(Date.now() + 60 * 60000).toISOString();
  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE', scheduledAt: at });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.scheduled, true);
  assert.strictEqual(r.ride.status, 'SCHEDULED');
  const schedId = r.ride._id;

  r = await api('GET', '/api/rides/scheduled', null, rtok);
  assert.strictEqual(r.body.items.length, 1);
  r = await api('GET', '/api/rides/current', null, rtok);
  assert.strictEqual(r.body.ride, null, 'a scheduled booking is not the current ride');

  // --- parcel: bike only, receiver required, phone hidden from the alert ---
  r = await emit(rs, 'rider_create_bid', { serviceType: 'PARCEL', pickupLandmarkId: axis._id, dropLandmarkId: eco._id, parcel: { itemType: 'FOOD' } });
  assert.strictEqual(r.code, 'PARCEL_RECEIVER');
  const alert = once(bs, 'incoming_ride_alert');
  r = await emit(rs, 'rider_create_bid', {
    serviceType: 'PARCEL',
    vehicleType: 'CAB',
    pickupLandmarkId: axis._id,
    dropLandmarkId: eco._id,
    parcel: { itemType: 'DOCUMENTS', description: 'A4 envelope', receiverName: 'Amit', receiverPhone: '98300 00999' },
  });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.ride.vehicleType, 'BIKE');
  assert.strictEqual(r.ride.serviceType, 'PARCEL');
  const a = await alert;
  assert.strictEqual(a.serviceType, 'PARCEL');
  assert.strictEqual(a.parcel.itemType, 'DOCUMENTS');
  assert.ok(!a.parcel.receiverPhone, 'receiver phone hidden until accepted');

  const confirmed = once(bs, 'ride_confirmed');
  r = await emit(bs, 'accept_ride', { rideId: a.rideId });
  assert.ok(r.ok, JSON.stringify(r));
  const job = await confirmed;
  assert.strictEqual(job.parcel.receiverPhone, '9830000999');

  // finish the parcel so the rider is free
  await Ride.updateOne({ _id: a.rideId }, { $set: { status: 'COMPLETED', completedAt: new Date() } });

  // --- scheduled ride becomes a live search ~10 min before ---
  await Ride.updateOne({ _id: schedId }, { $set: { scheduledAt: new Date(Date.now() + 8 * 60000) } });
  const started = once(rs, 'scheduled_ride_started');
  const alert2 = once(bs, 'incoming_ride_alert');
  await require('../src/services/rideService').dispatchDueScheduled();
  const st = await started;
  assert.strictEqual(st.ride.status, 'BIDDING');
  assert.ok(st.driversAlerted >= 1);
  assert.ok((await alert2).scheduledAt);
  r = await api('POST', `/api/rides/${schedId}/cancel`, {}, rtok);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));

  // scheduled rides can be cancelled while still scheduled
  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'BIKE', scheduledAt: at });
  r = await api('POST', `/api/rides/${r.ride._id}/cancel`, {}, rtok);
  assert.strictEqual(r.body.ride.status, 'CANCELLED');
  assert.strictEqual(r.body.penalty, false);

  // --- place requests ---
  r = await api('POST', '/api/places/requests', { name: 'Axis Mall', lat: 22.5794, lng: 88.4635 }, rtok);
  assert.strictEqual(r.body.status, 'EXISTS');
  r = await api('POST', '/api/places/requests', { name: 'Far', lat: 19.07, lng: 72.87 }, rtok);
  assert.strictEqual(r.body.code, 'PLACE_OUTSIDE');
  r = await api('POST', '/api/places/requests', { name: 'Shanti Apartment Gate', lat: 22.59, lng: 88.47, zone: 'AA-I' }, rtok);
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  r = await api('POST', '/api/places/requests', { name: 'Shanti Apt', lat: 22.5905, lng: 88.4703 }, btok);
  assert.strictEqual(r.body.status, 'MERGED');
  assert.strictEqual(r.body.request.votes, 2);
  r = await api('GET', '/api/places/requests/mine', null, btok);
  assert.strictEqual(r.body.items.length, 1);

  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  const admin = (await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' })).body.token;
  r = await api('GET', '/api/admin/stats', null, admin);
  assert.strictEqual(r.body.pendingPlaces, 1);
  r = await api('GET', '/api/admin/place-requests', null, admin);
  const pr = r.body.items[0];
  const update = once(rs, 'place_request_update');
  r = await api('POST', `/api/admin/place-requests/${pr._id}/approve`, { zone: 'AA-I' }, admin);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual((await update).status, 'APPROVED');
  r = await api('GET', '/api/landmarks?zone=AA-I', null, rtok);
  assert.ok(JSON.stringify(r.body).includes('Shanti Apartment Gate'));
});

test('exact map pins for pickup and drop: names, fares, driver alert, area check', async (t) => {
  const { Landmark } = Models;
  await Landmark.create({ zone: 'AA-II', name: 'City Centre 2', bnName: 'সিটি সেন্টার ২', lat: 22.5866, lng: 88.471 });
  const rider = await api('POST', '/api/auth/register', { name: 'Pinny', phone: '9830000301', password: 'secret1' });
  const rtok = rider.body.token;
  const rs = await sock(rtok);
  t.after(() => rs.close());
  const dtok = await readyDriver('9830000302', 'CAB');
  const ds = await sock(dtok);
  t.after(() => ds.close());
  let r = await emit(ds, 'driver_status_update', { lat: 22.5795, lng: 88.4637, isOnline: true });
  assert.ok(r.ok, JSON.stringify(r));

  const pickupPoint = { lat: 22.5798, lng: 88.4638 }; // ~70 m from Axis Mall Gate 1
  const dropPoint = { lat: 22.5874, lng: 88.4716 }; // ~110 m from City Centre 2

  // fare estimate works with pins (and with a pin + a saved place)
  r = await api('GET', `/api/fares/estimate?pickupLat=${pickupPoint.lat}&pickupLng=${pickupPoint.lng}&dropLat=${dropPoint.lat}&dropLng=${dropPoint.lng}`, null, rtok);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.ok(r.body.distanceKm > 1 && r.body.distanceKm < 3, String(r.body.distanceKm));
  const cab = r.body.estimates.find((e) => e.vehicleType === 'CAB');
  const cc2 = await Landmark.findOne({ name: 'City Centre 2' });
  r = await api('GET', `/api/fares/estimate?pickupLat=${pickupPoint.lat}&pickupLng=${pickupPoint.lng}&dropId=${cc2._id}`, null, rtok);
  assert.strictEqual(r.status, 200);

  // outside the area / same spot are refused
  r = await api('GET', `/api/fares/estimate?pickupLat=22.0&pickupLng=88.0&dropLat=${dropPoint.lat}&dropLng=${dropPoint.lng}`, null, rtok);
  assert.strictEqual(r.status, 400);
  assert.strictEqual(r.body.code, 'OUT_OF_AREA');
  r = await emit(rs, 'rider_create_bid', { pickupPoint, dropPoint: { lat: 22.57982, lng: 88.46381 }, vehicleType: 'CAB' });
  assert.match(r.error || '', /differ/);

  // book with pins: exact coordinates kept, readable names from the nearest saved place
  const alert = once(ds, 'incoming_ride_alert');
  r = await emit(rs, 'rider_create_bid', { pickupPoint, dropPoint, vehicleType: 'CAB', offeredFare: cab.recommendedFare });
  assert.ok(r.ok, JSON.stringify(r));
  const p = r.ride.pickupLandmark;
  const d = r.ride.dropLandmark;
  assert.strictEqual(p.lat, pickupPoint.lat);
  assert.strictEqual(p.lng, pickupPoint.lng);
  assert.strictEqual(p.pin, true);
  assert.strictEqual(p.name, 'Near Axis Mall Gate 1');
  assert.strictEqual(p.zone, 'AA-I');
  assert.strictEqual(d.name, 'Near City Centre 2');
  assert.strictEqual(d.bnName, 'সিটি সেন্টার ২-এর কাছে');
  const a = await alert;
  const ar = a.ride || a;
  assert.strictEqual((ar.pickupLandmark || ar.pickup).lat, pickupPoint.lat, 'driver gets the exact pickup pin');
  await emit(rs, 'cancel_ride', { rideId: r.ride._id });
});

test('a pin within 40 m of a saved place takes its exact name', async () => {
  const stops = require('../src/services/stops');
  const s = await stops.resolveStop({ point: { lat: 22.57931, lng: 88.46342 } }, 'pickup');
  assert.strictEqual(s.name, 'Axis Mall Gate 1');
  assert.strictEqual(s.pin, true);
  assert.strictEqual(s.lat, 22.57931);
});

test('outstation: cabs only, one way and round trip fares, booking, driver alert', async (t) => {
  const rider = await api('POST', '/api/auth/register', { name: 'Outa', phone: '9830000401', password: 'secret1' });
  const rtok = rider.body.token;
  const rs = await sock(rtok);
  t.after(() => rs.close());
  const dtok = await readyDriver('9830000402', 'CAB_AC');
  const ds = await sock(dtok);
  t.after(() => ds.close());
  let r = await emit(ds, 'driver_status_update', { lat: 22.5795, lng: 88.4637, isOnline: true });
  assert.ok(r.ok, JSON.stringify(r));

  const pickupPoint = { lat: 22.5798, lng: 88.4638 }; // New Town
  const bolpur = { lat: 23.6611, lng: 87.6962 }; // far outside our place list: allowed for outstation
  const q = `trip=OUTSTATION&pickupLat=${pickupPoint.lat}&pickupLng=${pickupPoint.lng}&dropLat=${bolpur.lat}&dropLng=${bolpur.lng}`;

  // one way: only the 3 cabs, outstation per-km rate (offline: straight line x 1.3)
  r = await api('GET', `/api/fares/estimate?${q}`, null, rtok);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.deepStrictEqual(r.body.estimates.map((e) => e.vehicleType), ['CAB', 'CAB_AC', 'CAB_XL']);
  const km = r.body.distanceKm;
  assert.ok(km > 150 && km < 220, String(km));
  const ac = r.body.estimates.find((e) => e.vehicleType === 'CAB_AC');
  assert.strictEqual(ac.recommendedFare, Math.round((km * 14) / 10) * 10);
  assert.strictEqual(r.body.drop.name, 'Pinned location'); // no map service in tests

  // round trip, 2 nights: both ways (at least 250 km per day) + ₹300 per night
  const start = new Date(Date.now() + 3 * 3600 * 1000);
  const ret = new Date(start.getTime() + 2 * 86400000);
  r = await api('GET', `/api/fares/estimate?${q}&roundTrip=1&startAt=${start.toISOString()}&returnAt=${ret.toISOString()}`, null, rtok);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  assert.strictEqual(r.body.nights, 2);
  const acRt = r.body.estimates.find((e) => e.vehicleType === 'CAB_AC');
  assert.ok(acRt.days >= 3, String(acRt.days));
  assert.strictEqual(acRt.recommendedFare, Math.round((Math.max(km * 2, 250 * acRt.days) * 14 + 600) / 10) * 10);

  // refused: round trip without return, a bike, a city-length trip
  r = await api('GET', `/api/fares/estimate?${q}&roundTrip=1`, null, rtok);
  assert.strictEqual(r.body.code, 'RETURN_REQUIRED');
  r = await emit(rs, 'rider_create_bid', { tripType: 'OUTSTATION', pickupPoint, dropPoint: bolpur, vehicleType: 'BIKE' });
  assert.match(r.error || '', /Cab/);
  r = await api('GET', `/api/fares/estimate?trip=OUTSTATION&pickupLat=${pickupPoint.lat}&pickupLng=${pickupPoint.lng}&dropLat=22.5874&dropLng=88.4716`, null, rtok);
  assert.strictEqual(r.body.code, 'TOO_SHORT');

  // book one way Cab AC: the AC cab driver gets an outstation alert
  const alert = once(ds, 'incoming_ride_alert');
  r = await emit(rs, 'rider_create_bid', { tripType: 'OUTSTATION', pickupPoint, dropPoint: bolpur, vehicleType: 'CAB_AC', offeredFare: ac.recommendedFare });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.ride.tripType, 'OUTSTATION');
  assert.strictEqual(r.ride.outstation.roundTrip, false);
  assert.strictEqual(r.ride.dropLandmark.lat, bolpur.lat);
  const a = await alert;
  assert.strictEqual(a.tripType, 'OUTSTATION');
  assert.strictEqual(a.drop.lat, bolpur.lat);
  await emit(rs, 'cancel_ride', { rideId: r.ride._id });

  // city rides are unchanged: Bolpur as a city drop is still outside the area
  r = await emit(rs, 'rider_create_bid', { pickupPoint, dropPoint: bolpur, vehicleType: 'CAB' });
  assert.match(r.error || '', /outside/);
});
