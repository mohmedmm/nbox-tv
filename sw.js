const CACHE_NAME = 'nbox-iptv-shell-v4.2.5';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/ui_shield.js',
  './js/pwa_manager.js',
  './js/ad_engine.js',
  './js/spatial_nav.js',
  './js/xtream_api.js',
  './js/player.js',
  './js/diagnostics.js',
  './js/app.js',
  './lib/hls.min.js',
  './lib/mpegts.min.js',
  './icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/.netlify/') ||
    url.pathname.startsWith('/live/') ||
    url.pathname.startsWith('/movie/') ||
    url.pathname.startsWith('/series/') ||
    url.pathname.includes('player_api.php') ||
    url.pathname.includes('get.php') ||
    /\.(m3u8?|ts|m2ts|mp4|mkv|flv|webm)(\?|$)/i.test(url.pathname)
  ) {
    return;
  }

  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone));
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});
