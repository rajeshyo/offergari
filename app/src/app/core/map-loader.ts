import type * as Maplibre from 'maplibre-gl';
import { Landmark } from './models';

/**
 * Free street map: MapLibre (open source) + OpenFreeMap tiles (OpenStreetMap data).
 * No API key, no card, no usage limit. The library (~1 MB) is downloaded only when a map is
 * first shown, so app start-up is not slowed down. To switch provider later, change MAP_STYLE.
 */
export const MAP_STYLE = 'https://tiles.openfreemap.org/styles/fiord';
export const KOLKATA = { lat: 22.5726, lng: 88.3639 };

let lib: Promise<typeof Maplibre> | null = null;

/** True when this phone / browser can draw the map (needs WebGL). */
export function mapsSupported(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export function loadMaplibre(): Promise<typeof Maplibre> {
  if (!lib) {
    lib = import('maplibre-gl').then((m: any) => (m.default ?? m) as typeof Maplibre);
    lib.catch(() => (lib = null)); // allow a retry after a network error
  }
  return lib;
}

type LatLng = { lat: number; lng: number };
/** Free road routing (OSRM, OpenStreetMap roads; no key). Only used to draw the line on the map. */
export const ROUTE_URL = 'https://router.project-osrm.org/route/v1/driving/';
const routeCache = new Map<string, Promise<[number, number][] | null>>();

/**
 * Road path from a to b as [lng, lat] points, or null if the route server is slow / down
 * (then the caller draws a straight line). Results are cached so the same trip asks only once.
 */
export function roadRoute(a: LatLng, b: LatLng): Promise<[number, number][] | null> {
  const key = [a.lng, a.lat, b.lng, b.lat].map((n) => n.toFixed(5)).join(',');
  let hit = routeCache.get(key);
  if (!hit) {
    hit = (async () => {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 6000);
      try {
        const url = `${ROUTE_URL}${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
        const res = await fetch(url, { signal: ctl.signal });
        if (!res.ok) return null;
        const coords = (await res.json())?.routes?.[0]?.geometry?.coordinates;
        return Array.isArray(coords) && coords.length > 1 ? (coords as [number, number][]) : null;
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    })();
    hit.then((r) => r || routeCache.delete(key)); // don't remember failures
    routeCache.set(key, hit);
  }
  return hit;
}

/** Pin marker element (green pickup / red drop) for MapLibre markers. */
export function pinElement(kind: 'pickup' | 'drop', size = 30): HTMLElement {
  const color = kind === 'pickup' ? '#16a34a' : '#dc2626';
  const el = document.createElement('div');
  el.style.width = `${size}px`;
  el.style.height = `${Math.round(size * 1.3)}px`;
  el.innerHTML = `<svg viewBox="0 0 38 50" width="100%" height="100%" aria-hidden="true">
    <path d="M19 2C9.6 2 2 9.6 2 19c0 12.5 17 29 17 29s17-16.5 17-29C36 9.6 28.4 2 19 2z" fill="${color}" stroke="#fff" stroke-width="3"/>
    <circle cx="19" cy="19" r="6.5" fill="#fff"/></svg>`;
  return el;
}

/** Icon for a place, guessed from its name (our list has no categories; free and good enough). */
export function placeIcon(p: Pick<Landmark, 'name'>): string {
  const n = p.name.toLowerCase();
  if (/airport|terminal/.test(n)) return '✈️';
  if (/metro|railway|station|junction|halt/.test(n)) return '🚉';
  if (/bus (stand|stop|depot|terminus)|bus$/.test(n)) return '🚌';
  if (/hospital|clinic|nursing|medical|diagnostic|health/.test(n)) return '🏥';
  if (/mall|market|bazar|bazaar|plaza|complex|big bazaar|spencer|more\b|reliance/.test(n)) return '🛍️';
  if (/school|college|university|institute|academy/.test(n)) return '🎓';
  if (/temple|mandir|kali|church|mosque|masjid|gurdwara|math\b/.test(n)) return '🛕';
  if (/park|lake|garden|maidan|eco/.test(n)) return '🌳';
  if (/hotel|lodge|inn|resort/.test(n)) return '🏨';
  if (/bank|atm/.test(n)) return '🏦';
  if (/restaurant|cafe|café|food|biryani|sweets|dhaba/.test(n)) return '🍴';
  if (/police|thana/.test(n)) return '🚓';
  if (/petrol|fuel|pump/.test(n)) return '⛽';
  if (/office|tower|it park|techno|sector/.test(n)) return '🏢';
  return '📍';
}

/** Split text into plain / bold parts where it matches the typed words (Rapido-style highlight). */
export function highlight(text: string, query: string): Array<{ t: string; b: boolean }> {
  const words = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (!words.length) return [{ t: text, b: false }];
  const low = text.toLowerCase();
  const marks = new Array(text.length).fill(false);
  for (const w of words) {
    let i = low.indexOf(w);
    while (i >= 0) {
      for (let k = i; k < i + w.length; k++) marks[k] = true;
      i = low.indexOf(w, i + w.length);
    }
  }
  const out: Array<{ t: string; b: boolean }> = [];
  for (let i = 0; i < text.length; i++) {
    const last = out[out.length - 1];
    if (last && last.b === marks[i]) last.t += text[i];
    else out.push({ t: text[i], b: marks[i] });
  }
  return out;
}

/** Exact pin -> Landmark-shaped stop, named after the nearest saved place (same rule as the server). */
export function pinFrom(here: { lat: number; lng: number }, near: Landmark, atPlace: boolean): Landmark {
  return {
    _id: `pin:${here.lat.toFixed(6)},${here.lng.toFixed(6)}`,
    pin: true,
    zone: near.zone,
    name: atPlace ? near.name : `Near ${near.name}`,
    bnName: near.bnName ? (atPlace ? near.bnName : `${near.bnName}-এর কাছে`) : undefined,
    lat: Math.round(here.lat * 1e6) / 1e6,
    lng: Math.round(here.lng * 1e6) / 1e6,
  };
}
