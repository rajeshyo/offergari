import { Injectable, computed, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { AlertController, LoadingController } from '@ionic/angular/standalone';
import { environment } from '../../environments/environment';
import { I18nService } from './i18n.service';
import { SocketService } from './socket.service';
import { UiService } from './ui.service';
import { openExternal } from './util';

/** Newest APK uploaded in Admin -> Android App (GET /api/app/latest). */
export interface AppRelease {
  versionName: string;
  versionCode: number;
  notes?: string;
  size?: number;
  url: string;
}

interface AppUpdatePlugin {
  downloadAndInstall(opts: { url: string }): Promise<{ status: 'installing' | 'permission_denied' }>;
  addListener(ev: 'progress', fn: (p: { percent: number }) => void): Promise<PluginListenerHandle>;
}
const AppUpdate = registerPlugin<AppUpdatePlugin>('AppUpdate');

const apiBase = () => environment.apiUrl.replace(/\/$/, '');
export const apkDownloadUrl = () => `${apiBase()}/api/app/download`;

function versionCode(value: unknown): number | null {
  const code = Number(value);
  return Number.isSafeInteger(code) && code > 0 ? code : null;
}

function hasNewerVersion(installed: unknown, latest: unknown): boolean {
  const installedVersionCode = versionCode(installed);
  const serverLatestVersionCode = versionCode(latest);
  return installedVersionCode !== null
    && serverLatestVersionCode !== null
    && installedVersionCode < serverLatestVersionCode;
}

/**
 * Tells Android users when a newer APK is published and installs it in one tap.
 * Checks at start-up, when the app comes back to the foreground and when the server
 * announces a new upload over the socket ("app_update").
 */
@Injectable({ providedIn: 'root' })
export class AppUpdateService {
  private i18n = inject(I18nService);
  private ui = inject(UiService);
  private alerts = inject(AlertController);
  private loader = inject(LoadingController);
  private socket = inject(SocketService);

  /** Newest release on the server (null = none uploaded / not loaded yet). Used by the web download button. */
  readonly latest = signal<AppRelease | null>(null);
  /** versionCode from Capacitor for this installed APK; null until it is available. */
  readonly installed = signal<number | null>(null);
  /** Android app older than the newest upload: the dashboards show the update card until it is installed. */
  readonly updateAvailable = computed(() => {
    const r = this.latest();
    return this.isAndroidApp && !!r && hasNewerVersion(this.installed(), r.versionCode);
  });
  private dismissedCode = 0;
  private showing = false;
  private started = false;

  get isAndroidApp() {
    return Capacitor.getPlatform() === 'android';
  }

  async fetchLatest(): Promise<AppRelease | null> {
    try {
      const res = await fetch(`${apiBase()}/api/app/latest`);
      if (!res.ok) return this.latest();
      const { release } = (await res.json()) as { release: AppRelease | null };
      this.latest.set(release);
      return release;
    } catch {
      return this.latest();
    }
  }

  async init() {
    if (this.started) return;
    this.started = true;
    if (!this.isAndroidApp) {
      void this.fetchLatest(); // web: just for the "Download Android app" button
      return;
    }
    await this.refreshInstalledVersion();
    void this.fetchLatest(); // the update card shows straight away; the popup waits for the splash
    App.addListener('resume', () => void this.check());
    this.socket.on<AppRelease>('app_update').subscribe((r) => {
      this.latest.set(r);
      void this.refreshInstalledVersion().then(() => this.prompt(r));
    });
    // Let the splash finish before the first popup.
    setTimeout(() => void this.check(), 6000);
  }

  private async refreshInstalledVersion() {
    if (!this.isAndroidApp) return;
    try {
      const installedVersionCode = versionCode((await App.getInfo()).build);
      if (installedVersionCode === null) throw new Error('Installed app build number is invalid');
      this.installed.set(installedVersionCode);
    } catch (e) {
      console.warn('[update] unable to read installed app version', e);
    }
  }

  async check() {
    await this.refreshInstalledVersion();
    const r = await this.fetchLatest();
    if (r) await this.prompt(r);
  }

  private async prompt(r: AppRelease) {
    if (!this.isAndroidApp || !hasNewerVersion(this.installed(), r.versionCode)) return;
    if (this.showing || r.versionCode <= this.dismissedCode) return;
    this.showing = true;
    const t = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    const a = await this.alerts.create({
      header: t('update.title'),
      subHeader: t('update.version', { v: r.versionName }),
      message: [t('update.body'), r.notes ? `${t('update.whatsNew')}: ${r.notes}` : ''].filter(Boolean).join('\n\n'),
      backdropDismiss: false,
      cssClass: 'og-update-alert',
      buttons: [
        { text: t('update.later'), role: 'cancel' },
        { text: t('update.now'), role: 'confirm' },
      ],
    });
    await a.present();
    const { role } = await a.onDidDismiss();
    this.showing = false;
    if (role !== 'confirm') {
      this.dismissedCode = r.versionCode; // ask again next app start, or when an even newer one comes
      return;
    }
    await this.install(r);
  }

  /**
   * Menu -> "Update app". Android app: install the newest APK, or say it is already up to date.
   * Website: download the newest APK.
   */
  async fromMenu() {
    const t = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    if (!this.isAndroidApp) {
      await openExternal(apkDownloadUrl());
      return;
    }
    await this.refreshInstalledVersion();
    const r = await this.fetchLatest();
    if (r && hasNewerVersion(this.installed(), r.versionCode)) {
      await this.install(r);
      return;
    }
    let v = '';
    try {
      v = (await App.getInfo()).version;
    } catch {
      /* ignore */
    }
    await this.ui.toast(t('update.upToDate', { v }), 'success', 3000);
  }

  /** Download the newest APK and open the Android installer (falls back to the browser download). */
  async install(r?: AppRelease | null) {
    const url = r?.url ? `${apiBase()}${r.url}` : apkDownloadUrl();
    if (!this.isAndroidApp || !Capacitor.isPluginAvailable('AppUpdate')) {
      await openExternal(url);
      return;
    }
    const t = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    const l = await this.loader.create({ message: t('update.downloading', { p: 0 }), spinner: 'crescent' });
    await l.present();
    const sub = await AppUpdate.addListener('progress', ({ percent }) => {
      if (percent >= 0) l.message = t('update.downloading', { p: percent });
    });
    try {
      const { status } = await AppUpdate.downloadAndInstall({ url });
      if (status === 'permission_denied') await this.ui.info(t('update.title'), t('update.allowInstall'));
    } catch (e) {
      console.warn('[update]', e);
      await this.ui.toast(t('update.failed'), 'warning', 4000);
      await openExternal(url);
    } finally {
      await sub.remove();
      await l.dismiss();
    }
  }
}
