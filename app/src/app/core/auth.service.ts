import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AlertController } from '@ionic/angular/standalone';
import { merge } from 'rxjs';
import { I18nService } from './i18n.service';
import { ApiError, ApiService } from './api.service';
import { Role, User, VehicleType } from './models';
import { PushService } from './push.service';
import { SessionStore } from './session.store';
import { SocketService } from './socket.service';
import { WebPushService } from './web-push.service';

export interface RegisterInput {
  name: string;
  phone: string;
  password: string;
  role: Exclude<Role, 'ADMIN'>;
  vehicleType?: VehicleType;
  vehicleNumber?: string;
  upiId?: string;
  acceptTerms?: boolean;
  termsVersion?: string;
  referralCode?: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiService);
  private session = inject(SessionStore);
  private socket = inject(SocketService);
  private push = inject(PushService);
  private router = inject(Router);
  private alerts = inject(AlertController);
  private i18n = inject(I18nService);
  private webPush = inject(WebPushService);
  private kicking = false;

  constructor() {
    // One phone per account: a newer login elsewhere signs this phone out.
    merge(this.api.sessionReplaced$, this.socket.sessionReplaced$).subscribe(() => void this.kickedOut());
  }

  private async kickedOut() {
    if (this.kicking || !this.session.token()) return;
    this.kicking = true;
    try {
      await this.clearLocal();
      await this.router.navigateByUrl('/login', { replaceUrl: true });
      const a = await this.alerts.create({
        header: this.i18n.t('session.replacedTitle'),
        message: this.i18n.t('session.replacedBody'),
        buttons: [this.i18n.t('common.ok')],
        backdropDismiss: false,
      });
      await a.present();
    } finally {
      this.kicking = false;
    }
  }

  /** Restore a saved session on app start. */
  async restore(): Promise<void> {
    await this.session.load();
    const token = this.session.token();
    if (!token) return;
    this.socket.connect(token);
    void this.push.register();
    this.webPush.resubscribe();
    try {
      await this.refreshMe();
    } catch (e: any) {
      if (e?.status === 401 || e?.status === 403) await this.clearLocal();
    }
  }

  /**
   * Log in with whichever role the account actually has. If the Passenger/Driver tab doesn't
   * match the account, retry with the other role so a driver isn't blocked by the wrong tab.
   * Admin accounts are still refused by the server.
   */
  async login(phone: string, password: string, role: Exclude<Role, 'ADMIN'>): Promise<User> {
    const post = (r: Exclude<Role, 'ADMIN'>) =>
      this.api.post<{ token: string; user: User }>('/api/auth/login', { phone, password, role: r });
    let res: { token: string; user: User };
    try {
      res = await post(role);
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'ROLE_MISMATCH') throw e;
      res = await post(role === 'DRIVER' ? 'RIDER' : 'DRIVER');
    }
    return this.start(res.token, res.user);
  }

  async register(input: RegisterInput): Promise<User> {
    const res = await this.api.post<{ token: string; user: User }>('/api/auth/register', input);
    return this.start(res.token, res.user);
  }

  private async start(token: string, user: User): Promise<User> {
    await this.session.set(token, user);
    this.socket.connect(token);
    void this.push.register(); // uploads fcmToken on login
    this.webPush.resubscribe(); // website: browser notifications for this account
    return user;
  }

  async refreshMe(): Promise<User> {
    const { user } = await this.api.get<{ user: User }>('/api/auth/me');
    await this.session.setUser(user);
    return user;
  }

  homeUrl(): string {
    return this.session.role() === 'DRIVER' ? '/driver' : '/rider';
  }

  async logout(): Promise<void> {
    if (this.session.role() === 'DRIVER' && this.session.user()?.isOnline) {
      await this.socket.emit('driver_status_update', { isOnline: false }).catch(() => undefined);
    }
    await this.webPush.forget();
    await this.clearLocal();
    await this.router.navigateByUrl('/login', { replaceUrl: true });
  }

  private async clearLocal(): Promise<void> {
    this.socket.disconnect();
    await this.session.clear();
  }
}
