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
            <path d="M12 18q0-4 4-4h80q5 0 6 4l1 4H12z" [attr.fill]="roofColor()" />
            <rect x="15" y="22" width="3" height="28" fill="#9ca3af" />
            <rect x="62" y="22" width="2.6" height="28" fill="#9ca3af" />
            <path d="M92 22h9l9 26h-6z" [attr.fill]="'url(#' + uid + 'glass)'" opacity=".9" />
            <path d="M12 64V52q0-4 4-4h74l8-1q8 0 11 7l2 6q0 4-4 4H15q-3 0-3-2z" [attr.fill]="bodyColor()" />
            <path d="M12 52q0-4 4-4h74l8-1q8 0 11 7l-97 1z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <path d="M18 48h44v-6q0-3-3-3H21q-3 0-3 3z" fill="#7c2d12" />
            <path d="M18 54h44" stroke="#fff" stroke-opacity=".35" stroke-width="1.4" />
            <path d="M76 47h14l-2-9h-9z" fill="#111827" opacity=".75" />
            <path d="M86 34l8-2" stroke="#111827" stroke-width="3" stroke-linecap="round" />
            <circle cx="109" cy="55" r="3" fill="#fff7cd" class="lamp" />
            <rect x="10" y="52" width="3" height="6" rx="1" fill="#ef4444" />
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
            <!-- electric scooter with rider -->
            <path d="M14 63q-3-17 12-21h26l5 21z" fill="#0d9488" />
            <path d="M14 63q-3-17 12-21h26l1 3H27q-10 2-12 12z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <path d="M48 60h26l4-4h-30z" fill="#115e59" />
            <path d="M74 60l6-22q2-6 8-8l3 3q-5 3-6 8l-4 19z" fill="#14b8a6" />
            <path d="M22 42h30q2-5-3-6H26q-6 1-4 6z" fill="#111827" />
            <path d="M84 27l10-4" stroke="#111827" stroke-width="3.5" stroke-linecap="round" />
            <circle cx="93" cy="33" r="3.4" fill="#fde68a" class="lamp" />
            <rect x="15" y="50" width="4" height="5" rx="1" fill="#ef4444" />
            <rect x="26" y="52" width="16" height="7" rx="2" fill="#16a34a" />
            <text x="34" y="57.6" text-anchor="middle" font-size="5.4" font-weight="900" fill="#fff" font-family="Arial">EV</text>
            <path class="bolt" d="M64 49l-4 6h3l-2 5 6-7h-3l2-4z" fill="#facc15" />
            <!-- rider -->
            <path d="M40 40l6-16 10 2-3 14z" fill="#0f766e" />
            <path d="M54 26l14 4 16-5" fill="none" stroke="#0f766e" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M42 42l14 2 6 12" fill="none" stroke="#1f2937" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="50" cy="16" r="7.5" fill="#22c55e" />
            <path d="M45 15h11v4H45z" fill="#111827" opacity=".75" />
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
          @case ('toto') {
            <rect x="34" y="5" width="34" height="9" rx="2" fill="#facc15" />
            <text x="51" y="11.8" text-anchor="middle" font-size="6" font-weight="900" fill="#14532d" font-family="Arial">RESERVE</text>
            <!-- family on the bench -->
            <g class="riders">
              <circle cx="27" cy="32" r="4.4" fill="#fbbf24" /><rect x="22.5" y="36" width="9" height="6" rx="2.5" fill="#f97316" />
              <circle cx="40" cy="33" r="3.6" fill="#fde68a" /><rect x="36.5" y="36.5" width="7" height="5.5" rx="2.5" fill="#ec4899" />
              <circle cx="52" cy="32" r="4.4" fill="#fbbf24" /><rect x="47.5" y="36" width="9" height="6" rx="2.5" fill="#3b82f6" />
            </g>
            <!-- key = whole toto is yours -->
            <g transform="translate(70 54)"><circle r="3.4" fill="none" stroke="#facc15" stroke-width="1.8" /><path d="M3 0h8M8 0v3M10.5 0v2.5" stroke="#facc15" stroke-width="1.8" stroke-linecap="round" /></g>
          }
          @case ('share') {
            <rect x="38" y="5" width="26" height="9" rx="2" fill="#facc15" />
            <text x="51" y="11.8" text-anchor="middle" font-size="6" font-weight="900" fill="#1e3a8a" font-family="Arial">SHARE</text>
            <!-- strangers sharing seats -->
            <g class="riders">
              <circle cx="25" cy="32" r="4" fill="#fbbf24" /><rect x="21" y="35.5" width="8" height="6.5" rx="2.5" fill="#f43f5e" />
              <circle cx="35.5" cy="32" r="4" fill="#fde68a" /><rect x="31.5" y="35.5" width="8" height="6.5" rx="2.5" fill="#22c55e" />
              <circle cx="46" cy="32" r="4" fill="#fbbf24" /><rect x="42" y="35.5" width="8" height="6.5" rx="2.5" fill="#a855f7" />
              <circle cx="56.5" cy="32" r="4" fill="#d6a06b" /><rect x="52.5" y="35.5" width="8" height="6.5" rx="2.5" fill="#f59e0b" />
            </g>
            <g fill="#fff" opacity=".9">
              <rect x="22" y="56" width="6" height="4" rx="1" /><rect x="31" y="56" width="6" height="4" rx="1" />
              <rect x="40" y="56" width="6" height="4" rx="1" /><rect x="49" y="56" width="6" height="4" rx="1" />
            </g>
          }
          @case ('auto') {
            <!-- Kolkata auto rickshaw: green canopy with open side, yellow body, small single front wheel -->
            <path d="M16 48V28q0-18 26-18h38q15 0 20 13l3 7h-9l-3-4H25v22z" fill="#15803d" />
            <path d="M18 26q2-14 24-14h38q12 0 17 9z" fill="#fff" opacity=".14" />
            <path d="M25 26h66l3 4v18H25z" fill="#1f2937" />
            <path d="M94 30h9l6 18h-11z" [attr.fill]="'url(#' + uid + 'glass)'" />
            <path d="M30 44h24v-6q0-3-3-3H33q-3 0-3 3z" fill="#7c2d12" />
            <circle cx="74" cy="33" r="4.4" fill="#fbbf24" />
            <path d="M70 37h8l2 9H68z" fill="#0ea5e9" />
            <path d="M78 40l11-3" stroke="#111827" stroke-width="2.6" stroke-linecap="round" />
            <path d="M14 64V52q0-4 4-4h82q6 0 9 5l3 7q1 4-3 4h-6l-6-6H42l-4 6z" fill="#facc15" />
            <path d="M14 52q0-4 4-4h82q6 0 9 5l-95 1z" [attr.fill]="'url(#' + uid + 'shine)'" />
            <path d="M14 56h40" stroke="#15803d" stroke-width="3.5" />
            <path d="M100 48q6 0 8 6" stroke="#15803d" stroke-width="3" fill="none" />
            <circle cx="110" cy="55" r="3" fill="#fff7cd" class="lamp" />
            <rect x="12" y="51" width="4" height="5" rx="1" fill="#ef4444" />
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
          <g class="wheel" style="transform-origin: 86px 66px"><circle cx="86" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M86 59v14M79 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
        }
        @case ('toto') {
          <g class="wheel" style="transform-origin: 30px 66px"><circle cx="30" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M30 59v14M23 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
          <g class="wheel" style="transform-origin: 96px 66px"><circle cx="96" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M96 59v14M89 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
        }
        @case ('share') {
          <g class="wheel" style="transform-origin: 30px 66px"><circle cx="30" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M30 59v14M23 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
          <g class="wheel" style="transform-origin: 96px 66px"><circle cx="96" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M96 59v14M89 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
        }
        @case ('auto') {
          <g class="wheel" style="transform-origin: 34px 66px"><circle cx="34" cy="66" r="10" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M34 59v14M27 66h14" stroke="#6b7280" stroke-width="1.6" /></g>
          <g class="wheel" style="transform-origin: 100px 68px"><circle cx="100" cy="68" r="8" [attr.fill]="'url(#' + uid + 'tyre)'" /><path d="M100 63v10M95 68h10" stroke="#6b7280" stroke-width="1.6" /></g>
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
