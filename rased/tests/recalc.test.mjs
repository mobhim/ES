import test from 'node:test';
import assert from 'node:assert/strict';
import { toGround, groundFactors, pitchFromTheta } from '../js/rectify.js';
import { metricRanges } from '../js/scale.js';
import { pickWinner, floorHidden, lowerBoundMetrics, needsZoom, zoomRect, resizeMap, canRectify } from '../js/recalc.js';

const D2R = Math.PI / 180;

// A circular pothole of radius R (units of camera height) at forward distance D on a flat road,
// seen by a camera pitched phi, focal f. Builds the image mask by back-projecting every pixel.
function scene({ W = 1024, H = 768, f = 840, phi = 50, D = 1.2, R = 0.2 }) {
  const mask = new Uint8Array(W * H);
  let n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const g = toGround(x - W / 2, y - H / 2, f, phi);
    if (g && Math.hypot(g[0], g[1] - D) < R) { mask[y * W + x] = 1; n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  const dy = box.y + box.h / 2 - H / 2;
  const theta = phi + Math.atan2(dy, f) / D2R;
  const r = { region: { x: 0, y: 0, w: W, h: H }, mask, rel: new Float32Array(W * H).fill(0.05), box, weakSignal: false, maskCount: n };
  return { r, W, H, f, theta, box };
}

test('toGround: straight ahead at 45° lands one camera height forward', () => {
  const [X, Z] = toGround(0, 0, 800, 45);
  assert.ok(Math.abs(X) < 1e-12 && Math.abs(Z - 1) < 1e-9);
  assert.equal(toGround(0, -2000, 800, 10), null); // above the horizon
  assert.ok(Math.abs(pitchFromTheta(50, 0, 800) - 50) < 1e-12);
});

test('bird\'s-eye factors recover a circle\'s size on the road', () => {
  for (const phi of [70, 50, 32]) {
    const { r, W, H, f, theta } = scene({ phi, D: phi > 60 ? 0.4 : 1.2, R: 0.2 });
    const g = groundFactors(r, { focalPx: f, thetaDeg: { lo: theta, mid: theta, hi: theta } }, W, H);
    assert.ok(g, `factors at ${phi}°`);
    const [L, Wd, A] = [g.length[1], g.width[1], g.area[1]];
    assert.ok(Math.abs(L - 0.4) / 0.4 < 0.05, `length ${L} at ${phi}°`);
    assert.ok(Math.abs(Wd - 0.4) / 0.4 < 0.05, `width ${Wd} at ${phi}°`);
    assert.ok(Math.abs(A - Math.PI * 0.04) / (Math.PI * 0.04) < 0.05, `area ${A} at ${phi}°`);
  }
});

test('the one-factor method shrinks a large, shallow-angle pothole; projection does not', () => {
  const { r, W, H, f, theta, box } = scene({ phi: 30, D: 1.6, R: 0.45 });
  const g = groundFactors(r, { focalPx: f, thetaDeg: { lo: theta, mid: theta, hi: theta } }, W, H);
  const hCm = 135, rayCos = g.rayCos, Z = (hCm * rayCos) / Math.sin(theta * D2R);
  const s = { focalPx: f, zCm: { lo: Z, mid: Z, hi: Z }, thetaDeg: { lo: theta, mid: theta, hi: theta }, relUnc: 0 };
  const rr = { ...r, relStats: { p95: 0.05, mean: 0.05, sum: 0.05 * r.maskCount }, axis: [1, 0], rectPx: { length: box.w, width: box.h } };
  const proj = metricRanges(rr, s, g), one = metricRanges(rr, s);
  const truthArea = Math.PI * (0.45 * hCm) ** 2 / 1e4;
  assert.ok(Math.abs(proj.area_m2.mid - truthArea) / truthArea < 0.06, `projected area ${proj.area_m2.mid} vs ${truthArea}`);
  assert.ok(Math.abs(one.area_m2.mid - truthArea) / truthArea > Math.abs(proj.area_m2.mid - truthArea) / truthArea, 'projection is closer');
});

test('small pothole near the centre: projection and one-factor method agree', () => {
  const { r, W, H, f, theta, box } = scene({ phi: 55, D: 0.7, R: 0.08 });
  const g = groundFactors(r, { focalPx: f, thetaDeg: { lo: theta, mid: theta, hi: theta } }, W, H);
  const Z = (135 * g.rayCos) / Math.sin(theta * D2R);
  const s = { focalPx: f, zCm: { lo: Z, mid: Z, hi: Z }, thetaDeg: { lo: theta, mid: theta, hi: theta }, relUnc: 0 };
  const rr = { ...r, relStats: { p95: 0.05, mean: 0.05, sum: 0.05 * r.maskCount }, axis: [1, 0], rectPx: { length: box.w, width: box.h } };
  const a = metricRanges(rr, s, g).area_m2.mid, b = metricRanges(rr, s).area_m2.mid;
  assert.ok(Math.abs(a - b) / b < 0.08, `${a} vs ${b}`);
  assert.equal(metricRanges(rr, s, g).max_depth_cm.mid, metricRanges(rr, s).max_depth_cm.mid); // depth unchanged
});

const cand = (id, snr, inl, mid, weak = false) => ({ id, r: { weakSignal: weak, snr, plane: { inliers: inl, total: 100 } }, metrics: weak ? null : { max_depth_cm: { lo: mid / 2, mid, hi: mid * 2 } } });

test('winner: strong, well-fitted and consistent; outliers and weak candidates lose', () => {
  const p = pickWinner([cand('a', 6, 90, 5), cand('b', 12, 95, 5.5), cand('c', 12, 95, 20), cand('d', 0, 0, 0, true)]);
  assert.equal(p.winner.id, 'b');
  assert.equal(p.of, 3);
  assert.equal(p.agree, 2);
  assert.equal(p.scores.d, null);
  assert.equal(pickWinner([cand('x', 0, 0, 0, true)]).winner, null);
});

test('floor hidden: shallow view, deepest point far, and the rim geometrically blocks the floor', () => {
  const W = 10, H = 10, mask = new Uint8Array(W * H);
  for (let y = 2; y < 9; y++) for (let x = 2; x < 8; x++) mask[y * W + x] = 1;
  const r = (dy) => ({ weakSignal: false, mask, region: { w: W, h: H }, deepest: { x: 5, y: dy } });
  const m = (D, diam) => ({ max_depth_cm: { mid: D }, length_cm: { mid: diam }, width_cm: { mid: diam } });
  // tan 15° = 0.27 < D/R = 10/20 = 0.5: hidden; tan 32° = 0.62 > 12/35 = 0.34: visible.
  assert.equal(floorHidden(r(3), { thetaDeg: { mid: 15 } }, m(10, 40)).hidden, true);
  assert.equal(floorHidden(r(3), { thetaDeg: { mid: 32 } }, m(12, 70)).hidden, false);
  assert.equal(floorHidden(r(7), { thetaDeg: { mid: 15 } }, m(10, 40)).hidden, false);  // deepest point near
  assert.equal(floorHidden(r(3), { thetaDeg: { mid: 50 } }, m(10, 40)).hidden, false);  // steep view
});

test('projection only with a measured angle', () => {
  assert.equal(canRectify({ method: 'fused', thetaDeg: { sources: ['horizon'] } }), false);
  assert.equal(canRectify({ method: 'fused', thetaDeg: { sources: ['sensor', 'horizon'] } }), true);
  assert.equal(canRectify({ method: 'reference', thetaDeg: null }), false);
});

test('lower bound keeps length/width/area, drops mean depth and volume', () => {
  const m = { max_depth_cm: { lo: 3, mid: 6, hi: 12 }, avg_depth_cm: {}, length_cm: { lo: 1 }, width_cm: { lo: 1 }, area_m2: { lo: 1 }, volume_l: {} };
  const lb = lowerBoundMetrics(m);
  assert.deepEqual(lb.max_depth_cm, { lo: 3, mid: 3, hi: 3, lowerBound: true });
  assert.equal(lb.avg_depth_cm, undefined);
  assert.equal(lb.volume_l, undefined);
  assert.ok(lb.length_cm && lb.width_cm && lb.area_m2);
});

test('zoom rules and helpers', () => {
  const photo = { width: 1000, height: 750 };
  assert.equal(needsZoom({ w: 300, h: 200 }, photo, false, 3), true);
  assert.equal(needsZoom({ w: 500, h: 400 }, photo, false, 3), false);
  assert.equal(needsZoom({ w: 500, h: 400 }, photo, true, 3), true);
  assert.equal(needsZoom({ w: 300, h: 200 }, photo, true, 1.1), false); // no real extra pixels: no zoom
  assert.deepEqual(zoomRect({ x: 100, y: 100, w: 100, h: 50 }, photo), { x: 40, y: 40, w: 220, h: 170 });
  const up = resizeMap(Float32Array.from([0, 1, 2, 3]), 2, 2, 4, 4);
  assert.equal(up.length, 16);
  assert.ok(up[0] === 0 && up[15] === 3);
});
