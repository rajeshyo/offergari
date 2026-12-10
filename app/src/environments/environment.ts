/**
 * Development config (`npm start` / ng serve). Uses the live API on Render by default.
 * To run against a backend on this PC instead, change apiUrl to 'http://localhost:4000'.
 *  - Android emulator against a local API: http://10.0.2.2:4000
 *  - Real phone on the same Wi-Fi: use `npm run android:lan` (environment.lan.ts)
 */
export const environment = {
  production: false,
  apiUrl: 'https://offergari.onrender.com',
};
