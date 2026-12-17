import { Component, Input, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { IonContent, IonIcon, IonSpinner, ModalController } from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { closeOutline, moonOutline, star } from 'ionicons/icons';
import { Subscription } from 'rxjs';
import { AlertSoundService } from '../../../core/alert-sound.service';
import { ConfigService } from '../../../core/config.service';
import { I18nService, TranslatePipe, ZonePipe } from '../../../core/i18n.service';
import { Ride, RideAlert } from '../../../core/models';
import { SessionStore } from '../../../core/session.store';
import { SocketService } from '../../../core/socket.service';
import { UiService } from '../../../core/ui.service';
import { vehicleMeta } from '../../../core/vehicles';
import { CountdownBarComponent } from '../../../shared/countdown-bar.component';

export type AlertResult = { outcome: 'accepted'; ride: Ride } | { outcome: 'closed' | 'taken' | 'expired' | 'declined' };

/**
 * Full-screen incoming ride card: 25 s countdown, looping alert sound,
 * big ACCEPT button and +₹10 / +₹20 / +₹30 counter-bid buttons.
 */
@Component({
  selector: 'og-incoming-alert',
  standalone: true,
  imports: [IonContent, IonIcon, IonSpinner, TranslatePipe, ZonePipe, CountdownBarComponent],
  templateUrl: './incoming-alert.component.html',
  styleUrls: ['./incoming-alert.component.scss'],
})
export class IncomingAlertComponent implements OnInit, OnDestroy {
  private modalCtrl = inject(ModalController);
  private socket = inject(SocketService);
  private sound = inject(AlertSoundService);
  private ui = inject(UiService);
  private session = inject(SessionStore);
  config = inject(ConfigService);
  i18n = inject(I18nService);

  @Input() alert!: RideAlert;

  readonly vehicleMeta = vehicleMeta;
  readonly increments = [10, 20, 30, 40, 50];

  fare = signal(0);
  busy = signal<string | null>(null);
  /** After a counter bid: waiting for the rider until this time. */
  waitingUntil = signal<string | null>(null);
  sentAmount = signal(0);
  /** Countdown for this card (restarted when the rider says no to our price). */
  alertUntil = signal('');
  /** Price the rider said no to (shown as a hint to offer a better one). */
  rejected = signal<number | null>(null);
  /** Pickup fuel bonus included in the fare. */
  fuel = signal(0);

  private subs = new Subscription();
  private closed = false;

  constructor() {
    addIcons({ closeOutline, moonOutline, star });
  }

  ngOnInit() {
    this.fare.set(this.alert.offeredFare);
    this.alertUntil.set(this.alert.alertExpiresAt);
    this.rejected.set(this.alert.declinedAmount ?? null);
    this.sound.start(this.alert.longTrip ? 'long' : 'ride');
    this.fuel.set(this.alert.fuelBonus ?? 0);
    const id = this.alert.rideId;

    this.subs.add(
      this.socket.on<{ rideId: string }>('ride_taken').subscribe((e) => e.rideId === id && this.close({ outcome: 'taken' }))
    );
    this.subs.add(
      this.socket
        .on<{ rideId: string; declinedAmount?: number | null; offeredFare?: number; alertExpiresAt?: string }>('bid_declined')
        .subscribe((e) => {
          if (e.rideId !== id) return;
          // Keep the card open: the driver can offer a better price or accept the rider's fare.
          this.waitingUntil.set(null);
          this.rejected.set(e.declinedAmount ?? this.sentAmount());
          if (e.offeredFare) this.fare.set(e.offeredFare);
          this.alertUntil.set(e.alertExpiresAt || this.freshUntil());
          this.sound.start(this.alert.longTrip ? 'long' : 'ride');
        })
    );
    this.subs.add(
      this.socket.on<{ rideId: string; offeredFare: number; fuelBonus?: number }>('ride_updated').subscribe((e) => {
        if (e.rideId !== id) return;
        this.fare.set(e.offeredFare);
        if (e.fuelBonus) this.fuel.set(e.fuelBonus);
      })
    );
    this.subs.add(
      this.socket.on<Ride>('ride_confirmed').subscribe((ride) => {
        if (ride._id === id && ride.driver?._id === this.session.user()?._id) this.close({ outcome: 'accepted', ride });
      })
    );
  }

  ngOnDestroy() {
    this.sound.stop();
    this.subs.unsubscribe();
  }

  /** 25 s alert window ran out without action. */
  onAlertTimeout() {
    if (!this.waitingUntil()) this.close({ outcome: 'expired' });
  }

  /** Counter-bid wait ran out: let the driver try again or close. */
  onBidTimeout() {
    this.waitingUntil.set(null);
    this.alertUntil.set(this.freshUntil());
  }

  private freshUntil(): string {
    return new Date(Date.now() + this.config.config().driverAlertSec * 1000).toISOString();
  }

  async accept() {
    this.busy.set('accept');
    try {
      const res = await this.socket.emit<{ ride: Ride }>('accept_ride', { rideId: this.alert.rideId });
      this.close({ outcome: 'accepted', ride: res.ride });
    } catch (e: any) {
      await this.ui.error(e);
      if (e?.code === 'RIDE_TAKEN') this.close({ outcome: 'taken' });
    } finally {
      this.busy.set(null);
    }
  }

  async counter(inc: number) {
    this.busy.set('c' + inc);
    try {
      const res = await this.socket.emit<{ bid: { amount: number; expiresAt: string } }>('driver_counter_bid', {
        rideId: this.alert.rideId,
        increment: inc,
      });
      this.sound.stop();
      this.sentAmount.set(res.bid.amount);
      this.rejected.set(null);
      this.waitingUntil.set(res.bid.expiresAt);
    } catch (e: any) {
      await this.ui.error(e);
      if (e?.code === 'RIDE_TAKEN') this.close({ outcome: 'taken' });
    } finally {
      this.busy.set(null);
    }
  }

  /** 1-tap counter from the driver's own rate card (server computes the amount). */
  async counterMyRate() {
    this.busy.set('mine');
    try {
      const res = await this.socket.emit<{ bid: { amount: number; expiresAt: string } }>('driver_counter_bid', { rideId: this.alert.rideId, myRate: true });
      this.sound.stop();
      this.sentAmount.set(res.bid.amount);
      this.waitingUntil.set(res.bid.expiresAt);
      this.rejected.set(null);
    } catch (e: any) {
      await this.ui.error(e);
      if (e?.code === 'RIDE_TAKEN') this.close({ outcome: 'taken' });
    } finally {
      this.busy.set(null);
    }
  }

  skip() {
    void this.socket.emit('driver_ignore_ride', { rideId: this.alert.rideId }).catch(() => undefined);
    this.close({ outcome: 'closed' });
  }

  close(result: AlertResult) {
    if (this.closed) return;
    this.closed = true;
    this.sound.stop();
    void this.modalCtrl.dismiss(result, result.outcome);
  }
}
