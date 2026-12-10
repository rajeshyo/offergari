import { Component, Input, inject } from '@angular/core';
import { IonButton, IonContent, ModalController } from '@ionic/angular/standalone';
import { TranslatePipe } from '../core/i18n.service';

/**
 * Bottom sheet shown before searching for a Toto Sharing ride: explains that
 * only ONE seat is booked to the rider's drop and the driver may fill the rest.
 * Dismisses with role 'confirm' (find drivers) or 'cancel'.
 */
@Component({
  selector: 'og-sharing-info',
  standalone: true,
  imports: [IonContent, IonButton, TranslatePipe],
  template: `
    <ion-content class="ion-padding">
      <div class="sheet">
        <div class="icon">🛺👥</div>
        <h2>{{ 'share.title' | t }}</h2>

        <div class="seat">
          <span class="big">1</span>
          <div>
            <b>{{ 'share.oneSeat' | t }}</b>
            <small>{{ 'share.toDrop' | t: { drop: drop } }}</small>
          </div>
          <span class="fare">₹{{ fare }}</span>
        </div>

        <ul>
          <li><span>👥</span>{{ 'share.point1' | t }}</li>
          <li><span>🛑</span>{{ 'share.point2' | t }}</li>
          <li><span>💰</span>{{ 'share.point3' | t: { fare: fare } }}</li>
          <li><span>🧳</span>{{ 'share.point4' | t }}</li>
        </ul>

        <ion-button expand="block" class="cta" (click)="close('confirm')">{{ 'share.ok' | t }}</ion-button>
        <ion-button expand="block" fill="clear" color="light" (click)="close('cancel')">{{ 'share.change' | t }}</ion-button>
      </div>
    </ion-content>
  `,
  styles: [
    `
      .sheet { display: flex; flex-direction: column; gap: 12px; padding-bottom: env(safe-area-inset-bottom); }
      .icon { font-size: 40px; text-align: center; }
      h2 { margin: 0; text-align: center; font-size: 20px; font-weight: 900; }
      .seat { display: flex; align-items: center; gap: 12px; background: rgba(250, 204, 21, 0.1); border: 2px solid #facc15; border-radius: 16px; padding: 12px; }
      .seat .big { width: 44px; height: 44px; border-radius: 12px; background: #facc15; color: #111827; font-size: 26px; font-weight: 900; display: flex; align-items: center; justify-content: center; flex: 0 0 auto; }
      .seat div { flex: 1; display: flex; flex-direction: column; min-width: 0; }
      .seat small { color: #9ca3af; }
      .seat .fare { font-size: 22px; font-weight: 900; color: #facc15; }
      ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
      li { display: flex; gap: 10px; align-items: flex-start; font-size: 14px; line-height: 1.4; color: #e5e7eb; }
      li span { font-size: 18px; }
      ion-button { margin: 0; }
    `,
  ],
})
export class SharingInfoComponent {
  private modalCtrl = inject(ModalController);
  @Input() drop = '';
  @Input() fare = 0;

  close(role: 'confirm' | 'cancel') {
    void this.modalCtrl.dismiss(null, role);
  }
}
