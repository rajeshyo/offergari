/**
 * Driver documents + admin approval, vehicle-change requests, forgot password,
 * admin payment settings, and the rider's exact pickup GPS / live location.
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
  const type = res.headers.get('content-type') || '';
  return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()), type };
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

/** Smallest thing that passes the JPEG magic-byte check. */
const JPEG = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0xff, 0xd9]).toString('base64');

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

async function adminToken() {
  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  const r = await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' });
  return r.body.token;
}

test('documents -> admin approve unlocks going online; vehicle change; settings; forgot password; GPS', async (t) => {
  const { Landmark } = Models;
  const admin = await adminToken();
  const axis = await Landmark.create({ zone: 'AA-I', name: 'Axis Mall Gate 1', lat: 22.5793, lng: 88.4634 });
  const eco = await Landmark.create({ zone: 'AA-II', name: 'Eco Park Gate 1', lat: 22.603, lng: 88.4672 });

  const reg = await api('POST', '/api/auth/register', {
    name: 'Rahul  Das',
    phone: '9830000010',
    password: 'secret1',
    role: 'DRIVER',
    vehicleType: 'BIKE',
    vehicleNumber: 'WB 02 AB 1111',
    upiId: 'rahul@okaxis',
  });
  assert.strictEqual(reg.status, 201, JSON.stringify(reg.body));
  let dtok = reg.body.token;
  assert.strictEqual(reg.body.user.verificationStatus, 'NOT_SUBMITTED');

  // --- not approved: cannot go online ---
  let ds = await sock(dtok);
  t.after(() => ds.close());
  let r = await emit(ds, 'driver_status_update', { lat: 22.58, lng: 88.464, isOnline: true });
  assert.strictEqual(r.code, 'NOT_VERIFIED');

  // --- upload documents ---
  r = await api('POST', '/api/drivers/documents', { type: 'DL', image: 'data:text/plain;base64,aGk=' }, dtok);
  assert.strictEqual(r.status, 400, 'non-image rejected');
  r = await api('POST', '/api/drivers/documents', { type: 'DL', image: JPEG }, dtok);
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  assert.strictEqual(r.body.status, 'NOT_SUBMITTED', 'still missing RC + ID');
  await api('POST', '/api/drivers/documents', { type: 'RC', image: JPEG }, dtok);
  r = await api('POST', '/api/drivers/documents', { type: 'ID', image: JPEG }, dtok);
  assert.strictEqual(r.body.status, 'PENDING', 'all required docs in -> waiting for admin');

  // admin sees it in the pending list and can view the photo
  r = await api('GET', '/api/admin/drivers?status=pending', null, admin);
  const row = r.body.items.find((d) => d.phone === '9830000010');
  assert.ok(row && row.documentCount === 3);
  const docs = await api('GET', `/api/admin/drivers/${row._id}/documents`, null, admin);
  const dl = docs.body.documents.find((d) => d.type === 'DL');
  assert.ok(!('image' in dl), 'list has no image bytes');
  const img = await api('GET', `/api/admin/documents/${dl._id}/image`, null, admin);
  assert.strictEqual(img.status, 200);
  assert.match(img.type, /image\/jpeg/);

  // reject one doc -> driver re-uploads -> pending again
  r = await api('POST', `/api/admin/drivers/${row._id}/reject`, { note: 'DL photo is blurry', rejectTypes: ['DL'] }, admin);
  assert.strictEqual(r.body.item.verificationStatus, 'REJECTED');
  r = await api('GET', '/api/drivers/documents', null, dtok);
  assert.strictEqual(r.body.note, 'DL photo is blurry');
  assert.strictEqual(r.body.documents.find((d) => d.type === 'DL').status, 'REJECTED');
  r = await api('POST', '/api/drivers/documents', { type: 'DL', image: JPEG }, dtok);
  assert.strictEqual(r.body.status, 'PENDING');

  // approve -> can go online, docs are locked
  const changed = once(ds, 'verification_changed');
  r = await api('PATCH', `/api/admin/drivers/${row._id}/verify`, { isVerified: true }, admin);
  assert.strictEqual(r.body.item.verificationStatus, 'APPROVED');
  assert.strictEqual((await changed).status, 'APPROVED');
  r = await api('POST', '/api/drivers/documents', { type: 'DL', image: JPEG }, dtok);
  assert.strictEqual(r.body.code, 'DOCS_LOCKED');
  r = await emit(ds, 'driver_status_update', { lat: 22.5795, lng: 88.4636, isOnline: true });
  assert.ok(r.ok, JSON.stringify(r));

  // --- registration details are read-only ---
  r = await api('PATCH', '/api/auth/me', { vehicleNumber: 'HACKED', name: 'Rahul Das', photo: JPEG }, dtok);
  assert.strictEqual(r.body.user.vehicleNumber, 'WB 02 AB 1111');
  assert.ok(r.body.user.photoUrl.startsWith('data:image/jpeg'));

  // --- vehicle change via admin approval ---
  r = await api('POST', '/api/drivers/vehicle-change', { vehicleType: 'CAB', vehicleNumber: 'wb 06 c 2222', rcImage: JPEG }, dtok);
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  r = await api('POST', '/api/drivers/vehicle-change', { vehicleType: 'AUTO', vehicleNumber: 'WB 01 X 1' }, dtok);
  assert.strictEqual(r.body.code, 'CHANGE_PENDING');
  const list = await api('GET', '/api/admin/vehicle-changes?status=PENDING', null, admin);
  assert.strictEqual(list.body.items.length, 1);
  assert.ok(list.body.items[0].hasRc);
  r = await api('POST', `/api/admin/vehicle-changes/${list.body.items[0]._id}/approve`, null, admin);
  assert.strictEqual(r.body.driver.vehicleType, 'CAB');
  assert.strictEqual(r.body.driver.vehicleNumber, 'WB 06 C 2222');

  // --- admin payment settings feed /api/config ---
  r = await api('PUT', '/api/admin/settings', { companyUpiId: 'bad upi' }, admin);
  assert.strictEqual(r.status, 400);
  r = await api('PUT', '/api/admin/settings', { companyUpiId: 'offergari@okhdfcbank', companyUpiName: 'OfferGari', supportWhatsApp: '9876543210' }, admin);
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  r = await api('GET', '/api/config');
  assert.strictEqual(r.body.companyUpiId, 'offergari@okhdfcbank');
  assert.strictEqual(r.body.supportWhatsApp, '919876543210');

  // --- forgot password: name (any spacing/case) + plate for drivers ---
  r = await api('POST', '/api/auth/forgot-password', { phone: '9830000010', name: 'rahul das', newPassword: 'newpass1' });
  assert.strictEqual(r.body.code, 'NEED_VEHICLE');
  r = await api('POST', '/api/auth/forgot-password', { phone: '9830000010', name: 'Someone Else', vehicleNumber: 'WB06C2222', newPassword: 'newpass1' });
  assert.strictEqual(r.body.code, 'DETAILS_MISMATCH');
  r = await api('POST', '/api/auth/forgot-password', { phone: '9830000010', name: ' rahul   DAS ', vehicleNumber: 'wb06c2222', newPassword: 'newpass1' });
  assert.strictEqual(r.status, 200, JSON.stringify(r.body));
  // the reset signed the old device out
  r = await api('GET', '/api/auth/me', null, dtok);
  assert.strictEqual(r.status, 401);
  assert.strictEqual(r.body.code, 'SESSION_REPLACED');
  r = await api('POST', '/api/auth/login', { phone: '9830000010', password: 'newpass1' });
  assert.strictEqual(r.status, 200);
  dtok = r.body.token;
  ds.close();
  ds = await sock(dtok);
  r = await api('POST', '/api/auth/change-password', { currentPassword: 'wrong', newPassword: 'x23456' }, dtok);
  assert.strictEqual(r.status, 400);

  // --- rider exact pickup GPS + live location to the driver ---
  const rider = await api('POST', '/api/auth/register', { name: 'Riya', phone: '9830000011', password: 'secret1' });
  const rs = await sock(rider.body.token);
  t.after(() => rs.close());
  await emit(ds, 'driver_status_update', { lat: 22.5795, lng: 88.4636, isOnline: true }); // now a CAB
  const alert = once(ds, 'incoming_ride_alert');
  r = await emit(rs, 'rider_create_bid', {
    pickupLandmarkId: axis._id,
    dropLandmarkId: eco._id,
    vehicleType: 'CAB',
    pickupLat: 22.5801,
    pickupLng: 88.4641,
    pickupAccuracy: 12,
  });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.ride.pickupGps.lat, 22.5801);
  const a = await alert;
  assert.strictEqual(a.hasExactPickup, true);
  assert.ok(!a.pickupGps, 'exact GPS is not sent to every nearby driver');

  const confirmed = once(ds, 'ride_confirmed');
  r = await emit(ds, 'accept_ride', { rideId: a.rideId });
  assert.ok(r.ok, JSON.stringify(r));
  const forDriver = await confirmed;
  assert.strictEqual(forDriver.pickupGps.lat, 22.5801, 'assigned driver gets the exact pin');

  const live = once(ds, 'rider_location');
  r = await emit(rs, 'rider_location', { rideId: a.rideId, lat: 22.5803, lng: 88.4644, accuracy: 9 });
  assert.ok(r.ok && r.shared);
  const loc = await live;
  assert.strictEqual(loc.lat, 22.5803);
  assert.ok(loc.distanceKm < 1);

  // far-away GPS (booking for someone else) is not attached
  await api('POST', `/api/rides/${a.rideId}/cancel`, { reason: 'test' }, rider.body.token);
  await Models.Ride.updateMany({}, { $set: { status: 'CANCELLED' } });
  r = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'CAB', pickupLat: 22.7, pickupLng: 88.3 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.strictEqual(r.ride.pickupGps, null);
});
