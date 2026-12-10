import { Injectable, inject, signal } from '@angular/core';
import { ApiService } from './api.service';
import { AppConfig } from './models';

const DEFAULTS: AppConfig = {
  supportWhatsApp: '9647707373',
  companyUpiId: '9647707373@ybl',
  companyUpiName: 'OfferGari',
  passPlans: { DAY: { price: 35, days: 1, label: '1 Day Pass' }, WEEK: { price: 199, days: 7, label: '7 Day Pass' } },
  bidFloorRatio: 0.85,
  lateCancelMinutes: 5,
  lateCancelPenalty: 30,
  searchWindowSec: 90,
  counterBidSec: 20,
  driverAlertSec: 25,
};

/** Server-driven runtime settings (support number, UPI, timers). */
@Injectable({ providedIn: 'root' })
export class ConfigService {
  private api = inject(ApiService);
  readonly config = signal<AppConfig>(DEFAULTS);

  async load(): Promise<void> {
    try {
      this.config.set({ ...DEFAULTS, ...(await this.api.get<AppConfig>('/api/config')) });
    } catch {
      /* offline: keep defaults */
    }
  }
}
