const CACHE_NAME = 'koma-offline-v6';

const RELATIVE_PRECACHE_ASSETS = [
  '',
  'index.html',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png',
  'vendor/tailwindcss.js',
  'vendor/lucide.min.js',
  'vendor/pdf.min.js',
  'vendor/pdf.worker.min.js',
  'vendor/jszip.min.js'
];

function scopeUrl(relPath = '') {
  const base = (self.registration && self.registration.scope) || new URL('./', self.location.href).href;
  return new URL(relPath, base).href;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      await Promise.all(
        RELATIVE_PRECACHE_ASSETS.map(async (rel) => {
          const fullUrl = scopeUrl(rel);
          const req = new Request(fullUrl, { cache: 'reload' });
          const res = await fetch(req);
          if (res && res.ok) {
            await cache.put(fullUrl, res.clone());
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function fetchWithTimeout(request, timeoutMs = 3500) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Network timeout')), timeoutMs);
    fetch(request)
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
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const scopePathname = new URL(scopeUrl('')).pathname;
  const trimmedScope = scopePathname.length > 1 ? scopePathname.replace(/\/$/, '') : scopePathname;
  const isNavigation =
    request.mode === 'navigate' ||
    url.pathname === scopePathname ||
    url.pathname === trimmedScope ||
    url.pathname === `${scopePathname}index.html`;

  if (isNavigation) {
    // Network-first for HTML so online updates arrive immediately,
    // with instant cache fallback when offline or slow.
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const rootUrl = scopeUrl('');
        const indexUrl = scopeUrl('index.html');
        try {
          const freshReq = new Request(request.url, { cache: 'reload', credentials: 'same-origin' });
          const networkRes = await fetchWithTimeout(freshReq, 3500);
          if (networkRes && networkRes.ok) {
            await cache.put(indexUrl, networkRes.clone());
            await cache.put(rootUrl, networkRes.clone());
            return networkRes;
          }
        } catch (err) {
          // Offline or timed out -> serve cached app shell
        }
        const cached =
          (await cache.match(indexUrl, { ignoreSearch: true })) ||
          (await cache.match(rootUrl, { ignoreSearch: true })) ||
          (await cache.match(request, { ignoreSearch: true }));
        if (cached) return cached;
        return new Response('オフラインキャッシュが見つかりません。オンライン時に一度開いてください。', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' }
        });
      })()
    );
    return;
  }

  // Cache-first for static vendor & app assets
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request, { ignoreSearch: true });
      if (cached) return cached;

      try {
        const networkRes = await fetch(request);
        if (networkRes && networkRes.ok) {
          await cache.put(request, networkRes.clone());
        }
        return networkRes;
      } catch (err) {
        return new Response('', { status: 503 });
      }
    })()
  );
});
