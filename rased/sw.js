// Rased service worker: installable app, offline capture and on-device analysis.
//
// Caches, by kind of request (same origin only; nothing cross-origin is touched):
//   app shell (page, styles, scripts, config, public demo files)  network first, cache fallback,
//                                                                  so an update shows at once online;
//   vendor/ (pinned, checksummed runtimes)                         cache first;
//   models/                                                       not cached here: transformers.js
//                                                                  keeps model files in its own cache;
//   api/                                                          never cached (reports go through
//                                                                  the IndexedDB outbox instead);
//   demo_local/                                                   never cached (third-party photos).
const VERSION = 'rased-2026-11-29-pm1';
const SHELL = `shell-${VERSION}`, PINNED = 'pinned-v1';

const SHELL_FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/rased.css', 'config/costs.json', 'nav-link.js',
  ...['app', 'agent-client', 'autobox', 'camera', 'capture', 'cases', 'config', 'contours', 'cost', 'demo', 'depth-core',
    'depth-worker', 'detector', 'device-store', 'fast-depth', 'geometry', 'golden', 'hologram', 'map', 'mapview',
    'outbox', 'privacy', 'report', 'rules', 'scale', 'timeline', 'viewer3d', 'closeout', 'closeout-view'].map((m) => `js/${m}.js`),
  'demo/cprid-1.jpg', 'demo/cprid-2.jpg', 'demo/cprid-3.jpg', 'demo/reports.json',
  'demo/golden/cprid-2.json', 'demo/golden/cprid-2.bin',
  '../brand/assets/logo-secondary-dark@2x.png', '../brand/assets/logo-secondary-dark@3x.png',
  '../brand/assets/favicon-32-dark.png', '../brand/assets/favicon-180-dark.png',
  '../brand/assets/favicon-192-dark.png', '../brand/assets/favicon-512-dark.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    // One failed file must not block installation: add what can be fetched.
    await Promise.all(SHELL_FILES.map((f) => c.add(new Request(f, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const scope = new URL(self.registration.scope);
  const path = url.pathname;
  if (path.includes('/api/') || path.includes('/demo_local/') || path.includes('/models/')) return;
  if (path.startsWith(scope.pathname + 'vendor/')) { e.respondWith(cacheFirst(req)); return; }
  e.respondWith(networkFirst(req));
});

async function cacheFirst(req) {
  const c = await caches.open(PINNED);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) c.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200 && !new URL(req.url).search) c.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    if (req.mode === 'navigate') {
      const page = await c.match('index.html');
      if (page) return page;
    }
    throw err;
  }
}
