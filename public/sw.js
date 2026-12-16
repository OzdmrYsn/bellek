// Bellek'in hizmet çalışanı. Uygulamanın Dock'a ya da ana ekrana yüklenebilmesi ve ileride
// sunucudan gelen anlık bildirimleri gösterebilmesi için vardır. Hiçbir şeyi önbelleğe almaz:
// her sayfa ve veri ağdan gelir, takımın verisi bu cihazda saklanmaz.

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

// Anlık bildirim (Bellek HTTPS'li bir sunucuda çalıştığında). Gövde: { title, body, link }.
self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Bellek', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Bellek', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      data: { link: data.link || '/' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const link = (event.notification.data && event.notification.data.link) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ('focus' in client) {
          client.navigate(link);
          return client.focus();
        }
      }
      return self.clients.openWindow(link);
    }),
  );
});
