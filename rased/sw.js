// Retired. Rased is now a section of the SAHOOD page (../index.html#rased), and its service worker
// is ../sw.js. Phones that installed the old standalone page (scope rased/) pick this version up
// on their next visit: it removes the old shell caches, unregisters itself and reloads its pages,
// which then reach the redirect in rased/index.html. Model files (rased-models-*) are kept.
self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shell-rased-') || k === 'pinned-v1') await caches.delete(k);
    await self.registration.unregister();
    for (const c of await self.clients.matchAll({ type: 'window' })) c.navigate(c.url).catch(() => {});
  })());
});
