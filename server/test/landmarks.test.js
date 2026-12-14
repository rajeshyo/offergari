/**
 * Bundled landmark import, in-memory landmark search, sign-up "I agree".
 */
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret';
process.env.FIREBASE_SERVICE_ACCOUNT_PATH = '';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');

let mongod, server, base, Models, token, admin;

const api = async (method, path, body, tok = token) => {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json().catch(() => null), headers: res.headers };
};
const find = async (q, extra = '') => (await api('GET', `/api/landmarks?q=${encodeURIComponent(q)}${extra}`)).body.items;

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
  token = (await api('POST', '/api/auth/register', { name: 'Search Rider', phone: '9830000601', password: 'secret1' }, null)).body.token;
  const { createAdmin } = require('../src/seed/createAdmin');
  await createAdmin({ phone: '9000000000', password: 'admin123', name: 'Admin' });
  admin = (await api('POST', '/api/auth/login', { phone: '9000000000', password: 'admin123', role: 'ADMIN' }, null)).body.token;
});

test.after(async () => {
  require('../src/sockets/io').getIO()?.close();
  server?.close();
  await mongoose.disconnect();
  await mongod?.stop();
});

test('bundled landmark lists import once and never overwrite admin edits', async () => {
  const { importBundled } = require('../src/services/landmarkImport');
  const added = await importBundled();
  assert.ok(added > 2800, `imported ${added}`);
  const zones = await Models.Landmark.aggregate([{ $group: { _id: '$zone', n: { $sum: 1 } } }]);
  assert.strictEqual(zones.length, 24);
  const big = zones.filter((z) => z.n >= 100).map((z) => z._id);
  for (const z of ['Airport', 'Baguiati', 'Behala', 'Dum Dum', 'Howrah', 'Garia', 'Salt Lake', 'Jadavpur']) assert.ok(big.includes(z), z);

  assert.strictEqual(await importBundled(), 0, 'second start: nothing to do');

  // admin moves a place and switches another off; a forced re-import must keep both changes
  await Models.Landmark.updateOne({ name: 'Axis Mall Gate 1' }, { $set: { lat: 22.1 } });
  await Models.Landmark.updateOne({ name: 'Narkelbagan More' }, { $set: { isActive: false } });
  // a place imported earlier without Bengali gets it filled; an admin's own Bengali name stays
  await Models.Landmark.updateOne({ name: 'Axis Mall Gate 1' }, { $set: { bnName: 'অ্যাডমিনের নাম' } });
  await Models.Landmark.updateOne({ name: 'City Centre 2 Main Gate' }, { $set: { bnName: '' } });
  await importBundled({ force: true });
  assert.strictEqual((await Models.Landmark.findOne({ name: 'Axis Mall Gate 1' })).bnName, 'অ্যাডমিনের নাম');
  assert.strictEqual((await Models.Landmark.findOne({ name: 'City Centre 2 Main Gate' })).bnName, 'সিটি সেন্টার ২ মেইন গেট');
  await Models.Landmark.updateOne({ name: 'Axis Mall Gate 1' }, { $set: { bnName: 'অ্যাক্সিস মল গেট ১' } });
  assert.strictEqual((await Models.Landmark.findOne({ name: 'Axis Mall Gate 1' })).lat, 22.1);
  assert.strictEqual((await Models.Landmark.findOne({ name: 'Narkelbagan More' })).isActive, false);
  await Models.Landmark.updateOne({ name: 'Axis Mall Gate 1' }, { $set: { lat: 22.5793 } });
});

test('search: spelling variants, Bengali, areas, typos, nearby', async () => {
  let r = await find('axis');
  assert.ok(r[0].name.startsWith('Axis Mall'), r[0].name);

  r = await find('damdom'); // the way people type "Dum Dum"
  assert.ok(r.length >= 10);
  assert.ok(r.slice(0, 5).every((l) => /dum ?dum/i.test(l.name) || l.zone === 'Dum Dum'), r.slice(0, 5).map((l) => l.name).join(' | '));

  r = await find('behala', '&limit=200');
  assert.ok(r.filter((l) => l.zone === 'Behala').length >= 100, 'typing an area lists the places inside it');
  assert.ok(r.slice(0, 3).every((l) => /behala/i.test(l.name)), 'places named Behala first');

  r = await find('bihala');
  assert.ok(r.length && r.slice(0, 5).some((l) => /behala/i.test(l.name)), 'vowel variant');

  r = await find('baguiati');
  assert.ok(r[0].name.toLowerCase().includes('baguiati') || r[0].zone === 'Baguiati');
  r = await find('bagiati');
  assert.ok(r.some((l) => /baguiati/i.test(l.name)), 'missing letter');

  r = await find('city centre 2');
  assert.ok(/city centre 2/i.test(r[0].name), r[0].name);
  r = await find('citycentre');
  assert.ok(r.some((l) => /city centre/i.test(l.name)), 'no space');

  r = await find('অ্যাক্সিস');
  assert.ok(r[0].name.startsWith('Axis Mall'), 'Bengali: ' + r[0].name);

  r = await find('station', '&lat=22.5852&lng=88.3420'); // near Howrah
  assert.ok(r.slice(0, 3).some((l) => l.zone === 'Howrah'), 'nearby ranks higher: ' + r.slice(0, 3).map((l) => l.name).join(' | '));

  r = (await api('GET', '/api/landmarks/nearest?lat=22.6547&lng=88.4467&limit=5')).body.items;
  assert.strictEqual(r.length, 5);
  assert.ok(r[0].distanceKm < 1.5 && r.every((l, i) => !i || l.distanceKm >= r[i - 1].distanceKm));

  assert.deepStrictEqual(await find('zzqxw'), []);
  const post = await api('POST', '/api/landmarks/search', { q: 'damdom', limit: 5, lat: 22.62, lng: 88.40 });
  assert.strictEqual(post.status, 200);
  assert.strictEqual(post.body.items.length, 5);
  assert.ok(/dum ?dum/i.test(post.body.items[0].name), 'POST search works like GET');
  const empty = (await api('GET', '/api/landmarks?limit=12&popular=1')).body.items;
  assert.ok(empty.length === 12 && empty.every((l) => l.isPopular));
  assert.strictEqual((await api('GET', '/api/landmarks/zones')).body.zones.length, 24);
});

test('search makes no database query while typing, and stays fast with 1 lakh places', async () => {
  const search = require('../src/services/landmarkSearch');
  // admin adds a place: it must be searchable straight away
  const add = await api('POST', '/api/admin/landmarks', { zone: 'Behala', name: 'Zebra Crossing Test Point', lat: 22.49, lng: 88.31 }, admin);
  assert.ok([200, 201].includes(add.status), JSON.stringify(add.body));
  assert.strictEqual((await find('zebra crossing'))[0].name, 'Zebra Crossing Test Point');

  await search.ensure();
  let queries = 0;
  mongoose.set('debug', (coll) => {
    if (coll === 'landmarks') queries++;
  });
  for (const q of ['s', 'sa', 'sal', 'salt', 'salt l', 'salt la', 'salt lake', 'salt lake s', 'salt lake se', 'salt lake sec']) await find(q);
  mongoose.set('debug', false);
  assert.strictEqual(queries, 0, 'no landmark query per keystroke');

  // 1 lakh synthetic places
  const words = ['Sarani', 'Pally', 'Sangha', 'Bazar', 'More', 'Para', 'Nagar', 'Road', 'Apartment', 'Club'];
  const docs = [];
  for (let i = 0; i < 100000; i++) {
    docs.push({ zone: 'Synthetic ' + (i % 50), name: `Place ${i} ${words[i % 10]} ${words[(i * 7) % 10]}`, lat: 22.4 + (i % 300) / 1000, lng: 88.3 + (i % 200) / 1000 });
  }
  await Models.Landmark.insertMany(docs, { ordered: false });
  await search.ensure();
  const t0 = Date.now();
  const res = await search.search({ q: 'kolkata airport', limit: 50 });
  const ms = Date.now() - t0;
  assert.ok(res.length > 0);
  assert.ok(ms < 400, `search over ~103k places took ${ms} ms`);
  console.log(`  1 lakh+ places: search took ${ms} ms, repeat (cached): ${(() => { const t = Date.now(); search.search({ q: 'kolkata airport', limit: 50 }); return Date.now() - t; })()} ms`);
  await Models.Landmark.deleteMany({ zone: /^Synthetic/ });
});

test('sign-up needs "I agree" from new app versions', async () => {
  let r = await api('POST', '/api/auth/register', { name: 'No Agree', phone: '9830000611', password: 'secret1', acceptTerms: false }, null);
  assert.strictEqual(r.status, 400);
  r = await api('POST', '/api/auth/register', { name: 'Agree Das', phone: '9830000612', password: 'secret1', acceptTerms: true, termsVersion: '14 Dec 2026' }, null);
  assert.strictEqual(r.status, 201);
  const u = await Models.User.findOne({ phone: '9830000612' });
  assert.ok(u.termsAcceptedAt);
  assert.strictEqual(u.termsVersion, '14 Dec 2026');
  r = await api('POST', '/api/auth/register', { name: 'Old App User', phone: '9830000613', password: 'secret1' }, null);
  assert.strictEqual(r.status, 201, 'older installed apps still work');
});
