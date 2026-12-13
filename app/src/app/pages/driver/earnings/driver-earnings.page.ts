import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonRefresher, IonRefresherContent, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';
import { ApiService } from '../../../core/api.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { UiService } from '../../../core/ui.service';

interface Totals {
  trips: number;
  amount: number;
  km: number;
}
interface Earnings {
  today: Totals;
  week: Totals;
  month: Totals & { cash: number; upi: number };
  allTime: Totals;
  last30: { day: string; trips: number; amount: number }[];
}
type Period = 'today' | 'week' | 'month';

/** Driver earnings report: today / this week / this month and the last 30 days (menu -> Earnings). */
@Component({
  selector: 'app-driver-earnings',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonSpinner, IonRefresher, IonRefresherContent, TranslatePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>{{ 'earn.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="load($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>
      <div class="page">
        @if (!data()) {
          <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
        } @else {
          <div class="tabs" role="tablist">
            @for (p of periods; track p) {
              <button type="button" role="tab" [class.on]="period() === p" (click)="period.set(p)">{{ 'earn.' + p | t }}</button>
            }
          </div>

          <div class="hero">
            <small>{{ 'earn.earned' | t }}</small>
            <b class="amount">₹{{ cur().amount }}</b>
            <div class="row">
              <div><small>{{ 'earn.trips' | t }}</small><b>{{ cur().trips }}</b></div>
              <div><small>{{ 'earn.km' | t }}</small><b>{{ cur().km }}</b></div>
              <div><small>{{ 'earn.avg' | t }}</small><b>₹{{ avg() }}</b></div>
            </div>
            @if (period() === 'month' && data()!.month.amount) {
              <div class="split">
                <span>💵 {{ 'common.cash' | t }} <b>₹{{ data()!.month.cash }}</b></span>
                <span>📱 UPI <b>₹{{ data()!.month.upi }}</b></span>
              </div>
            }
          </div>

          <div class="chart-card">
            <div class="chart-head">
              <b>{{ 'earn.last30' | t }}</b>
              <span>₹{{ total30() }}</span>
            </div>
            <div class="chart" aria-hidden="true">
              @for (d of data()!.last30; track d.day) {
                <button type="button" class="col" [class.sel]="selected() === d.day" (click)="selected.set(d.day)">
                  <i [style.height.%]="barHeight(d.amount)" [class.zero]="!d.amount"></i>
                </button>
              }
            </div>
            @if (selectedDay(); as s) {
              <div class="sel-info">{{ dayLabel(s.day) }} • {{ tripsText(s.trips) }} • <b>₹{{ s.amount }}</b></div>
            } @else {
              <div class="sel-info muted">{{ 'earn.tapBar' | t }}</div>
            }
          </div>

          <h3>{{ 'earn.byDay' | t }}</h3>
          @if (!workDays().length) {
            <div class="empty">{{ 'earn.none' | t }}</div>
          }
          @for (d of workDays(); track d.day) {
            <div class="day">
              <span>{{ dayLabel(d.day) }}</span>
              <span class="muted">{{ tripsText(d.trips) }}</span>
              <b>₹{{ d.amount }}</b>
            </div>
          }
          <p class="hint">{{ 'earn.note' | t: { trips: data()!.allTime.trips, amount: data()!.allTime.amount } }}</p>
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .page { padding: 8px 16px 28px; display: flex; flex-direction: column; gap: 12px; }
      .center { display: grid; place-items: center; padding: 60px 0; }
      .tabs { display: grid; grid-template-columns: repeat(3, 1fr); background: #1f2937; border: 1px solid #374151; border-radius: 14px; padding: 4px; gap: 4px; }
      .tabs button { background: none; color: #9ca3af; font-weight: 800; padding: 9px 4px; border-radius: 10px; font-size: 14px; }
      .tabs button.on { background: #facc15; color: #111827; }
      .hero { background: linear-gradient(160deg, #1f2937, #111827); border: 1px solid #374151; border-radius: 18px; padding: 16px; display: grid; gap: 6px; text-align: center; }
      .hero > small { color: #9ca3af; }
      .amount { font-size: 38px; color: #facc15; line-height: 1.1; }
      .row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 6px; }
      .row div { background: rgba(255, 255, 255, 0.04); border-radius: 12px; padding: 8px 4px; display: grid; }
      .row small { color: #9ca3af; font-size: 11.5px; }
      .row b { font-size: 17px; }
      .split { display: flex; justify-content: center; gap: 18px; font-size: 13px; color: #d1d5db; margin-top: 4px; }
      .split b { color: #fff; }
      .chart-card { background: #1f2937; border: 1px solid #374151; border-radius: 16px; padding: 12px 12px 10px; display: grid; gap: 8px; }
      .chart-head { display: flex; justify-content: space-between; font-size: 14px; }
      .chart-head span { color: #facc15; font-weight: 800; }
      .chart { display: grid; grid-template-columns: repeat(30, 1fr); align-items: end; gap: 2px; height: 110px; }
      .col { background: none; padding: 0; height: 100%; display: flex; align-items: flex-end; }
      .col i { display: block; width: 100%; min-height: 3px; background: #facc15; border-radius: 3px 3px 0 0; opacity: 0.75; }
      .col i.zero { background: #374151; }
      .col.sel i { opacity: 1; outline: 2px solid #fff; }
      .sel-info { font-size: 12.5px; text-align: center; color: #e5e7eb; min-height: 18px; }
      .sel-info b { color: #facc15; }
      .muted { color: #9ca3af; }
      h3 { margin: 6px 0 0; font-size: 15px; }
      .day { display: grid; grid-template-columns: 1fr auto auto; gap: 12px; align-items: center; background: #1f2937; border: 1px solid #374151;
        border-radius: 12px; padding: 10px 14px; font-size: 14px; }
      .day b { color: #facc15; min-width: 56px; text-align: right; }
      .empty { color: #9ca3af; text-align: center; padding: 16px; }
      .hint { margin: 4px 0 0; color: #6b7280; font-size: 12px; text-align: center; }
    `,
  ],
})
export class DriverEarningsPage implements OnInit {
  readonly i18n = inject(I18nService);
  private api = inject(ApiService);
  private ui = inject(UiService);
  private router = inject(Router);

  readonly periods: Period[] = ['today', 'week', 'month'];
  readonly period = signal<Period>('today');
  readonly data = signal<Earnings | null>(null);
  readonly selected = signal<string | null>(null);

  readonly cur = computed(() => this.data()![this.period()]);
  readonly avg = computed(() => (this.cur().trips ? Math.round(this.cur().amount / this.cur().trips) : 0));
  readonly max30 = computed(() => Math.max(1, ...(this.data()?.last30 ?? []).map((d) => d.amount)));
  readonly total30 = computed(() => (this.data()?.last30 ?? []).reduce((a, d) => a + d.amount, 0));
  readonly workDays = computed(() => (this.data()?.last30 ?? []).filter((d) => d.trips).reverse());
  readonly selectedDay = computed(() => this.data()?.last30.find((d) => d.day === this.selected()) ?? null);

  constructor() {
    addIcons({ arrowBackOutline });
  }

  ngOnInit() {
    void this.load();
  }

  async load(ev?: CustomEvent) {
    try {
      this.data.set(await this.api.get<Earnings>('/api/drivers/earnings'));
    } catch (e) {
      void this.ui.error(e);
    } finally {
      (ev?.target as HTMLIonRefresherElement | undefined)?.complete();
    }
  }

  tripsText(n: number) {
    return this.i18n.t(n === 1 ? 'earn.trip1' : 'earn.tripsN', { n });
  }

  barHeight(amount: number) {
    return amount ? Math.max(4, (amount / this.max30()) * 100) : 3;
  }

  /** '2026-12-13' -> 'Today' / 'Yesterday' / 'Sat, 13 Dec' in the app language. */
  dayLabel(day: string) {
    const list = this.data()?.last30 ?? [];
    if (day === list.at(-1)?.day) return this.i18n.t('earn.todayLabel');
    if (day === list.at(-2)?.day) return this.i18n.t('earn.yesterday');
    const loc = this.i18n.lang() === 'bn' ? 'bn-IN-u-nu-latn' : 'en-IN';
    return new Date(day + 'T12:00:00Z').toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  }

  back() {
    void this.router.navigateByUrl('/driver', { replaceUrl: true });
  }
}
