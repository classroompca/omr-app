// Offline support: network first, fall back to the cached copy.
const C = 'omr-v20', FILES = ['./', 'index.html', 'app.js', 'omr.js', 'sheet.js', 'db.js', 'sync.js', 'qgen.js', 'ai.js', 'manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-180.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(C).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // only the app's own files and the sign-in/sync library are cached; the cloud database talks to the network directly
  const u = new URL(e.request.url), lib = u.hostname === 'www.gstatic.com' && u.pathname.startsWith('/firebasejs/');
  if (u.origin !== location.origin && !lib) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); } return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true })));
});
