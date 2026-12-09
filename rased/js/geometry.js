// Geometric measurement of one pothole from a relative depth map.
// Pure functions with no DOM access, so they run in the browser and under `node --test`.
//
// Input depth is a relative inverse depth (disparity): larger values are closer to the camera. No depth model ships
// with Rased (removed in the licence fix, 2026-12-09), so a photo never reaches this code; its reference-scale helpers are still used.
// It has no metric scale. The method:
//   1. fit the road surface as a plane d = a*x + b*y + c to the ring around the
//      marked box, rejecting outliers;
//   2. relative depression r = (plane - d) / plane, positive below the surface;
//   3. pothole mask = connected depression inside the box;
//   4. metric scale only from a reference length the user marks (cm per pixel), with
//      camera distance Z = focal_px * cm_per_px, so depth_cm = Z * r.
// Step 4 assumes the model's disparity has no offset and a near-perpendicular view.
// Every number produced here is therefore an estimate («تقديري»).

/** Default focal length as a fraction of the image's long side: a 26 mm-equivalent phone lens. */
export const DEFAULT_FOCAL_FRACTION = 26 / 36;

export function percentile(values, p) {
  if (!values.length) return NaN;
  const a = Float64Array.from(values).sort();
  const i = Math.min(a.length - 1, Math.max(0, Math.round(p * (a.length - 1))));
  return a[i];
}

function median(values) { return percentile(values, 0.5); }

function mad(values) {
  const m = median(values);
  return median(values.map((v) => Math.abs(v - m)));
}

/** Least-squares plane z = a*x + b*y + c over point arrays. */
export function fitPlane(xs, ys, zs) {
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0, sxz = 0, syz = 0, sz = 0;
  const n = xs.length;
  for (let i = 0; i < n; i++) {
    const x = xs[i], y = ys[i], z = zs[i];
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y;
    sxz += x * z; syz += y * z; sz += z;
  }
  // Solve [[sxx,sxy,sx],[sxy,syy,sy],[sx,sy,n]] * [a,b,c] = [sxz,syz,sz] by Cramer's rule.
  const det = (m) => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6]);
  const M = [sxx, sxy, sx, sxy, syy, sy, sx, sy, n];
  const D = det(M);
  if (Math.abs(D) < 1e-12) return { a: 0, b: 0, c: n ? sz / n : 0 };
  const Ma = [sxz, sxy, sx, syz, syy, sy, sz, sy, n];
  const Mb = [sxx, sxz, sx, sxy, syz, sy, sx, sz, n];
  const Mc = [sxx, sxy, sxz, sxy, syy, syz, sx, sy, sz];
  return { a: det(Ma) / D, b: det(Mb) / D, c: det(Mc) / D };
}

/** Solve a small dense linear system by Gaussian elimination with partial pivoting. */
function solve(A, b) {
  const n = b.length, M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/**
 * Least-squares road surface z = c0 + c1 u + c2 v [+ c3 u² + c4 uv + c5 v²], in coordinates
 * normalised around (ox, oy) by scale s for numerical stability. The quadratic terms absorb
 * the smooth non-linearity of a relative depth model; a true plane is still fitted exactly.
 */
export function fitSurface(xs, ys, zs, { quadratic = true, ox = 0, oy = 0, s = 1 } = {}) {
  const terms = (x, y) => {
    const u = (x - ox) / s, v = (y - oy) / s;
    return quadratic ? [1, u, v, u * u, u * v, v * v] : [1, u, v];
  };
  const n = quadratic ? 6 : 3;
  const A = Array.from({ length: n }, () => new Array(n).fill(0)), b = new Array(n).fill(0);
  for (let i = 0; i < xs.length; i++) {
    const t = terms(xs[i], ys[i]);
    for (let r = 0; r < n; r++) { b[r] += t[r] * zs[i]; for (let c = 0; c < n; c++) A[r][c] += t[r] * t[c]; }
  }
  let coef = xs.length >= n * 4 ? solve(A, b) : null;
  if (!coef && quadratic) return fitSurface(xs, ys, zs, { quadratic: false, ox, oy, s });
  if (!coef) coef = [zs.length ? zs.reduce((a, v) => a + v, 0) / zs.length : 0, 0, 0];
  const at = (x, y) => terms(x, y).reduce((acc, t, i) => acc + t * coef[i], 0);
  return { coef, quadratic: coef.length === 6, at };
}

/** Road-surface fit with iterative outlier rejection (a light RANSAC substitute). */
export function robustPlane(xs, ys, zs, iterations = 3, opts = {}) {
  let idx = xs.map((_, i) => i);
  let surf = fitSurface(xs, ys, zs, opts);
  for (let it = 0; it < iterations; it++) {
    const res = idx.map((i) => zs[i] - surf.at(xs[i], ys[i]));
    const sd = 1.4826 * mad(res) || 1e-9;
    const keep = idx.filter((_, k) => Math.abs(res[k]) <= 2.5 * sd);
    if (keep.length < 24 || keep.length === idx.length) break;
    idx = keep;
    surf = fitSurface(idx.map((i) => xs[i]), idx.map((i) => ys[i]), idx.map((i) => zs[i]), opts);
  }
  const res = idx.map((i) => zs[i] - surf.at(xs[i], ys[i]));
  return { ...surf, inliers: idx.length, total: xs.length, sigma: 1.4826 * mad(res) };
}

/** Convex hull (monotone chain) of [x, y] points. */
export function convexHull(points) {
  const p = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [];
  for (const q of p) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  const upper = [];
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  upper.pop(); lower.pop();
  return lower.concat(upper);
}

/** Minimum-area enclosing rectangle via hull edges. Returns side lengths and the long-axis unit vector. */
export function minAreaRect(points) {
  const hull = convexHull(points);
  if (hull.length < 3) return { length: 0, width: 0, axis: [1, 0], angle: 0 };
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len === 0) continue;
    const ux = (b[0] - a[0]) / len, uy = (b[1] - a[1]) / len;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const q of hull) {
      const u = q[0] * ux + q[1] * uy, v = -q[0] * uy + q[1] * ux;
      if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    const w = maxU - minU, h = maxV - minV, area = w * h;
    if (!best || area < best.area) best = { area, w, h, ux, uy };
  }
  const longIsU = best.w >= best.h;
  const axis = longIsU ? [best.ux, best.uy] : [-best.uy, best.ux];
  // One pixel is added to each side: mask extents are counted in whole pixels.
  return {
    length: Math.max(best.w, best.h) + 1,
    width: Math.min(best.w, best.h) + 1,
    axis,
    angle: Math.atan2(axis[1], axis[0]),
  };
}

function largestComponent(bin, w, h) {
  const label = new Int32Array(w * h);
  let best = -1, bestSize = 0, next = 1;
  for (let p = 0; p < w * h; p++) {
    if (!bin[p] || label[p]) continue;
    const id = next++; let size = 0; const st = [p]; label[p] = id;
    while (st.length) {
      const q = st.pop(); size++;
      const x = q % w;
      if (x > 0 && bin[q - 1] && !label[q - 1]) { label[q - 1] = id; st.push(q - 1); }
      if (x < w - 1 && bin[q + 1] && !label[q + 1]) { label[q + 1] = id; st.push(q + 1); }
      if (q >= w && bin[q - w] && !label[q - w]) { label[q - w] = id; st.push(q - w); }
      if (q < w * (h - 1) && bin[q + w] && !label[q + w]) { label[q + w] = id; st.push(q + w); }
    }
    if (size > bestSize) { bestSize = size; best = id; }
  }
  const out = new Uint8Array(w * h);
  if (best > 0) for (let p = 0; p < w * h; p++) out[p] = label[p] === best ? 1 : 0;
  return out;
}

function fillHoles(mask, w, h) {
  const outside = new Uint8Array(w * h); const st = [];
  const push = (p) => { if (!mask[p] && !outside[p]) { outside[p] = 1; st.push(p); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (st.length) {
    const q = st.pop(), x = q % w;
    if (x > 0) push(q - 1); if (x < w - 1) push(q + 1);
    if (q >= w) push(q - w); if (q < w * (h - 1)) push(q + w);
  }
  const out = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) out[p] = outside[p] ? 0 : 1;
  return out;
}

function ellipseMask(w, h, box) {
  const m = new Uint8Array(w * h);
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2, rx = box.w / 2 * 0.85, ry = box.h / 2 * 0.85;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = (x - cx) / rx, dy = (y - cy) / ry;
    if (dx * dx + dy * dy <= 1) m[y * w + x] = 1;
  }
  return m;
}

/**
 * Measure one pothole.
 * @param {object} o
 * @param {Float32Array} o.depth relative inverse depth, row-major, size W*H
 * @param {number} o.W
 * @param {number} o.H
 * @param {{x:number,y:number,w:number,h:number}} o.box marked pothole box, image pixels
 * @param {number|null} o.cmPerPx metric scale from a reference, or null
 * @param {number} [o.focalPx] focal length in pixels; defaults to a 26 mm-equivalent lens
 */
export function measurePothole({ depth, W, H, box, cmPerPx = null, focalPx, principal = null, timings = null, surface = 'quadratic' }) {
  const flags = [];
  let tMark = performance.now();
  const lap = (id) => { if (!timings) return; const t = performance.now(); timings[id] = (timings[id] || 0) + t - tMark; tMark = t; };
  const bx0 = Math.max(0, Math.floor(box.x)), by0 = Math.max(0, Math.floor(box.y));
  const bx1 = Math.min(W, Math.ceil(box.x + box.w)), by1 = Math.min(H, Math.ceil(box.y + box.h));
  const margin = Math.round(0.4 * Math.max(bx1 - bx0, by1 - by0));
  const rx0 = Math.max(0, bx0 - margin), ry0 = Math.max(0, by0 - margin);
  const rx1 = Math.min(W, bx1 + margin), ry1 = Math.min(H, by1 + margin);
  const rw = rx1 - rx0, rh = ry1 - ry0;

  // 1. Ring samples: inside the region but outside the box grown by 6 %.
  const gx = Math.round(0.06 * (bx1 - bx0)), gy = Math.round(0.06 * (by1 - by0));
  const ringArea = rw * rh - (bx1 - bx0 + 2 * gx) * (by1 - by0 + 2 * gy);
  const stride = Math.max(1, Math.round(Math.sqrt(Math.max(1, ringArea) / 5000)));
  const xs = [], ys = [], zs = [];
  for (let y = ry0; y < ry1; y += stride) for (let x = rx0; x < rx1; x += stride) {
    if (x >= bx0 - gx && x < bx1 + gx && y >= by0 - gy && y < by1 + gy) continue;
    xs.push(x); ys.push(y); zs.push(depth[y * W + x]);
  }
  if (xs.length < 30) flags.push('ring_too_small');
  // Road surface around the box: curved (quadratic, the default; absorbs camber and the model's
  // smooth bias) or flat (a plane), the two road models js/recalc.js compares.
  const plane = robustPlane(xs, ys, zs, 3, { quadratic: surface !== 'plane', ox: (rx0 + rx1) / 2, oy: (ry0 + ry1) / 2, s: Math.max(rw, rh) / 2 });

  // 2. Relative depression over the whole region.
  const rel = new Float32Array(rw * rh);
  let badPlane = false;
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const X = x + rx0, Y = y + ry0;
    const P = plane.at(X, Y);
    if (P <= 1e-6) badPlane = true;
    rel[y * rw + x] = P > 1e-6 ? (P - depth[Y * W + X]) / P : 0;
  }
  if (badPlane) flags.push('plane_non_positive');

  // Noise level of the road surface, in the same relative units.
  const ringRel = [];
  for (let i = 0; i < xs.length; i++) {
    const P = plane.at(xs[i], ys[i]);
    if (P > 1e-6) ringRel.push((P - zs[i]) / P);
  }
  const noise = 1.4826 * mad(ringRel) || 1e-6;
  lap('plane_fit');

  // 3. Mask: connected depression inside the box.
  const boxRel = [];
  for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) boxRel.push(rel[(y - ry0) * rw + (x - rx0)]);
  const p95box = percentile(boxRel, 0.95);
  const threshold = Math.max(3 * noise, 0.3 * p95box);
  let mask = new Uint8Array(rw * rh);
  if (p95box > 3 * noise) {
    const bin = new Uint8Array(rw * rh);
    for (let y = by0; y < by1; y++) for (let x = bx0; x < bx1; x++) {
      const i = (y - ry0) * rw + (x - rx0);
      if (rel[i] > threshold) bin[i] = 1;
    }
    mask = fillHoles(largestComponent(bin, rw, rh), rw, rh);
  }
  let maskCount = mask.reduce((s, v) => s + v, 0);
  const boxPx = (bx1 - bx0) * (by1 - by0);
  let maskSource = 'depth';
  if (maskCount < 0.03 * boxPx) {
    flags.push('no_clear_depression');
    mask = ellipseMask(rw, rh, { x: bx0 - rx0, y: by0 - ry0, w: bx1 - bx0, h: by1 - by0 });
    maskCount = mask.reduce((s, v) => s + v, 0);
    maskSource = 'box';
  }
  // With no clear depression the depth signal is too weak to measure: no depth, volume or
  // severity is reported, rather than a near-zero number that looks like a measurement.
  const weakSignal = maskSource === 'box';
  lap('mask');

  // 4. Scale.
  const hasScale = Number.isFinite(cmPerPx) && cmPerPx > 0;
  const f = focalPx || DEFAULT_FOCAL_FRACTION * Math.max(W, H);

  // Viewing angle below the horizon at the pothole. For a flat road, disparity falls
  // linearly to zero at the horizon row, so the fitted surface gives the horizon:
  // y_h = y_c - P(c) / (dP/dy). Angle = atan((y_c - y0)/f) + atan((y0 - y_h)/f).
  // The model's unknown disparity offset biases this, so it is a capture hint only.
  const ocx = (rx0 + rx1) / 2, ocy = (ry0 + ry1) / 2;
  const pc = plane.at(ocx, ocy), dPdy = (plane.at(ocx, ocy + 1) - plane.at(ocx, ocy - 1)) / 2;
  const y0 = principal ? principal.y : H / 2;
  let viewAngleDeg = null;
  if (pc > 0 && dPdy > 0) {
    const yh = ocy - pc / dPdy;
    viewAngleDeg = (Math.atan2(ocy - y0, f) + Math.atan2(y0 - yh, f)) * 180 / Math.PI;
  } else if (pc > 0 && Math.abs(dPdy) <= 1e-9) {
    viewAngleDeg = 90;
  }
  const zCm = hasScale ? f * cmPerPx : null;
  const depthCm = hasScale ? rel.map((r) => r * zCm) : null;

  // Measurements.
  const inMask = [], pts = [];
  let sumPos = 0, deepest = -1, deepestVal = -Infinity;
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const i = y * rw + x;
    if (!mask[i]) continue;
    const v = hasScale ? depthCm[i] : rel[i];
    inMask.push(v); sumPos += Math.max(0, v);
    if (v > deepestVal) { deepestVal = v; deepest = i; }
    const onEdge = x === 0 || y === 0 || x === rw - 1 || y === rh - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - rw] || !mask[i + rw];
    if (onEdge) pts.push([x, y]);
  }
  const rect = minAreaRect(pts);
  const maxV = percentile(inMask, 0.95);
  const meanV = maskCount ? sumPos / maskCount : 0;
  // Relative statistics, always in units of the camera distance (r), whatever the scale.
  // A scale found later (fused estimate or calibration) turns them into centimetres.
  let relSum = 0; const relIn = [];
  for (let i = 0; i < mask.length; i++) if (mask[i]) { relIn.push(rel[i]); relSum += Math.max(0, rel[i]); }
  const relStats = { p95: Math.max(0, percentile(relIn, 0.95)), mean: maskCount ? relSum / maskCount : 0, sum: relSum };

  const m = {
    max_depth_cm: null, avg_depth_cm: null, length_cm: null, width_cm: null, area_m2: null, volume_l: null,
  };
  if (hasScale && !weakSignal) {
    m.max_depth_cm = Math.max(0, maxV);
    m.avg_depth_cm = meanV;
    m.length_cm = rect.length * cmPerPx;
    m.width_cm = rect.width * cmPerPx;
    m.area_m2 = (maskCount * cmPerPx * cmPerPx) / 10000;
    m.volume_l = (sumPos * cmPerPx * cmPerPx) / 1000;
  }
  lap('measure');

  // Rim: boundary points ordered by angle around the centroid, thinned.
  let cx = 0, cy = 0;
  for (const [x, y] of pts) { cx += x; cy += y; }
  cx /= pts.length || 1; cy /= pts.length || 1;
  const rimAll = pts.map(([x, y]) => [x, y, Math.atan2(y - cy, x - cx)]).sort((a, b) => a[2] - b[2]);
  const step = Math.max(1, Math.ceil(rimAll.length / 220));
  const rim = rimAll.filter((_, i) => i % step === 0).map(([x, y]) => [x, y]);

  // Cross-section along the long axis through the deepest point.
  const dx0 = deepest >= 0 ? deepest % rw : rw / 2, dy0 = deepest >= 0 ? Math.floor(deepest / rw) : rh / 2;
  const [ax, ay] = rect.axis;
  const profile = [];
  for (let t = -Math.hypot(rw, rh); t <= Math.hypot(rw, rh); t += 1) {
    const x = Math.round(dx0 + ax * t), y = Math.round(dy0 + ay * t);
    if (x < 0 || y < 0 || x >= rw || y >= rh) continue;
    const i = y * rw + x;
    profile.push({ t, s: t * (hasScale ? cmPerPx : 1), v: hasScale ? depthCm[i] : rel[i], rel: rel[i], inside: !!mask[i] });
  }

  // Confidence 0..1 per measurement. Fast mode is always low for depth.
  const planeQuality = plane.total ? plane.inliers / plane.total : 0;
  const contrast = noise > 0 ? Math.min(1, (p95box / noise) / 12) : 0;
  const base = maskSource === 'box' ? 0.15 : 0.25 + 0.15 * contrast + 0.1 * planeQuality;
  const confidence = {
    depth: hasScale && !weakSignal ? Math.min(0.35, base) : 0,
    dimensions: hasScale && !weakSignal ? Math.min(0.55, base + 0.15) : 0,
    mask: weakSignal ? 0.1 : Math.min(0.6, 0.3 + 0.3 * contrast),
  };
  // Signal-to-noise of the depression against the road surface around it.
  const snr = p95box / noise;
  lap('rim_profile');

  return {
    region: { x: rx0, y: ry0, w: rw, h: rh },
    box: { x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0 },
    plane, noise, threshold, rel, depthCm, mask, maskCount, maskSource, weakSignal, snr, viewAngleDeg,
    rim, deepest: { x: dx0, y: dy0 }, axis: rect.axis, rectPx: rect, relStats,
    profile, zCm, cmPerPx: hasScale ? cmPerPx : null, focalPx: f,
    measurements: m, confidence, flags,
  };
}

/** cm per pixel from a reference line of known length. */
export function scaleFromReference(line, lengthCm) {
  if (!line || !(lengthCm > 0)) return null;
  const px = Math.hypot(line.x2 - line.x1, line.y2 - line.y1);
  if (px < 8) return null;
  return lengthCm / px;
}
