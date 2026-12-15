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

const RATE_CARD = Object.freeze({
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

const VEHICLE_TYPES = Object.keys(RATE_CARD);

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

/** Fare estimates for every vehicle type between two landmarks. */
function estimateAll(pickup, drop, at = new Date()) {
  const distanceKm = roadDistanceKm(pickup, drop);
  return VEHICLE_TYPES.map((vt) => ({ ...calculateFare(vt, distanceKm, at), capacity: RATE_CARD[vt].capacity }));
}

module.exports = {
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
};
