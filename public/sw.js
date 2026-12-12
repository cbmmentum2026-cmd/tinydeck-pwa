// TinyDeck Service Worker
// Cache version - update this on each deploy to bust caches
// This can be auto-injected at build time via a script
const CACHE_VERSION = 'v2026.12.11-1';
const CACHE = `tinydeck-${CACHE_VERSION}`;
const SHELL = ['/', '/manifest.json', '/icon-192.png', '/icon-512.png'];

// Pages that should never be cached (always fetch fresh)
const UNCACHED_PATHS = ['/index.html', '/'];

// Static asset extensions that are safe to cache long-term (they have content hashes)
const STATIC_ASSET_EXTENSIONS = ['.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.woff', '.woff2', '.ttf', '.eot', '.ico'];

function isStaticAsset(url) {
  return STATIC_ASSET_EXTENSIONS.some((ext) => url.pathname.endsWith(ext));
}

function isUncachedPath(url) {
  return UNCACHED_PATHS.includes(url.pathname);
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())
  );
  
  // Notify clients when a new SW is installed and waiting
  e.waitUntil(
    self.registration.update().then(() => {
      self.clients.matchAll().then((clients) => {
        clients.forEach((client) => {
          client.postMessage({ type: 'UPDATE_AVAILABLE', version: CACHE_VERSION });
        });
      });
    }).catch(() => {}) // Ignore errors in background update check
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Never intercept API/proxy requests or cross-origin requests
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  // Navigation requests (HTML): ALWAYS network-first, never cache HTML
  // This ensures users always get the latest index.html on deploy
  if (req.mode === 'navigate' || isUncachedPath(url)) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          // Don't cache HTML responses - always fetch fresh
          return res;
        })
        .catch(() => {
          // Offline fallback: try to return cached index.html
          return caches.match('/index.html');
        })
    );
    return;
  }

  // Static assets (JS, CSS, images with hashes): cache-first
  // These have content hashes in filenames, so safe to cache aggressively
  if (isStaticAsset(url)) {
    e.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req)
            .then((res) => {
              if (res.ok && req.url.startsWith(self.location.origin)) {
                const copy = res.clone();
                caches.open(CACHE).then((c) => c.put(req, copy));
              }
              return res;
            })
            .catch(() => cached)
      )
    );
    return;
  }

  // Everything else (manifest, icons, etc.): network-first with cache fallback
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && req.url.startsWith(self.location.origin)) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

// Handle version check messages from client
self.addEventListener('message', (e) => {
  if (e.data === 'checkVersion') {
    e.ports[0].postMessage({ version: CACHE_VERSION });
  }
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});