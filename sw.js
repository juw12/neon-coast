// Neon Coast service worker: after one visit on a web address the game opens without a network.
// The network is asked first, so a new release arrives on the next visit; the stored copy is the fallback,
// when the network fails and when it has not answered in four seconds.
const CACHE = 'neon-coast-2.2.0';
const FILES = [
  './',
  './index.html',
  './NeonCoast.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((name) => name !== CACHE).map((name) => caches.delete(name))))
      .then(() => self.clients.claim()),
  );
});

// A network that takes the request and never answers (a weak signal) gets WAIT
// milliseconds; then the stored copy is shown, and a late answer still renews the copy for the next visit.
const WAIT = 4000;

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const stored = () => caches.match(request, { ignoreSearch: true });
  const fresh = fetch(request).then((response) => {
    if (response.ok) {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
    }
    return response;
  });
  event.respondWith(new Promise((resolve) => {
    // With no stored copy the wait for the network goes on, as before.
    const timer = setTimeout(() => stored().then((copy) => { if (copy) resolve(copy); }), WAIT);
    fresh.then(
      (response) => { clearTimeout(timer); resolve(response); },
      () => { clearTimeout(timer); stored().then(resolve); },
    );
  }));
  event.waitUntil(fresh.catch(() => {}));
});
