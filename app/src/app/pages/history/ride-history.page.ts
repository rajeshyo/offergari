import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonRefresher, IonRefresherContent, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, star } from 'ionicons/icons';
import { ApiService } from '../../core/api.service';
import { I18nService, OgDatePipe, TranslatePipe } from '../../core/i18n.service';
import { Landmark, VehicleType } from '../../core/models';
import { SessionStore } from '../../core/session.store';
import { UiService } from '../../core/ui.service';
import { vehicleMeta } from '../../core/vehicles';

interface HistoryItem {
  _id: string;
  status: 'COMPLETED' | 'CANCELLED';
  serviceType?: 'RIDE' | 'PARCEL';
  vehicleType: VehicleType;
  pickupLandmark: Landmark;
  dropLandmark: Landmark;
  distanceKm?: number;
  fare?: number;
  paymentMode?: 'CASH' | 'UPI';
  createdAt: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelledBy?: 'RIDER' | 'DRIVER' | 'SYSTEM' | 'ADMIN' | null;
  penaltyApplied?: boolean;
  riderRating?: number | null;
  parcelItem?: string | null;
  other?: { name: string; vehicleNumber?: string; rating?: number } | null;
}

/** Last 20 finished rides for riders and drivers (menu -> Ride history). */
@Component({
  selector: 'app-ride-history',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonSpinner, IonRefresher, IonRefresherContent, TranslatePipe, OgDatePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>{{ 'history.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="load($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>
      <div class="page">
        @if (loading()) {
          <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
        } @else if (!items().length) {
          <div class="empty">
            <div class="big">🧾</div>
            <b>{{ 'history.empty' | t }}</b>
          </div>
        } @else {
          @if (isDriver()) {
            <div class="sum">
              <div><small>{{ 'history.trips' | t }}</small><b>{{ completed().length }}</b></div>
              <div><small>{{ 'history.earned' | t }}</small><b>₹{{ earned() }}</b></div>
            </div>
          }
          <p class="hint">{{ 'history.last20' | t: { n: keep() } }}</p>
          @for (r of items(); track r._id) {
            <div class="card" [class.cancelled]="r.status === 'CANCELLED'">
              <div class="top">
                <span class="when">{{ r.completedAt || r.cancelledAt || r.createdAt | ogDate }}</span>
                @if (r.status === 'COMPLETED') {
                  <span class="tag ok">{{ 'history.completed' | t }}</span>
                } @else {
                  <span class="tag no">{{ cancelText(r) }}</span>
                }
              </div>
              <div class="route">
                <div><i class="dot g"></i>{{ i18n.lm(r.pickupLandmark) }}</div>
                <div><i class="dot r"></i>{{ i18n.lm(r.dropLandmark) }}</div>
              </div>
              <div class="meta">
                <span>{{ emoji(r) }} {{ i18n.vehicle(r.vehicleType) }}</span>
                @if (r.distanceKm) { <span>{{ r.distanceKm }} {{ 'history.km' | t }}</span> }
                @if (r.paymentMode) { <span>{{ (r.paymentMode === 'UPI' ? 'common.upi' : 'common.cash') | t }}</span> }
                @if (r.parcelItem) { <span>📦 {{ 'parcel.item.' + r.parcelItem | t }}</span> }
                @if (r.status === 'COMPLETED' && r.fare) { <b class="fare">₹{{ r.fare }}</b> }
              </div>
              @if (r.other; as o) {
                <div class="who">
                  <span>{{ (isDriver() ? 'history.rider' : 'history.driver') | t }}: <b>{{ o.name }}</b>@if (!isDriver() && o.vehicleNumber) { • {{ o.vehicleNumber }} }</span>
                  @if (r.riderRating) {
                    <span class="stars">
                      @for (s of [1, 2, 3, 4, 5]; track s) {
                        <ion-icon name="star" [class.on]="s <= r.riderRating!"></ion-icon>
                      }
                    </span>
                  }
                </div>
              }
            </div>
          }
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .page { padding: 8px 16px 24px; display: flex; flex-direction: column; gap: 10px; }
      .center { display: grid; place-items: center; padding: 60px 0; }
      .empty { text-align: center; padding: 70px 20px; color: #9ca3af; display: grid; gap: 8px; }
      .empty .big { font-size: 46px; }
      .sum { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
      .sum div { background: #1f2937; border: 1px solid #374151; border-radius: 14px; padding: 10px 14px; display: grid; }
      .sum small { color: #9ca3af; font-size: 12px; }
      .sum b { font-size: 20px; color: #facc15; }
      .hint { margin: 0; color: #6b7280; font-size: 12px; }
      .card { background: #1f2937; border: 1px solid #374151; border-radius: 16px; padding: 12px 14px; display: grid; gap: 8px; }
      .card.cancelled { opacity: 0.75; }
      .top { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .when { color: #9ca3af; font-size: 12.5px; }
      .tag { font-size: 11.5px; font-weight: 800; padding: 3px 9px; border-radius: 999px; }
      .tag.ok { background: rgba(34, 197, 94, 0.15); color: #4ade80; }
      .tag.no { background: rgba(239, 68, 68, 0.15); color: #f87171; }
      .route { display: grid; gap: 4px; font-weight: 700; font-size: 14.5px; }
      .route div { display: flex; align-items: center; gap: 8px; }
      .dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
      .dot.g { background: #22c55e; } .dot.r { background: #ef4444; }
      .meta { display: flex; flex-wrap: wrap; gap: 6px 12px; align-items: center; color: #d1d5db; font-size: 12.5px; }
      .fare { margin-left: auto; color: #facc15; font-size: 17px; }
      .who { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12.5px; color: #9ca3af;
        border-top: 1px dashed #374151; padding-top: 8px; }
      .who b { color: #fff; }
      .stars { display: flex; gap: 1px; flex: none; }
      .stars ion-icon { font-size: 14px; color: #4b5563; }
      .stars ion-icon.on { color: #facc15; }
    `,
  ],
})
export class RideHistoryPage implements OnInit {
  readonly i18n = inject(I18nService);
  private api = inject(ApiService);
  private ui = inject(UiService);
  private router = inject(Router);
  private session = inject(SessionStore);

  readonly items = signal<HistoryItem[]>([]);
  readonly keep = signal(20);
  readonly loading = signal(true);
  readonly isDriver = computed(() => this.session.role() === 'DRIVER');
  readonly completed = computed(() => this.items().filter((r) => r.status === 'COMPLETED'));
  readonly earned = computed(() => this.completed().reduce((s, r) => s + (r.fare || 0), 0));

  constructor() {
    addIcons({ arrowBackOutline, star });
  }

  ngOnInit() {
    void this.load();
  }

  async load(ev?: CustomEvent) {
    try {
      const { items, keep } = await this.api.get<{ items: HistoryItem[]; keep: number }>('/api/rides/history');
      this.items.set(items);
      this.keep.set(keep || 20);
    } catch (e) {
      void this.ui.error(e);
    } finally {
      this.loading.set(false);
      (ev?.target as HTMLIonRefresherElement | undefined)?.complete();
    }
  }

  emoji(r: HistoryItem) {
    return r.serviceType === 'PARCEL' ? '📦' : vehicleMeta(r.vehicleType).emoji;
  }

  cancelText(r: HistoryItem) {
    const by = r.cancelledBy;
    if (by === 'SYSTEM') return this.i18n.t('history.noDriver');
    if (by === 'DRIVER') return this.i18n.t('history.cancelledDriver');
    if (by === 'RIDER') return this.i18n.t('history.cancelledRider');
    return this.i18n.t('history.cancelled');
  }

  back() {
    void this.router.navigateByUrl(this.isDriver() ? '/driver' : '/rider', { replaceUrl: true });
  }
}
