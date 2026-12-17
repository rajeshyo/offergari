import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Share } from '@capacitor/share';
import { IonContent, IonHeader, IonIcon, IonRefresher, IonRefresherContent, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, copyOutline, shareSocialOutline } from 'ionicons/icons';
import { ApiService } from '../../core/api.service';
import { I18nService, OgDatePipe, TranslatePipe } from '../../core/i18n.service';
import { SessionStore } from '../../core/session.store';
import { UiService } from '../../core/ui.service';
import { copyText } from '../../shared/upi-qr.component';

interface Friend {
  name: string;
  joinedAt: string;
  state: 'PENDING' | 'REWARDED';
  approved?: boolean;
  docs?: string;
  trips: number;
  tripsNeeded: number;
}
interface Summary {
  code: string;
  role: 'DRIVER' | 'RIDER';
  rules: { daysPerFriend?: number; tripsNeeded: number; monthTarget?: number; monthBonusDays?: number; waiverEvery?: number; vipEvery?: number; vipDays?: number };
  joined: number;
  rewarded: number;
  thisMonth: number;
  cancelWaivers: number;
  vipUntil: string | null;
  friends: Friend[];
}
interface Coupon {
  _id: string;
  partner: string;
  title: string;
  details: string;
  unlockType: 'REFERRALS' | 'RIDES' | 'FREE';
  unlockCount: number;
  progress: number;
  validUntil: string | null;
  unlocked: boolean;
  code: string | null;
  /** every N rides (5-ride streak) */
  repeat?: boolean;
  available?: number;
  usedCount?: number;
  lastUsedAt?: string | null;
}

/** Menu -> Refer & Earn (riders and drivers): my code, rules, progress, friends, rider coupons. */
@Component({
  selector: 'app-refer',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonSpinner, IonRefresher, IonRefresherContent, TranslatePipe, OgDatePipe],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>🎁 {{ 'refer.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="load($event)">
        <ion-refresher-content></ion-refresher-content>
      </ion-refresher>
      <div class="page">
        @if (!s()) {
          <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
        } @else {
          @let d = s()!;
          <div class="code-card">
            <small>{{ 'refer.yourCode' | t }}</small>
            <div class="code" data-test="ref-code">{{ d.code }}</div>
            <div class="btns">
              <button class="btn" (click)="copy()"><ion-icon name="copy-outline"></ion-icon>{{ 'refer.copy' | t }}</button>
              <button class="btn primary" (click)="share()"><ion-icon name="share-social-outline"></ion-icon>{{ 'refer.share' | t }}</button>
            </div>
            <p class="how">{{ (isDriver() ? 'refer.howDriver' : 'refer.howRider') | t }}</p>
          </div>

          <div class="rules">
            @if (isDriver()) {
              <div>🎟️ {{ 'refer.ruleD1' | t: { days: d.rules.daysPerFriend } }}</div>
              <div>✅ {{ 'refer.ruleD2' | t: { trips: d.rules.tripsNeeded } }}</div>
              <div>🏆 {{ 'refer.ruleD3' | t: { target: d.rules.monthTarget, bonus: d.rules.monthBonusDays } }}</div>
            } @else {
              <div>✅ {{ 'refer.ruleR1' | t }}</div>
              <div>🛡️ {{ 'refer.ruleR2' | t: { n: d.rules.waiverEvery } }}</div>
              <div>👑 {{ 'refer.ruleR3' | t: { n: d.rules.vipEvery, days: d.rules.vipDays } }}</div>
            }
          </div>

          <div class="stats">
            <div><small>{{ 'refer.joined' | t }}</small><b>{{ d.joined }}</b></div>
            <div><small>{{ 'refer.rewarded' | t }}</small><b>{{ d.rewarded }}</b></div>
            <div><small>{{ 'refer.thisMonth' | t }}</small><b>{{ d.thisMonth }}</b></div>
          </div>

          @if (isDriver()) {
            <div class="progress">
              <div class="label">{{ 'refer.monthProgress' | t: { n: d.thisMonth, target: d.rules.monthTarget } }}</div>
              <div class="track"><i [style.width.%]="monthPct()"></i></div>
            </div>
          } @else {
            <div class="perks">
              <div class="perk"><span>🛡️ {{ 'refer.waivers' | t }}</span><b>{{ d.cancelWaivers }}</b></div>
              @if (d.vipUntil) {
                <div class="perk vip"><span>👑 {{ 'refer.vipUntil' | t: { date: (d.vipUntil | ogDate) } }}</span></div>
              }
            </div>
          }

          <h3>{{ 'refer.friends' | t }}</h3>
          @if (!d.friends.length) {
            <p class="muted">{{ 'refer.noFriends' | t }}</p>
          }
          @for (f of d.friends; track $index) {
            <div class="friend">
              <div class="fl">
                <b>{{ f.name }}</b>
                <small>{{ f.joinedAt | ogDate }}</small>
                @if (isDriver() && f.state !== 'REWARDED') {
                  <small>{{ (f.approved ? 'refer.docsOk' : 'refer.docsPending') | t }} • {{ 'refer.trips' | t: { n: f.trips, need: f.tripsNeeded } }}</small>
                }
              </div>
              <span class="tag" [class.ok]="f.state === 'REWARDED'">{{ (f.state === 'REWARDED' ? 'refer.done' : 'refer.pending') | t }}</span>
            </div>
          }

          @if (!isDriver() && coupons().length) {
            <h3>🏷️ {{ 'refer.coupons' | t }}</h3>
            <p class="muted">{{ 'refer.couponsHint' | t }}</p>
            @for (c of coupons(); track c._id) {
              <div class="coupon" [class.locked]="!c.unlocked">
                <div class="cl">
                  <b>{{ c.partner }}</b>
                  <span>{{ c.title }}</span>
                  @if (c.details) { <small>{{ c.details }}</small> }
                  @if (c.validUntil) { <small>{{ 'refer.validTill' | t: { date: (c.validUntil | ogDate) } }}</small> }
                </div>
                @if (c.repeat) {
                  <div class="rep" [attr.data-test]="'voucher-' + c.partner">
                    <small>{{ 'streak.every' | t: { n: c.unlockCount } }} • {{ c.progress }}/{{ c.unlockCount }}</small>
                    @if (usedNow()[c._id]; as at) {
                      <button class="ccode" (click)="copyCoupon(c.code!)">{{ c.code }}</button>
                      <small class="used">{{ 'streak.used' | t: { time: at } }}</small>
                    } @else if ((c.available ?? 0) > 0) {
                      <small class="ready">{{ 'streak.have' | t: { n: c.available } }}</small>
                      <button class="ccode" (click)="useVoucher(c)" data-test="voucher-use">{{ 'streak.use' | t }}</button>
                    } @else {
                      <small class="lock">🔒 {{ 'refer.unlockRides' | t: { n: c.unlockCount, have: c.progress } }}</small>
                    }
                  </div>
                } @else if (c.unlocked) {
                  <button class="ccode" (click)="copyCoupon(c.code!)">{{ c.code }}</button>
                } @else {
                  <small class="lock">🔒 {{ (c.unlockType === 'RIDES' ? 'refer.unlockRides' : 'refer.unlockRefs') | t: { n: c.unlockCount, have: c.progress } }}</small>
                }
              </div>
            }
          }
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .page { padding: 8px 16px 28px; display: flex; flex-direction: column; gap: 12px; }
      .center { display: grid; place-items: center; padding: 60px 0; }
      .code-card { background: linear-gradient(135deg, #1e3a8a, #111827); border: 1px solid #334155; border-radius: 18px; padding: 16px; text-align: center; display: grid; gap: 8px; }
      .code-card small { color: #cbd5e1; }
      .code { font-size: 34px; font-weight: 900; letter-spacing: 6px; color: #facc15; font-family: ui-monospace, monospace; }
      .btns { display: flex; gap: 10px; justify-content: center; }
      .btn { display: inline-flex; align-items: center; gap: 6px; padding: 9px 16px; border-radius: 12px; border: 1px solid #475569; background: #1f2937; color: #fff; font-weight: 700; font-size: 14px; }
      .btn.primary { background: #facc15; color: #111827; border-color: #facc15; }
      .how { margin: 0; color: #cbd5e1; font-size: 12.5px; }
      .rules { background: #1f2937; border: 1px solid #374151; border-radius: 14px; padding: 12px 14px; display: grid; gap: 6px; font-size: 13.5px; color: #e5e7eb; }
      .stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      .stats div { background: #1f2937; border: 1px solid #374151; border-radius: 14px; padding: 8px 10px; display: grid; text-align: center; }
      .stats small { color: #9ca3af; font-size: 11.5px; }
      .stats b { font-size: 20px; color: #facc15; }
      .progress .label { font-size: 13px; color: #d1d5db; margin-bottom: 6px; }
      .track { height: 10px; background: #374151; border-radius: 999px; overflow: hidden; }
      .track i { display: block; height: 100%; background: linear-gradient(90deg, #facc15, #22c55e); }
      .perks { display: grid; gap: 8px; }
      .perk { display: flex; justify-content: space-between; align-items: center; background: #1f2937; border: 1px solid #374151; border-radius: 12px; padding: 10px 14px; font-size: 14px; }
      .perk b { color: #facc15; font-size: 18px; }
      .perk.vip { border-color: #facc15; background: rgba(250, 204, 21, 0.1); color: #fde68a; font-weight: 700; }
      h3 { margin: 8px 0 0; font-size: 15px; }
      .muted { color: #9ca3af; font-size: 13px; margin: 0; }
      .friend { display: flex; justify-content: space-between; align-items: center; gap: 8px; background: #1f2937; border: 1px solid #374151; border-radius: 12px; padding: 10px 12px; }
      .fl { display: grid; gap: 2px; }
      .fl small { color: #9ca3af; font-size: 12px; }
      .tag { font-size: 11.5px; font-weight: 800; padding: 3px 9px; border-radius: 999px; background: rgba(250, 204, 21, 0.15); color: #facc15; flex: none; }
      .tag.ok { background: rgba(34, 197, 94, 0.15); color: #4ade80; }
      .coupon { display: flex; justify-content: space-between; align-items: center; gap: 10px; background: #1f2937; border: 1px dashed #facc15; border-radius: 14px; padding: 12px; }
      .coupon.locked { border-color: #4b5563; opacity: 0.8; }
      .rep { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; text-align: right; }
      .rep .ready { color: #86efac; font-weight: 800; }
      .rep .used { color: #86efac; font-size: 11.5px; }
      .cl { display: grid; gap: 2px; }
      .cl span { color: #e5e7eb; font-size: 13.5px; }
      .cl small { color: #9ca3af; font-size: 12px; }
      .ccode { background: #facc15; color: #111827; font-weight: 900; letter-spacing: 1px; border-radius: 10px; padding: 8px 10px; border: 0; flex: none; }
      .lock { color: #9ca3af; font-size: 12px; text-align: right; max-width: 45%; }
    `,
  ],
})
export class ReferPage implements OnInit {
  readonly i18n = inject(I18nService);
  private api = inject(ApiService);
  private ui = inject(UiService);
  private router = inject(Router);
  private session = inject(SessionStore);

  readonly s = signal<Summary | null>(null);
  readonly coupons = signal<Coupon[]>([]);
  readonly isDriver = computed(() => this.session.role() === 'DRIVER');
  readonly monthPct = computed(() => {
    const d = this.s();
    return d ? Math.min(100, Math.round((d.thisMonth / (d.rules.monthTarget || 7)) * 100)) : 0;
  });

  constructor() {
    addIcons({ arrowBackOutline, copyOutline, shareSocialOutline });
  }

  ngOnInit() {
    void this.load();
  }

  async load(ev?: CustomEvent) {
    try {
      const [s, c] = await Promise.all([
        this.api.get<Summary>('/api/referrals/me'),
        this.isDriver() ? Promise.resolve({ coupons: [] as Coupon[] }) : this.api.get<{ coupons: Coupon[] }>('/api/coupons'),
      ]);
      this.s.set(s);
      this.coupons.set(c.coupons);
    } catch (e) {
      void this.ui.error(e);
    } finally {
      (ev?.target as HTMLIonRefresherElement | undefined)?.complete();
    }
  }

  async copy() {
    const code = this.s()?.code;
    if (code && (await copyText(code))) await this.ui.toast(this.i18n.t('refer.copied'), 'success');
  }

  /** Voucher shown at the shop just now: coupon id -> time used. */
  readonly usedNow = signal<Record<string, string>>({});

  async useVoucher(c: Coupon) {
    if (!(await this.ui.confirm(c.partner, this.i18n.t('streak.useQ', { partner: c.partner })))) return;
    try {
      const r = await this.api.post<{ code: string; usedAt: string }>(`/api/coupons/${c._id}/use`, {});
      const at = new Date(r.usedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
      this.usedNow.set({ ...this.usedNow(), [c._id]: at });
      this.coupons.set(this.coupons().map((x) => (x._id === c._id ? { ...x, code: r.code, available: Math.max(0, (x.available ?? 1) - 1) } : x)));
    } catch (e) {
      await this.ui.error(e);
    }
  }

  async copyCoupon(code: string) {
    if (await copyText(code)) await this.ui.toast(this.i18n.t('refer.copied'), 'success');
  }

  async share() {
    const code = this.s()?.code;
    if (!code) return;
    const text = this.i18n.t('refer.shareText', { code });
    try {
      await Share.share({ title: 'OfferGari', text, dialogTitle: this.i18n.t('refer.share') });
    } catch {
      if (await copyText(text)) await this.ui.toast(this.i18n.t('refer.copied'), 'success');
    }
  }

  back() {
    void this.router.navigateByUrl(this.isDriver() ? '/driver' : '/rider', { replaceUrl: true });
  }
}
