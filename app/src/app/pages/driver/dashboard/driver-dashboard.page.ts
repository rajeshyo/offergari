import { WebPushStripComponent } from '../../../shared/web-push-strip.component';
import { AlertSetupComponent } from '../../../shared/alert-setup.component';
import { AppDownloadComponent } from '../../../shared/app-download.component';
import { DatePipe, DecimalPipe } from '@angular/common';
import { MapPickerComponent } from '../../../shared/map-picker.component';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import {
  AlertController,
  ActionSheetController,
  IonButton,
  IonContent,
  IonHeader,
  IonIcon,
  IonRefresher,
  IonRefresherContent,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonToggle,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { AddPlaceComponent } from '../../../shared/add-place.component';
import { AdBannersComponent } from '../../../shared/ad-banners.component';
import { VehicleIconComponent } from '../../../shared/vehicle-icon.component';
import { addIcons } from 'ionicons';
import {
  giftOutline,
  swapHorizontalOutline,
  helpBuoyOutline,
  briefcaseOutline,
  downloadOutline,
  documentTextOutline,
  locationOutline,
  shieldCheckmarkOutline,
  cashOutline,
  logOutOutline,
  menuOutline,
  navigateOutline,
  personCircleOutline,
  star,
  timeOutline,
  walletOutline,
} from 'ionicons/icons';
import { Subscription } from 'rxjs';
import { AppUpdateService } from '../../../core/app-update.service';
import { FloatingBubbleService } from '../../../core/floating-bubble.service';
import { DualModeService } from '../../../core/dual-mode.service';
import { ApiService } from '../../../core/api.service';
import { AuthService } from '../../../core/auth.service';
import { ConfigService } from '../../../core/config.service';
import { DriverPresenceService } from '../../../core/driver-presence.service';
import { I18nService, TranslatePipe, OgDatePipe } from '../../../core/i18n.service';
import { Landmark, Ride, TotoRoute, User, VehicleChangeRequest, VerificationInfo } from '../../../core/models';
import { RideAlertService } from '../../../core/ride-alert.service';
import { SessionStore } from '../../../core/session.store';
import { SocketService } from '../../../core/socket.service';
import { UiService } from '../../../core/ui.service';
import { vehicleMeta } from '../../../core/vehicles';
import { LangToggleComponent } from '../../../shared/lang-toggle.component';
import { LogoComponent } from '../../../shared/logo.component';
import { DocUploaderComponent } from '../../../shared/doc-uploader.component';
import { UpiQrComponent } from '../../../shared/upi-qr.component';

interface PassPlan {
  key: 'SHIFT4' | 'DAY' | 'WEEK' | 'MONTH';
  price: number;
  hours: number;
  label: string;
  bnLabel: string;
}

interface Dashboard {
  user: User;
  today: { rides: number; earnings: number };
  rating: number;
  totalRides: number;
  pass: {
    expiry: string | null;
    active: boolean;
    hoursLeft: number;
    daysLeft: number;
    pendingRequest: { plan: string; amount: number; utr: string; createdAt: string } | null;
    plans: Record<string, { price: number; days: number; label: string }>;
    planList: PassPlan[];
    shiftPasses: number;
    companyUpiId: string;
    companyUpiName: string;
  };
  route: { _id: string; routeName: string; bnRouteName?: string } | null;
  penaltiesOwed: { _id: string; name: string; phone: string; pendingPenalty: number; penaltyPaidClaimedAt?: string }[];
  verification: VerificationInfo;
  vehicleChange: VehicleChangeRequest | null;
}

const FLOATING_BUBBLE_PROMPTED_KEY = 'og_floating_bubble_prompted';

@Component({
  selector: 'app-driver-dashboard',
  standalone: true,
  imports: [
    WebPushStripComponent, AdBannersComponent,
    VehicleIconComponent,
    FormsModule,
    DecimalPipe,
    DatePipe,
    IonHeader,
    IonToolbar,
    IonContent,
    IonButton,
    IonIcon,
    IonToggle,
    IonSelect,
    IonSelectOption,
    IonSpinner,
    IonRefresher,
    IonRefresherContent,
    TranslatePipe, OgDatePipe,
    AppDownloadComponent,
    AlertSetupComponent,
    LogoComponent,
    LangToggleComponent,
    DocUploaderComponent,
  ],
  templateUrl: './driver-dashboard.page.html',
  styleUrls: ['./driver-dashboard.page.scss'],
})
export class DriverDashboardPage implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private router = inject(Router);
  private socket = inject(SocketService);
  private actions = inject(ActionSheetController);
  private alertCtrl = inject(AlertController);
  private modalCtrl = inject(ModalController);
  private ui = inject(UiService);
  private auth = inject(AuthService);
  private config = inject(ConfigService);
  alerts = inject(RideAlertService);
  presence = inject(DriverPresenceService);
  session = inject(SessionStore);
  i18n = inject(I18nService);
  readonly appUpdate = inject(AppUpdateService);
  private floatingBubble = inject(FloatingBubbleService);
  private dual = inject(DualModeService);

  readonly vehicleMeta = vehicleMeta;
  readonly floatingBubbleAvailable = this.floatingBubble.isSupported;

  data = signal<Dashboard | null>(null);
  routes = signal<TotoRoute[]>([]);
  toggling = signal(false);
  floatingBubblePermission = signal<boolean | null>(null);

  user = computed(() => this.data()?.user ?? this.session.user());
  isToto = computed(() => this.user()?.vehicleType === 'TOTO_SHARING');

  private subs = new Subscription();
  private floatingBubblePageActive = false;
  private floatingBubbleListener?: PluginListenerHandle;
  private floatingBubbleLifecycle = 0;

  constructor() {
    addIcons({ helpBuoyOutline, downloadOutline, giftOutline, swapHorizontalOutline, briefcaseOutline, menuOutline, logOutOutline, walletOutline, cashOutline, star, timeOutline, navigateOutline, personCircleOutline, locationOutline, documentTextOutline, shieldCheckmarkOutline });
  }

  ngOnInit() {
    this.alerts.start();
    void this.loadRateMode();
    this.presence.restore();
    this.subs.add(
      this.socket.on<{ riderName: string; amount: number }>('penalty_paid_claim').subscribe((e) => {
        void this.ui.toast(this.i18n.t('dash.penaltyClaim', { name: e.riderName, amount: e.amount }), 'warning', 5000);
        void this.load();
      })
    );
    // Recharge approved / rejected, shift started, referral days added: refresh the pass card.
    this.subs.add(
      this.socket.on<{ type?: string }>('notify').subscribe((e) => {
        if (/^(PASS_|SHIFT_|REFERRAL_)/.test(e?.type || '')) void this.load();
      })
    );
    // Admin approved / rejected documents, or approved a vehicle change.
    this.subs.add(
      this.socket.on<{ status: string }>('verification_changed').subscribe((e) => {
        if (e.status === 'APPROVED') void this.ui.toast(this.i18n.t('verify.APPROVED'), 'success', 4000);
        void this.load();
      })
    );
    this.subs.add(this.socket.on('vehicle_changed').subscribe(() => void this.load()));
  }

  /** Documents re-uploaded: refresh the card and my verification status. */
  onDocsUpdated(info: VerificationInfo) {
    const d = this.data();
    if (!d) return;
    this.data.set({ ...d, verification: info, user: { ...d.user, verificationStatus: info.status } });
  }

  openEarnings() {
    void this.router.navigateByUrl('/driver/earnings');
  }

  openProfile() {
    void this.router.navigateByUrl('/driver/profile');
  }

  ngOnDestroy() {
    this.leaveFloatingBubbleMode();
    this.subs.unsubscribe();
  }

  async ionViewWillEnter() {
    await this.enterFloatingBubbleMode();
    this.alerts.setOnTrip(false);
    // Resume an active trip.
    try {
      const { ride } = await this.api.get<{ ride: Ride | null }>('/api/rides/current');
      if (ride) {
        this.alerts.setOnTrip(true);
        await this.router.navigateByUrl(`/driver/trip/${ride._id}`, { state: { ride } });
        return;
      }
    } catch {
      /* offline */
    }
    await this.load();
    if (this.isToto() && !this.routes().length) void this.loadRoutes();
    void this.alerts.fetchOpen();
  }

  ionViewWillLeave() {
    this.leaveFloatingBubbleMode();
  }

  private async enterFloatingBubbleMode() {
    if (!this.floatingBubbleAvailable) return;
    const lifecycle = ++this.floatingBubbleLifecycle;
    this.floatingBubblePageActive = true;
    await this.refreshFloatingBubblePermission();
    if (!this.floatingBubblePageActive || lifecycle !== this.floatingBubbleLifecycle) return;
    try {
      const listener = await App.addListener('appStateChange', ({ isActive }) => {
        if (!this.floatingBubblePageActive) return;
        if (isActive) {
          void this.hideFloatingBubble();
          void this.refreshFloatingBubblePermission();
        } else if (this.presence.online() && this.floatingBubblePermission()) {
          void this.showFloatingBubble();
        } else {
          void this.hideFloatingBubble();
        }
      });
      if (!this.floatingBubblePageActive || lifecycle !== this.floatingBubbleLifecycle) {
        await listener.remove();
        return;
      }
      this.floatingBubbleListener = listener;
    } catch (e) {
      console.warn('[floating-bubble] unable to listen for app state changes', e);
      await this.ui.error(e);
    }
    if (!this.presence.online()) void this.hideFloatingBubble();
  }

  private leaveFloatingBubbleMode() {
    this.floatingBubblePageActive = false;
    this.floatingBubbleLifecycle += 1;
    const listener = this.floatingBubbleListener;
    this.floatingBubbleListener = undefined;
    if (listener) void listener.remove();
    void this.hideFloatingBubble();
  }

  private async refreshFloatingBubblePermission(): Promise<boolean> {
    try {
      const granted = await this.floatingBubble.checkPermission();
      this.floatingBubblePermission.set(granted);
      return granted;
    } catch (e) {
      console.warn('[floating-bubble] unable to check overlay permission', e);
      this.floatingBubblePermission.set(false);
      return false;
    }
  }

  private async showFloatingBubble() {
    try {
      await this.floatingBubble.showBubble();
    } catch (e) {
      console.warn('[floating-bubble] unable to show bubble', e);
    }
  }

  private async hideFloatingBubble() {
    try {
      await this.floatingBubble.hideBubble();
    } catch (e) {
      console.warn('[floating-bubble] unable to hide bubble', e);
    }
  }

  async enableFloatingBubble() {
    try {
      await this.floatingBubble.requestPermission();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  private async showFloatingBubblePrompt(): Promise<'settings' | 'later'> {
    const alert = await this.alertCtrl.create({
      header: this.i18n.t('floatingBubble.permissionTitle'),
      message: this.i18n.t('floatingBubble.permissionMessage'),
      buttons: [
        { text: this.i18n.t('floatingBubble.later'), role: 'cancel' },
        { text: this.i18n.t('floatingBubble.openSettings'), role: 'settings' },
      ],
    });
    await alert.present();
    const { role } = await alert.onDidDismiss();
    return role === 'settings' ? 'settings' : 'later';
  }

  async load(ev?: CustomEvent) {
    try {
      const d = await this.api.get<Dashboard>('/api/drivers/dashboard');
      this.data.set(d);
      await this.session.setUser(d.user);
      this.presence.online.set(!!d.user.isOnline);
    } catch (e) {
      await this.ui.error(e);
    } finally {
      (ev?.target as HTMLIonRefresherElement | undefined)?.complete();
    }
  }

  async loadRoutes() {
    const { items } = await this.api.get<{ items: TotoRoute[] }>('/api/routes');
    this.routes.set(items);
  }

  openRequests() {
    void this.router.navigateByUrl('/driver/requests');
  }

  async toggleOnline(want: boolean) {
    if (this.toggling()) return;
    this.toggling.set(true);
    try {
      if (want) {
        if (this.floatingBubbleAvailable) {
          const permission = await this.refreshFloatingBubblePermission();
          if (!permission && localStorage.getItem(FLOATING_BUBBLE_PROMPTED_KEY) !== '1') {
            localStorage.setItem(FLOATING_BUBBLE_PROMPTED_KEY, '1');
            if (await this.showFloatingBubblePrompt() === 'settings') {
              await this.enableFloatingBubble();
              return;
            }
          }
        }
        if (this.isToto() && !this.user()?.assignedRouteId) throw new Error(this.i18n.t('dash.pickRouteFirst'));
        await this.presence.goOnline();
        await this.ui.toast(this.i18n.t('dash.nowOnline'), 'success');
        if (!this.isToto()) void this.router.navigateByUrl('/driver/requests');
        else void this.alerts.fetchOpen();
      } else {
        await this.presence.goOffline();
        await this.hideFloatingBubble();
      }
    } catch (e: any) {
      this.presence.online.set(!want);
      if (e?.code === 'PASS_EXPIRED') void this.recharge();
      else await this.ui.error(e);
    } finally {
      this.toggling.set(false);
    }
  }

  async setRoute(routeId: string) {
    try {
      const { user } = await this.api.put<{ user: User }>('/api/drivers/route', { routeId });
      await this.session.setUser(user);
      await this.load();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  routeName(r: { routeName: string; bnRouteName?: string }) {
    return this.i18n.lang() === 'bn' && r.bnRouteName ? r.bnRouteName : r.routeName;
  }

  /** Pass recharge: pay company UPI, then submit the UTR for admin approval. */
  async recharge() {
    const d = this.data();
    const list: PassPlan[] = d?.pass.planList?.length
      ? d.pass.planList
      : (['DAY', 'WEEK'] as const).map((k) => ({ key: k, price: this.config.config().passPlans[k].price, hours: k === 'DAY' ? 24 : 168, label: '', bnLabel: '' }));
    const upi = d?.pass.companyUpiId ?? this.config.config().companyUpiId;
    const name = d?.pass.companyUpiName ?? this.config.config().companyUpiName;
    let chosen: PassPlan | null = null;
    const sheet = await this.actions.create({
      header: this.i18n.t('dash.choosePass'),
      subHeader: this.i18n.t('pass.sheetHint'),
      cssClass: 'pass-sheet',
      buttons: [
        ...list.map((p) => ({ text: `${this.i18n.t('pass.name.' + p.key)} — ₹${p.price}`, handler: () => void (chosen = p) })),
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    await sheet.onDidDismiss();
    const plan = chosen as PassPlan | null;
    if (!plan) return;
    if (plan.key === 'SHIFT4') await this.ui.toast(this.i18n.t('pass.shiftRule'), 'dark', 5000);
    // Pay the company UPI (app button, QR or copy ID), then enter the UTR on the same sheet.
    const m = await this.modalCtrl.create({
      component: UpiQrComponent,
      componentProps: {
        upiId: upi,
        payeeName: name,
        amount: plan.price,
        note: `OfferGari ${plan.key} pass ${this.user()?.phone ?? ''}`,
        title: this.i18n.t('upi.rechargeTitle', { plan: this.i18n.t('pass.name.' + plan.key) }),
        mode: 'pay',
        askUtr: true,
      },
    });
    await m.present();
    const { data } = await m.onDidDismiss<{ done: boolean; utr?: string }>();
    const utr = data?.utr;
    if (!utr) return;
    try {
      await this.api.post('/api/drivers/pass-requests', { plan: plan.key, utr });
      await this.ui.toast(this.i18n.t('dash.utrSent'), 'success', 4000);
      await this.load();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async confirmPenalty(riderId: string, name: string, amount: number) {
    const ok = await this.ui.confirm(this.i18n.t('dash.confirmFeeTitle'), this.i18n.t('dash.confirmFeeMsg', { name, amount }));
    if (!ok) return;
    try {
      await this.api.post(`/api/drivers/penalties/${riderId}/confirm`);
      await this.load();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async menu() {
    const sheet = await this.actions.create({
      header: `${this.user()?.name} • ${this.user()?.vehicleNumber}`,
      buttons: [
        ...(this.user()?.partTime
          ? [{ text: this.i18n.t('menu.toRider'), icon: 'swap-horizontal-outline', cssClass: 'menu-dual', handler: () => void this.toRider() }]
          : []),
        { text: this.i18n.t('menu.profile'), icon: 'person-circle-outline', handler: () => this.openProfile() },
        { text: this.i18n.t('menu.earnings'), icon: 'wallet-outline', handler: () => this.openEarnings() },
        { text: this.i18n.t('menu.history'), icon: 'time-outline', handler: () => void this.router.navigateByUrl('/driver/history') },
        { text: '🎁 ' + this.i18n.t('menu.refer'), icon: 'gift-outline', handler: () => void this.router.navigateByUrl('/driver/refer') },
        { text: this.i18n.t('rate.menu'), icon: 'cash-outline', handler: () => void this.router.navigateByUrl('/driver/my-rate') },
        { text: this.i18n.t('qr.menu'), icon: 'person-circle-outline', handler: () => void this.router.navigateByUrl('/driver/my-qr') },
        { text: this.i18n.t('menu.addPlaceHere'), icon: 'location-outline', handler: () => void this.addPlace() },
        { text: this.i18n.t('menu.terms'), icon: 'document-text-outline', handler: () => void this.router.navigateByUrl('/legal/terms') },
        { text: this.i18n.t('menu.privacy'), icon: 'shield-checkmark-outline', handler: () => void this.router.navigateByUrl('/legal/privacy') },
        { text: this.i18n.t('menu.supportFeedback'), icon: 'help-buoy-outline', handler: () => void this.router.navigateByUrl('/driver/support') },
        {
          text: this.appUpdate.isAndroidApp ? this.i18n.t('menu.updateApp') : this.i18n.t('menu.downloadApp'),
          icon: 'download-outline',
          handler: () => void this.appUpdate.fromMenu(),
        },
        { text: this.i18n.t('menu.logout'), icon: 'log-out-outline', role: 'destructive', handler: () => void this.logout() },
        { text: this.i18n.t('common.close'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  /** Driver stands at a spot missing from the list: suggest it with the current GPS. */
  async addPlace(initialName = '') {
    const m = await this.modalCtrl.create({
      component: AddPlaceComponent,
      componentProps: { autoGps: true, fromDriver: true, initialName },
    });
    await m.present();
  }

  /** "On my way" place, if set and not expired. */
  heading = computed(() => {
    const h = this.data()?.user.heading;
    return h && h.lat != null && new Date(h.until).getTime() > Date.now() ? h : null;
  });

  async setHeading() {
    const m = await this.modalCtrl.create({ component: MapPickerComponent, componentProps: { mode: 'drop' } });
    await m.present();
    const { data } = await m.onWillDismiss<Landmark>();
    if (!data) return;
    try {
      const { heading } = await this.api.put<{ heading: User['heading'] }>('/api/drivers/heading', { lat: data.lat, lng: data.lng, name: data.name });
      this.patchHeading(heading ?? null);
      await this.ui.toast(this.i18n.t('way.saved'), 'success');
      void this.alerts.fetchOpen();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  /** Saver / Peak rate profile in use (1-tap switch on the dashboard). */
  rateMode = signal<'SAVER' | 'PEAK' | null>(null);

  async loadRateMode() {
    try {
      const { rate } = await this.api.get<{ rate: { mode: 'SAVER' | 'PEAK' } }>('/api/drivers/my-rate');
      this.rateMode.set(rate.mode);
    } catch {
      /* offline: hide the switch */
    }
  }

  async switchRate(mode: 'SAVER' | 'PEAK') {
    if (this.rateMode() === mode) return;
    const before = this.rateMode();
    this.rateMode.set(mode);
    try {
      await this.api.put('/api/drivers/my-rate', { mode });
      await this.ui.toast(this.i18n.t('rate.switched', { mode: this.i18n.t(mode === 'SAVER' ? 'rate.saver' : 'rate.peak') }), 'success');
    } catch (e) {
      this.rateMode.set(before);
      await this.ui.error(e);
    }
  }

  openMyRate() {
    void this.router.navigateByUrl('/driver/my-rate');
  }

  /** "Going home (বাড়ির পথে)": rides towards the saved home area only, for 45 minutes. */
  async goingHome() {
    if (!this.data()?.user.homePlace && !(await this.pickHome())) return;
    try {
      const { heading } = await this.api.put<{ heading: User['heading'] }>('/api/drivers/heading', { goingHome: true });
      this.patchHeading(heading ?? null);
      await this.ui.toast(this.i18n.t('home.goingOn', { name: heading?.name ?? '', time: new Date(heading!.until).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) }), 'success', 3500);
      void this.alerts.fetchOpen();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  /** Choose / change the home area. Returns true when saved. */
  async pickHome(): Promise<boolean> {
    const m = await this.modalCtrl.create({ component: MapPickerComponent, componentProps: { mode: 'drop' } });
    await m.present();
    const { data } = await m.onWillDismiss<Landmark>();
    if (!data) return false;
    try {
      const { homePlace } = await this.api.put<{ homePlace: User['homePlace'] }>('/api/drivers/home', { lat: data.lat, lng: data.lng, name: data.name });
      const d = this.data();
      if (d) this.data.set({ ...d, user: { ...d.user, homePlace } });
      return true;
    } catch (e) {
      await this.ui.error(e);
      return false;
    }
  }

  async clearHeading() {
    try {
      await this.api.put('/api/drivers/heading', { clear: true });
      this.patchHeading(null);
      void this.alerts.fetchOpen();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  private patchHeading(heading: User['heading']) {
    const d = this.data();
    if (d) this.data.set({ ...d, user: { ...d.user, heading } });
  }

  private async toRider() {
    if (this.presence.online() && !(await this.ui.confirm(this.i18n.t('menu.toRider'), this.i18n.t('common.goOfflineFirst')))) return;
    await this.dual.switchTo('RIDER');
  }

  private async logout() {
    this.alerts.stop();
    await this.auth.logout();
  }
}
