import { Component, Input, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonItem,
  IonLabel,
  IonList,
  IonListHeader,
  IonSearchbar,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { locateOutline, locationOutline, starOutline } from 'ionicons/icons';
import { ApiService } from '../core/api.service';
import { I18nService, TranslatePipe, ZonePipe } from '../core/i18n.service';
import { LocationService } from '../core/location.service';
import { LandmarkSearchService } from '../core/landmark-search.service';
import { Landmark } from '../core/models';

interface Group {
  zone: string;
  items: Landmark[];
}

/** Searchable landmark list (pickup or drop), grouped by zone. Returns the chosen Landmark. */
@Component({
  selector: 'og-landmark-picker',
  standalone: true,
  imports: [
    FormsModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonContent,
    IonSearchbar,
    IonList,
    IonListHeader,
    IonItem,
    IonLabel,
    IonIcon,
    IonSpinner,
    TranslatePipe, ZonePipe,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ (mode === 'pickup' ? 'picker.pickupTitle' : 'picker.dropTitle') | t }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()">{{ 'common.close' | t }}</ion-button>
        </ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-searchbar
          [placeholder]="'picker.search' | t"
          [debounce]="300"
          [(ngModel)]="query"
          (ionInput)="search()"
          animated="true"
        ></ion-searchbar>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (mode === 'pickup') {
        <ion-item button detail="false" (click)="useGps()" lines="full" class="gps">
          <ion-icon slot="start" name="locate-outline" color="primary"></ion-icon>
          <ion-label>{{ 'picker.useGps' | t }}</ion-label>
          @if (locating()) {
            <ion-spinner slot="end" name="crescent"></ion-spinner>
          }
        </ion-item>
      }
      @if (loading()) {
        <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
      }
      @for (g of groups(); track g.zone) {
        <ion-list>
          <ion-list-header>{{ g.zone | zone }}</ion-list-header>
          @for (l of g.items; track l._id) {
            <ion-item button detail="false" (click)="pick(l)">
              <ion-icon slot="start" [name]="l.isPopular ? 'star-outline' : 'location-outline'"></ion-icon>
              <ion-label>
                <h3>{{ i18n.lm(l) }}</h3>
              </ion-label>
              @if (l.distanceKm !== undefined) {
                <span slot="end" class="dist">{{ l.distanceKm }} km</span>
              }
            </ion-item>
          }
        </ion-list>
      }
      @if (!loading() && !groups().length) {
        <p class="empty">{{ 'picker.none' | t }}</p>
      }
    </ion-content>
  `,
  styles: [
    `
      .center { display: flex; justify-content: center; padding: 24px; }
      .empty { text-align: center; color: #9ca3af; padding: 24px; }
      .dist { color: #facc15; font-size: 13px; font-weight: 700; }
      ion-list-header { color: #facc15; font-weight: 800; text-transform: uppercase; font-size: 12px; letter-spacing: 1px; }
    `,
  ],
})
export class LandmarkPickerComponent implements OnInit {
  private api = inject(ApiService);
  private modalCtrl = inject(ModalController);
  private location = inject(LocationService);
  private lmSearch = inject(LandmarkSearchService);
  i18n = inject(I18nService);
  private seq = 0;

  @Input() mode: 'pickup' | 'drop' = 'drop';
  @Input() excludeId?: string;

  query = '';
  loading = signal(false);
  locating = signal(false);
  groups = signal<Group[]>([]);

  constructor() {
    addIcons({ locateOutline, locationOutline, starOutline });
  }

  ngOnInit(): void {
    void this.search();
  }

  /** Runs when typing pauses (300 ms). Cached / filtered on the phone when possible; stale answers are ignored. */
  async search(): Promise<void> {
    const q = this.query.trim();
    if (q.length === 1) return; // wait for a second letter
    const my = ++this.seq;
    const slow = setTimeout(() => my === this.seq && this.loading.set(true), 150); // no spinner flash for cached answers
    try {
      const items = await this.lmSearch.search(q);
      if (my === this.seq) this.setItems(items);
    } catch {
      /* keep the previous list (offline etc.) */
    } finally {
      clearTimeout(slow);
      if (my === this.seq) this.loading.set(false);
    }
  }

  async useGps(): Promise<void> {
    this.locating.set(true);
    try {
      const pos = await this.location.current();
      if (!pos) return;
      const { items } = await this.api.get<{ items: Landmark[] }>('/api/landmarks/nearest', {
        lat: pos.lat,
        lng: pos.lng,
        limit: 10,
      });
      this.groups.set([{ zone: this.i18n.t('picker.nearby'), items: items.filter((l) => l._id !== this.excludeId) }]);
    } finally {
      this.locating.set(false);
    }
  }

  private setItems(items: Landmark[]): void {
    const map = new Map<string, Landmark[]>();
    for (const l of items) {
      if (l._id === this.excludeId) continue;
      if (!map.has(l.zone)) map.set(l.zone, []);
      map.get(l.zone)!.push(l);
    }
    this.groups.set([...map.entries()].map(([zone, list]) => ({ zone, items: list })));
  }

  pick(l: Landmark): void {
    void this.modalCtrl.dismiss(l, 'picked');
  }

  close(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }
}
