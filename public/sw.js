/**
 * Habit & Task Tracker - Service Worker
 * Powered by Workbox 7.3.0
 * 
 * Features:
 * - App Shell Navigation Caching (Network-First with offline index.html fallback)
 * - Static Assets Caching (Stale-While-Revalidate with Expiration)
 * - Google Fonts & Web Fonts Caching (Cache-First)
 * - Read-Only API Endpoints Caching (Network-First)
 * - Workbox Background Sync for Offline Mutations (/api/sync, /api/tasks, /api/habits, /api/focus)
 * - Robust Fallback for offline resilience
 */

const CACHE_VERSION = 'v4-workbox';
const SHELL_CACHE = `tracker-shell-${CACHE_VERSION}`;
const STATIC_CACHE = `tracker-static-${CACHE_VERSION}`;
const API_CACHE = `tracker-api-${CACHE_VERSION}`;

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/favicon.svg'
];

// Never cache Vite dev server modules, source TS/TSX files, or pre-bundled node_modules deps.
// Serving stale /src/*.tsx or /node_modules/.vite/deps/* with mismatched ?v= hashes loads duplicate React instances.
function isDevServerModuleRequest(url) {
  const p = url.pathname;
  return (
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/') ||
    p.includes('/@vite/') ||
    p.includes('/@fs/') ||
    p.includes('/@id/') ||
    p.includes('/@react-refresh') ||
    p === '/sw.js' ||
    p === '/dev-sw.js' ||
    p.endsWith('.ts') ||
    p.endsWith('.tsx') ||
    p.endsWith('.jsx') ||
    url.searchParams.has('t') ||
    url.searchParams.has('v') ||
    url.searchParams.has('import')
  );
}

// Always purge outdated caches and legacy private API caches (e.g., api-sync-cache) on activation
function isLegacyPrivateApiCache(name) {
  return name === 'api-sync-cache' || name.startsWith('api-sync-');
}

function isPublicReadOnlyApiPath(pathname) {
  return (
    pathname.startsWith('/api/announcements') ||
    pathname.startsWith('/api/system/public-flow') ||
    pathname.startsWith('/api/health')
  );
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter(
            (k) =>
              isLegacyPrivateApiCache(k) ||
              (k.startsWith('tracker-') &&
                k !== SHELL_CACHE &&
                k !== STATIC_CACHE &&
                k !== API_CACHE)
          )
          .map((k) => caches.delete(k))
      )
    )
  );
});

// Try loading Workbox from CDN
let workboxLoaded = false;
try {
  importScripts('https://storage.googleapis.com/workbox-cdn/releases/7.3.0/workbox-sw.js');
  if (typeof workbox !== 'undefined') {
    workboxLoaded = true;
  }
} catch (e) {
  console.warn('[SW] Workbox CDN load error, running with native cache fallback:', e);
}

if (workboxLoaded) {
  // Configure Workbox
  workbox.setConfig({ debug: false });

  // Immediate claim and activation
  workbox.core.skipWaiting();
  workbox.core.clientsClaim();

  // 1. Navigation Route: App Shell (Network-First with fallback to /index.html)
  workbox.routing.registerRoute(
    ({ request }) => request.mode === 'navigate',
    async ({ event }) => {
      try {
        const networkResponse = await fetch(event.request);
        if (networkResponse && networkResponse.status === 200) {
          const cache = await caches.open(SHELL_CACHE);
          cache.put(event.request, networkResponse.clone());
        }
        return networkResponse;
      } catch (error) {
        console.info('[SW] Network navigation failed; serving cached shell.');
        const cachedResponse = await caches.match(event.request);
        if (cachedResponse) return cachedResponse;
        return (await caches.match('/index.html')) || (await caches.match('/'));
      }
    }
  );

  // 2. Google Fonts & CDNs (Cache-First)
  workbox.routing.registerRoute(
    ({ url }) => url.origin === 'https://fonts.googleapis.com',
    new workbox.strategies.StaleWhileRevalidate({
      cacheName: 'google-fonts-stylesheets',
    })
  );

  workbox.routing.registerRoute(
    ({ url }) => url.origin === 'https://fonts.gstatic.com',
    new workbox.strategies.CacheFirst({
      cacheName: 'google-fonts-webfonts',
      plugins: [
        new workbox.cacheableResponse.CacheableResponsePlugin({
          statuses: [0, 200],
        }),
        new workbox.expiration.ExpirationPlugin({
          maxEntries: 30,
          maxAgeSeconds: 365 * 24 * 60 * 60, // 1 year
        }),
      ],
    })
  );

  // 3. Static Assets: Production JS, CSS, Images, Icons, SVGs (Stale-While-Revalidate)
  workbox.routing.registerRoute(
    ({ request, url }) => {
      // Do not cache Vite dev modules, source files, HMR requests, or third-party scripts
      if (url.origin !== self.location.origin || isDevServerModuleRequest(url)) {
        return false;
      }

      return (
        request.destination === 'style' ||
        request.destination === 'script' ||
        request.destination === 'worker' ||
        request.destination === 'image' ||
        request.destination === 'font' ||
        url.pathname.endsWith('.svg') ||
        url.pathname.endsWith('.png') ||
        url.pathname.endsWith('.jpg') ||
        url.pathname.endsWith('.ico') ||
        url.pathname.endsWith('.css') ||
        url.pathname.endsWith('.js') ||
        url.pathname === '/manifest.json'
      );
    },
    new workbox.strategies.StaleWhileRevalidate({
      cacheName: STATIC_CACHE,
      plugins: [
        new workbox.expiration.ExpirationPlugin({
          maxEntries: 120,
          maxAgeSeconds: 30 * 24 * 60 * 60, // 30 days
        }),
      ],
    })
  );

  // 4. Public Read-Only API Endpoints (Network-First with Cache Fallback)
  workbox.routing.registerRoute(
    ({ url, request }) =>
      request.method === 'GET' && isPublicReadOnlyApiPath(url.pathname),
    new workbox.strategies.NetworkFirst({
      cacheName: API_CACHE,
      networkTimeoutSeconds: 3,
      plugins: [
        new workbox.expiration.ExpirationPlugin({
          maxEntries: 20,
          maxAgeSeconds: 24 * 60 * 60, // 24 hours
        }),
      ],
    })
  );

  // 4b. Private Authenticated API Endpoints MUST NEVER be cached (NetworkOnly)
  workbox.routing.registerRoute(
    ({ url, request }) =>
      request.method === 'GET' &&
      url.pathname.startsWith('/api/') &&
      !isPublicReadOnlyApiPath(url.pathname),
    new workbox.strategies.NetworkOnly()
  );

  // 5. Workbox Background Sync for Mutations when Offline
  const bgSyncQueue = new workbox.backgroundSync.Queue('tracker-offline-mutations', {
    maxRetentionTime: 24 * 60, // Retry for up to 24 hours (in minutes)
    onSync: async ({ queue }) => {
      let entry;
      let replayedCount = 0;
      while ((entry = await queue.shiftRequest())) {
        try {
          const response = await fetch(entry.request.clone());
          // Never treat retryable server outages (5xx/429/408) or expired auth (401) as synced
          if (
            response.status === 401 ||
            response.status === 408 ||
            response.status === 429 ||
            response.status >= 500
          ) {
            throw new Error(`Retryable background sync status ${response.status}`);
          }
          if (response.ok) {
            replayedCount++;
          }
        } catch (error) {
          console.warn('[SW] Background sync request replay failed; returning to queue:', error);
          await queue.unshiftRequest(entry);
          throw error;
        }
      }
      if (replayedCount > 0) {
        const clients = await self.clients.matchAll();
        for (const client of clients) {
          client.postMessage({
            type: 'WORKBOX_SYNC_COMPLETED',
            count: replayedCount,
            timestamp: Date.now(),
          });
        }
      }
    },
  });

  // Intercept offline mutation requests (/api/sync, /api/tasks, /api/habits, /api/focus)
  workbox.routing.registerRoute(
    ({ url, request }) =>
      (url.pathname.startsWith('/api/sync') ||
       url.pathname.startsWith('/api/tasks') ||
       url.pathname.startsWith('/api/habits') ||
       url.pathname.startsWith('/api/focus')) &&
      request.method !== 'GET',
    async ({ event }) => {
      // Requests managed by the app's durable FIFO outbox (X-Tracker-Outbox: 1) are persisted and
      // replayed directly by storageService; avoid dual-queueing or concurrent duplicate replays.
      if (event.request.headers.get('X-Tracker-Outbox') === '1') {
        return fetch(event.request);
      }
      try {
        return await fetch(event.request.clone());
      } catch (err) {
        // Enqueue into Workbox Background Sync
        await bgSyncQueue.pushRequest({ request: event.request });
        
        // Notify open windows that an action was saved offline
        const clients = await self.clients.matchAll();
        for (const client of clients) {
          client.postMessage({
            type: 'WORKBOX_MUTATION_QUEUED_OFFLINE',
            url: event.request.url,
            timestamp: Date.now(),
          });
        }

        return new Response(
          JSON.stringify({
            success: true,
            offline: true,
            queued: true,
            message: 'Network offline. Request queued by Workbox for background synchronization upon reconnection.',
          }),
          {
            status: 202,
            headers: { 'Content-Type': 'application/json' },
          }
        );
      }
    }
  );

  console.info('[SW] Workbox 7.3.0 service worker successfully configured.');
} else {
  // --- NATIVE SERVICE WORKER FALLBACK IF WORKBOX CDN IS UNAVAILABLE ---
  self.addEventListener('install', (event) => {
    event.waitUntil(
      caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE_ASSETS)).catch(() => {})
    );
    self.skipWaiting();
  });

  self.addEventListener('activate', (event) => {
    event.waitUntil(
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== STATIC_CACHE && k !== API_CACHE)
            .map((k) => caches.delete(k))
        )
      )
    );
    self.clients.claim();
  });

  self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);

    if (event.request.mode === 'navigate') {
      event.respondWith(
        fetch(event.request).catch(async () => {
          return (await caches.match('/index.html')) || (await caches.match('/'));
        })
      );
      return;
    }

    if (url.pathname.startsWith('/api/')) {
      if (event.request.method === 'GET' && isPublicReadOnlyApiPath(url.pathname)) {
        event.respondWith(
          fetch(event.request).catch(() => caches.match(event.request))
        );
      }
      return;
    }

    if (
      event.request.method !== 'GET' ||
      url.origin !== self.location.origin ||
      isDevServerModuleRequest(url)
    ) {
      return;
    }

    event.respondWith(
      caches.match(event.request).then((cached) => {
        const fetchPromise = fetch(event.request).then((res) => {
          if (res && res.status === 200) {
            const clone = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(event.request, clone));
          }
          return res;
        }).catch(() => cached);
        return cached || fetchPromise;
      })
    );
  });
}

// Listen for explicit manual sync messages from frontend
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data && event.data.type === 'TRIGGER_OFFLINE_SYNC') {
    // If background sync supported, trigger sync tag
    if ('sync' in self.registration) {
      self.registration.sync.register('tracker-offline-mutations').catch(() => {});
    }
  }
});
