// Marker-free metric scale for one photo, fused from independent cues. Every cue gives a
// range, never a single number, and every metric value derived from it is a range too.
// Pure functions with no DOM access (they run under `node --test`).
//
// Geometry (pinhole camera, focal f in pixels, principal point at the image centre):
//   θ  grazing angle between the viewing ray to the pothole and the road (90° = straight down)
//   h  camera height above the road
//   D  = h / sin θ                 distance along the ray
//   Z  = D · cos φ                 distance along the optical axis, φ = ray-to-axis angle
//   Z / f                           cm per pixel across the image at the pothole
//   the road is foreshortened by sin θ along the slope direction (image vertical)
//   ΔZ = Z · r                      depth along the axis from the relative depression r
//   vertical depth ≈ ΔZ · sin θ
//
// Cues for θ: phone tilt from DeviceOrientation (in-page camera only), the road plane from
// the metric depth model, the horizon implied by the relative depth gradient, or a prior.
// Cues for Z: camera height prior with θ, and the metric depth model directly.
// All uncertainty figures below are assumptions until tape-measured validation exists.

import { robustPlane, percentile } from './geometry.js';

export const PRIORS = Object.freeze({
  // Hand-held phone, adult standing at the pothole's edge, chest height. TODO: verify by survey.
  cameraHeightCm: { lo: 110, mid: 135, hi: 160 },
  // Capture guidance asks for about 45° down; used only when no other angle cue exists.
  pitchDeg: { lo: 30, mid: 45, hi: 65 },
  // ± half-widths (degrees) of each angle cue. TODO: calibrate.
  angleUnc: { sensor: 4, metric_plane: 8, horizon: 12 },
  // Multiplicative ± of the metric model's distance on close-up road shots. TODO: calibrate.
  metricZUnc: 0.35,
  // Relative error of the relative depression r (model offset, smoothing). TODO: calibrate.
  relDepthUnc: 0.3,
  // Plausible hand-held camera heights; a metric plane outside this is distrusted.
  heightSaneCm: [70, 220],
});

const D2R = Math.PI / 180;
const clampTheta = (t) => Math.max(15, Math.min(90, t));
const range = (lo, mid, hi) => ({ lo: Math.min(lo, mid, hi), mid, hi: Math.max(lo, mid, hi) });

/** Phone tilt: rear-camera pitch below the horizon from DeviceOrientation β and γ (degrees). */
export function pitchFromOrientation(betaDeg, gammaDeg) {
  if (!Number.isFinite(betaDeg) || !Number.isFinite(gammaDeg)) return null;
  // The rear camera looks along the device's −z axis; its world-up component is −cos β cos γ.
  const down = Math.cos(betaDeg * D2R) * Math.cos(gammaDeg * D2R);
  return Math.asin(Math.max(-1, Math.min(1, down))) / D2R;
}

/** Angle between the ray through pixel offset (dx, dy) from the centre and the optical axis. */
function rayAxisCos(dx, dy, f) { return f / Math.hypot(f, dx, dy); }

/** Grazing angle range from a camera pitch range and the pothole's vertical offset. */
export function thetaFromPitch(pitch, dy, f) {
  const off = Math.atan2(dy, f) / D2R; // below the centre looks steeper
  return range(clampTheta(pitch.lo + off), clampTheta(pitch.mid + off), clampTheta(pitch.hi + off));
}

/** Z range from the camera-height prior and a θ range. */
export function zFromHeight(theta, dx, dy, f, h = PRIORS.cameraHeightCm) {
  const c = rayAxisCos(dx, dy, f);
  const Z = (hh, t) => (hh / Math.sin(t * D2R)) * c;
  return range(Z(h.lo, theta.hi), Z(h.mid, theta.mid), Z(h.hi, theta.lo));
}

/**
 * Road plane and distance from a metric depth map (metres along the optical axis).
 * @param {object} o
 * @param {Float32Array} o.metric metric depth, row-major, size w*h
 * @param {number} o.w
 * @param {number} o.h
 * @param {{x,y,w,h}} o.box pothole box in metric-map pixels
 * @param {number} o.f focal length in metric-map pixels
 */
export function metricCue({ metric, w, h, box, f }) {
  const cx = w / 2, cy = h / 2;
  const m = Math.round(0.5 * Math.max(box.w, box.h));
  const x0 = Math.max(0, Math.floor(box.x - m)), y0 = Math.max(0, Math.floor(box.y - m));
  const x1 = Math.min(w, Math.ceil(box.x + box.w + m)), y1 = Math.min(h, Math.ceil(box.y + box.h + m));
  const X = [], Y = [], Zs = [];
  const step = Math.max(1, Math.round(Math.sqrt(((x1 - x0) * (y1 - y0)) / 3000)));
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    if (x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h) continue;
    const z = metric[y * w + x];
    if (!(z > 0.05 && z < 80)) continue;
    X.push(((x - cx) * z) / f); Y.push(((y - cy) * z) / f); Zs.push(z);
  }
  if (Zs.length < 30) return null;
  // Plane Z = c0 + c1 X + c2 Y with outlier rejection, in metres.
  const p = robustPlane(X, Y, Zs, 3, { quadratic: false });
  const [c0, c1, c2] = p.coef;
  const n = Math.hypot(c1, c2, 1);
  const heightCm = (Math.abs(c0) / n) * 100;
  const bx = box.x + box.w / 2 - cx, by = box.y + box.h / 2 - cy;
  const ray = [bx, by, f].map((v) => v / Math.hypot(bx, by, f));
  const sinT = Math.abs(c1 * ray[0] + c2 * ray[1] - ray[2]) / n;
  const thetaDeg = clampTheta(Math.asin(Math.min(1, sinT)) / D2R);
  // Distance along the axis at the box centre, from the plane (robust to the hole itself).
  const tRay = c0 / (ray[2] - c1 * ray[0] - c2 * ray[1]);
  const zPlane = tRay > 0 ? tRay * ray[2] : NaN;
  const zMedian = percentile(Zs, 0.5);
  const zCm = (Number.isFinite(zPlane) && zPlane > 0 ? zPlane : zMedian) * 100;
  return { zCm, heightCm, thetaDeg, inliers: p.inliers, total: p.total };
}

/** Combine ranges in log space (distances) or linearly (angles); flags disagreement. */
function fuseRanges(items, log) {
  const tf = log ? Math.log : (v) => v, inv = log ? Math.exp : (v) => v;
  const st = items.map((it) => {
    const lo = tf(it.lo), hi = tf(it.hi);
    return { id: it.id, mu: tf(it.mid), sd: Math.max(1e-6, (hi - lo) / 4), lo: it.lo, hi: it.hi };
  });
  let sw = 0, smu = 0;
  for (const s of st) { const w = 1 / (s.sd * s.sd); sw += w; smu += w * s.mu; }
  const mu = smu / sw, sd = Math.sqrt(1 / sw);
  let agree = true;
  for (let i = 0; i < st.length; i++) for (let j = i + 1; j < st.length; j++) {
    if (Math.abs(st[i].mu - st[j].mu) > 2 * Math.hypot(st[i].sd, st[j].sd)) agree = false;
  }
  if (!agree) {
    // Cues contradict each other: report the span of all of them instead of a narrow mean.
    return { ...range(Math.min(...st.map((s) => s.lo)), inv(mu), Math.max(...st.map((s) => s.hi))), agree };
  }
  return { ...range(inv(mu - 2 * sd), inv(mu), inv(mu + 2 * sd)), agree };
}

/**
 * Fuse the available cues into a scale with ranges.
 * @param {object} o
 * @param {number} o.focalPx focal length in photo pixels
 * @param {{dx:number, dy:number}} o.offset pothole centre minus image centre, photo pixels
 * @param {number|null} [o.pitchDeg] phone pitch at capture (in-page camera)
 * @param {number|null} [o.horizonThetaDeg] grazing angle implied by the relative depth gradient
 * @param {object|null} [o.metric] result of metricCue
 */
export function fuseScale({ focalPx: f, offset, pitchDeg = null, horizonThetaDeg = null, metric = null }) {
  const { dx, dy } = offset;
  const cues = [];
  const thetaItems = [];
  if (Number.isFinite(pitchDeg)) {
    const u = PRIORS.angleUnc.sensor;
    thetaItems.push({ id: 'sensor', ...thetaFromPitch({ lo: pitchDeg - u, mid: pitchDeg, hi: pitchDeg + u }, dy, f) });
  }
  const metricSane = metric && metric.heightCm >= PRIORS.heightSaneCm[0] && metric.heightCm <= PRIORS.heightSaneCm[1];
  if (metric && metricSane) {
    const u = PRIORS.angleUnc.metric_plane, t = metric.thetaDeg;
    thetaItems.push({ id: 'metric_plane', ...range(clampTheta(t - u), t, clampTheta(t + u)) });
  }
  if (Number.isFinite(horizonThetaDeg)) {
    const u = PRIORS.angleUnc.horizon, t = clampTheta(horizonThetaDeg);
    thetaItems.push({ id: 'horizon', ...range(clampTheta(t - u), t, clampTheta(t + u)) });
  }
  let theta;
  if (thetaItems.length) {
    theta = { ...fuseRanges(thetaItems, false), sources: thetaItems.map((t) => t.id) };
  } else {
    theta = { ...thetaFromPitch(PRIORS.pitchDeg, dy, f), agree: true, sources: ['prior'] };
  }
  theta = { ...theta, lo: clampTheta(theta.lo), mid: clampTheta(theta.mid), hi: clampTheta(theta.hi) };

  const zItems = [{ id: 'height_prior', ...zFromHeight(theta, dx, dy, f) }];
  cues.push({ id: 'height_prior', zCm: zItems[0], heightCm: PRIORS.cameraHeightCm });
  if (metric) {
    const k = 1 + PRIORS.metricZUnc * (metricSane ? 1 : 2);
    const z = { id: 'metric_model', lo: metric.zCm / k, mid: metric.zCm, hi: metric.zCm * k };
    zItems.push(z);
    cues.push({ id: 'metric_model', zCm: z, heightCm: metric.heightCm, thetaDeg: metric.thetaDeg, sane: metricSane });
  }
  const z = { ...fuseRanges(zItems, true), sources: zItems.map((it) => it.id) };
  const agree = z.agree && theta.agree;
  return {
    method: 'fused', focalPx: f, zCm: z, thetaDeg: theta, relUnc: PRIORS.relDepthUnc,
    agree, cues, confidence: scaleConfidence(z, agree, theta),
  };
}

/** Calibration: a tape-measured reference fixes cm per pixel; view assumed near-perpendicular. */
export function calibrationScale(cmPerPx, f) {
  const Z = cmPerPx * f;
  return {
    method: 'reference', focalPx: f, zCm: { lo: Z, mid: Z, hi: Z, agree: true, sources: ['reference'] },
    thetaDeg: null, relUnc: 0, agree: true, cues: [], confidence: 0.6,
  };
}

/**
 * 0..1 from the width of the distance range; halved when cues disagree, and capped when the
 * view is shallow (below 25° a degree of error moves the distance a lot).
 */
export function scaleConfidence(z, agree, theta = null) {
  const q = z.hi / z.lo;
  let c = q <= 1.3 ? 0.7 : q <= 1.6 ? 0.5 : q <= 2.2 ? 0.3 : 0.15;
  if (!agree) c /= 2;
  if (theta && theta.lo < 25) c = Math.min(c, 0.15);
  return c;
}

/**
 * Metric ranges for one measured pothole. Each value is {lo, mid, hi}; mid uses the middle of
 * every range. Null when the depth signal was too weak to outline a pothole.
 * @param {object} r result of measurePothole
 * @param {object} s result of fuseScale or calibrationScale
 * @param {object|null} ground bird's-eye factors (js/rectify.js groundFactors): when given and the
 *   scale has an angle range, length, width, area and volume come from the road-plane projection
 *   (camera height h = Z·sin θ / rayCos), otherwise from the one-factor foreshortening below.
 */
export function metricRanges(r, s, ground = null) {
  if (!r || r.weakSignal || !s) return null;
  const f = s.focalPx, rel = r.relStats, [ax, ay] = r.axis;
  const L = r.rectPx.length, Wd = r.rectPx.width;
  const t = s.thetaDeg;
  const useGround = !!(ground && t);
  const calc = (Z, ti, k) => {
    const th = t ? [t.lo, t.mid, t.hi][ti] : null;
    const c = Z / f, sn = th ? Math.sin(clampTheta(th) * D2R) : 1;
    const out = {
      max_depth_cm: Z * rel.p95 * sn * k,
      avg_depth_cm: Z * rel.mean * sn * k,
      length_cm: c * L * Math.hypot(ax, ay / sn),
      width_cm: c * Wd * Math.hypot(-ay, ax / sn),
      area_m2: (r.maskCount * c * c) / sn / 1e4,
      volume_l: (rel.sum * Z * c * c * k) / 1000,
    };
    if (useGround) {
      const h = (Z * Math.sin(clampTheta(ground.thetaDeg[ti]) * D2R)) / ground.rayCos;
      out.length_cm = ground.length[ti] * h;
      out.width_cm = ground.width[ti] * h;
      out.area_m2 = (ground.area[ti] * h * h) / 1e4;
      out.volume_l = (Z * sn * k * ground.relArea[ti] * h * h) / 1000;
    }
    return out;
  };
  const z = s.zCm, u = s.relUnc || 0;
  const mid = calc(z.mid, 1, 1);
  const corners = [];
  for (const Z of [z.lo, z.hi]) for (const ti of t ? [0, 2] : [1]) for (const k of [1 - u, 1 + u]) corners.push(calc(Z, ti, k));
  const out = {};
  for (const key of Object.keys(mid)) {
    const vals = corners.map((c) => c[key]);
    out[key] = { lo: Math.min(...vals, mid[key]), mid: mid[key], hi: Math.max(...vals, mid[key]) };
  }
  return out;
}

/** Fields that stay pending when no metric range exists. */
export const METRIC_FIELDS = ['max_depth_cm', 'avg_depth_cm', 'length_cm', 'width_cm', 'area_m2', 'volume_l'];
