import { TERMS_VERSION } from '../../core/legal-version';
import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { IonButton, IonContent, IonIcon, IonInput, IonSpinner } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { carOutline, eyeOffOutline, eyeOutline, personOutline } from 'ionicons/icons';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { SessionStore } from '../../core/session.store';
import { I18nService, TranslatePipe } from '../../core/i18n.service';
import { VehicleType } from '../../core/models';
import { UiService } from '../../core/ui.service';
import { VEHICLES } from '../../core/vehicles';
import { LangToggleComponent } from '../../shared/lang-toggle.component';
import { LogoComponent } from '../../shared/logo.component';
import { AppDownloadComponent } from '../../shared/app-download.component';

type Role = 'RIDER' | 'DRIVER';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [RouterLink, FormsModule, IonContent, IonButton, IonIcon, IonInput, IonSpinner, TranslatePipe, LogoComponent, LangToggleComponent, AppDownloadComponent],
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
})
export class LoginPage {
  private auth = inject(AuthService);
  private session = inject(SessionStore);
  private api = inject(ApiService);
  private router = inject(Router);
  private ui = inject(UiService);
  i18n = inject(I18nService);

  readonly vehicles = VEHICLES;

  role = signal<Role>('RIDER');
  mode = signal<'login' | 'register' | 'forgot'>('login');
  busy = signal(false);
  showPw = signal(false);

  name = '';
  phone = '';
  password = '';
  confirmPassword = '';
  vehicleType: VehicleType | null = null;
  vehicleNumber = '';
  upiId = '';
  referralCode = '';
  agree = false;
  readonly termsVersion = TERMS_VERSION;

  isDriverSignup = computed(() => this.role() === 'DRIVER' && this.mode() === 'register');

  constructor() {
    addIcons({ personOutline, carOutline, eyeOutline, eyeOffOutline });
    const requestedRole = new URLSearchParams(location.search).get('role');
    if (requestedRole === 'RIDER' || requestedRole === 'DRIVER') this.role.set(requestedRole);

    // Opened from a driver's QR / link (/d/CODE): rider sign-up with the driver's code (driver becomes their favourite).
    const fav = new URLSearchParams(location.search).get('fav');
    if (fav) {
      this.role.set('RIDER');
      this.mode.set('register');
      this.referralCode = fav.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    }
  }

  /** Keep only digits, max 10. */
  onPhone(v: string | number | null | undefined) {
    this.phone = String(v ?? '').replace(/\D/g, '').slice(-10);
  }

  private validate(): string | null {
    if (!/^[6-9]\d{9}$/.test(this.phone)) return this.i18n.t('login.errPhone');
    if (this.password.length < 6) return this.i18n.t('login.errPassword');
    if (this.mode() === 'forgot') {
      if (this.name.trim().length < 2) return this.i18n.t('login.errName');
      if (this.role() === 'DRIVER' && this.vehicleNumber.trim().length < 4) return this.i18n.t('login.errVehicleNo');
      if (this.password !== this.confirmPassword) return this.i18n.t('login.errMatch');
    }
    if (this.mode() === 'register') {
      if (this.name.trim().length < 2) return this.i18n.t('login.errName');
      if (!this.agree) return this.i18n.t('terms.errAgree');
      if (this.role() === 'DRIVER') {
        if (!this.vehicleType) return this.i18n.t('login.errVehicle');
        if (this.vehicleNumber.trim().length < 4) return this.i18n.t('login.errVehicleNo');
        if (!/^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/.test(this.upiId.trim())) return this.i18n.t('login.errUpi');
      }
    }
    return null;
  }

  async submit() {
    const err = this.validate();
    if (err) return this.ui.toast(err, 'warning');
    this.busy.set(true);
    try {
      if (this.mode() === 'forgot') {
        await this.api.post('/api/auth/forgot-password', {
          phone: this.phone,
          name: this.name.trim(),
          vehicleNumber: this.role() === 'DRIVER' ? this.vehicleNumber.trim() : undefined,
          newPassword: this.password,
        });
        await this.ui.info(this.i18n.t('login.forgotTitle'), this.i18n.t('login.resetDone'));
        this.confirmPassword = '';
        this.mode.set('login');
        return;
      }
      if (this.mode() === 'login') {
        await this.auth.login(this.phone, this.password, this.role());
      } else {
        await this.auth.register({
          name: this.name.trim(),
          phone: this.phone,
          password: this.password,
          role: this.role(),
          acceptTerms: true,
          termsVersion: TERMS_VERSION,
          ...(this.referralCode.trim() ? { referralCode: this.referralCode.trim().toUpperCase() } : {}),
          ...(this.role() === 'DRIVER'
            ? { vehicleType: this.vehicleType!, vehicleNumber: this.vehicleNumber.trim(), upiId: this.upiId.trim() }
            : {}),
        });
        if (this.role() === 'DRIVER') {
          // Days from the pass the server actually gave (FREE_TRIAL_DAYS on the server)
          const exp = this.session.user()?.passExpiryDate;
          const days = exp ? Math.max(1, Math.round((new Date(exp).getTime() - Date.now()) / 86400000)) : 15;
          await this.ui.info(this.i18n.t('login.welcomeDriver'), this.i18n.t('login.trialInfo', { days }));
        }
      }
      await this.router.navigateByUrl(this.auth.homeUrl(), { replaceUrl: true });
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  startForgot() {
    this.password = '';
    this.confirmPassword = '';
    this.mode.set('forgot');
  }

}
