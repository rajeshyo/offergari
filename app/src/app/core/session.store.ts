import { Injectable, computed, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import { User } from './models';

const TOKEN_KEY = 'og_token';
const USER_KEY = 'og_user';

/** Holds the logged-in session (JWT + user) and persists it on the device. */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  readonly token = signal<string | null>(null);
  readonly user = signal<User | null>(null);
  readonly loaded = signal(false);

  readonly isLoggedIn = computed(() => !!this.token() && !!this.user());
  readonly role = computed(() => this.user()?.role ?? null);

  async load(): Promise<void> {
    const [{ value: token }, { value: user }] = await Promise.all([
      Preferences.get({ key: TOKEN_KEY }),
      Preferences.get({ key: USER_KEY }),
    ]);
    this.token.set(token);
    try {
      this.user.set(user ? (JSON.parse(user) as User) : null);
    } catch {
      this.user.set(null);
    }
    this.loaded.set(true);
  }

  async set(token: string, user: User): Promise<void> {
    this.token.set(token);
    this.user.set(user);
    await Preferences.set({ key: TOKEN_KEY, value: token });
    await Preferences.set({ key: USER_KEY, value: JSON.stringify(user) });
  }

  async setUser(user: User): Promise<void> {
    this.user.set(user);
    await Preferences.set({ key: USER_KEY, value: JSON.stringify(user) });
  }

  async clear(): Promise<void> {
    this.token.set(null);
    this.user.set(null);
    await Preferences.remove({ key: TOKEN_KEY });
    await Preferences.remove({ key: USER_KEY });
  }
}
