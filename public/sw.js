/* re;my service worker — Web Push only. No offline caching (out of scope). */

self.addEventListener('push', (event) => {
  // Payload is JSON: { title, body, url, tag }. Guard against malformed/empty pushes.
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 're;my', body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 're;my reminder';
  const options = {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: data.tag, // coalesce repeats for the same occurrence
    data: { url: data.url || '/planner' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/planner';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      // Focus an existing tab if one is already open, else open a new one.
      for (const client of clients) {
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
