/* AKE UKELAR service worker — app-shell cache + Web Push */
const VERSION = 'ake-v1.2.1';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './config.js', './css/app.css',
  './js/app.js', './js/supabase.js', './js/store.js', './js/api.js', './js/ui.js', './js/icons.js',
  './js/time.js', './js/router.js', './js/push.js', './js/antilazy.js', './js/bgrotator.js',
  './js/pages/login.js', './js/pages/home.js', './js/pages/schedule.js', './js/pages/photos.js',
  './js/pages/trips.js', './js/pages/stats.js', './js/pages/settings.js',
  './assets/bg/home.jpg', './assets/bg/trip.jpg', './assets/bg/photos.jpg', './assets/bg/stats.jpg',
  './assets/icons/icon-192.png', './assets/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((c) =>
    Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null)))));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Supabase API / storage / realtime — always network, never cached (data must be fresh & private)
  if (url.hostname.endsWith('.supabase.co') || url.hostname.endsWith('.supabase.in')) return;

  // CDN libraries — network first, fallback to cache (so the app still opens offline)
  if (url.hostname === 'cdn.jsdelivr.net') {
    event.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(VERSION)).put(req, res.clone());
        return res;
      } catch {
        return (await caches.match(req)) || Response.error();
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  // App shell: stale-while-revalidate
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') cache.put(req, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { event.waitUntil(network); return cached; }
    const res = await network;
    if (res) return res;
    if (req.mode === 'navigate') return (await cache.match('./index.html')) || Response.error();
    return Response.error();
  })());
});

/* ---------------- Push ---------------- */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'AKE UKELAR';
  const options = {
    body: data.body || data.message || 'Каждый час имеет значение.',
    icon: data.icon || 'assets/icons/icon-192.png',
    badge: 'assets/icons/icon-192.png',
    tag: data.tag || undefined,
    renotify: !!data.tag,
    data: { url: data.url || './#/home' },
    vibrate: [80, 40, 80],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './#/home', self.registration.scope).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope)) {
        await c.focus();
        c.postMessage({ type: 'navigate', url: target });
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});

self.addEventListener('pushsubscriptionchange', (event) => {
  // Browser rotated the subscription; the app re-subscribes on next open (Settings → Уведомления).
  event.waitUntil(self.registration.showNotification('AKE UKELAR', {
    body: 'Откройте приложение, чтобы обновить подписку на уведомления.', icon: 'assets/icons/icon-192.png', data: { url: './#/settings' },
  }));
});
