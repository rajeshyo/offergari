import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { Subscription } from 'rxjs';
import { SocketService } from '../../core/socket.service';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent, IonHeader, IonIcon, IonSpinner, IonToolbar } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline } from 'ionicons/icons';
import { ApiService } from '../../core/api.service';
import { DualModeService, DualStatus } from '../../core/dual-mode.service';
import { I18nService, OgDatePipe, TranslatePipe } from '../../core/i18n.service';
import { VehicleType, VerificationInfo } from '../../core/models';
import { SessionStore } from '../../core/session.store';
import { UiService } from '../../core/ui.service';
import { ALL_VEHICLES } from '../../core/vehicles';
import { DocUploaderComponent } from '../../shared/doc-uploader.component';
import { VehicleIconComponent } from '../../shared/vehicle-icon.component';

const TWO_WHEELERS: VehicleType[] = ['E_BIKE', 'BIKE'];

/**
 * Rider menu -> "Earn extra: drive part-time".
 * 1. vehicle  2. number + UPI + helmet promise  3. documents  -> admin approves -> Switch to Driver Mode.
 */
@Component({
  selector: 'app-drive-apply',
  standalone: true,
  imports: [IonHeader, IonToolbar, IonContent, IonIcon, IonSpinner, FormsModule, TranslatePipe, OgDatePipe, DocUploaderComponent, VehicleIconComponent],
  template: `
    <ion-header class="ion-no-border">
      <ion-toolbar>
        <div class="bar">
          <button class="icon-btn" (click)="back()" aria-label="Back"><ion-icon name="arrow-back-outline"></ion-icon></button>
          <b>💼 {{ 'dual.title' | t }}</b>
          <span class="spacer"></span>
        </div>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="page">
        @if (!s()) {
          <div class="center"><ion-spinner name="crescent"></ion-spinner></div>
        } @else {
          @let d = s()!;
          @if (d.status === 'NOT_APPLIED' || editing()) {
            <div class="hero">
              <b>{{ 'dual.hero' | t }}</b>
              <ul>
                <li>📦 {{ 'dual.b1' | t }}</li>
                <li>🧭 {{ 'dual.b2' | t }}</li>
                <li>🎁 {{ 'dual.b3' | t: { days: d.trialDays, price: d.shiftPrice ?? 9 } }}</li>
                <li>🔁 {{ 'dual.b4' | t }}</li>
              </ul>
              <small>{{ 'dual.rules' | t }}</small>
            </div>

            <h3>{{ 'dual.step1' | t }}</h3>
            <div class="vehicles">
              @for (v of vehicles(); track v.type) {
                <button class="veh" [class.on]="vehicleType() === v.type" (click)="vehicleType.set(v.type)" [attr.data-test]="'pt-' + v.type">
                  <og-vehicle-icon [type]="v.type" [size]="54"></og-vehicle-icon>
                  <span>{{ lang() === 'bn' ? v.bn : v.en }}</span>
                </button>
              }
            </div>
            @if (vehicleType() === 'E_BIKE') {
              <p class="note">🔋 {{ 'dual.ebikeNote' | t }}</p>
            }

            <h3>{{ 'dual.step2' | t }}</h3>
            <label class="field">
              <span>{{ 'dual.plate' | t }}</span>
              <input name="plate" [(ngModel)]="plate" placeholder="WB 02 AB 1234" autocapitalize="characters" />
            </label>
            <label class="field">
              <span>{{ 'dual.upi' | t }}</span>
              <input name="upi" [(ngModel)]="upi" placeholder="name@okaxis" autocapitalize="off" />
            </label>
            @if (isTwoWheeler()) {
              <label class="check">
                <input type="checkbox" name="helmet" [(ngModel)]="helmet" />
                <span>⛑️ {{ 'dual.helmet' | t }}</span>
              </label>
            }
            <button class="go" [disabled]="busy() || !vehicleType()" (click)="save()" data-test="pt-save">
              @if (busy()) { <ion-spinner name="crescent"></ion-spinner> } @else { {{ 'dual.next' | t }} }
            </button>
          } @else {
            <div class="status" [class]="'status ' + d.status" data-test="pt-status">
              <og-vehicle-icon [type]="d.vehicleType" [size]="60"></og-vehicle-icon>
              <div>
                <b>{{ 'dual.st.' + d.status | t }}</b>
                @if (d.status === 'REJECTED' && d.note) { <small class="why">{{ d.note }}</small> }
                <small>{{ d.vehicleNumber }} • {{ d.upiId }}</small>
                @if (d.status === 'APPROVED' && d.passExpiryDate) {
                  <small class="trial">🎁 {{ 'dual.trialUntil' | t: { date: (d.passExpiryDate | ogDate: 'day') } }}</small>
                }
              </div>
            </div>

            @if (d.status === 'APPROVED') {
              <button class="go" (click)="toDriver()" [disabled]="busy()" data-test="pt-go-driver">🔁 {{ 'dual.goDriver' | t }}</button>
            } @else {
              <h3>{{ 'dual.step3' | t }}</h3>
              <og-doc-uploader [info]="docInfo()" [types]="d.required" base="/api/dual/documents" (updated)="onDocs($event)"></og-doc-uploader>
              <button class="link" (click)="edit()">✏️ {{ 'dual.edit' | t }}</button>
            }
          }
        }
      </div>
    </ion-content>
  `,
  styles: [
    `
      .page { padding: 8px 16px 32px; display: flex; flex-direction: column; gap: 12px; }
      .center { display: grid; place-items: center; padding: 60px 0; }
      .hero { background: linear-gradient(135deg, #14532d, #111827); border: 1px solid #166534; border-radius: 18px; padding: 14px 16px; display: grid; gap: 8px; }
      .hero b { font-size: 16px; color: #fff; }
      .hero ul { margin: 0; padding-left: 4px; list-style: none; display: grid; gap: 5px; font-size: 13.5px; color: #dcfce7; }
      .hero small { color: #a7f3d0; font-size: 12px; line-height: 1.4; }
      h3 { margin: 6px 0 0; font-size: 15px; }
      .vehicles { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 8px; }
      .veh { background: #1f2937; border: 2px solid #374151; border-radius: 14px; padding: 6px 4px 8px; display: grid; justify-items: center; gap: 2px; color: #e5e7eb; font-size: 12.5px; font-weight: 700; }
      .veh.on { border-color: #facc15; background: rgba(250, 204, 21, 0.1); color: #fde68a; }
      .note { margin: 0; color: #a5f3fc; font-size: 12.5px; }
      .field { display: grid; gap: 4px; font-size: 13px; color: #9ca3af; }
      .field input { background: #111827; border: 1px solid #374151; border-radius: 12px; padding: 12px; color: #fff; font-size: 15px; }
      .check { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; color: #e5e7eb; background: #1f2937; border: 1px solid #374151; border-radius: 12px; padding: 12px; }
      .check input { width: 20px; height: 20px; margin: 0; flex: none; accent-color: #facc15; }
      .go { background: #facc15; color: #111827; font-weight: 800; font-size: 16px; border-radius: 14px; padding: 14px; display: flex; justify-content: center; }
      .go:disabled { opacity: 0.6; }
      .link { background: none; color: #93c5fd; font-size: 13.5px; padding: 6px; }
      .status { display: flex; gap: 12px; align-items: center; background: #1f2937; border: 1px solid #374151; border-radius: 16px; padding: 12px 14px; }
      .status div { display: grid; gap: 4px; }
      .status b { color: #fff; font-size: 14.5px; line-height: 1.35; }
      .status small { color: #9ca3af; font-size: 12.5px; }
      .status.APPROVED { border-color: #22c55e; background: rgba(34, 197, 94, 0.08); }
      .status.PENDING { border-color: rgba(250, 204, 21, 0.5); }
      .status.REJECTED { border-color: #ef4444; }
      .why { color: #fca5a5 !important; }
      .trial { color: #fde68a !important; font-weight: 700; }
    `,
  ],
})
export class DriveApplyPage implements OnInit, OnDestroy {
  private socket = inject(SocketService);
  private sub?: Subscription;
  private api = inject(ApiService);
  private dual = inject(DualModeService);
  private router = inject(Router);
  private ui = inject(UiService);
  private i18n = inject(I18nService);
  private session = inject(SessionStore);

  s = signal<DualStatus | null>(null);
  editing = signal(false);
  busy = signal(false);
  vehicleType = signal<VehicleType | null>(null);
  plate = '';
  upi = '';
  helmet = false;
  lang = this.i18n.lang;

  vehicles = computed(() => {
    const allowed = this.s()?.vehicles ?? [];
    return ALL_VEHICLES.filter((v) => allowed.includes(v.type));
  });
  isTwoWheeler = computed(() => TWO_WHEELERS.includes(this.vehicleType() as VehicleType));
  docInfo = computed<VerificationInfo>(() => {
    const d = this.s()!;
    return { status: d.status === 'NOT_APPLIED' ? 'NOT_SUBMITTED' : d.status, note: d.note, required: d.required, documents: d.documents };
  });

  constructor() {
    addIcons({ arrowBackOutline });
  }

  ngOnInit() {
    void this.load();
    // Admin approved / asked to re-upload: show it right away.
    this.sub = this.socket.on('verification_changed').subscribe(() => void this.load());
  }

  ngOnDestroy() {
    this.sub?.unsubscribe();
  }

  async load() {
    try {
      const d = await this.dual.status();
      this.s.set(d);
      this.vehicleType.set(d.vehicleType);
      this.plate = d.vehicleNumber;
      this.upi = d.upiId;
      this.helmet = d.helmetPledge;
      // Approved while this screen was closed: the menu needs the new state too.
      if (d.status === 'APPROVED' && !this.session.user()?.isVerified) void this.dual.refreshUser();
    } catch (e) {
      await this.ui.error(e);
    }
  }

  edit() {
    this.editing.set(true);
  }

  async save() {
    this.busy.set(true);
    try {
      const d = await this.api.post<DualStatus>('/api/dual/apply', {
        vehicleType: this.vehicleType(),
        vehicleNumber: this.plate,
        upiId: this.upi,
        helmet: this.isTwoWheeler() ? this.helmet : undefined,
      });
      this.s.set(d);
      this.editing.set(false);
      void this.dual.refreshUser();
    } catch (e) {
      await this.ui.error(e);
    } finally {
      this.busy.set(false);
    }
  }

  onDocs(info: VerificationInfo) {
    const d = this.s();
    if (d) this.s.set({ ...d, status: info.status, documents: info.documents });
  }

  async toDriver() {
    this.busy.set(true);
    await this.dual.switchTo('DRIVER');
    this.busy.set(false);
  }

  back() {
    void this.router.navigateByUrl('/rider', { replaceUrl: true });
  }
}
