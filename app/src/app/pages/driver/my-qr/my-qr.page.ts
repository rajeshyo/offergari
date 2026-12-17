import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Share } from '@capacitor/share';
import { IonContent, IonHeader, IonIcon, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';
import QRCode from 'qrcode';
import { ApiService } from '../../../core/api.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { UiService } from '../../../core/ui.service';

/** Driver menu -> My QR for passengers: code + booking link; passengers who scan it get this driver first. */
@Component({
  selector: 'app-my-qr',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonSpinner, TranslatePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>📇 {{ 'qr.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (img(); as src) {
          <div class="card">
            <img [src]="src" alt="QR" class="qr" data-test="driver-qr" />
            <small>{{ 'qr.code' | t }}</small>
            <div class="code" data-test="driver-code">{{ code() }}</div>
            <small class="link">{{ link() }}</small>
          </div>
          @if (regulars()) {
            <p class="reg" data-test="regulars">⭐ {{ 'qr.regulars' | t: { n: regulars() } }}</p>
          }
          <button class="go" (click)="share()" data-test="qr-share">📤 {{ 'qr.share' | t }}</button>
          <p class="how">{{ 'qr.how' | t: { sec: firstSec() } }}</p>
          <p class="say">💬 {{ 'qr.say' | t }}</p>
        } @else {
          <div class="center"><ion-spinner></ion-spinner></div>
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .page { padding: 8px 16px 32px; display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; color: #111827; border-radius: 20px; padding: 18px; display: flex; flex-direction: column; align-items: center; gap: 4px; }
      .qr { width: 240px; height: 240px; image-rendering: pixelated; }
      .card small { color: #6b7280; }
      .code { font-size: 30px; font-weight: 900; letter-spacing: 0.18em; }
      .link { font-size: 12px; word-break: break-all; text-align: center; }
      .reg { margin: 0; text-align: center; color: #bbf7d0; font-weight: 800; }
      .go { background: #facc15; color: #111827; border: 0; border-radius: 14px; padding: 14px; font-weight: 900; font-size: 16px; }
      .how { margin: 0; color: #cbd5e1; font-size: 13.5px; line-height: 1.45; }
      .say { margin: 0; color: #fde68a; font-size: 14px; font-weight: 700; line-height: 1.4; }
      .center { display: flex; justify-content: center; padding-top: 60px; }
    `,
  ],
})
export class MyQrPage implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private router = inject(Router);
  i18n = inject(I18nService);

  code = signal('');
  link = signal('');
  img = signal('');
  regulars = signal(0);
  firstSec = signal(10);

  constructor() {
    addIcons({ arrowBackOutline });
  }

  async ngOnInit() {
    try {
      const r = await this.api.get<{ code: string; link: string; regulars: number; firstSec: number }>('/api/drivers/my-qr');
      this.code.set(r.code);
      this.link.set(r.link);
      this.regulars.set(r.regulars);
      this.firstSec.set(r.firstSec);
      this.img.set(await QRCode.toDataURL(r.link, { width: 480, margin: 1, errorCorrectionLevel: 'M' }));
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async share() {
    const text = this.i18n.t('qr.shareText', { link: this.link() });
    try {
      await Share.share({ title: 'OfferGari', text, url: this.link(), dialogTitle: this.i18n.t('qr.share') });
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        await this.ui.toast(this.i18n.t('qr.copied'), 'success');
      } catch {
        /* ignore */
      }
    }
  }

  back() {
    void this.router.navigateByUrl('/driver', { replaceUrl: true });
  }
}
