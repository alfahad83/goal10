// يخزّن ملفات التطبيق فقط. النتائج لا تُخزّن أبدًا حتى لا تظهر نتيجة قديمة على أنها حديثة.
const C = 'safra-v21', F = ['./', 'index.html', 'style.css', 'app.js', 'data.js', 'names.js', 'info.js', 'player.js', 'people.js', 'transfers.js', 'tokens.js', 'ids.js', 'tnames.js', 's365.js', 'legends.js', 'manifest.webmanifest', 'icon.svg', ...["fra.1", "afc.champions", "ita.1", "uefa.europa", "afc.asian.cup", "ksa.kings.cup"].flatMap(x => [`logos/${x}.png`, `logos/${x}-s.png`])];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x.startsWith('safra')).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
