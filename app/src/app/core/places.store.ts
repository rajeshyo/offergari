import { Injectable, signal } from '@angular/core';
import { Landmark } from './models';
import { metresBetween } from './util';

const RECENT_KEY = 'og_recent_places';
const SAVED_KEY = 'og_saved_places';
const MAX_RECENT = 6;

export type SavedKind = 'home' | 'work';

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

/** Only the fields worth keeping on the phone. */
const slim = (p: Landmark): Landmark => ({
  _id: p._id,
  zone: p.zone,
  name: p.name,
  bnName: p.bnName,
  lat: p.lat,
  lng: p.lng,
  ...(p.pin ? { pin: true } : {}),
});

/**
 * Recent places and saved Home / Work, kept on the phone (no server, no cost).
 * Places within 30 m of each other count as the same place.
 */
@Injectable({ providedIn: 'root' })
export class PlacesStore {
  readonly recent = signal<Landmark[]>(read<Landmark[]>(RECENT_KEY, []));
  readonly saved = signal<Partial<Record<SavedKind, Landmark>>>(read(SAVED_KEY, {}));

  addRecent(p: Landmark) {
    const list = [slim(p), ...this.recent().filter((r) => metresBetween(r, p) > 30)].slice(0, MAX_RECENT);
    this.recent.set(list);
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  }

  save(kind: SavedKind, p: Landmark) {
    const next = { ...this.saved(), [kind]: slim(p) };
    this.saved.set(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  }

  remove(kind: SavedKind) {
    const next = { ...this.saved() };
    delete next[kind];
    this.saved.set(next);
    localStorage.setItem(SAVED_KEY, JSON.stringify(next));
  }
}
