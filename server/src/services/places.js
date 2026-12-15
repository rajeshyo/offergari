/**
 * Places outside our own landmark list (outstation trips: Burdwan, Bolpur, Digha ...).
 *  - search / reverse: OpenStreetMap Nominatim (free, no key)
 *  - road distance:    OSRM public router (free, no key)
 * Both are shared free services, so: results are cached, Nominatim gets at most 1 request
 * per second from this server (their usage policy), and every call has a short timeout with a
 * safe fallback. Set GEO_OFFLINE=1 (tests) to never call the network.
 */
const { haversineKm, round } = require('../utils/geo');

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';
const UA = 'OfferGari/1.0 (ride booking app)';
const TIMEOUT_MS = 6000;
const ROAD_FACTOR_FALLBACK = 1.3; // straight line x 1.3 when the router is unavailable

const offline = () => process.env.GEO_OFFLINE === '1';

/* ---- tiny LRU-ish cache ---- */
function cache(max) {
  const m = new Map();
  return {
    get: (k) => {
      if (!m.has(k)) return undefined;
      const v = m.get(k);
      m.delete(k);
      m.set(k, v);
      return v;
    },
    set: (k, v) => {
      m.set(k, v);
      if (m.size > max) m.delete(m.keys().next().value);
    },
  };
}
const searchCache = cache(500);
const reverseCache = cache(2000);
const routeCache = cache(2000);

/* ---- Nominatim: one request per second, queued ---- */
let chain = Promise.resolve();
let lastCall = 0;
let queued = 0;
const MAX_QUEUE = 8; // busy: answer 'no result' instead of making people wait
function nominatim(path) {
  if (queued >= MAX_QUEUE) return Promise.reject(new Error('busy'));
  queued++;
  const run = chain.then(async () => {
    const wait = lastCall + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    return getJson(NOMINATIM + path, { 'User-Agent': UA, 'Accept-Language': 'en' });
  });
  chain = run.catch(() => {});
  return run.finally(() => queued--);
}

async function getJson(url, headers = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { headers, signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

/** Short readable name from a Nominatim result: "Santiniketan, Bolpur" */
function shortName(r) {
  const a = r.address || {};
  const main = r.name || a.amenity || a.tourism || a.suburb || a.neighbourhood || a.village || a.town || a.city || '';
  const area = a.town || a.city || a.village || a.county || a.state_district || '';
  const parts = [main, area !== main ? area : ''].filter(Boolean);
  return parts.length ? parts.join(', ') : String(r.display_name || '').split(',').slice(0, 2).join(',').trim();
}
const areaOf = (r) => {
  const a = r.address || {};
  return a.state_district || a.county || a.state || '';
};

/**
 * Search places in India (West Bengal first). Returns [{ name, area, lat, lng }].
 * @param {string} q
 */
async function search(q) {
  const query = String(q || '').trim().slice(0, 80);
  if (query.length < 3 || offline()) return [];
  const key = query.toLowerCase();
  const hit = searchCache.get(key);
  if (hit) return hit;
  try {
    // viewbox = West Bengal and neighbours (preferred, not a hard limit)
    const rows = await nominatim(
      `/search?format=jsonv2&addressdetails=1&limit=8&countrycodes=in&viewbox=85.8,27.3,89.9,21.4&q=${encodeURIComponent(query)}`
    );
    const out = (Array.isArray(rows) ? rows : []).map((r) => ({
      name: shortName(r),
      area: areaOf(r),
      lat: round(Number(r.lat), 6),
      lng: round(Number(r.lon), 6),
    }));
    searchCache.set(key, out);
    return out;
  } catch {
    return [];
  }
}

/** Name of the place at a point, or null. */
async function reverse(lat, lng) {
  if (offline()) return null;
  const key = `${lat.toFixed(4)},${lng.toFixed(4)}`;
  const hit = reverseCache.get(key);
  if (hit !== undefined) return hit;
  try {
    const r = await nominatim(`/reverse?format=jsonv2&addressdetails=1&zoom=16&lat=${lat}&lon=${lng}`);
    const out = r && !r.error ? { name: shortName(r), area: areaOf(r) } : null;
    reverseCache.set(key, out);
    return out;
  } catch {
    return null;
  }
}

/** One-way road distance in km (router), falling back to straight line x 1.3. */
async function roadKm(a, b) {
  const straight = haversineKm(a.lat, a.lng, b.lat, b.lng);
  const fallback = round(straight * ROAD_FACTOR_FALLBACK, 1);
  if (offline()) return fallback;
  const key = [a.lat, a.lng, b.lat, b.lng].map((n) => n.toFixed(4)).join(',');
  const hit = routeCache.get(key);
  if (hit) return hit;
  try {
    const j = await getJson(`${OSRM}${a.lng},${a.lat};${b.lng},${b.lat}?overview=false`, { 'User-Agent': UA });
    const m = j?.routes?.[0]?.distance;
    if (!Number.isFinite(m) || m <= 0) return fallback;
    const km = round(m / 1000, 1);
    routeCache.set(key, km);
    return km;
  } catch {
    return fallback;
  }
}

module.exports = { search, reverse, roadKm };
