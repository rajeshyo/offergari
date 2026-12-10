/**
 * Geo helpers. No paid map APIs: all distance maths is the Haversine
 * great-circle formula over pre-saved landmark coordinates.
 */
const EARTH_RADIUS_KM = 6371;
const toRad = (deg) => (deg * Math.PI) / 180;

/** Straight-line distance in km between two lat/lng points. */
function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(a));
}

/** Lat/lng bounding box around a point, to pre-filter Mongo queries before the exact Haversine check. */
function boundingBox(lat, lng, radiusKm) {
  const dLat = radiusKm / 111.32;
  const dLng = radiusKm / (111.32 * Math.cos(toRad(lat)));
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}

/** Returns { item, distanceKm } for the closest item ({lat,lng}), or null. */
function nearest(lat, lng, items) {
  let best = null;
  for (const it of items) {
    const d = haversineKm(lat, lng, it.lat, it.lng);
    if (!best || d < best.distanceKm) best = { item: it, distanceKm: d };
  }
  return best;
}

const round = (n, dp = 2) => Math.round(n * 10 ** dp) / 10 ** dp;

module.exports = { haversineKm, boundingBox, nearest, round };
