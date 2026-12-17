import { Component, OnDestroy, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';
import { DriverPresenceService } from '../../../core/driver-presence.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { RideAlert } from '../../../core/models';
import { RideAlertService } from '../../../core/ride-alert.service';
import { SessionStore } from '../../../core/session.store';
import { UiService } from '../../../core/ui.service';
import { VehicleIconComponent } from '../../../shared/vehicle-icon.component';

/** Opens when the driver goes online: every nearby request in one list (the dashboard is already full). */
@Component({
  selector: 'app-driver-requests',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonSpinner, TranslatePipe, VehicleIconComponent],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>📋 {{ 'req.title' | t }}</b>
          <span class="spacer"></span>
          @if (presence.online()) {
            <button class="off" (click)="goOffline()" [disabled]="busy()" data-test="req-offline">
              @if (busy()) { <ion-spinner name="crescent"></ion-spinner> } @else { {{ 'req.offline' | t }} }
            </button>
          }
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (!presence.online()) {
          <p class="offline" data-test="req-offline-note">{{ 'req.offlineNow' | t }}</p>
        } @else {
          <div class="status">
            <span class="dot"></span>
            <b>{{ 'dash.online' | t }}</b>
            <small>{{ 'req.count' | t: { n: alerts.list().length } }}</small>
          </div>
          @for (a of alerts.list(); track a.rideId) {
            <button type="button" class="req" [class.gold]="a.longTrip" [class.fav]="a.favorite" (click)="alerts.open(a)" data-test="req-item">
              <div class="tags">
                @if (a.longTrip) { <span class="tag gold-t">{{ 'alert.longTrip' | t }}</span> }
                @if (a.favorite) { <span class="tag fav-t">{{ 'alert.favorite' | t }}</span> }
                @if (a.parcel) { <span class="tag">📦</span> }
                @if (a.tripType === 'OUTSTATION') { <span class="tag">🛣️ Outstation</span> }
                @if (a.isNightSurge) { <span class="tag">🌙</span> }
                @if (a.again) { <span class="tag">🔁</span> }
              </div>
              <div class="row">
                <og-vehicle-icon [type]="a.vehicleType" [size]="44"></og-vehicle-icon>
                <div class="route">
                  <div class="pl"><i class="g"></i>{{ name(a.pickup) }}</div>
                  @for (s of a.viaStops || []; track $index) { <div class="pl via"><i class="y"></i>{{ name(s) }}</div> }
                  <div class="pl"><i class="r"></i>{{ name(a.drop) }}</div>
                </div>
                <div class="fare">
                  <b data-test="req-fare">₹{{ a.offeredFare }}</b>
                  @if (a.fuelBonus) { <small class="fuel">⛽ +₹{{ a.fuelBonus }}</small> }
                </div>
              </div>
              <div class="meta">
                <span>🛣️ {{ a.distanceKm }} km</span>
                @if (a.distanceToPickupKm != null) { <span>📍 {{ 'req.away' | t: { km: a.distanceToPickupKm } }}</span> }
                <span>{{ a.paymentMode === 'CASH' ? '💵' : '📱' }} {{ a.paymentMode }}</span>
                <span class="view">{{ 'req.view' | t }} ›</span>
              </div>
            </button>
          } @empty {
            <div class="waiting">
              <div class="radar"><span></span><span></span><span></span>
                <og-vehicle-icon [type]="session.user()?.vehicleType" [moving]="true" [size]="96"></og-vehicle-icon>
              </div>
              <p>{{ 'dash.waitingRides' | t }}</p>
              <small>{{ 'req.empty' | t }}</small>
            </div>
          }
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .bar .off { background: #374151; color: #fecaca; border: 0; border-radius: 10px; padding: 8px 12px; font-weight: 800; font-size: 13px; min-width: 90px; }
      .page { padding: 8px 14px 32px; display: flex; flex-direction: column; gap: 12px; }
      .status { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; background: rgba(34, 197, 94, 0.1); border: 1px solid #22c55e; border-radius: 14px; padding: 10px 12px; }
      .status b { color: #4ade80; }
      .status small { color: #cbd5e1; width: 100%; }
      .dot { width: 10px; height: 10px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.7); animation: pulse 1.6s infinite; }
      @keyframes pulse { to { box-shadow: 0 0 0 10px rgba(34, 197, 94, 0); } }
      .req { text-align: left; background: #1f2937; color: #fff; border: 2px solid #374151; border-radius: 16px; padding: 12px; display: flex; flex-direction: column; gap: 8px; width: 100%; animation: slide 0.3s ease-out; }
      @keyframes slide { from { transform: translateY(-8px); opacity: 0; } }
      .req.gold { border-color: #facc15; background: linear-gradient(135deg, #3b2f0b, #1f2937); }
      .req.fav { border-color: #a78bfa; }
      .tags { display: flex; gap: 6px; flex-wrap: wrap; }
      .tags:empty { display: none; }
      .tag { background: #374151; border-radius: 999px; padding: 2px 9px; font-size: 12px; font-weight: 800; }
      .gold-t { background: #facc15; color: #111827; }
      .fav-t { background: #7c3aed; }
      .row { display: flex; align-items: center; gap: 10px; }
      .route { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
      .pl { font-size: 14px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 6px; }
      .pl.via { font-weight: 500; color: #cbd5e1; font-size: 13px; }
      .pl i { width: 9px; height: 9px; border-radius: 50%; flex: none; }
      .g { background: #22c55e; } .r { background: #ef4444; border-radius: 2px !important; } .y { background: #facc15; }
      .fare { display: flex; flex-direction: column; align-items: flex-end; }
      .fare b { font-size: 24px; font-weight: 900; color: #facc15; }
      .fuel { color: #fde68a; font-size: 11px; font-weight: 700; }
      .meta { display: flex; gap: 10px; flex-wrap: wrap; font-size: 12.5px; color: #cbd5e1; align-items: center; }
      .view { margin-left: auto; background: #facc15; color: #111827; border-radius: 10px; padding: 5px 12px; font-weight: 900; }
      .offline { color: #fecaca; text-align: center; margin-top: 40px; }
      .waiting { display: flex; flex-direction: column; align-items: center; gap: 6px; padding-top: 30px; text-align: center; }
      .waiting p { margin: 10px 0 0; font-weight: 800; }
      .waiting small { color: #94a3b8; }
      .radar { position: relative; width: 220px; height: 220px; display: flex; align-items: center; justify-content: center; }
      .radar span { position: absolute; inset: 0; border: 2px solid #22c55e; border-radius: 50%; opacity: 0; animation: ring 2.4s infinite; }
      .radar span:nth-child(2) { animation-delay: 0.8s; }
      .radar span:nth-child(3) { animation-delay: 1.6s; }
      @keyframes ring { from { transform: scale(0.3); opacity: 0.8; } to { transform: scale(1); opacity: 0; } }
    `,
  ],
})
export class DriverRequestsPage implements OnDestroy {
  alerts = inject(RideAlertService);
  presence = inject(DriverPresenceService);
  session = inject(SessionStore);
  private i18n = inject(I18nService);
  private ui = inject(UiService);
  private router = inject(Router);
  busy = signal(false);

  constructor() {
    addIcons({ arrowBackOutline });
  }

  ionViewWillEnter() {
    this.alerts.setListMode(true);
  }

  ionViewWillLeave() {
    this.alerts.setListMode(false);
  }

  ngOnDestroy() {
    this.alerts.setListMode(false);
  }

  name(l: { name?: string } | null | undefined): string {
    return l?.name || '';
  }

  async goOffline() {
    this.busy.set(true);
    try {
      await this.presence.goOffline();
      await this.router.navigateByUrl('/driver');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  back() {
    void this.router.navigateByUrl('/driver');
  }
}
