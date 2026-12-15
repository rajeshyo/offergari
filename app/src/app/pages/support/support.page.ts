import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, logoWhatsapp } from 'ionicons/icons';
import { ApiService } from '../../core/api.service';
import { ConfigService } from '../../core/config.service';
import { I18nService, OgDatePipe, TranslatePipe } from '../../core/i18n.service';
import { Landmark } from '../../core/models';
import { SessionStore } from '../../core/session.store';
import { UiService } from '../../core/ui.service';
import { openExternal, whatsappLink } from '../../core/util';

interface Ticket {
  _id: string;
  category: string;
  message: string;
  status: 'OPEN' | 'RESOLVED' | 'REJECTED';
  adminNote?: string;
  createdAt: string;
  resolvedAt?: string;
}
interface RecentRide {
  _id: string;
  pickupLandmark: Landmark;
  dropLandmark: Landmark;
  createdAt: string;
  status: string;
}

const COMMON = ['APP_PROBLEM', 'PAYMENT', 'FARE', 'FRAUD', 'SAFETY', 'SUGGESTION', 'OTHER'];

/** Menu -> Feedback & Support (riders and drivers): send a problem, see the team's replies. */
@Component({
  selector: 'app-support',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonSpinner, FormsModule, TranslatePipe, OgDatePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>🆘 {{ 'sup.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        <p class="intro">{{ 'sup.intro' | t }}</p>

        <h3>{{ 'sup.category' | t }}</h3>
        <div class="cats">
          @for (c of categories(); track c) {
            <button [class.on]="category() === c" (click)="category.set(c)" [attr.data-test]="'cat-' + c">{{ 'sup.c.' + c | t }}</button>
          }
        </div>

        @if (rides().length) {
          <label class="field">
            <span>{{ 'sup.ride' | t }}</span>
            <select name="ride" [ngModel]="rideId()" (ngModelChange)="rideId.set($event)">
              <option value="">{{ 'sup.noRide' | t }}</option>
              @for (r of rides(); track r._id) {
                <option [value]="r._id">{{ r.createdAt | ogDate: 'dt' }} • {{ i18n.lm(r.pickupLandmark) }} → {{ i18n.lm(r.dropLandmark) }}</option>
              }
            </select>
          </label>
        }

        <label class="field">
          <span>{{ 'sup.message' | t }}</span>
          <textarea name="message" rows="4" maxlength="1000" [ngModel]="message()" (ngModelChange)="message.set($event)" [placeholder]="'sup.placeholder' | t"></textarea>
        </label>
        <button class="go" (click)="send()" [disabled]="busy() || message().trim().length < 5" data-test="sup-send">
          @if (busy()) { <ion-spinner name="crescent"></ion-spinner> } @else { {{ 'sup.send' | t }} }
        </button>
        @if (wa()) {
          <button class="wa" (click)="whatsapp()"><ion-icon name="logo-whatsapp"></ion-icon> {{ 'sup.whatsapp' | t }}</button>
        }

        <h3>{{ 'sup.mine' | t }}</h3>
        @for (t of tickets(); track t._id) {
          <div class="ticket" [class]="'ticket ' + t.status" data-test="ticket">
            <div class="top">
              <b>{{ 'sup.c.' + t.category | t }}</b>
              <span class="st">{{ 'sup.st.' + t.status | t }}</span>
            </div>
            <p>{{ t.message }}</p>
            @if (t.adminNote) {
              <div class="reply"><small>{{ 'sup.reply' | t }}</small>{{ t.adminNote }}</div>
            }
            <small class="when">{{ t.createdAt | ogDate: 'dt' }}</small>
          </div>
        } @empty {
          <p class="muted">{{ 'sup.none' | t }}</p>
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .page { padding: 8px 16px 32px; display: flex; flex-direction: column; gap: 10px; }
      .intro { margin: 0; color: #cbd5e1; font-size: 13.5px; line-height: 1.45; }
      h3 { margin: 8px 0 0; font-size: 15px; }
      .cats { display: flex; flex-wrap: wrap; gap: 6px; }
      .cats button { background: #1f2937; border: 1px solid #374151; color: #e5e7eb; border-radius: 999px; padding: 7px 12px; font-size: 13px; font-weight: 600; }
      .cats button.on { background: #facc15; border-color: #facc15; color: #111827; }
      .field { display: grid; gap: 4px; font-size: 13px; color: #9ca3af; }
      .field select, .field textarea { background: #111827; border: 1px solid #374151; border-radius: 12px; padding: 11px; color: #fff; font-size: 15px; font-family: inherit; width: 100%; max-width: 100%; min-width: 0; box-sizing: border-box; }
      .field select { text-overflow: ellipsis; }
      .go { background: #facc15; color: #111827; font-weight: 800; font-size: 16px; border-radius: 14px; padding: 13px; display: flex; justify-content: center; }
      .go:disabled { opacity: 0.55; }
      .wa { background: none; color: #4ade80; font-weight: 700; font-size: 14px; display: flex; gap: 6px; align-items: center; justify-content: center; padding: 6px; }
      .ticket { background: #1f2937; border: 1px solid #374151; border-left-width: 4px; border-radius: 12px; padding: 10px 12px; display: grid; gap: 4px; }
      .ticket.OPEN { border-left-color: #facc15; }
      .ticket.RESOLVED { border-left-color: #22c55e; }
      .ticket.REJECTED { border-left-color: #6b7280; }
      .top { display: flex; justify-content: space-between; gap: 8px; }
      .st { font-size: 12px; font-weight: 800; color: #facc15; }
      .RESOLVED .st { color: #4ade80; }
      .REJECTED .st { color: #9ca3af; }
      .ticket p { margin: 0; font-size: 13.5px; color: #e5e7eb; white-space: pre-wrap; }
      .reply { background: rgba(34, 197, 94, 0.1); border-radius: 8px; padding: 6px 8px; font-size: 13px; color: #dcfce7; display: grid; gap: 2px; }
      .reply small { color: #86efac; font-weight: 700; font-size: 11px; }
      .when { color: #6b7280; font-size: 11px; }
      .muted { color: #9ca3af; font-size: 13px; margin: 0; }
    `,
  ],
})
export class SupportPage implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  private ui = inject(UiService);
  private session = inject(SessionStore);
  private config = inject(ConfigService);
  readonly i18n = inject(I18nService);

  category = signal('APP_PROBLEM');
  rideId = signal('');
  message = signal('');
  busy = signal(false);
  tickets = signal<Ticket[]>([]);
  rides = signal<RecentRide[]>([]);
  isDriver = computed(() => this.session.role() === 'DRIVER');
  categories = computed(() => {
    const [first, ...rest] = COMMON;
    return [first, this.isDriver() ? 'RIDER_BEHAVIOUR' : 'DRIVER_BEHAVIOUR', ...rest];
  });
  wa = computed(() => this.config.config().supportWhatsApp);

  constructor() {
    addIcons({ arrowBackOutline, logoWhatsapp });
  }

  ngOnInit() {
    void this.load();
    this.api
      .get<{ items: RecentRide[] }>('/api/rides/history')
      .then((r) => this.rides.set(r.items.slice(0, 10)))
      .catch(() => undefined);
  }

  async load() {
    try {
      this.tickets.set((await this.api.get<{ items: Ticket[] }>('/api/support')).items);
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async send() {
    this.busy.set(true);
    try {
      await this.api.post('/api/support', { category: this.category(), message: this.message().trim(), rideId: this.rideId() || undefined });
      this.message.set('');
      this.rideId.set('');
      await this.ui.toast(this.i18n.t('sup.sent'), 'success');
      await this.load();
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  whatsapp() {
    void openExternal(whatsappLink(this.wa(), 'OfferGari help: '));
  }

  back() {
    void this.router.navigateByUrl(this.isDriver() ? '/driver' : '/rider', { replaceUrl: true });
  }
}
