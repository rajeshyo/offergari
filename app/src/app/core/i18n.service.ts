import { Injectable, Pipe, PipeTransform, inject, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { DICT } from './i18n.dict';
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
