/**
 * Driver's own rate card ("micro-entrepreneur" pricing inside admin guardrails):
 *  - two profiles, SAVER (lunch / empty roads, near the minimum) and PEAK (office rush / rain, near the maximum),
 *    each with a base fare and a per-km rate, switched with one tap
 *  - for outstation cabs: own per-km rate and night allowance
 * Limits come from Admin -> Prices (driverRates per vehicle, outstation limits). A driver who never opened the
 * rate card gets the default preset (the city fare), so nothing blocks them from taking rides.
 * Used for the 1-tap "Counter with my rate: Rs X" button on the incoming-ride card.
 */
const config = require('../config');
const pricing = require('../utils/pricing');
const pricingConfig = require('./pricingConfig');
const { HttpError } = require('../utils/errors');

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const half = (n) => Math.round(n * 2) / 2;
const roundTo5 = (n) => Math.round(n / 5) * 5;
const roundTo10 = (n) => Math.round(n / 10) * 10;

/** Admin limits + default preset for a vehicle type. */
async function limitsFor(vehicleType) {
  const p = await pricingConfig.getPricing();
  const city = p.cityRates[vehicleType] || p.cityRates.BIKE;
  const lim = p.driverRates[vehicleType] || p.driverRates.BIKE;
  const out = pricing.OUTSTATION.limits[vehicleType] || null;
  return {
    vehicleType,
    city: {
      ...lim,
      min: city.min,
      preset: { base: clamp(city.base, lim.minBase, lim.maxBase), perKm: clamp(city.perKm, lim.minPerKm, lim.maxPerKm) },
    },
    outstation: out
      ? {
          minPerKm: out.min,
          maxPerKm: out.max,
          nightMin: pricing.OUTSTATION.nightMin,
          nightMax: pricing.OUTSTATION.nightMax,
          preset: {
            perKm: clamp(pricing.OUTSTATION.rates[vehicleType], out.min, out.max),
            night: clamp(pricing.OUTSTATION.nightCharge, pricing.OUTSTATION.nightMin, pricing.OUTSTATION.nightMax),
          },
        }
      : null,
  };
}

/** Default profiles: Saver halfway between the minimum and the preset, Peak halfway between the preset and the maximum. */
function defaults(l) {
  const c = l.city;
  return {
    mode: 'SAVER',
    saver: { base: Math.round((c.minBase + c.preset.base) / 2), perKm: half((c.minPerKm + c.preset.perKm) / 2) },
    peak: { base: Math.round((c.preset.base + c.maxBase) / 2), perKm: half((c.preset.perKm + c.maxPerKm) / 2) },
    outPerKm: l.outstation?.preset.perKm ?? null,
    outNight: l.outstation?.preset.night ?? null,
  };
}

/** The driver's rate card, always inside today's admin limits. */
async function profileOf(driver) {
  const l = await limitsFor(driver.vehicleType);
  const d = defaults(l);
  const m = driver.myRate || {};
  const c = l.city;
  const prof = (x, def) => ({
    base: clamp(Number(x?.base ?? def.base), c.minBase, c.maxBase),
    perKm: clamp(Number(x?.perKm ?? def.perKm), c.minPerKm, c.maxPerKm),
  });
  const out = l.outstation;
  return {
    mode: m.mode === 'PEAK' ? 'PEAK' : 'SAVER',
    saver: prof(m.saver, d.saver),
    peak: prof(m.peak, d.peak),
    outPerKm: out ? clamp(Number(m.outPerKm ?? d.outPerKm), out.minPerKm, out.maxPerKm) : null,
    outNight: out ? clamp(Number(m.outNight ?? d.outNight), out.nightMin, out.nightMax) : null,
    limits: l,
    isDefault: !driver.myRate,
  };
}

/** Save (part of) the rate card. Values outside the limits are refused so the driver knows. */
async function update(driver, body = {}) {
  const cur = await profileOf(driver);
  const l = cur.limits;
  const num = (v, lo, hi, what) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, `${what}: choose from ₹${lo} to ₹${hi}`);
    return half(n);
  };
  const next = { mode: cur.mode, saver: { ...cur.saver }, peak: { ...cur.peak }, outPerKm: cur.outPerKm, outNight: cur.outNight };
  if (body.mode !== undefined) {
    if (!['SAVER', 'PEAK'].includes(body.mode)) throw new HttpError(400, 'Choose Saver or Peak');
    next.mode = body.mode;
  }
  for (const k of ['saver', 'peak']) {
    const p = body[k];
    if (!p) continue;
    if (p.base !== undefined) next[k].base = num(p.base, l.city.minBase, l.city.maxBase, 'Base fare');
    if (p.perKm !== undefined) next[k].perKm = num(p.perKm, l.city.minPerKm, l.city.maxPerKm, 'Per km');
  }
  if (l.outstation) {
    if (body.outPerKm !== undefined) next.outPerKm = num(body.outPerKm, l.outstation.minPerKm, l.outstation.maxPerKm, 'Outstation per km');
    if (body.outNight !== undefined) next.outNight = num(body.outNight, l.outstation.nightMin, l.outstation.nightMax, 'Night allowance');
  }
  driver.myRate = next;
  await driver.save();
  return profileOf(driver);
}

/** Reset all profiles to the latest company rate-card presets. */
async function reset(driver) {
  const limits = await limitsFor(driver.vehicleType);
  driver.myRate = {
    mode: 'SAVER',
    saver: { ...limits.city.preset },
    peak: { ...limits.city.preset },
    outPerKm: limits.outstation?.preset.perKm ?? null,
    outNight: limits.outstation?.preset.night ?? null,
  };
  await driver.save();
  return profileOf(driver);
}

/** Fare this driver would charge for a ride with the active rate profile. */
async function fareFor(driver, ride) {
  if (!driver?.vehicleType || !ride) return null;
  const p = await profileOf(driver);
  let fare;
  if (ride.tripType === 'OUTSTATION') {
    if (!p.outPerKm || !pricing.OUTSTATION.rates[ride.vehicleType]) return null;
    const start = ride.scheduledAt || ride.createdAt || new Date();
    const ret = ride.outstation?.returnAt ? new Date(ride.outstation.returnAt) : null;
    fare = pricing.calculateOutstationFare(ride.vehicleType, ride.distanceKm, {
      roundTrip: !!ride.outstation?.roundTrip,
      nights: ride.outstation?.nights || 0,
      days: ride.outstation?.roundTrip ? pricing.outstationDays(new Date(start), ret) : 1,
      perKm: p.outPerKm,
      nightCharge: p.outNight,
    }).recommendedFare;
    fare = roundTo10(fare);
  } else {
    const r = p.mode === 'PEAK' ? p.peak : p.saver;
    const surge = ride.isNightSurge ? pricing.NIGHT_SURGE_MULTIPLIER || 1.2 : 1;
    fare = roundTo5(Math.max(p.limits.city.min, r.base + r.perKm * (ride.distanceKm || 0)) * surge);
  }
  return fare;
}

/**
 * Fare this driver would charge for the ride with the active profile, capped at offer + myRateMaxAbove.
 * Null when it is not above the rider's offer (then the driver just accepts).
 */
async function counterFor(driver, ride) {
  const fare = await fareFor(driver, ride);
  if (fare == null) return null;
  const offer = ride.offeredFare;
  const capped = Math.min(fare, offer + config.myRateMaxAbove);
  return capped > offer ? capped : null;
}

module.exports = { limitsFor, profileOf, update, reset, fareFor, counterFor };
