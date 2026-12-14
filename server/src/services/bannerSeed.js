/**
 * Adds the bundled OfferGari promo banners (seed/banners/*.jpg) once, so a fresh install has
 * something in the home-screen slider. Runs at startup; a version stored in the settings
 * collection (key "banner-seed") makes sure banners an admin edited or deleted never come back.
 * Bump VERSION and add a file to ship new demo banners later.
 */
const fs = require('fs');
const path = require('path');
const { AdBanner, Setting } = require('../models');

const VERSION = 'v1';
const KEY = 'banner-seed';
const DIR = path.join(__dirname, '..', 'seed', 'banners');

const BANNERS = [
  { file: '1-zero-commission.jpg', title: 'OfferGari: 0% Commission' },
  { file: '2-free-cancellation.jpg', title: 'OfferGari: Free Cancellation' },
  { file: '3-your-fare.jpg', title: 'OfferGari: Offer your own fare' },
  { file: '4-all-rides.jpg', title: 'OfferGari: Bike, Cab, E-Bike, Toto' },
];

async function seedBanners() {
  const done = await Setting.findOne({ key: KEY }).lean();
  if (done?.bannerSeed === VERSION) return 0;
  let added = 0;
  for (const [i, b] of BANNERS.entries()) {
    const file = path.join(DIR, b.file);
    if (!fs.existsSync(file) || (await AdBanner.exists({ title: b.title }))) continue;
    await AdBanner.create({ title: b.title, link: '', image: fs.readFileSync(file), mime: 'image/jpeg', audience: 'all', sortOrder: 100 + i });
    added++;
  }
  await Setting.updateOne({ key: KEY }, { $set: { bannerSeed: VERSION } }, { upsert: true });
  if (added) console.log(`[banners] added ${added} demo banners`);
  return added;
}

module.exports = { seedBanners };
