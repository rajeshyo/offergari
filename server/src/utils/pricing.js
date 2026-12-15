/**
 * OfferGari pricing engine.
 *  - distance = Haversine straight line x 1.25 road-detour buffer
 *  - fare     = max(minFare, base + perKm * distance), rounded to nearest ₹5
 *  - +20% night surge between 18:00 and 06:00 IST
 *  - riders may not offer less than 85% of the recommended fare
 */
const { haversineKm, round } = require('./geo');

const ROAD_DETOUR_FACTOR = 1.25;
const NIGHT_SURGE_MULTIPLIER = 1.2;
const BID_FLOOR_RATIO = 0.85;

/** City fares. Defaults below; the admin panel can change base / perKm / min (services/pricingConfig.js). */
const DEFAULT_RATE_CARD = Object.freeze({
  BIKE: { base: 15, perKm: 7, min: 25, capacity: '1 rider' },
  E_BIKE: { base: 12, perKm: 6, min: 20, capacity: '1 rider (electric)' },
  TOTO_SHARING: { base: 10, perKm: 4, min: 15, capacity: '1 seat (shared)' },
  TOTO_PERSONAL: { base: 25, perKm: 9, min: 35, capacity: '4 riders' },
  AUTO: { base: 25, perKm: 11, min: 35, capacity: '3 riders' },
  CAB: { base: 50, perKm: 14, min: 80, capacity: '4 riders (non-AC)' }, // shown as 'Cab Non AC'
  CAB_AC: { base: 60, perKm: 16, min: 100, capacity: '4 riders (AC)' },
  CAB_XL: { base: 80, perKm: 20, min: 130, capacity: '6 riders (AC)' },
  TOTO_GOODS: { base: 35, perKm: 11, min: 45, capacity: 'up to 300 kg' },
  MARUTI_FULL: { base: 50, perKm: 13, min: 60, capacity: 'up to 500 kg' },
  MOTORVAN_FULL: { base: 60, perKm: 15, min: 75, capacity: 'up to 800 kg' },
});

const RATE_CARD = Object.fromEntries(Object.entries(DEFAULT_RATE_CARD).map(([k, v]) => [k, { ...v }])); // live (admin-editable)
const VEHICLE_TYPES = Object.keys(DEFAULT_RATE_CARD);

/** Hour of day (0-23) in India Standard Time regardless of the server's timezone. */
function istHour(date = new Date()) {
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes();
  return Math.floor(((utcMinutes + 330) % 1440) / 60); // IST = UTC + 5:30
}

/** Night surge applies from 18:00 (inclusive) to 06:00 (exclusive) IST. */
function isNightSurge(date = new Date()) {
  const h = istHour(date);
  return h >= 18 || h < 6;
}

/** Road distance estimate (km) between two {lat,lng} points. */
function roadDistanceKm(from, to) {
  return round(haversineKm(from.lat, from.lng, to.lat, to.lng) * ROAD_DETOUR_FACTOR, 2);
}

/** Round to the nearest ₹5 so the -₹5/+₹5 offer buttons land on clean numbers. */
const roundTo5 = (n) => Math.round(n / 5) * 5;

/** Lowest fare a rider may offer: 85% of recommended, rounded up. */
function minAllowedOffer(recommendedFare) {
  return Math.ceil(recommendedFare * BID_FLOOR_RATIO);
}

/**
 * @param {string} vehicleType key of RATE_CARD
 * @param {number} distanceKm road distance (already includes the detour factor)
 * @param {Date} [at] booking time (for night surge)
 */
function calculateFare(vehicleType, distanceKm, at = new Date()) {
  const rate = RATE_CARD[vehicleType];
  if (!rate) throw new Error(`Unknown vehicle type: ${vehicleType}`);
  const surge = isNightSurge(at);
  const multiplier = surge ? NIGHT_SURGE_MULTIPLIER : 1;
  const raw = Math.max(rate.min, rate.base + rate.perKm * distanceKm) * multiplier;
  const floor = Math.ceil(rate.min * multiplier);
  const recommendedFare = Math.max(roundTo5(raw), floor);
  return {
    vehicleType,
    distanceKm,
    recommendedFare,
    minOffer: minAllowedOffer(recommendedFare),
    isNightSurge: surge,
  };
}

/* ---------------- Outstation (Kolkata -> Burdwan, Bolpur, Digha ...) ---------------- */

/** Cabs only, cheaper per-km than city rides. Tolls / parking / state tax are paid by the rider. */
const DEFAULT_OUTSTATION = Object.freeze({ rates: Object.freeze({ CAB: 12, CAB_AC: 14, CAB_XL: 18 }), minKm: 50, nightCharge: 300 });
/** Live outstation settings (admin-editable): per-km rate per cab, minimum billed km one way, driver allowance per night. */
const OUTSTATION = { rates: { ...DEFAULT_OUTSTATION.rates }, minKm: DEFAULT_OUTSTATION.minKm, nightCharge: DEFAULT_OUTSTATION.nightCharge };
const OUTSTATION_RATE = OUTSTATION.rates;
const OUTSTATION_TYPES = Object.keys(DEFAULT_OUTSTATION.rates);
const OUTSTATION_MIN_TRIP_KM = 20; // shorter than this is a city ride
const OUTSTATION_MAX_TRIP_KM = 600;

const roundTo10 = (n) => Math.round(n / 10) * 10;

/** Nights away on a round trip = calendar days (IST) between start and return. */
function outstationNights(start, ret) {
  if (!ret) return 0;
  const day = (d) => Math.floor((d.getTime() + 330 * 60000) / 86400000); // IST calendar day
  return Math.max(0, day(ret) - day(start));
}

/**
 * @param {string} vehicleType CAB | CAB_AC | CAB_XL
 * @param {number} distanceKm one-way road distance
 * @param {{roundTrip?: boolean, nights?: number}} [opts]
 */
function calculateOutstationFare(vehicleType, distanceKm, { roundTrip = false, nights = 0 } = {}) {
  const rate = OUTSTATION_RATE[vehicleType];
  if (!rate) throw new Error(`Not available for outstation: ${vehicleType}`);
  const billKm = Math.max(OUTSTATION.minKm, distanceKm) * (roundTrip ? 2 : 1);
  const recommendedFare = roundTo10(billKm * rate + (roundTrip ? nights * OUTSTATION.nightCharge : 0));
  return {
    vehicleType,
    distanceKm,
    recommendedFare,
    minOffer: minAllowedOffer(recommendedFare),
    isNightSurge: false,
    perKm: rate,
    roundTrip: !!roundTrip,
    nights: roundTrip ? nights : 0,
  };
}

/** Outstation estimates for the cab types. */
function estimateOutstation(distanceKm, opts) {
  return OUTSTATION_TYPES.map((vt) => ({ ...calculateOutstationFare(vt, distanceKm, opts), capacity: RATE_CARD[vt].capacity }));
}

/**
 * Apply admin overrides. cityRates: { BIKE: {base, perKm, min}, ... }; outstation: { rates, minKm, nightCharge }.
 * Missing values keep the defaults.
 */
function applyOverrides({ cityRates = {}, outstation = {} } = {}) {
  for (const vt of VEHICLE_TYPES) {
    const o = cityRates[vt] || {};
    const d = DEFAULT_RATE_CARD[vt];
    RATE_CARD[vt] = { ...d, base: o.base ?? d.base, perKm: o.perKm ?? d.perKm, min: o.min ?? d.min };
  }
  for (const vt of OUTSTATION_TYPES) OUTSTATION.rates[vt] = outstation.rates?.[vt] ?? DEFAULT_OUTSTATION.rates[vt];
  OUTSTATION.minKm = outstation.minKm ?? DEFAULT_OUTSTATION.minKm;
  OUTSTATION.nightCharge = outstation.nightCharge ?? DEFAULT_OUTSTATION.nightCharge;
}

/** Fare estimates for every vehicle type between two landmarks. */
/** Road distance pickup -> stops... -> drop. */
function routeDistanceKm(points) {
  let km = 0;
  for (let i = 1; i < points.length; i++) km += roadDistanceKm(points[i - 1], points[i]);
  return round(km, 2);
}

function estimateAll(pickup, drop, at = new Date(), via = []) {
  const distanceKm = routeDistanceKm([pickup, ...via, drop]);
  return VEHICLE_TYPES.map((vt) => ({ ...calculateFare(vt, distanceKm, at), capacity: RATE_CARD[vt].capacity }));
}

module.exports = {
  routeDistanceKm,
  RATE_CARD,
  VEHICLE_TYPES,
  ROAD_DETOUR_FACTOR,
  NIGHT_SURGE_MULTIPLIER,
  BID_FLOOR_RATIO,
  istHour,
  isNightSurge,
  roadDistanceKm,
  calculateFare,
  minAllowedOffer,
  estimateAll,
  OUTSTATION_RATE,
  OUTSTATION_TYPES,
  OUTSTATION,
  DEFAULT_OUTSTATION,
  DEFAULT_RATE_CARD,
  applyOverrides,
  OUTSTATION_MIN_TRIP_KM,
  OUTSTATION_MAX_TRIP_KM,
  outstationNights,
  calculateOutstationFare,
  estimateOutstation,
};
