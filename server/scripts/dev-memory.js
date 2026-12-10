/**
 * Zero-setup local backend: starts an in-memory MongoDB, seeds landmarks,
 * routes, demo users and an admin, then boots the API.  `npm run dev:memory`
 *
 *   Admin  : 9000000000 / admin1234   -> http://localhost:4000/admin
 *   Rider  : 9000000001 / demo1234
 *   Driver : 9000000002 / demo1234   (verified BIKE driver near Axis Mall)
 *
 * Data is lost when the process stops. Use a real MONGODB_URI for anything else.
 */
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
  const mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri('offergadi');
  process.env.MONGODB_URI = uri; // must be set before src/config is first required

  await mongoose.connect(uri);
  await require('../src/seed/seed').seed({ demo: true });
  await require('../src/seed/createAdmin').createAdmin({ phone: '9000000000', password: 'admin1234', name: 'Dev Admin' });
  await mongoose.disconnect();
  console.log('\n[dev:memory] admin login 9000000000 / admin1234  ->  http://localhost:' + (process.env.PORT || 4000) + '/admin\n');

  require('../src/index');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
