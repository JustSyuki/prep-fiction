// Réseau d'abord pour le code (toujours la dernière version en ligne), cache d'abord pour les photos.
// Jamais de cache pour les échanges avec Firebase.
const CACHE = 'prepfiction-v13';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()),
));
const put = (req, res) => { if (!res.ok) return res; const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); return res; };
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !(url.origin === location.origin || url.hostname === 'www.gstatic.com')) return;
  if (url.pathname.includes('/assets/recipes/')) {
    e.respondWith(caches.match(e.request).then(hit => hit || fetch(e.request).then(res => put(e.request, res))));
    return;
  }
  e.respondWith(fetch(e.request).then(res => put(e.request, res)).catch(() => caches.match(e.request)));
});
