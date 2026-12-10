import { Component, input } from '@angular/core';
import { LogoComponent } from './logo.component';

/**
 * Animated launch screen (shown for 5 s on cold start by AppComponent).
 * Kolkata skyline + bridge, a toto driving in while driver bids pop up, then brand + features.
 */
@Component({
  selector: 'og-splash',
  standalone: true,
  imports: [LogoComponent],
  template: `
    <div class="splash" [style.--dur.ms]="durationMs()">
      <div class="glow"></div>

      <svg class="scene" viewBox="0 0 390 250" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <!-- stars -->
        <g fill="#FACC15" opacity="0.5">
          <circle class="tw" cx="40" cy="30" r="1.4" />
          <circle class="tw d1" cx="120" cy="18" r="1.1" />
          <circle class="tw d2" cx="300" cy="26" r="1.4" />
          <circle class="tw d1" cx="350" cy="60" r="1" />
          <circle class="tw d2" cx="190" cy="44" r="1" />
        </g>
        <circle cx="330" cy="52" r="16" fill="#FACC15" opacity="0.12" />
        <circle cx="330" cy="52" r="10" fill="#FACC15" opacity="0.18" />

        <!-- skyline -->
        <g fill="#1B2433">
          <rect x="0" y="150" width="26" height="60" />
          <rect x="22" y="132" width="20" height="78" />
          <rect x="150" y="140" width="22" height="70" />
          <rect x="168" y="122" width="16" height="88" />
          <rect x="182" y="148" width="22" height="62" />
          <rect x="360" y="138" width="30" height="72" />
          <!-- memorial with dome -->
          <rect x="52" y="168" width="92" height="42" />
          <rect x="70" y="154" width="56" height="16" />
          <path d="M80 156a18 18 0 0 1 36 0z" />
          <rect x="95.5" y="126" width="5" height="14" />
          <path d="M98 116l3 10h-6z" />
          <rect x="54" y="150" width="10" height="20" />
          <rect x="132" y="150" width="10" height="20" />
        </g>
        <!-- cantilever bridge -->
        <g stroke="#263247" stroke-width="2.4" fill="none" stroke-linejoin="round">
          <path d="M206 112v98M216 112v98M326 112v98M336 112v98" />
          <path d="M196 196L211 112L271 168L331 112L346 196" />
          <path d="M211 112L241 196M271 168L241 196M271 168L301 196M331 112L301 196" />
          <path d="M226 140L256 140M286 140L316 140" />
          <path d="M190 196H360" stroke-width="3" />
        </g>

        <!-- road -->
        <rect x="0" y="210" width="390" height="40" fill="#0B111C" />
        <line class="lane" x1="-40" y1="232" x2="430" y2="232" stroke="#FACC15" stroke-width="3" stroke-dasharray="18 16" opacity="0.7" />

        <!-- driver bids popping above the toto -->
        <g class="bids" font-family="Arial, Helvetica, sans-serif" font-weight="800" font-size="13" text-anchor="middle">
          <g class="bid b1"><rect x="110" y="80" width="54" height="24" rx="12" fill="#1F2937" stroke="#FACC15" stroke-width="1.5" /><text x="137" y="96.5" fill="#FACC15">₹45</text></g>
          <g class="bid b2"><rect x="186" y="66" width="54" height="24" rx="12" fill="#1F2937" stroke="#FACC15" stroke-width="1.5" /><text x="213" y="82.5" fill="#FACC15">₹50</text></g>
          <g class="bid b3"><rect x="148" y="46" width="70" height="26" rx="13" fill="#FACC15" /><text x="183" y="63.5" fill="#111827">₹40 ✓</text></g>
        </g>

        <!-- toto -->
        <g class="toto">
          <g class="bounce">
            <g transform="translate(82 95) scale(3)">
              <g fill="#FACC15">
                <path d="M16.5 19.6c0-1.5 1.2-2.6 2.6-2.6h22.2c1.7 0 3.1 1 3.6 2.6l.6 1.9H16.5z" />
                <rect x="17.6" y="21" width="2.4" height="10.5" rx="0.6" />
                <rect x="34.6" y="21" width="2" height="10.5" rx="0.6" />
                <path d="M41.6 21.5h3l3.6 10h-3.1z" />
                <path d="M15.5 31h32c1.5 0 2.7 1.2 2.7 2.7V37.6H15.5z" />
              </g>
              <text x="27.3" y="29.6" text-anchor="middle" font-size="9.5" font-weight="900" fill="#FACC15" font-family="Arial, Helvetica, sans-serif">₹</text>
              <circle cx="49" cy="33.5" r="1.1" fill="#FFF7CC" />
              <g class="wheel"><circle cx="22.5" cy="38.8" r="5.2" fill="#111827" /><circle cx="22.5" cy="38.8" r="3.8" fill="#FACC15" /><circle cx="22.5" cy="38.8" r="1.5" fill="#111827" /><rect x="22" y="35" width="1" height="2" fill="#111827" /></g>
              <g class="wheel"><circle cx="42" cy="38.8" r="5.2" fill="#111827" /><circle cx="42" cy="38.8" r="3.8" fill="#FACC15" /><circle cx="42" cy="38.8" r="1.5" fill="#111827" /><rect x="41.5" y="35" width="1" height="2" fill="#111827" /></g>
            </g>
          </g>
          <!-- speed lines -->
          <g class="speed" stroke="#FACC15" stroke-width="2.5" stroke-linecap="round" opacity="0.6">
            <line x1="60" y1="170" x2="82" y2="170" />
            <line x1="50" y1="184" x2="78" y2="184" />
            <line x1="64" y1="198" x2="84" y2="198" />
          </g>
        </g>
      </svg>

      <div class="brand">
        <div class="logo-pop"><og-logo [size]="84" [stacked]="true" [tagline]="true" [animate]="true"></og-logo></div>
        <div class="bn">আপনার রুট, আপনার ভাড়া</div>
      </div>

      <ul class="features">
        <li class="f1"><span class="ic">🤝</span><div><b>Name your fare, drivers bid</b><small>নিজের ভাড়া বলুন, ড্রাইভার অফার দেবে</small></div></li>
        <li class="f2"><span class="ic">🛺</span><div><b>Toto • Auto • Bike • E-Bike • Cab</b><small>টোটো • অটো • বাইক • ই-বাইক • ক্যাব</small></div></li>
        <li class="f3"><span class="ic">📍</span><div><b>Made for Kolkata &amp; Newtown</b><small>কলকাতা ও নিউটাউনের নিজের অ্যাপ</small></div></li>
      </ul>

      <div class="foot">
        <div class="bar"><i></i></div>
        <div class="site">OfferGari • Made with <span class="heart">❤</span> in Kolkata</div>
      </div>
    </div>
  `,
  styles: [
    `
      :host { position: fixed; inset: 0; z-index: 99999; }
      .splash {
        position: absolute; inset: 0; overflow: hidden; background: #111827; color: #fff;
        display: flex; flex-direction: column; align-items: center;
        padding: env(safe-area-inset-top) 0 env(safe-area-inset-bottom);
      }
      .glow { position: absolute; width: 520px; height: 520px; left: 50%; top: 38%; transform: translate(-50%, -50%);
        background: radial-gradient(circle, rgba(250, 204, 21, 0.16), transparent 62%); animation: pulse 2.4s ease-in-out infinite; }

      .scene { width: 100%; max-width: 520px; height: 34vh; min-height: 200px; display: block; flex: none; }
      .tw { animation: twinkle 1.8s ease-in-out infinite; }
      .d1 { animation-delay: 0.6s; } .d2 { animation-delay: 1.2s; }
      .lane { animation: lane 0.6s linear infinite; }
      .toto { animation: drive 1.7s cubic-bezier(0.2, 0.8, 0.2, 1) both; }
      .bounce { animation: bounce 0.36s ease-in-out infinite alternate; }
      .wheel { transform-box: fill-box; transform-origin: center; animation: spin 0.45s linear infinite; }
      .speed { animation: speed 0.5s ease-in-out infinite alternate; }
      .bid { opacity: 0; transform-box: fill-box; transform-origin: center bottom; }
      .b1 { animation: bid 0.5s 1.7s cubic-bezier(0.3, 1.6, 0.5, 1) forwards; }
      .b2 { animation: bid 0.5s 2.2s cubic-bezier(0.3, 1.6, 0.5, 1) forwards; }
      .b3 { animation: bid 0.5s 2.8s cubic-bezier(0.3, 1.6, 0.5, 1) forwards; }

      .brand { position: relative; text-align: center; margin-top: 2vh; }
      .logo-pop { animation: pop 0.7s 0.2s cubic-bezier(0.3, 1.5, 0.5, 1) both; }
      .bn { margin-top: 8px; color: #facc15; font-weight: 700; font-size: 16px; animation: up 0.5s 0.8s ease-out both; }

      .features { list-style: none; margin: 3vh 0 0; padding: 0 24px; width: 100%; max-width: 420px; display: grid; gap: 10px; position: relative; }
      .features li { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-radius: 14px;
        background: rgba(31, 41, 55, 0.8); border: 1px solid rgba(250, 204, 21, 0.18); opacity: 0; }
      .features .ic { font-size: 22px; width: 28px; text-align: center; }
      .features b { display: block; font-size: 14px; }
      .features small { display: block; font-size: 12px; color: #9ca3af; margin-top: 1px; }
      .f1 { animation: up 0.5s 1.3s ease-out forwards; }
      .f2 { animation: up 0.5s 1.9s ease-out forwards; }
      .f3 { animation: up 0.5s 2.5s ease-out forwards; }

      .foot { margin-top: auto; width: 100%; max-width: 420px; padding: 0 32px 22px; position: relative; text-align: center; }
      .bar { height: 5px; border-radius: 99px; background: #1f2937; overflow: hidden; }
      .bar i { display: block; height: 100%; width: 100%; background: linear-gradient(90deg, #eab308, #facc15, #fde68a);
        transform-origin: left; animation: fill var(--dur, 5000ms) linear both; }
      .site { margin-top: 10px; font-size: 12px; color: #6b7280; font-weight: 600; letter-spacing: 0.3px; }
      .heart { color: #ef4444; }

      @keyframes drive { from { transform: translateX(-320px); } to { transform: translateX(0); } }
      @keyframes bounce { from { transform: translateY(0); } to { transform: translateY(-2px); } }
      @keyframes spin { to { transform: rotate(360deg); } }
      @keyframes lane { to { stroke-dashoffset: 34; } }
      @keyframes speed { from { opacity: 0.2; transform: translateX(4px); } to { opacity: 0.7; transform: translateX(-4px); } }
      @keyframes bid { from { opacity: 0; transform: translateY(10px) scale(0.6); } to { opacity: 1; transform: none; } }
      @keyframes pop { from { opacity: 0; transform: scale(0.5); } to { opacity: 1; transform: none; } }
      @keyframes up { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
      @keyframes fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
      @keyframes twinkle { 50% { opacity: 0.2; } }
      @keyframes pulse { 50% { opacity: 0.6; } }

      @media (max-height: 640px) {
        .scene { height: 28vh; min-height: 150px; }
        .features { gap: 6px; margin-top: 2vh; }
        .features li { padding: 7px 12px; }
      }
      @media (prefers-reduced-motion: reduce) {
        *, *::before, *::after { animation-duration: 1ms !important; animation-delay: 0s !important; animation-iteration-count: 1 !important; }
      }
    `,
  ],
})
export class SplashComponent {
  durationMs = input(5000);
}
