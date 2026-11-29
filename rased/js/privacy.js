// Face and licence-plate blur on the device, before any photo copy leaves it or is exported.
//
// Models (self-hosted, see models/*/NOTICE.md):
//   yunet-face  YuNet 2023mar, MIT, 0.23 MB, input 1×3×640×640 BGR 0..255, anchor-free outputs
//               cls_/obj_/bbox_/kps_{8,16,32};
//   lpd-yunet   LPD-YuNet 2023mar, Apache-2.0, 4.1 MB, input 1×3×240×320 BGR 0..255, outputs
//               loc/conf/iou on prior boxes. Trained on Chinese plates: recall on Saudi plates
//               is not measured yet, so the user is told and can blur by hand.
// Decoding follows OpenCV's face_detect.cpp and OpenCV Zoo's lpd_yunet.py. Thresholds are set
// low on purpose: a false blur costs a patch of road, a missed face costs privacy.
// The analysis always uses the original pixels; only exported/uploaded copies are blurred.

export const FACE = { id: 'yunet-face', size: 640, strides: [8, 16, 32], threshold: 0.5 };
export const PLATE = {
  id: 'lpd-yunet', w: 320, h: 240, threshold: 0.5,
  minSizes: [[10, 16, 24], [32, 48], [64, 96], [128, 192, 256]], steps: [8, 16, 32, 64], variance: [0.1, 0.2],
};
const NMS_IOU = 0.3;

const clamp01 = (v) => Math.max(0, Math.min(1, v));

export function boxIou(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / (a.w * a.h + b.w * b.h - i || 1);
}

export function nms(dets, iouThr = NMS_IOU) {
  const out = [];
  for (const d of [...dets].sort((a, b) => b.score - a.score)) {
    if (out.every((o) => boxIou(o, d) < iouThr)) out.push(d);
  }
  return out;
}

/** YuNet face outputs → boxes in model-input pixels (640×640). */
export function decodeFaces(outputs, size = FACE.size, thr = FACE.threshold) {
  const dets = [];
  for (const s of FACE.strides) {
    const cls = outputs[`cls_${s}`]?.data, obj = outputs[`obj_${s}`]?.data, bbox = outputs[`bbox_${s}`]?.data;
    if (!cls || !obj || !bbox) continue;
    const cols = Math.floor(size / s);
    for (let i = 0; i < cls.length; i++) {
      const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]));
      if (score < thr) continue;
      const r = Math.floor(i / cols), c = i % cols;
      const cx = (c + bbox[i * 4]) * s, cy = (r + bbox[i * 4 + 1]) * s;
      const w = Math.exp(bbox[i * 4 + 2]) * s, h = Math.exp(bbox[i * 4 + 3]) * s;
      dets.push({ x: cx - w / 2, y: cy - h / 2, w, h, score, kind: 'face' });
    }
  }
  return nms(dets);
}

let priorCache = null;
/** LPD-YuNet prior boxes (normalised cx, cy, sx, sy), as lpd_yunet.py _priorGen. */
export function platePriors(w = PLATE.w, h = PLATE.h) {
  if (priorCache && priorCache.w === w && priorCache.h === h) return priorCache.p;
  const f2 = [Math.floor(Math.floor((h + 1) / 2) / 2), Math.floor(Math.floor((w + 1) / 2) / 2)];
  const f3 = [Math.floor(f2[0] / 2), Math.floor(f2[1] / 2)];
  const f4 = [Math.floor(f3[0] / 2), Math.floor(f3[1] / 2)];
  const f5 = [Math.floor(f4[0] / 2), Math.floor(f4[1] / 2)];
  const f6 = [Math.floor(f5[0] / 2), Math.floor(f5[1] / 2)];
  const maps = [f3, f4, f5, f6], p = [];
  maps.forEach((f, k) => {
    for (let i = 0; i < f[0]; i++) for (let j = 0; j < f[1]; j++) for (const m of PLATE.minSizes[k]) {
      p.push([(j + 0.5) * PLATE.steps[k] / w, (i + 0.5) * PLATE.steps[k] / h, m / w, m / h]);
    }
  });
  priorCache = { w, h, p };
  return p;
}

/** LPD-YuNet outputs → axis-aligned boxes around the 4 decoded corners, model pixels. */
export function decodePlates(outputs, w = PLATE.w, h = PLATE.h, thr = PLATE.threshold) {
  const loc = outputs.loc?.data, conf = outputs.conf?.data, iou = outputs.iou?.data;
  if (!loc || !conf || !iou) return [];
  const pri = plates(w, h);
  const n = Math.min(pri.length, iou.length), v = PLATE.variance[0], dets = [];
  for (let i = 0; i < n; i++) {
    const score = Math.sqrt(Math.max(0, conf[i * 2 + 1]) * clamp01(iou[i]));
    if (score < thr) continue;
    const [cx, cy, sx, sy] = pri[i];
    const xs = [], ys = [];
    for (const o of [4, 6, 10, 12]) {
      xs.push((cx + loc[i * 14 + o] * v * sx) * w);
      ys.push((cy + loc[i * 14 + o + 1] * v * sy) * h);
    }
    const x0 = Math.min(...xs), y0 = Math.min(...ys);
    dets.push({ x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0, score, kind: 'plate' });
  }
  return nms(dets);
}
const plates = platePriors;

// ---------------------------------------------------------------- browser part
function bgrPlanes(canvas, w, h, { letterbox = false } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  let k = { x: w / canvas.width, y: h / canvas.height };
  if (letterbox) {
    const s = Math.min(w / canvas.width, h / canvas.height);
    k = { x: s, y: s };
    g.drawImage(canvas, 0, 0, canvas.width * s, canvas.height * s);
  } else {
    g.drawImage(canvas, 0, 0, w, h);
  }
  const px = g.getImageData(0, 0, w, h).data, n = w * h, out = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { out[i] = px[i * 4 + 2]; out[n + i] = px[i * 4 + 1]; out[2 * n + i] = px[i * 4]; }
  return { data: out, k };
}

function tilesOf(W, H) {
  // Plates are small: besides the whole frame, look at four overlapping quarters.
  const tw = Math.round(W * 0.6), th = Math.round(H * 0.6);
  return [{ x: 0, y: 0, w: W, h: H }, { x: 0, y: 0, w: tw, h: th }, { x: W - tw, y: 0, w: tw, h: th },
    { x: 0, y: H - th, w: tw, h: th }, { x: W - tw, y: H - th, w: tw, h: th }];
}

function sub(canvas, t) {
  if (t.x === 0 && t.y === 0 && t.w === canvas.width && t.h === canvas.height) return canvas;
  const c = document.createElement('canvas'); c.width = t.w; c.height = t.h;
  c.getContext('2d').drawImage(canvas, t.x, t.y, t.w, t.h, 0, 0, t.w, t.h);
  return c;
}

/**
 * Find faces and plates in a canvas. Resolves to {faces, plates, ms, ok}; never rejects
 * (ok=false when the models could not run, and the caller must say so).
 */
export async function findSensitive(canvas) {
  const t0 = performance.now();
  try {
    const { runRawModel } = await import('./fast-depth.js');
    const f = bgrPlanes(canvas, FACE.size, FACE.size, { letterbox: true });
    const fo = await runRawModel(FACE.id, { input: { data: f.data, dims: [1, 3, FACE.size, FACE.size] } });
    const faces = decodeFaces(fo.outputs).map((d) => ({ ...d, x: d.x / f.k.x, y: d.y / f.k.y, w: d.w / f.k.x, h: d.h / f.k.y }));
    let plates = [];
    for (const t of tilesOf(canvas.width, canvas.height)) {
      const p = bgrPlanes(sub(canvas, t), PLATE.w, PLATE.h);
      const po = await runRawModel(PLATE.id, { input: { data: p.data, dims: [1, 3, PLATE.h, PLATE.w] } });
      plates.push(...decodePlates(po.outputs).map((d) => ({ ...d, x: t.x + d.x / p.k.x, y: t.y + d.y / p.k.y, w: d.w / p.k.x, h: d.h / p.k.y })));
    }
    plates = nms(plates);
    return { faces, plates, ms: performance.now() - t0, ok: true };
  } catch (e) {
    console.warn('privacy detection failed', e);
    return { faces: [], plates: [], ms: performance.now() - t0, ok: false };
  }
}

/** A copy of the canvas with each region pixelated (coarse blocks; reliable on every browser). */
export function blurRegions(canvas, regions, pad = 0.2) {
  const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
  const g = c.getContext('2d');
  g.drawImage(canvas, 0, 0);
  for (const r of regions) {
    const px = r.w * pad, py = r.h * pad;
    const x = Math.max(0, Math.floor(r.x - px)), y = Math.max(0, Math.floor(r.y - py));
    const w = Math.min(c.width - x, Math.ceil(r.w + 2 * px)), h = Math.min(c.height - y, Math.ceil(r.h + 2 * py));
    if (w < 2 || h < 2) continue;
    const bw = Math.max(1, Math.round(w / 10)), bh = Math.max(1, Math.round(h / 10));
    const t = document.createElement('canvas'); t.width = bw; t.height = bh;
    const tg = t.getContext('2d'); tg.imageSmoothingEnabled = true; tg.drawImage(c, x, y, w, h, 0, 0, bw, bh);
    g.imageSmoothingEnabled = false; g.drawImage(t, 0, 0, bw, bh, x, y, w, h); g.imageSmoothingEnabled = true;
  }
  return c;
}

/** Downscaled copy (long side `long`) as base64 JPEG, regions already blurred on the full image. */
export async function jpegCopy(canvas, long = 768, quality = 0.85) {
  const k = Math.min(1, long / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas'); c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', quality));
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode.apply(null, buf.subarray(i, i + 8192));
  return btoa(s);
}
