import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonRange, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';
import { ApiService } from '../../../core/api.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { UiService } from '../../../core/ui.service';

type Mode = 'SAVER' | 'PEAK';
interface Prof { base: number; perKm: number }
export interface MyRate {
  mode: Mode;
  saver: Prof;
  peak: Prof;
  outPerKm: number | null;
  outNight: number | null;
  isDefault: boolean;
  limits: {
    city: { minBase: number; maxBase: number; minPerKm: number; maxPerKm: number; min: number; preset: Prof };
    outstation: { minPerKm: number; maxPerKm: number; nightMin: number; nightMax: number } | null;
  };
}

/** Driver menu -> My rate card: Saver / Peak profiles (base + per km sliders inside admin limits), outstation rate. */
@Component({
  selector: 'app-my-rate',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonRange, IonSpinner, TranslatePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>💰 {{ 'rate.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (rate(); as r) {
        <div class="page">
          <p class="intro">{{ 'rate.intro' | t }}</p>
          @if (r.isDefault) { <p class="note">ℹ️ {{ 'rate.default' | t }}</p> }

          @for (m of modes; track m) {
            <div class="prof" [class.on]="mode() === m" [attr.data-test]="'prof-' + m">
              <div class="head">
                <div>
                  <b>{{ (m === 'SAVER' ? 'rate.saver' : 'rate.peak') | t }}</b>
                  <small>{{ (m === 'SAVER' ? 'rate.saverHint' : 'rate.peakHint') | t }}</small>
                </div>
                @if (mode() === m) {
                  <span class="active">✓ {{ 'rate.active' | t }}</span>
                } @else {
                  <button class="use" (click)="mode.set(m)" [attr.data-test]="'use-' + m">{{ 'rate.use' | t }}</button>
                }
              </div>
              <label>
                <span>{{ 'rate.base' | t }} <b>₹{{ prof(m).base }}</b></span>
                <ion-range [min]="r.limits.city.minBase" [max]="r.limits.city.maxBase" [step]="1" [value]="prof(m).base"
                  (ionInput)="set(m, 'base', $event.detail.value)" [attr.data-test]="'base-' + m"></ion-range>
                <small class="lim">{{ 'rate.limits' | t: { min: r.limits.city.minBase, max: r.limits.city.maxBase } }}</small>
              </label>
              <label>
                <span>{{ 'rate.perKm' | t }} <b>₹{{ prof(m).perKm }}</b></span>
                <ion-range [min]="r.limits.city.minPerKm" [max]="r.limits.city.maxPerKm" [step]="0.5" [value]="prof(m).perKm"
                  (ionInput)="set(m, 'perKm', $event.detail.value)" [attr.data-test]="'perkm-' + m"></ion-range>
                <small class="lim">{{ 'rate.limits' | t: { min: r.limits.city.minPerKm, max: r.limits.city.maxPerKm } }}</small>
              </label>
              <small class="ex">{{ 'rate.example' | t: { fare: example(m) } }}</small>
            </div>
          }

          @if (r.limits.outstation; as o) {
            <div class="prof">
              <div class="head"><b>🛣️ {{ 'rate.out' | t }}</b></div>
              <label>
                <span>{{ 'rate.outPerKm' | t }} <b>₹{{ outPerKm() }}</b></span>
                <ion-range [min]="o.minPerKm" [max]="o.maxPerKm" [step]="0.5" [value]="outPerKm()" (ionInput)="outPerKm.set(+$event.detail.value)"></ion-range>
                <small class="lim">{{ 'rate.limits' | t: { min: o.minPerKm, max: o.maxPerKm } }}</small>
              </label>
              <label>
                <span>{{ 'rate.night' | t }} <b>₹{{ outNight() }}</b></span>
                <ion-range [min]="o.nightMin" [max]="o.nightMax" [step]="10" [value]="outNight()" (ionInput)="outNight.set(+$event.detail.value)"></ion-range>
                <small class="lim">{{ 'rate.limits' | t: { min: o.nightMin, max: o.nightMax } }}</small>
              </label>
            </div>
          }

          <button class="reset" (click)="reset()" [disabled]="busy()" data-test="rate-reset">
            {{ 'rate.reset' | t }}
          </button>
          <button class="go" (click)="save()" [disabled]="busy()" data-test="rate-save">
            @if (busy()) { <ion-spinner name="crescent"></ion-spinner> } @else { {{ 'rate.save' | t }} }
          </button>
        </div>
      } @else {
        <div class="page center"><ion-spinner></ion-spinner></div>
      }
    </ion-content>
  `,
  styles: [
    `
      .page { padding: 8px 16px 32px; display: flex; flex-direction: column; gap: 12px; }
      .page.center { align-items: center; padding-top: 60px; }
      .intro { margin: 0; color: #cbd5e1; font-size: 13.5px; line-height: 1.45; }
      .note { margin: 0; font-size: 13px; color: #fde68a; }
      .prof { background: #111827; border: 1px solid #374151; border-radius: 16px; padding: 12px 14px; display: flex; flex-direction: column; gap: 6px; }
      .prof.on { border-color: #facc15; box-shadow: 0 0 0 1px #facc15 inset; }
      .head { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .head small { display: block; color: #9ca3af; font-size: 12px; margin-top: 2px; }
      .active { color: #22c55e; font-weight: 800; font-size: 13px; white-space: nowrap; }
      .use { background: #1f2937; border: 1px solid #4b5563; color: #e5e7eb; border-radius: 999px; padding: 6px 12px; font-weight: 700; font-size: 13px; white-space: nowrap; }
      label { display: flex; flex-direction: column; font-size: 14px; color: #e5e7eb; }
      label b { color: #facc15; }
      ion-range { --bar-background-active: #facc15; --knob-background: #facc15; padding: 0 4px; }
      .lim { color: #6b7280; font-size: 11.5px; margin-top: -6px; }
      .ex { color: #a7f3d0; font-weight: 700; font-size: 13px; }
      .reset { background: transparent; color: #facc15; border: 1px solid #facc15; border-radius: 14px; padding: 12px; font-weight: 800; }
      .go { background: #facc15; color: #111827; border: 0; border-radius: 14px; padding: 14px; font-weight: 900; font-size: 16px; }
      .go:disabled, .reset:disabled { opacity: 0.6; }
    `,
  ],
})
export class MyRatePage implements OnInit {
  private api = inject(ApiService);
  private ui = inject(UiService);
  private router = inject(Router);
  i18n = inject(I18nService);

  readonly modes: Mode[] = ['SAVER', 'PEAK'];
  rate = signal<MyRate | null>(null);
  mode = signal<Mode>('SAVER');
  saver = signal<Prof>({ base: 0, perKm: 0 });
  peak = signal<Prof>({ base: 0, perKm: 0 });
  outPerKm = signal(0);
  outNight = signal(0);
  busy = signal(false);
  private min = computed(() => this.rate()?.limits.city.min ?? 0);

  constructor() {
    addIcons({ arrowBackOutline });
  }

  ngOnInit() {
    this.api
      .get<{ rate: MyRate }>('/api/drivers/my-rate')
      .then(({ rate }) => this.apply(rate))
      .catch((e) => this.ui.error(e));
  }

  private apply(r: MyRate) {
    this.rate.set(r);
    this.mode.set(r.mode);
    this.saver.set({ ...r.saver });
    this.peak.set({ ...r.peak });
    this.outPerKm.set(r.outPerKm ?? 0);
    this.outNight.set(r.outNight ?? 0);
  }

  prof(m: Mode): Prof {
    return m === 'SAVER' ? this.saver() : this.peak();
  }

  set(m: Mode, k: keyof Prof, v: unknown) {
    const s = m === 'SAVER' ? this.saver : this.peak;
    s.set({ ...s(), [k]: Number(v) });
  }

  example(m: Mode): number {
    const p = this.prof(m);
    return Math.round(Math.max(this.min(), p.base + p.perKm * 5) / 5) * 5;
  }

  async save() {
    this.busy.set(true);
    try {
      const body: Record<string, unknown> = { mode: this.mode(), saver: this.saver(), peak: this.peak() };
      if (this.rate()?.limits.outstation) Object.assign(body, { outPerKm: this.outPerKm(), outNight: this.outNight() });
      const { rate } = await this.api.put<{ rate: MyRate }>('/api/drivers/my-rate', body);
      this.apply(rate);
      await this.ui.toast(this.i18n.t('rate.saved'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  async reset() {
    this.busy.set(true);
    try {
      const { rate } = await this.api.put<{ rate: MyRate }>('/api/drivers/my-rate/reset');
      this.apply(rate);
      await this.ui.toast(this.i18n.t('rate.resetDone'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  back() {
    void this.router.navigateByUrl('/driver', { replaceUrl: true });
  }
}
