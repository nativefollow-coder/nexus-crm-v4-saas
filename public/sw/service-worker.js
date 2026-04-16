/**
 * NEXUS CRM v4 — Service Worker
 * Provides offline-first task viewing via Cache API.
 * Strategy: Cache-first for static assets, Network-first for API.
 */

const CACHE_NAME    = 'nexus-v4-static';
const DATA_CACHE    = 'nexus-v4-data';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/css/themes.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/animations.css',
  '/css/settings.css',
  '/js/app.js',
  '/js/auth.js',
  '/js/supabase-client.js',
  'https://fonts.googleapis.com/css2?family=Orbitron:wght@400;700;900&family=Syne:wght@300;400;500;600;700&display=swap'
];

// ── Install: pre-cache static shell ─────────────────────────
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

// ── Activate: clean old caches ───────────────────────────────
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k !== CACHE_NAME && k !== DATA_CACHE)
            .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// ── Fetch: routing strategy ──────────────────────────────────
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // Supabase API calls: Network-first, fall back to cache
  if (url.hostname.includes('supabase.co')) {
    event.respondWith(networkFirst(request, DATA_CACHE));
    return;
  }

  // Navigation: serve app shell
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('/index.html').then(r => r || fetch(request))
    );
    return;
  }

  // Static assets: Cache-first
  event.respondWith(cacheFirst(request));
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return new Response('Offline — cached version unavailable', { status: 503 });
  }
}

async function networkFirst(request, cacheName) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(cacheName);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    return caches.match(request) || new Response(
      JSON.stringify({ error: 'offline', cached: false }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

// ── Background Sync: queue failed mutations ──────────────────
self.addEventListener('sync', event => {
  if (event.tag === 'sync-tasks') {
    event.waitUntil(syncPendingTasks());
  }
});

async function syncPendingTasks() {
  // Notify all clients to flush their pending queue
  const clients = await self.clients.matchAll();
  clients.forEach(client => client.postMessage({ type: 'SYNC_TASKS' }));
}
