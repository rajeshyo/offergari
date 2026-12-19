import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { IonButton, ModalController } from '@ionic/angular/standalone';
import { ApiService } from '../core/api.service';
import { I18nService, TranslatePipe } from '../core/i18n.service';

interface ScratchCard {
  percent: number;
  revealed: boolean;
  code: string | null;
  expiresAt: string | null;
  status: 'READY' | 'REVEALED' | 'USED';
}

@Component({
  selector: 'og-scratch-card',
  standalone: true,
  imports: [IonButton, TranslatePipe],
  template: `
    <div class="scrim">
      <section class="card" role="dialog" aria-modal="true">
        <button class="close" type="button" (click)="dismiss()" aria-label="Close">×</button>
        <h2>{{ 'scratch.title' | t }}</h2>
        @if (loading()) {
          <div class="loading">…</div>
        } @else if (error()) {
          <p class="error">{{ error() | t }}</p>
        } @else if (reward(); as r) {
          <p class="off">{{ 'scratch.code' | t: { percent: r.percent } }}</p>
          @if (r.code) { <div class="code">{{ r.code }}</div> }
          @if (r.expiresAt && !expired()) {
            <p class="countdown">{{ 'scratch.expires' | t: { time: remaining() } }}</p>
          } @else if (r.expiresAt) {
            <p class="error">{{ 'scratch.expired' | t }}</p>
          }
          @if (r.status === 'USED') { <p class="error">{{ 'scratch.used' | t }}</p> }
        } @else {
          <div
            class="scratch"
            [class.scratched]="progress() >= 60"
            (pointerdown)="startScratch($event)"
            (pointermove)="moveScratch()"
            (pointerup)="stopScratch()"
            (pointercancel)="stopScratch()"
          >
            <div class="reward">🎁 {{ rewardPercent() }}% OFF</div>
            @if (progress() < 60) {
              <div class="foil" [style.opacity]="1 - progress() / 75">
                <span>✦ ✦ ✦</span>
                <b>{{ 'scratch.prompt' | t }}</b>
              </div>
            }
          </div>
          <ion-button expand="block" (click)="reveal()">{{ 'scratch.reveal' | t }}</ion-button>
        }
        <ion-button fill="clear" expand="block" (click)="dismiss()">{{ 'common.close' | t }}</ion-button>
      </section>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .scrim { min-height: 100%; display: grid; place-items: center; padding: 20px; background: rgba(3, 7, 18, .82); }
    .card { position: relative; width: min(100%, 390px); padding: 26px 20px 16px; border-radius: 24px; color: #fff;
      text-align: center; background: linear-gradient(145deg, #172554, #111827); border: 1px solid rgba(250, 204, 21, .5);
      box-shadow: 0 20px 60px rgba(0, 0, 0, .45); }
    .close { position: absolute; top: 10px; right: 12px; color: #d1d5db; background: transparent; font-size: 26px; }
    h2 { margin: 4px 20px 18px; color: #facc15; font-size: 20px; }
    .scratch { position: relative; height: 150px; margin: 14px 0; overflow: hidden; border-radius: 18px; touch-action: none;
      background: linear-gradient(135deg, #713f12, #facc15 50%, #a16207); }
    .reward { height: 100%; display: grid; place-items: center; color: #111827; font-size: 24px; font-weight: 900; }
    .foil { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: center; gap: 12px; padding: 22px;
      color: #111827; background: repeating-linear-gradient(135deg, #d1d5db, #d1d5db 12px, #9ca3af 12px, #9ca3af 24px); }
    .foil span { font-size: 28px; }
    .foil b { font-size: 14px; }
    .code { margin: 12px 0; padding: 12px; color: #111827; background: #facc15; border-radius: 12px; font-size: 22px; font-weight: 900; letter-spacing: .08em; }
    .off { color: #facc15; font-weight: 800; }
    .countdown { color: #d1d5db; font-size: 13px; }
    .error { color: #fca5a5; }
    .loading { padding: 40px; }
  `],
})
export class ScratchCardComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private modal = inject(ModalController);
  readonly i18n = inject(I18nService);

  rideId = '';
  reward = signal<ScratchCard | null>(null);
  loading = signal(true);
  error = signal('');
  progress = signal(0);
  rewardPercent = signal(20);
  now = signal(Date.now());
  private scratching = false;
  private tick?: ReturnType<typeof setInterval>;

  remaining = computed(() => {
    const expiresAt = this.reward()?.expiresAt;
    if (!expiresAt) return '';
    const sec = Math.max(0, Math.floor((new Date(expiresAt).getTime() - this.now()) / 1000));
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(Math.floor(sec / 3600))}:${pad(Math.floor((sec % 3600) / 60))}:${pad(sec % 60)}`;
  });
  expired = computed(() => !!this.reward()?.expiresAt && new Date(this.reward()!.expiresAt!).getTime() <= this.now());

  async ngOnInit() {
    this.tick = setInterval(() => this.now.set(Date.now()), 1000);
    try {
      const { scratchCard } = await this.api.get<{ scratchCard: ScratchCard }>(`/api/rides/${this.rideId}/scratch-card`);
      this.rewardPercent.set(scratchCard.percent);
      this.reward.set(scratchCard.revealed ? scratchCard : null);
    } catch (e: any) {
      this.error.set(e?.code === 'PROMO_EXPIRED' ? 'scratch.expired' : 'common.error');
    } finally {
      this.loading.set(false);
    }
  }

  ngOnDestroy() {
    if (this.tick) clearInterval(this.tick);
  }

  startScratch(event: PointerEvent) {
    this.scratching = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  }

  moveScratch() {
    if (!this.scratching || this.loading() || this.reward()) return;
    const next = Math.min(75, this.progress() + 8);
    this.progress.set(next);
    if (next >= 60) void this.reveal();
  }

  stopScratch() {
    this.scratching = false;
  }

  async reveal() {
    if (this.loading() || this.reward()) return;
    this.loading.set(true);
    try {
      const { scratchCard } = await this.api.post<{ scratchCard: ScratchCard }>(
        `/api/rides/${this.rideId}/scratch-card/reveal`,
        {}
      );
      this.reward.set(scratchCard);
    } catch (e: any) {
      this.error.set(e?.code === 'PROMO_EXPIRED' ? 'scratch.expired' : e?.code === 'PROMO_USED' ? 'scratch.used' : 'common.error');
    } finally {
      this.loading.set(false);
    }
  }

  dismiss() {
    void this.modal.dismiss();
  }
}
