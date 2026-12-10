import { Capacitor } from '@capacitor/core';
import { AppLauncher } from '@capacitor/app-launcher';

/**
 * Deep-link helpers for the dialer, WhatsApp, Google Maps and UPI apps.
 * On Android the URL is handed to the OS with an ACTION_VIEW intent (App Launcher),
 * which is what UPI apps (GPay / PhonePe / Paytm / BHIM) and Google Maps listen for.
 */

/** Open a URL outside the WebView. Resolves false if no app could handle it. */
export async function openExternal(url: string): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    try {
      const { completed } = await AppLauncher.openUrl({ url });
      if (completed) return true;
    } catch (e) {
      console.warn('[openExternal]', url, e);
    }
  }
  try {
    const w = window.open(url, '_system');
    if (w || !Capacitor.isNativePlatform()) return true;
    window.location.href = url;
    return true;
  } catch {
    return false;
  }
}

export const telLink = (phone: string) => `tel:+91${phone}`;

export const whatsappLink = (phone: string, text = '') =>
  `https://wa.me/${phone.length === 10 ? '91' + phone : phone}${text ? `?text=${encodeURIComponent(text)}` : ''}`;

/**
 * Free turn-by-turn navigation in the Google Maps app (no Maps SDK / API key).
 * `dir_action=navigate` starts navigation straight away instead of the route preview.
 */
export const mapsDirectionsLink = (lat: number, lng: number) =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving&dir_action=navigate`;

export const mapsPinLink = (lat: number, lng: number) => `https://maps.google.com/?q=${lat},${lng}`;

export const UPI_ID_RE = /^[\w.\-]{2,256}@[a-zA-Z]{2,64}$/;

/**
 * UPI deep link / QR payload (NPCI format) understood by GPay, PhonePe, Paytm, BHIM...
 * Keep the payee name and note short and plain: some apps reject long or special-character values.
 */
export function upiLink(upiId: string, payeeName: string, amount?: number, note = 'OfferGari ride'): string {
  const clean = (s: string, max: number) => s.replace(/[^\w .\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  const parts = [`pa=${encodeURIComponent(upiId.trim())}`, `pn=${encodeURIComponent(clean(payeeName, 40) || 'OfferGari')}`];
  if (amount && amount > 0) parts.push(`am=${Number(amount).toFixed(2)}`);
  parts.push('cu=INR', `tn=${encodeURIComponent(clean(note, 50))}`);
  return `upi://pay?${parts.join('&')}`;
}

/** Seconds remaining until an ISO date (never negative). */
export const secondsLeft = (iso?: string | null, now = Date.now()) =>
  iso ? Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 1000)) : 0;

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

/** "2 min ago" style age for a timestamp. */
export function ago(iso?: string | Date | null, now = Date.now()): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.round(s / 60)} min`;
}

/** Metres between two points (Haversine), for "rider is 120 m away". */
export function metresBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

export const fmtDistance = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`);

/**
 * Read a picked image file and shrink it to a JPEG data URL (max side `maxSide` px),
 * so document photos upload quickly on mobile data.
 */
export function compressImage(file: File, maxSide = 1600, quality = 0.8): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Please choose a photo'));
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read this photo'));
    };
    img.src = url;
  });
}

/** Square-crop + shrink for profile pictures. */
export function compressAvatar(file: File, side = 320): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(img.width, img.height);
      const canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      canvas.getContext('2d')!.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, side, side);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read this photo'));
    };
    img.src = url;
  });
}
