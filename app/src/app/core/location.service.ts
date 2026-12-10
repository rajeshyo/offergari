import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';

export interface Coords {
  lat: number;
  lng: number;
  accuracy?: number;
}

/** GPS via @capacitor/geolocation (no map SDK). */
@Injectable({ providedIn: 'root' })
export class LocationService {
  async ensurePermission(): Promise<boolean> {
    if (!Capacitor.isNativePlatform()) return true;
    let p = await Geolocation.checkPermissions();
    if (p.location !== 'granted') p = await Geolocation.requestPermissions({ permissions: ['location'] });
    return p.location === 'granted';
  }

  /** Current position or null when permission is denied / GPS is off. */
  async current(highAccuracy = true): Promise<Coords | null> {
    try {
      if (!(await this.ensurePermission())) return null;
      const pos = await Geolocation.getCurrentPosition({
        enableHighAccuracy: highAccuracy,
        timeout: 12000,
        maximumAge: 15000,
      });
      return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
    } catch (e) {
      console.warn('[gps]', e);
      return null;
    }
  }
}
