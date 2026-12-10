import { Injectable, inject } from '@angular/core';
import { AlertController, LoadingController, ToastController } from '@ionic/angular/standalone';
import { I18nService } from './i18n.service';

/** Toasts, confirms and loaders with translated texts. */
@Injectable({ providedIn: 'root' })
export class UiService {
  private toastCtrl = inject(ToastController);
  private alertCtrl = inject(AlertController);
  private loadingCtrl = inject(LoadingController);
  private i18n = inject(I18nService);

  async toast(message: string, color: 'dark' | 'danger' | 'success' | 'warning' = 'dark', duration = 2500) {
    const t = await this.toastCtrl.create({ message, color, duration, position: 'top' });
    await t.present();
  }

  error(e: unknown) {
    const msg = (e as Error)?.message || this.i18n.t('common.error');
    return this.toast(msg, 'danger', 3500);
  }

  async confirm(header: string, message: string, okText?: string, danger = false): Promise<boolean> {
    const a = await this.alertCtrl.create({
      header,
      message,
      buttons: [
        { text: this.i18n.t('common.no'), role: 'cancel' },
        { text: okText || this.i18n.t('common.yes'), role: 'confirm', cssClass: danger ? 'alert-danger' : '' },
      ],
    });
    await a.present();
    const { role } = await a.onDidDismiss();
    return role === 'confirm';
  }

  async prompt(header: string, message: string, placeholder: string): Promise<string | null> {
    const a = await this.alertCtrl.create({
      header,
      message,
      inputs: [{ name: 'v', type: 'text', placeholder }],
      buttons: [
        { text: this.i18n.t('common.cancel'), role: 'cancel' },
        { text: this.i18n.t('common.submit'), role: 'confirm' },
      ],
    });
    await a.present();
    const { role, data } = await a.onDidDismiss();
    return role === 'confirm' ? String(data?.values?.v ?? '').trim() : null;
  }

  async info(header: string, message: string) {
    const a = await this.alertCtrl.create({ header, message, buttons: [this.i18n.t('common.ok')] });
    await a.present();
    await a.onDidDismiss();
  }

  async loading<T>(fn: () => Promise<T>, message?: string): Promise<T> {
    const l = await this.loadingCtrl.create({ message: message || this.i18n.t('common.pleaseWait'), spinner: 'crescent' });
    await l.present();
    try {
      return await fn();
    } finally {
      await l.dismiss();
    }
  }
}
