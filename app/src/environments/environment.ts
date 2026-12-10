/**
 * Development config.
 *  - `npm start` in a browser:            http://localhost:4000
 *  - Android emulator against local API:  http://10.0.2.2:4000  (also set android.allowMixedContent=true
 *                                          in capacitor.config.ts while testing — never in release)
 *  - Real phone on the same Wi-Fi:        http://<your-PC-LAN-IP>:4000
 */
export const environment = {
  production: false,
  apiUrl: 'http://localhost:4000',
};
