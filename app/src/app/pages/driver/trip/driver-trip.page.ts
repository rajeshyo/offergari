import { DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonButton, IonContent, IonHeader, IonIcon, IonSpinner, IonToolbar, ModalController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { backspaceOutline, callOutline, locateOutline, logoWhatsapp, mapOutline, navigateOutline, star } from 'ionicons/icons';
import { Subscription } from 'rxjs';
import { ApiService } from '../../../core/api.service';
import { DriverPresenceService } from '../../../core/driver-presence.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { GpsPoint, Ride } from '../../../core/models';
import { RideAlertService } from '../../../core/ride-alert.service';
import { SessionStore } from '../../../core/session.store';
import { SocketService } from '../../../core/socket.service';
import { UiService } from '../../../core/ui.service';
import { ago, fmtDistance, initials, mapsDirectionsLink, mapsPinLink, metresBetween, openExternal, telLink, whatsappLink } from '../../../core/util';
import { vehicleMeta } from '../../../core/vehicles';
import { UpiQrComponent } from '../../../shared/upi-qr.component';
import { MiniMapComponent } from '../../../shared/mini-map.component';
import { WaitTimerComponent } from '../../../shared/wait-timer.component';
import { AddPlaceComponent } from '../../../shared/add-place.component';
import { LocationService } from '../../../core/location.service';

@Component({
  selector: 'app-driver-trip',
  standalone: true,
  imports: [DecimalPipe, IonHeader, IonToolbar, IonContent, IonButton, IonIcon, IonSpinner, TranslatePipe, MiniMapComponent, WaitTimerComponent],
  templateUrl: './driver-trip.page.html',
  styleUrls: ['./driver-trip.page.scss'],
})
export class DriverTripPage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ApiService);
  private socket = inject(SocketService);
  private modal = inject(ModalController);
  private ui = inject(UiService);
  private presence = inject(DriverPresenceService);
  private alerts = inject(RideAlertService);
  private session = inject(SessionStore);
  private location = inject(LocationService);
  i18n = inject(I18nService);

  readonly initials = initials;
  readonly vehicleMeta = vehicleMeta;
  readonly keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'];

  rideId = '';
  ride = signal<Ride | null>(null);
  pin = signal('');
  busy = signal<string | null>(null);
  pinError = signal(false);
  private finished = false;
  private subs = new Subscription();
  private pingTimer?: ReturnType<typeof setInterval>;
  private clockTimer?: ReturnType<typeof setInterval>;

  /** Rider's live GPS (socket) or the exact pin sent at booking. */
  riderLoc = signal<GpsPoint | null>(null);
  riderLocIsLive = signal(false);
  /** Ticks every 5 s so "updated 20s ago" stays fresh. */
  now = signal(Date.now());
  myPos = signal<{ lat: number; lng: number } | null>(null);
  readonly ago = ago;

  riderAway = computed(() => {
    const r = this.riderLoc();
    const me = this.myPos();
    return r && me ? fmtDistance(metresBetween(me, r)) : null;
  });

  started = computed(() => this.ride()?.status === 'IN_PROGRESS');
  /**
   * Navigate to the rider's exact location (live GPS, else the pin from booking, else the
   * pickup landmark) before the trip starts, and to the drop landmark after.
   */
  target = computed<{ lat: number; lng: number } | undefined>(() => {
    const r = this.ride();
    if (!r) return undefined;
    if (this.started()) return r.dropLandmark;
    return this.riderLoc() ?? r.pickupLandmark;
  });

  constructor() {
    addIcons({ callOutline, logoWhatsapp, navigateOutline, backspaceOutline, star, locateOutline, mapOutline });
  }

  ngOnInit() {
    this.alerts.setOnTrip(true);
    this.rideId = this.route.snapshot.paramMap.get('id')!;
    const fromNav = this.router.getCurrentNavigation()?.extras.state?.['ride'] as Ride | undefined;
    if (fromNav) this.ride.set(fromNav);
    void this.load();

    this.subs.add(
      this.socket.on<Ride>('ride_status').subscribe((r) => {
        if (r._id === this.rideId) this.apply(r);
      })
    );
    this.subs.add(this.socket.reconnected$.subscribe(() => void this.load()));
    this.subs.add(
      this.socket.on<GpsPoint & { rideId: string }>('rider_location').subscribe((l) => {
        if (l.rideId !== this.rideId) return;
        this.riderLoc.set({ lat: l.lat, lng: l.lng, accuracy: l.accuracy, at: l.at });
        this.riderLocIsLive.set(true);
      })
    );
    // Faster location pings during a trip so the rider sees the driver approach.
    void this.pingAndTrack();
    this.pingTimer = setInterval(() => void this.pingAndTrack(), 10000);
    this.clockTimer = setInterval(() => this.now.set(Date.now()), 5000);
  }

  ngOnDestroy() {
    this.subs.unsubscribe();
    clearInterval(this.pingTimer);
    clearInterval(this.clockTimer);
  }

  private async pingAndTrack() {
    const pos = await this.presence.ping();
    if (pos) this.myPos.set(pos);
  }

  async load() {
    try {
      const { ride } = await this.api.get<{ ride: Ride }>(`/api/rides/${this.rideId}`);
      this.apply(ride);
    } catch (e) {
      await this.ui.error(e);
    }
  }

  private apply(r: Ride) {
    this.ride.set(r);
    const best = r.riderLive ?? r.pickupGps ?? null;
    if (best && (!this.riderLoc() || new Date(best.at) > new Date(this.riderLoc()!.at))) {
      this.riderLoc.set(best);
      this.riderLocIsLive.set(!!r.riderLive);
    }
    if (r.status === 'COMPLETED' && !this.finished) void this.collectFare(r);
    if (r.status === 'CANCELLED' && !this.finished) void this.onCancelled(r);
  }

  navigate() {
    const t = this.target();
    if (t) void openExternal(mapsDirectionsLink(t.lat, t.lng));
  }

  /** Show the rider's exact pin in Google Maps (to see the building / gate). */
  openRiderPin() {
    const l = this.riderLoc();
    if (l) void openExternal(mapsPinLink(l.lat, l.lng));
  }

  call() {
    const p = this.ride()?.rider?.phone;
    if (p) openExternal(telLink(p));
  }

  callReceiver(phone: string) {
    void openExternal(telLink(phone));
  }

  whatsapp() {
    const p = this.ride()?.rider?.phone;
    if (p) openExternal(whatsappLink(p, this.i18n.t('trip.waHello')));
  }

  async arrived() {
    this.busy.set('arrived');
    try {
      const res = await this.socket.emit<{ ride: Ride }>('driver_arrived', { rideId: this.rideId });
      this.apply(res.ride);
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  key(k: string) {
    this.pinError.set(false);
    if (k === 'C') return this.pin.set('');
    if (k === '⌫') return this.pin.update((p) => p.slice(0, -1));
    if (this.pin().length < 4) this.pin.update((p) => p + k);
    if (this.pin().length === 4) void this.startTrip();
  }

  async startTrip() {
    if (this.pin().length !== 4) return;
    this.busy.set('start');
    try {
      const res = await this.socket.emit<{ ride: Ride }>('driver_start_trip', { rideId: this.rideId, pin: this.pin() });
      this.apply(res.ride);
      await this.ui.toast(this.i18n.t('trip.started'), 'success');
    } catch (e: any) {
      this.pinError.set(true);
      this.pin.set('');
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  async complete() {
    const ok = await this.ui.confirm(this.i18n.t('trip.completeTitle'), this.i18n.t('trip.completeMsg'));
    if (!ok) return;
    this.busy.set('complete');
    try {
      const res = await this.socket.emit<{ ride: Ride }>('complete_ride', { rideId: this.rideId });
      this.apply(res.ride);
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  readonly defaultWait = { freeMin: 2, perMin: 2, maxMin: 15, noShowFee: 30 };
  noShowReady = signal(false);

  /** Waited the full time and the passenger never came: cancel, passenger owes the no-show fee. */
  async noShow() {
    const fee = this.ride()?.waitRules?.noShowFee ?? 30;
    const ok = await this.ui.confirm(this.i18n.t('noshow.confirmTitle'), this.i18n.t('noshow.confirmMsg', { fee }), this.i18n.t('common.yes'), true);
    if (!ok) return;
    this.busy.set('noshow');
    this.finished = true;
    try {
      await this.socket.emit('cancel_ride', { rideId: this.rideId, noShow: true });
      await this.ui.toast(this.i18n.t('noshow.done', { fee }), 'success', 5000);
      await this.done();
    } catch (e) {
      this.finished = false;
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  async cancel() {
    const ok = await this.ui.confirm(this.i18n.t('trip.cancelTitle'), this.i18n.t('trip.cancelMsg'), this.i18n.t('trip.cancelYes'), true);
    if (!ok) return;
    this.finished = true;
    try {
      await this.socket.emit('cancel_ride', { rideId: this.rideId, reason: 'Driver cancelled' });
      await this.done();
    } catch (e) {
      this.finished = false;
      await this.ui.error(e);
    }
  }

  /** Show my UPI QR for the rider to scan, then back to the dashboard. */
  private async collectFare(r: Ride) {
    this.finished = true;
    const me = this.session.user();
    const m = await this.modal.create({
      component: UpiQrComponent,
      componentProps: {
        upiId: me?.upiId ?? r.driver?.upiId ?? '',
        payeeName: me?.name ?? 'Driver',
        amount: r.finalAgreedFare ?? r.offeredFare,
        title: this.i18n.t('trip.collect'),
        doneText: this.i18n.t('trip.fareCollected'),
        mode: 'collect',
      },
      backdropDismiss: false,
    });
    await m.present();
    await m.onDidDismiss();
    await this.suggestPlace(r);
    await this.done();
  }

  /** Dropped well away from the drop landmark: offer to add this spot to the location list. */
  private async suggestPlace(r: Ride) {
    try {
      const pos = await Promise.race([this.location.current(), new Promise<null>((res) => setTimeout(() => res(null), 6000))]);
      if (!pos || (pos.accuracy ?? 0) > 80) return;
      const away = metresBetween(pos, r.dropLandmark);
      if (away < 300) return;
      const ok = await this.ui.confirm(
        this.i18n.t('place.suggestTitle'),
        this.i18n.t('place.suggestMsg', { m: Math.round(away), name: this.i18n.lm(r.dropLandmark) }),
        this.i18n.t('place.suggestYes')
      );
      if (!ok) return;
      const m = await this.modal.create({
        component: AddPlaceComponent,
        componentProps: { initialLat: pos.lat, initialLng: pos.lng, fromDriver: true },
      });
      await m.present();
      await m.onDidDismiss();
    } catch {
      /* never block finishing the trip */
    }
  }

  private async onCancelled(r: Ride) {
    this.finished = true;
    if (r.cancelledBy === 'RIDER') {
      await this.ui.info(
        this.i18n.t('trip.riderCancelledTitle'),
        r.penaltyApplied ? this.i18n.t('trip.riderCancelledFee') : this.i18n.t('trip.riderCancelledMsg')
      );
    }
    await this.done();
  }

  private async done() {
    this.alerts.setOnTrip(false);
    await this.router.navigateByUrl('/driver', { replaceUrl: true });
  }
}
