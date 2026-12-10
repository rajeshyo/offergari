import { DecimalPipe } from '@angular/common';
import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonButton, IonContent, IonHeader, IonIcon, IonInput, IonSpinner, IonToolbar, ModalController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  arrowBackOutline,
  cameraOutline,
  chevronForwardOutline,
  documentTextOutline,
  imagesOutline,
  locationOutline,
  shieldCheckmarkOutline,
  star,
} from 'ionicons/icons';
import { ApiService } from '../../../core/api.service';
import { I18nService, TranslatePipe } from '../../../core/i18n.service';
import { User } from '../../../core/models';
import { SessionStore } from '../../../core/session.store';
import { UiService } from '../../../core/ui.service';
import { compressAvatar, initials } from '../../../core/util';
import { AddPlaceComponent } from '../../../shared/add-place.component';

/** Rider profile: photo, name, read-only phone, change password, places, terms & privacy. */
@Component({
  selector: 'app-rider-profile',
  standalone: true,
  imports: [FormsModule, DecimalPipe, IonHeader, IonToolbar, IonContent, IonButton, IonIcon, IonInput, IonSpinner, TranslatePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>{{ 'profile.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <input #photoInput type="file" accept="image/*" hidden (change)="onPhoto($event)" />
      @if (user(); as u) {
        <div class="page">
          <div class="hero">
            <div class="avatar">
              @if (busy() === 'photo') {
                <ion-spinner name="crescent"></ion-spinner>
              } @else if (u.photoUrl) {
                <img [src]="u.photoUrl" alt="" />
              } @else {
                <span>{{ initials(u.name) }}</span>
              }
            </div>
            <b class="hero-name">{{ u.name }}</b>
            <div class="hero-stats">
              <span><ion-icon name="star"></ion-icon> {{ u.rating | number: '1.1-1' }}</span>
              <span>{{ u.totalRides || 0 }} {{ 'profile.rides' | t }}</span>
            </div>
            <div class="photo-btns">
              <button (click)="pickPhoto(true)"><ion-icon name="camera-outline"></ion-icon> {{ 'doc.camera' | t }}</button>
              <button (click)="pickPhoto(false)"><ion-icon name="images-outline"></ion-icon> {{ 'doc.gallery' | t }}</button>
            </div>
          </div>

          <div class="card">
            <div class="card-title">👤 {{ 'profile.details' | t }}</div>
            <label class="field">
              <span>{{ 'login.name' | t }}</span>
              <ion-input [(ngModel)]="name" maxlength="60" name="name"></ion-input>
            </label>
            <div class="ro"><span>{{ 'login.phone' | t }}</span><b>+91 {{ u.phone }}</b></div>
            <ion-button expand="block" class="save" (click)="saveName()" [disabled]="busy() === 'name' || name.trim() === u.name">
              {{ 'profile.save' | t }}
            </ion-button>
          </div>

          <div class="card links">
            <button (click)="addPlace()">
              <ion-icon name="location-outline"></ion-icon><span>{{ 'menu.addPlace' | t }}</span><ion-icon name="chevron-forward-outline"></ion-icon>
            </button>
            <button (click)="open('/legal/terms')">
              <ion-icon name="document-text-outline"></ion-icon><span>{{ 'menu.terms' | t }}</span><ion-icon name="chevron-forward-outline"></ion-icon>
            </button>
            <button (click)="open('/legal/privacy')">
              <ion-icon name="shield-checkmark-outline"></ion-icon><span>{{ 'menu.privacy' | t }}</span><ion-icon name="chevron-forward-outline"></ion-icon>
            </button>
          </div>

          <div class="card">
            <div class="card-title">🔑 {{ 'profile.changePw' | t }}</div>
            <label class="field">
              <span>{{ 'profile.currentPw' | t }}</span>
              <ion-input type="password" [(ngModel)]="currentPw" name="cpw" autocomplete="current-password"></ion-input>
            </label>
            <label class="field">
              <span>{{ 'login.newPassword' | t }}</span>
              <ion-input type="password" [(ngModel)]="newPw" name="npw" autocomplete="new-password"></ion-input>
            </label>
            <label class="field">
              <span>{{ 'login.confirmPassword' | t }}</span>
              <ion-input type="password" [(ngModel)]="confirmPw" name="cnpw" autocomplete="new-password"></ion-input>
            </label>
            <ion-button expand="block" fill="outline" color="light" (click)="changePassword()" [disabled]="busy() === 'pw'">
              {{ 'profile.changePw' | t }}
            </ion-button>
          </div>
        </div>
      }
    </ion-content>
  `,
  styleUrls: ['./rider-profile.page.scss'],
})
export class RiderProfilePage {
  private api = inject(ApiService);
  private router = inject(Router);
  private ui = inject(UiService);
  private modal = inject(ModalController);
  private session = inject(SessionStore);
  i18n = inject(I18nService);
  readonly initials = initials;

  user = computed(() => this.session.user());
  busy = signal<string | null>(null);
  name = '';
  currentPw = '';
  newPw = '';
  confirmPw = '';
  private photoInput = viewChild.required<ElementRef<HTMLInputElement>>('photoInput');

  constructor() {
    addIcons({ arrowBackOutline, cameraOutline, imagesOutline, star, chevronForwardOutline, documentTextOutline, shieldCheckmarkOutline, locationOutline });
  }

  async ionViewWillEnter() {
    this.name = this.session.user()?.name ?? '';
    try {
      const { user } = await this.api.get<{ user: User }>('/api/auth/me');
      await this.session.setUser(user);
      this.name = user.name;
    } catch {
      /* offline */
    }
  }

  back() {
    void this.router.navigateByUrl('/rider', { replaceUrl: true });
  }

  open(url: string) {
    void this.router.navigateByUrl(url);
  }

  async addPlace() {
    const m = await this.modal.create({ component: AddPlaceComponent, componentProps: { autoGps: true } });
    await m.present();
  }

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
      await this.save({ photo: await compressAvatar(file) });
      await this.ui.toast(this.i18n.t('profile.photoSaved'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  async saveName() {
    if (this.name.trim().length < 2) return this.ui.toast(this.i18n.t('login.errName'), 'warning');
    this.busy.set('name');
    try {
      await this.save({ name: this.name.trim() });
      await this.ui.toast(this.i18n.t('profile.saved'), 'success');
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(null);
    }
  }

  private async save(body: Record<string, string>) {
    const { user } = await this.api.patch<{ user: User }>('/api/auth/me', body);
    await this.session.setUser(user);
  }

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
