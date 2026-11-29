// Resumable, verified download of model weights, plugged into transformers.js as its cache
// (env.customCache). Works in the depth worker and on the main thread.
//
// For each file in js/model-files.js:
//   - a copy already verified and stored in Cache Storage (rased-models-v1) is used as is;
//   - otherwise it is downloaded once (GitHub Pages sends it gzip-compressed). If the connection
//     drops, the download resumes with `Range: bytes=<received>-`: the bytes received so far
//     are the file's own (decompressed) bytes, so the count is the file offset, and Pages
//     answers a range request uncompressed with 206. Retries back off; progress resets the
//     retry count, so a long download over a flaky link keeps going;
//   - the SHA-256 is checked against the pinned value before the file is stored or used; a
//     mismatch is an error and nothing is cached.
// Every other file transformers.js asks for (config.json, …) is not cached here: it is
// fetched normally and stays under the HTTP cache's rules.
import { MODEL_FILES } from './model-files.js';

export const CACHE_NAME = 'rased-models-v1';
const ROOT = new URL('../', import.meta.url);
const listeners = new Set();
const inflight = new Map();

/** Subscribe to {file, loaded, total, status: 'start'|'progress'|'retry'|'cached'|'done'|'error'}. */
export function onDownload(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit(e) { for (const fn of listeners) { try { fn(e); } catch { /* a listener must not break a download */ } } }

/** The managed file a cache key refers to, or null. */
export function managed(key, root = ROOT, files = MODEL_FILES) {
  let u;
  try { u = new URL(typeof key === 'string' ? key : key.url, root); } catch { return null; }
  if (u.origin !== root.origin || !u.pathname.startsWith(root.pathname)) return null;
  const rel = decodeURIComponent(u.pathname.slice(root.pathname.length));
  const f = files[rel];
  return f ? { rel, url: u.href, size: f.size, sha256: f.sha256 } : null;
}

const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Download one file to a Uint8Array of exactly f.size bytes, resuming after drops.
 * deps (tests): {fetch, sleep, maxTries}.
 */
export async function download(f, { fetch: fetchFn = globalThis.fetch.bind(globalThis), sleep = wait, maxTries = 8, maxRequests = 60 } = {}) {
  const buf = new Uint8Array(f.size);
  let got = 0, tries = 0, requests = 0;
  emit({ file: f.rel, loaded: 0, total: f.size, status: 'start' });
  while (got < f.size) {
    if (++requests > maxRequests) throw new Error(`download_failed:${f.rel}`);
    try {
      const res = await fetchFn(f.url, got ? { headers: { Range: `bytes=${got}-` }, cache: 'no-store' } : { cache: 'no-store' });
      if (got && res.status === 206) {
        const m = /^bytes (\d+)-/.exec(res.headers.get('content-range') || '');
        if (!m || +m[1] !== got) throw new Error('bad_range');
      } else if (got && res.status === 200) {
        got = 0; // the server ignored the range: start over with this full response
      } else if (res.status !== 200) {
        throw new Error(`http_${res.status}`);
      }
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (got + value.length > f.size) throw Object.assign(new Error(`too_large:${f.rel}`), { fatal: true });
        buf.set(value, got);
        got += value.length;
        tries = 0;
        emit({ file: f.rel, loaded: got, total: f.size, status: 'progress' });
      }
      if (got < f.size) throw new Error('closed_early');
    } catch (e) {
      if (e.fatal) throw e;
      if (++tries > maxTries) throw new Error(`download_failed:${f.rel}:${e.message || e}`);
      emit({ file: f.rel, loaded: got, total: f.size, status: 'retry', attempt: tries });
      await sleep(Math.min(8000, 400 * 2 ** (tries - 1)));
    }
  }
  const digest = hex(await crypto.subtle.digest('SHA-256', buf));
  if (digest !== f.sha256) throw Object.assign(new Error(`checksum_mismatch:${f.rel}`), { fatal: true });
  return buf;
}

async function openCache() {
  try { return typeof caches === 'undefined' ? null : await caches.open(CACHE_NAME); } catch { return null; }
}

/** The verified bytes of a managed file: from Cache Storage, else downloaded and stored. */
export function getVerified(f) {
  if (inflight.has(f.rel)) return inflight.get(f.rel);
  const p = (async () => {
    const c = await openCache();
    const hit = c && (await c.match(f.url).catch(() => null));
    if (hit && hit.headers.get('x-rased-sha256') === f.sha256) {
      const b = new Uint8Array(await hit.arrayBuffer());
      if (b.length === f.size) { emit({ file: f.rel, loaded: f.size, total: f.size, status: 'cached' }); return b; }
    }
    try {
      const b = await download(f);
      // Stored only after the checksum passed; the header marks it as verified.
      if (c) await c.put(f.url, new Response(b, { headers: { 'content-type': 'application/octet-stream', 'x-rased-sha256': f.sha256 } })).catch(() => {});
      emit({ file: f.rel, loaded: f.size, total: f.size, status: 'done' });
      return b;
    } catch (e) {
      emit({ file: f.rel, loaded: 0, total: f.size, status: 'error', message: String(e.message || e) });
      throw e;
    }
  })();
  inflight.set(f.rel, p);
  p.then(() => inflight.delete(f.rel), () => inflight.delete(f.rel));
  return p;
}

/** env.customCache for transformers.js: serves managed files, leaves everything else alone. */
export const verifiedCache = {
  async match(key) {
    const f = managed(key);
    if (!f) return undefined;
    const bytes = await getVerified(f);
    return new Response(bytes, { headers: { 'content-type': 'application/octet-stream', 'content-length': String(bytes.length) } });
  },
  async put() { /* managed files are stored by getVerified; others are not cached here */ },
};
