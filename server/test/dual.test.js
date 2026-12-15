/**
 * Dual mode: a rider applies to drive part-time, admin approves, switches mode, gets rides + parcels,
 * "On my way" filter.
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

let phoneN = 7100000000;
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


const tinyJpeg = 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]).toString('base64');
const once = (s, ev, ms = 3000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout ' + ev)), ms);
    s.once(ev, (p) => (clearTimeout(t), resolve(p)));
  });

test('dual mode: apply, docs, approve with trial, switch, rides + parcels, safety checks, login tab', async () => {
  const { Landmark, Ride, User } = Models;
  const admin = await adminToken();
  const r = await register('RIDER');
  assert.strictEqual(r.status, 201);
  const tok = r.body.token;
  const id = r.body.user._id;

  const s = await api('GET', '/api/dual/status', null, tok);
  assert.strictEqual(s.body.canApply, true);
  assert.strictEqual(s.body.status, 'NOT_APPLIED');

  // Switching before applying is refused.
  assert.strictEqual((await api('POST', '/api/dual/switch', { to: 'DRIVER' }, tok)).body.code, 'NOT_PART_TIME');

  // Bike needs the helmet promise; Toto is not a part-time vehicle.
  let a = await api('POST', '/api/dual/apply', { vehicleType: 'BIKE', vehicleNumber: 'wb 02 ab 1234', upiId: 'me@okaxis' }, tok);
  assert.strictEqual(a.body.code, 'HELMET_REQUIRED');
  a = await api('POST', '/api/dual/apply', { vehicleType: 'TOTO_SHARING', vehicleNumber: 'WB02AB1234', upiId: 'me@okaxis', helmet: true }, tok);
  assert.strictEqual(a.status, 400);
  a = await api('POST', '/api/dual/apply', { vehicleType: 'BIKE', vehicleNumber: 'wb 02 ab 1234', upiId: 'me@okaxis', helmet: true }, tok);
  assert.strictEqual(a.status, 200, JSON.stringify(a.body));
  assert.deepStrictEqual(a.body.required, ['SELFIE', 'ID', 'DL', 'RC']);
  assert.strictEqual(a.body.vehicleNumber, 'WB 02 AB 1234');
  assert.strictEqual(a.body.status, 'NOT_SUBMITTED');

  // Still a rider: driver routes stay closed.
  assert.strictEqual((await api('GET', '/api/drivers/dashboard', null, tok)).status, 403);

  // E-Bike part-timers upload selfie + ID + vehicle photo instead of DL/RC.
  a = await api('POST', '/api/dual/apply', { vehicleType: 'E_BIKE', vehicleNumber: 'WB02AB1234', upiId: 'me@okaxis', helmet: true }, tok);
  assert.deepStrictEqual(a.body.required, ['SELFIE', 'ID', 'VEHICLE']);
  assert.strictEqual((await api('POST', '/api/dual/documents', { type: 'DL', image: tinyJpeg }, tok)).status, 400);
  for (const type of ['SELFIE', 'ID']) {
    const u = await api('POST', '/api/dual/documents', { type, image: tinyJpeg }, tok);
    assert.strictEqual(u.status, 201, JSON.stringify(u.body));
    assert.strictEqual(u.body.status, 'NOT_SUBMITTED');
  }
  const u = await api('POST', '/api/dual/documents', { type: 'VEHICLE', image: tinyJpeg }, tok);
  assert.strictEqual(u.body.status, 'PENDING');
  assert.strictEqual((await api('GET', '/api/dual/documents/SELFIE/image', null, tok)).status, 200);

  // Admin sees the part-timer (still in rider mode) and their documents.
  const list = await api('GET', '/api/admin/drivers?status=parttime', null, admin);
  assert.ok(list.body.items.some((d) => d._id === id && d.partTime && d.role === 'RIDER'));
  const pend = await api('GET', '/api/admin/drivers?status=pending&q=WB02', null, admin);
  assert.ok(pend.body.items.some((d) => d._id === id), 'pending list + search');
  const docs = await api('GET', `/api/admin/drivers/${id}/documents`, null, admin);
  assert.deepStrictEqual(docs.body.required, ['SELFIE', 'ID', 'VEHICLE']);

  // Not approved yet -> can't switch.
  assert.strictEqual((await api('POST', '/api/dual/switch', { to: 'DRIVER' }, tok)).body.code, 'NOT_APPROVED');

  // Approve: free trial starts and a notification arrives.
  const rs = await sock(tok);
  const note = once(rs, 'notify');
  const ap = await api('PATCH', `/api/admin/drivers/${id}/verify`, { isVerified: true }, admin);
  assert.strictEqual(ap.status, 200, JSON.stringify(ap.body));
  assert.strictEqual((await note).type, 'PARTTIME_APPROVED');
  let me = await User.findById(id);
  assert.ok(me.partTimeTrialAt && me.passExpiryDate > new Date(Date.now() + 14 * 86400e3));
  assert.strictEqual(me.role, 'RIDER');

  // An active booking as a rider blocks the switch.
  const axis = await Landmark.create({ zone: 'AA-I', name: 'Axis Mall Gate 1', lat: 22.5793, lng: 88.4634 });
  const eco = await Landmark.create({ zone: 'AA-II', name: 'Eco Park Gate 1', lat: 22.603, lng: 88.4672 });
  const salt = await Landmark.create({ zone: 'SL', name: 'Salt Lake Stadium', lat: 22.5697, lng: 88.4093 });
  let b = await emit(rs, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'CAB' });
  assert.ok(b.ok, JSON.stringify(b));
  assert.strictEqual((await api('POST', '/api/dual/switch', { to: 'DRIVER' }, tok)).body.code, 'RIDE_ACTIVE');
  await Ride.updateMany({ riderId: id }, { $set: { status: 'CANCELLED' } });

  // Rating / trip count are per mode.
  await User.updateOne({ _id: id }, { $set: { rating: 4.2, ratingCount: 7, totalRides: 9 } });
  let sw = await api('POST', '/api/dual/switch', { to: 'DRIVER' }, tok);
  assert.strictEqual(sw.status, 200, JSON.stringify(sw.body));
  assert.strictEqual(sw.body.user.role, 'DRIVER');
  assert.strictEqual(sw.body.user.totalRides, 0);
  assert.strictEqual(sw.body.user.rating, 5);
  rs.close();

  // The same token now opens driver screens; go online.
  const dash = await api('GET', '/api/drivers/dashboard', null, tok);
  assert.strictEqual(dash.status, 200);
  assert.strictEqual(dash.body.verification.status, 'APPROVED');
  const ds = await sock(tok);
  const on = await emit(ds, 'driver_status_update', { lat: 22.58, lng: 88.464, isOnline: true });
  assert.ok(on.ok !== false && !on.error, JSON.stringify(on));

  // A parcel (booked as BIKE) reaches this E-Bike part-timer; so does an E-Bike passenger ride.
  const rider2 = await register('RIDER');
  const r2 = await sock(rider2.body.token);
  let alert = once(ds, 'incoming_ride_alert');
  b = await emit(r2, 'rider_create_bid', {
    serviceType: 'PARCEL',
    pickupLandmarkId: axis._id,
    dropLandmarkId: eco._id,
    parcel: { itemType: 'DOCUMENTS', receiverName: 'Amit', receiverPhone: '9830000999' },
  });
  assert.ok(b.ok, JSON.stringify(b));
  let al = await alert;
  assert.strictEqual(al.serviceType, 'PARCEL');
  const openList = await require('../src/services/dispatch').openRidesForDriver(await User.findById(id));
  assert.ok(openList.some((o) => o.ride._id.toString() === al.rideId), 'parcel in the open list');
  await Ride.updateMany({ riderId: rider2.body.user._id }, { $set: { status: 'CANCELLED' } });

  alert = once(ds, 'incoming_ride_alert');
  b = await emit(r2, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: eco._id, vehicleType: 'E_BIKE' });
  assert.ok(b.ok, JSON.stringify(b));
  al = await alert;
  assert.strictEqual(al.vehicleType, 'E_BIKE');
  await Ride.updateMany({ riderId: rider2.body.user._id }, { $set: { status: 'CANCELLED' } });

  // "On my way" to Eco Park (north): a ride towards Salt Lake (south-west) is not offered.
  const h = await api('PUT', '/api/drivers/heading', { lat: eco.lat, lng: eco.lng, name: 'Eco Park' }, tok);
  assert.strictEqual(h.body.heading.name, 'Eco Park');
  const dispatch = require('../src/services/dispatch');
  me = await User.findById(id);
  const fake = (drop) => ({ pickupLandmark: axis, dropLandmark: drop });
  assert.strictEqual(dispatch.alongTheWay(me, fake(eco), 0.3), true);
  assert.strictEqual(dispatch.alongTheWay(me, fake(salt), 0.3), false);
  assert.strictEqual(dispatch.alongTheWay(me, fake(eco), 3), false, 'pickup too far');
  let missed = true;
  ds.once('incoming_ride_alert', () => (missed = false));
  b = await emit(r2, 'rider_create_bid', { pickupLandmarkId: axis._id, dropLandmarkId: salt._id, vehicleType: 'E_BIKE' });
  assert.ok(b.ok);
  await wait(400);
  assert.ok(missed, 'wrong-direction ride filtered out');
  await Ride.updateMany({ riderId: rider2.body.user._id }, { $set: { status: 'CANCELLED' } });
  await api('PUT', '/api/drivers/heading', { clear: true }, tok);
  assert.ok(!(await User.findById(id)).heading?.lat);

  // On a trip as a driver: can't switch back.
  await Ride.collection.insertOne({ riderId: new mongoose.Types.ObjectId(rider2.body.user._id), driverId: new mongoose.Types.ObjectId(id), status: 'ACCEPTED' });
  assert.strictEqual((await api('POST', '/api/dual/switch', { to: 'RIDER' }, tok)).body.code, 'TRIP_ACTIVE');
  await Ride.collection.deleteMany({ driverId: new mongoose.Types.ObjectId(id), status: 'ACCEPTED' });

  sw = await api('POST', '/api/dual/switch', { to: 'RIDER' }, tok);
  assert.strictEqual(sw.body.user.role, 'RIDER');
  assert.strictEqual(sw.body.user.totalRides, 9, 'rider history comes back');
  assert.strictEqual(sw.body.user.rating, 4.2);
  assert.strictEqual(sw.body.user.isOnline, false);
  ds.close();
  r2.close();

  // Logging in from the Driver tab switches a part-timer to driver mode (no ROLE_MISMATCH).
  const phone = r.body.user.phone;
  let li = await api('POST', '/api/auth/login', { phone, password: 'secret1', role: 'DRIVER' });
  assert.strictEqual(li.status, 200, JSON.stringify(li.body));
  assert.strictEqual(li.body.user.role, 'DRIVER');
  li = await api('POST', '/api/auth/login', { phone, password: 'secret1', role: 'RIDER' });
  assert.strictEqual(li.body.user.role, 'RIDER');
  // A normal rider still gets ROLE_MISMATCH on the Driver tab.
  li = await api('POST', '/api/auth/login', { phone: rider2.body.user.phone, password: 'secret1', role: 'DRIVER' });
  assert.strictEqual(li.body.code, 'ROLE_MISMATCH');
});
