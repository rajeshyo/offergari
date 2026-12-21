import { WebPushStripComponent } from '../../../shared/web-push-strip.component';
import { AppDownloadComponent } from '../../../shared/app-download.component';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  ActionSheetController,
  AlertController,
  IonButton,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonInput,
  IonSpinner,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  giftOutline,
  swapHorizontalOutline,
  helpBuoyOutline,
  briefcaseOutline,
  downloadOutline,
  addCircleOutline,
  addOutline,
  calendarOutline,
  closeOutline,
  documentTextOutline,
  flashOutline,
  locationOutline,
  personCircleOutline,
  shieldCheckmarkOutline,
  cashOutline,
  chevronForwardOutline,
  ellipse,
  locateOutline,
  logOutOutline,
  menuOutline,
  moonOutline,
  removeOutline,
  searchOutline,
  squareOutline,
  timeOutline,
  walletOutline,
} from 'ionicons/icons';
import { AppUpdateService } from '../../../core/app-update.service';
import { DualModeService } from '../../../core/dual-mode.service';
import { ApiService } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';
import { ConfigService } from '../../../core/config.service';
import { FavDriver, QrScanComponent } from '../../../shared/qr-scan.component';
import { I18nService, TranslatePipe, OgDatePipe, ZonePipe } from '../../../core/i18n.service';
import { LocationService } from '../../../core/location.service';
import { FareEstimate, Landmark, ParcelItem, PaymentMode, Ride, ServiceType, VehicleType } from '../../../core/models';
import { payWithUpi } from '../../../core/upi-pay';
import { SessionStore } from '../../../core/session.store';
import { SocketService } from '../../../core/socket.service';
import { UiService } from '../../../core/ui.service';
import { metresBetween } from '../../../core/util';
import { VEHICLES } from '../../../core/vehicles';
import { MapPickerComponent } from '../../../shared/map-picker.component';
import { MiniMapComponent } from '../../../shared/mini-map.component';
import { pinFrom } from '../../../core/map-loader';
import { AdBannersComponent } from '../../../shared/ad-banners.component';
import { LangToggleComponent } from '../../../shared/lang-toggle.component';
import { LogoComponent } from '../../../shared/logo.component';
import { SharingInfoComponent } from '../../../shared/sharing-info.component';
import { AddPlaceComponent } from '../../../shared/add-place.component';
import { VehicleIconComponent } from '../../../shared/vehicle-icon.component';
import { ScratchCardComponent } from '../../../shared/scratch-card.component';

interface Penalty {
  amount: number;
  driverName: string;
  driverUpi: string;
  upiLink: string;
  paidClaimedAt?: string | null;
}

const OFFER_STEP = 5;
const OUT_TYPES: VehicleType[] = ['CAB', 'CAB_AC', 'CAB_XL'];
const SCHEDULE_MIN_MIN = 20;
const SCHEDULE_MAX_DAYS = 7;
/** Local "YYYY-MM-DDTHH:mm" for <input type="datetime-local">. */
const localInput = (d: Date) => {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
};

@Component({
  selector: 'app-rider-home',
  standalone: true,
  imports: [
    WebPushStripComponent, AdBannersComponent,
    MiniMapComponent,
    FormsModule,
    VehicleIconComponent,
    IonHeader,
    IonToolbar,
    IonContent,
    IonFooter,
    IonButton,
    IonIcon,
    IonInput,
    IonSpinner,
    TranslatePipe, OgDatePipe, ZonePipe,
    LogoComponent,
    LangToggleComponent,
    AppDownloadComponent,
  ],
  templateUrl: './rider-home.page.html',
  styleUrls: ['./rider-home.page.scss'],
})
export class RiderHomePage {
  private api = inject(ApiService);
  private socket = inject(SocketService);
  private router = inject(Router);
  private modal = inject(ModalController);
  private actions = inject(ActionSheetController);
  private location = inject(LocationService);
  private ui = inject(UiService);
  private auth = inject(AuthService);
  private config = inject(ConfigService);
  private alerts = inject(AlertController);
  private destroyRef = inject(DestroyRef);
  session = inject(SessionStore);
  i18n = inject(I18nService);
  readonly appUpdate = inject(AppUpdateService);
  private dual = inject(DualModeService);

  /** Outstation trips are by the 3 cabs only. */
  shownVehicles = computed(() => (this.outstation() ? VEHICLES.filter((v) => OUT_TYPES.includes(v.type)) : VEHICLES));
  readonly parcelItems: Array<{ key: ParcelItem; icon: string }> = [
    { key: 'DOCUMENTS', icon: '📄' },
    { key: 'FOOD', icon: '🍱' },
    { key: 'CLOTHES', icon: '👕' },
    { key: 'ELECTRONICS', icon: '📱' },
    { key: 'MEDICINE', icon: '💊' },
    { key: 'OTHER', icon: '📦' },
  ];

  service = signal<ServiceType>('RIDE');
  /** Outstation (Kolkata -> Burdwan, Bolpur ...): drop anywhere on the map, one way or round trip. */
  outstation = signal(false);
  roundTrip = signal(false);
  returnAt = '';
  minReturn = signal('');
  maxReturn = signal('');
  outInfo = signal<{ distanceKm: number; nights: number; nightCharge: number } | null>(null);
  tab = computed(() => (this.outstation() ? 'OUT' : this.service()));
  parcelItem = signal<ParcelItem>('DOCUMENTS');
  parcelDesc = '';
  receiverName = '';
  receiverPhone = '';
  when = signal<'NOW' | 'LATER'>('NOW');
  scheduleAt = '';
  minSchedule = signal('');
  maxSchedule = signal('');
  scheduled = signal<Ride[]>([]);

  pickup = signal<Landmark | null>(null);
  pickupGpsKm = signal<number | null>(null);
  /** Last GPS fix of this phone; sent with the booking so the driver gets the exact pickup spot. */
  lastFix = signal<{ lat: number; lng: number; accuracy?: number; at: number } | null>(null);
  /** The fix is only shared when the rider is near the chosen pickup (same rule as the server). */
  gpsShared = computed(() => {
    const f = this.lastFix();
    const p = this.pickup();
    return !!f && !!p && metresBetween(f, p) <= 1500;
  });
  drop = signal<Landmark | null>(null);
  /** Stops in between pickup and drop (city trips) */
  stops = signal<Landmark[]>([]);
  readonly maxStops = 2;
  popular = signal<Landmark[]>([]);
  estimates = signal<FareEstimate[]>([]);
  private chosenType = signal<VehicleType>('BIKE');
  /** Parcels always go by bike. */
  vehicleType = computed<VehicleType>(() => (this.service() === 'PARCEL' ? 'BIKE' : this.chosenType()));
  offer = signal(0);
  paymentMode = signal<PaymentMode>('CASH');
  note = '';
  detecting = signal(false);
  estimating = signal(false);
  booking = signal(false);
  penalty = signal<Penalty | null>(null);

  estimate = computed(() => this.estimates().find((e) => e.vehicleType === this.vehicleType()) ?? null);
  minOffer = computed(() => this.estimate()?.minOffer ?? 0);
  farePromo = computed(() => {
    const promo = this.estimate()?.promo;
    const memberFare = this.offer() || this.estimate()?.recommendedFare || 0;
    if (!promo || !memberFare) return null;
    return {
      code: promo.code,
      percent: promo.percent,
      memberFare,
      standardFare: Math.max(memberFare, Math.ceil(memberFare / (1 - promo.percent / 100) / 5) * 5),
      expiresAt: promo.expiresAt,
    };
  });
  isNight = computed(() => this.estimates()[0]?.isNightSurge ?? false);
  canBook = computed(() => !!this.pickup() && !!this.drop() && !!this.estimate() && !this.penalty() && !this.booking());
  ctaKey = computed(() =>
    this.when() === 'LATER' ? 'sched.cta' : this.service() === 'PARCEL' ? 'parcel.cta' : 'home.findDrivers'
  );
  scheduleDate = () => (this.scheduleAt ? new Date(this.scheduleAt) : null);
  /** Detected pickup is far from the nearest saved point: offer to add the exact place (metres). */
  farFromLandmark = computed(() => {
    const km = this.pickupGpsKm();
    return km !== null && km > 0.3 && !this.pickup()?.pin ? Math.round(km * 1000) : null;
  });

  constructor() {
    addIcons({
      helpBuoyOutline,
      downloadOutline,
      giftOutline,
      swapHorizontalOutline,
      briefcaseOutline,
      locateOutline,
      searchOutline,
      chevronForwardOutline,
      removeOutline,
      addOutline,
      cashOutline,
      walletOutline,
      moonOutline,
      menuOutline,
      logOutOutline,
      ellipse,
      squareOutline,
      addCircleOutline,
      calendarOutline,
      closeOutline,
      flashOutline,
      personCircleOutline,
      documentTextOutline,
      shieldCheckmarkOutline,
      locationOutline,
      timeOutline,
    });
    // A scheduled booking became a live search (about 10 minutes before its time).
    this.socket
      .on<{ ride: Ride }>('scheduled_ride_started')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ ride }) => {
        void this.ui.toast(this.i18n.t('sched.started'), 'success', 4000);
        void this.router.navigateByUrl(`/rider/bidding/${ride._id}`, { state: { ride } });
      });
    // Admin saved new prices: refresh the rate card and the fares on screen right away.
    this.socket
      .on('prices_changed')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        void this.config.load();
        if (this.pickup() && this.drop()) void this.loadEstimates();
      });
    this.socket
      .on<{ status: string; name: string }>('place_request_update')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((u) => {
        void this.ui.toast(this.i18n.t(u.status === 'APPROVED' ? 'place.approved' : 'place.rejected', { name: u.name }), u.status === 'APPROVED' ? 'success' : 'warning', 4000);
        if (u.status === 'APPROVED') void this.loadPopular();
      });
  }

  setService(s: ServiceType) {
    if (this.outstation()) this.leaveOutstation();
    this.service.set(s);
    this.resetOffer();
  }

  setOutstation() {
    if (this.outstation()) return;
    this.service.set('RIDE');
    this.outstation.set(true);
    if (!OUT_TYPES.includes(this.chosenType())) this.chosenType.set('CAB');
    // A city drop is not an outstation drop (and the other way round): choose it again.
    this.drop.set(null);
    this.stops.set([]);
    this.estimates.set([]);
    this.outInfo.set(null);
  }

  private leaveOutstation() {
    this.outstation.set(false);
    this.roundTrip.set(false);
    this.drop.set(null);
    this.estimates.set([]);
    this.outInfo.set(null);
  }

  setRoundTrip(on: boolean) {
    this.roundTrip.set(on);
    if (on) {
      const start = this.when() === 'LATER' && this.scheduleDate() ? this.scheduleDate()!.getTime() : Date.now();
      this.minReturn.set(localInput(new Date(start + 2 * 3600000)));
      this.maxReturn.set(localInput(new Date(start + 15 * 86400000)));
      if (!this.returnAt || new Date(this.returnAt).getTime() < start + 2 * 3600000) {
        const d = new Date(start + 86400000); // default: back the next day, same time
        d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
        this.returnAt = localInput(d);
      }
    }
    void this.loadEstimates();
  }

  /** Return time or start time changed: nights (and so the fare) may change. */
  timesChanged() {
    if (this.outstation()) void this.loadEstimates();
  }

  openSchedule() {
    const now = Date.now();
    this.minSchedule.set(localInput(new Date(now + SCHEDULE_MIN_MIN * 60000)));
    this.maxSchedule.set(localInput(new Date(now + SCHEDULE_MAX_DAYS * 86400000)));
    if (!this.scheduleAt) {
      const d = new Date(now + 60 * 60000);
      d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
      this.scheduleAt = localInput(d);
    }
    this.when.set('LATER');
  }

  async loadScheduled() {
    try {
      this.scheduled.set((await this.api.get<{ items: Ride[] }>('/api/rides/scheduled')).items);
    } catch {
      /* ignore */
    }
  }

  async cancelScheduled(r: Ride) {
    const a = await this.alerts.create({
      header: this.i18n.t('sched.cancelTitle'),
      message: `${this.i18n.lm(r.pickupLandmark)} → ${this.i18n.lm(r.dropLandmark)}`,
      buttons: [
        { text: this.i18n.t('common.no'), role: 'cancel' },
        { text: this.i18n.t('common.yes'), role: 'confirm' },
      ],
    });
    await a.present();
    if ((await a.onDidDismiss()).role !== 'confirm') return;
    try {
      await this.api.post(`/api/rides/${r._id}/cancel`, { reason: 'rider cancelled scheduled ride' });
      await this.showScratchCard(r._id);
      await this.ui.toast(this.i18n.t('sched.cancelled'), 'success');
    } catch (e) {
      await this.ui.error(e);
    }
    await this.loadScheduled();
  }

  private async showScratchCard(rideId: string) {
    try {
      const modal = await this.modal.create({
        component: ScratchCardComponent,
        componentProps: { rideId },
        backdropDismiss: false,
        cssClass: 'scratch-card-modal',
      });
      await modal.present();
      await modal.onDidDismiss();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async addPlace() {
    const f = this.lastFix();
    const m = await this.modal.create({
      component: AddPlaceComponent,
      componentProps: f ? { initialLat: f.lat, initialLng: f.lng } : { autoGps: true },
    });
    await m.present();
    const { data, role } = await m.onWillDismiss<{ landmark?: Landmark }>();
    if (role === 'exists' && data?.landmark) {
      this.pickupGpsKm.set(null);
      this.setPickup(data.landmark);
    }
  }

  async ionViewWillEnter() {
    const navState = window.history.state as Record<string, unknown> | null;
    if (navState?.['resetBookingLocations']) {
      const state = { ...navState };
      delete state['resetBookingLocations'];
      window.history.replaceState(state, '');
      this.resetBookingLocations();
    }
    // Resume a search / trip in progress.
    try {
      const { ride } = await this.api.get<{ ride: Ride | null }>('/api/rides/current');
      if (ride) {
        const url = ride.status === 'BIDDING' ? `/rider/bidding/${ride._id}` : `/rider/ride/${ride._id}`;
        await this.router.navigateByUrl(url, { replaceUrl: true });
        return;
      }
    } catch {
      /* offline: stay */
    }
    void this.loadPenalty();
    void this.loadFav();
    void this.loadStreak();
    // Prices may have changed in the admin panel since the app was opened.
    void this.config.load();
    if (this.pickup() && this.drop()) void this.loadEstimates();
    void this.loadPopular();
    void this.loadScheduled();
    if (!this.pickup()) void this.detectPickup();
  }

  private resetBookingLocations() {
    this.pickup.set(null);
    this.drop.set(null);
    this.pickupGpsKm.set(null);
    this.lastFix.set(null);
    this.stops.set([]);
    this.estimates.set([]);
    this.outInfo.set(null);
    this.offer.set(0);
    this.note = '';
    this.outstation.set(false);
    this.roundTrip.set(false);
    this.when.set('NOW');
    this.scheduleAt = '';
  }

  async loadPopular() {
    const { items } = await this.api.get<{ items: Landmark[] }>('/api/landmarks', { popular: 1, limit: 12 });
    this.popular.set(items);
  }

  async loadPenalty() {
    try {
      const { penalty } = await this.api.get<{ penalty: Penalty | null }>('/api/riders/penalty');
      this.penalty.set(penalty);
    } catch {
      /* ignore */
    }
  }

  /** GPS -> nearest pre-saved landmark (Haversine on the server). */
  async detectPickup() {
    this.detecting.set(true);
    try {
      const pos = await this.location.current();
      if (!pos) {
        await this.ui.toast(this.i18n.t('home.gpsOff'), 'warning');
        return;
      }
      this.lastFix.set({ ...pos, at: Date.now() });
      const { items } = await this.api.get<{ items: Landmark[] }>('/api/landmarks/nearest', {
        lat: pos.lat,
        lng: pos.lng,
        limit: 1,
      });
      const near = items[0];
      if (!near) return;
      // Pickup = the exact GPS spot (rider can fine-tune it on the map), named after the nearest place.
      // Very rough GPS (> 300 m) or outside our area: fall back to the nearest saved place.
      const km = near.distanceKm ?? 0;
      const rough = (pos.accuracy ?? 0) > 300;
      this.pickupGpsKm.set(km);
      this.setPickup(km <= 3 && !rough ? pinFrom(pos, near, km * 1000 <= 40) : near);
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.detecting.set(false);
    }
  }

  async choose(mode: 'pickup' | 'drop') {
    const m = await this.modal.create({
      component: MapPickerComponent,
      componentProps: {
        mode,
        outstation: mode === 'drop' && this.outstation(),
        start: mode === 'pickup' ? this.pickup() : this.drop(),
        other: mode === 'pickup' ? this.drop() : this.pickup(),
      },
    });
    await m.present();
    const { data } = await m.onWillDismiss<Landmark>();
    if (!data) return;
    if (mode === 'pickup') {
      this.pickupGpsKm.set(null);
      this.setPickup(data);
    } else this.setDrop(data);
  }

  setPickup(l: Landmark) {
    if (this.drop()?._id === l._id) this.drop.set(null);
    this.pickup.set(l);
    void this.loadEstimates();
  }

  setDrop(l: Landmark) {
    if (this.pickup()?._id === l._id) return void this.ui.toast(this.i18n.t('home.samePlace'), 'warning');
    this.drop.set(l);
    void this.loadEstimates();
  }

  async loadEstimates() {
    const p = this.pickup();
    const d = this.drop();
    if (!p || !d) return this.estimates.set([]);
    this.estimating.set(true);
    try {
      const out = this.outstation();
      const start = this.when() === 'LATER' ? this.scheduleDate() : null;
      const ret = out && this.roundTrip() && this.returnAt ? new Date(this.returnAt) : null;
      const res = await this.api.get<{ estimates: FareEstimate[]; distanceKm: number; nights?: number; nightCharge?: number }>('/api/fares/estimate', {
        ...(p.pin ? { pickupLat: p.lat, pickupLng: p.lng } : { pickupId: p._id }),
        ...(d.pin ? { dropLat: d.lat, dropLng: d.lng } : { dropId: d._id }),
        ...(!out && this.stops().length ? { stops: JSON.stringify(this.viaPayload()) } : {}),
        ...(out
          ? {
              trip: 'OUTSTATION',
              ...(this.roundTrip() ? { roundTrip: 1 } : {}),
              ...(ret && !Number.isNaN(ret.getTime()) ? { returnAt: ret.toISOString() } : {}),
              ...(start && !Number.isNaN(start.getTime()) ? { startAt: start.toISOString() } : {}),
            }
          : {}),
      });
      if (out !== this.outstation()) return; // switched tab meanwhile
      this.estimates.set(res.estimates);
      this.outInfo.set(out ? { distanceKm: res.distanceKm, nights: res.nights ?? 0, nightCharge: res.nightCharge ?? 0 } : null);
      this.resetOffer();
    } catch (e) {
      this.estimates.set([]);
      await this.ui.error(e);
    } finally {
      this.estimating.set(false);
    }
  }

  selectVehicle(t: VehicleType) {
    this.chosenType.set(t);
    this.resetOffer();
  }

  perKm(t: VehicleType): number | null {
    return this.estimates().find((e) => e.vehicleType === t)?.perKm ?? null;
  }

  /** Driver whose QR I scanned: my requests go to them first. */
  favDriver = signal<FavDriver | null>(null);
  /** First "every N rides" partner voucher: progress strip on the home screen. */
  streak = signal<{ partner: string; title: string; unlockCount: number; progress: number; available: number } | null>(null);

  async loadFav() {
    try {
      const { driver } = await this.api.get<{ driver: FavDriver | null }>('/api/riders/favorite-driver');
      this.favDriver.set(driver);
    } catch {
      /* offline */
    }
  }

  async scanDriver() {
    const m = await this.modal.create({ component: QrScanComponent });
    await m.present();
    const { data } = await m.onWillDismiss<FavDriver | null>();
    if (data) this.favDriver.set(data);
  }

  async removeFav() {
    const d = this.favDriver();
    if (!d || !(await this.ui.confirm(this.i18n.t('fav.mine'), this.i18n.t('fav.removeQ', { name: d.name })))) return;
    try {
      await this.api.delete('/api/riders/favorite-driver');
      this.favDriver.set(null);
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async loadStreak() {
    try {
      const { coupons } = await this.api.get<{ coupons: { repeat?: boolean; partner: string; title: string; unlockCount: number; progress: number; available?: number }[] }>('/api/coupons');
      const c = coupons.find((x) => x.repeat);
      this.streak.set(c ? { partner: c.partner, title: c.title, unlockCount: c.unlockCount, progress: c.progress, available: c.available ?? 0 } : null);
    } catch {
      this.streak.set(null);
    }
  }

  openRewards() {
    void this.router.navigateByUrl('/rider/refer');
  }

  outNightCharge(): number {
    return this.outInfo()?.nightCharge || (this.config.config() as any).outstation?.nightCharge || 300;
  }

  outKmPerDay(): number {
    return (this.config.config() as any).outstation?.kmPerDay || 250;
  }

  /** City rate card from the admin panel (falls back to the built-in minimum). */
  cityRate(t: VehicleType): { base: number; perKm: number; min: number } | null {
    return this.config.config().rateCard?.[t] ?? null;
  }

  fromFare(t: VehicleType, fallback: number): number {
    return this.cityRate(t)?.min ?? fallback;
  }

  fareFor(t: VehicleType): number | null {
    return this.estimates().find((e) => e.vehicleType === t)?.recommendedFare ?? null;
  }

  private resetOffer() {
    const e = this.estimate();
    if (e) this.offer.set(e.recommendedFare);
  }

  /** -₹5 / +₹5 with the 85% floor. */
  step(dir: 1 | -1) {
    const next = this.offer() + dir * OFFER_STEP;
    if (dir < 0 && next < this.minOffer()) {
      void this.ui.toast(this.i18n.t('home.floorHit', { min: this.minOffer() }), 'warning');
      this.offer.set(Math.max(this.minOffer(), this.offer()));
      return;
    }
    this.offer.set(Math.min(next, Math.max(5000, (this.estimate()?.recommendedFare ?? 0) * 2)));
  }

  /** Toto Sharing: explain the 1-seat booking before searching. Resolves true to continue. */
  private async confirmSharing(): Promise<boolean> {
    const m = await this.modal.create({
      component: SharingInfoComponent,
      componentProps: { drop: this.i18n.lm(this.drop()), fare: this.offer() },
      breakpoints: [0, 0.75, 1],
      initialBreakpoint: 0.75,
      handle: true,
    });
    await m.present();
    const { role } = await m.onWillDismiss();
    return role === 'confirm';
  }

  /** A GPS fix at most 2 minutes old (re-reads GPS if needed; never blocks booking for long). */
  private async freshFix() {
    const f = this.lastFix();
    if (f && Date.now() - f.at < 120000) return f;
    const pos = await Promise.race([this.location.current(), new Promise<null>((r) => setTimeout(() => r(null), 5000))]);
    if (pos) this.lastFix.set({ ...pos, at: Date.now() });
    return pos ? this.lastFix() : f;
  }

  async findDrivers() {
    if (!this.canBook()) return;
    const parcel = this.service() === 'PARCEL';
    const later = this.when() === 'LATER';
    let scheduledAt: string | undefined;
    if (later) {
      const d = this.scheduleDate();
      const ms = d ? d.getTime() - Date.now() : -1;
      if (!d || Number.isNaN(ms) || ms < (SCHEDULE_MIN_MIN - 1) * 60000 || ms > SCHEDULE_MAX_DAYS * 86400000) {
        return void this.ui.toast(this.i18n.t('sched.rule'), 'warning', 3500);
      }
      scheduledAt = d.toISOString();
    }
    if (parcel) {
      const phone = this.receiverPhone.replace(/\D/g, '').slice(-10);
      if (this.receiverName.trim().length < 2 || !/^[6-9]\d{9}$/.test(phone)) {
        return void this.ui.toast(this.i18n.t('parcel.errReceiver'), 'warning', 3500);
      }
    }
    if (this.outstation() && this.roundTrip()) {
      const r = this.returnAt ? new Date(this.returnAt) : null;
      if (!r || Number.isNaN(r.getTime())) return void this.ui.toast(this.i18n.t('out.returnAt'), 'warning');
    }
    if (!parcel && this.vehicleType() === 'TOTO_SHARING' && !(await this.confirmSharing())) return;
    this.booking.set(true);
    try {
      const fix = later ? null : await this.freshFix();
      const res = await this.socket.emit<{ ride: Ride; driversAlerted: number; scheduled?: boolean }>('rider_create_bid', {
        ...(fix ? { pickupLat: fix.lat, pickupLng: fix.lng, pickupAccuracy: fix.accuracy } : {}),
        ...this.stopPayload('pickup', this.pickup()!),
        ...this.stopPayload('drop', this.drop()!),
        ...(!this.outstation() && this.stops().length ? { stops: this.viaPayload() } : {}),
        vehicleType: this.vehicleType(),
        offeredFare: this.offer(),
        paymentMode: this.paymentMode(),
        landmarkNote: parcel ? this.parcelDesc.trim() : this.note.trim(),
        serviceType: this.service(),
        ...(this.outstation()
          ? {
              tripType: 'OUTSTATION',
              roundTrip: this.roundTrip(),
              ...(this.roundTrip() ? { returnAt: new Date(this.returnAt).toISOString() } : {}),
            }
          : {}),
        ...(parcel
          ? {
              parcel: {
                itemType: this.parcelItem(),
                description: this.parcelDesc.trim(),
                receiverName: this.receiverName.trim(),
                receiverPhone: this.receiverPhone,
              },
            }
          : {}),
        ...(scheduledAt ? { scheduledAt } : {}),
      });
      if (res.scheduled) {
        await this.ui.toast(this.i18n.t('sched.booked'), 'success', 4000);
        this.when.set('NOW');
        this.scheduleAt = '';
        await this.loadScheduled();
        return;
      }
      await this.router.navigateByUrl(`/rider/bidding/${res.ride._id}`, { state: { ride: res.ride } });
    } catch (e: any) {
      if (e?.code === 'PENALTY_PENDING') void this.loadPenalty();
      if (e?.code === 'ACTIVE_RIDE') return this.ionViewWillEnter();
      await this.ui.error(e);
    } finally {
      this.booking.set(false);
    }
  }

  /** Saved place -> its id; exact map pin -> its coordinates. */
  async addStop() {
    if (this.stops().length >= this.maxStops) return void this.ui.toast(this.i18n.t('stop.max', { n: this.maxStops }), 'warning');
    const last = this.stops().at(-1) ?? this.pickup();
    const m = await this.modal.create({
      component: MapPickerComponent,
      componentProps: { mode: 'drop', start: null, other: last },
    });
    await m.present();
    const { data } = await m.onWillDismiss<Landmark>();
    if (!data) return;
    this.stops.update((s) => [...s, data]);
    void this.loadEstimates();
  }

  removeStop(i: number) {
    this.stops.update((s) => s.filter((_, k) => k !== i));
    void this.loadEstimates();
  }

  /** Stops for the API: saved place id or exact pin */
  private viaPayload() {
    return this.stops().map((s) => (s.pin ? { lat: s.lat, lng: s.lng } : { id: s._id }));
  }

  private stopPayload(kind: 'pickup' | 'drop', s: Landmark) {
    return s.pin ? { [kind + 'Point']: { lat: s.lat, lng: s.lng } } : { [kind + 'LandmarkId']: s._id };
  }

  /* ---- penalty ---- */
  payPenalty() {
    const p = this.penalty();
    if (p?.upiLink) void payWithUpi(p.upiLink);
  }

  async menu() {
    // Waiting for part-time approval: check again so an approval shows "Switch to Driver Mode".
    if (this.session.user()?.partTime && !this.session.user()?.isVerified) await this.dual.refreshUser();
    const u = this.session.user();
    const drive = u?.partTime && u.isVerified
      ? { text: this.i18n.t('menu.toDriver'), icon: 'swap-horizontal-outline', cssClass: 'menu-dual', handler: () => void this.dual.switchTo('DRIVER') }
      : {
          text: this.i18n.t(u?.partTime ? 'menu.drivePartTimeStatus' : 'menu.drivePartTime'),
          icon: 'briefcase-outline',
          cssClass: 'menu-dual',
          handler: () => void this.router.navigateByUrl('/rider/drive'),
        };
    const sheet = await this.actions.create({
      header: u?.name,
      buttons: [
        drive,
        { text: this.i18n.t('menu.profile'), icon: 'person-circle-outline', handler: () => void this.router.navigateByUrl('/rider/profile') },
        { text: this.i18n.t('menu.history'), icon: 'time-outline', handler: () => void this.router.navigateByUrl('/rider/history') },
        { text: '🎁 ' + this.i18n.t('menu.refer'), icon: 'gift-outline', handler: () => void this.router.navigateByUrl('/rider/refer') },
        { text: this.i18n.t('menu.addPlace'), icon: 'location-outline', handler: () => void this.addPlace() },
        { text: this.i18n.t('menu.terms'), icon: 'document-text-outline', handler: () => void this.router.navigateByUrl('/legal/terms') },
        { text: this.i18n.t('menu.privacy'), icon: 'shield-checkmark-outline', handler: () => void this.router.navigateByUrl('/legal/privacy') },
        { text: this.i18n.t('menu.supportFeedback'), icon: 'help-buoy-outline', handler: () => void this.router.navigateByUrl('/rider/support') },
        {
          text: this.appUpdate.isAndroidApp ? this.i18n.t('menu.updateApp') : this.i18n.t('menu.downloadApp'),
          icon: 'download-outline',
          handler: () => void this.appUpdate.fromMenu(),
        },
        { text: this.i18n.t('menu.logout'), icon: 'log-out-outline', role: 'destructive', handler: () => void this.auth.logout() },
        { text: this.i18n.t('common.close'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }
}
