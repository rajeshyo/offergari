import { Component, OnDestroy, OnInit, computed, input, output, signal } from '@angular/core';

/** Shrinking progress bar for an absolute deadline (search window, bid timer, alert timer). */
@Component({
  selector: 'og-countdown-bar',
  standalone: true,
  template: `
    <div class="track" [class.thick]="thick()">
      <div class="fill" [class.low]="fraction() < 0.3" [style.width.%]="fraction() * 100"></div>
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
      .fill { height: 100%; background: #facc15; border-radius: 999px; transition: width 0.25s linear; }
      .fill.low { background: #ef4444; }
      .secs { min-width: 30px; text-align: right; font-weight: 800; font-variant-numeric: tabular-nums; color: #facc15; }
    `,
  ],
})
export class CountdownBarComponent implements OnInit, OnDestroy {
  /** ISO deadline. */
  until = input.required<string | null | undefined>();
  /** Full duration in seconds (bar is 100% at this many seconds left). */
  total = input(20);
  showSeconds = input(true);
  thick = input(false);
  expired = output<void>();

  private now = signal(Date.now());
  private timer?: ReturnType<typeof setInterval>;
  private fired = false;

  remainingMs = computed(() => {
    const u = this.until();
    return u ? Math.max(0, new Date(u).getTime() - this.now()) : 0;
  });
  remaining = computed(() => Math.ceil(this.remainingMs() / 1000));
  fraction = computed(() => Math.min(1, this.remainingMs() / (this.total() * 1000)));

  ngOnInit(): void {
    this.timer = setInterval(() => {
      this.now.set(Date.now());
      if (this.remainingMs() <= 0 && !this.fired) {
        this.fired = true;
        this.expired.emit();
      } else if (this.remainingMs() > 0) {
        this.fired = false;
      }
    }, 250);
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }
}
