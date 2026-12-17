import { Injectable } from '@angular/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';

/** Loud looping ride-alert tone + vibration while the incoming-ride card is open. */
@Injectable({ providedIn: 'root' })
export class AlertSoundService {
  private audio: HTMLAudioElement | null = null;
  private vibrateTimer: ReturnType<typeof setInterval> | null = null;

  /** kind 'long': distinct chime for gold long trips (over 8 km / outstation). */
  start(kind: 'ride' | 'long' = 'ride'): void {
    this.stop();
    try {
      this.audio = new Audio(kind === 'long' ? 'assets/sounds/long_trip.wav' : 'assets/sounds/ride_alert.wav');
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

  /** One short alert (sound once + two buzzes), e.g. "your driver has arrived" while the app is open. */
  ping(): void {
    try {
      const a = new Audio('assets/sounds/ride_alert.wav');
      a.volume = 1;
      void a.play().catch(() => undefined);
      setTimeout(() => a.pause(), 2500);
    } catch {
      /* ignore */
    }
    Haptics.vibrate({ duration: 500 }).catch(() => undefined);
    setTimeout(() => Haptics.vibrate({ duration: 500 }).catch(() => undefined), 800);
  }

  tap(): void {
    Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined);
  }
}
