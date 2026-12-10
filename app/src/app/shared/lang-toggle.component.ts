import { Component, inject } from '@angular/core';
import { I18nService } from '../core/i18n.service';

/** EN | বাং pill switch. */
@Component({
  selector: 'og-lang-toggle',
  standalone: true,
  template: `
    <button class="lang" type="button" (click)="i18n.toggle()" aria-label="Switch language">
      <span [class.on]="i18n.lang() === 'en'">EN</span>
      <span [class.on]="i18n.lang() === 'bn'">বাং</span>
    </button>
  `,
  styles: [
    `
      .lang { display: inline-flex; background: #1f2937; border: 1px solid #374151; border-radius: 999px; padding: 3px; }
      span { padding: 4px 10px; border-radius: 999px; font-size: 13px; font-weight: 700; color: #9ca3af; }
      span.on { background: #facc15; color: #111827; }
    `,
  ],
})
export class LangToggleComponent {
  i18n = inject(I18nService);
}
