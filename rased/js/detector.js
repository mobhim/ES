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
import { CONFIG } from './config.js';
import { MODEL_FILES } from './model-files.js';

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
    && m.logit_classes && typeof m.logit_classes === 'object' && m.logit_classes[String(m.pothole_column)] === 'pothole';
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
  return !!m && Object.hasOwn(MODEL_FILES, `models/${CONFIG.DETECTOR_MODEL_DIR}/onnx/model.onnx`);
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
function inputPlanes(canvas, m) {
  const [h, w] = m.input;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, n = w * h, out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) for (let ch = 0; ch < 3; ch++) out[ch * n + i] = (px[i * 4 + ch] / 255 - m.mean[ch]) / m.std[ch];
  return out;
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
    const r = await runRawModel(CONFIG.DETECTOR_MODEL_DIR, { [m.input_name]: { data: inputPlanes(canvas, m), dims: [1, 3, h, w] } });
    const b = r.outputs[m.output_boxes], l = r.outputs[m.output_logits];
    if (!b || !l || b.dims.length !== 3 || b.dims[2] !== 4 || l.dims.length !== 3 || l.dims[1] !== b.dims[1]) return [];
    return decode(b.data, l.data, b.dims[1], l.dims[2], m, canvas.width, canvas.height);
  } catch (e) {
    console.warn('detector unavailable; manual box', e);
    return [];
  }
}
