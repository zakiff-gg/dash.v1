/**
 * sw.js — service worker app shell.
 *
 * Tujuan: aplikasi tetap bisa dibuka (bukan hanya data) saat perangkat offline.
 * Cache hanya berisi file statis milik aplikasi; request API ke Apps Script
 * (origin berbeda) tidak pernah di-cache.
 *
 * Saat merilis perubahan besar, naikkan angka CACHE_VERSION agar cache lama dibuang.
 */
const CACHE_VERSION = '1.0.1';
const CACHE_NAME = `ssp-app-v${CACHE_VERSION}`;

const PRECACHE = [
  './',
  './index.html',
  './css/base.css',
  './css/layout.css',
  './css/components.css',
  './js/config.js',
  './js/utils.js',
  './js/icons.js',
  './js/http.js',
  './js/api.js',
  './js/offline.js',
  './js/sync-ui.js',
  './js/auth.js',
  './js/menu.js',
  './js/ui.js',
  './js/router.js',
  './js/main.js',
  './js/modules/dashboard.js',
  './js/modules/karyawan.js',
  './js/modules/proyek.js',
  './js/modules/absensi-harian.js',
  './js/modules/absensi-rekap.js',
  './js/modules/gantungan.js',
  './js/modules/bon.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('ssp-app-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(request, response.clone());
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    const shell = await cache.match('./index.html');
    if (shell) return shell;
    return new Response('Aplikasi belum tersedia offline. Buka sekali saat online.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) return cached;
  const response = await network;
  if (response) return response;
  return new Response('Aset belum tersedia offline.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
    return;
  }

  // config.js harus cepat mengikuti perubahan API_URL saat online.
  if (url.pathname.endsWith('/js/config.js')) {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
