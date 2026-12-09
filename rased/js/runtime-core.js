// ONNX Runtime for the page's small models (the pothole detector and the privacy detectors), shared by the worker (normal
// case) and the main thread (fallback). Self-hosted; remote model loading is off.
// Licence fix (owner, 2026-12-09): the depth model (Depth Anything V2 Small) was removed with its inference code; this
// file keeps only the runtime that the detector and the privacy blur still use.
//
// Runtime build, chosen once for the page at the first model load: the "asyncify" build when the GPU supports
// shader-f16 (it still runs the CPU backend), the plain CPU build otherwise. Every model here runs on the CPU backend,
// multi-threaded when the page is cross-origin isolated (COOP/COEP), single-threaded otherwise.
import { env, AutoModel, Tensor } from '../vendor/transformers/transformers.min.js';
import { verifiedCache } from './model-loader.js';
export { onDownload } from './model-loader.js';

const ROOT = new URL('../', import.meta.url);

env.allowRemoteModels = false;
env.allowLocalModels = true;
// A full URL: inside a blob: worker a bare path has no base to resolve against.
env.localModelPath = new URL('models/', ROOT).href;
// The WASM cache path re-imports the runtime glue from a blob: URL, which the CSP
// (script-src 'self') blocks on purpose; the normal HTTP cache still keeps the files.
env.useWasmCache = false;
env.backends.onnx.wasm.proxy = false;
// Model weights come through js/model-loader.js: resumable download, SHA-256 checked against
// js/model-files.js, kept in its own Cache Storage. The library's own browser cache is off.
env.useBrowserCache = false;
env.useCustomCache = true;
env.customCache = verifiedCache;

const runtime = (name) => ({
  mjs: new URL(`vendor/ort/${name}.mjs`, ROOT).href,
  wasm: new URL(`vendor/ort/${name}.wasm`, ROOT).href,
});

const models = new Map(); // id → Promise<{model, backend, dtype}>

/** True for errors caused by the network (fetch or module import), not by the device. */
export function isNetworkError(e) {
  const m = String(e?.message || e);
  return (typeof navigator !== 'undefined' && navigator.onLine === false)
    || /failed to fetch|networkerror|network error|load failed|dynamically imported module|importing a module script failed|download_failed|ERR_INTERNET|ERR_NETWORK/i.test(m);
}
let runtimeChosen = null;

async function gpuUsable() {
  try {
    if (!globalThis.navigator?.gpu) return false;
    const a = await navigator.gpu.requestAdapter();
    return !!a && a.features.has('shader-f16');
  } catch { return false; }
}

/** Load a model once, on the CPU backend. opts: {id, cpuDtype, prefer: 'auto'|'wasm', onProgress(loaded, total)}. */
export function loadModel({ id, cpuDtype = 'fp32', prefer = 'auto', onProgress } = {}) {
  if (models.has(id)) return models.get(id);
  const p = (async () => {
    if (!runtimeChosen) {
      const gpu = prefer !== 'wasm' && (await gpuUsable());
      runtimeChosen = gpu ? 'asyncify' : 'plain';
      env.backends.onnx.wasm.wasmPaths = runtime(gpu ? 'ort-wasm-simd-threaded.asyncify' : 'ort-wasm-simd-threaded');
      const iso = !!globalThis.crossOriginIsolated;
      env.backends.onnx.wasm.numThreads = iso ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;
    }
    const files = new Map();
    const progress_callback = (e) => {
      if (e.status === 'progress' && e.file) {
        files.set(e.file, [e.loaded || 0, e.total || 0]);
        let l = 0, t = 0; for (const [a, b] of files.values()) { l += a; t += b; }
        onProgress?.(l, t);
      }
    };
    return { model: await AutoModel.from_pretrained(id, { device: 'wasm', dtype: cpuDtype, progress_callback }), backend: 'wasm', dtype: cpuDtype };
  })();
  models.set(id, p);
  p.catch(() => models.delete(id));
  return p;
}

/**
 * Run a small non-transformers ONNX model (detector, privacy detectors) on the CPU backend.
 * feeds: {name: {data: Float32Array, dims: number[]}}. Returns {name: {data, dims}} and ms.
 */
export async function runRaw({ id, feeds, prefer = 'auto' }) {
  const t0 = performance.now();
  const { model } = await loadModel({ id, cpuDtype: 'fp32', prefer });
  const inputs = {};
  for (const [k, v] of Object.entries(feeds)) inputs[k] = new Tensor('float32', v.data, v.dims);
  const out = await model(inputs);
  const res = {};
  for (const [k, v] of Object.entries(out)) if (v && v.dims) res[k] = { data: v.data, dims: v.dims };
  return { outputs: res, ms: performance.now() - t0 };
}
