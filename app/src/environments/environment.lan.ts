/**
 * Test build for a real phone on the same Wi-Fi as your PC.
 * Build with:  npm run android:lan
 * Change the IP below to your PC's IPv4 address (run `ipconfig`).
 */
export const environment = {
  production: true,
  apiUrl: 'http://192.168.31.253:4000',
};
