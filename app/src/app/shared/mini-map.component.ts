import { AfterViewInit, Component, ElementRef, Input, OnChanges, OnDestroy, inject, output, signal, viewChild } from '@angular/core';
import type * as Maplibre from 'maplibre-gl';
import { LocationService } from '../core/location.service';
import { KOLKATA, MAP_STYLE, loadMaplibre, mapsSupported, pinElement } from '../core/map-loader';

type Pt = { lat: number; lng: number } | null | undefined;

/**
 * Small, non-interactive map preview with the pickup (green) and drop (red) pins.
 * Used on the rider home (tap = adjust on the big map) and the driver trip card.
 * Free OpenStreetMap map; hides itself if the phone cannot draw maps.
 */
@Component({
  selector: 'og-mini-map',
  standalone: true,
  template: `
    @if (!failed()) {
      <div class="box" [style.height.px]="height" (click)="tap.emit()">
        <div #el class="map"></div>
        @if (hint) { <span class="hint">{{ hint }}</span> }
      </div>
    }
  `,
  styles: [
    `
      :host { display: block; }
      .box { position: relative; border-radius: 16px; overflow: hidden; background: #1f2937; }
      .map { position: absolute; inset: 0; }
      .hint { position: absolute; left: 50%; bottom: 8px; transform: translateX(-50%); background: rgba(17, 24, 39, 0.85); color: #fff;
        font-size: 12px; padding: 4px 12px; border-radius: 12px; white-space: nowrap; pointer-events: none; }
    `,
  ],
})
export class MiniMapComponent implements AfterViewInit, OnChanges, OnDestroy {
  private location = inject(LocationService);
  @Input() pickup: Pt;
  @Input() drop: Pt;
  @Input() height = 170;
  @Input() hint = '';
  readonly tap = output<void>();

  private el = viewChild<ElementRef<HTMLDivElement>>('el');
  private map: Maplibre.Map | null = null;
  private ml: typeof Maplibre | null = null;
  private markers: Maplibre.Marker[] = [];
  readonly failed = signal(!mapsSupported());

  async ngAfterViewInit() {
    if (this.failed()) return;
    try {
      this.ml = await loadMaplibre();
      const el = this.el()?.nativeElement;
      if (!el) return;
      const at = this.pickup ?? this.drop ?? this.location.lastKnown ?? KOLKATA;
      this.map = new this.ml.Map({
        container: el,
        style: MAP_STYLE,
        center: [at.lng, at.lat],
        zoom: 15,
        interactive: false,
        attributionControl: { compact: false },
      });
      this.map.on('load', () => this.draw());
    } catch {
      this.failed.set(true);
    }
  }

  ngOnChanges() {
    if (this.map?.loaded()) this.draw();
  }

  ngOnDestroy() {
    this.map?.remove();
  }

  private draw() {
    const map = this.map;
    const ml = this.ml;
    if (!map || !ml) return;
    map.resize();
    this.markers.forEach((m) => m.remove());
    this.markers = [];
    const pts: Array<[NonNullable<Pt>, 'pickup' | 'drop']> = [];
    if (this.pickup) pts.push([this.pickup, 'pickup']);
    if (this.drop) pts.push([this.drop, 'drop']);
    for (const [p, kind] of pts) {
      this.markers.push(new ml.Marker({ element: pinElement(kind, 26), anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map));
    }
    if (pts.length === 2) {
      const b = new ml.LngLatBounds();
      pts.forEach(([p]) => b.extend([p.lng, p.lat]));
      map.fitBounds(b, { padding: { top: 46, bottom: 30, left: 40, right: 40 }, maxZoom: 16, duration: 0 });
    } else if (pts.length === 1) {
      map.jumpTo({ center: [pts[0][0].lng, pts[0][0].lat], zoom: 16 });
    }
  }
}
