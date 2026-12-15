import { Component, computed, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { IonIcon } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { downloadOutline, logoAndroid, refreshOutline } from 'ionicons/icons';
import { AppUpdateService, apkDownloadUrl } from '../core/app-update.service';
import { TranslatePipe } from '../core/i18n.service';

/**
 * "Download Android app" button for the website. Always links to the newest APK the admin
 * uploaded. Hidden inside the Android app itself and while no APK has been uploaded.
 */
@Component({
  selector: 'og-app-download',
  standalone: true,
  imports: [IonIcon, TranslatePipe],
  template: `
    @if (updates.updateAvailable()) {
      <button type="button" class="dl upd" (click)="updates.install(rel())" data-test="update-card">
        <span class="bot"><ion-icon name="refresh-outline"></ion-icon></span>
        <span class="txt">
          <b>{{ 'update.title' | t }}</b>
          <small>{{ 'update.cardSub' | t: { v: rel()!.versionName } }}</small>
        </span>
        <span class="go">{{ 'update.now' | t }}</span>
      </button>
    }
    @if (show()) {
      <a class="dl" [href]="url" download rel="noopener">
        <span class="bot"><ion-icon name="logo-android"></ion-icon></span>
        <span class="txt">
          <b>{{ 'download.android' | t }}</b>
          <small>{{ 'download.sub' | t: { v: rel()!.versionName, size: size() } }}</small>
        </span>
        <ion-icon class="arrow" name="download-outline"></ion-icon>
      </a>
    }
  `,
  styles: [
    `
      :host { display: block; }
      .dl {
        display: flex; align-items: center; gap: 12px; text-decoration: none;
        background: linear-gradient(135deg, #0f5132, #14532d); border: 1px solid #22c55e66;
        color: #ecfdf5; border-radius: 16px; padding: 10px 14px; box-shadow: 0 6px 18px #0006;
      }
      .dl:active { transform: scale(0.98); }
      .bot { width: 42px; height: 42px; border-radius: 12px; background: #3ddc84; display: grid; place-items: center; flex: none; }
      .bot ion-icon { font-size: 28px; color: #0b3d20; }
      .txt { display: flex; flex-direction: column; flex: 1; min-width: 0; }
      .txt b { font-size: 15px; }
      .txt small { font-size: 12px; color: #a7f3d0; }
      .arrow { font-size: 22px; color: #3ddc84; }
      button.dl { width: 100%; font: inherit; text-align: left; cursor: pointer; }
      .dl.upd { background: linear-gradient(135deg, #7c2d12, #9a3412); border-color: #fb923c88; color: #fff7ed;
        animation: updPulse 2s ease-in-out infinite; }
      .dl.upd .bot { background: #fb923c; }
      .dl.upd .bot ion-icon { color: #431407; }
      .dl.upd .txt small { color: #fed7aa; }
      .go { flex: none; background: #facc15; color: #111827; font-weight: 800; font-size: 13px; border-radius: 10px; padding: 7px 10px; }
      @keyframes updPulse { 0%, 100% { box-shadow: 0 6px 18px #0006; } 50% { box-shadow: 0 0 0 3px #fb923c55, 0 6px 18px #0006; } }
    `,
  ],
})
export class AppDownloadComponent {
  readonly updates = inject(AppUpdateService);
  readonly url = apkDownloadUrl();
  readonly rel = this.updates.latest;
  readonly show = computed(() => !Capacitor.isNativePlatform() && !!this.rel());
  readonly size = computed(() => {
    const b = this.rel()?.size || 0;
    return b ? `${(b / 1048576).toFixed(1)} MB` : 'APK';
  });

  constructor() {
    addIcons({ logoAndroid, downloadOutline, refreshOutline });
    if (!Capacitor.isNativePlatform() && !this.rel()) void this.updates.fetchLatest();
  }
}
