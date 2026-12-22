// ─────────────────────────────────────────────────────────────────────────────
// Metfone Express — PWA Service Worker
// Caches core app shell for offline/fast load. Data APIs always go network-first.
// ─────────────────────────────────────────────────────────────────────────────

const CACHE_NAME = 'metfone-express-v3.7.13';

// Map tiles live in their own cache so app updates never wipe them (kept across CACHE_NAME bumps).
const TILE_CACHE = 'metfone-map-tiles-v1';
const TILE_MAX_ENTRIES = 1500;          // ~30-40 MB of tiles at most; oldest are dropped first
const TILE_HOSTS = /(^|\.)tile\.openstreetmap\.org$|^server\.arcgisonline\.com$/;   // Google satellite tiles send no CORS headers, so they are left alone
const isTileRequest = (url) => TILE_HOSTS.test(url.hostname) && /\/\d{1,2}\/\d+\/\d+(\.png)?$/.test(url.pathname);
let _tilePuts = 0;
async function trimTileCache(cache) {
  const keys = await cache.keys();
  const extra = keys.length - TILE_MAX_ENTRIES;
  for (let i = 0; i < extra; i++) await cache.delete(keys[i]);   // keys come back oldest-first
}

// Cache-first for map tiles: places people look at often (e.g. Phnom Penh) load instantly on repeat views.
// Requested with CORS so the cached copies are real responses (opaque ones count ~7 MB each against the storage quota).
async function tileResponse(request) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  try {
    const res = await fetch(new Request(request.url, { mode: 'cors', credentials: 'omit' }));
    if (res && res.status === 200) {
      cache.put(request.url, res.clone());
      if (++_tilePuts % 50 === 0) trimTileCache(cache);
    }
    return res;
  } catch (_) {
    return fetch(request);               // host without CORS (or offline): normal load, just not cached
  }
}

// App shell files to pre-cache on install
const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/style.css?v=3.1.7',
  '/app.js?v=3.7.13',
  '/icon-192.png',
  '/icon-512.png',
  '/manifest.json',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.4.1/dist/MarkerCluster.css',
  'https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.4.1/dist/MarkerCluster.Default.css',
  'https://cdn.jsdelivr.net/npm/leaflet.markercluster@1.4.1/dist/leaflet.markercluster.js',
  'https://cdn.jsdelivr.net/npm/fuse.js@6.6.2/dist/fuse.min.js'
];

// ── Install: Pre-cache app shell ──────────────────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      // add one-by-one so a single failed URL doesn't abort the whole install
      return Promise.all(PRECACHE_URLS.map((u) => cache.add(u).catch(() => {})));
    }).then(() => self.skipWaiting())
  );
});

// ── Activate: Clean up old caches ────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME && name !== TILE_CACHE)
          .map((name) => caches.delete(name))
      );
    }).then(() => self.clients.claim())
  );
});

// ── Fetch: Strategy by request type ──────────────────────────────────────────
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  if (event.request.method === 'GET' && isTileRequest(url)) {
    event.respondWith(tileResponse(event.request));
    return;
  }

  // Always go network-first for API calls (geocode, autocomplete, branch data)
  const isApiCall = url.pathname.startsWith('/api/') || url.pathname.startsWith('/data/');
  if (isApiCall) {
    event.respondWith(
      fetch(event.request).catch(() => caches.match(event.request))
    );
    return;
  }

  // Stale-while-revalidate for first-party JS/CSS/data: instant load from cache,
  // refreshed in the background for the next visit.
  const isAsset = url.origin === self.location.origin &&
                  (/\.(js|css)$/.test(url.pathname) || url.pathname.startsWith('/data/')) &&
                  !url.pathname.includes('/pastemaster') &&
                  !/(learned|uploads_manifest)/.test(url.pathname);
  if (isAsset) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(event.request).then((cached) => {
          const network = fetch(event.request).then((res) => {
            if (res && res.status === 200) cache.put(event.request, res.clone());
            return res;
          }).catch(() => cached);
          return cached || network;
        })
      )
    );
    return;
  }

  // Network-first for HTML navigations so page updates show up immediately
  const isPageOrScript = event.request.mode === 'navigate' ||
                         url.pathname.endsWith('.html') ||
                         url.pathname.endsWith('.js') ||
                         url.pathname.includes('/pastemaster') ||
                         url.pathname === '/';

  if (isPageOrScript) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            const toCache = networkResponse.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, toCache));
          }
          return networkResponse;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // For external CDN resources: cache-first
  const isCDN = url.hostname.includes('cdnjs.cloudflare.com') ||
                url.hostname.includes('cdn.jsdelivr.net') ||
                url.hostname.includes('fonts.googleapis.com') ||
                url.hostname.includes('fonts.gstatic.com');
  if (isCDN) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        return cached || fetch(event.request).then((response) => {
          const toCache = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, toCache));
          return response;
        });
      })
    );
    return;
  }

  // Default fallback: Network-first
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => networkResponse)
      .catch(() => caches.match(event.request))
  );
});
