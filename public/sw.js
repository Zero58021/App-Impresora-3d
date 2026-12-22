const CACHE_NAME = 'kobra-s1-shell-v6';
const SHELL_ASSETS = [
  '/',
  '/styles.css',
  '/filamentParser.js',
  '/app.js',
  '/icon.svg',
  '/manifest.json',
  '/vendor/mpegts.js',
  '/vendor/qrcode.js'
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
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) {
    return;
  }
  const fetchOpts = url.pathname.startsWith('/vendor/') ? undefined : { cache: 'no-cache' };
  event.respondWith(
    fetch(event.request, fetchOpts)
      .then((response) => {
        if (response && response.status === 200) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
