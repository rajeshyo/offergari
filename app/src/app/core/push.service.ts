import { Injectable, NgZone, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';
import { Subject } from 'rxjs';
import { ApiService } from './api.service';
import { SessionStore } from './session.store';
import { I18nService } from './i18n.service';
import { AppUpdateService } from './app-update.service';
import { PUSH_ENABLED } from '../../environments/firebase-flag';

export const RIDE_ALERT_CHANNEL = 'ride_alerts_channel';
export const APP_UPDATE_CHANNEL = 'app_updates_channel';

/**
 * FCM via @capacitor/push-notifications.
 *  - creates the high-importance `ride_alerts_channel` (importance 5, custom sound)
 *  - asks for the Android 13+ POST_NOTIFICATIONS permission
 *  - uploads the device token on login and whenever a driver goes online
 */
@Injectable({ providedIn: 'root' })
export class PushService {
  private api = inject(ApiService);
  private session = inject(SessionStore);
  private router = inject(Router);
  private zone = inject(NgZone);
  private i18n = inject(I18nService);
  private appUpdates = inject(AppUpdateService);

  constructor() {
    // Push texts are written in the user's app language: tell the server when it changes.
    let first = true;
    effect(() => {
      this.i18n.lang();
      if (first) {
        first = false;
        return;
      }
      void this.upload();
    });
  }

  private initialised = false;
  private fcmToken: string | null = null;

  /** A ride-alert push arrived or was tapped: driver screens should fetch open requests. */
  readonly rideAlert$ = new Subject<string | undefined>();

  private get native() {
    return Capacitor.isNativePlatform();
  }

  /** Called once at app start. */
  async init(): Promise<void> {
    if (!this.native || this.initialised) return;
    this.initialised = true;

    await PushNotifications.createChannel({
      id: RIDE_ALERT_CHANNEL,
      name: 'Ride Alerts',
      description: 'New ride requests and trip updates',
      importance: 5, // IMPORTANCE_HIGH/MAX: heads-up + sound even on lock screen
      visibility: 1, // public on lock screen
      sound: 'ride_alert.wav', // android/app/src/main/res/raw/ride_alert.wav
      vibration: true,
      lights: true,
      lightColor: '#FACC15',
    }).catch((e) => console.warn('[push] channel', e));
    await PushNotifications.createChannel({
      id: APP_UPDATE_CHANNEL,
      name: 'App updates',
      description: 'OfferGari app update notices',
      importance: 4,
      visibility: 1,
      vibration: false,
      lights: false,
    }).catch((e) => console.warn('[push] update channel', e));

    await PushNotifications.addListener('registration', ({ value }) => {
      this.fcmToken = value;
      void this.upload();
    });
    await PushNotifications.addListener('registrationError', (e) => console.warn('[push] registration error', e));

    // Foreground push: socket usually already delivered it; refresh as a fallback.
    await PushNotifications.addListener('pushNotificationReceived', (n) =>
      this.zone.run(() => {
        if (n.data?.type === 'RIDE_ALERT') this.rideAlert$.next(n.data?.rideId);
        if (n.data?.type === 'APP_UPDATE') void this.appUpdates.check();
      })
    );

    // User tapped a notification (app may have been killed).
    await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) =>
      this.zone.run(() => {
        const type = notification.data?.type;
        const role = this.session.role();
        if (role === 'DRIVER') {
          void this.router.navigateByUrl('/driver');
          if (type === 'RIDE_ALERT') setTimeout(() => this.rideAlert$.next(notification.data?.rideId), 600);
        } else if (role === 'RIDER') {
          void this.router.navigateByUrl('/rider');
        }
      })
    );
  }

  /** Request permission (Android 13+) and register with FCM; the token is uploaded in the listener. */
  async register(): Promise<boolean> {
    // Without google-services.json, FCM register() crashes the app natively, so skip it.
    if (!this.native || !PUSH_ENABLED) return false;
    let perm = await PushNotifications.checkPermissions();
    if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') {
      perm = await PushNotifications.requestPermissions();
    }
    if (perm.receive !== 'granted') return false;
    await PushNotifications.register();
    if (this.fcmToken) await this.upload(); // already have one: make sure the server has it
    return true;
  }

  private async upload(): Promise<void> {
    if (!this.fcmToken || !this.session.token()) return;
    try {
      await this.api.post('/api/auth/fcm-token', { token: this.fcmToken, lang: this.i18n.lang() });
    } catch (e) {
      console.warn('[push] token upload failed', e);
    }
  }
}
