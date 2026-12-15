/* OfferGari website push notifications (Web Push). Plain JS, no build step.
 * The server sends { title, body, tag?, url?, data? }. If OfferGari is open and on screen,
 * the app already shows the message itself, so the system notification is skipped,
 * except ride alerts for drivers, which always show. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let p = {};
  try {
    p = event.data ? event.data.json() : {};
  } catch (_) {
    p = { title: 'OfferGari', body: event.data ? event.data.text() : '' };
  }
  const title = p.title || 'OfferGari';
  const isRideAlert = String(p.tag || '').indexOf('ride-') === 0;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const visible = wins.some((w) => w.visibilityState === 'visible' && w.focused !== false);
      if (visible && !isRideAlert) return undefined;
      return self.registration.showNotification(title, {
        body: p.body || '',
        tag: p.tag || undefined,
        renotify: !!p.tag,
        requireInteraction: isRideAlert,
        icon: 'assets/icon/notify-192.png',
        badge: 'assets/icon/notify-192.png',
        vibrate: isRideAlert ? [400, 200, 400, 200, 400] : [200],
        data: { url: p.url || '', data: p.data || {} },
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const base = self.registration.scope; // e.g. https://offergari.onrender.com/
  const path = (event.notification.data && event.notification.data.url) || '';
  const target = new URL(path.replace(/^\//, ''), base).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      for (const w of wins) {
        if (w.url.indexOf(base) === 0 && 'focus' in w) {
          if (path && 'navigate' in w) w.navigate(target).catch(() => undefined);
          return w.focus();
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
