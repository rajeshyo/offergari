/**
 * Admin-editable prices (Admin -> Prices), stored in the Setting document with key "pricing":
 *  - pass prices per vehicle group: 4-hour shift, 24-hour, 7-day, 30-day
 *  - city fares per vehicle (base / per km / minimum)
 *  - outstation per-km rates, minimum km, driver night allowance
 * Loaded at startup and after every save; anything not set uses the defaults below.
 */
const { Setting } = require('../models');
const pricing = require('../utils/pricing');
const { HttpError } = require('../utils/errors');

/** Pass kinds. SHIFT4 starts when the driver goes online (see services/passes.js). */
const PASS_KINDS = Object.freeze({
  SHIFT4: { hours: 4, label: '4-Hour Shift Pass', bn: '৪ ঘণ্টার শিফট পাস' },
  DAY: { hours: 24, label: '24-Hour Daily Pass', bn: '২৪ ঘণ্টার পাস' },
  WEEK: { hours: 7 * 24, label: '7-Day Weekly Pass', bn: '৭ দিনের পাস' },
  MONTH: { hours: 30 * 24, label: '30-Day Monthly Pass', bn: '৩০ দিনের পাস' },
});
const PASS_KEYS = Object.keys(PASS_KINDS);

/** Price rows of the recharge chart. Every vehicle type belongs to one row. */
const PASS_GROUPS = Object.freeze({
  E_BIKE: { label: 'E-Bike', types: ['E_BIKE'] },
  BIKE: { label: 'Bike', types: ['BIKE'] },
  TOTO: { label: 'Toto / E-Rickshaw', types: ['TOTO_SHARING', 'TOTO_PERSONAL', 'TOTO_GOODS'] },
  AUTO: { label: 'Auto', types: ['AUTO'] },
  CAB: { label: 'Non-AC Cab', types: ['CAB'] },
  CAB_AC: { label: 'AC Cab', types: ['CAB_AC'] },
  CAB_XL: { label: 'XL Cab / Goods Van', types: ['CAB_XL', 'MARUTI_FULL', 'MOTORVAN_FULL'] },
});
const groupOf = (vehicleType) =>
  Object.keys(PASS_GROUPS).find((g) => PASS_GROUPS[g].types.includes(vehicleType)) || 'BIKE';

/** The OfferGari recharge chart (Dec 2026). */
const DEFAULT_PASS_PRICES = Object.freeze({
  E_BIKE: { SHIFT4: 7, DAY: 19, WEEK: 99, MONTH: 299 },
  BIKE: { SHIFT4: 9, DAY: 25, WEEK: 129, MONTH: 399 },
  TOTO: { SHIFT4: 9, DAY: 25, WEEK: 129, MONTH: 399 },
  AUTO: { SHIFT4: 12, DAY: 29, WEEK: 149, MONTH: 449 },
  CAB: { SHIFT4: 19, DAY: 45, WEEK: 249, MONTH: 799 },
  CAB_AC: { SHIFT4: 25, DAY: 59, WEEK: 299, MONTH: 999 },
  CAB_XL: { SHIFT4: 29, DAY: 69, WEEK: 349, MONTH: 1199 },
});

let current = null;

const int = (v, min, max, what) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `${what}: enter a number from ${min} to ${max}`);
  return Math.round(n * 100) / 100;
};

/** Merge stored values over the defaults (ignores anything unknown). */
function build(stored = {}) {
  const passPrices = {};
  for (const g of Object.keys(PASS_GROUPS)) {
    passPrices[g] = {};
    for (const k of PASS_KEYS) passPrices[g][k] = stored.passPrices?.[g]?.[k] ?? DEFAULT_PASS_PRICES[g][k];
  }
  const cityRates = {};
  for (const vt of pricing.VEHICLE_TYPES) {
    const d = pricing.DEFAULT_RATE_CARD[vt];
    const o = stored.cityRates?.[vt] || {};
    cityRates[vt] = { base: o.base ?? d.base, perKm: o.perKm ?? d.perKm, min: o.min ?? d.min };
  }
  // Driver rate-card slider limits per vehicle (default: 70% - 150% of the city fare).
  const driverRates = {};
  for (const vt of pricing.VEHICLE_TYPES) {
    const c = cityRates[vt];
    const o = stored.driverRates?.[vt] || {};
    driverRates[vt] = {
      minBase: o.minBase ?? Math.round(c.base * 0.7),
      maxBase: o.maxBase ?? Math.round(c.base * 1.5),
      minPerKm: o.minPerKm ?? Math.round(c.perKm * 0.7 * 2) / 2,
      maxPerKm: o.maxPerKm ?? Math.round(c.perKm * 1.5 * 2) / 2,
    };
  }
  const D = pricing.DEFAULT_OUTSTATION;
  const so = stored.outstation || {};
  const outstation = {
    rates: Object.fromEntries(Object.keys(D.rates).map((vt) => [vt, so.rates?.[vt] ?? D.rates[vt]])),
    limits: Object.fromEntries(Object.keys(D.limits).map((vt) => [vt, { ...D.limits[vt], ...(so.limits?.[vt] || {}) }])),
    minKm: so.minKm ?? D.minKm,
    kmPerDay: so.kmPerDay ?? D.kmPerDay,
    nightCharge: so.nightCharge ?? D.nightCharge,
    nightMin: so.nightMin ?? D.nightMin,
    nightMax: so.nightMax ?? D.nightMax,
  };
  return { passPrices, cityRates, driverRates, outstation };
}

async function load() {
  const s = await Setting.findOne({ key: 'pricing' }).lean();
  current = build(s?.pricing || {});
  pricing.applyOverrides(current);
  return current;
}

async function getPricing() {
  return current || load();
}

/** Validate + save a full or partial price update from the admin panel. */
async function updatePricing(patch = {}) {
  const now = await getPricing();
  const next = JSON.parse(JSON.stringify(now));
  for (const [g, row] of Object.entries(patch.passPrices || {})) {
    if (!PASS_GROUPS[g]) continue;
    for (const k of PASS_KEYS) if (row?.[k] !== undefined) next.passPrices[g][k] = int(row[k], 1, 99999, `${PASS_GROUPS[g].label} ${PASS_KINDS[k].label}`);
  }
  for (const [vt, r] of Object.entries(patch.cityRates || {})) {
    if (!next.cityRates[vt]) continue;
    for (const f of ['base', 'perKm', 'min']) if (r?.[f] !== undefined) next.cityRates[vt][f] = int(r[f], 0, 5000, `${vt} ${f}`);
  }
  for (const [vt, r] of Object.entries(patch.driverRates || {})) {
    if (!next.driverRates[vt]) continue;
    for (const f of ['minBase', 'maxBase', 'minPerKm', 'maxPerKm']) if (r?.[f] !== undefined) next.driverRates[vt][f] = int(r[f], 0, 5000, `${vt} driver ${f}`);
  }
  for (const [vt, r] of Object.entries(next.driverRates)) {
    if (r.minBase > r.maxBase || r.minPerKm > r.maxPerKm) throw new HttpError(400, `${vt}: the minimum must not be above the maximum`);
  }
  const o = patch.outstation || {};
  for (const [vt, l] of Object.entries(o.limits || {})) {
    if (!next.outstation.limits[vt]) continue;
    for (const f of ['min', 'max']) if (l?.[f] !== undefined) next.outstation.limits[vt][f] = int(l[f], 1, 500, `Outstation ${vt} ${f} per km`);
    if (next.outstation.limits[vt].min > next.outstation.limits[vt].max) throw new HttpError(400, `Outstation ${vt}: the minimum must not be above the maximum`);
  }
  if (o.kmPerDay !== undefined) next.outstation.kmPerDay = int(o.kmPerDay, 0, 1000, 'Outstation km per day');
  if (o.nightMin !== undefined) next.outstation.nightMin = int(o.nightMin, 0, 5000, 'Night allowance minimum');
  if (o.nightMax !== undefined) next.outstation.nightMax = int(o.nightMax, 0, 5000, 'Night allowance maximum');
  if (next.outstation.nightMin > next.outstation.nightMax) throw new HttpError(400, 'Night allowance: the minimum must not be above the maximum');
  for (const [vt, v] of Object.entries(o.rates || {})) if (next.outstation.rates[vt] !== undefined) next.outstation.rates[vt] = int(v, 1, 500, `Outstation ${vt} per km`);
  if (o.minKm !== undefined) next.outstation.minKm = int(o.minKm, 0, 500, 'Outstation minimum km');
  if (o.nightCharge !== undefined) next.outstation.nightCharge = int(o.nightCharge, 0, 5000, 'Night allowance');
  await Setting.updateOne({ key: 'pricing' }, { $set: { key: 'pricing', pricing: next } }, { upsert: true });
  return load();
}

/** Back to the built-in chart and fares. */
async function resetPricing() {
  await Setting.updateOne({ key: 'pricing' }, { $set: { key: 'pricing', pricing: {} } }, { upsert: true });
  return load();
}

/** Pass options for one vehicle type, in chart order. */
async function plansFor(vehicleType) {
  const p = await getPricing();
  const g = groupOf(vehicleType);
  return PASS_KEYS.map((k) => ({ key: k, price: p.passPrices[g][k], hours: PASS_KINDS[k].hours, label: PASS_KINDS[k].label, bnLabel: PASS_KINDS[k].bn }));
}

module.exports = {
  PASS_KINDS,
  PASS_KEYS,
  PASS_GROUPS,
  DEFAULT_PASS_PRICES,
  groupOf,
  load,
  getPricing,
  updatePricing,
  resetPricing,
  plansFor,
};
