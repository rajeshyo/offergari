import { Component, OnInit, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';
import { IonApp, IonRouterOutlet } from '@ionic/angular/standalone';
import { AuthService } from './core/auth.service';
import { ConfigService } from './core/config.service';
import { I18nService } from './core/i18n.service';
import { PushService } from './core/push.service';
import { WebPushService } from './core/web-push.service';
import { SessionStore } from './core/session.store';
import { SplashComponent } from './shared/splash.component';
import { AppUpdateService } from './core/app-update.service';

/** Minimum time the OfferGari splash stays on screen at cold start (it closes as soon as the app is ready after that). */
const SPLASH_MS = 1500;

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [IonApp, IonRouterOutlet, SplashComponent],
  template: `
    <ion-app>
      @if (booting()) {
        <og-splash [durationMs]="splashMs"></og-splash>
      } @else {
        <ion-router-outlet></ion-router-outlet>
      }
    </ion-app>
  `,
})
export class AppComponent implements OnInit {
  private auth = inject(AuthService);
  private push = inject(PushService);
  private webPush = inject(WebPushService);
  private i18n = inject(I18nService);
  private config = inject(ConfigService);
  private session = inject(SessionStore);
  private router = inject(Router);
  private update = inject(AppUpdateService);

  readonly splashMs = SPLASH_MS;
  booting = signal(true);

  async ngOnInit() {
    const start = Date.now();
    // The animated splash is on screen now: drop the static native one straight away.
    SplashScreen.hide({ fadeOutDuration: 200 }).catch(() => undefined);
    if (Capacitor.isNativePlatform()) {
      StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
      StatusBar.setBackgroundColor({ color: '#111827' }).catch(() => undefined);
    }
    // Push channel + listeners first, so a tap on a notification that launched the app is handled.
    await Promise.all([this.i18n.load(), this.push.init().catch((e) => console.warn(e))]);
    await Promise.all([this.auth.restore(), this.config.load()]);
    void this.update.init();
    this.webPush.init();

    setTimeout(async () => {
      this.booting.set(false);
      if (this.session.isLoggedIn() && this.router.url.startsWith('/login')) {
        await this.router.navigateByUrl(this.auth.homeUrl(), { replaceUrl: true });
      }
    }, Math.max(0, SPLASH_MS - (Date.now() - start)));
  }
}
