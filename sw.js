// BooyahDesk Service Worker (Offline Shell & Fast Static Caching)
const CACHE_NAME = 'booyahdesk-v121';
const APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './i18n.js',
  './ludo.js',
  './app.js',
  './firebase-config.js',
  './manifest.json',
  './icon.svg',
  './apple-touch-icon.png',
  './pwa-192x192.png',
  './pwa-512x512.png',
  './pwa-maskable-512x512.png',
  './prize-pool-btn.png',
  './hero-arena.jpg',
  './screenshot-mobile.jpg',
  './popup-rules.jpg',
  './cat-br.jpg',
  './cat-lonewolf.jpg',
  './cat-cs.jpg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_SHELL).catch(() => Promise.resolve());
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Skip Firebase / Google APIs from SW cache so realtime auth & Firestore never serve stale data
  if (
    url.origin !== self.location.origin ||
    url.pathname.endsWith('firebase-config.js')
  ) {
    return;
  }

  // Network-first for HTML/JS/CSS so updates appear immediately, falling back to cache when offline
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./');
      return undefined;
    })
  );
});
