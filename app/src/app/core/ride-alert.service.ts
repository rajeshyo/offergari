import { Injectable, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { ModalController } from '@ionic/angular/standalone';
import { Subscription } from 'rxjs';
import { AlertResult, IncomingAlertComponent } from '../pages/driver/incoming-alert/incoming-alert.component';
import { ApiService } from './api.service';
import { DriverPresenceService } from './driver-presence.service';
import { RideAlert } from './models';
import { PushService } from './push.service';
import { SessionStore } from './session.store';
import { SocketService } from './socket.service';
import { UiService } from './ui.service';
import { I18nService } from './i18n.service';
import { AlertSoundService } from './alert-sound.service';

/**
 * Queues incoming ride requests for drivers and shows them one at a time
 * in the full-screen IncomingAlertComponent. Sources: Socket.IO
 * `incoming_ride_alert`, FCM pushes (tap / foreground) and app resume.
 * While the driver has the "Ride requests" page open (list mode) new requests
 * go into `list` with a short ping instead of popping up; tapping one opens the card.
 */
@Injectable({ providedIn: 'root' })
export class RideAlertService {
  private socket = inject(SocketService);
  private api = inject(ApiService);
  private push = inject(PushService);
  private modal = inject(ModalController);
  private router = inject(Router);
  private session = inject(SessionStore);
  private presence = inject(DriverPresenceService);
  private ui = inject(UiService);
  private i18n = inject(I18nService);
  private sound = inject(AlertSoundService);

  /** Every open request near me, newest first (shown on the Ride requests page). */
  readonly list = signal<RideAlert[]>([]);
  private listMode = false;
  private pruneTimer: ReturnType<typeof setInterval> | null = null;

  private queue: RideAlert[] = [];
  private seen = new Set<string>();
  private showing = false;
  /** Ride id of the card on screen (its own updates go to the card, not a second popup). */
  private showingId: string | null = null;
  private onTrip = false;
  private subs: Subscription | null = null;

  start(): void {
    if (this.subs) return;
    this.subs = new Subscription();
    this.subs.add(this.socket.on<RideAlert>('incoming_ride_alert').subscribe((a) => this.enqueue(a)));
    this.subs.add(
      this.socket.on<{ rideId: string }>('ride_taken').subscribe(({ rideId }) => {
        this.queue = this.queue.filter((q) => q.rideId !== rideId);
        this.remove(rideId);
      })
    );
    this.subs.add(
      this.socket.on<{ rideId: string; offeredFare: number; fuelBonus?: number }>('ride_updated').subscribe((e) => {
        this.list.update((l) => l.map((a) => (a.rideId === e.rideId ? { ...a, offeredFare: e.offeredFare, fuelBonus: e.fuelBonus || a.fuelBonus } : a)));
      })
    );
    this.subs.add(this.push.rideAlert$.subscribe(() => void this.fetchOpen()));
    this.subs.add(this.socket.reconnected$.subscribe(() => void this.fetchOpen()));
    App.addListener('resume', () => void this.fetchOpen()).catch(() => undefined);
    // Opened from a ride-request notification / full-screen alert while the app was closed.
    void this.fetchOpen();
  }

  stop(): void {
    this.subs?.unsubscribe();
    this.subs = null;
    this.queue = [];
    this.list.set([]);
  }

  /** Ride requests page on screen: list instead of popups. */
  setListMode(v: boolean): void {
    this.listMode = v;
    if (this.pruneTimer) clearInterval(this.pruneTimer);
    this.pruneTimer = null;
    if (v) {
      this.queue = [];
      this.pruneTimer = setInterval(() => this.prune(), 5000);
      void this.fetchOpen();
    }
  }

  /** Open one request from the list as the full card (accept / counter / decline). */
  open(a: RideAlert): void {
    if (this.showing) return;
    void this.showModal(a);
  }

  remove(rideId: string): void {
    this.list.update((l) => l.filter((a) => a.rideId !== rideId));
  }

  private prune(): void {
    const now = Date.now();
    this.list.update((l) => l.filter((a) => !a.searchExpiresAt || new Date(a.searchExpiresAt).getTime() > now));
  }

  /** Trip screen calls this so no alerts pop up during a trip. */
  setOnTrip(v: boolean): void {
    this.onTrip = v;
    this.queue = [];
    this.list.set([]);
  }

  /** Pull open nearby requests over REST (after a push tap or reconnect). */
  async fetchOpen(): Promise<void> {
    if (this.session.role() !== 'DRIVER' || !this.presence.online() || this.onTrip) return;
    try {
      const { items } = await this.api.get<{ items: RideAlert[] }>('/api/rides/open-requests');
      items.forEach((a) => this.enqueue(a, true));
    } catch {
      /* ignore */
    }
  }

  private enqueue(a: RideAlert, fromFetch = false): void {
    if (this.onTrip || this.session.role() !== 'DRIVER') return;
    const known = this.list().some((x) => x.rideId === a.rideId);
    this.list.update((l) => (known ? l.map((x) => (x.rideId === a.rideId ? { ...x, ...a } : x)) : [a, ...l]));
    if (this.listMode) {
      if (!known && this.showingId !== a.rideId) this.sound.ping();
      return;
    }
    if (fromFetch && this.seen.has(a.rideId)) return;
    if (this.showingId === a.rideId) return;
    if (this.queue.some((q) => q.rideId === a.rideId)) return;
    this.seen.add(a.rideId);
    this.queue.push(a);
    void this.showNext();
  }

  private async showNext(): Promise<void> {
    if (this.showing || this.onTrip) return;
    const next = this.queue.shift();
    if (!next) return;
    await this.showModal(next);
  }

  private async showModal(next: RideAlert): Promise<void> {
    this.showing = true;
    this.showingId = next.rideId;
    try {
      const m = await this.modal.create({
        component: IncomingAlertComponent,
        componentProps: { alert: next },
        backdropDismiss: false,
        cssClass: 'fullscreen-modal',
      });
      await m.present();
      const { data } = await m.onDidDismiss<AlertResult>();
      if (data?.outcome === 'accepted') {
        this.queue = [];
        this.list.set([]);
        this.onTrip = true;
        await this.router.navigateByUrl(`/driver/trip/${data.ride._id}`, { state: { ride: data.ride } });
      } else if (data?.outcome === 'taken') {
        this.remove(next.rideId);
        await this.ui.toast(this.i18n.t('alert.taken'), 'warning');
      } else if (data?.outcome === 'closed') {
        this.remove(next.rideId);
      } else if (data?.outcome === 'declined') {
        this.remove(next.rideId);
        await this.ui.toast(this.i18n.t('alert.declined'), 'warning');
      }
    } finally {
      this.showing = false;
      this.showingId = null;
      void this.showNext();
    }
  }
}
