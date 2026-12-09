// On-device runtime for the page's small ONNX models (the pothole detector and the privacy detectors), in a module
// worker. The photo is never sent anywhere: only the pixels a model needs cross into the worker.
// Licence fix (owner, 2026-12-09): the depth model (Depth Anything V2 Small) and its inference were removed; this file
// keeps the worker and runRawModel, which js/detector.js and js/privacy.js use.
//
// The worker is started from a blob: URL whose only content is an import of model-worker.js. A blob: worker inherits
// the page's Content-Security-Policy, so the worker is bound by connect-src 'self' exactly like the page (a worker
// loaded straight from its URL would get only its own response headers, and GitHub Pages sends no CSP).
// If no worker can start, the same code runs on the main thread.

const QS = new URLSearchParams(location.search);
// Test hooks: ?backend=wasm keeps the plain CPU runtime build, ?worker=0 runs on the main thread.
const PREFER = QS.get('backend') === 'wasm' ? 'wasm' : 'auto';
const USE_WORKER = QS.get('worker') !== '0';

let worker = null, workerFailed = !USE_WORKER, seq = 0;
const pending = new Map();

// Model downloads (js/model-loader.js), from the worker or the main-thread fallback alike:
// file → {loaded, total, status}. Listeners get the whole map on every change.
const downloads = new Map();
const dlListeners = new Set();
function onDownloadEvent(e) {
  if (!e?.file) return;
  downloads.set(e.file, { loaded: e.loaded || 0, total: e.total || 0, status: e.status });
  for (const fn of dlListeners) { try { fn(downloads); } catch { /* ignore */ } }
}
/** Subscribe to model download progress; returns an unsubscribe function. */
export function onModelDownload(fn) { dlListeners.add(fn); fn(downloads); return () => dlListeners.delete(fn); }
/** Bytes of the model files under models/<dir>/: {loaded, total, done, error}. */
export function modelDownload(dir, map = downloads) {
  let loaded = 0, total = 0, done = true, error = false;
  for (const [f, d] of map) {
    if (!f.startsWith(`models/${dir}/`)) continue;
    loaded += d.loaded; total += d.total;
    if (!['done', 'cached'].includes(d.status)) done = false;
    if (d.status === 'error') error = true;
  }
  return { loaded, total, done: total > 0 && done, error };
}
let directHooked = false;

function startWorker() {
  if (worker || workerFailed) return worker;
  try {
    const url = new URL('./model-worker.js', import.meta.url).href;
    const boot = URL.createObjectURL(new Blob([`import ${JSON.stringify(url)};`], { type: 'text/javascript' }));
    worker = new Worker(boot, { type: 'module', name: 'rased-models' });
    worker.onmessage = (ev) => {
      const { reqId, type, ...rest } = ev.data || {};
      if (type === 'download') { onDownloadEvent(rest); return; }
      const p = pending.get(reqId);
      if (!p) return;
      pending.delete(reqId);
      if (type === 'error') p.reject(new Error(rest.message)); else p.resolve(rest);
    };
    worker.onerror = (e) => {
      // Module workers that fail to start (old browser, CSP) report here: fall back.
      e.preventDefault?.();
      worker = null; workerFailed = true;
      for (const p of pending.values()) p.reject(new Error('worker_failed'));
      pending.clear();
    };
  } catch (e) {
    console.warn('model worker unavailable, using the main thread', e);
    worker = null; workerFailed = true;
  }
  return worker;
}

function call(msg, transfer = []) {
  return new Promise((resolve, reject) => {
    const reqId = ++seq;
    pending.set(reqId, { resolve, reject });
    worker.postMessage({ ...msg, reqId }, transfer);
  });
}

// One model run at a time: two runs must not overlap on the same runtime.
let queue = Promise.resolve();
function serial(fn) { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; }

async function direct() {
  const core = await import('./runtime-core.js');
  if (!directHooked) { directHooked = true; core.onDownload(onDownloadEvent); }
  return core;
}

/**
 * Run a small ONNX model (detector, privacy detectors) on the CPU backend, in the worker when there is one.
 * feeds: {name: {data: Float32Array, dims}} → {outputs: {name: {data, dims}}, ms}
 */
export async function runRawModel(id, feeds) {
  startWorker();
  return serial(async () => {
    if (worker && !workerFailed) {
      try { return await call({ type: 'raw', id, feeds, prefer: PREFER }, Object.values(feeds).map((f) => f.data.buffer)); } catch (e) { if (!workerFailed) throw e; }
    }
    return (await direct()).runRaw({ id, feeds, prefer: PREFER });
  });
}
