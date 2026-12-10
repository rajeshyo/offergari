import { Capacitor, registerPlugin } from '@capacitor/core';
import { openExternal } from './util';

export interface UpiApp {
  packageName: string;
  name: string;
}
export interface UpiResult {
  /** SUCCESS | FAILURE | SUBMITTED | PENDING | CANCELLED | UNKNOWN | OPENED (web fallback) */
  status: string;
  txnId?: string;
  approvalRef?: string;
  txnRef?: string;
  response?: string;
}

interface UpiPayPlugin {
  apps(): Promise<{ apps: UpiApp[] }>;
  pay(opts: { url: string; packageName?: string }): Promise<UpiResult>;
}

const UpiPay = registerPlugin<UpiPayPlugin>('UpiPay');

/** Well-known UPI apps shown as quick buttons (only if installed on native). */
export const KNOWN_UPI_APPS: Array<UpiApp & { color: string; short: string }> = [
  { packageName: 'com.google.android.apps.nbu.paisa.user', name: 'Google Pay', short: 'GPay', color: '#1a73e8' },
  { packageName: 'com.phonepe.app', name: 'PhonePe', short: 'PhonePe', color: '#5f259f' },
  { packageName: 'net.one97.paytm', name: 'Paytm', short: 'Paytm', color: '#00b9f1' },
  { packageName: 'in.org.npci.upiapp', name: 'BHIM', short: 'BHIM', color: '#f37021' },
];

const native = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('UpiPay');

/** Installed UPI app package names (native), or null when unknown (web). */
export async function installedUpiApps(): Promise<UpiApp[] | null> {
  if (!native()) return null;
  try {
    return (await UpiPay.apps()).apps;
  } catch {
    return null;
  }
}

/**
 * Pay a upi:// link. On Android the UPI app is opened "for result", so it returns
 * straight back into OfferGari when the payment finishes or the user presses back.
 */
export async function payWithUpi(url: string, packageName?: string): Promise<UpiResult> {
  if (native()) {
    try {
      return await UpiPay.pay({ url, packageName });
    } catch (e: any) {
      const code = e?.code || 'ERROR';
      if (code === 'NOT_INSTALLED' && packageName) return payWithUpi(url); // fall back to the chooser
      return { status: code === 'NO_UPI_APP' ? 'NO_APP' : 'ERROR' };
    }
  }
  return { status: (await openExternal(url)) ? 'OPENED' : 'NO_APP' };
}

/** Reference number to pre-fill as the UTR. */
export const upiRef = (r: UpiResult) => (r.approvalRef || r.txnId || '').replace(/\s+/g, '');
