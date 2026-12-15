import { AfterViewInit, Component, ElementRef, Input, OnChanges, OnDestroy, inject, output, signal, viewChild } from '@angular/core';
import type * as Maplibre from 'maplibre-gl';
import { LocationService } from '../core/location.service';
import { KOLKATA, MAP_STYLE, loadMaplibre, mapsSupported, pinElement, roadRoute } from '../core/map-loader';

type Pt = { lat: number; lng: number } | null | undefined;

/**
 * Small, non-interactive map preview with the pickup (green) and drop (red) pins and the route
 * line between them (road route; dashed straight line if the route server cannot be reached).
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
        @if (hint) { <span class="hint" [class.small]="small">{{ hint }}</span> }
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
      .hint.small { left: 8px; top: 8px; bottom: auto; transform: none; font-size: 11px; padding: 2px 8px; }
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
  /** Short preview (rider home): smaller pins, hint in the corner so the route stays visible. */
  get small() { return this.height < 140; }

  private el = viewChild<ElementRef<HTMLDivElement>>('el');
  private map: Maplibre.Map | null = null;
  private ml: typeof Maplibre | null = null;
  private markers: Maplibre.Marker[] = [];
  private routeSeq = 0;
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
        attributionControl: { compact: true },
      });
      this.map.on('load', () => {
        this.el()?.nativeElement.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show'); // map credit starts folded (tap ⓘ)
        this.draw();
      });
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
      this.markers.push(new ml.Marker({ element: pinElement(kind, this.small ? 20 : 26), anchor: 'bottom' }).setLngLat([p.lng, p.lat]).addTo(map));
    }
    const seq = ++this.routeSeq;
    if (pts.length === 2) {
      const a = pts[0][0];
      const b = pts[1][0];
      // Straight dashed line at once; swapped for the road route when it arrives.
      this.setRoute([[a.lng, a.lat], [b.lng, b.lat]], false);
      this.fit([[a.lng, a.lat], [b.lng, b.lat]]);
      roadRoute(a, b).then((road) => {
        if (!road || seq !== this.routeSeq || this.map !== map) return;
        this.setRoute(road, true);
        this.fit(road);
      });
    } else {
      this.setRoute(null, false);
      if (pts.length === 1) map.jumpTo({ center: [pts[0][0].lng, pts[0][0].lat], zoom: 16 });
    }
  }

  private fit(coords: [number, number][]) {
    const ml = this.ml;
    if (!this.map || !ml) return;
    const b = new ml.LngLatBounds();
    coords.forEach((c) => b.extend(c));
    this.map.fitBounds(b, { padding: this.small ? { top: 30, bottom: 20, left: 30, right: 30 } : { top: 46, bottom: 30, left: 40, right: 40 }, maxZoom: 16, duration: 0 });
  }

  /** Draw (or clear, with null) the route line under the pins. road=false → dashed straight line. */
  private setRoute(coords: [number, number][] | null, road: boolean) {
    const map = this.map;
    if (!map) return;
    const data = {
      type: 'Feature' as const,
      properties: {},
      geometry: { type: 'LineString' as const, coordinates: coords ?? [] },
    };
    const src = map.getSource('route') as Maplibre.GeoJSONSource | undefined;
    if (src) src.setData(data);
    else {
      map.addSource('route', { type: 'geojson', data });
      map.addLayer({ id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0f172a', 'line-width': 7, 'line-opacity': 0.6 } });
      map.addLayer({ id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#facc15', 'line-width': 4 } });
    }
    map.setPaintProperty('route-line', 'line-dasharray', road ? [1, 0] : [2, 1.5]);
    map.setLayoutProperty('route-casing', 'visibility', road ? 'visible' : 'none');
  }
}
