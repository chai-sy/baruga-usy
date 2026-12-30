const CACHE_NAME = 'baruga-usy-shell-v8';
const SHELL_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/assets/aistudio/Baruga-logo_90fad58b.png',
  '/assets/aistudio/PDTI__Object_Only_Logo__063f721c.png',
  '/assets/aistudio/USY__Logo_Circle__fbeb37d2.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request).then((res) => res || caches.match('/')))
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { notification: { title: 'Baruga USY', body: event.data ? event.data.text() : '' } };
  }

  const notif = payload.notification || {};
  const data = payload.data || {};
  const title = notif.title || data.title || 'Baruga USY';
  const body = notif.body || data.body || 'Ada pembaruan jadwal kuliah terbaru.';
  const targetUrl = data.url || '/';

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/assets/aistudio/USY__Logo_Circle__fbeb37d2.png',
      badge: '/assets/aistudio/USY__Logo_Circle__fbeb37d2.png',
      tag: data.tag || data.courseId || 'baruga-class-schedule',
      renotify: true,
      data: { url: targetUrl },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const targetUrl = data.url || '/';
  const tab = data.tab || 'akademik';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client && client.url.startsWith(self.location.origin)) {
          client.postMessage({
            type: 'BARUGA_OPEN_TAB',
            tab,
            chatId: data.chatId || '',
            postId: data.postId || '',
            commentId: data.commentId || '',
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
