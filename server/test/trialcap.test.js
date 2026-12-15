/**
 * One-time 15-day free-trial cut + 15-day cap for new drivers.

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


let phoneN = 7300000000;
const nextPhone = () => String(++phoneN);
async function register(role, extra = {}) {
  const body = { name: `${role} ${phoneN}`, phone: nextPhone(), password: 'secret1', role, acceptTerms: true, ...extra };
  if (role === 'DRIVER') Object.assign(body, { vehicleType: 'TOTO_SHARING', vehicleNumber: 'WB01A1234', upiId: 'me@okaxis' }, extra);
  const r = await api('POST', '/api/auth/register', body);
  return r;
}

test('free trials: new drivers get 15 days; longer trials cut once to 15 days from today; paid passes kept', async () => {
  const { User, PassRequest, Setting } = Models;
  const config = require('../src/config');
  assert.strictEqual(config.freeTrialDays, 15);
  const day = 86400000;
  const mk = (phone, role, days, extra = {}) =>
    User.create({ name: 'T' + phone, phone, password: 'secret1', role, vehicleType: 'BIKE', vehicleNumber: 'WB1', passExpiryDate: new Date(Date.now() + days * day), ...extra });
  const trial30 = await mk('7200000001', 'DRIVER', 29);
  const trial10 = await mk('7200000002', 'DRIVER', 10);
  const paid = await mk('7200000003', 'DRIVER', 30);
  await PassRequest.create({ driverId: paid._id, plan: 'MONTH', vehicleType: 'BIKE', amount: 399, utr: 'UTR123456', status: 'APPROVED' });
  const partTimer = await mk('7200000004', 'RIDER', 25, { partTime: true });
  const rider = await mk('7200000005', 'RIDER', 40);

  const { capFreeTrialsOnce } = require('../src/services/trialCap');
  const n = await capFreeTrialsOnce();
  assert.strictEqual(n, 2);
  const left = async (u) => ((await User.findById(u._id)).passExpiryDate.getTime() - Date.now()) / day;
  assert.ok(Math.abs((await left(trial30)) - 15) < 0.01, '29 days -> 15');
  assert.ok(Math.abs((await left(trial10)) - 10) < 0.01, '10 days left stays 10');
  assert.ok(Math.abs((await left(paid)) - 30) < 0.01, 'paid month pass untouched');
  assert.ok(Math.abs((await left(partTimer)) - 15) < 0.01, 'part-timer cut too');
  assert.ok(Math.abs((await left(rider)) - 40) < 0.01, 'plain riders untouched');
  assert.ok(await Setting.exists({ key: 'trial-cap-15' }));

  // Runs only once: later referral / admin days are not cut again.
  await User.updateOne({ _id: trial30._id }, { $set: { passExpiryDate: new Date(Date.now() + 20 * day) } });
  assert.strictEqual(await capFreeTrialsOnce(), null);
  assert.ok(Math.abs((await left(trial30)) - 20) < 0.01);

  // A new driver signs up: 15 days.
  const r = await register('DRIVER');
  const d = (new Date(r.body.user.passExpiryDate).getTime() - Date.now()) / day;
  assert.ok(d > 14.9 && d <= 15, String(d));
});
