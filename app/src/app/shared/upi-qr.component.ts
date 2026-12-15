import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonButton, IonContent, IonIcon, IonInput, ModalController, ToastController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { cashOutline, closeOutline, copyOutline, qrCodeOutline, walletOutline } from 'ionicons/icons';
import QRCode from 'qrcode';
import { I18nService, TranslatePipe } from '../core/i18n.service';
import { UPI_ID_RE, upiLink } from '../core/util';
import { KNOWN_UPI_APPS, UpiResult, installedUpiApps, payWithUpi, upiRef } from '../core/upi-pay';

/** Copy text even where navigator.clipboard is unavailable (plain-http WebView). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

/**
 * UPI payment sheet.
 *  - mode 'pay'     : this phone pays (rider after a trip, driver recharging). "Open UPI app" + QR + copy ID.
 *  - mode 'collect' : this phone shows the QR for someone else to scan (driver collecting the fare).
 *  - cashFirst      : cash ride: show "pay in cash" first, UPI on request.
 *  - askUtr         : collect the UPI transaction ID after paying (pass recharge). Dismiss data: { done, utr }.
 */
@Component({
  selector: 'og-upi-qr',
  standalone: true,
  imports: [FormsModule, IonContent, IonButton, IonIcon, IonInput, TranslatePipe],
  template: `
    <ion-content class="ion-padding">
      <div class="wrap">
        <button class="close" (click)="close()" aria-label="Close"><ion-icon name="close-outline"></ion-icon></button>
        <div class="title">{{ title || ('upi.title' | t) }}</div>
        <div class="amount">₹{{ amount }}</div>

        @if (cashFirst && !showUpi()) {
          <div class="cash">
            <ion-icon name="cash-outline"></ion-icon>
            <b>{{ 'upi.cashTitle' | t: { amount: amount } }}</b>
            <small>{{ payeeName }}</small>
          </div>
          @if (valid) {
            <ion-button expand="block" fill="outline" (click)="showUpi.set(true)">
              <ion-icon slot="start" name="qr-code-outline"></ion-icon>{{ 'upi.payUpiInstead' | t }}
            </ion-button>
          }
        } @else if (!valid) {
          <p class="warn">{{ (upiId ? 'upi.invalid' : askUtr ? 'upi.notSet' : 'upi.noUpi') | t }}</p>
        } @else {
          <div class="sub">{{ 'upi.payTo' | t }} <b>{{ payeeName }}</b></div>

          @if (mode === 'pay') {
            <div class="apps">
              @for (a of apps(); track a.packageName) {
                <button class="app" [style.--c]="a.color" [disabled]="busy()" (click)="pay(a.packageName)">
                  <span class="dot">{{ a.short[0] }}</span>{{ a.short }}
                </button>
              }
            </div>
            <ion-button expand="block" class="pay" [disabled]="busy()" (click)="pay()">
              <ion-icon slot="start" name="wallet-outline"></ion-icon>{{ (apps().length ? 'upi.otherApp' : 'upi.openApp') | t }}
            </ion-button>
            @if (result(); as r) {
              <div class="res" [class.ok]="r.status === 'SUCCESS'" [class.bad]="r.status === 'FAILURE'">
                {{ ('upi.res.' + resKey(r)) | t }}
              </div>
            }
          }

          <div class="qr">
            @if (qr()) {
              <img [src]="qr()" alt="UPI QR code" />
            }
          </div>
          <div class="hint">{{ (mode === 'collect' ? 'upi.scanHint' : 'upi.scanSelf') | t }}</div>

          <button class="upi-id" (click)="copy()">
            <span>{{ upiId }}</span><ion-icon name="copy-outline"></ion-icon>
          </button>
          @if (mode === 'pay') {
            <p class="tip">{{ 'upi.tip' | t }}</p>
          }

          @if (askUtr) {
            <label class="utr">
              <span>{{ 'upi.utrLabel' | t }}</span>
              <ion-input
                name="utr"
                [(ngModel)]="utr"
                inputmode="numeric"
                maxlength="30"
                placeholder="4123 5678 9012"
                autocapitalize="characters"
              ></ion-input>
              <small>{{ 'upi.utrHint' | t }}</small>
            </label>
          }
        }

        @if (askUtr && valid) {
          <ion-button expand="block" (click)="submitUtr()">{{ 'upi.submitUtr' | t }}</ion-button>
        } @else {
          <ion-button
            expand="block"
            [fill]="cashFirst && !showUpi() ? 'solid' : 'outline'"
            [color]="cashFirst && !showUpi() ? 'primary' : 'light'"
            (click)="close(true)"
          >
            {{ doneText || ('upi.done' | t) }}
          </ion-button>
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .wrap { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 24px 4px 16px; position: relative; }
      .close { position: absolute; right: 0; top: 0; background: none; color: #9ca3af; font-size: 28px; }
      .title { font-size: 18px; font-weight: 800; color: #fff; text-align: center; padding: 0 30px; }
      .amount { font-size: 56px; font-weight: 900; color: #facc15; line-height: 1; }
      .sub { color: #9ca3af; text-align: center; }
      .cash { display: flex; flex-direction: column; align-items: center; gap: 6px; width: 100%; padding: 20px; border-radius: 18px;
        background: rgba(34, 197, 94, 0.1); border: 1px solid rgba(34, 197, 94, 0.35); color: #fff; text-align: center; }
      .cash ion-icon { font-size: 40px; color: #4ade80; }
      .cash b { font-size: 18px; }
      .cash small { color: #9ca3af; }
      .pay { --border-radius: 14px; font-weight: 800; }
      .apps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; width: 100%; }
      .app { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 4px; border-radius: 14px;
        background: #111827; border: 1px solid #374151; color: #fff; font-weight: 700; font-size: 13px;
        transition: transform .15s ease, border-color .15s ease; animation: pop .35s ease both; }
      .app:active { transform: scale(.94); border-color: var(--c); }
      .app .dot { width: 34px; height: 34px; border-radius: 50%; display: grid; place-items: center; background: var(--c);
        color: #fff; font-weight: 900; font-size: 16px; box-shadow: 0 4px 14px color-mix(in srgb, var(--c) 50%, transparent); }
      .app:disabled { opacity: .5; }
      @keyframes pop { from { opacity: 0; transform: translateY(6px) scale(.96); } }
      .res { width: 100%; text-align: center; padding: 10px; border-radius: 12px; background: #1f2937; color: #e5e7eb; font-weight: 700; font-size: 14px; }
      .res.ok { background: rgba(34,197,94,.15); color: #4ade80; }
      .res.bad { background: rgba(239,68,68,.15); color: #fca5a5; }
      .qr { background: #fff; padding: 12px; border-radius: 18px; margin-top: 4px; }
      .qr img { width: 220px; height: 220px; display: block; }
      .hint { color: #9ca3af; font-size: 13px; text-align: center; }
      .upi-id { display: flex; gap: 8px; align-items: center; background: #1f2937; color: #fff; font-weight: 700;
        padding: 10px 14px; border-radius: 12px; border: 1px dashed #4b5563; font-size: 15px; max-width: 100%; }
      .upi-id span { overflow: hidden; text-overflow: ellipsis; }
      .upi-id ion-icon { color: #facc15; flex: none; }
      .tip { color: #9ca3af; font-size: 12px; text-align: center; margin: 0; line-height: 1.4; }
      .warn { color: #fca5a5; text-align: center; font-weight: 600; }
      .utr { width: 100%; display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
      .utr span { font-size: 13px; font-weight: 700; color: #d1d5db; }
      .utr ion-input { --background: #111827; --padding-start: 12px; border: 1px solid #374151; border-radius: 12px; font-size: 18px; letter-spacing: 1px; }
      .utr small { color: #9ca3af; font-size: 12px; line-height: 1.4; }
      ion-button { width: 100%; }
    `,
  ],
})
export class UpiQrComponent implements OnInit {
  private modalCtrl = inject(ModalController);
  private toasts = inject(ToastController);
  private i18n = inject(I18nService);

  // Plain @Input()s: ModalController.componentProps assigns these directly.
  @Input() upiId = '';
  @Input() payeeName = '';
  @Input() amount = 0;
  @Input() note = 'OfferGari ride';
  @Input() title = '';
  @Input() doneText = '';
  @Input() mode: 'pay' | 'collect' = 'pay';
  @Input() cashFirst = false;
  @Input() askUtr = false;

  qr = signal('');
  apps = signal<typeof KNOWN_UPI_APPS>([]);
  busy = signal(false);
  result = signal<UpiResult | null>(null);
  showUpi = signal(false);
  utr = '';
  valid = false;

  constructor() {
    addIcons({ closeOutline, copyOutline, walletOutline, cashOutline, qrCodeOutline });
  }

  async ngOnInit() {
    this.upiId = (this.upiId || '').trim();
    this.valid = UPI_ID_RE.test(this.upiId);
    if (!this.valid) return;
    void this.loadApps();
    this.qr.set(await QRCode.toDataURL(this.link(), { width: 460, margin: 1, color: { dark: '#111827', light: '#ffffff' } }));
  }

  private link() {
    return upiLink(this.upiId, this.payeeName, this.amount, this.note);
  }

  private async loadApps() {
    const installed = await installedUpiApps();
    if (installed === null) return; // web: one generic button
    const have = new Set(installed.map((a) => a.packageName));
    this.apps.set(KNOWN_UPI_APPS.filter((a) => have.has(a.packageName)).slice(0, 3));
  }

  resKey(r: UpiResult) {
    if (r.status === 'SUCCESS') return 'success';
    if (r.status === 'FAILURE') return 'failed';
    if (r.status === 'SUBMITTED' || r.status === 'PENDING') return 'pending';
    if (r.status === 'OPENED') return 'opened';
    return 'notDone';
  }

  /** Opens the UPI app; on Android it returns here by itself after paying / pressing back. */
  async pay(packageName?: string) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const r = await payWithUpi(this.link(), packageName);
      if (r.status === 'NO_APP' || r.status === 'ERROR') {
        this.result.set(null);
        return this.toast(this.i18n.t('upi.noApp'), 'warning');
      }
      this.result.set(r);
      const ref = upiRef(r);
      if (ref && this.askUtr) this.utr = ref;
      if (r.status === 'SUCCESS') {
        await this.toast(this.i18n.t('upi.res.success'), 'success');
        if (!this.askUtr) setTimeout(() => this.close(true), 900);
      }
    } finally {
      this.busy.set(false);
    }
  }

  async copy() {
    const ok = await copyText(this.upiId);
    await this.toast(ok ? this.i18n.t('upi.copied') : this.upiId, ok ? 'success' : 'dark');
  }

  async submitUtr() {
    const ref = this.utr.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9]{6,30}$/.test(ref)) return this.toast(this.i18n.t('upi.errUtr'), 'warning');
    await this.modalCtrl.dismiss({ done: true, utr: ref }, 'done');
  }

  close(done = false) {
    void this.modalCtrl.dismiss({ done }, done ? 'done' : 'cancel');
  }

  private async toast(message: string, color: string) {
    const t = await this.toasts.create({ message, color, duration: 2500, position: 'top' });
    await t.present();
  }
}
