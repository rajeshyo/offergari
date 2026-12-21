import { DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertController, IonButton, IonContent, IonHeader, IonIcon, IonSpinner, IonToolbar, ModalController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline, flashOutline, star } from 'ionicons/icons';
import { Subscription } from 'rxjs';
import { AlertSoundService } from '../../../core/alert-sound.service';
import { ApiService } from '../../../core/api.service';
import { ConfigService } from '../../../core/config.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { CounterBid, Ride } from '../../../core/models';
import { SocketService } from '../../../core/socket.service';
import { UiService } from '../../../core/ui.service';
import { initials } from '../../../core/util';
import { vehicleMeta } from '../../../core/vehicles';
import { CountdownBarComponent } from '../../../shared/countdown-bar.component';
import { ScratchCardComponent } from '../../../shared/scratch-card.component';

@Component({
  selector: 'app-rider-bidding',
  standalone: true,
  imports: [DecimalPipe, IonHeader, IonToolbar, IonContent, IonButton, IonIcon, IonSpinner, TranslatePipe, CountdownBarComponent],
  templateUrl: './rider-bidding.page.html',
  styleUrls: ['./rider-bidding.page.scss'],
})
export class RiderBiddingPage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ApiService);
  private socket = inject(SocketService);
  private ui = inject(UiService);
  private alerts = inject(AlertController);
  private modal = inject(ModalController);
  private sound = inject(AlertSoundService);
  config = inject(ConfigService);
  i18n = inject(I18nService);

  readonly initials = initials;
  readonly vehicleMeta = vehicleMeta;

  rideId = '';
  ride = signal<Ride | null>(null);
  bids = signal<CounterBid[]>([]);
  now = signal(Date.now());
  /** Current search wave radius from the server (0.5 -> 1.2 -> 2.5 -> 3 km), shown as "500 m" / "1.2 km". */
  radiusKm = computed(() => {
    const km = this.ride()?.searchRadiusKm;
    if (!km || this.favWindow()) return null;
    return km < 1 ? Math.round(km * 1000) + ' m' : km + ' km';
  });
  /** Favourite driver (scanned QR) is seeing the request alone right now. */
  favWindow = computed(() => {
    const u = this.ride()?.favoriteUntil;
    return !!u && new Date(u).getTime() > this.now();
  });
  favName = signal('');
  busy = signal<string | null>(null);

  liveBids = computed(() =>
    this.bids()
      .filter((b) => new Date(b.expiresAt).getTime() > this.now())
      .sort((a, b) => a.amount - b.amount)
  );

  private subs = new Subscription();
  private tick?: ReturnType<typeof setInterval>;
  private leaving = false;

  constructor() {
    addIcons({ flashOutline, closeOutline, star });
  }

  ngOnInit() {
    this.rideId = this.route.snapshot.paramMap.get('id')!;
    const fromNav = this.router.getCurrentNavigation()?.extras.state?.['ride'] as Ride | undefined;
    if (fromNav) this.ride.set(fromNav);
    void this.sync();
    void this.api
      .get<{ driver: { name: string } | null }>('/api/riders/favorite-driver')
      .then((x) => this.favName.set(x.driver?.name ?? ''))
      .catch(() => undefined);

    this.tick = setInterval(() => this.now.set(Date.now()), 1000);

    this.subs.add(
      this.socket.on<CounterBid>('rider_receive_counter').subscribe((bid) => {
        if (bid.rideId !== this.rideId) return;
        this.bids.update((list) => [...list.filter((b) => b.driverId !== bid.driverId), bid]);
        this.sound.tap();
      })
    );
    this.subs.add(
      this.socket.on<Ride>('ride_confirmed').subscribe((ride) => {
        if (ride._id === this.rideId) this.goToRide(ride);
      })
    );
    this.subs.add(
      this.socket
        .on<{ rideId: string; radiusKm: number; fuelBonus: number; offeredFare: number; wave: number }>('search_wave')
        .subscribe((w) => {
          const r = this.ride();
          if (!r || w.rideId !== this.rideId) return;
          this.ride.set({ ...r, searchRadiusKm: w.radiusKm, fuelBonus: w.fuelBonus, offeredFare: w.offeredFare, wave: w.wave });
        })
    );
    this.subs.add(
      this.socket.on<Ride>('ride_expired').subscribe((ride) => {
        if (ride._id === this.rideId) void this.onExpired();
      })
    );
    this.subs.add(this.socket.reconnected$.subscribe(() => void this.sync()));
  }

  ngOnDestroy() {
    this.subs.unsubscribe();
    clearInterval(this.tick);
  }

  /** Restore state from the server (after reconnect / app restart). */
  async sync() {
    try {
      const { ride } = await this.api.get<{ ride: Ride | null }>('/api/rides/current');
      if (!ride || ride._id !== this.rideId) {
        if (!this.leaving) await this.router.navigateByUrl('/rider', { replaceUrl: true });
        return;
      }
      if (ride.status !== 'BIDDING') return this.goToRide(ride);
      this.ride.set(ride);
      if (ride.bids) this.bids.set(ride.bids);
    } catch {
      /* keep current state */
    }
  }

  private goToRide(ride: Ride) {
    if (this.leaving) return;
    this.leaving = true;
    void this.router.navigateByUrl(`/rider/ride/${ride._id}`, { replaceUrl: true, state: { ride } });
  }

  async boost() {
    this.busy.set('boost');
    try {
      const res = await this.socket.emit<{ ride: Ride; driversAlerted: number }>('rider_boost', { rideId: this.rideId, amount: 10 });
      this.ride.set(res.ride);
      await this.ui.toast(this.i18n.t('bidding.boosted', { fare: res.ride.offeredFare }), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  async accept(bid: CounterBid) {
    this.busy.set(bid.driverId);
    try {
      const res = await this.socket.emit<{ ride: Ride }>('accept_ride', { rideId: this.rideId, driverId: bid.driverId });
      this.goToRide(res.ride);
    } catch (e: any) {
      this.bids.update((l) => l.filter((b) => b.driverId !== bid.driverId));
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  async decline(bid: CounterBid) {
    this.bids.update((l) => l.filter((b) => b.driverId !== bid.driverId));
    await this.socket.emit('rider_decline_bid', { rideId: this.rideId, driverId: bid.driverId }).catch(() => undefined);
  }

  async cancel() {
    const ok = await this.ui.confirm(this.i18n.t('bidding.cancelTitle'), this.i18n.t('bidding.cancelMsg'), this.i18n.t('bidding.cancelYes'), true);
    if (!ok) return;
    try {
      this.leaving = true;
      const { ride } = await this.socket.emit<{ ride: Ride }>('cancel_ride', { rideId: this.rideId, reason: 'Rider cancelled search' });
      await this.showScratchCard(ride);
      await this.router.navigateByUrl('/rider', { replaceUrl: true });
    } catch (e) {
      this.leaving = false;
      await this.ui.error(e);
    }
  }

  private async showScratchCard(ride: Ride) {
    try {
      const modal = await this.modal.create({
        component: ScratchCardComponent,
        componentProps: { rideId: ride._id },
        backdropDismiss: false,
        cssClass: 'scratch-card-modal',
      });
      await modal.present();
      await modal.onDidDismiss();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  /** 90 s passed with no accepted driver: offer to retry with a higher fare. */
  private async onExpired() {
    if (this.leaving) return;
    this.leaving = true;
    const r = this.ride();
    const a = await this.alerts.create({
      header: this.i18n.t(this.bids().length ? 'bidding.noDriversTitle' : 'search.noneTitle'),
      message: this.i18n.t(this.bids().length ? 'bidding.noDriversMsg' : 'search.noneMsg'),
      backdropDismiss: false,
      buttons: [
        { text: this.i18n.t('common.back'), role: 'cancel' },
        { text: this.i18n.t('bidding.retryPlus10'), role: 'retry' },
      ],
    });
    await a.present();
    const { role } = await a.onDidDismiss();
    if (role === 'retry' && r) {
      try {
        const res = await this.socket.emit<{ ride: Ride }>('rider_create_bid', {
          pickupLandmarkId: r.pickupLandmark._id,
          dropLandmarkId: r.dropLandmark._id,
          vehicleType: r.vehicleType,
          offeredFare: r.offeredFare + 10,
          paymentMode: r.paymentMode,
          landmarkNote: r.landmarkNote,
          stops: (r.viaStops ?? []).map((s) => (s._id ? { id: s._id } : { lat: s.lat, lng: s.lng })),
        });
        // Ionic creates a fresh page instance for the new ride URL.
        await this.router.navigateByUrl(`/rider/bidding/${res.ride._id}`, { replaceUrl: true, state: { ride: res.ride } });
        return;
      } catch (e) {
        await this.ui.error(e);
      }
    }
    await this.router.navigateByUrl('/rider', { replaceUrl: true });
  }
}
