import { AfterViewInit, Component, ElementRef, Input, OnDestroy, OnInit, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  ActionSheetController,
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, locateOutline } from 'ionicons/icons';
import type * as Maplibre from 'maplibre-gl';
import { ApiService } from '../core/api.service';
import { I18nService, TranslatePipe, ZonePipe } from '../core/i18n.service';
import { LandmarkSearchService } from '../core/landmark-search.service';
import { LocationService } from '../core/location.service';
import { KOLKATA, MAP_STYLE, highlight, loadMaplibre, mapsSupported, pinFrom, placeIcon } from '../core/map-loader';
import { Landmark } from '../core/models';
import { PlacesStore, SavedKind } from '../core/places.store';
import { UiService } from '../core/ui.service';
import { metresBetween } from '../core/util';

const AT_PLACE_M = 40; // same rule as the server: closer than 40 m = that place
/** A map point outside our place list (outstation). */
const outPlace = (p: { lat: number; lng: number }, name: string, area: string): Landmark =>
  ({ _id: `out:${p.lat.toFixed(5)},${p.lng.toFixed(5)}`, name, zone: area || 'Outstation', lat: p.lat, lng: p.lng, pin: true }) as Landmark;
const AREA_KM = 3; // pins further than 3 km from any saved place are outside the service area

/**
 * Full-screen pickup / drop chooser: free OpenStreetMap map with a fixed centre pin
 * (drag the map to move it) + search over OfferGari's own places + recent and saved places.
 * Returns a Landmark: a saved place, or an exact pin { pin: true, lat, lng, name: "Near …" }.
 * If the map cannot load (old phone / no internet for tiles) it works as a plain list.
 */
@Component({
  selector: 'og-map-picker',
  standalone: true,
  imports: [FormsModule, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonSearchbar, IonIcon, IonSpinner, TranslatePipe, ZonePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-button (click)="close()" aria-label="Back"><ion-icon slot="icon-only" name="arrow-back-outline"></ion-icon></ion-button>
        </ion-buttons>
        <ion-title>{{ (mode === 'pickup' ? 'map.pickupTitle' : outstation ? 'out.dropTitle' : 'map.dropTitle') | t }}</ion-title>
      </ion-toolbar>
      <ion-toolbar class="sb">
        <ion-searchbar
          #sb
          [placeholder]="(outstation ? 'out.search' : 'map.search') | t"
          [debounce]="300"
          [(ngModel)]="query"
          (ionInput)="search()"
          (ionFocus)="listOpen.set(true)"
          (ionClear)="results.set([])"
        ></ion-searchbar>
      </ion-toolbar>
    </ion-header>
    <ion-content [scrollY]="false">
      <div class="wrap">
        <div #mapEl class="map" [class.gone]="mapFailed()"></div>
        @if (!mapFailed()) {
          <div class="pin" [class.lift]="moving()">
            <span class="tip">{{ (mode === 'pickup' ? 'map.pickupHere' : 'map.dropHere') | t }}</span>
            <svg viewBox="0 0 38 50" width="38" height="50" aria-hidden="true">
              <path d="M19 2C9.6 2 2 9.6 2 19c0 12.5 17 29 17 29s17-16.5 17-29C36 9.6 28.4 2 19 2z" [attr.fill]="mode === 'pickup' ? '#16a34a' : '#dc2626'" stroke="#fff" stroke-width="3" />
              <circle cx="19" cy="19" r="6.5" fill="#fff" />
            </svg>
            <i class="shadow"></i>
          </div>
          <span class="hint">{{ 'map.dragHint' | t }}</span>
          <button class="gps" (click)="toGps()" aria-label="My location">
            @if (locating()) { <ion-spinner name="crescent"></ion-spinner> } @else { <ion-icon name="locate-outline"></ion-icon> }
          </button>
          @if (!mapReady()) { <div class="loading"><ion-spinner name="crescent"></ion-spinner></div> }
        } @else {
          <p class="fail">🗺️ {{ 'map.unavailable' | t }}</p>
        }

        @if (listOpen() || mapFailed()) {
          <div class="list" [class.full]="mapFailed()">
            @if (!query.trim()) {
              @if (mode === 'pickup') {
                <button class="row" (click)="toGps()"><span class="ic">📍</span><div><b>{{ 'map.useGps' | t }}</b></div></button>
              }
              <div class="sec">{{ 'map.saved' | t }}</div>
              @for (k of kinds; track k) {
                <button class="row" (click)="useSaved(k)">
                  <span class="ic">{{ k === 'home' ? '🏠' : '💼' }}</span>
                  <div>
                    <b>{{ ('map.' + k) | t }}</b>
                    @if (places.saved()[k]; as s) { <small>{{ i18n.lm(s) }}</small> } @else { <small class="y">{{ 'map.setOnMap' | t }}</small> }
                  </div>
                </button>
              }
              @if (recent().length) {
                <div class="sec">{{ 'map.recent' | t }}</div>
                @for (r of recent(); track r._id + r.lat) {
                  <button class="row" (click)="pick(r)">
                    <span class="ic">🕘</span>
                    <div><b>{{ i18n.lm(r) }}</b><small>{{ r.zone | zone }}</small></div>
                    <span class="km">{{ km(r) }}</span>
                  </button>
                }
              }
            } @else {
              @if (searching() && !results().length) { <div class="center"><ion-spinner name="dots"></ion-spinner></div> }
              @for (l of results(); track l._id) {
                <button class="row" (click)="pick(l)">
                  <span class="ic">{{ icon(l) }}</span>
                  <div>
                    <b>@for (part of hl(l); track $index) {<span [class.m]="part.b">{{ part.t }}</span>}</b>
                    <small>{{ l.zone | zone }}</small>
                  </div>
                  <span class="km">{{ km(l) }}</span>
                </button>
              }
              @if (!searching() && !results().length) { <p class="none">{{ 'map.noResults' | t }}</p> }
            }
            @if (!mapFailed()) {
              <button class="row onmap" (click)="chooseOnMap()">
                <span class="ic">🗺️</span>
                <div><b>{{ 'map.onMap' | t }}</b><small>{{ 'map.onMapSub' | t }}</small></div>
              </button>
            }
          </div>
        }

        @if (!listOpen() && !mapFailed()) {
          <div class="sheet">
            <small class="cap">{{ (mode === 'pickup' ? 'home.pickup' : 'home.drop') | t }}</small>
            @if (resolving()) {
              <b class="name muted">{{ 'map.finding' | t }}</b>
            } @else if (outside()) {
              <b class="name warn">⚠️ {{ 'map.outside' | t }}</b>
            } @else if (spot(); as s) {
              <b class="name">{{ i18n.lm(s) }}</b>
              <small class="sub">{{ s.zone | zone }} • {{ s.lat.toFixed(5) }}, {{ s.lng.toFixed(5) }}</small>
            }
            <div class="actions">
              <button class="save" (click)="saveAs()" [disabled]="!spot() || resolving() || outside()">☆ {{ 'map.save' | t }}</button>
              <ion-button expand="block" class="ok" (click)="confirm()" [disabled]="!spot() || resolving() || outside() || moving()">
                {{ (mode === 'pickup' ? 'map.confirmPickup' : 'map.confirmDrop') | t }}
              </ion-button>
            </div>
          </div>
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .sb { --padding-top: 0; }
      .wrap { position: relative; height: 100%; overflow: hidden; }
      .map { position: absolute; inset: 0; }
      .map.gone { display: none; }
      .pin { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -100%); display: flex; flex-direction: column;
        align-items: center; pointer-events: none; transition: transform 0.15s; z-index: 2; }
      .pin.lift { transform: translate(-50%, calc(-100% - 10px)); }
      .tip { background: #111827; color: #fff; font-size: 12px; font-weight: 800; padding: 4px 10px; border-radius: 10px; margin-bottom: 4px; white-space: nowrap; }
      .shadow { width: 14px; height: 5px; border-radius: 50%; background: rgba(0, 0, 0, 0.35); margin-top: -2px; }
      .hint { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); background: rgba(17, 24, 39, 0.85); color: #fff;
        font-size: 12px; padding: 5px 12px; border-radius: 12px; white-space: nowrap; pointer-events: none; z-index: 2; }
      .gps { position: absolute; right: 12px; bottom: 190px; width: 44px; height: 44px; border-radius: 50%; background: #fff; color: #2563eb;
        border: 0; display: grid; place-items: center; font-size: 22px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3); z-index: 2; }
      .loading { position: absolute; inset: 0; display: grid; place-items: center; background: #1f2937; z-index: 1; }
      .fail { color: #9ca3af; text-align: center; padding: 10px 16px 0; margin: 0; }
      .list { position: absolute; left: 0; right: 0; top: 0; max-height: 70%; overflow-y: auto; background: #111827; z-index: 3;
        border-bottom: 1px solid #374151; box-shadow: 0 10px 24px rgba(0, 0, 0, 0.4); }
      .list.full { position: relative; max-height: none; height: calc(100% - 40px); box-shadow: none; }
      .sec { color: #facc15; font-size: 11px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; padding: 12px 16px 4px; }
      .row { display: flex; align-items: center; gap: 12px; width: 100%; padding: 10px 16px; background: none; border: 0;
        border-bottom: 1px solid #1f2937; color: #fff; text-align: left; font: inherit; }
      .row > div { flex: 1; min-width: 0; }
      .row b { display: block; font-size: 15px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .row b .m { font-weight: 900; color: #facc15; }
      .row small { display: block; color: #9ca3af; font-size: 12px; }
      .row small.y { color: #facc15; }
      .ic { width: 34px; height: 34px; border-radius: 50%; background: #1f2937; display: grid; place-items: center; font-size: 17px; flex: none; }
      .km { color: #9ca3af; font-size: 12px; white-space: nowrap; }
      .onmap b { color: #facc15; }
      .none { color: #9ca3af; text-align: center; padding: 16px; margin: 0; }
      .center { display: flex; justify-content: center; padding: 16px; }
      .sheet { position: absolute; left: 0; right: 0; bottom: 0; background: #1f2937; border-radius: 22px 22px 0 0; padding: 14px 16px 18px;
        z-index: 3; box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.35); }
      .cap { display: block; font-size: 10px; letter-spacing: 1.2px; color: #9ca3af; font-weight: 800; text-transform: uppercase; }
      .name { display: block; font-size: 17px; margin-top: 2px; }
      .name.muted { color: #9ca3af; }
      .name.warn { color: #fbbf24; font-size: 14px; }
      .sub { display: block; color: #9ca3af; font-size: 12px; }
      .actions { display: flex; gap: 10px; align-items: center; margin-top: 10px; }
      .save { background: #111827; color: #facc15; border: 1px solid #374151; border-radius: 12px; padding: 0 14px; height: 48px; font-weight: 800; }
      .save:disabled { opacity: 0.5; }
      .ok { flex: 1; margin: 0; --border-radius: 12px; height: 48px; font-weight: 900; }
    `,
  ],
})
export class MapPickerComponent implements OnInit, AfterViewInit, OnDestroy {
  private api = inject(ApiService);
  private modalCtrl = inject(ModalController);
  private sheetCtrl = inject(ActionSheetController);
  private location = inject(LocationService);
  private lmSearch = inject(LandmarkSearchService);
  private ui = inject(UiService);
  places = inject(PlacesStore);
  i18n = inject(I18nService);

  @Input() mode: 'pickup' | 'drop' = 'drop';
  /** Current choice for this stop (map opens there). */
  @Input() start?: Landmark | null;
  /** The other stop (pickup when choosing drop, and back): must not be the same spot. */
  @Input() other?: Landmark | null;
  /** Outstation drop: any place on the map (towns outside our list), named from OpenStreetMap. */
  @Input() outstation = false;

  private mapEl = viewChild<ElementRef<HTMLDivElement>>('mapEl');
  private sb = viewChild<IonSearchbar>('sb');
  private map: Maplibre.Map | null = null;
  private seq = 0;
  private resolveSeq = 0;
  private resolveTimer: ReturnType<typeof setTimeout> | null = null;
  /** The place picked from the list / recents (the pin "is" it while within 40 m). */
  private chosen: Landmark | null = null;

  readonly kinds: SavedKind[] = ['home', 'work'];
  query = '';
  listOpen = signal(false);
  results = signal<Landmark[]>([]);
  searching = signal(false);
  locating = signal(false);
  mapReady = signal(false);
  mapFailed = signal(false);
  moving = signal(false);
  resolving = signal(false);
  outside = signal(false);
  spot = signal<Landmark | null>(null);
  recent = () => this.places.recent().filter((r) => !this.other || metresBetween(r, this.other) > 50);

  constructor() {
    addIcons({ arrowBackOutline, locateOutline });
  }

  ngOnInit() {
    // Choosing a drop for the first time: start with the search / recent list.
    if (this.mode === 'drop' && !this.start) this.listOpen.set(true);
    if (this.start) {
      this.chosen = this.start;
      this.spot.set(this.start);
    }
  }

  ngAfterViewInit() {
    void this.initMap();
  }

  ngOnDestroy() {
    if (this.resolveTimer) clearTimeout(this.resolveTimer);
    this.map?.remove();
  }

  private async initMap() {
    if (!mapsSupported()) return this.mapFailed.set(true);
    const failTimer = setTimeout(() => !this.mapReady() && this.failMap(), 15000);
    try {
      const ml = await loadMaplibre();
      const at = this.start ?? this.location.lastKnown ?? KOLKATA;
      const el = this.mapEl()?.nativeElement;
      if (!el) return;
      const map = new ml.Map({
        container: el,
        style: MAP_STYLE,
        center: [at.lng, at.lat],
        zoom: this.outstation && !this.start ? 8 : this.start || this.location.lastKnown ? 17 : 12,
        attributionControl: { compact: true },
        pitchWithRotate: false,
        dragRotate: false,
      });
      map.touchZoomRotate.disableRotation();
      this.map = map;
      map.on('load', () => {
        clearTimeout(failTimer);
        el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); // map credit starts folded (tap ⓘ)
        this.mapReady.set(true);
        map.resize();
        if (!this.spot()) this.onCenter();
      });
      map.on('movestart', () => this.moving.set(true));
      map.on('dragstart', () => this.closeList());
      map.on('moveend', () => {
        this.moving.set(false);
        this.onCenter();
      });
      // The modal slides in: size the map once it is fully on screen.
      setTimeout(() => map.resize(), 450);
      if (!this.start && !this.location.lastKnown && this.mode === 'pickup') void this.toGps();
    } catch {
      clearTimeout(failTimer);
      this.failMap();
    }
  }

  private failMap() {
    this.map?.remove();
    this.map = null;
    this.mapFailed.set(true);
    if (!this.query.trim()) void this.search();
  }

  /** The map stopped moving: work out what the pin points at. */
  private onCenter() {
    if (!this.map) return;
    const c = this.map.getCenter();
    const here = { lat: c.lat, lng: c.lng };
    if (this.chosen && metresBetween(here, this.chosen) <= AT_PLACE_M) {
      this.outside.set(false);
      this.resolving.set(false);
      this.spot.set(this.chosen);
      return;
    }
    this.chosen = null;
    this.resolving.set(true);
    if (this.resolveTimer) clearTimeout(this.resolveTimer);
    const my = ++this.resolveSeq;
    this.resolveTimer = setTimeout(() => void this.resolve(here, my), 250);
  }

  /** Readable name for the pin from our own nearest place (free; no Google). */
  private async resolve(here: { lat: number; lng: number }, my: number) {
    try {
      const { items } = await this.api.get<{ items: Landmark[] }>('/api/landmarks/nearest', { lat: here.lat, lng: here.lng, limit: 1 });
      if (my !== this.resolveSeq) return;
      const near = items[0];
      if (this.outstation && (!near || (near.distanceKm ?? 0) > AREA_KM)) {
        // Outside our list: name it from OpenStreetMap (server asks; free, cached)
        const r = await this.api.get<{ place: { name: string; area: string } | null }>('/api/places/reverse', { lat: here.lat, lng: here.lng });
        if (my !== this.resolveSeq) return;
        this.outside.set(false);
        this.spot.set(outPlace(here, r.place?.name || this.i18n.t('out.pinned'), r.place?.area || ''));
        return;
      }
      if (!near || (near.distanceKm ?? 0) > AREA_KM) {
        this.outside.set(true);
        this.spot.set(null);
        return;
      }
      this.outside.set(false);
      this.spot.set(pinFrom(here, near, metresBetween(here, near) <= AT_PLACE_M));
    } catch {
      if (my === this.resolveSeq) this.spot.set(null);
    } finally {
      if (my === this.resolveSeq) this.resolving.set(false);
    }
  }

  async search() {
    const q = this.query.trim();
    this.listOpen.set(true);
    if (q.length === 1) return;
    if (!q && !this.mapFailed()) return this.results.set([]); // empty box shows saved + recent
    const my = ++this.seq;
    this.searching.set(true);
    try {
      const items = await this.lmSearch.search(q);
      if (my === this.seq) this.results.set(items.filter((l) => l._id !== this.other?._id).slice(0, 30));
      if (this.outstation && q.length >= 3) {
        // Towns and places anywhere (OpenStreetMap), after our own places
        const { items: osm } = await this.api.get<{ items: Array<{ name: string; area: string; lat: number; lng: number }> }>('/api/places/search', { q });
        if (my === this.seq) this.results.set([...this.results().slice(0, 8), ...osm.map((p) => outPlace(p, p.name, p.area))]);
      }
    } catch {
      /* keep the previous list */
    } finally {
      if (my === this.seq) this.searching.set(false);
    }
  }

  pick(l: Landmark) {
    if (this.mapFailed()) return this.finish(l);
    this.chosen = l;
    this.spot.set(l);
    this.outside.set(false);
    this.closeList();
    this.map?.flyTo({ center: [l.lng, l.lat], zoom: this.outstation && l._id.startsWith('out:') ? 14 : 17, duration: 900 });
  }

  useSaved(kind: SavedKind) {
    const s = this.places.saved()[kind];
    if (s) return this.pick(s);
    this.closeList();
    void this.ui.toast(this.i18n.t('map.setHint', { kind: this.i18n.t('map.' + kind) }), 'dark', 4000);
  }

  chooseOnMap() {
    this.closeList();
  }

  private closeList() {
    if (!this.listOpen()) return;
    this.listOpen.set(false);
    void this.sb()?.getInputElement().then((i) => i.blur());
  }

  async toGps() {
    this.locating.set(true);
    try {
      const pos = await this.location.current();
      if (!pos) return void this.ui.toast(this.i18n.t('home.gpsOff'), 'warning');
      this.chosen = null;
      this.closeList();
      if (this.map) this.map.flyTo({ center: [pos.lng, pos.lat], zoom: 17, duration: 900 });
    } finally {
      this.locating.set(false);
    }
  }

  async saveAs() {
    const s = this.spot();
    if (!s) return;
    const sheet = await this.sheetCtrl.create({
      header: this.i18n.t('map.saveAs'),
      buttons: [
        ...this.kinds.map((k) => ({
          text: `${k === 'home' ? '🏠' : '💼'} ${this.i18n.t('map.' + k)}`,
          handler: () => {
            this.places.save(k, s);
            void this.ui.toast(this.i18n.t('map.savedOk', { kind: this.i18n.t('map.' + k) }), 'success');
          },
        })),
        { text: this.i18n.t('common.close'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  confirm() {
    const s = this.spot();
    if (!s || this.outside() || this.resolving()) return;
    this.finish(s);
  }

  private finish(s: Landmark) {
    if (this.other && (s._id === this.other._id || metresBetween(s, this.other) < 50)) {
      return void this.ui.toast(this.i18n.t('home.samePlace'), 'warning');
    }
    this.places.addRecent(s);
    void this.modalCtrl.dismiss(s, 'picked');
  }

  close() {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  icon = placeIcon;
  hl = (l: Landmark) => highlight(this.i18n.lm(l), this.query);
  km(l: Landmark): string {
    const ref = this.location.lastKnown;
    if (!ref) return '';
    const m = metresBetween(ref, l);
    return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
  }
}
