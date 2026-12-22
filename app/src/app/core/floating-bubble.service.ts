import { Injectable } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';

interface FloatingBubblePlugin {
  checkPermission(): Promise<{ granted: boolean }>;
  requestPermission(): Promise<void>;
  showBubble(): Promise<void>;
  hideBubble(): Promise<void>;
}

const FloatingBubble = registerPlugin<FloatingBubblePlugin>('FloatingBubble');

@Injectable({ providedIn: 'root' })
export class FloatingBubbleService {
  get isSupported() {
    return Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('FloatingBubble');
  }

  async checkPermission(): Promise<boolean> {
    if (!this.isSupported) return false;
    return (await FloatingBubble.checkPermission()).granted;
  }

  async requestPermission(): Promise<void> {
    if (!this.isSupported) throw new Error('Floating icon is available only in the Android app');
    await FloatingBubble.requestPermission();
  }

  async showBubble(): Promise<void> {
    if (!this.isSupported) throw new Error('Floating icon is available only in the Android app');
    await FloatingBubble.showBubble();
  }

  async hideBubble(): Promise<void> {
    if (!this.isSupported) return;
    await FloatingBubble.hideBubble();
  }
}
