import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { ApiService } from './api.service';
import { I18nService } from './i18n.service';
import { SessionStore } from './session.store';
import { SocketService } from './socket.service';
import { UiService } from './ui.service';

/** Server message shown as an in-app toast (and as a push when the app is closed). */
interface NotifyMsg {
  title: string;
  body: string;
  type?: string;
}

const b64ToBytes = (b64: string) => {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

/**
 * Website notifications (Chrome / Edge / Firefox / Android Chrome, Safari 16.4+ when installed):
 *  - registers /push-sw.js, subscribes with the server's VAPID key and uploads the subscription
 *  - shows server `notify` messages as toasts while the app is open (Android app included)
 * The Android app keeps using Firebase (push.service.ts).
 */
@Injectable({ providedIn: 'root' })
export class WebPushService {
  private api = inject(ApiService);
  private session = inject(SessionStore);
  private socket = inject(SocketService);
  private ui = inject(UiService);
  private i18n = inject(I18nService);
  private zone = inject(NgZone);

  readonly supported =
    !Capacitor.isNativePlatform() &&
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  readonly permission = signal<NotificationPermission>(this.supported ? Notification.permission : 'denied');
  readonly subscribed = signal(false);
  readonly busy = signal(false);
  /** Show the "Turn on notifications" strip. */
  readonly canAsk = computed(() => this.supported && this.session.isLoggedIn() && (this.permission() === 'default' || (this.permission() === 'granted' && !this.subscribed())));
  readonly blocked = computed(() => this.supported && this.permission() === 'denied');

  private started = false;
  private lastUserId: string | null = null;

  /** After login / app start: permission already given -> make sure this browser is subscribed for this account. */
  resubscribe(): void {
    if (!this.supported || Notification.permission !== 'granted') return;
    const id = this.session.user()?._id ?? null;
    if (!id || (id === this.lastUserId && this.subscribed())) return;
    this.lastUserId = id;
    void this.subscribe(false);
  }

  /** Called once at app start. */
  init() {
    if (this.started) return;
    this.started = true;
    this.socket.on<NotifyMsg>('notify').subscribe((m) => {
      if (!m?.title) return;
      this.zone.run(() => void this.ui.toast(m.body ? `${m.title} — ${m.body}` : m.title, 'dark', 5000));
    });
    if (!this.supported) return;
    // Permission changed in browser settings.
    navigator.permissions
      ?.query({ name: 'notifications' as PermissionName })
      .then((st) => (st.onchange = () => this.zone.run(() => this.permission.set(Notification.permission))))
      .catch(() => undefined);
  }

  /** Button tap: ask permission, subscribe, send a test notification. */
  async enable(): Promise<boolean> {
    if (!this.supported) return false;
    this.busy.set(true);
    try {
      const p = await Notification.requestPermission();
      this.permission.set(p);
      if (p !== 'granted') {
        await this.ui.toast(this.i18n.t('webpush.denied'), 'warning', 5000);
        return false;
      }
      const ok = await this.subscribe(true);
      if (ok) {
        await this.ui.toast(this.i18n.t('webpush.on'), 'success');
        await this.api.post('/api/push/web-test').catch(() => undefined);
      }
      return ok;
    } finally {
      this.busy.set(false);
    }
  }

  private async registration(): Promise<ServiceWorkerRegistration> {
    const url = new URL('push-sw.js', document.baseURI).href;
    const scope = new URL('./', document.baseURI).href;
    const reg = await navigator.serviceWorker.register(url, { scope });
    await navigator.serviceWorker.ready.catch(() => undefined);
    return reg;
  }

  private async subscribe(loud: boolean): Promise<boolean> {
    try {
      const reg = await this.registration();
      const { publicKey } = await this.api.get<{ publicKey: string }>('/api/push/web-key');
      let sub = await reg.pushManager.getSubscription();
      // Server keys changed (or another site's key): start over.
      const key = sub?.options?.applicationServerKey;
      if (sub && key && btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') !== publicKey) {
        await sub.unsubscribe().catch(() => undefined);
        sub = null;
      }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(publicKey) });
      await this.api.post('/api/push/web-subscribe', { subscription: sub.toJSON() });
      this.subscribed.set(true);
      return true;
    } catch (e) {
      console.warn('[web-push]', e);
      if (loud) await this.ui.toast(this.i18n.t('webpush.failed'), 'danger', 5000);
      return false;
    }
  }

  /** Logout: this browser should stop getting this account's notifications. */
  async forget(): Promise<void> {
    if (!this.supported || !this.subscribed()) return;
    try {
      const reg = await navigator.serviceWorker.getRegistration(new URL('./', document.baseURI).href);
      const sub = await reg?.pushManager.getSubscription();
      if (sub) await this.api.post('/api/push/web-unsubscribe', { endpoint: sub.endpoint });
    } catch {
      /* offline: the server drops it when another account subscribes this browser */
    }
    this.subscribed.set(false);
    this.lastUserId = null;
  }
}
