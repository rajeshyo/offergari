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
const BG_DISMISS_KEY = 'og_bg_hint_dismissed';

/**
 * Driver dashboard card: makes sure ride requests can ring full screen on the lock screen
 * when OfferGari is closed. Big card only while notifications are off; once allowed it hides
 * (re-checked every time the app comes back to the front, so it reappears if they are turned off).
 * The background (battery) setting then shows as a small strip the driver can close.
 * Nothing is shown on the website.
 */
@Component({
  selector: 'og-alert-setup',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    @if (st(); as s) {
      @if (!s.notifications) {
        <!-- Big card only while notifications are OFF (comes back if the driver turns them off again) -->
        <div class="card">
          <b>🔔 {{ 'alertSetup.title' | t }}</b>
          <small>{{ 'alertSetup.body' | t }}</small>
          <button (click)="appSettings()">{{ 'alertSetup.notifications' | t }}</button>
          @if (!s.batteryUnrestricted) {
            <button (click)="battery()">{{ 'alertSetup.battery' | t }}</button>
          }
          @if (strict) {
            <button class="ghost" (click)="appSettings()">{{ 'alertSetup.lockScreen' | t }}</button>
          }
        </div>
      } @else if (!s.batteryUnrestricted && !bgDismissed()) {
        <!-- Notifications on: background setting is only a small, dismissable strip -->
        <div class="strip">
          <span>⚡ {{ 'alertSetup.bgHint' | t }}</span>
          <button class="mini" (click)="battery()">{{ 'alertSetup.allow' | t }}</button>
          <button class="x" (click)="dismissBg()" aria-label="Close">✕</button>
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
      .strip { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 12px;
        background: rgba(250, 204, 21, 0.08); border: 1px solid rgba(250, 204, 21, 0.3); }
      .strip span { flex: 1; color: #e5e7eb; font-size: 12px; line-height: 1.3; }
      button.mini { padding: 6px 12px; font-size: 12.5px; border-radius: 10px; }
      button.x { background: transparent; color: #9ca3af; padding: 4px 6px; font-size: 14px; }
    `,
  ],
})
export class AlertSetupComponent implements OnInit, OnDestroy {
  readonly st = signal<RideAlertStatus | null>(null);
  /** Driver closed the background strip on this phone (some brands never report it as allowed). */
  readonly bgDismissed = signal(localStorage.getItem(BG_DISMISS_KEY) === '1');
  strict = false;

  dismissBg() {
    localStorage.setItem(BG_DISMISS_KEY, '1');
    this.bgDismissed.set(true);
  }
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

  battery() {
    void RideAlert.openBatterySettings();
  }
  appSettings() {
    void RideAlert.openAppSettings();
  }
}
