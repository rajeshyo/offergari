import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { TranslatePipe } from '../core/i18n.service';

interface RideAlertStatus {
  fullScreen: boolean;
  notifications: boolean;
  batteryUnrestricted: boolean;
  manufacturer: string;
}
interface RideAlertPlugin {
  status(): Promise<RideAlertStatus>;
  openFullScreenSettings(): Promise<void>;
  openBatterySettings(): Promise<void>;
  openAppSettings(): Promise<void>;
}
const RideAlert = registerPlugin<RideAlertPlugin>('RideAlert');

/** Brands that also need "Show on lock screen" / "Autostart" switched on by hand. */
const STRICT_BRANDS = /xiaomi|redmi|poco|vivo|oppo|realme|oneplus|iqoo|huawei|honor|infinix|tecno/i;

/**
 * Driver dashboard card: makes sure ride requests can ring full screen on the lock screen
 * when OfferGari is closed. Hidden when everything is already allowed (and on the website).
 */
@Component({
  selector: 'og-alert-setup',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    @if (st(); as s) {
      @if (!s.notifications || !s.fullScreen || !s.batteryUnrestricted) {
        <div class="card">
          <b>🔔 {{ 'alertSetup.title' | t }}</b>
          <small>{{ 'alertSetup.body' | t }}</small>
          @if (!s.notifications) {
            <button (click)="appSettings()">{{ 'alertSetup.notifications' | t }}</button>
          }
          @if (!s.fullScreen) {
            <button (click)="fullScreen()">{{ 'alertSetup.fullScreen' | t }}</button>
          }
          @if (!s.batteryUnrestricted) {
            <button (click)="battery()">{{ 'alertSetup.battery' | t }}</button>
          }
          @if (strict) {
            <button class="ghost" (click)="appSettings()">{{ 'alertSetup.lockScreen' | t }}</button>
          }
        </div>
      }
    }
  `,
  styles: [
    `
      .card { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 16px;
        background: rgba(250, 204, 21, 0.1); border: 1px solid rgba(250, 204, 21, 0.45); }
      b { color: #facc15; font-size: 15px; }
      small { color: #d1d5db; font-size: 12.5px; line-height: 1.4; }
      button { background: #facc15; color: #111827; font-weight: 800; border-radius: 12px; padding: 11px; font-size: 14px; }
      button.ghost { background: transparent; color: #facc15; border: 1px solid #facc15; }
    `,
  ],
})
export class AlertSetupComponent implements OnInit, OnDestroy {
  readonly st = signal<RideAlertStatus | null>(null);
  strict = false;
  private resume?: PluginListenerHandle;

  async ngOnInit() {
    if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('RideAlert')) return;
    await this.refresh();
    this.resume = await App.addListener('resume', () => void this.refresh());
  }

  ngOnDestroy() {
    void this.resume?.remove();
  }

  private async refresh() {
    try {
      const s = await RideAlert.status();
      this.strict = STRICT_BRANDS.test(s.manufacturer || '');
      this.st.set(s);
    } catch {
      this.st.set(null);
    }
  }

  fullScreen() {
    void RideAlert.openFullScreenSettings();
  }
  battery() {
    void RideAlert.openBatterySettings();
  }
  appSettings() {
    void RideAlert.openAppSettings();
  }
}
