const CACHE_NAME = 'baruga-usy-shell-v5';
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
