/**
 * Adds the bundled OfferGari promo banners (seed/banners/*.jpg) once, so a fresh install has
 * something in the home-screen slider. Runs at startup; a version stored in the settings
 * collection (key "banner-seed") makes sure banners an admin edited or deleted never come back.
 * Bump VERSION and add a file to ship new demo banners later.
 */
const fs = require('fs');
const path = require('path');
const { AdBanner, Setting } = require('../models');

const VERSION = 'v2';
const ORDER = ['', 'v1', 'v2'];
const KEY = 'banner-seed';
const DIR = path.join(__dirname, '..', 'seed', 'banners');

const BANNERS = [
  { file: '1-zero-commission.jpg', title: 'OfferGari: 0% Commission' },
  { file: '2-free-cancellation.jpg', title: 'OfferGari: Free Cancellation' },
  { file: '3-your-fare.jpg', title: 'OfferGari: Offer your own fare' },
  { file: '4-all-rides.jpg', title: 'OfferGari: Bike, Cab, E-Bike, Toto' },
  // v2: "Your ad here" house ad; a tap opens an email to offergari@gmail.com.
  { file: '5-advertise-with-us.jpg', title: 'Advertise with OfferGari', link: 'mailto:offergari@gmail.com', since: 'v2', sortOrder: 200 },
];

async function seedBanners() {
  const done = await Setting.findOne({ key: KEY }).lean();
  if (done?.bannerSeed === VERSION) return 0;
  const prev = ORDER.indexOf(done?.bannerSeed || '');
  let added = 0;
  for (const [i, b] of BANNERS.entries()) {
    // Only banners newer than what this database already got (deleted ones never come back).
    if (ORDER.indexOf(b.since || 'v1') <= prev) continue;
    const file = path.join(DIR, b.file);
    if (!fs.existsSync(file) || (await AdBanner.exists({ title: b.title }))) continue;
    await AdBanner.create({ title: b.title, link: b.link || '', image: fs.readFileSync(file), mime: 'image/jpeg', audience: 'all', sortOrder: b.sortOrder ?? 100 + i });
    added++;
  }
  await Setting.updateOne({ key: KEY }, { $set: { bannerSeed: VERSION } }, { upsert: true });
  if (added) console.log(`[banners] added ${added} demo banners`);
  return added;
}

module.exports = { seedBanners };
