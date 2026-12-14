// E5 post-processing of the v14 pothole detector (ES-rased docs/falsification_register.md, Entry 2, amendment 5 G).
// The confirmed and test-scored detector is «E4 + this post-processing at threshold 0.300», never E4 alone. This module is
// pure (no DOM, no runtime): js/detector.js injects the two feature-model calls. It mirrors the Python reference
// (sahood-provenance v14/scripts/e5_pipeline.py post(), SHA-256 c399c514…, params params_e4_fallback.json), checked
// case by case in ES-rased docs/detector/E5_PARITY.md.
//
// Per photo, on the detector's raw outputs (boxes cxcywh 0..1, logits [n, c]; s = sigmoid of column 0, pothole):
//  1. candidates: queries with s >= smin, highest first; the first k are verified, every other query's pothole logit
//     becomes -30 (suppressed);
//  2. the k crops go through the feature model and the crop head: v (a crop under 2 px gets v = 1);
//  3. cover veto: a candidate overlapping (IoU >= veto) a query whose best class among columns 0-3 is utility_cover
//     (column 3) with sigmoid >= smin is suppressed;
//  4. de-duplication: candidates in descending s; one overlapping a kept one at IoU >= nms is suppressed;
//  5. one whole-photo call: p from the photo head (only needed when a candidate is kept);
//  6. the kept candidate with the highest s^(1-ra) * v^ra gets f = s^(1-beta) * p^beta; every other kept one f = g2 * s;
//     its pothole logit becomes logit(f). Columns 1.. are untouched; decodeDetections then runs as for any detector.

const sig = (x) => 1 / (1 + Math.exp(-x));
const logit = (p) => { const q = Math.min(1 - 1e-6, Math.max(1e-6, p)); return Math.log(q / (1 - q)); };
const xyxy = (b, q) => [b[q * 4] - b[q * 4 + 2] / 2, b[q * 4 + 1] - b[q * 4 + 3] / 2, b[q * 4] + b[q * 4 + 2] / 2, b[q * 4 + 1] + b[q * 4 + 3] / 2];

/** IoU of two [x0, y0, x1, y1] boxes (any common scale). */
export function iouXYXY(p, q) {
  const iw = Math.max(0, Math.min(p[2], q[2]) - Math.max(p[0], q[0])), ih = Math.max(0, Math.min(p[3], q[3]) - Math.max(p[1], q[1]));
  const i = iw * ih, u = (p[2] - p[0]) * (p[3] - p[1]) + (q[2] - q[0]) * (q[3] - q[1]) - i;
  return u > 0 ? i / u : 0;
}

/** A logistic head ({coef: number[768], intercept}) on one feature vector. */
export function head(h, feat) {
  let a = h.intercept;
  for (let i = 0; i < h.coef.length; i++) a += feat[i] * h.coef[i];
  return sig(a);
}

/** The parameters the manifest must give, all finite. */
export function validPostParams(P) {
  return !!P && ['smin', 'k', 'veto', 'nms', 'beta', 'g2', 'ra', 'grow'].every((k) => Number.isFinite(P[k]))
    && Number.isInteger(P.k) && P.k >= 1 && P.k <= 8 && P.smin > 0 && P.smin < 1;
}

/**
 * The crop of one candidate, in pixels of a W x H image: the box grown by `grow` of its size on each side, floored /
 * ceiled and clipped, as e5_int8_feats.py prep(). null when under 2 px (the reference then uses v = 1).
 */
export function cropRect(boxes, q, W, H, grow) {
  // float32 steps, as the reference computes the pixel box (numpy float32 scalars: (cx - bw / 2) * W), then doubles
  const f = Math.fround, [cx, cy, bw, bh] = [0, 1, 2, 3].map((j) => f(boxes[q * 4 + j]));
  const x0 = f(f(cx - f(bw / 2)) * W), y0 = f(f(cy - f(bh / 2)) * H), x1 = f(f(cx + f(bw / 2)) * W), y1 = f(f(cy + f(bh / 2)) * H);
  const w = x1 - x0, h = y1 - y0;
  const a = Math.trunc(Math.max(0, Math.floor(x0 - grow * w))), b = Math.trunc(Math.max(0, Math.floor(y0 - grow * h)));
  const c = Math.trunc(Math.min(W, Math.ceil(x1 + grow * w))), d = Math.trunc(Math.min(H, Math.ceil(y1 + grow * h)));
  return c - a < 2 || d - b < 2 ? null : { x: a, y: b, w: c - a, h: d - b };
}

/**
 * Post-process one photo's raw outputs. boxes: [n*4]; logits: [n*c] (not changed: a copy is returned).
 * verify(qs) -> Promise<number[]> (v per query, 1 for a crop under 2 px); photoProb() -> Promise<number>.
 * @returns {Promise<Float32Array>} the logits with column 0 rewritten.
 */
export async function postProcess(boxes, logits, n, c, P, verify, photoProb) {
  const L = Float32Array.from(logits);
  const s = new Float64Array(n);
  for (let q = 0; q < n; q++) s[q] = sig(L[q * c]);
  const best = (q) => { let k = 0; for (let j = 1; j < Math.min(4, c); j++) if (L[q * c + j] > L[q * c + k]) k = j; return k; };
  const cand = [];
  for (let q = 0; q < n; q++) if (s[q] >= P.smin) cand.push(q);
  cand.sort((a, b) => s[b] - s[a]);
  const covers = [];
  if (c > 3) for (let q = 0; q < n; q++) if (best(q) === 3 && sig(L[q * c + 3]) >= P.smin) covers.push(xyxy(boxes, q));
  const top = cand.slice(0, P.k);
  const vs = top.length ? await verify(top) : [];
  const v = new Map(top.map((q, i) => [q, Number.isFinite(vs[i]) ? vs[i] : 1]));
  const fused = new Map(cand.map((q) => [q, top.includes(q) ? s[q] : null]));
  const kept = [];
  for (const q of top) {
    const bq = xyxy(boxes, q);
    if (covers.some((cv) => iouXYXY(bq, cv) >= P.veto) || kept.some((j) => iouXYXY(bq, xyxy(boxes, j)) >= P.nms)) { fused.set(q, null); continue; }
    kept.push(q);
  }
  if (kept.length) {
    const p = await photoProb();
    const r = (q) => s[q] ** (1 - P.ra) * v.get(q) ** P.ra;
    let t = kept[0];
    for (const q of kept) if (r(q) > r(t)) t = q;
    for (const q of kept) fused.set(q, q === t ? fused.get(q) ** (1 - P.beta) * p ** P.beta : fused.get(q) * P.g2);
  }
  for (const [q, f] of fused) L[q * c] = f === null ? -30 : logit(f);
  return L;
}
