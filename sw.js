// SAHOOD page service worker, registered by the Rased section (rased/js/app.js) when it is first
// opened: installable Rased with offline capture and on-device analysis inside the platform page.
//
// It only handles this page and Rased's own files (same origin; nothing cross-origin is touched,
// the platform's other pages pass straight through):
//   the page, its data scripts, rased/ shell files    network first, cache fallback, so an update
//                                                      shows at once online;
//   rased/vendor/, vendor/ (pinned, checksummed)       cache first (vendor/leaflet: the map library, SRI-checked);
//   rased/models/                                     not cached here: rased/js/model-loader.js keeps
//                                                      SHA-256-verified model files in its own cache;
//   rased/api/, rased/demo_local/                     never cached.
const VERSION = 'sahood-rased-2026-12-20-d27';
const SHELL = `sahood-shell-${VERSION}`, PINNED = 'sahood-pinned-v1';

const R = (p) => `rased/${p}`;
const SHELL_FILES = [
  './', 'index.html', 'data/model_output.js', 'data/segments.js', 'brand/sahood-tokens.min.css',
  'vendor/leaflet/1.9.4/leaflet.js', 'vendor/leaflet/1.9.4/leaflet.css', 'vendor/fonts/fonts.css',
  ...['400', '500', '600'].flatMap((w) => ['arabic', 'latin'].map((s) => `vendor/fonts/ibm-plex-sans-arabic/ibm-plex-sans-arabic-${w}-${s}.woff2`)),
  'vendor/fonts/inter/inter-400-latin.woff2', 'vendor/fonts/inter/inter-600-latin.woff2',
  'vendor/fonts/noto-naskh-arabic/noto-naskh-arabic-500-arabic.woff2', 'vendor/fonts/noto-naskh-arabic/noto-naskh-arabic-600-arabic.woff2', 'vendor/fonts/noto-naskh-arabic/noto-naskh-arabic-700-arabic.woff2',
  R('nav-link.js'), R('view.html'), R('manifest.webmanifest'), R('css/rased.css'), R('config/costs.json'),
  ...['app', 'agent-client', 'camera', 'capture', 'cases', 'config', 'contours', 'cost', 'demo',
    'detector', 'device-store', 'geometry', 'golden', 'hologram', 'map', 'mapview',
    'outbox', 'privacy', 'report', 'rules', 'scale', 'timeline', 'viewer3d', 'closeout', 'closeout-view',
    'model-files', 'model-loader', 'model-runtime', 'model-worker', 'runtime-core', 'surface', 'recalc', 'rectify', 'twin', 'twin-engine', 'twin-map', 'twin-map-core', 'real-page',
    'audit', 'report-pdf', 'causes', 'case-record', 'verify', 'verify-view', 'dispatch', 'reference-scale', 'reference-view', 'segment-history', 'detector-eval-view', 'detector-post', 'device-privacy', 'scan3d', 'specs-summary', 'timing-core', 'timing-view',
    'hologram3d', 'hologram3d-core', 'hologram3d-draw', 'hologram3d-stage', 'hologram3d-view', 'plausibility', 'scanmesh', 'scanmesh-core', 'suggestion'].map((m) => R(`js/${m}.js`)),
  R('css/twin.css'), R('css/twin-map.css'), R('css/real-page.css'), R('css/timing.css'), R('twin/v1/index.json'), R('twin/v1/config.json'),
  R('img/home-map.jpg'), 'data/real/forecast-940.json', 'data/real/causes-940.json', 'data/real/central-db.json', 'data/real/alerts-940.json', 'data/real/forecast-why-940.json', 'data/real/indicators-940.json', R('data/detector-eval.json'), R('data/detector-eval-v14.json'), R('data/field-check.json'),
  // The VPP examples' manifest; their thumbnails and photos are cached when first opened.
  R('demo/vpp/manifest.json'), R('demo/cprid-2.jpg'), R('demo/golden/cprid-2.json'),
  // The 3D page «ثلاثي الأبعاد» (owner, 2026-12-15): its shell and pack list; each pack is cached when first opened.
  R('hologram-demo/index.html'), R('css/hologram3d.css'), R('hologram-demo/hologram-data/index.json'),
  'brand/assets/logo-secondary-dark.png', 'brand/assets/favicon-192.png', 'brand/assets/favicon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    // One failed file must not block installation. 'no-cache' revalidates against the HTTP cache.
    await Promise.all(SHELL_FILES.map((f) => c.add(new Request(f, { cache: 'no-cache' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('sahood-shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const base = new URL(self.registration.scope).pathname, path = url.pathname;
  if (!path.startsWith(base)) return;
  const rel = path.slice(base.length);
  const page = rel === '' || rel === 'index.html';
  const mine = page || rel.startsWith('rased/') || rel.startsWith('data/') || rel.startsWith('brand/') || rel.startsWith('vendor/');
  if (!mine) return; // the platform's other pages and files: untouched
  if (/^rased\/(api|demo_local|models)\//.test(rel)) return;
  if (rel.startsWith('rased/vendor/') || rel.startsWith('vendor/')) { e.respondWith(cacheFirst(req)); return; }
  e.respondWith(networkFirst(req, page));
});

async function cacheFirst(req) {
  const c = await caches.open(PINNED);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) c.put(req, res.clone());
  return res;
}

async function networkFirst(req, page) {
  const c = await caches.open(SHELL);
  try {
    const res = await fetch(req);
    if (res.ok && res.status === 200 && !new URL(req.url).search) c.put(page ? 'index.html' : req, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(page ? 'index.html' : req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}
