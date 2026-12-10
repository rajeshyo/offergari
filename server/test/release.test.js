/**
 * Android APK releases: admin upload (GridFS), latest info, download, live announcement.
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

test('admin uploads APK -> users told -> download newest', async (t) => {
  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  const admin = (await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' })).body.token;
  const rider = (await api('POST', '/api/auth/register', { name: 'Riya', phone: '9830000301', password: 'secret1' })).body.token;
  const rs = await sock(rider);
  t.after(() => rs.close());

  let r = await api('GET', '/api/app/latest');
  assert.strictEqual(r.body.release, null);
  assert.strictEqual((await fetch(base + '/api/app/download')).status, 404);

  const apk = (fill) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(5000, fill)]);
  const up = (name, code, body, token = admin) =>
    fetch(`${base}/api/admin/app-releases?versionName=${name}&versionCode=${code}&notes=Faster`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream', authorization: 'Bearer ' + token },
      body,
    }).then(async (x) => ({ status: x.status, body: await x.json() }));

  assert.strictEqual((await up('1.0.2', 2, apk(1), rider)).status, 403, 'riders cannot upload');
  assert.strictEqual((await up('1.0.2', 2, Buffer.alloc(5000, 7))).status, 400, 'not an APK');
  const told = once(rs, 'app_update');
  r = await up('1.0.2', 2, apk(1));
  assert.strictEqual(r.status, 201, JSON.stringify(r.body));
  const ev = await told;
  assert.strictEqual(ev.versionCode, 2);
  assert.strictEqual(ev.url, '/api/app/download');
  assert.strictEqual((await up('1.0.1', 1, apk(2))).body.code, 'OLD_VERSION');
  assert.strictEqual((await up('1.0.3', 3, apk(3))).status, 201);

  r = await api('GET', '/api/app/latest');
  assert.strictEqual(r.body.release.versionName, '1.0.3');
  const dl = await fetch(base + '/api/app/download');
  assert.strictEqual(dl.headers.get('content-type'), 'application/vnd.android.package-archive');
  assert.match(dl.headers.get('content-disposition'), /OfferGari-v1\.0\.3\.apk/);
  const bytes = Buffer.from(await dl.arrayBuffer());
  assert.strictEqual(bytes.length, 5004);
  assert.strictEqual(bytes[10], 3);
  assert.strictEqual((await fetch(base + '/download', { redirect: 'manual' })).status, 302);

  await up('1.0.4', 4, apk(4));
  await up('1.0.5', 5, apk(5));
  r = await api('GET', '/api/admin/app-releases', null, admin);
  assert.deepStrictEqual(r.body.items.map((i) => i.versionCode), [5, 4, 3]);
  assert.strictEqual(r.body.items[2].downloads, 1);
  r = await api('DELETE', '/api/admin/app-releases/' + r.body.items[0].id, null, admin);
  assert.ok(r.body.ok);
  r = await api('GET', '/api/app/latest');
  assert.strictEqual(r.body.release.versionCode, 4);
});
