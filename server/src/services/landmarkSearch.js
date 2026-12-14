/**
 * In-memory landmark search.
 *
 * All active landmarks are loaded from MongoDB once, kept in server memory and reloaded only
 * when landmarks change (admin edits, imports, approved place requests) or every 10 minutes
 * if something changed. Typing in the app therefore costs no database query at all, even
 * with lakhs of landmarks (~300 bytes each: 1 lakh ≈ 30 MB of RAM).
 *
 * Matching (per word typed, every word must match):
 *   exact word > word prefix > inside a word > same consonants ("damdam" = "dum dum")
 *   > one typo (words of 4+ letters). Words can match the place name, its Bengali name or its
 *   zone, so typing an area ("behala") lists the places inside it. Popular places and places
 *   near the user rank higher.
 */
const { Landmark } = require('../models');
const { haversineKm } = require('../utils/geo');

const RELOAD_CHECK_MS = 10 * 60 * 1000;
const CACHE_MAX = 500;

let items = []; // prepared landmarks
let loadedAt = 0;
let stale = true;
let loading = null;
let lastStamp = '';
const cache = new Map(); // query -> results (LRU)

const ROMAN = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10' };
const BN_DIGITS = { '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };

/** lower-case, latin + Bengali letters/digits only, single spaces; "Sector V" = "sector 5", "২" = "2" */
function norm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[০-৯]/g, (d) => BN_DIGITS[d])
    .replace(/[^a-z0-9ঀ-৿]+/g, ' ')
    .trim()
    .split(' ')
    .map((w) => ROMAN[w] || w)
    .join(' ');
}

const INDEX_FROM = 20000; // above this many places, use the word-start index instead of checking every place
let index = null; // key -> list of item positions

/** Consonant skeleton for spelling variants common in Bengali-English: dum dum / damdam, behala / bihala. */
function skel(w) {
  return w
    .replace(/ph/g, 'f')
    .replace(/([bcdgjkpt])h/g, '$1')
    .replace(/sh/g, 's')
    .replace(/z/g, 'j')
    .replace(/w/g, 'b')
    .replace(/v/g, 'b')
    .replace(/q/g, 'k')
    .replace(/[aeiouy]/g, '')
    .replace(/(.)\1+/g, '$1');
}

/** true if a and b differ by at most one edit (insert / delete / replace / swap). */
function oneEdit(a, b) {
  if (a === b) return true;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true; // replace
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2); // swap
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

/** one typo, also while still typing: "bagui" ~ "baguiati", "behla" ~ "behala" */
function typo(q, w) {
  if (oneEdit(q, w)) return true;
  if (w.length <= q.length) return false;
  return oneEdit(q, w.slice(0, q.length)) || oneEdit(q, w.slice(0, q.length + 1)) || oneEdit(q, w.slice(0, q.length - 1));
}

function prepare(l) {
  const name = norm(l.name);
  const bn = norm(l.bnName);
  const zone = norm(l.zone);
  const nameWords = [...new Set([...name.split(' '), ...bn.split(' ')].filter(Boolean))];
  const zoneWords = zone.split(' ').filter(Boolean);
  return {
    doc: { _id: l._id, zone: l.zone, name: l.name, bnName: l.bnName || '', lat: l.lat, lng: l.lng, isPopular: !!l.isPopular },
    name,
    bn,
    compact: (name + ' ' + bn).replace(/ /g, ''),
    zoneCompact: zone.replace(/ /g, ''),
    compactSkel: skel(name.replace(/ /g, '')),
    hay: ' ' + nameWords.join(' ') + ' ' + zoneWords.join(' ') + ' ' + (name + bn + zone).replace(/ /g, ''),
    hayFirst: new Set([...nameWords, ...zoneWords].map((w) => w[0])),
    zoneSkelCompact: skel(zone.replace(/ /g, '')),
    nameWords,
    nameSkel: nameWords.map(skel),
    zoneWords,
    zoneSkel: zoneWords.map(skel),
  };
}

async function reload() {
  const docs = await Landmark.find({ isActive: true }).select('zone name bnName lat lng isPopular').lean();
  items = docs.map(prepare);
  // popular first, then by zone/name: the order used when nothing is typed
  items.sort((a, b) => (b.doc.isPopular - a.doc.isPopular) || a.doc.zone.localeCompare(b.doc.zone) || a.doc.name.localeCompare(b.doc.name));
  index = null;
  if (items.length > INDEX_FROM) {
    index = new Map();
    const add = (k, i) => {
      let s = index.get(k);
      if (!s) index.set(k, (s = []));
      if (s[s.length - 1] !== i) s.push(i);
    };
    items.forEach((it, i) => {
      for (const w of [...it.nameWords, ...it.zoneWords]) {
        add('w:' + w.slice(0, 2), i);
        add('s:' + skel(w).slice(0, 2), i);
      }
    });
  }
  cache.clear();
  loadedAt = Date.now();
  stale = false;
  lastStamp = await stamp();
}

async function stamp() {
  const [count, last] = await Promise.all([
    Landmark.estimatedDocumentCount(),
    Landmark.findOne().sort({ updatedAt: -1 }).select('updatedAt').lean(),
  ]);
  return `${count}:${last?.updatedAt?.getTime() || 0}`;
}

/** Make sure the in-memory list is loaded and fresh. */
async function ensure() {
  if (!stale && Date.now() - loadedAt < RELOAD_CHECK_MS) return;
  if (!stale) {
    // periodic check: reload only if the collection changed (one tiny query)
    loadedAt = Date.now();
    const s = await stamp().catch(() => lastStamp);
    if (s === lastStamp) return;
    stale = true;
  }
  if (!loading) loading = reload().finally(() => (loading = null));
  await loading;
}

/** Call after any landmark change. */
function invalidate() {
  stale = true;
  cache.clear();
}

/** Score one query word against a landmark; 0 = no match. */
function wordScore(q, qs, it) {
  let best = 0;
  for (let i = 0; i < it.nameWords.length; i++) {
    const w = it.nameWords[i];
    let s = 0;
    if (w === q) s = 100;
    else if (w.startsWith(q)) s = 75;
    else if (q.length >= 3 && w.includes(q)) s = 45;
    else if (w[0] !== q[0]) s = 0;
    else if (qs.length >= 2 && it.nameSkel[i].startsWith(qs) && it.nameSkel[i].length - qs.length <= 2) s = 35;
    else if (q.length >= 4 && w.length >= 4 && typo(q, w)) s = 30;
    if (s > best) best = s;
    if (best === 100) return best;
  }
  if (best) return best;
  for (let i = 0; i < it.zoneWords.length; i++) {
    const w = it.zoneWords[i];
    let s = 0;
    if (w === q) s = 60;
    else if (w.startsWith(q)) s = 45;
    else if (w[0] !== q[0]) s = 0;
    else if (qs.length >= 2 && it.zoneSkel[i].startsWith(qs) && it.zoneSkel[i].length - qs.length <= 2) s = 25;
    else if (q.length >= 4 && w.length >= 4 && oneEdit(q, w)) s = 20;
    if (s > best) best = s;
  }
  return best;
}

/**
 * @param {{q?:string, zone?:string, popular?:boolean, limit?:number, lat?:number, lng?:number}} o
 */
async function search(o = {}) {
  await ensure();
  const limit = Math.min(Math.max(Number(o.limit) || 50, 1), 200);
  const q = norm(o.q);
  const hasPos = Number.isFinite(o.lat) && Number.isFinite(o.lng);
  const key = `${q}|${o.zone || ''}|${o.popular ? 1 : 0}|${limit}|${hasPos ? `${o.lat.toFixed(2)},${o.lng.toFixed(2)}` : ''}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }

  let pool = items;
  if (o.zone) pool = pool.filter((it) => it.doc.zone === o.zone);
  if (o.popular) pool = pool.filter((it) => it.doc.isPopular);

  let out;
  if (!q) {
    out = pool.slice(0, limit).map((it) => it.doc);
  } else {
    const words = q.split(' ');
    const wskel = words.map(skel);
    const qCompact = q.replace(/ /g, '');
    const qSkel = skel(qCompact);
    const scored = [];
    const longest = words.reduce((a, w) => (w.length > a.length ? w : a), '');
    const q3 = longest.slice(0, 3);
    if (index && pool === items && longest.length >= 2) {
      // large list: only places having a word that starts like the longest typed word
      const pos = new Set([...(index.get('w:' + longest.slice(0, 2)) || []), ...(index.get('s:' + skel(longest).slice(0, 2)) || [])]);
      pool = [...pos].sort((a, b) => a - b).map((i) => items[i]);
    }
    for (const it of pool) {
      // cheap filter: some word starts with the same letter, or the text contains the first letters
      if (!it.hayFirst.has(longest[0]) && !it.hay.includes(q3)) continue;
      let total = 0;
      let ok = true;
      for (let i = 0; i < words.length; i++) {
        const s = wordScore(words[i], wskel[i], it);
        if (!s) {
          ok = false;
          break;
        }
        total += s;
      }
      // "citycentre" / "city centre 2": match ignoring spaces
      if (!ok && qCompact.length >= 4) {
        total = 0;
        if (it.compact.includes(qCompact)) total = 55;
        else if (qSkel.length >= 3 && it.compactSkel.startsWith(qSkel)) total = 40; // "damdom" ~ "Dum Dum ..."
        else if (it.zoneCompact.startsWith(qCompact)) total = 30;
        else if (qSkel.length >= 3 && it.zoneSkelCompact.startsWith(qSkel)) total = 22;
        if (total) {
          ok = true;
          total *= words.length;
        }
      }
      if (!ok) continue;
      let score = total / words.length;
      if (it.name.startsWith(q) || it.bn.startsWith(q)) score += 40;
      else if (it.name.includes(q)) score += 15;
      if (it.doc.isPopular) score += 12;
      if (hasPos) score += Math.max(0, 20 - haversineKm(o.lat, o.lng, it.doc.lat, it.doc.lng) * 2);
      scored.push([score, it]);
    }
    scored.sort((a, b) => b[0] - a[0] || a[1].doc.name.length - b[1].doc.name.length);
    out = scored.slice(0, limit).map(([, it]) => it.doc);
  }

  cache.set(key, out);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
  return out;
}

/** Nearest active landmarks to a point (in memory). */
async function nearest(lat, lng, limit = 5) {
  await ensure();
  const dLat = 0.2; // ~22 km box first, then exact distance
  const ranked = [];
  for (const it of items) {
    const d = it.doc;
    if (Math.abs(d.lat - lat) > dLat || Math.abs(d.lng - lng) > dLat) continue;
    ranked.push([haversineKm(lat, lng, d.lat, d.lng), d]);
  }
  ranked.sort((a, b) => a[0] - b[0]);
  return ranked.slice(0, limit).map(([km, d]) => ({ ...d, distanceKm: Math.round(km * 100) / 100 }));
}

async function zones() {
  await ensure();
  return [...new Set(items.map((it) => it.doc.zone))].sort();
}

module.exports = { search, nearest, zones, invalidate, ensure, _norm: norm, _skel: skel, _oneEdit: oneEdit };
