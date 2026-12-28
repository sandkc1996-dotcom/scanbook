// Change this whenever any file changes, otherwise phones keep the old copy.
const VERSION = 'scanbook-2';
const FILES = ['./', 'app.css', 'js/app.js', 'js/store.js', 'js/calc.js', 'js/scans.js', 'js/sync.js',
  'vendor/firebase.js', 'fonts/schibsted.woff2', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k.startsWith('scanbook-') && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.endsWith('/config.js')) { // always take the newest config, fall back to the saved one
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request)));
    return;
  }
  const req = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
