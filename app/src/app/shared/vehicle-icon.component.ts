import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { VehicleType } from '../core/models';

type Kind = 'bike' | 'ebike' | 'cab' | 'cabac' | 'cabxl' | 'toto' | 'share' | 'auto';

const KIND: Partial<Record<VehicleType, Kind>> = {
  BIKE: 'bike',
  E_BIKE: 'ebike',
  CAB: 'cab',
  CAB_AC: 'cabac',
  CAB_XL: 'cabxl',
  TOTO_PERSONAL: 'toto',
  TOTO_SHARING: 'share',
  AUTO: 'auto',
};

/**
 * Illustrated side-view vehicle (SVG) with motion:
 *  - always: soft idle bob + shadow
 *  - moving=true: spinning wheels, body bounce, speed lines and a scrolling road
 */
@Component({
  selector: 'og-vehicle-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg
      viewBox="0 0 120 84"
      [class]="'v ' + kind()"
      [class.moving]="moving()"
      [style.width.px]="size()"
      [style.height.px]="size() * 0.7"
      aria-hidden="true"
    >
      <defs>
        <radialGradient [attr.id]="uid + 'tyre'" cx=".5" cy=".5" r=".5">
          <stop offset=".62" stop-color="#d1d5db" />
          <stop offset=".66" stop-color="#111827" />
          <stop offset="1" stop-color="#030712" />
        </radialGradient>
        <linearGradient [attr.id]="uid + 'glass'" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#e0f2fe" />
          <stop offset="1" stop-color="#7dd3fc" />
        </linearGradient>
        <linearGradient [attr.id]="uid + 'shine'" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".55" />
          <stop offset=".5" stop-color="#fff" stop-opacity="0" />
        </linearGradient>
      </defs>

      <!-- road -->
      <g class="road">
        <line x1="-20" y1="79" x2="140" y2="79" stroke="#374151" stroke-width="2" />
        <line class="dash" x1="-20" y1="79" x2="160" y2="79" stroke="#facc15" stroke-width="2" stroke-dasharray="10 12" />
      </g>
      <ellipse class="shadow" cx="60" cy="76" rx="46" ry="4" fill="#000" opacity=".35" />
      <g class="speed" stroke="#facc15" stroke-linecap="round">
        <line x1="2" y1="36" x2="16" y2="36" stroke-width="2.5" />
        <line x1="6" y1="46" x2="24" y2="46" stroke-width="2" />
        <line x1="0" y1="56" x2="12" y2="56" stroke-width="2.5" />
      </g>

      <g class="body">
        @if (kind() === 'toto' || kind() === 'share') {
            <!-- Kolkata toto (e-rickshaw) -->
            <path d="M16 20q0-4 4-4h78q4 0 4 4v6H16z" [attr.fill]="roofColor()" />
            <rect x="20" y="26" width="3.5" height="22" [attr.fill]="roofColor()" />
            <rect x="68" y="26" width="3" height="22" [attr.fill]="roofColor()" />
            <path d="M92 26h8l8 22h-6z" [attr.fill]="'url(#' + uid + 'glass)'" opacity=".9" />
            <path d="M12 62V52q0-5 5-5h88q5 0 5 5v10q0 3-3 3H15q-3 0-3-3z" [attr.fill]="bodyColor()" />
            <path d="M12 52q0-5 5-5h88q5 0 5 5v2H12z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <rect x="26" y="34" width="38" height="13" rx="3" fill="#7c2d12" />
            <path d="M74 47h16l-2-10h-10z" fill="#111827" opacity=".7" />
            <circle cx="108" cy="54" r="3" fill="#fff7cd" class="lamp" />
            <rect x="11" y="52" width="3" height="5" rx="1" fill="#ef4444" />
        }
        @switch (kind()) {
          @case ('bike') {
            <!-- motorbike with rider -->
            <path d="M16 58q10-14 24-4" fill="none" stroke="#b91c1c" stroke-width="4" stroke-linecap="round" />
            <path d="M28 66 L46 48 L74 48 L92 66" fill="none" stroke="#374151" stroke-width="4.5" stroke-linejoin="round" />
            <rect x="50" y="48" width="22" height="13" rx="3" fill="#4b5563" />
            <path d="M30 61h32" stroke="#d1d5db" stroke-width="3.5" stroke-linecap="round" />
            <path d="M56 36q8-8 22-3l3 12H56z" fill="#dc2626" />
            <path d="M56 36q8-8 22-3l1 4H57z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <path d="M34 40l22-2v7H36q-4-1-2-5z" fill="#111827" />
            <path d="M92 66 L83 30" stroke="#9ca3af" stroke-width="3.5" stroke-linecap="round" />
            <path d="M77 27l11 2" stroke="#111827" stroke-width="3.5" stroke-linecap="round" />
            <circle cx="89" cy="37" r="4" fill="#fde68a" class="lamp" />
            <!-- rider -->
            <path d="M44 38l8-16 12 2-4 14z" fill="#1e3a8a" />
            <path d="M60 24l14 6" stroke="#1e3a8a" stroke-width="5" stroke-linecap="round" />
            <path d="M48 40l12 4 2 12" fill="none" stroke="#1f2937" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="56" cy="15" r="8" fill="#facc15" />
            <path d="M50 14h13v4H50z" fill="#111827" opacity=".75" />
          }
          @case ('ebike') {
            <!-- electric scooter -->
            <path d="M18 60q0-18 22-18l18 2q4 8 0 16z" fill="#0d9488" />
            <path d="M18 60q0-18 22-18l18 2 1 3-20-1q-16 0-19 12z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <rect x="52" y="56" width="32" height="6" rx="3" fill="#0f766e" />
            <path d="M26 40h26q3-5-2-6H30q-6 1-4 6z" fill="#111827" />
            <path d="M80 62l8-36h6l-8 36z" fill="#14b8a6" />
            <path d="M84 22l14-3" stroke="#111827" stroke-width="3.5" stroke-linecap="round" />
            <circle cx="95" cy="30" r="3.6" fill="#fde68a" class="lamp" />
            <path class="bolt" d="M40 44l-6 9h5l-3 7 8-10h-5l3-6z" fill="#facc15" />
          }
          @case ('cab') {
            <!-- Kolkata yellow taxi -->
            <path d="M8 66V52q0-5 6-6l16-3 11-14q2-3 6-3h30q4 0 6 3l10 14 14 3q6 1 6 7v13z" fill="#facc15" />
            <path d="M8 52q0-5 6-6l16-3 11-14q2-3 6-3h30q4 0 6 3l10 14-60 1z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <path d="M45 30h14v13H35z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <path d="M63 30h14q2 0 3 2l8 11H63z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <rect x="52" y="17" width="18" height="8" rx="2" fill="#111827" />
            <text x="61" y="23.4" text-anchor="middle" font-size="5.6" font-weight="900" fill="#facc15" font-family="Arial">TAXI</text>
            <rect x="8" y="55" width="104" height="2.5" fill="#111827" opacity=".8" />
            <path d="M61 44v20" stroke="#a16207" stroke-width="1.2" />
            <rect x="104" y="58" width="10" height="5" rx="2" fill="#d1d5db" />
            <rect x="6" y="58" width="8" height="5" rx="2" fill="#d1d5db" />
            <circle cx="108" cy="51" r="3.2" fill="#fff7cd" class="lamp" />
            <rect x="8" y="48" width="4" height="5" rx="1" fill="#ef4444" />
          }
          @case ('cabac') {
            <!-- AC cab: white sedan, blue stripe, roof sign with snowflake -->
            <path d="M8 66V52q0-5 6-6l16-3 11-14q2-3 6-3h30q4 0 6 3l10 14 14 3q6 1 6 7v13z" fill="#f1f5f9" />
            <path d="M8 52q0-5 6-6l16-3 11-14q2-3 6-3h30q4 0 6 3l10 14-60 1z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <path d="M45 30h14v13H35z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <path d="M63 30h14q2 0 3 2l8 11H63z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <rect x="8" y="53" width="104" height="4" fill="#2563eb" />
            <path d="M61 44v20" stroke="#94a3b8" stroke-width="1.2" />
            <rect x="50" y="15" width="22" height="10" rx="2.5" fill="#1d4ed8" />
            <g stroke="#fff" stroke-width="1.1" stroke-linecap="round">
              <path d="M56 17v6M53.4 18.5l5.2 3M53.4 21.5l5.2-3" />
            </g>
            <text x="66" y="22.8" text-anchor="middle" font-size="6" font-weight="900" fill="#fff" font-family="Arial">AC</text>
            <rect x="104" y="58" width="10" height="5" rx="2" fill="#cbd5e1" />
            <rect x="6" y="58" width="8" height="5" rx="2" fill="#cbd5e1" />
            <circle cx="108" cy="50" r="3.2" fill="#fff7cd" class="lamp" />
            <rect x="8" y="47" width="4" height="5" rx="1" fill="#ef4444" />
          }
          @case ('cabxl') {
            <!-- XL cab: tall 6-seat SUV, roof rail, three windows -->
            <path d="M6 66V44q0-5 5-6l9-2 7-16q2-5 8-5h54q5 0 7 4l11 17 9 2q6 1 6 8v20z" fill="#1e40af" />
            <path d="M6 44q0-5 5-6l9-2 7-16q2-5 8-5h54q5 0 7 4l11 17-101 2z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <rect x="30" y="10" width="62" height="3" rx="1.5" fill="#0f172a" />
            <path d="M33 20h17v15H27z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <rect x="53" y="20" width="18" height="15" rx="1" [attr.fill]="'url(#' + uid + 'glass)'" />
            <path d="M74 20h14q2 0 3 2l8 13H74z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <path d="M51.5 36v28M72.5 36v28" stroke="#1e3a8a" stroke-width="1.2" />
            <rect x="6" y="50" width="106" height="2.5" fill="#facc15" />
            <rect x="34" y="40" width="14" height="8" rx="2" fill="#facc15" />
            <text x="41" y="46.3" text-anchor="middle" font-size="6" font-weight="900" fill="#1e3a8a" font-family="Arial">XL</text>
            <rect x="104" y="58" width="10" height="5" rx="2" fill="#94a3b8" />
            <rect x="4" y="58" width="8" height="5" rx="2" fill="#94a3b8" />
            <circle cx="109" cy="46" r="3.4" fill="#fff7cd" class="lamp" />
            <rect x="6" y="42" width="4" height="6" rx="1" fill="#ef4444" />
          }
          @case ('share') {
            <!-- shared riders -->
            <g class="riders">
              <circle cx="34" cy="31" r="4.2" fill="#fbbf24" /><rect x="30" y="35" width="8.5" height="9" rx="3" fill="#f43f5e" />
              <circle cx="46" cy="31" r="4.2" fill="#fde68a" /><rect x="42" y="35" width="8.5" height="9" rx="3" fill="#22c55e" />
              <circle cx="58" cy="31" r="4.2" fill="#fbbf24" /><rect x="54" y="35" width="8.5" height="9" rx="3" fill="#a855f7" />
            </g>
          }
          @case ('auto') {
            <!-- Kolkata auto rickshaw (green & yellow) -->
            <path d="M20 40l2-12q3-13 22-13h36q12 0 16 12l3 13z" fill="#15803d" />
            <path d="M20 40l2-12q3-13 22-13h36q12 0 16 12l1 3H21z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <path d="M16 64V46q0-6 8-6h76q6 0 9 8l3 10q1 6-5 6z" fill="#facc15" />
            <path d="M28 41h46v15H28z" fill="#1f2937" opacity=".75" />
            <path d="M36 44h22v8H36z" fill="#78350f" />
            <path d="M86 18l9 12-6 10h-4z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <rect x="16" y="57" width="96" height="2.5" fill="#15803d" />
            <circle cx="108" cy="49" r="3.2" fill="#fff7cd" class="lamp" />
            <rect x="15" y="46" width="4" height="5" rx="1" fill="#ef4444" />
          }
        }
      </g>

      <!-- wheels -->
      @switch (kind()) {
        @case ('bike') {
          <g class="wheel" style="transform-origin: 28px 66px"><circle cx="28" cy="66" r="12" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M28 57v18M19 66h18" stroke="#6b7280" stroke-width="1.6" /></g>
          <g class="wheel" style="transform-origin: 92px 66px"><circle cx="92" cy="66" r="12" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M92 57v18M83 66h18" stroke="#6b7280" stroke-width="1.6" /></g>
        }
        @case ('ebike') {
          <g class="wheel" style="transform-origin: 30px 66px"><circle cx="30" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M30 59v14M23 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
          <g class="wheel" style="transform-origin: 88px 66px"><circle cx="88" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M88 59v14M81 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
        }
        @default {
          <g class="wheel" style="transform-origin: 32px 66px"><circle cx="32" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M32 59v14M25 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
          <g class="wheel" style="transform-origin: 92px 66px"><circle cx="92" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M92 59v14M85 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
        }
      }

    </svg>
  `,
  styles: [
    `
      :host { display: inline-block; line-height: 0; }
      svg { overflow: visible; }
      .body { transform-box: view-box; transform-origin: 60px 70px; animation: idle 3.2s ease-in-out 2; }
      .shadow { transform-box: fill-box; transform-origin: center; animation: shadow 3.2s ease-in-out 2; }
      .speed { opacity: 0; }
      .road { opacity: 0; transition: opacity .3s; }
      .lamp { animation: none; }
      .riders { animation: none; }

      .moving .body { animation: bounce .42s ease-in-out 12; }
      .moving .shadow { animation: none; }
      .moving .wheel { animation: spin .5s linear 10; }
      .moving .speed { animation: speed .6s linear 8; }
      .moving .road { opacity: 1; }
      .moving .dash { animation: road .5s linear 10; }
      .moving .lamp { animation: lamp 1.2s ease-in-out 4; }
      .moving .bolt { animation: lamp .8s ease-in-out 6; }
      .moving .riders { animation: bounce .42s ease-in-out 12 reverse; }

      @keyframes idle { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1.6px); } }
      @keyframes shadow { 0%, 100% { transform: scaleX(1); } 50% { transform: scaleX(.92); } }
      @keyframes bounce { 0%, 100% { transform: translateY(0) rotate(0); } 50% { transform: translateY(-1.8px) rotate(-.6deg); } }
      @keyframes spin { to { transform: rotate(360deg); } }
      @keyframes road { to { stroke-dashoffset: 22; } }
      @keyframes speed { 0% { opacity: 0; transform: translateX(14px); } 30% { opacity: .9; } 100% { opacity: 0; transform: translateX(-12px); } }
      @keyframes lamp { 0%, 100% { opacity: 1; } 50% { opacity: .45; } }
      @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
    `,
  ],
})
export class VehicleIconComponent {
  private static seq = 0;
  readonly uid = `vi${++VehicleIconComponent.seq}`;
  type = input<VehicleType | null | undefined>('BIKE');
  moving = input(false);
  size = input(96);
  kind = computed<Kind>(() => KIND[this.type() as VehicleType] ?? 'toto');
  bodyColor = computed(() => (this.kind() === 'share' ? '#2563eb' : '#16a34a'));
  roofColor = computed(() => (this.kind() === 'share' ? '#1e3a8a' : '#14532d'));
}
