import { Injectable, inject } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { Observable, of } from 'rxjs';
import { SessionStore } from './session.store';

/**
 * Old / low-memory phone, or "Remove animations" switched on in Android settings.
 * Then decorative animations and page-slide transitions are switched off (html.og-lite).
 */
export function detectLiteMode(): boolean {
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    const mem = nav.deviceMemory; // GB, rounded (0.5, 1, 2, 4, 8...)
    const cores = nav.hardwareConcurrency;
    if (mem && mem <= 2) return true;
    // 4 or fewer cores AND little / unknown memory: typical old budget phone
    if (cores && cores <= 4 && (!mem || mem <= 4)) return true;
  } catch {
    /* ignore */
  }
  return false;
}

/**
 * Preload only the logged-in user's own pages (a rider never downloads/parses driver screens
 * and vice versa). Login and other pages load when they are opened.
 */
@Injectable({ providedIn: 'root' })
export class RolePreloading implements PreloadingStrategy {
  private session = inject(SessionStore);

  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    const role = this.session.role();
    const path = route.path || '';
    if (role === 'RIDER' && path.startsWith('rider')) return load();
    if (role === 'DRIVER' && path.startsWith('driver')) return load();
    return of(null);
  }
}
