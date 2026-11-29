// On-device depth for the page: Depth Anything V2 Small (Apache-2.0), run in a module worker.
// The photo is never sent anywhere. Only pixels already resized to the model's working size
// cross into the worker, and only a depth map comes back.
//
// The worker is started from a blob: URL whose only content is an import of
// depth-worker.js. A blob: worker inherits the page's Content-Security-Policy, so the
// worker is bound by connect-src 'self' exactly like the page (a worker loaded straight
// from its URL would get only its own response headers, and GitHub Pages sends no CSP).
// If no worker can start, the same code runs on the main thread.
import { CONFIG } from './config.js';

const QS = new URLSearchParams(location.search);
// Test hooks: ?backend=wasm forces the CPU path, ?din=<px> overrides the model input size,
// ?worker=0 runs on the main thread, ?cpudtype=q4f16 tries the GPU weights on the CPU path.
const PREFER = QS.get('backend') === 'wasm' ? 'wasm' : 'auto';
const CPU_DTYPE = ['q8', 'q4f16'].includes(QS.get('cpudtype')) ? QS.get('cpudtype') : CONFIG.MODEL_DTYPE;
const INPUT_LONG = Math.max(196, Math.min(1036, +QS.get('din') || CONFIG.DEPTH_INPUT_LONG));
const USE_WORKER = QS.get('worker') !== '0';

let worker = null, workerFailed = !USE_WORKER, seq = 0;
const pending = new Map();
let info = { backend: null, dtype: null, worker: false };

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
/** Bytes of the depth model files: {loaded, total, done, error}. */
export function depthDownload(map = downloads) {
  let loaded = 0, total = 0, done = true, error = false;
  for (const [f, d] of map) {
    if (!f.startsWith(`models/${CONFIG.MODEL_ID}/`)) continue;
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
    const url = new URL('./depth-worker.js', import.meta.url).href;
    const boot = URL.createObjectURL(new Blob([`import ${JSON.stringify(url)};`], { type: 'text/javascript' }));
    worker = new Worker(boot, { type: 'module', name: 'rased-depth' });
    worker.onmessage = (ev) => {
      const { reqId, type, ...rest } = ev.data || {};
      if (type === 'download') { onDownloadEvent(rest); return; }
      const p = pending.get(reqId);
      if (!p) return;
      if (type === 'progress') { p.onProgress?.(rest.loaded, rest.total); return; }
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
    console.warn('depth worker unavailable, using the main thread', e);
    worker = null; workerFailed = true;
  }
  return worker;
}

/** Drop the current worker (its runtime may be broken); the next call starts a fresh one. */
function restartWorker() {
  if (!worker) return;
  try { worker.terminate(); } catch { /* already gone */ }
  worker = null;
  for (const p of pending.values()) p.reject(new Error('worker_restarted'));
  pending.clear();
  preloadPromise = null;
}

function call(msg, transfer = [], onProgress = null) {
  return new Promise((resolve, reject) => {
    const reqId = ++seq;
    pending.set(reqId, { resolve, reject, onProgress });
    worker.postMessage({ ...msg, reqId }, transfer);
  });
}

// One model run at a time: a warm-up and a real run must not overlap on the same session.
let queue = Promise.resolve();
function serial(fn) { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; }

async function direct() {
  const core = await import('./depth-core.js');
  if (!directHooked) { directHooked = true; core.onDownload(onDownloadEvent); }
  return core;
}

const DEPTH = { id: CONFIG.MODEL_ID, gpuDtype: CONFIG.MODEL_DTYPE_GPU, cpuDtype: CPU_DTYPE, prefer: PREFER };

let loadPromise = null;
/**
 * Load the model once (later calls join the same load). onProgress(fraction 0..1, totalBytes)
 * follows the real bytes of the model file, whoever started the download.
 */
export async function loadDepthModel(onProgress) {
  const off = onProgress ? onModelDownload((m) => { const d = depthDownload(m); if (d.total) onProgress(Math.min(1, d.loaded / d.total), d.total); }) : null;
  try {
    if (!loadPromise) {
      loadPromise = (async () => {
        // A failed load (a dropped connection while the runtime or model loads) leaves the
        // ONNX Runtime in that worker unusable: retry in a fresh worker. Verified model bytes
        // come from the cache, so a retry re-downloads nothing that already arrived.
        for (let attempt = 1; ; attempt++) {
          try {
            if (startWorker()) {
              try {
                const r = await call({ type: 'load', ...DEPTH });
                info = { backend: r.backend, dtype: r.dtype, worker: true, threads: r.threads };
                return info;
              } catch (e) {
                if (!workerFailed) throw e;
              }
            }
            const core = await direct();
            const r = await core.loadModel({ ...DEPTH });
            info = { backend: r.backend, dtype: r.dtype, worker: false, threads: !!globalThis.crossOriginIsolated };
            return info;
          } catch (e) {
            if (attempt >= 3) throw e;
            console.warn(`depth model load failed (attempt ${attempt}), retrying in a fresh worker`, e);
            restartWorker();
            await new Promise((r) => setTimeout(r, attempt * 1500));
          }
        }
      })();
      loadPromise.catch(() => { loadPromise = null; });
    }
    return await loadPromise;
  } finally {
    off?.();
  }
}

/** Model working size: long side INPUT_LONG, both sides multiples of 14 (the ViT patch). */
export function inputSize(W, H, long = INPUT_LONG) {
  const k = Math.min(1, long / Math.max(W, H));
  const r14 = (v) => Math.max(14 * 8, Math.round((v * k) / 14) * 14);
  return [r14(W), r14(H)];
}

function pixelsAt(canvas, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(canvas, 0, 0, w, h);
  return g.getImageData(0, 0, w, h).data;
}

async function run(model, canvas, long, outW, outH) {
  const T = {}; let t0 = performance.now();
  const [w, h] = inputSize(canvas.width, canvas.height, long);
  const rgba = pixelsAt(canvas, w, h);
  T.resize = performance.now() - t0; t0 = performance.now();
  const args = { ...model, rgba: rgba.buffer, w, h, outW, outH };
  let r;
  if (worker && !workerFailed) {
    try { r = await call({ type: 'infer', ...args }, [rgba.buffer]); } catch (e) { if (!workerFailed) throw e; }
  }
  if (!r) r = await (await direct()).infer({ ...args, rgba: new Uint8ClampedArray(rgba.buffer.byteLength ? rgba.buffer : pixelsAt(canvas, w, h).buffer) });
  const total = performance.now() - t0;
  const inner = Object.values(r.timings).reduce((a, b) => a + b, 0);
  return { ...r, timings: { resize: T.resize, ...r.timings, transfer: Math.max(0, total - inner) }, modelInput: [w, h] };
}

/** Relative inverse depth for a canvas: {depth: Float32Array (W×H), W, H, timings, modelInput, backend}. */
export async function estimateDepth(canvas) {
  await loadDepthModel();
  const { width: W, height: H } = canvas;
  const r = await serial(() => run(DEPTH, canvas, INPUT_LONG, W, H));
  return { depth: r.depth, W, H, timings: r.timings, modelInput: r.modelInput, backend: `${r.backend}/${r.dtype}${info.worker ? '/worker' : ''}${info.threads ? '/threads' : ''}` };
}

let preloadPromise = null;
/**
 * Start loading while the user is still marking the box. On WebGPU also run one blank frame
 * of the expected size, which compiles the GPU shaders ahead of the real run.
 * Resolves to {ms, backend}; never rejects (a failure surfaces again in estimateDepth).
 */
export function preload(hintW = 518, hintH = 392) {
  if (!preloadPromise) {
    const t0 = performance.now();
    preloadPromise = loadDepthModel().then(async () => {
      if (info.backend === 'webgpu') {
        const c = document.createElement('canvas'); c.width = hintW; c.height = hintH;
        await serial(() => run(DEPTH, c, INPUT_LONG, 14, 14));
      }
      return { ms: performance.now() - t0, backend: info.backend };
    }).catch((e) => { preloadPromise = null; console.warn('preload failed', e); return null; });
  }
  return preloadPromise;
}

/**
 * Run a small ONNX model (privacy detectors) on the CPU backend, in the worker when there is one.
 * feeds: {name: {data: Float32Array, dims}} → {outputs: {name: {data, dims}}, ms}
 */
export async function runRawModel(id, feeds) {
  await loadDepthModel().catch(() => {}); // the runtime build is chosen once, by the depth model
  return serial(async () => {
    if (worker && !workerFailed) {
      try { return await call({ type: 'raw', id, feeds }, Object.values(feeds).map((f) => f.data.buffer)); } catch (e) { if (!workerFailed) throw e; }
    }
    return (await direct()).runRaw({ id, feeds });
  });
}

// ---------------------------------------------------------------- metric depth (Task 5a hook)
// A metric model (metres) on the whole photo gives the camera distance and the road plane.
// No model passed the licence and size check yet (see ES-rased TODAY_SUMMARY.md), so this
// stays off until CONFIG.METRIC_MODEL_DIR names a folder under models/ with config.json,
// preprocessor_config.json and onnx/model_<dtype>.onnx, recorded in vendor/CHECKSUMS.txt.
export function hasMetricModel() { return !!CONFIG.METRIC_MODEL_DIR; }

export async function estimateMetric(photo) {
  if (!hasMetricModel()) return null;
  const M = { id: CONFIG.METRIC_MODEL_DIR, gpuDtype: CONFIG.METRIC_DTYPE_GPU, cpuDtype: CONFIG.METRIC_DTYPE, prefer: PREFER };
  if (startWorker()) await call({ type: 'load', ...M }).catch((e) => { if (!workerFailed) throw e; });
  const [w, h] = inputSize(photo.width, photo.height, CONFIG.METRIC_INPUT_LONG);
  const r = await run(M, photo, CONFIG.METRIC_INPUT_LONG, w, h);
  return { depth: r.depth, w, h, timings: r.timings, model: `${CONFIG.METRIC_MODEL_DIR} (${r.dtype}, ${r.backend})` };
}
