import { RateDriverComponent } from '../../../shared/rate-driver.component';
import { WaitTimerComponent } from '../../../shared/wait-timer.component';
import { AlertSoundService } from '../../../core/alert-sound.service';
import { DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  AlertController,
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonSpinner,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { callOutline, checkmarkCircle, logoWhatsapp, shieldOutline, star, starOutline } from 'ionicons/icons';
import { Subscription } from 'rxjs';
import { ApiService } from '../../../core/api.service';
import { ConfigService } from '../../../core/config.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { LocationService } from '../../../core/location.service';
import { Ride } from '../../../core/models';
import { SocketService } from '../../../core/socket.service';
import { UiService } from '../../../core/ui.service';
import { initials, openExternal, telLink, whatsappLink } from '../../../core/util';
import { vehicleMeta } from '../../../core/vehicles';
import { UpiQrComponent } from '../../../shared/upi-qr.component';
import { ScratchCardComponent } from '../../../shared/scratch-card.component';

interface DriverLocation {
  rideId: string;
  lat: number;
  lng: number;
  distanceKm: number;
}

@Component({
  selector: 'app-rider-active',
  standalone: true,
  imports: [DecimalPipe, IonHeader, IonToolbar, IonContent, IonButton, IonIcon, IonSpinner, TranslatePipe, WaitTimerComponent],
  templateUrl: './rider-active.page.html',
  styleUrls: ['./rider-active.page.scss'],
})
export class RiderActivePage implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ApiService);
  private socket = inject(SocketService);
  private modal = inject(ModalController);
  private alerts = inject(AlertController);
  private location = inject(LocationService);
  private ui = inject(UiService);
  private config = inject(ConfigService);
  i18n = inject(I18nService);
  private sound = inject(AlertSoundService);

  readonly initials = initials;
  readonly vehicleMeta = vehicleMeta;
  readonly steps = ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'] as const;

  rideId = '';
  ride = signal<Ride | null>(null);
  driverKm = signal<number | null>(null);
  busy = signal(false);
  /** Live GPS is being sent to the driver (until the trip starts). */
  sharing = signal(false);
  private finished = false;
  private subs = new Subscription();
  private shareTimer?: ReturnType<typeof setInterval>;

  stepIndex = computed(() => this.steps.indexOf((this.ride()?.status ?? 'ACCEPTED') as (typeof this.steps)[number]));
  canCancel = computed(() => ['ACCEPTED', 'ARRIVED'].includes(this.ride()?.status ?? ''));

  constructor() {
    addIcons({ callOutline, logoWhatsapp, shieldOutline, checkmarkCircle, star, starOutline });
  }

  ngOnInit() {
    this.rideId = this.route.snapshot.paramMap.get('id')!;
    const fromNav = this.router.getCurrentNavigation()?.extras.state?.['ride'] as Ride | undefined;
    if (fromNav) this.ride.set(fromNav);
    void this.load();

    const onStatus = (r: Ride) => r._id === this.rideId && this.apply(r);
    this.subs.add(this.socket.on<Ride>('ride_status').subscribe(onStatus));
    this.subs.add(this.socket.on<Ride>('ride_confirmed').subscribe(onStatus));
    this.subs.add(
      this.socket.on<DriverLocation>('driver_location').subscribe((l) => {
        if (l.rideId === this.rideId) this.driverKm.set(l.distanceKm);
      })
    );
    this.subs.add(this.socket.reconnected$.subscribe(() => void this.load()));

    // Share my live location with the driver until I'm picked up (every 15 s).
    void this.shareLocation();
    this.shareTimer = setInterval(() => void this.shareLocation(), 15000);
  }

  ngOnDestroy() {
    this.subs.unsubscribe();
    clearInterval(this.shareTimer);
  }

  private async shareLocation() {
    if (!this.canCancel()) {
      // Trip started / finished: nothing more to share.
      if (this.ride() && !['ACCEPTED', 'ARRIVED'].includes(this.ride()!.status)) clearInterval(this.shareTimer);
      this.sharing.set(false);
      return;
    }
    const pos = await this.location.current();
    if (!pos) return this.sharing.set(false);
    try {
      const res = await this.socket.emit<{ shared: boolean }>('rider_location', {
        rideId: this.rideId,
        lat: pos.lat,
        lng: pos.lng,
        accuracy: pos.accuracy,
      });
      this.sharing.set(!!res.shared);
    } catch {
      this.sharing.set(false);
    }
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
    const prev = this.ride()?.status;
    this.ride.set(r);
    if (r.driver?.distanceToPickupKm !== undefined && this.driverKm() === null) this.driverKm.set(r.driver.distanceToPickupKm);
    if (r.status === 'COMPLETED' && !this.finished) void this.onCompleted(r);
    if (r.status === 'CANCELLED' && !this.finished) void this.onCancelled(r);
    if (prev && prev !== r.status && r.status === 'ARRIVED') {
      this.sound.ping(); // app is open: the push notification is not shown, so ring + buzz here
      void this.ui.toast(this.i18n.t('active.arrivedToast'), 'success', 4000);
    }
  }

  call() {
    const p = this.ride()?.driver?.phone;
    if (p) openExternal(telLink(p));
  }

  whatsapp() {
    const p = this.ride()?.driver?.phone;
    if (p) openExternal(whatsappLink(p, this.i18n.t('active.waHello')));
  }

  /** Offer direct emergency-call choices. */
  async sos() {
    const alert = await this.alerts.create({
      header: this.i18n.t('active.sos'),
      message: this.i18n.t('active.sos.choose'),
      buttons: [
        { text: this.i18n.t('active.sos.ambulance'), handler: () => openExternal(telLink('108')) },
        { text: this.i18n.t('active.sos.police'), handler: () => openExternal(telLink('100')) },
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
      ],
    });
    await alert.present();
  }

  async complete() {
    const ok = await this.ui.confirm(this.i18n.t('active.completeTitle'), this.i18n.t('active.completeMsg'));
    if (!ok) return;
    this.busy.set(true);
    try {
      const res = await this.socket.emit<{ ride: Ride }>('complete_ride', { rideId: this.rideId });
      this.apply(res.ride);
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async cancel() {
    const r = this.ride();
    if (!r) return;
    const cfg = this.config.config();
    const late = r.acceptedAt && Date.now() - new Date(r.acceptedAt).getTime() > cfg.lateCancelMinutes * 60000;
    const msg = late
      ? this.i18n.t('active.cancelLate', { amount: cfg.lateCancelPenalty, min: cfg.lateCancelMinutes })
      : this.i18n.t('active.cancelFree', { min: cfg.lateCancelMinutes });
    if (!(await this.ui.confirm(this.i18n.t('active.cancelTitle'), msg, this.i18n.t('active.cancelYes'), true))) return;
    this.busy.set(true);
    try {
      this.finished = true;
      const res = await this.socket.emit<{ ride: Ride; penalty: boolean; waiverUsed?: boolean }>('cancel_ride', { rideId: this.rideId, reason: 'Rider cancelled' });
      if (res.waiverUsed) await this.ui.toast(this.i18n.t('refer.waiverUsed'), 'success', 4000);
      if (res.penalty) await this.ui.info(this.i18n.t('penalty.title'), this.i18n.t('penalty.applied', { amount: cfg.lateCancelPenalty }));
      await this.router.navigateByUrl('/rider', { replaceUrl: true });
    } catch (e) {
      this.finished = false;
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  /** Trip done: show driver's UPI QR, then ask for a rating. */
  private async onCompleted(r: Ride) {
    this.finished = true;
    await this.showScratchCard(r);
    const m = await this.modal.create({
      component: UpiQrComponent,
      componentProps: {
        upiId: r.driver?.upiId ?? '',
        payeeName: r.driver?.name ?? 'Driver',
        amount: r.finalAgreedFare ?? r.offeredFare,
        title: this.i18n.t(r.paymentMode === 'UPI' ? 'active.payDriverUpi' : 'active.payDriverCash'),
        doneText: this.i18n.t('active.paidDone'),
        mode: 'pay',
        cashFirst: r.paymentMode !== 'UPI',
      },
      backdropDismiss: false,
    });
    await m.present();
    await m.onDidDismiss();
    await this.rate(r);
    await this.router.navigateByUrl('/rider', { replaceUrl: true, state: { resetBookingLocations: true } });
  }

  private async showScratchCard(r: Ride) {
    try {
      const modal = await this.modal.create({
        component: ScratchCardComponent,
        componentProps: { rideId: r._id },
        backdropDismiss: false,
        cssClass: 'scratch-card-modal',
      });
      await modal.present();
      await modal.onDidDismiss();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  /** 5 stars (each tap updates the driver's rating) + optional feedback for the admin; Skip always works. */
  private async rate(r: Ride) {
    const m = await this.modal.create({
      component: RateDriverComponent,
      componentProps: { rideId: r._id, driverName: r.driver?.name ?? '', vehicleType: r.vehicleType },
      backdropDismiss: false,
    });
    await m.present();
    const { role } = await m.onDidDismiss();
    if (role === 'done') await this.ui.toast(this.i18n.t('active.thanks'), 'success');
  }

  private async onCancelled(r: Ride) {
    this.finished = true;
    if (r.cancelledBy === 'DRIVER') await this.ui.info(this.i18n.t('active.driverCancelledTitle'), this.i18n.t('active.driverCancelledMsg'));
    await this.router.navigateByUrl('/rider', { replaceUrl: true });
  }
}
