import { DecimalPipe } from '@angular/common';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonHeader, IonIcon, IonInput, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, cameraOutline, imagesOutline, lockClosedOutline, star } from 'ionicons/icons';
import { ApiService } from '../../../core/api.service';
import { I18nService, TranslatePipe, OgDatePipe } from '../../../core/i18n.service';
import { User, VehicleChangeRequest, VehicleType, VerificationInfo } from '../../../core/models';
import { SessionStore } from '../../../core/session.store';
import { UiService } from '../../../core/ui.service';
import { UPI_ID_RE, compressAvatar, compressImage, initials } from '../../../core/util';
import { VEHICLES, vehicleMeta } from '../../../core/vehicles';
import { DocUploaderComponent } from '../../../shared/doc-uploader.component';

interface ProfileData {
  user: User;
  verification: VerificationInfo;
  vehicleChange: VehicleChangeRequest | null;
  rating: number;
  totalRides: number;
}

/**
 * Driver profile: photo, editable name + UPI, read-only registration details,
 * documents, vehicle-change request (admin approves), change password.
 */
@Component({
  selector: 'app-driver-profile',
  standalone: true,
  imports: [FormsModule, DecimalPipe, IonHeader, IonToolbar, IonContent, IonButton, IonIcon, IonInput, IonSpinner, TranslatePipe, OgDatePipe, DocUploaderComponent],
  templateUrl: './driver-profile.page.html',
  styleUrls: ['./driver-profile.page.scss'],
})
export class DriverProfilePage {
  private api = inject(ApiService);
  private router = inject(Router);
  private ui = inject(UiService);
  private session = inject(SessionStore);
  i18n = inject(I18nService);

  readonly vehicles = VEHICLES;
  readonly vehicleMeta = vehicleMeta;
  readonly initials = initials;

  data = signal<ProfileData | null>(null);
  user = computed(() => this.data()?.user ?? this.session.user());
  busy = signal<string | null>(null);

  // editable
  name = '';
  upiId = '';
  // vehicle change
  newType: VehicleType | null = null;
  newNumber = '';
  reason = '';
  rcImage = signal<string | null>(null);
  // password
  currentPw = '';
  newPw = '';
  confirmPw = '';

  private photoInput = viewChild.required<ElementRef<HTMLInputElement>>('photoInput');
  private rcInput = viewChild.required<ElementRef<HTMLInputElement>>('rcInput');

  pendingChange = computed(() => (this.data()?.vehicleChange?.status === 'PENDING' ? this.data()!.vehicleChange : null));

  constructor() {
    addIcons({ arrowBackOutline, cameraOutline, imagesOutline, lockClosedOutline, star });
  }

  async ionViewWillEnter() {
    await this.load();
  }

  async load() {
    try {
      const d = await this.api.get<ProfileData>('/api/drivers/dashboard');
      this.data.set(d);
      this.name = d.user.name;
      this.upiId = d.user.upiId ?? '';
      await this.session.setUser(d.user);
    } catch (e) {
      await this.ui.error(e);
    }
  }

  back() {
    void this.router.navigateByUrl('/driver', { replaceUrl: true });
  }

  /* ---- photo ---- */
  pickPhoto(camera: boolean) {
    const el = this.photoInput().nativeElement;
    if (camera) el.setAttribute('capture', 'user');
    else el.removeAttribute('capture');
    el.value = '';
    el.click();
  }

  async onPhoto(ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    this.busy.set('photo');
    try {
      const photo = await compressAvatar(file);
      await this.saveUser({ photo });
      await this.ui.toast(this.i18n.t('profile.photoSaved'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  /* ---- name + UPI ---- */
  async saveDetails() {
    if (this.name.trim().length < 2) return this.ui.toast(this.i18n.t('login.errName'), 'warning');
    if (!UPI_ID_RE.test(this.upiId.trim())) return this.ui.toast(this.i18n.t('login.errUpi'), 'warning');
    this.busy.set('details');
    try {
      await this.saveUser({ name: this.name.trim(), upiId: this.upiId.trim() });
      await this.ui.toast(this.i18n.t('profile.saved'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  private async saveUser(body: Record<string, string>) {
    const { user } = await this.api.patch<{ user: User }>('/api/auth/me', body);
    await this.session.setUser(user);
    const d = this.data();
    if (d) this.data.set({ ...d, user });
  }

  onDocsUpdated(info: VerificationInfo) {
    const d = this.data();
    if (d) this.data.set({ ...d, verification: info });
  }

  /* ---- vehicle change ---- */
  pickRc(camera: boolean) {
    const el = this.rcInput().nativeElement;
    if (camera) el.setAttribute('capture', 'environment');
    else el.removeAttribute('capture');
    el.value = '';
    el.click();
  }

  async onRc(ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      this.rcImage.set(await compressImage(file));
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async requestChange() {
    if (!this.newType) return this.ui.toast(this.i18n.t('login.errVehicle'), 'warning');
    if (this.newNumber.trim().length < 4) return this.ui.toast(this.i18n.t('profile.errNumber'), 'warning');
    this.busy.set('change');
    try {
      await this.api.post('/api/drivers/vehicle-change', {
        vehicleType: this.newType,
        vehicleNumber: this.newNumber.trim(),
        reason: this.reason.trim(),
        rcImage: this.rcImage() ?? undefined,
      });
      this.newType = null;
      this.newNumber = '';
      this.reason = '';
      this.rcImage.set(null);
      await this.ui.toast(this.i18n.t('profile.requestSent'), 'success', 3500);
      await this.load();
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  async withdraw() {
    if (!(await this.ui.confirm(this.i18n.t('profile.withdraw'), this.i18n.t('profile.req.PENDING')))) return;
    try {
      await this.api.delete('/api/drivers/vehicle-change');
      await this.load();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  /* ---- password ---- */
  async changePassword() {
    if (this.newPw.length < 6) return this.ui.toast(this.i18n.t('login.errPassword'), 'warning');
    if (this.newPw !== this.confirmPw) return this.ui.toast(this.i18n.t('login.errMatch'), 'warning');
    this.busy.set('pw');
    try {
      await this.api.post('/api/auth/change-password', { currentPassword: this.currentPw, newPassword: this.newPw });
      this.currentPw = this.newPw = this.confirmPw = '';
      await this.ui.toast(this.i18n.t('profile.pwChanged'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }
}
