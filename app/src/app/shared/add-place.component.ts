import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonInput,
  IonSpinner,
  IonTextarea,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { checkmarkCircle, linkOutline, locateOutline, locationOutline, timeOutline } from 'ionicons/icons';
import { ApiService } from '../core/api.service';
import { I18nService, TranslatePipe, ZonePipe } from '../core/i18n.service';
import { LocationService } from '../core/location.service';
import { Landmark } from '../core/models';
import { UiService } from '../core/ui.service';

interface PlaceRequest {
  _id: string;
  name: string;
  zone?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  votes: number;
  reviewNote?: string;
  createdAt: string;
}

/** Pull "lat,lng" out of typed text or a Google Maps link (…@22.57,88.43… / ?q=22.57,88.43). */
export function parseLatLng(text: string): { lat: number; lng: number } | null {
  const m = String(text || '').match(/(-?\d{1,2}\.\d{3,})\s*[, ]\s*(-?\d{1,3}\.\d{3,})/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/**
 * "Add a new place": riders and drivers suggest a spot missing from the landmark list.
 * The admin approves it and then everyone can pick it. Shows the user's own requests too.
 */
@Component({
  selector: 'og-add-place',
  standalone: true,
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonInput, IonTextarea, IonIcon, IonSpinner, TranslatePipe, ZonePipe],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'place.title' | t }}</ion-title>
        <ion-buttons slot="end"><ion-button (click)="close()">{{ 'common.close' | t }}</ion-button></ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <div class="intro">
        <div class="pin"><ion-icon name="location-outline"></ion-icon></div>
        <p>{{ (fromDriver ? 'place.introDriver' : 'place.intro') | t }}</p>
      </div>

      <label class="f">
        <span>{{ 'place.name' | t }} *</span>
        <ion-input [(ngModel)]="name" maxlength="80" [placeholder]="'place.namePh' | t"></ion-input>
      </label>
      <label class="f">
        <span>{{ 'place.area' | t }}</span>
        <ion-input [(ngModel)]="zone" maxlength="60" [placeholder]="'place.areaPh' | t" list="og-zones"></ion-input>
      </label>

      <div class="f">
        <span>{{ 'place.where' | t }} *</span>
        <div class="loc" [class.ok]="coords()">
          @if (coords(); as c) {
            <ion-icon name="checkmark-circle"></ion-icon>
            <div>
              <b>{{ c.lat.toFixed(5) }}, {{ c.lng.toFixed(5) }}</b>
              <small>{{ (source() === 'gps' ? 'place.fromGps' : 'place.fromLink') | t }}@if (accuracy()) { • ±{{ accuracy() }} m }</small>
            </div>
          } @else {
            <small>{{ 'place.noLoc' | t }}</small>
          }
        </div>
        <ion-button expand="block" fill="outline" (click)="useGps()" [disabled]="locating()">
          @if (locating()) { <ion-spinner name="crescent"></ion-spinner> } @else {
            <ion-icon slot="start" name="locate-outline"></ion-icon>{{ 'place.useGps' | t }}
          }
        </ion-button>
        <div class="or">{{ 'place.or' | t }}</div>
        <ion-input
          class="link"
          [(ngModel)]="link"
          (ionInput)="parseLink()"
          [placeholder]="'place.linkPh' | t"
        ><ion-icon slot="start" name="link-outline"></ion-icon></ion-input>
      </div>

      <label class="f">
        <span>{{ 'place.note' | t }}</span>
        <ion-textarea [(ngModel)]="note" maxlength="200" rows="2" [placeholder]="'place.notePh' | t"></ion-textarea>
      </label>

      <ion-button expand="block" class="send" (click)="submit()" [disabled]="busy()">
        @if (busy()) { <ion-spinner name="crescent"></ion-spinner> } @else { {{ 'place.send' | t }} }
      </ion-button>

      @if (mine().length) {
        <h4>{{ 'place.mine' | t }}</h4>
        @for (r of mine(); track r._id) {
          <div class="req">
            <div>
              <b>{{ r.name }}</b>
              <small>{{ r.zone | zone }} • 👍 {{ r.votes }}</small>
              @if (r.reviewNote) { <small class="note">{{ r.reviewNote }}</small> }
            </div>
            <span class="st" [class]="r.status.toLowerCase()">{{ ('place.st.' + r.status) | t }}</span>
          </div>
        }
      }
      <datalist id="og-zones">
        @for (z of zones(); track z) { <option [value]="z"></option> }
      </datalist>
    </ion-content>
  `,
  styles: [
    `
      .intro { display: flex; gap: 12px; align-items: center; background: rgba(250, 204, 21, .08); border: 1px solid rgba(250, 204, 21, .3);
        border-radius: 16px; padding: 12px; margin-bottom: 14px; animation: og-rise .4s ease both; }
      .intro p { margin: 0; color: #e5e7eb; font-size: 14px; line-height: 1.4; }
      .pin { width: 44px; height: 44px; flex: none; border-radius: 50%; background: #facc15; color: #111827; display: grid; place-items: center;
        font-size: 24px; animation: og-drop 1.6s ease-in-out infinite; }
      .f { display: flex; flex-direction: column; gap: 6px; margin-bottom: 14px; }
      .f > span { font-size: 13px; font-weight: 700; color: #d1d5db; }
      ion-input, ion-textarea { --background: #111827; --padding-start: 12px; border: 1px solid #374151; border-radius: 12px; }
      .loc { display: flex; gap: 10px; align-items: center; padding: 12px; border-radius: 12px; background: #111827; border: 1px dashed #4b5563; color: #9ca3af; }
      .loc.ok { border-style: solid; border-color: #22c55e; color: #e5e7eb; }
      .loc ion-icon { color: #22c55e; font-size: 26px; }
      .loc div { display: flex; flex-direction: column; }
      .loc small { color: #9ca3af; }
      .or { text-align: center; color: #6b7280; font-size: 12px; }
      .send { margin-top: 6px; --border-radius: 14px; font-weight: 800; }
      h4 { margin: 22px 0 8px; color: #facc15; }
      .req { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 12px;
        background: #1f2937; margin-bottom: 8px; animation: og-rise .35s ease both; }
      .req div { display: flex; flex-direction: column; min-width: 0; }
      .req small { color: #9ca3af; }
      .req .note { color: #fca5a5; }
      .st { font-size: 11px; font-weight: 800; padding: 4px 8px; border-radius: 999px; background: #374151; white-space: nowrap; }
      .st.approved { background: rgba(34, 197, 94, .2); color: #4ade80; }
      .st.rejected { background: rgba(239, 68, 68, .2); color: #fca5a5; }
      .st.pending { background: rgba(250, 204, 21, .15); color: #facc15; }
    `,
  ],
})
export class AddPlaceComponent implements OnInit {
  private api = inject(ApiService);
  private modalCtrl = inject(ModalController);
  private location = inject(LocationService);
  private ui = inject(UiService);
  private i18n = inject(I18nService);

  @Input() initialName = '';
  @Input() initialLat?: number;
  @Input() initialLng?: number;
  @Input() fromDriver = false;
  @Input() autoGps = false;

  name = '';
  zone = '';
  note = '';
  link = '';
  coords = signal<{ lat: number; lng: number } | null>(null);
  accuracy = signal<number | null>(null);
  source = signal<'gps' | 'link'>('gps');
  locating = signal(false);
  busy = signal(false);
  mine = signal<PlaceRequest[]>([]);
  zones = signal<string[]>([]);

  constructor() {
    addIcons({ locateOutline, locationOutline, linkOutline, checkmarkCircle, timeOutline });
  }

  ngOnInit() {
    this.name = this.initialName || '';
    if (this.initialLat != null && this.initialLng != null) this.coords.set({ lat: this.initialLat, lng: this.initialLng });
    else if (this.autoGps) void this.useGps();
    void this.loadMine();
    this.api.get<{ zones: string[] }>('/api/landmarks/zones').then((r) => this.zones.set(r.zones)).catch(() => undefined);
  }

  async loadMine() {
    try {
      this.mine.set((await this.api.get<{ items: PlaceRequest[] }>('/api/places/requests/mine')).items);
    } catch {
      /* ignore */
    }
  }

  async useGps() {
    this.locating.set(true);
    try {
      const pos = await this.location.current();
      if (!pos) return void this.ui.toast(this.i18n.t('home.gpsOff'), 'warning');
      this.coords.set({ lat: pos.lat, lng: pos.lng });
      this.accuracy.set(pos.accuracy ? Math.round(pos.accuracy) : null);
      this.source.set('gps');
    } finally {
      this.locating.set(false);
    }
  }

  parseLink() {
    const c = parseLatLng(this.link);
    if (c) {
      this.coords.set(c);
      this.accuracy.set(null);
      this.source.set('link');
    }
  }

  async submit() {
    const c = this.coords();
    if (this.name.trim().length < 3) return this.ui.toast(this.i18n.t('place.errName'), 'warning');
    if (!c) return this.ui.toast(this.i18n.t('place.errLoc'), 'warning');
    this.busy.set(true);
    try {
      const res = await this.api.post<{ status: 'CREATED' | 'MERGED' | 'EXISTS'; landmark?: Landmark }>('/api/places/requests', {
        name: this.name.trim(),
        zone: this.zone.trim(),
        note: this.note.trim(),
        lat: c.lat,
        lng: c.lng,
      });
      if (res.status === 'EXISTS' && res.landmark) {
        await this.ui.toast(this.i18n.t('place.exists', { name: this.i18n.lm(res.landmark) }), 'success', 3500);
        return void this.modalCtrl.dismiss({ landmark: res.landmark }, 'exists');
      }
      await this.ui.toast(this.i18n.t(res.status === 'MERGED' ? 'place.merged' : 'place.sent'), 'success', 3500);
      await this.modalCtrl.dismiss({ status: res.status }, 'sent');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  close() {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
