/** Advertisement banners: admin add / edit / delete, public list, image, tap counter. */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongod, server, base, admin, rider;
// 1x1 PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const api = async (method, path, body, tok) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const Models = require('../src/models');
  await Promise.all(Object.values(Models).map((m) => m.init()));
  const { createApp, corsOrigin } = require('../src/app');
  const { initSockets } = require('../src/sockets');
  server = http.createServer(createApp());
  initSockets(server, corsOrigin);
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  admin = (await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' })).body.token;
  rider = (await api('POST', '/api/auth/register', { name: 'Ad Rider', phone: '9830000701', password: 'secret1' })).body.token;
});

test.after(async () => {
  require('../src/sockets/io').getIO()?.close();
  server?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

test('admin manages banners; riders see active ones; taps are counted', async () => {
  // validation
  assert.strictEqual((await api('POST', '/api/admin/banners', { title: 'No image' }, admin)).status, 400);
  assert.strictEqual((await api('POST', '/api/admin/banners', { image: PNG, link: 'javascript:alert(1)' }, admin)).status, 400);
  assert.strictEqual((await api('POST', '/api/admin/banners', { image: 'data:image/png;base64,AAAA' }, admin)).status, 400);
  assert.strictEqual((await api('POST', '/api/admin/banners', { image: PNG }, rider)).status, 403, 'riders cannot add');

  const a = await api('POST', '/api/admin/banners', { image: PNG, title: 'Mishti Shop', link: 'https://example.com/mishti', sortOrder: 2 }, admin);
  assert.strictEqual(a.status, 201, JSON.stringify(a.body));
  const b = await api('POST', '/api/admin/banners', { image: PNG, title: 'Phone Repair', link: 'https://example.com/phone', sortOrder: 1 }, admin);
  await api('POST', '/api/admin/banners', { image: PNG, title: 'Off', isActive: false }, admin);
  await api('POST', '/api/admin/banners', { image: PNG, title: 'Next month', startsAt: new Date(Date.now() + 30 * 864e5).toISOString() }, admin);
  await api('POST', '/api/admin/banners', { image: PNG, title: 'Expired', endsAt: new Date(Date.now() - 864e5).toISOString() }, admin);

  let list = (await api('GET', '/api/banners')).body.items;
  assert.deepStrictEqual(list.map((x) => x.title), ['Phone Repair', 'Mishti Shop'], 'active + in date, by order');
  assert.ok(list[0].imageUrl.startsWith(`/api/banners/${b.body.item._id}/image?v=`));

  const img = await fetch(base + list[0].imageUrl);
  assert.strictEqual(img.status, 200);
  assert.strictEqual(img.headers.get('content-type'), 'image/png');
  assert.match(img.headers.get('cache-control'), /max-age=31536000/);
  assert.strictEqual(img.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.ok((await img.arrayBuffer()).byteLength > 50);

  await api('POST', `/api/banners/${b.body.item._id}/click`);
  await api('POST', `/api/banners/${b.body.item._id}/click`);
  let all = (await api('GET', '/api/admin/banners', null, admin)).body.items;
  assert.strictEqual(all.length, 5);
  assert.strictEqual(all.find((x) => x.title === 'Phone Repair').clicks, 2);

  // edit: new link and order; the image URL changes only when edited
  const id = a.body.item._id;
  const e = await api('PUT', `/api/admin/banners/${id}`, { link: 'https://example.com/new', sortOrder: 0 }, admin);
  assert.strictEqual(e.status, 200);
  list = (await api('GET', '/api/banners')).body.items;
  assert.strictEqual(list[0].title, 'Mishti Shop');
  assert.strictEqual(list[0].link, 'https://example.com/new');
  await api('PUT', `/api/admin/banners/${id}`, { isActive: false }, admin);
  assert.strictEqual((await api('GET', '/api/banners')).body.items.length, 1, 'switched off');

  assert.strictEqual((await api('DELETE', `/api/admin/banners/${id}`, null, admin)).status, 200);
  all = (await api('GET', '/api/admin/banners', null, admin)).body.items;
  assert.strictEqual(all.length, 4);
  assert.strictEqual((await fetch(`${base}/api/banners/${id}/image`)).status, 404);
});

test('banners per screen: rider / driver / all', async () => {
  const { AdBanner } = require('../src/models');
  await AdBanner.deleteMany({});
  const mk = (title, audience) => api('POST', '/api/admin/banners', { title, image: PNG, audience }, admin);
  assert.strictEqual((await mk('Both', 'all')).status, 201);
  assert.strictEqual((await mk('Riders only', 'rider')).status, 201);
  assert.strictEqual((await mk('Drivers only', 'driver')).status, 201);
  assert.strictEqual((await mk('Bad', 'everyone')).status, 400);
  const titles = async (q) => (await api('GET', '/api/banners' + q)).body.items.map((x) => x.title).sort();
  assert.deepStrictEqual(await titles('?for=rider'), ['Both', 'Riders only']);
  assert.deepStrictEqual(await titles('?for=driver'), ['Both', 'Drivers only']);
  assert.deepStrictEqual(await titles(''), ['Both', 'Drivers only', 'Riders only'], 'old apps without ?for= see all');
  const all = (await api('GET', '/api/admin/banners', null, admin)).body.items;
  assert.strictEqual(all.find((x) => x.title === 'Drivers only').audience, 'driver');
});

test('bundled demo banners are added once and never come back after delete', async () => {
  const { AdBanner } = require('../src/models');
  const { seedBanners } = require('../src/services/bannerSeed');
  await AdBanner.deleteMany({});
  assert.strictEqual(await seedBanners(), 5);
  const list = (await api('GET', '/api/banners?for=driver')).body.items;
  assert.strictEqual(list.length, 5);
  assert.strictEqual(list[4].title, 'Advertise with OfferGari');
  assert.strictEqual(list[4].link, 'mailto:offergari@gmail.com');
  assert.strictEqual(list[0].title, 'OfferGari: 0% Commission');
  const img = await fetch(base + list[0].imageUrl);
  assert.strictEqual(img.headers.get('content-type'), 'image/jpeg');
  assert.ok((await img.arrayBuffer()).byteLength > 20000);
  assert.strictEqual((await api('GET', '/api/banners?for=rider')).body.items.length, 5);

  await api('DELETE', `/api/admin/banners/${list[1]._id}`, null, admin);
  assert.strictEqual(await seedBanners(), 0, 'second start adds nothing');
  assert.strictEqual(await AdBanner.countDocuments(), 4);

  // A database seeded with v1 gets only the new "advertise with us" banner (deleted v1 ones stay deleted).
  const { Setting } = require('../src/models');
  await AdBanner.deleteMany({});
  await Setting.updateOne({ key: 'banner-seed' }, { $set: { bannerSeed: 'v1' } });
  assert.strictEqual(await seedBanners(), 1);
  const only = await AdBanner.find().lean();
  assert.deepStrictEqual(only.map((b) => b.title), ['Advertise with OfferGari']);

  // admin may save a mailto: link
  const ok = await api('PUT', `/api/admin/banners/${only[0]._id}`, { link: 'mailto:ads@example.com' }, admin);
  assert.strictEqual(ok.status, 200, JSON.stringify(ok.body));
  const bad = await api('PUT', `/api/admin/banners/${only[0]._id}`, { link: 'javascript:alert(1)' }, admin);
  assert.strictEqual(bad.status, 400);
});
