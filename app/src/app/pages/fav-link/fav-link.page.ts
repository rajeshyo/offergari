import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { IonContent, IonSpinner } from '@ionic/angular/standalone';
import { ApiService } from '../../core/api.service';
import { I18nService } from '../../core/i18n.service';
import { SessionStore } from '../../core/session.store';
import { UiService } from '../../core/ui.service';
import { FavDriver } from '../../shared/qr-scan.component';

/**
 * /d/CODE — a driver's QR / booking link.
 *  - logged-in rider: save the driver as favourite, go home
 *  - not logged in: open sign-up with the code filled in (the driver becomes the new rider's favourite)
 */
@Component({
  selector: 'app-fav-link',
  standalone: true,
  imports: [IonContent, IonSpinner],
  template: `<ion-content><div style="display:flex;justify-content:center;padding-top:80px"><ion-spinner></ion-spinner></div></ion-content>`,
})
export class FavLinkPage implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private api = inject(ApiService);
  private session = inject(SessionStore);
  private ui = inject(UiService);
  private i18n = inject(I18nService);

  async ngOnInit() {
    const code = String(this.route.snapshot.paramMap.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!this.session.isLoggedIn()) {
      await this.ui.toast(this.i18n.t('fav.loginFirst'), 'dark', 3500);
      await this.router.navigateByUrl(`/login?fav=${code}`, { replaceUrl: true });
      return;
    }
    if (this.session.role() === 'RIDER' && code) {
      try {
        const { driver } = await this.api.put<{ driver: FavDriver }>('/api/riders/favorite-driver', { code });
        await this.ui.toast(this.i18n.t('fav.saved', { name: driver.name }), 'success', 4000);
      } catch (e) {
        await this.ui.error(e);
      }
    }
    await this.router.navigateByUrl(this.session.role() === 'DRIVER' ? '/driver' : '/rider', { replaceUrl: true });
  }
}
