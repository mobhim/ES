// Depth model runtime, shared by the worker (normal case) and the main thread (fallback).
// Depth Anything V2 Small (Apache-2.0), self-hosted; remote model loading is off.
//
// Backends, best first:
//   webgpu  q4f16 weights (19 MB) on the ONNX Runtime "asyncify" build, when the GPU
//           supports shader-f16;
//   wasm    q8 weights (27 MB) on the plain CPU build, multi-threaded when the page is
//           cross-origin isolated (COOP/COEP), single-threaded otherwise.
// Input is resized by the caller to the model's working size, so the model never sees
// more pixels than it needs; the output is upsampled back here.
import { env, AutoModel, Tensor } from '../vendor/transformers/transformers.min.js';
import { verifiedCache } from './model-loader.js';
export { onDownload } from './model-loader.js';

const ROOT = new URL('../', import.meta.url);
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

env.allowRemoteModels = false;
env.allowLocalModels = true;
// A full URL: inside a blob: worker a bare path has no base to resolve against. (A full URL
// makes transformers.js skip probing optional files such as the image-processor config;
// that is fine here because preprocessing is done below, not by transformers.js.)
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

/**
 * Load a model once. opts: {id, gpuDtype, cpuDtype, prefer: 'auto'|'wasm', onProgress(loaded, total)}.
 */
export function loadModel({ id, gpuDtype = 'q4f16', cpuDtype = 'q8', prefer = 'auto', onProgress, cpuOnly = false } = {}) {
  if (models.has(id)) return models.get(id);
  const p = (async () => {
    // The ONNX Runtime build is fixed at first use for the whole page: the asyncify build
    // carries WebGPU and still runs the CPU backend, the plain build is CPU only and smaller.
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
    const attempt = async (device, dtype) => ({ model: await AutoModel.from_pretrained(id, { device, dtype, progress_callback }), backend: device, dtype });
    if (runtimeChosen === 'asyncify' && !cpuOnly) {
      try { return await attempt('webgpu', gpuDtype); } catch (e) {
        // A network failure (runtime script or model file) is not a WebGPU problem: falling back
        // would download the other, larger weights too. Fail; the caller retries in a fresh worker.
        if (isNetworkError(e)) throw e;
        console.warn('WebGPU failed, using WASM', e);
      }
    }
    return attempt('wasm', cpuDtype);
  })();
  models.set(id, p);
  p.catch(() => models.delete(id));
  return p;
}

/**
 * Run a small non-transformers ONNX model (privacy detectors) on the CPU backend.
 * feeds: {name: {data: Float32Array, dims: number[]}}. Returns {name: {data, dims}} and ms.
 */
export async function runRaw({ id, feeds }) {
  const t0 = performance.now();
  const { model } = await loadModel({ id, cpuDtype: 'fp32', cpuOnly: true });
  const inputs = {};
  for (const [k, v] of Object.entries(feeds)) inputs[k] = new Tensor('float32', v.data, v.dims);
  const out = await model(inputs);
  const res = {};
  for (const [k, v] of Object.entries(out)) if (v && v.dims) res[k] = { data: v.data, dims: v.dims };
  return { outputs: res, ms: performance.now() - t0 };
}

/** Bilinear resize of a w×h float map to W×H (half-pixel centres, like align_corners=false). */
export function upsample(src, w, h, W, H) {
  if (w === W && h === H) return src;
  const out = new Float32Array(W * H), sx = w / W, sy = h / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      const a = src[y0 * w + x0], b = src[y0 * w + x1], c = src[y1 * w + x0], d = src[y1 * w + x1];
      out[y * W + x] = (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
    }
  }
  return out;
}

/**
 * Run a depth model on RGBA pixels already resized to (w, h), multiples of 14.
 * Returns {depth: Float32Array (outW×outH), timings, backend, dtype}.
 */
export async function infer({ id, rgba, w, h, outW, outH, ...loadOpts }) {
  const T = {}; let t0 = performance.now();
  const lap = (k) => { const n = performance.now(); T[k] = n - t0; t0 = n; };
  const { model, backend, dtype } = await loadModel({ id, ...loadOpts });
  lap('wait_model');
  const n = w * h, px = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) {
    px[i] = (rgba[i * 4] / 255 - MEAN[0]) / STD[0];
    px[n + i] = (rgba[i * 4 + 1] / 255 - MEAN[1]) / STD[1];
    px[2 * n + i] = (rgba[i * 4 + 2] / 255 - MEAN[2]) / STD[2];
  }
  const pixel_values = new Tensor('float32', px, [1, 3, h, w]);
  lap('preprocess');
  const out = await model({ pixel_values });
  const pd = out.predicted_depth;
  const [oh, ow] = pd.dims.slice(-2);
  const raw = pd.type === 'float32' ? pd.data : Float32Array.from(pd.data, Number);
  lap('inference');
  const depth = upsample(raw, ow, oh, outW, outH);
  lap('upsample');
  return { depth, timings: T, backend, dtype };
}
