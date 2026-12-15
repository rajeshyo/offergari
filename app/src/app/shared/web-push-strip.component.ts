import { Component, inject } from '@angular/core';
import { TranslatePipe } from '../core/i18n.service';
import { WebPushService } from '../core/web-push.service';

/** Website only: one-tap "Turn on notifications" strip (hidden in the Android app and once turned on). */
@Component({
  selector: 'og-web-push-strip',
  standalone: true,
  imports: [TranslatePipe],
  template: `
    @if (wp.canAsk()) {
      <div class="strip" data-test="webpush-strip">
        <span class="bell">🔔</span>
        <div class="txt">
          <b>{{ 'webpush.title' | t }}</b>
          <small>{{ 'webpush.body' | t }}</small>
        </div>
        <button type="button" (click)="wp.enable()" [disabled]="wp.busy()">{{ 'webpush.btn' | t }}</button>
      </div>
    }
  `,
  styles: [
    `
      .strip { display: flex; align-items: center; gap: 10px; margin: 8px 0; padding: 10px 12px; border-radius: 14px;
        background: rgba(250, 204, 21, 0.1); border: 1px solid rgba(250, 204, 21, 0.45); }
      .bell { font-size: 22px; }
      .txt { display: grid; gap: 1px; flex: 1; min-width: 0; }
      .txt b { font-size: 13.5px; color: #fde68a; }
      .txt small { font-size: 11.5px; color: #d1d5db; line-height: 1.3; }
      button { flex: none; background: #facc15; color: #111827; font-weight: 800; border: 0; border-radius: 10px; padding: 8px 12px; font-size: 13px; }
      button[disabled] { opacity: 0.6; }
    `,
  ],
})
export class WebPushStripComponent {
  readonly wp = inject(WebPushService);
}
