import { Injectable, Pipe, PipeTransform, inject, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { DICT } from './i18n.dict';
import { ZONES_BN, errorBn } from './i18n.errors';
import { Landmark, VehicleType } from './models';
import { vehicleMeta } from './vehicles';

export type Lang = 'en' | 'bn';

/** Bengali / English switch used by every screen. */
@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly lang = signal<Lang>('en');

  async load(): Promise<void> {
    const { value } = await Preferences.get({ key: 'og_lang' });
    if (value === 'bn' || value === 'en') this.setLang(value);
  }

  setLang(l: Lang): void {
    this.lang.set(l);
    document.documentElement.lang = l;
    Preferences.set({ key: 'og_lang', value: l });
  }

  toggle(): void {
    this.setLang(this.lang() === 'en' ? 'bn' : 'en');
  }

  /** Translate a key; `{name}` placeholders are filled from params. Missing keys fall back to English, then the key. */
  t(key: string, params?: Record<string, string | number | null | undefined>): string {
    const entry = DICT[key];
    let s = entry ? entry[this.lang()] || entry.en : key;
    if (params) for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v ?? ''));
    return s;
  }

  /** Landmark name in the current language. */
  lm(l?: Pick<Landmark, 'name' | 'bnName'> | null): string {
    if (!l) return '';
    return this.lang() === 'bn' && l.bnName ? l.bnName : l.name;
  }

  /** Area / zone name in the current language. */
  zone(z?: string | null): string {
    if (!z) return '';
    return this.lang() === 'bn' ? ZONES_BN[z] || z : z;
  }

  /** Server / network error text in the current language. */
  err(msg?: string | null): string {
    if (!msg) return this.t('common.error');
    return this.lang() === 'bn' ? errorBn(msg) : msg;
  }

  /**
   * Date in the current language (Bengali month and day names when বাং is on).
   * dt: 5 Mar, 4:30 pm  •  day: 5 Mar 2026  •  sched: Thu, 5 Mar • 4:30 pm
   */
  date(v?: string | number | Date | null, fmt: 'dt' | 'day' | 'sched' = 'dt'): string {
    if (v === null || v === undefined || v === '') return '';
    const d = new Date(v);
    if (isNaN(d.getTime())) return '';
    const loc = this.lang() === 'bn' ? 'bn-IN-u-nu-latn' : 'en-IN';
    const time = () => {
      if (this.lang() !== 'bn') return d.toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit', hour12: true });
      const h = d.getHours();
      const part = h >= 4 && h < 12 ? 'সকাল' : h >= 12 && h < 16 ? 'দুপুর' : h >= 16 && h < 19 ? 'বিকেল' : 'রাত';
      return `${part} ${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    if (fmt === 'day') return d.toLocaleDateString(loc, { day: 'numeric', month: 'short', year: 'numeric' });
    const day = d.toLocaleDateString(loc, { day: 'numeric', month: 'short', ...(fmt === 'sched' ? { weekday: 'short' } : {}) });
    return fmt === 'sched' ? `${day} • ${time()}` : `${day}, ${time()}`;
  }

  /** '🛣️ Outstation • Round trip • Return on 18 Dec, 6:00 pm' for outstation rides, '' for city rides. */
  trip(r?: { tripType?: string; outstation?: { roundTrip: boolean; returnAt?: string } | null } | null): string {
    if (r?.tripType !== 'OUTSTATION') return '';
    const o = r.outstation;
    const kind = this.t(o?.roundTrip ? 'out.roundTrip' : 'out.oneWay');
    const back = o?.roundTrip && o.returnAt ? ` • ${this.t('out.returnAt')} ${this.date(o.returnAt, 'sched')}` : '';
    return `🛣️ ${this.t('out.tag')} • ${kind}${back}`;
  }

  vehicle(t?: VehicleType | null): string {
    const m = vehicleMeta(t);
    return this.lang() === 'bn' ? m.bn : m.en;
  }

  vehicleCap(t?: VehicleType | null): string {
    const m = vehicleMeta(t);
    return this.lang() === 'bn' ? m.capBn : m.capEn;
  }
}

/** `{{ 'key' | t }}` or `{{ 'key' | t: { n: 5 } }}` — impure so it updates on language change. */
@Pipe({ name: 't', pure: false })
export class TranslatePipe implements PipeTransform {
  private i18n = inject(I18nService);
  transform(key: string, params?: Record<string, string | number | null | undefined>): string {
    return this.i18n.t(key, params);
  }
}

/** `{{ d | ogDate: 'sched' }}` — date in the current language. */
@Pipe({ name: 'ogDate', pure: false })
export class OgDatePipe implements PipeTransform {
  private i18n = inject(I18nService);
  transform(v?: string | number | Date | null, fmt: 'dt' | 'day' | 'sched' = 'dt'): string {
    return this.i18n.date(v, fmt);
  }
}

/** `{{ p.zone | zone }}` — area name in the current language. */
@Pipe({ name: 'zone', pure: false })
export class ZonePipe implements PipeTransform {
  private i18n = inject(I18nService);
  transform(z?: string | null): string {
    return this.i18n.zone(z);
  }
}
