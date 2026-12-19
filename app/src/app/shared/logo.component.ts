import { Component, input } from '@angular/core';
import { TranslatePipe } from '../core/i18n.service';

/**
 * OfferGari brand: navy location pin with a yellow swoosh ring and a steering wheel
 * holding a ₹ in the hub, plus the "Offer" + "Gari" wordmark and tagline.
 * Same artwork as resources/logo-mark.svg / src/assets/icon/favicon.svg.
 *
 *  - onDark (default): "Offer" in white, pin gets a thin light edge so it reads on dark screens.
 *  - onDark=false: original colours ("Offer" in navy) for light backgrounds.
 *  - animate: gentle wheel turn + shine, used on splash / login / headers.
 */
@Component({
  selector: 'og-logo',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    <div class="logo" [class.stacked]="stacked()" [class.dark]="onDark()" [class.anim]="animate()" [style.--size.px]="size()">
      <svg class="mark" viewBox="0 0 100 125" aria-hidden="true">
        <defs>
          <linearGradient id="ogPin" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#16285a" />
            <stop offset="1" stop-color="#0b1b3f" />
          </linearGradient>
          <linearGradient id="ogGold" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#ffe066" />
            <stop offset=".55" stop-color="#facc15" />
            <stop offset="1" stop-color="#eab308" />
          </linearGradient>
        </defs>
        <path
          class="pin"
          d="M50 4C24.6 4 4 24.6 4 50c0 30 46 71 46 71s46-41 46-71C96 24.6 75.4 4 50 4z"
          fill="url(#ogPin)"
        />
        <circle cx="50" cy="50" r="35" fill="none" stroke="url(#ogGold)" stroke-width="8" />
        <path d="M17 61c4 20 18 36 33 54-3-14-11-27-19-43-3-5-6-10-7-14z" fill="url(#ogGold)" />
        <g class="wheel">
          <circle cx="50" cy="50" r="24" fill="none" stroke="#2b3a63" stroke-width="7" />
          <g stroke="url(#ogGold)" stroke-width="5.5" stroke-linecap="round">
            <line x1="41" y1="41" x2="28.5" y2="28.5" />
            <line x1="59" y1="41" x2="71.5" y2="28.5" />
            <line x1="41" y1="59" x2="28.5" y2="71.5" />
            <line x1="59" y1="59" x2="71.5" y2="71.5" />
          </g>
        </g>
        <circle cx="50" cy="50" r="12.5" fill="#0b1b3f" stroke="url(#ogGold)" stroke-width="3.2" />
        <text x="50" y="56.6" text-anchor="middle" font-size="18" font-weight="900" fill="#facc15" font-family="Arial, Helvetica, sans-serif">₹</text>
      </svg>
      @if (showText()) {
        <div class="words">
          <div class="name"><span class="offer">Offer</span><span class="gari">Gari</span></div>
          @if (tagline()) {
            <div class="tag">{{ 'logo.tagline' | t }}</div>
          }
          @if (notice()) {
            <div class="notice">{{ 'logo.playStoreSoon' | t }}</div>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host { display: inline-block; }
      .logo { display: inline-flex; align-items: center; gap: calc(var(--size) * 0.22); }
      .logo.stacked { flex-direction: column; text-align: center; gap: calc(var(--size) * 0.14); }
      .mark { height: var(--size); width: calc(var(--size) * 0.8); overflow: visible;
        filter: drop-shadow(0 4px 10px rgba(250, 204, 21, 0.28)); }
      .dark .pin { stroke: rgba(255, 255, 255, 0.85); stroke-width: 2.5; paint-order: stroke; }
      .words { display: flex; flex-direction: column; }
      .name { font-family: 'Poppins', 'Montserrat', 'Segoe UI', Roboto, Arial, sans-serif; font-weight: 900;
        font-size: calc(var(--size) * 0.56); letter-spacing: -0.03em; line-height: 1; white-space: nowrap; }
      .offer { color: #0b1b3f; }
      .dark .offer { color: #fff; }
      .gari { color: #facc15; text-shadow: 0 0 12px rgba(250, 204, 21, 0.35); }
      .tag { margin-top: calc(var(--size) * 0.08); font-size: calc(var(--size) * 0.15); letter-spacing: 0.16em;
        color: #0b1b3f; font-weight: 800; white-space: nowrap; }
      .dark .tag { color: #9ca3af; }
      .notice { margin-top: 3px; font-size: 10px; line-height: 1; color: #facc15; font-weight: 700; white-space: nowrap; }

      .anim .wheel { transform-origin: 50px 50px; animation: steer 4.5s ease-in-out 2; }
      .anim .mark { animation: bob 3s ease-in-out 2; }
      .anim .gari { background: linear-gradient(100deg, #facc15 35%, #fff6c2 50%, #facc15 65%); background-size: 250% 100%;
        -webkit-background-clip: text; background-clip: text; color: transparent; animation: shine 3.2s linear 2; }
      @keyframes steer { 0%, 100% { transform: rotate(0deg); } 30% { transform: rotate(-28deg); } 65% { transform: rotate(22deg); } }
      @keyframes bob { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
      @keyframes shine { from { background-position: 120% 0; } to { background-position: -120% 0; } }
      @media (prefers-reduced-motion: reduce) { .anim .wheel, .anim .mark, .anim .gari { animation: none; } }
    `,
  ],
})
export class LogoComponent {
  size = input(40);
  showText = input(true);
  tagline = input(false);
  notice = input(false);
  stacked = input(false);
  onDark = input(true);
  animate = input(false);
}
