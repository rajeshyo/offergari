import { Injectable, inject } from '@angular/core';
import { ApiService } from './api.service';
import { LocationService } from './location.service';
import { Landmark } from './models';

const LIMIT = 50;
const TTL = 5 * 60 * 1000;
const MAX_CACHE = 120;

interface Entry {
  items: Landmark[];
  complete: boolean; // fewer than LIMIT results: this answer holds every match
  at: number;
}

const norm = (s: string) =>
  (s || '')
    .toLowerCase()
    .replace(/[^a-z0-9ঀ-৿]+/g, ' ')
    .trim();

/**
 * Landmark search with as few server calls as possible:
 *  - the search box waits until typing pauses (debounce in the picker)
 *  - answers are cached for 5 minutes (typing back and forth costs nothing)
 *  - if "behal" already returned every match, "behala" is filtered on the phone, no call
 *  - one request at a time per text; the server searches in memory (no database query)
 */
@Injectable({ providedIn: 'root' })
export class LandmarkSearchService {
  private api = inject(ApiService);
  private location = inject(LocationService);
  private cache = new Map<string, Entry>();
  private pending = new Map<string, Promise<Landmark[]>>();
  /** for the "no network calls while typing" check in tests */
  calls = 0;

  async search(text: string): Promise<Landmark[]> {
    const q = norm(text);
    const hit = this.fresh(q);
    if (hit) return hit.items;

    // reuse a shorter text that already returned every match
    for (let k = q.length - 1; k >= 2; k--) {
      const prev = this.fresh(q.slice(0, k));
      if (prev?.complete) {
        const local = prev.items.filter((l) => matches(l, q));
        if (local.length) {
          this.put(q, local, true);
          return local;
        }
        break; // nothing locally: let the server try spelling variants
      }
    }

    if (this.pending.has(q)) return this.pending.get(q)!;
    const near = this.location.lastKnown;
    const p = this.api
      .post<{ items: Landmark[] }>('/api/landmarks/search', {
        q,
        limit: LIMIT,
        // rounded so nearby users share cache entries; only used for ranking
        lat: near ? Math.round(near.lat * 100) / 100 : undefined,
        lng: near ? Math.round(near.lng * 100) / 100 : undefined,
      })
      .then(({ items }) => {
        this.calls++;
        this.put(q, items, items.length < LIMIT);
        return items;
      })
      .finally(() => this.pending.delete(q));
    this.pending.set(q, p);
    return p;
  }

  private fresh(q: string): Entry | null {
    const e = this.cache.get(q);
    if (!e || Date.now() - e.at > TTL) return null;
    return e;
  }

  private put(q: string, items: Landmark[], complete: boolean) {
    this.cache.delete(q);
    this.cache.set(q, { items, complete, at: Date.now() });
    if (this.cache.size > MAX_CACHE) this.cache.delete(this.cache.keys().next().value!);
  }
}

/** Every typed word starts (or is inside) a word of the name, Bengali name or zone. */
function matches(l: Landmark, q: string): boolean {
  const hay = ' ' + norm(`${l.name} ${l.bnName ?? ''} ${l.zone}`) + ' ';
  return q.split(' ').every((w) => hay.includes(' ' + w) || (w.length >= 3 && hay.includes(w)));
}
