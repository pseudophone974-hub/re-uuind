// Version web (iPhone & co) : toujours la dernière version si internet, sinon la copie gardée → marche hors ligne.
const C = 're-uuind-web';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname !== '/' && !/\.(html|js|mjs|css|png|svg|json|webmanifest|mp3|ogg|wav|wasm|woff2?)$/.test(u.pathname)) return; // l'API n'est pas mise en cache
  e.respondWith(fetch(r).then(res => { if (res.ok) { const cp = res.clone(); caches.open(C).then(c => c.put(r, cp)); } return res; }).catch(() => caches.match(r).then(m => m || caches.match('./index.html'))));
});
