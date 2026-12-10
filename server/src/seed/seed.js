/**
 * Seed landmarks + Toto-sharing routes.  `npm run seed`
 * Add `-- --demo` to also create a demo rider (9000000001) and a verified
 * BIKE driver (9000000002), both with password "demo1234".
 *
 * NOTE: coordinates in landmarks.csv are approximate. Verify each point
 * (Google Maps -> long-press -> copy lat,lng) and fix via the admin panel.
 */
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const config = require('../config');
const { parseCsv } = require('../utils/csv');
const { Landmark, Route, User } = require('../models');

const ROUTES = [
  {
    routeName: 'Chinar Park ⇄ Ghuni ⇄ Rajarhat Chowmatha',
    bnRouteName: 'চিনার পার্ক ⇄ ঘুনি ⇄ রাজারহাট চৌমাথা',
    stops: ['Chinar Park Crossing', 'Hatiara Bus Stop', 'Ghuni More', 'Ghuni Bus Stop', 'Rajarhat Chowmatha'],
  },
  {
    routeName: 'Axis Mall ⇄ Narkelbagan ⇄ Tata Medical',
    bnRouteName: 'অ্যাক্সিস মল ⇄ নারকেলবাগান ⇄ টাটা মেডিকেল',
    stops: ['Axis Mall Gate 1', 'Westin Hotel Gate', 'Narkelbagan More', 'Unitech Gateway Gate', 'Tata Medical Center'],
  },
  {
    routeName: 'Biswa Bangla Gate ⇄ Eco Park ⇄ City Centre 2',
    bnRouteName: 'বিশ্ব বাংলা গেট ⇄ ইকো পার্ক ⇄ সিটি সেন্টার ২',
    stops: ['Biswa Bangla Gate', 'Ecospace Business Park Gate', 'Eco Park Gate 1', 'Kolkata Gate', 'City Centre 2 Main Gate'],
  },
  {
    routeName: 'Garia ⇄ Patuli ⇄ Jadavpur 8B',
    bnRouteName: 'গড়িয়া ⇄ পাটুলি ⇄ যাদবপুর ৮বি',
    stops: ['Garia More', 'Kavi Subhash Metro (New Garia)', 'Patuli Fire Brigade', 'Baghajatin Station', 'Santoshpur More', 'Jadavpur 8B Bus Stand'],
  },
  {
    routeName: 'Dum Dum ⇄ Nagerbazar ⇄ Lake Town',
    bnRouteName: 'দমদম ⇄ নাগেরবাজার ⇄ লেকটাউন',
    stops: ['Dum Dum Station', 'Nagerbazar', 'Bangur Avenue', 'Kalindi Bus Stop', 'Lake Town Footbridge'],
  },
];

/** Seeds using the current mongoose connection. */
async function seed({ demo = false } = {}) {
  const rows = parseCsv(fs.readFileSync(path.join(__dirname, 'landmarks.csv'), 'utf8'));
  for (const r of rows) {
    await Landmark.updateOne(
      { zone: r.zone, name: r.name },
      { $set: { zone: r.zone, name: r.name, bnName: r.bnname, lat: +r.lat, lng: +r.lng, isPopular: r.ispopular === 'true', isActive: true } },
      { upsert: true }
    );
  }
  console.log(`Landmarks upserted: ${rows.length}`);

  for (const r of ROUTES) {
    const lms = await Landmark.find({ name: { $in: r.stops } });
    const ordered = r.stops.map((s) => lms.find((l) => l.name === s)?._id).filter(Boolean);
    await Route.updateOne(
      { routeName: r.routeName },
      { $set: { routeName: r.routeName, bnRouteName: r.bnRouteName, orderedLandmarks: ordered, isActive: true } },
      { upsert: true }
    );
  }
  console.log(`Routes upserted: ${ROUTES.length}`);

  if (demo) {
    const pickup = await Landmark.findOne({ name: 'Axis Mall Gate 1' });
    const demo = [
      { name: 'Demo Rider', phone: '9000000001', password: 'demo1234', role: 'RIDER' },
      {
        name: 'Demo Driver',
        phone: '9000000002',
        password: 'demo1234',
        role: 'DRIVER',
        vehicleType: 'BIKE',
        vehicleNumber: 'WB02AB1234',
        upiId: 'demodriver@okaxis',
        isVerified: true,
        verificationStatus: 'APPROVED',
        currentLat: pickup.lat + 0.003,
        currentLng: pickup.lng + 0.002,
        passExpiryDate: new Date(Date.now() + 30 * 86400000),
      },
    ];
    for (const d of demo) {
      if (!(await User.exists({ phone: d.phone }))) await User.create(d);
    }
    console.log('Demo users ready: rider 9000000001 / driver 9000000002 (password demo1234)');
  }
}

module.exports = { seed };

if (require.main === module) {
  mongoose
    .connect(config.mongoUri)
    .then(() => seed({ demo: process.argv.includes('--demo') }))
    .then(() => mongoose.disconnect())
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
