import { Component, OnDestroy, computed, effect, input, output, signal } from '@angular/core';

/**
 * Shrinking progress bar for an absolute deadline (search window, bid timer, alert timer).
 * The bar itself is one CSS animation (runs on the GPU, no redraws from JavaScript);
 * only the seconds label updates, once per second.
 */
@Component({
  selector: 'og-countdown-bar',
  standalone: true,
  template: `
    <div class="track" [class.thick]="thick()">
      @for (k of [runKey()]; track k) {
        <div
          class="fill"
          [class.low]="low()"
          [style.--from]="startFraction()"
          [style.animation-duration.ms]="startMs()"
        ></div>
      }
    </div>
    @if (showSeconds()) {
      <div class="secs">{{ remaining() }}s</div>
    }
  `,
  styles: [
    `
      :host { display: flex; align-items: center; gap: 8px; width: 100%; }
      .track { flex: 1; height: 6px; background: #374151; border-radius: 999px; overflow: hidden; }
      .track.thick { height: 10px; }
      .fill {
        width: 100%; height: 100%; background: #facc15; border-radius: 999px; transform-origin: left center;
        transform: scaleX(0); animation-name: drain; animation-timing-function: linear; animation-fill-mode: both;
        will-change: transform;
      }
      .fill.low { background: #ef4444; }
      .secs { min-width: 30px; text-align: right; font-weight: 800; font-variant-numeric: tabular-nums; color: #facc15; }
      @keyframes drain { from { transform: scaleX(var(--from, 1)); } to { transform: scaleX(0); } }
    `,
  ],
})
export class CountdownBarComponent implements OnDestroy {
  /** ISO deadline. */
  until = input.required<string | null | undefined>();
  /** Full duration in seconds (bar is 100% at this many seconds left). */
  total = input(20);
  showSeconds = input(true);
  thick = input(false);
  expired = output<void>();

  private now = signal(Date.now());
  /** Snapshot taken whenever the deadline changes; restarts the CSS animation. */
  readonly runKey = signal(0);
  readonly startMs = signal(0);
  readonly startFraction = signal(1);

  private ticker?: ReturnType<typeof setInterval>;
  private endTimer?: ReturnType<typeof setTimeout>;

  private remainingMs = computed(() => {
    const u = this.until();
    return u ? Math.max(0, new Date(u).getTime() - this.now()) : 0;
  });
  readonly remaining = computed(() => Math.ceil(this.remainingMs() / 1000));
  readonly low = computed(() => this.remainingMs() < this.total() * 1000 * 0.3);

  constructor() {
    effect(() => this.restart(this.until(), this.total()));
  }

  private restart(until: string | null | undefined, total: number) {
    clearInterval(this.ticker);
    clearTimeout(this.endTimer);
    const left = until ? Math.max(0, new Date(until).getTime() - Date.now()) : 0;
    this.now.set(Date.now());
    this.startMs.set(left);
    this.startFraction.set(Math.min(1, left / (total * 1000)));
    this.runKey.update((k) => k + 1);
    if (!until) return;
    if (left <= 0) {
      queueMicrotask(() => this.expired.emit());
      return;
    }
    this.ticker = setInterval(() => this.now.set(Date.now()), 1000);
    this.endTimer = setTimeout(() => {
      clearInterval(this.ticker);
      this.now.set(Date.now());
      this.expired.emit();
    }, left);
  }

  ngOnDestroy(): void {
    clearInterval(this.ticker);
    clearTimeout(this.endTimer);
  }
}
