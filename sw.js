// Cache everything on first load, then always serve from the cache.
// Bump VERSION whenever any file changes, or phones keep the old copy.
const VERSION = 'xmas-v6';
const FILES = ['./', 'app.js', 'logic.js', 'store.js', 'timers.js', 'styles.css', 'plan-data.json',
  'manifest.webmanifest', 'icon.svg', 'sprig.svg', 'fonts/brygada-1918.woff2', 'fonts/figtree.woff2', 'icon-180.png', 'icon-192.png', 'icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // Other apps can share this origin's cache storage, so only delete our own.
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('xmas-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(VERSION)
    .then(c => c.match(key, { ignoreSearch: true }))
    .then(hit => hit || fetch(e.request)));
});
