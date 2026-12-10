import { Injectable } from '@angular/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

/** Loud looping ride-alert tone + vibration while the incoming-ride card is open. */
@Injectable({ providedIn: 'root' })
export class AlertSoundService {
  private audio: HTMLAudioElement | null = null;
  private vibrateTimer: ReturnType<typeof setInterval> | null = null;

  start(): void {
    this.stop();
    try {
      this.audio = new Audio('assets/sounds/ride_alert.wav');
      this.audio.loop = true;
      this.audio.volume = 1;
      void this.audio.play().catch(() => undefined);
    } catch {
      /* ignore */
    }
    const buzz = () => Haptics.vibrate({ duration: 600 }).catch(() => undefined);
    buzz();
    this.vibrateTimer = setInterval(buzz, 1500);
  }

  stop(): void {
    this.audio?.pause();
    this.audio = null;
    if (this.vibrateTimer) clearInterval(this.vibrateTimer);
    this.vibrateTimer = null;
  }

  tap(): void {
    Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined);
  }
}
