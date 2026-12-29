// Caches only this site's static files. Firebase requests (other origins) are never cached.
const CACHE = 'bm-shell-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/__')) return;
  e.respondWith(fetch(request).then((res) => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(request, copy))); }
    return res;
  }).catch(async () => (await caches.match(request))
    ?? (request.mode === 'navigate' ? await caches.match('/') : undefined)
    ?? Response.error()));
});
