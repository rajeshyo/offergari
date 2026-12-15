import { Component, OnDestroy, OnInit, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '../core/i18n.service';

export interface WaitRules {
  freeMin: number;
  perMin: number;
  maxMin: number;
  noShowFee?: number;
}

/**
 * Driver waiting at pickup (shown to rider and driver once the driver has arrived):
 * green countdown for the free minutes, then red with the running ₹/min charge, up to the maximum.
 */
@Component({
  selector: 'og-wait-timer',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    @let s = state();
    <div class="wait" [class]="'wait ' + s.phase" data-test="wait-timer">
      <div class="clock">{{ s.clock }}</div>
      <div class="txt">
        @switch (s.phase) {
          @case ('free') {
            <b>{{ 'wait.free' | t }}</b>
            <small>{{ (who() === 'DRIVER' ? 'wait.freeHintDriver' : 'wait.freeHint') | t: { per: rules().perMin } }}</small>
          }
          @case ('paid') {
            <b>{{ 'wait.paid' | t: { fee: s.fee } }}</b>
            <small>{{ 'wait.paidHint' | t: { per: rules().perMin, min: s.paidMin, max: rules().maxMin } }}</small>
          }
          @default {
            <b>{{ 'wait.over' | t: { fee: s.fee } }}</b>
            <small>{{ (who() === 'DRIVER' ? 'wait.overDriver' : 'wait.overRider') | t: { fee: rules().noShowFee ?? 30 } }}</small>
          }
        }
      </div>
      <i class="bar" [style.width.%]="s.pct"></i>
    </div>
  `,
  styles: [
    `
      .wait { position: relative; overflow: hidden; display: flex; align-items: center; gap: 12px; border-radius: 14px; padding: 10px 12px; border: 2px solid; }
      .wait.free { border-color: #22c55e; background: rgba(34, 197, 94, 0.12); color: #bbf7d0; }
      .wait.paid, .wait.over { border-color: #ef4444; background: rgba(239, 68, 68, 0.12); color: #fecaca; }
      .clock { font: 900 26px/1 ui-monospace, monospace; min-width: 78px; text-align: center; }
      .free .clock { color: #4ade80; }
      .paid .clock, .over .clock { color: #f87171; }
      .txt { display: grid; gap: 2px; }
      .txt b { font-size: 14px; color: #fff; }
      .txt small { font-size: 12px; line-height: 1.35; }
      .bar { position: absolute; left: 0; bottom: 0; height: 4px; background: currentColor; opacity: 0.7; transition: width 1s linear; }
    `,
  ],
})
export class WaitTimerComponent implements OnInit, OnDestroy {
  arrivedAt = input.required<string | Date>();
  rules = input<WaitRules>({ freeMin: 2, perMin: 2, maxMin: 15, noShowFee: 30 });
  who = input<'RIDER' | 'DRIVER'>('RIDER');
  /** Fires once when the maximum waiting time is reached. */
  over = output<void>();

  private now = signal(Date.now());
  private timer?: ReturnType<typeof setInterval>;
  private fired = false;

  state = computed(() => {
    const r = this.rules();
    const sec = Math.max(0, Math.floor((this.now() - new Date(this.arrivedAt()).getTime()) / 1000));
    const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const free = r.freeMin * 60;
    const max = r.maxMin * 60;
    const paidMin = Math.max(0, Math.min(Math.floor(sec / 60), r.maxMin) - r.freeMin);
    const fee = paidMin * r.perMin;
    if (sec < free) return { phase: 'free', clock: mmss(free - sec), fee: 0, paidMin: 0, pct: (100 * (free - sec)) / free };
    if (sec < max) return { phase: 'paid', clock: mmss(sec), fee, paidMin, pct: (100 * (sec - free)) / (max - free) };
    return { phase: 'over', clock: mmss(max), fee, paidMin, pct: 100 };
  });

  ngOnInit() {
    this.timer = setInterval(() => {
      this.now.set(Date.now());
      if (!this.fired && this.state().phase === 'over') {
        this.fired = true;
        this.over.emit();
      }
    }, 1000);
  }

  ngOnDestroy() {
    clearInterval(this.timer);
  }
}
