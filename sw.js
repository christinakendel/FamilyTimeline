// Keeps the app's own files on the device. Raise the number whenever a file changes.
const V = 'family-timeline-10', FILES = ['./', 'index.html', 'model.js', 'tree.js', 'photos.js', 'gedcom.js', 'share.js', 'library.js', 'app.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, {cache:'reload'})))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('family-timeline-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => { if (e.request.method === 'GET') e.respondWith(caches.match(e.request, {ignoreSearch:true}).then(r => r || fetch(e.request))); });
