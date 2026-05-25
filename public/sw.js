'use strict';

const CACHE_VERSION = 'v47';
const CACHE_NAME = `mahjong-${CACHE_VERSION}`;

// Static assets to cache on install.
// Deliberately excludes /socket.io/ and any API paths — those are real-time
// and must always hit the network.

// Tile-art version — KEEP IN SYNC with TILE_ART_VERSION in public/js/tiles.js.
// The img src includes ?v=<version> for cache-busting; pre-cache must match.
const TILE_VERSION = 16;
const TILE_FILES = [
  ...Array.from({ length: 9 }, (_, i) => `Man${i + 1}.svg`),
  ...Array.from({ length: 9 }, (_, i) => `Sou${i + 1}.svg`),
  ...Array.from({ length: 9 }, (_, i) => `Pin${i + 1}.svg`),
  'Ton.svg', 'Nan.svg', 'Shaa.svg', 'Pei.svg',
  'Hatsu.svg', 'Chun.svg',
  ...Array.from({ length: 4 }, (_, i) => `Flower${i + 1}.png`),
  ...Array.from({ length: 4 }, (_, i) => `Season${i + 1}.png`),
  'Joker.png', 'Blank.svg', 'Back.svg',
];
const TILE_URLS = TILE_FILES.map(f => `/images/tiles/${f}?v=${TILE_VERSION}`);

const PRECACHE_URLS = [
  '/',
  '/manifest.json',
  '/css/game.css',
  '/css/club3d.css',
  '/js/tiles.js',
  '/js/engine.js',
  '/js/passport.js',
  '/js/south-cards.js',
  '/js/south.js',
  '/js/west.js',
  '/js/north-west.js',
  '/js/rounds.js',
  '/js/round-classic.js',
  '/js/round-passport.js',
  '/js/round-south.js',
  '/js/round-west.js',
  '/js/round-north-west.js',
  // North (East) is parked for now; keep the file in the repo but do not precache it.
  // '/js/round-north-east.js',
  '/js/fx.js',
  '/js/render.js',
  '/js/client-v2.js',
  '/images/brand/mahjo-icon.svg',
  '/images/brand/mahjo-logo.svg',
  '/images/brand/mahjo-splash.svg',
  '/images/brand/splash-2048.png',
  '/images/icons/icon-192.png',
  '/images/icons/icon-512.png',
  ...TILE_URLS,
];

// ─── INSTALL ─────────────────────────────────────────────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      // Per-URL add so one failed tile doesn't abort the whole pre-cache.
      // (cache.addAll is atomic — any single failure throws out the entire set.)
      Promise.all(PRECACHE_URLS.map(url =>
        cache.add(url).catch(err => console.warn('[SW] Pre-cache miss:', url, err))
      ))
    )
  );
  // Activate immediately instead of waiting for old tabs to close.
  self.skipWaiting();
});

// ─── ACTIVATE ────────────────────────────────────────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    )
  );
  // Take control of existing pages without requiring a reload.
  self.clients.claim();
});

// ─── FETCH ───────────────────────────────────────────────────────────────────
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // Never intercept:
  //   • WebSocket upgrade requests (socket.io)
  //   • Non-GET requests (POST etc.)
  //   • Cross-origin requests
  if (
    request.method !== 'GET' ||
    url.pathname.startsWith('/socket.io') ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // HTML documents: network-first so the app shell is never served stale.
  if (request.destination === 'document') {
    event.respondWith(
      fetch(request)
        .then(response => {
          if (response && response.status === 200 && response.type === 'basic') {
            const clone = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // CSS, JS, images: cache-first for speed, fall back to network and repopulate cache.
  const isTileImage = url.pathname.startsWith('/images/tiles/');
  event.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (response && response.status === 200 && response.type === 'basic') {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, clone));
        }
        return response;
      }).catch(err => {
        // Network failed (flaky cellular, DNS hiccup, etc.). For tile images,
        // serve a cached Blank.svg so the user sees a tile-shaped placeholder
        // instead of the browser's broken-image icon. For anything else,
        // re-throw so the browser shows its normal failure UI.
        if (isTileImage) {
          return caches.match(`/images/tiles/Blank.svg?v=${TILE_VERSION}`)
            .then(blank => blank || caches.match('/images/tiles/Blank.svg'))
            .then(blank => blank || Promise.reject(err));
        }
        throw err;
      });
    })
  );
});
