import { Component, Input, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { IonContent, IonIcon, IonSpinner, ModalController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { star, starOutline } from 'ionicons/icons';
import { ApiService } from '../core/api.service';
import { TranslatePipe } from '../core/i18n.service';
import { VehicleType } from '../core/models';

const PROBLEMS = ['NO_HELMET', 'NOT_CLEAN', 'RUDE', 'RASH_DRIVING', 'LATE', 'EXTRA_MONEY', 'WRONG_ROUTE', 'PHONE_WHILE_DRIVING', 'SMOKING_ALCOHOL', 'VEHICLE_DIFFERENT'];
const COMPLIMENTS = ['GOOD_DRIVING', 'POLITE', 'CLEAN_VEHICLE', 'ON_TIME'];
const TWO_WHEELERS: VehicleType[] = ['BIKE', 'E_BIKE'];

/**
 * After a trip: 5 tappable stars (each tap updates the driver's rating), then optional
 * checkboxes + a text box for the admin. Every part is optional and "Skip" always works.
 */
@Component({
  selector: 'og-rate-driver',
  standalone: true,
  imports: [FormsModule, IonContent, IonIcon, IonSpinner, TranslatePipe],
  template: `
    <ion-content>
      <div class="wrap">
        <div class="head">
          <div class="avatar">{{ initial() }}</div>
          <h2>{{ 'rate.title' | t: { name: driverName } }}</h2>
          <p>{{ 'rate.sub' | t }}</p>
        </div>

        <div class="stars" role="radiogroup" [attr.aria-label]="'rate.title' | t: { name: driverName }">
          @for (s of [1, 2, 3, 4, 5]; track s) {
            <button type="button" class="star" [class.on]="s <= stars()" (click)="pick(s)" [attr.aria-label]="s + ' ★'">
              <ion-icon [name]="s <= stars() ? 'star' : 'star-outline'"></ion-icon>
            </button>
          }
        </div>
        @if (stars()) {
          <div class="label">{{ 'rate.label' + stars() | t }}@if (saving()) { <ion-spinner name="dots"></ion-spinner> }</div>

          <div class="fb">
            <b>{{ (stars() === 5 ? 'rate.whatGood' : 'rate.whatWrong') | t }}</b>
            <small>{{ 'rate.optional' | t }}</small>
            <div class="tags">
              @for (tag of tags(); track tag) {
                <label class="tag" [class.on]="picked().has(tag)">
                  <input type="checkbox" [checked]="picked().has(tag)" (change)="toggle(tag)" />
                  <span class="box">{{ picked().has(tag) ? '✓' : '' }}</span>
                  {{ 'fb.' + tag | t }}
                </label>
              }
            </div>
            <textarea
              rows="3"
              maxlength="1000"
              [(ngModel)]="comment"
              [placeholder]="'rate.detailsPh' | t"
            ></textarea>
          </div>
        }

        <div class="actions">
          <button type="button" class="skip" (click)="close()">{{ 'common.skip' | t }}</button>
          <button type="button" class="submit" [disabled]="!stars() || sending()" (click)="submit()">
            @if (sending()) { <ion-spinner name="crescent"></ion-spinner> } @else { {{ 'common.submit' | t }} }
          </button>
        </div>
      </div>
    </ion-content>
  `,
  styles: [
    `
      ion-content { --background: #111827; }
      .wrap { padding: 28px 20px 24px; display: flex; flex-direction: column; gap: 16px; min-height: 100%; }
      .head { text-align: center; display: grid; justify-items: center; gap: 6px; }
      .avatar { width: 64px; height: 64px; border-radius: 50%; background: #facc15; color: #111827; font-weight: 900; font-size: 28px;
        display: grid; place-items: center; }
      h2 { margin: 6px 0 0; font-size: 20px; }
      .head p { margin: 0; color: #9ca3af; font-size: 13.5px; }
      .stars { display: flex; justify-content: center; gap: 6px; }
      .star { background: none; padding: 4px; }
      .star ion-icon { font-size: 46px; color: #4b5563; transition: transform 0.15s, color 0.15s; }
      .star.on ion-icon { color: #facc15; }
      .star:active ion-icon { transform: scale(1.2); }
      .label { text-align: center; font-weight: 800; color: #facc15; min-height: 22px; display: flex; justify-content: center; gap: 6px; align-items: center; }
      .fb { display: grid; gap: 8px; background: #1f2937; border: 1px solid #374151; border-radius: 16px; padding: 14px; }
      .fb small { color: #9ca3af; font-size: 12px; margin-top: -4px; }
      .tags { display: flex; flex-wrap: wrap; gap: 8px; }
      .tag { display: inline-flex; align-items: center; gap: 7px; padding: 8px 12px; border-radius: 12px; background: #111827;
        border: 1px solid #374151; font-size: 13.5px; color: #e5e7eb; }
      .tag input { display: none; }
      .tag .box { width: 18px; height: 18px; border-radius: 5px; border: 2px solid #6b7280; display: grid; place-items: center;
        font-size: 12px; font-weight: 900; color: #111827; flex: none; }
      .tag.on { border-color: #facc15; background: rgba(250, 204, 21, 0.1); }
      .tag.on .box { background: #facc15; border-color: #facc15; }
      textarea { width: 100%; background: #111827; color: #fff; border: 1px solid #374151; border-radius: 12px; padding: 10px 12px;
        font: inherit; font-size: 14px; resize: vertical; }
      textarea:focus { outline: none; border-color: #facc15; }
      .actions { display: grid; grid-template-columns: 1fr 2fr; gap: 10px; margin-top: auto; }
      .actions button { border-radius: 14px; padding: 14px; font-weight: 800; font-size: 16px; }
      .skip { background: transparent; color: #9ca3af; border: 1px solid #374151; }
      .submit { background: #facc15; color: #111827; }
      .submit:disabled { opacity: 0.45; }
    `,
  ],
})
export class RateDriverComponent {
  // Plain @Input()s: ModalController.componentProps assigns these directly.
  @Input() rideId = '';
  @Input() driverName = '';
  @Input() vehicleType?: VehicleType;

  private api = inject(ApiService);
  private modal = inject(ModalController);

  readonly stars = signal(0);
  readonly picked = signal<Set<string>>(new Set());
  readonly saving = signal(false);
  readonly sending = signal(false);
  comment = '';

  initial() {
    return (this.driverName || '?').trim().charAt(0).toUpperCase();
  }
  tags() {
    if (this.stars() === 5) return COMPLIMENTS;
    const twoWheeler = !!this.vehicleType && TWO_WHEELERS.includes(this.vehicleType);
    return PROBLEMS.filter((t) => t !== 'NO_HELMET' || twoWheeler);
  }

  constructor() {
    addIcons({ star, starOutline });
  }

  /** Each tap updates the driver's rating straight away (the server replaces an earlier tap). */
  async pick(s: number) {
    if (s === this.stars()) return;
    const switchedGroup = (s === 5) !== (this.stars() === 5);
    this.stars.set(s);
    if (switchedGroup) this.picked.set(new Set()); // compliments vs problems
    this.saving.set(true);
    try {
      await this.api.post(`/api/rides/${this.rideId}/rate`, { rating: s });
    } catch {
      /* rating is best effort; feedback can still be sent */
    } finally {
      this.saving.set(false);
    }
  }

  toggle(tag: string) {
    const next = new Set(this.picked());
    if (next.has(tag)) next.delete(tag);
    else next.add(tag);
    this.picked.set(next);
  }

  async submit() {
    this.sending.set(true);
    const tags = [...this.picked()];
    const comment = this.comment.trim();
    let sent = false;
    try {
      if (tags.length || comment) {
        await this.api.post(`/api/rides/${this.rideId}/feedback`, { tags, comment });
        sent = true;
      }
    } catch {
      /* ignore: never block the rider */
    }
    this.sending.set(false);
    await this.modal.dismiss({ rated: this.stars(), feedback: sent }, 'done');
  }

  close() {
    void this.modal.dismiss(null, 'skip');
  }
}
