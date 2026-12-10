import { Injectable, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { LocationService } from './location.service';
import { PushService } from './push.service';
import { SessionStore } from './session.store';
import { SocketService } from './socket.service';

const PING_MS = 20000;

/**
 * Driver online/offline state + periodic GPS pings while online.
 * Location keeps the 3 km dispatch radius accurate and is forwarded live
 * to the rider during an active trip.
 */
@Injectable({ providedIn: 'root' })
export class DriverPresenceService {
  private socket = inject(SocketService);
  private location = inject(LocationService);
  private push = inject(PushService);
  private session = inject(SessionStore);

  readonly online = signal(false);
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor() {
    // Re-announce status + location after reconnects and when returning to the app.
    this.socket.reconnected$.subscribe(() => this.online() && void this.ping());
    App.addListener('resume', () => this.online() && void this.ping()).catch(() => undefined);
  }

  /** Sync from the server-side user record (e.g. after app restart). */
  restore(): void {
    const u = this.session.user();
    if (u?.role === 'DRIVER' && u.isOnline) {
      this.online.set(true);
      this.startPings();
      void this.ping();
    }
  }

  async goOnline(): Promise<void> {
    const pos = await this.location.current();
    await this.push.register().catch((e) => console.warn('[push]', e)); // refresh fcmToken whenever the driver goes online
    await this.socket.emit('driver_status_update', { isOnline: true, lat: pos?.lat, lng: pos?.lng });
    this.online.set(true);
    this.patchUser(true);
    this.startPings();
  }

  async goOffline(): Promise<void> {
    await this.socket.emit('driver_status_update', { isOnline: false });
    this.online.set(false);
    this.patchUser(false);
    this.stopPings();
  }

  /** Send my location (also used by the trip screen); resolves with it, or null without GPS. */
  async ping(): Promise<{ lat: number; lng: number } | null> {
    const pos = await this.location.current();
    if (!pos) return null;
    await this.socket
      .emit('driver_status_update', { lat: pos.lat, lng: pos.lng, isOnline: this.online() ? true : undefined })
      .catch((e) => {
        if (e?.code === 'PASS_EXPIRED' || e?.code === 'NOT_VERIFIED') {
          this.online.set(false);
          this.stopPings();
        }
      });
    return pos;
  }

  private startPings(): void {
    this.stopPings();
    this.timer = setInterval(() => void this.ping(), PING_MS);
  }

  private stopPings(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private patchUser(isOnline: boolean): void {
    const u = this.session.user();
    if (u) void this.session.setUser({ ...u, isOnline });
  }
}
