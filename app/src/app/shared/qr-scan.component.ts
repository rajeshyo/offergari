import { Component, ElementRef, OnDestroy, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonContent, IonIcon, IonSpinner, ModalController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline } from 'ionicons/icons';
import { ApiService } from '../core/api.service';
import { I18nService, TranslatePipe } from '../core/i18n.service';
import { UiService } from '../core/ui.service';

export interface FavDriver {
  _id: string;
  name: string;
  vehicleType: string;
  vehicleNumber: string;
  rating: number;
  code: string;
}

/**
 * Rider: scan a driver's QR (camera + the phone's built-in barcode detector) or type the code.
 * Saves the driver as the rider's favourite: their next bookings go to that driver first.
 * Dismisses with the saved driver.
 */
@Component({
  selector: 'og-qr-scan',
  standalone: true,
  imports: [IonContent, IonIcon, IonSpinner, FormsModule, TranslatePipe],
  template: `
    <ion-content>
      <div class="wrap">
        <div class="top">
          <b>{{ 'fav.title' | t }}</b>
          <button class="x" (click)="close()" aria-label="Close"><ion-icon name="close-outline"></ion-icon></button>
        </div>
        @if (camera()) {
          <div class="cam">
            <video #video playsinline muted autoplay></video>
            <div class="frame"></div>
          </div>
          <p class="hint">{{ 'fav.point' | t }}</p>
        } @else {
          <p class="hint warn" data-test="no-camera">📷 {{ 'fav.noCamera' | t }}</p>
        }
        <label class="field">
          <span>{{ 'fav.typeCode' | t }}</span>
          <input name="code" [ngModel]="code()" (ngModelChange)="code.set($event)" maxlength="80" autocapitalize="characters" placeholder="ABC123" data-test="fav-code" />
        </label>
        <button class="go" (click)="save(code())" [disabled]="busy() || code().trim().length < 4" data-test="fav-save">
          @if (busy()) { <ion-spinner name="crescent"></ion-spinner> } @else { ⭐ {{ 'fav.save' | t }} }
        </button>
      </div>
    </ion-content>
  `,
  styles: [
    `
      .wrap { padding: 14px 16px 28px; display: flex; flex-direction: column; gap: 12px; }
      .top { display: flex; justify-content: space-between; align-items: center; font-size: 17px; }
      .x { background: #1f2937; border: 0; color: #fff; border-radius: 50%; width: 40px; height: 40px; font-size: 22px; display: grid; place-items: center; }
      .cam { position: relative; border-radius: 18px; overflow: hidden; background: #000; aspect-ratio: 1; }
      video { width: 100%; height: 100%; object-fit: cover; }
      .frame { position: absolute; inset: 18%; border: 3px solid #facc15; border-radius: 16px; box-shadow: 0 0 0 999px rgba(0, 0, 0, 0.35); }
      .hint { margin: 0; text-align: center; color: #cbd5e1; font-size: 13.5px; }
      .hint.warn { color: #fde68a; }
      .field { display: grid; gap: 4px; font-size: 13px; color: #9ca3af; }
      .field input { background: #111827; border: 1px solid #374151; border-radius: 12px; padding: 12px; color: #fff; font-size: 18px; letter-spacing: 0.12em; text-transform: uppercase; }
      .go { background: #facc15; color: #111827; border: 0; border-radius: 14px; padding: 14px; font-weight: 900; font-size: 16px; }
      .go:disabled { opacity: 0.55; }
    `,
  ],
})
export class QrScanComponent implements OnInit, OnDestroy {
  private modal = inject(ModalController);
  private api = inject(ApiService);
  private ui = inject(UiService);
  i18n = inject(I18nService);

  video = viewChild<ElementRef<HTMLVideoElement>>('video');
  camera = signal(false);
  code = signal('');
  busy = signal(false);
  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private done = false;

  constructor() {
    addIcons({ closeOutline });
  }

  async ngOnInit() {
    const Detector = (window as any).BarcodeDetector;
    if (!Detector || !navigator.mediaDevices?.getUserMedia) return;
    try {
      const formats: string[] = await Detector.getSupportedFormats?.().catch(() => []) ?? [];
      if (formats.length && !formats.includes('qr_code')) return;
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      this.camera.set(true);
      await new Promise((r) => setTimeout(r, 50));
      const v = this.video()?.nativeElement;
      if (!v) return;
      v.srcObject = this.stream;
      await v.play().catch(() => undefined);
      const detector = new Detector({ formats: ['qr_code'] });
      this.timer = setInterval(async () => {
        if (this.busy() || this.done || v.readyState < 2) return;
        try {
          const found = await detector.detect(v);
          const raw = found?.[0]?.rawValue;
          if (raw) void this.save(raw);
        } catch {
          /* keep scanning */
        }
      }, 400);
    } catch {
      this.camera.set(false);
      this.stopCamera();
    }
  }

  ngOnDestroy() {
    this.stopCamera();
  }

  private stopCamera() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  async save(raw: string) {
    if (this.busy() || this.done) return;
    this.busy.set(true);
    try {
      const { driver } = await this.api.put<{ driver: FavDriver }>('/api/riders/favorite-driver', { code: raw.trim() });
      this.done = true;
      this.stopCamera();
      await this.ui.toast(this.i18n.t('fav.saved', { name: driver.name }), 'success', 4000);
      await this.modal.dismiss(driver, 'saved');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  close() {
    this.stopCamera();
    void this.modal.dismiss(null, 'cancel');
  }
}
