import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from './api.service';
import { DriverPresenceService } from './driver-presence.service';
import { I18nService } from './i18n.service';
import { DocType, User, VehicleType, VerificationInfo } from './models';
import { RideAlertService } from './ride-alert.service';
import { SessionStore } from './session.store';
import { SocketService } from './socket.service';
import { UiService } from './ui.service';

export interface DualStatus extends Omit<VerificationInfo, 'status'> {
  partTime: boolean;
  mode: 'RIDER' | 'DRIVER';
  canApply: boolean;
  vehicleType: VehicleType | null;
  vehicleNumber: string;
  upiId: string;
  helmetPledge: boolean;
  status: VerificationInfo['status'] | 'NOT_APPLIED';
  required: DocType[];
  passExpiryDate: string | null;
  vehicles: VehicleType[];
  trialDays: number;
  shiftPrice: number | null;
}

/**
 * Dual mode: a rider who also drives part-time switches between Rider and Driver mode
 * with the same account (server flips the role; the same login keeps working).
 */
@Injectable({ providedIn: 'root' })
export class DualModeService {
  private api = inject(ApiService);
  private session = inject(SessionStore);
  private presence = inject(DriverPresenceService);
  private alerts = inject(RideAlertService);
  private router = inject(Router);
  private ui = inject(UiService);
  private i18n = inject(I18nService);
  private socket = inject(SocketService);

  constructor() {
    // Admin approved my part-time application while the app is open: refresh so the menu shows "Switch".
    this.socket.on<{ type?: string }>('notify').subscribe((m) => {
      if (m?.type === 'PARTTIME_APPROVED') void this.refreshUser();
    });
  }

  status(): Promise<DualStatus> {
    return this.api.get<DualStatus>('/api/dual/status');
  }

  async refreshUser(): Promise<User | null> {
    try {
      const { user } = await this.api.get<{ user: User }>('/api/auth/me');
      await this.session.setUser(user);
      return user;
    } catch {
      return null;
    }
  }

  /** Switch mode and open that mode's home screen. Returns false if the server refused. */
  async switchTo(to: 'RIDER' | 'DRIVER'): Promise<boolean> {
    try {
      if (to === 'RIDER' && this.presence.online()) await this.presence.goOffline().catch(() => undefined);
      const { user } = await this.api.post<{ user: User }>('/api/dual/switch', { to });
      this.alerts.stop();
      this.presence.online.set(false);
      await this.session.setUser(user);
      await this.router.navigateByUrl(to === 'DRIVER' ? '/driver' : '/rider', { replaceUrl: true });
      await this.ui.toast(this.i18n.t('dual.switched.' + to), 'success', 3500);
      return true;
    } catch (e) {
      await this.ui.error(e);
      return false;
    }
  }
}
