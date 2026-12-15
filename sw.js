/* BATURATC service worker.
 * Strateji: önce ağ, ağ yoksa önbellek. Böylece yeni yüklediğin sürüm hemen görünür,
 * internet olmadığında (tek cihaz modu) site yine açılır.
 * Sürümü değiştirince CACHE_VERSION'ı da değiştir (pwa.js içindeki BATURATC_VERSION ile aynı tut). */
const CACHE_VERSION = 'baturatc-v1.1.1';
const CORE = [
  './', './index.html', './tower.html', './tower.css', './tower.js',
  './radar.html', './radar.css', './radar.js', './strips.html', './dual.html',
  './engine.js', './taxi-route.js', './pwa.js', './manifest.webmanifest',
  './icon-192.png', './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) =>
      Promise.all(CORE.map((u) => cache.add(u).catch(() => null)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // yazı tipleri, sinyal sunucusu vb. dokunulmaz
  event.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    }).catch(() =>
      caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))
    )
  );
});
