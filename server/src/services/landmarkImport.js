/**
 * Adds the bundled landmark lists (seed/landmarks.csv + seed/landmarks-osm.csv) to the database
 * when the server starts. Runs only when the files changed since the last import (a hash is
 * stored in the settings collection), uses one bulk write, and only INSERTS missing places:
 * a place an admin edited, moved or switched off is never overwritten.
 *
 * landmarks-osm.csv comes from OpenStreetMap (© OpenStreetMap contributors, ODbL).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { parseCsv } = require('../utils/csv');
const { Landmark, Setting } = require('../models');

const FILES = ['landmarks.csv', 'landmarks-osm.csv'].map((f) => path.join(__dirname, '..', 'seed', f));
const KEY = 'landmark-import';

function readRows() {
  const texts = FILES.filter((f) => fs.existsSync(f)).map((f) => fs.readFileSync(f, 'utf8'));
  const hash = crypto.createHash('sha1').update(texts.join('\n')).digest('hex');
  const rows = texts.flatMap((t) => parseCsv(t));
  return { hash, rows };
}

async function importBundled({ force = false } = {}) {
  const { hash, rows } = readRows();
  const done = await Setting.findOne({ key: KEY }).lean();
  if (!force && done?.landmarkImport === hash) return 0;

  const ops = rows
    .filter((r) => r.zone && r.name && Number.isFinite(+r.lat) && Number.isFinite(+r.lng))
    .map((r) => ({
      updateOne: {
        filter: { zone: r.zone, name: r.name },
        update: {
          $setOnInsert: {
            zone: r.zone,
            name: r.name,
            bnName: r.bnname || '',
            lat: +r.lat,
            lng: +r.lng,
            isPopular: r.ispopular === 'true',
            isActive: true,
          },
        },
        upsert: true,
      },
    }));
  // Places imported earlier without a Bengali name get it now (only where it is still empty,
  // so a Bengali name typed by an admin is never replaced).
  const bnOps = rows
    .filter((r) => r.zone && r.name && r.bnname)
    .map((r) => ({
      updateOne: {
        filter: { zone: r.zone, name: r.name, $or: [{ bnName: '' }, { bnName: { $exists: false } }, { bnName: null }] },
        update: { $set: { bnName: r.bnname } },
      },
    }));
  let added = 0;
  let bnFilled = 0;
  for (let i = 0; i < ops.length; i += 1000) {
    const res = await Landmark.bulkWrite(ops.slice(i, i + 1000), { ordered: false });
    added += res.upsertedCount || 0;
  }
  for (let i = 0; i < bnOps.length; i += 1000) {
    const res = await Landmark.bulkWrite(bnOps.slice(i, i + 1000), { ordered: false });
    bnFilled += res.modifiedCount || 0;
  }
  if (bnFilled) console.log(`[landmarks] Bengali names filled: ${bnFilled}`);
  await Setting.updateOne({ key: KEY }, { $set: { landmarkImport: hash } }, { upsert: true });
  require('./landmarkSearch').invalidate();
  console.log(`[landmarks] bundled list checked: ${added} new of ${ops.length}`);
  return added;
}

module.exports = { importBundled };
