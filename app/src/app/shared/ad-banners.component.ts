import { Component, DestroyRef, ElementRef, Input, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { ApiService } from '../core/api.service';
import { openExternal } from '../core/util';

interface Banner {
  _id: string;
  title: string;
  link: string;
  imageUrl: string;
}

const SLIDE_MS = 4000;
const RESUME_MS = 6000;
const REFRESH_MS = 2 * 60 * 1000;

/**
 * Small auto-sliding advertisement strip (rider home + driver dashboard). Banners, links and order are managed in
 * Admin -> Ad Banners. Swipe works natively (CSS scroll-snap, smooth on old phones); tapping opens
 * the link in the phone's browser. Hidden when there are no active banners.
 */
@Component({
  selector: 'og-ad-banners',
  standalone: true,
  template: `
    @if (items().length) {
      <div class="ads" role="region" aria-label="Offers">
        <div class="track" #track (scroll)="onScroll()" (touchstart)="pause()" (pointerdown)="pause()">
          @for (b of slides(); track $index; let i = $index) {
            <button type="button" class="slide" (click)="open(b)" [attr.aria-label]="b.title || 'Ad'">
              <img [src]="b.imageUrl" [alt]="b.title" [attr.loading]="i === 0 ? 'eager' : 'lazy'" decoding="async" draggable="false" />
            </button>
          }
        </div>
        <span class="tag">Ad</span>
        @if (items().length > 1) {
          <div class="dots">
            @for (b of items(); track b._id; let i = $index) {
              <i [class.on]="i === index()"></i>
            }
          </div>
        }
      </div>
    }
  `,
  styles: [
    `
      :host { display: block; }
      .ads { position: relative; border-radius: 16px; overflow: hidden; background: #1f2937; aspect-ratio: 4 / 1; }
      .track { display: flex; height: 100%; overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
      .track::-webkit-scrollbar { display: none; }
      .slide { flex: 0 0 100%; height: 100%; scroll-snap-align: start; padding: 0; background: none; border: 0; }
      .slide img { width: 100%; height: 100%; object-fit: cover; display: block; user-select: none; }
      .tag { position: absolute; top: 6px; right: 6px; background: rgba(0, 0, 0, 0.55); color: #e5e7eb; font-size: 10px; font-weight: 700;
        padding: 1px 6px; border-radius: 6px; pointer-events: none; }
      .dots { position: absolute; bottom: 6px; left: 0; right: 0; display: flex; justify-content: center; gap: 5px; pointer-events: none; }
      .dots i { width: 6px; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.5); transition: width 0.2s; }
      .dots i.on { width: 16px; background: #facc15; }
    `,
  ],
})
export class AdBannersComponent implements OnInit {
  private api = inject(ApiService);
  private destroyRef = inject(DestroyRef);
  private track = viewChild<ElementRef<HTMLDivElement>>('track');
  /** Which screen this is on; the admin can target banners at riders, drivers or both. */
  @Input() for: 'rider' | 'driver' = 'rider';

  readonly items = signal<Banner[]>([]);
  /** Slides on screen: the banners plus a copy of the first at the end, so the strip always moves forward and loops seamlessly. */
  readonly slides = computed(() => (this.items().length > 1 ? [...this.items(), this.items()[0]] : this.items()));
  readonly index = signal(0);
  private timer: ReturnType<typeof setInterval> | null = null;
  private resumeTimer: ReturnType<typeof setTimeout> | null = null;
  private raf = 0;

  ngOnInit() {
    void this.load();
    // The home screens stay open for the whole session, so pick up admin changes (new links,
    // new or removed banners) every couple of minutes and whenever the app comes back to the front.
    const refresh = setInterval(() => !document.hidden && this.load(), REFRESH_MS);
    const onVis = () => {
      if (document.hidden) return this.stop();
      this.start();
      void this.load();
    };
    document.addEventListener('visibilitychange', onVis);
    this.destroyRef.onDestroy(() => {
      this.stop();
      clearInterval(refresh);
      if (this.resumeTimer) clearTimeout(this.resumeTimer);
      document.removeEventListener('visibilitychange', onVis);
    });
  }

  private async load() {
    try {
      const { items } = await this.api.get<{ items: Banner[] }>(`/api/banners?for=${this.for}`);
      const next = items.map((b) => ({ ...b, imageUrl: this.api.baseUrl + b.imageUrl }));
      if (JSON.stringify(next) === JSON.stringify(this.items())) return; // nothing changed: keep sliding smoothly
      const countChanged = next.length !== this.items().length;
      this.items.set(next);
      if (countChanged) {
        this.index.set(0);
        const el = this.track()?.nativeElement;
        if (el) el.scrollLeft = 0;
      }
      if (!this.timer) this.start();
    } catch {
      /* offline / no banners: keep what is on screen */
    }
  }

  private start() {
    this.stop();
    if (this.items().length < 2) return;
    this.timer = setInterval(() => this.go(this.index() + 1), SLIDE_MS);
  }

  private stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** The rider is swiping: stop auto-sliding for a moment. */
  pause() {
    this.stop();
    if (this.resumeTimer) clearTimeout(this.resumeTimer);
    this.resumeTimer = setTimeout(() => this.start(), RESUME_MS);
  }

  private go(i: number) {
    const el = this.track()?.nativeElement;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' });
  }

  onScroll() {
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame(() => {
      const el = this.track()?.nativeElement;
      if (!el || !el.clientWidth) return;
      const n = this.items().length;
      const pos = Math.round(el.scrollLeft / el.clientWidth);
      // Arrived on the copy of the first banner: jump back to the real one (looks identical).
      if (n > 1 && pos === n && Math.abs(el.scrollLeft - n * el.clientWidth) < 2) el.scrollLeft = 0;
      this.index.set(n ? pos % n : 0);
    });
  }

  open(b: Banner) {
    if (!b.link) {
      void this.load(); // the admin may have just added a link: the next tap will open it
      return;
    }
    void this.api.post(`/api/banners/${b._id}/click`).catch(() => undefined);
    void openExternal(b.link);
  }
}
