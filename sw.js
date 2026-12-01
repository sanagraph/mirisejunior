/*
 * Mirise Junior - offline support.
 *
 * Network-first while the app is still changing: the cache is only a
 * fallback for when the network is down. Bump CACHE whenever this
 * file or the app changes materially, or old caches linger.
 *
 * This worker's scope is the folder it sits in (the app root) — never
 * the origin root. Other apps share this origin; on activation only
 * caches named mirisejr-offline-* are cleaned up, nobody else's.
 */
var CACHE = 'mirisejr-offline-v2';
var CORE = [
    'index.html',
    'home.html',
    'editor.html',
    'app.bundle.js',
    'webshim.js',
    'debug.js',
    'settings.json',
    'manifest.webmanifest',
    'assets/pwa-icon-192.png',
    'assets/pwa-icon-512.png'
];

self.addEventListener('install', function (e) {
    e.waitUntil(
        caches.open(CACHE).then(function (cache) {
            return cache.addAll(CORE.map(function (u) {
                return new URL(u, self.registration.scope).toString();
            }));
        }).then(function () { return self.skipWaiting(); })
    );
});

self.addEventListener('activate', function (e) {
    e.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (k) {
                if (k.indexOf('mirisejr-offline-') === 0 && k !== CACHE) {
                    return caches.delete(k);
                }
                return null;
            }));
        }).then(function () { return self.clients.claim(); })
    );
});

self.addEventListener('fetch', function (e) {
    if (e.request.method !== 'GET') { return; }
    e.respondWith(
        fetch(e.request).then(function (res) {
            if (res && res.ok) {
                var copy = res.clone();
                caches.open(CACHE).then(function (cache) {
                    cache.put(e.request, copy);
                });
            }
            return res;
        }).catch(function () {
            return caches.match(e.request, {ignoreSearch: true});
        })
    );
});
