// Automatic pothole proposal from a whole-photo relative depth map plus photo cues.
// Pure functions (run under node --test). The fine-tuned RF-DETR-Seg (detector.js) keeps
// priority when installed; this is the fallback that needs no extra model.
//
// Method:
//   1. robust quadratic road surface over the lower part of the frame (outliers rejected);
//   2. relative depression r = (surface − disparity) / surface, lightly smoothed;
//   3. threshold at max(3σ_road, 0.35·p99) and label connected regions;
//   4. score each region by depression contrast × size, edge support (photo gradient on its
//      boundary), darker-than-surround, compactness; penalise touching the border, covering
//      too much of the frame, or sitting near the top (far away / horizon).
// The best region's box, grown by 12 %, pre-fills the box. The user adjusts it.
import { robustPlane, percentile } from './geometry.js';

function boxBlur(src, w, h, r) {
  if (r < 1) return src;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), n = 2 * r + 1;
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += src[y * w + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) {
      tmp[y * w + x] = s / n;
      s += src[y * w + Math.min(w - 1, x + r + 1)] - src[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = s / n;
      s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x];
    }
  }
  return out;
}

function gradient(gray, w, h) {
  const g = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = gray[i - w + 1] + 2 * gray[i + 1] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - 1] - gray[i + w - 1];
    const gy = gray[i + w - 1] + 2 * gray[i + w] + gray[i + w + 1] - gray[i - w - 1] - 2 * gray[i - w] - gray[i - w + 1];
    g[i] = Math.hypot(gx, gy);
  }
  return g;
}

function components(bin, w, h) {
  const label = new Int32Array(w * h), comps = [];
  for (let p = 0; p < w * h; p++) {
    if (!bin[p] || label[p]) continue;
    const id = comps.length + 1, st = [p];
    label[p] = id;
    const c = { id, n: 0, x0: w, y0: h, x1: 0, y1: 0, pix: [] };
    while (st.length) {
      const q = st.pop(), x = q % w, y = (q - x) / w;
      c.n++; c.pix.push(q);
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (x > 0 && bin[q - 1] && !label[q - 1]) { label[q - 1] = id; st.push(q - 1); }
      if (x < w - 1 && bin[q + 1] && !label[q + 1]) { label[q + 1] = id; st.push(q + 1); }
      if (y > 0 && bin[q - w] && !label[q - w]) { label[q - w] = id; st.push(q - w); }
      if (y < h - 1 && bin[q + w] && !label[q + w]) { label[q + w] = id; st.push(q + w); }
    }
    comps.push(c);
  }
  return { label, comps };
}

/**
 * @param {object} o
 * @param {Float32Array} o.depth relative inverse depth (W×H), larger = closer
 * @param {number} o.W
 * @param {number} o.H
 * @param {Float32Array|Uint8ClampedArray} [o.gray] luminance 0..255 at the same size (optional)
 * @returns {{box:{x,y,w,h}, score:number, candidates:Array}|null} box in depth-map pixels
 */
export function proposeBox({ depth, W, H, gray = null }) {
  // 1. Road surface from the lower 80 % of the frame.
  const yTop = Math.floor(0.2 * H);
  const stride = Math.max(1, Math.round(Math.sqrt((W * (H - yTop)) / 6000)));
  const xs = [], ys = [], zs = [];
  for (let y = yTop; y < H; y += stride) for (let x = 0; x < W; x += stride) { xs.push(x); ys.push(y); zs.push(depth[y * W + x]); }
  if (xs.length < 60) return null;
  const surf = robustPlane(xs, ys, zs, 4, { quadratic: true, ox: W / 2, oy: H / 2, s: Math.max(W, H) / 2 });

  // 2. Relative depression, smoothed.
  let rel = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const P = surf.at(x, y);
    rel[y * W + x] = P > 1e-6 ? (P - depth[y * W + x]) / P : 0;
  }
  rel = boxBlur(rel, W, H, Math.max(1, Math.round(W / 120)));
  const sample = [];
  for (let i = 0; i < xs.length; i++) sample.push(rel[ys[i] * W + xs[i]]);
  const med = percentile(sample, 0.5);
  const sigma = 1.4826 * percentile(sample.map((v) => Math.abs(v - med)), 0.5) || 1e-6;
  const p99 = percentile(sample, 0.99);
  const thr = Math.max(3 * sigma, 0.35 * p99);

  // 3. Regions.
  const bin = new Uint8Array(W * H);
  const mx = Math.round(0.01 * W), my = Math.round(0.01 * H);
  for (let y = Math.max(my, Math.floor(0.12 * H)); y < H - my; y++) for (let x = mx; x < W - mx; x++) {
    if (rel[y * W + x] > thr) bin[y * W + x] = 1;
  }
  const { label, comps } = components(bin, W, H);
  const minArea = 0.002 * W * H;
  const grad = gray ? gradient(gray, W, H) : null;
  const gMed = grad ? (percentile(Array.from(grad.filter((_, i) => i % 7 === 0)), 0.5) || 1) : 1;

  // 4. Score.
  const cands = [];
  for (const c of comps) {
    if (c.n < minArea) continue;
    let sum = 0;
    for (const p of c.pix) sum += rel[p];
    const mean = sum / c.n;
    const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
    const share = c.n / (W * H), fill = c.n / (bw * bh);
    const border = c.x0 <= mx + 1 || c.y0 <= my + 1 || c.x1 >= W - mx - 2 || c.y1 >= H - my - 2;
    let edge = 1, dark = 0;
    if (grad) {
      let es = 0, en = 0;
      for (const p of c.pix) {
        const x = p % W;
        const onEdge = x === 0 || x === W - 1 || label[p - 1] !== c.id || label[p + 1] !== c.id || label[p - W] !== c.id || label[p + W] !== c.id;
        if (onEdge) { es += grad[p] || 0; en++; }
      }
      edge = en ? es / en / gMed : 1;
      let gin = 0;
      for (const p of c.pix) gin += gray[p];
      gin /= c.n;
      const pad = Math.round(0.25 * Math.max(bw, bh));
      let gr = 0, nr = 0;
      for (let y = Math.max(0, c.y0 - pad); y <= Math.min(H - 1, c.y1 + pad); y += 2) for (let x = Math.max(0, c.x0 - pad); x <= Math.min(W - 1, c.x1 + pad); x += 2) {
        if (label[y * W + x] === c.id) continue;
        gr += gray[y * W + x]; nr++;
      }
      dark = nr ? (gr / nr - gin) / Math.max(20, gr / nr) : 0;
    }
    const cy = (c.y0 + c.y1) / 2 / H;
    let score = (mean / sigma) * Math.sqrt(share * 100);
    score *= 0.6 + 0.4 * Math.min(1, edge / 2);
    score *= 1 + Math.max(-0.3, Math.min(0.5, dark));
    score *= 0.5 + 0.5 * fill;
    if (border) score *= 0.5;
    if (share > 0.35) score *= 0.3;
    if (cy < 0.3) score *= 0.6;
    cands.push({ x: c.x0, y: c.y0, w: bw, h: bh, score, mean, share, edge, dark, fill, border });
  }
  if (!cands.length) return null;
  cands.sort((a, b) => b.score - a.score);
  const b = cands[0];
  const gx = Math.round(0.12 * b.w), gy = Math.round(0.12 * b.h);
  const x0 = Math.max(0, b.x - gx), y0 = Math.max(0, b.y - gy);
  const x1 = Math.min(W, b.x + b.w + gx), y1 = Math.min(H, b.y + b.h + gy);
  return {
    box: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 },
    // 0..1, a ranking signal only (not a calibrated probability).
    score: 1 - Math.exp(-b.score / 6),
    candidates: cands.slice(0, 3),
    sigma, threshold: thr,
  };
}

export function iou(a, b) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return i / (a.w * a.h + b.w * b.h - i || 1);
}
