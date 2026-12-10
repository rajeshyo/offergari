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
import { I18nService, TranslatePipe } from '../core/i18n.service';
import { LocationService } from '../core/location.service';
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
    TranslatePipe,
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
          [debounce]="250"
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
          <ion-list-header>{{ g.zone }}</ion-list-header>
          @for (l of g.items; track l._id) {
            <ion-item button detail="false" (click)="pick(l)">
              <ion-icon slot="start" [name]="l.isPopular ? 'star-outline' : 'location-outline'"></ion-icon>
              <ion-label>
                <h3>{{ i18n.lm(l) }}</h3>
                @if (i18n.lang() === 'bn' && l.bnName) {
                  <p>{{ l.name }}</p>
                } @else if (l.bnName) {
                  <p>{{ l.bnName }}</p>
                }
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
  i18n = inject(I18nService);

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

  async search(): Promise<void> {
    this.loading.set(true);
    try {
      const { items } = await this.api.get<{ items: Landmark[] }>('/api/landmarks', { q: this.query, limit: 150 });
      this.setItems(items);
    } finally {
      this.loading.set(false);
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
