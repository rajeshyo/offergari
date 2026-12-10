import type { CapacitorConfig } from '@capacitor/cli';

/**
 * The web build (www/) is bundled INTO the APK — there is no remote `server.url`.
 * The app talks to the API over HTTPS (see src/environments/environment.prod.ts).
 */
const config: CapacitorConfig = {
  appId: 'in.offergadi.app',
  appName: 'OfferGari',
  webDir: 'www',
  // OG_LAN=1 (set by `npm run android:lan`) = test build that talks to a plain-http API on your Wi-Fi.
  // Release builds (no OG_LAN) stay https-only.
  ...(process.env['OG_LAN'] ? { server: { androidScheme: 'http', cleartext: true } } : {}),
  android: {
    allowMixedContent: !!process.env['OG_LAN'],
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#111827',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
