// Pothole BOX detector (RF-DETR, Apache-2.0), inactive until fine-tuned weights are installed.
//
// The pretrained RF-DETR checkpoints have no pothole class. notebooks/finetune_rfdetr_vpp.ipynb
// (ES-rased) fine-tunes one on the VPP dataset (CC BY 4.0) in Colab and downloads
// rased-detector.zip. To enable it (step by step in ES-rased DETECTOR_GUIDE.md):
//   1. unzip into models/rased-detector/ (manifest.json, config.json, onnx/model.onnx, LICENSE, NOTICE.md);
//   2. add the printed SHA-256 lines to vendor/CHECKSUMS.txt and js/model-files.js;
//   3. set CONFIG.DETECTOR_MODEL_DIR = 'rased-detector' in config.js.
// Until then detectPotholes() returns [] without any request, and the user draws the box.
// Every failure (missing or invalid manifest, weights not in model-files.js, download or
// inference error) also returns [], so the manual box always remains the fallback.
// v14 (2026-12-14): the manifest may carry a «post» block (models/rased-detector-v14): the E5 post-processing of
// js/detector-post.js runs between the detector and decodeDetections, with a second pinned model (the DINOv2-small
// feature model) and two pinned logistic heads. The confirmed and test-scored detector is «E4 + post-processing at
// 0.300» (ES-rased register Entry 2, amendment 5); a failure anywhere in it returns [] (the manual box), never E4's raw
// boxes. Switching back to v13 is one line: CONFIG.DETECTOR_MODEL_DIR = 'rased-detector'.
import { CONFIG } from './config.js';
import { MODEL_FILES } from './model-files.js';
import { postProcess, head, cropRect, validPostParams } from './detector-post.js';

let manifestPromise = null;

/** A manifest the page can trust to describe the model's tensors (written by the notebook). */
export function validManifest(m) {
  if (!m || typeof m !== 'object') return false;
  const okName = (s) => typeof s === 'string' && /^[\w.:/-]{1,64}$/.test(s);
  const dims = Array.isArray(m.input) && m.input.length === 2 && m.input.every((d) => Number.isInteger(d) && d >= 64 && d <= 1280);
  const norm = (a) => Array.isArray(a) && a.length === 3 && a.every((v) => Number.isFinite(v));
  return m.model === 'model.onnx' && dims && okName(m.input_name) && okName(m.output_boxes) && okName(m.output_logits)
    && m.box_format === 'cxcywh_normalized' && norm(m.mean) && norm(m.std) && m.std.every((v) => v > 0)
    && Number.isInteger(m.pothole_column) && m.pothole_column >= 0
    && m.logit_classes && typeof m.logit_classes === 'object' && m.logit_classes[String(m.pothole_column)] === 'pothole'
    && (m.post === undefined || validPost(m.post, okName, norm))
    && (m.resample === undefined || m.resample === 'cv2_linear')
    && (m.eval === undefined || (typeof m.eval === 'string' && /^detector-eval[\w-]*\.json$/.test(m.eval)));
}

/** The «post» block: the feature model folder, its tensors and normalisation, two pinned heads, the parameters. */
function validPost(p, okName, norm) {
  const f = p && p.feature_model, hex = (h) => typeof h === 'string' && /^[0-9a-f]{64}$/.test(h);
  const file = (x) => x && typeof x.file === 'string' && /^post\/[\w-]{1,40}\.json$/.test(x.file) && hex(x.sha256);
  return p.schema === 'rased.detector-post/1' && !!f && typeof f.dir === 'string' && /^[\w-]{1,64}$/.test(f.dir)
    && okName(f.input_name) && okName(f.output) && Number.isInteger(f.size) && f.size >= 64 && f.size <= 512
    && norm(f.mean) && norm(f.std) && f.std.every((v) => v > 0) && file(p.verifier) && file(p.photo) && validPostParams(p.params);
}

async function manifest() {
  if (!CONFIG.DETECTOR_MODEL_DIR) return null;
  if (!manifestPromise) {
    const url = new URL(`../models/${CONFIG.DETECTOR_MODEL_DIR}/manifest.json`, import.meta.url);
    manifestPromise = fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((m) => (validManifest(m) ? m : null));
  }
  return manifestPromise;
}

/** True when detector weights are installed, enabled and pinned by SHA-256 in model-files.js. */
export async function hasDetector() {
  const m = await manifest();
  return !!m && Object.hasOwn(MODEL_FILES, `models/${CONFIG.DETECTOR_MODEL_DIR}/onnx/model.onnx`)
    && (!m.post || Object.hasOwn(MODEL_FILES, `models/${m.post.feature_model.dir}/onnx/model.onnx`));
}

/** The published evaluation of the wired detector (data/<file>): its manifest's «eval», else v13's detector-eval.json. */
export async function detectorEvalFile() {
  const m = await manifest();
  return m?.eval || 'detector-eval.json';
}

/** The pothole score a box needs to be shown at all: the manifest's score_threshold (chosen on valid), else 0.5. */
export async function detectorThreshold() {
  const m = await manifest();
  return Number.isFinite(m?.score_threshold) ? m.score_threshold : 0.5;
}

const sigmoid = (x) => 1 / (1 + Math.exp(-x));

function iou(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / (a.w * a.h + b.w * b.h - i || 1);
}

/**
 * Turn RF-DETR outputs into pothole boxes in canvas pixels.
 * boxes: Float32Array [n*4] (cx, cy, w, h in 0..1); logits: Float32Array [n*c].
 * A query counts only when the pothole column is its best class among the named classes and
 * its score passes the threshold; excavation works and sidewalks are never reported as potholes.
 * @returns {Array<{box:{x,y,w,h}, score:number, label:'pothole'}>} best first, at most `max`.
 */
export function decodeDetections(boxes, logits, n, c, m, W, H, max = 5) {
  const col = m.pothole_column, thr = Number.isFinite(m.score_threshold) ? m.score_threshold : 0.5;
  const named = Object.keys(m.logit_classes).map(Number).filter((k) => Number.isInteger(k) && k >= 0 && k < c);
  if (col >= c) return [];
  const found = [];
  for (let q = 0; q < n; q++) {
    const p = logits[q * c + col];
    if (named.some((k) => k !== col && logits[q * c + k] > p)) continue;
    const score = sigmoid(p);
    if (!(score >= thr)) continue;
    const [cx, cy, bw, bh] = [boxes[q * 4], boxes[q * 4 + 1], boxes[q * 4 + 2], boxes[q * 4 + 3]];
    const x0 = Math.max(0, (cx - bw / 2) * W), y0 = Math.max(0, (cy - bh / 2) * H);
    const x1 = Math.min(W, (cx + bw / 2) * W), y1 = Math.min(H, (cy + bh / 2) * H);
    if (!(x1 - x0 >= 8 && y1 - y0 >= 8)) continue;
    found.push({ box: { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) }, score, label: 'pothole' });
  }
  found.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const d of found) if (kept.length < max && kept.every((k) => iou(k.box, d.box) < 0.5)) kept.push(d);
  return kept;
}

/** The real VPP classes (VPP v5, CC BY 4.0) and the twin asset type each one reports on. */
export const VPP_CLASSES = {
  pothole: { asset_type: 'pavement', ar: 'حفرة' },
  excavation_barrier: { asset_type: 'excavation_barrier', ar: 'حاجز حفريات (ليس حفرة)' },
  dilapidated_sidewalk: { asset_type: 'sidewalk', ar: 'رصيف متهالك' },
  utility_cover: { asset_type: 'utility_cover', ar: 'غطاء خدمات (ليس حفرة)' },
};

/**
 * All classes at once: each query is labelled with its best class among the manifest's named
 * columns (only VPP classes), kept when that class's score passes the threshold. NMS per class.
 * @returns {Array<{box, score, label, asset_type}>} best first, at most `max` per class.
 */
export function decodeAssets(boxes, logits, n, c, m, W, H, max = 5) {
  const thr = Number.isFinite(m.score_threshold) ? m.score_threshold : 0.5;
  const named = Object.entries(m.logit_classes || {}).map(([k, name]) => [Number(k), name])
    .filter(([k, name]) => Number.isInteger(k) && k >= 0 && k < c && Object.hasOwn(VPP_CLASSES, name));
  if (!named.length) return [];
  const found = [];
  for (let q = 0; q < n; q++) {
    let best = null;
    for (const [k, name] of named) if (!best || logits[q * c + k] > best.v) best = { v: logits[q * c + k], name };
    const score = sigmoid(best.v);
    if (!(score >= thr)) continue;
    const [cx, cy, bw, bh] = [boxes[q * 4], boxes[q * 4 + 1], boxes[q * 4 + 2], boxes[q * 4 + 3]];
    const x0 = Math.max(0, (cx - bw / 2) * W), y0 = Math.max(0, (cy - bh / 2) * H);
    const x1 = Math.min(W, (cx + bw / 2) * W), y1 = Math.min(H, (cy + bh / 2) * H);
    if (!(x1 - x0 >= 8 && y1 - y0 >= 8)) continue;
    found.push({ box: { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) }, score,
      label: best.name, asset_type: VPP_CLASSES[best.name].asset_type });
  }
  found.sort((a, b) => b.score - a.score);
  const kept = [];
  for (const d of found) {
    const same = kept.filter((k) => k.label === d.label);
    if (same.length < max && same.every((k) => iou(k.box, d.box) < 0.5)) kept.push(d);
  }
  return kept;
}

/** Which VPP classes the installed detector can report ([] when no detector is installed). */
export async function detectorClasses() {
  if (!(await hasDetector())) return [];
  const m = await manifest();
  return [...new Set(Object.values(m.logit_classes))].filter((n) => Object.hasOwn(VPP_CLASSES, n));
}

/** RGB planes, stretched to the model input and normalised as in training (manifest mean/std). */
function inputPlanes(src, m) {
  const [h, w] = m.input;
  return planes(src, { x: 0, y: 0, w: src.width, h: src.height }, w, h, m.mean, m.std);
}

/** The canvas's pixels, read once per photo. `cv`: resample like OpenCV (manifest «resample»: «cv2_linear»). */
function source(canvas, cv) {
  if (!cv) return { canvas, width: canvas.width, height: canvas.height };
  const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0);
  return { px: g.getImageData(0, 0, c.width, c.height).data, width: c.width, height: c.height };
}

/** The rectangle r of the source stretched to w x h, normalised (out: optional array to fill at offset). */
function planes(src, r, w, h, mean, std, out = new Float32Array(3 * w * h), off = 0) {
  const n = w * h;
  if (src.px) {
    // OpenCV path: values as float32, (v / 255 - mean) / std, as the Python reference computes them
    const rgb = resizeLinear(src.px, src.width, r, w, h), m = mean.map(Math.fround), s = std.map(Math.fround);
    for (let i = 0; i < n; i++) for (let ch = 0; ch < 3; ch++) out[off + ch * n + i] = Math.fround(Math.fround(Math.fround(rgb[i * 3 + ch] / 255) - m[ch]) / s[ch]);
    return out;
  }
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(src.canvas, r.x, r.y, r.w, r.h, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  for (let i = 0; i < n; i++) for (let ch = 0; ch < 3; ch++) out[off + ch * n + i] = (px[i * 4 + ch] / 255 - mean[ch]) / std[ch];
  return out;
}

/** Source index pairs and 15-bit weights for one axis (OpenCV: (d + 0.5) * ss / ds - 0.5 in float32, edges clamped). */
function linearMap(ss, ds) {
  const sc = ss / ds, i0 = new Int32Array(ds), i1 = new Int32Array(ds), w1 = new Int32Array(ds);
  for (let d = 0; d < ds; d++) {
    const f = Math.fround((d + 0.5) * sc - 0.5);
    let sx = Math.floor(f), fr = f - sx;
    if (sx < 0) { sx = 0; fr = 0; }
    if (sx >= ss - 1) { sx = ss - 1; fr = 0; }
    i0[d] = sx; i1[d] = Math.min(sx + 1, ss - 1); w1[d] = Math.floor(fr * 32768 + 0.5);
  }
  return { i0, i1, w1 };
}

/**
 * cv2.resize(..., INTER_LINEAR) of the rectangle r of RGBA pixels (row stride `stride` pixels) to w x h, as RGB bytes:
 * the arithmetic of the OpenCV 5.1 build the E5 reference ran on (horizontal pass rounded to 8 bits, then vertical).
 * Bit-identical to it at 512 x 512 on all 192 parity views; at 224 x 224 about 5 values in 10,000 differ by 1
 * (rounding ties). ES-rased docs/detector/E5_PARITY.md.
 */
export function resizeLinear(px, stride, r, w, h) {
  const X = linearMap(r.w, w), Y = linearMap(r.h, h), HALF = 16384, hz = new Uint8Array(r.h * w * 3), out = new Uint8Array(w * h * 3);
  for (let y = 0; y < r.h; y++) {
    const row = ((r.y + y) * stride + r.x) * 4;
    for (let d = 0; d < w; d++) {
      const a = row + X.i0[d] * 4, b = row + X.i1[d] * 4, k1 = X.w1[d], k0 = 32768 - k1, o = (y * w + d) * 3;
      for (let ch = 0; ch < 3; ch++) hz[o + ch] = (px[a + ch] * k0 + px[b + ch] * k1 + HALF) >> 15;
    }
  }
  const rowLen = w * 3;
  for (let d = 0; d < h; d++) {
    const a = Y.i0[d] * rowLen, b = Y.i1[d] * rowLen, k1 = Y.w1[d], k0 = 32768 - k1, o = d * rowLen;
    for (let i = 0; i < rowLen; i++) out[o + i] = (hz[a + i] * k0 + hz[b + i] * k1 + HALF) >> 15;
  }
  return out;
}

const heads = new Map();   // file URL -> Promise<head>
/** A pinned logistic head: fetched once, SHA-256 checked against the manifest, 768 finite weights. */
function loadHead(dir, h) {
  const url = new URL(`../models/${dir}/${h.file}`, import.meta.url).href;
  if (!heads.has(url)) {
    const p = (async () => {
      const r = await fetch(url, { cache: 'no-cache' });
      if (!r.ok) throw new Error(`head ${h.file}: ${r.status}`);
      const buf = await r.arrayBuffer();
      const hex = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
      if (hex !== h.sha256) throw new Error(`head ${h.file}: SHA-256 mismatch`);
      const j = JSON.parse(new TextDecoder().decode(buf));
      if (!Array.isArray(j.coef) || j.coef.length !== 768 || !j.coef.every(Number.isFinite) || !Number.isFinite(j.intercept)) throw new Error(`head ${h.file}: invalid`);
      return { coef: j.coef, intercept: j.intercept };
    })();
    heads.set(url, p); p.catch(() => heads.delete(url));
  }
  return heads.get(url);
}

/** The E5 post-processing on the canvas the detector saw (js/detector-post.js; feature-model calls run here). */
async function postLogits(src, m, boxes, logits, n, c, runRawModel) {
  const P = m.post, F = P.feature_model, S = F.size, plane = 3 * S * S;
  const [hv, hp] = await Promise.all([loadHead(CONFIG.DETECTOR_MODEL_DIR, P.verifier), loadHead(CONFIG.DETECTOR_MODEL_DIR, P.photo)]);
  const feats = async (rects) => {
    const data = new Float32Array(rects.length * plane);
    rects.forEach((r, i) => planes(src, r, S, S, F.mean, F.std, data, i * plane));
    const o = (await runRawModel(F.dir, { [F.input_name]: { data, dims: [rects.length, 3, S, S] } })).outputs[F.output];
    if (!o || o.dims.length !== 2 || o.dims[0] !== rects.length || o.dims[1] !== 768) throw new Error('feature model output');
    return rects.map((_, i) => o.data.subarray(i * 768, (i + 1) * 768));
  };
  const verify = async (qs) => {
    const rects = qs.map((q) => cropRect(boxes, q, src.width, src.height, P.params.grow));
    const ok = rects.filter(Boolean), f = ok.length ? await feats(ok) : [];
    let j = 0;
    return rects.map((r) => (r ? head(hv, f[j++]) : 1));
  };
  const photoProb = async () => head(hp, (await feats([{ x: 0, y: 0, w: src.width, h: src.height }]))[0]);
  return postProcess(boxes, logits, n, c, P.params, verify, photoProb);
}

/**
 * Find potholes in a working canvas.
 * @returns {Promise<Array<{box:{x,y,w,h}, score:number, label:string}>>} best first; [] when no
 *   detector is installed or anything fails (the user then draws the box).
 */
export async function detectPotholes(canvas) {
  return run(canvas, decodeDetections);
}

/**
 * Every real VPP class the detector knows (pothole, excavation barrier, dilapidated sidewalk).
 * @returns {Promise<Array<{box, score, label, asset_type}>>} [] when no detector is installed.
 */
export async function detectAssets(canvas) {
  return run(canvas, decodeAssets);
}

async function run(canvas, decode) {
  try {
    if (!(await hasDetector())) return [];
    const m = await manifest();
    const { runRawModel } = await import('./model-runtime.js');
    const [h, w] = m.input;
    const src = source(canvas, m.resample === 'cv2_linear');
    const r = await runRawModel(CONFIG.DETECTOR_MODEL_DIR, { [m.input_name]: { data: inputPlanes(src, m), dims: [1, 3, h, w] } });
    const b = r.outputs[m.output_boxes], l = r.outputs[m.output_logits];
    if (!b || !l || b.dims.length !== 3 || b.dims[2] !== 4 || l.dims.length !== 3 || l.dims[1] !== b.dims[1]) return [];
    const logits = m.post ? await postLogits(src, m, b.data, l.data, b.dims[1], l.dims[2], runRawModel) : l.data;
    return decode(b.data, logits, b.dims[1], l.dims[2], m, canvas.width, canvas.height);
  } catch (e) {
    console.warn('detector unavailable; manual box', e);
    return [];
  }
}
