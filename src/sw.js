/* Keeps the whole app on this device, so it opens without a connection.
   Writing records live in IndexedDB and are never touched here, not even when the app is updated. */
const CACHE = 'focus-writing-__VERSION__', FILES = __FILES__;
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))));
/* A new version takes over only after every open window has closed, so it never interrupts an examination. */
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('focus-writing-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname === '/healthz') return;
  const key = e.request.mode === 'navigate' ? FILES[0] : e.request;
  e.respondWith(caches.open(CACHE).then(c => c.match(key)).then(r => r || fetch(e.request)));
});
