const CACHE = '3shra-offline-v2';
const CORE = [
  '/',
  '/manifest.webmanifest',
  '/icon.png',
  '/apple-icon.png',
  '/icon-512.png',
];

// Extract all same-origin /_next/static/... URLs (JS, CSS, fonts, media) from HTML or CSS text
function extractStaticUrls(text) {
  const found = new Set();
  const re = /\/_next\/static\/[^"'\s<>()\\]+/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    found.add(m[0]);
  }
  return Array.from(found);
}

async function cacheUrlSafe(cache, url) {
  try {
    const existing = await cache.match(url);
    if (existing) return existing;
    const res = await fetch(url, { credentials: 'same-origin' });
    if (res && res.ok) {
      await cache.put(url, res.clone());
      return res;
    }
  } catch (_) {}
  return null;
}

async function precacheAppGraph() {
  const cache = await caches.open(CACHE);

  // 1. Cache core shell & icons
  await Promise.all(
    CORE.map(async (u) => {
      try {
        const res = await fetch(u, { cache: 'no-cache', credentials: 'same-origin' });
        if (res && res.ok) await cache.put(u, res.clone());
      } catch (_) {}
    })
  );

  // 2. Parse '/' HTML to discover & cache every JS chunk, CSS bundle, and preloaded font
  const rootRes = await cache.match('/');
  if (!rootRes) return;
  const html = await rootRes.clone().text();
  const assetUrls = extractStaticUrls(html);

  const responses = await Promise.all(assetUrls.map((u) => cacheUrlSafe(cache, u)));

  // 3. Parse cached CSS files to also cache @font-face woff2 files (e.g. Changa Arabic/Latin)
  const fontUrls = new Set();
  await Promise.all(
    responses.map(async (res, idx) => {
      if (!res || !assetUrls[idx].includes('.css')) return;
      try {
        const cssText = await res.clone().text();
        extractStaticUrls(cssText).forEach((u) => fontUrls.add(u));
      } catch (_) {}
    })
  );
  if (fontUrls.size > 0) {
    await Promise.all(Array.from(fontUrls).map((u) => cacheUrlSafe(cache, u)));
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheAppGraph().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

// Receive runtime resource list from page on first load so nothing is ever missed
self.addEventListener('message', (event) => {
  const data = event.data;
  if (data && data.type === 'PRECACHE_URLS' && Array.isArray(data.urls)) {
    event.waitUntil(
      caches.open(CACHE).then((cache) =>
        Promise.all(
          data.urls.map((u) => {
            try {
              const parsed = new URL(u, self.location.origin);
              if (
                parsed.origin === self.location.origin &&
                !parsed.pathname.startsWith('/api/') &&
                parsed.pathname !== '/sw.js'
              ) {
                return cacheUrlSafe(cache, parsed.pathname + parsed.search);
              }
            } catch (_) {}
            return null;
          })
        )
      )
    );
  }
});

function fetchWithTimeout(req, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(req)
      .then((res) => {
        clearTimeout(timer);
        resolve(res);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/sw.js') return;

  // API routes: network only, clean offline JSON response when disconnected
  if (url.pathname.startsWith('/api/')) {
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(JSON.stringify({ offline: true, error: 'offline' }), {
            status: 503,
            headers: { 'Content-Type': 'application/json' },
          })
      )
    );
    return;
  }

  // App navigations: instant offline shell if offline, fast 1.8s network-first when online
  if (req.mode === 'navigate') {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const cachedShell = (await cache.match(url.pathname)) || (await cache.match('/'));

        if (self.navigator && self.navigator.onLine === false && cachedShell) {
          return cachedShell;
        }

        try {
          const fresh = await fetchWithTimeout(req, 1800);
          if (fresh && fresh.ok) {
            cache.put('/', fresh.clone()).catch(() => {});
            return fresh;
          }
        } catch (_) {}

        if (cachedShell) return cachedShell;
        return fetch(req);
      })()
    );
    return;
  }

  // Content-hashed Next.js static bundles, fonts & icons: Cache-First for 0ms offline launch
  if (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.woff2') ||
    url.pathname === '/manifest.webmanifest'
  ) {
    event.respondWith(
      caches.open(CACHE).then(async (cache) => {
        const hit = await cache.match(req, { ignoreVary: true });
        if (hit) return hit;
        const res = await fetch(req);
        if (res && res.ok) {
          cache.put(req, res.clone()).catch(() => {});
        }
        return res;
      })
    );
    return;
  }

  // Everything else (e.g. Next RSC payloads): Stale-While-Revalidate
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
          return res;
        })
        .catch(() => hit);
      return hit || net;
    })
  );
});
