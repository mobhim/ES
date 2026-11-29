// Unit tests for the fast-mode geometry and severity rules.
// Run from C:\Projects\ES\rased with:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measurePothole, scaleFromReference, minAreaRect, fitPlane, fitSurface, percentile } from '../js/geometry.js';
import { classifyPothole, materialKg } from '../js/rules.js';
import { contourLevel } from '../js/contours.js';

// Synthetic scene: tilted road plane in disparity, with an elliptic paraboloid pothole.
// Relative depression r = R * (1 - q), q = (dx/a)^2 + (dy/b)^2, so depth = Z * r.
function scene({ W = 400, H = 300, cx = 200, cy = 150, a = 40, b = 25, R = 0.03, noise = 0 } = {}) {
  const depth = new Float32Array(W * H);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const plane = 100 + 0.05 * y + 0.01 * x;
    const q = ((x - cx) / a) ** 2 + ((y - cy) / b) ** 2;
    const r = q < 1 ? R * (1 - q) : 0;
    depth[y * W + x] = plane * (1 - r) + noise * rnd();
  }
  return { depth, W, H, box: { x: cx - a - 10, y: cy - b - 10, w: 2 * a + 20, h: 2 * b + 20 } };
}

test('plane fit recovers coefficients', () => {
  const xs = [], ys = [], zs = [];
  for (let i = 0; i < 50; i++) { const x = i % 10, y = Math.floor(i / 10); xs.push(x); ys.push(y); zs.push(2 * x - 3 * y + 5); }
  const p = fitPlane(xs, ys, zs);
  assert.ok(Math.abs(p.a - 2) < 1e-9 && Math.abs(p.b + 3) < 1e-9 && Math.abs(p.c - 5) < 1e-9);
});

test('quadratic surface fit recovers a curved road and still fits planes', () => {
  const xs = [], ys = [], zs = [], zp = [];
  for (let y = 0; y < 40; y += 2) for (let x = 0; x < 60; x += 2) {
    xs.push(x); ys.push(y);
    zs.push(50 + 0.3 * x - 0.2 * y + 0.004 * x * x - 0.002 * x * y + 0.01 * y * y);
    zp.push(10 + 0.5 * x + 0.25 * y);
  }
  const q = fitSurface(xs, ys, zs, { ox: 30, oy: 20, s: 30 });
  const p = fitSurface(xs, ys, zp, { ox: 30, oy: 20, s: 30 });
  for (const [x, y] of [[0, 0], [17, 33], [58, 38]]) {
    assert.ok(Math.abs(q.at(x, y) - (50 + 0.3 * x - 0.2 * y + 0.004 * x * x - 0.002 * x * y + 0.01 * y * y)) < 1e-6);
    assert.ok(Math.abs(p.at(x, y) - (10 + 0.5 * x + 0.25 * y)) < 1e-6);
  }
});

test('pothole on a curved road surface is still found', () => {
  const s = scene();
  for (let y = 0; y < s.H; y++) for (let x = 0; x < s.W; x++) s.depth[y * s.W + x] *= 1 + 2e-6 * (y - 150) ** 2;
  const r = measurePothole({ ...s, cmPerPx: 0.5, focalPx: 700 });
  assert.equal(r.maskSource, 'depth');
  assert.ok(r.measurements.max_depth_cm > 8 && r.measurements.max_depth_cm < 11.5, `max ${r.measurements.max_depth_cm}`);
});

test('min-area rectangle of an axis-aligned block', () => {
  const pts = [];
  for (let x = 0; x < 80; x++) for (let y = 0; y < 30; y++) pts.push([x, y]);
  const r = minAreaRect(pts);
  assert.equal(Math.round(r.length), 80);
  assert.equal(Math.round(r.width), 30);
  assert.ok(Math.abs(Math.abs(r.axis[0]) - 1) < 1e-9);
});

test('reference scale', () => {
  assert.ok(Math.abs(scaleFromReference({ x1: 0, y1: 0, x2: 100, y2: 0 }, 8.56) - 0.0856) < 1e-12);
  assert.equal(scaleFromReference({ x1: 0, y1: 0, x2: 3, y2: 0 }, 8.56), null);
  assert.equal(scaleFromReference(null, 8.56), null);
});

test('measures a synthetic pothole within tolerance', () => {
  const s = scene();
  const cmPerPx = 0.5, focalPx = 700; // Z = 350 cm, so true max depth = 350 * 0.03 = 10.5 cm
  const r = measurePothole({ ...s, cmPerPx, focalPx });
  const m = r.measurements;
  assert.equal(r.maskSource, 'depth');
  assert.ok(Math.abs(r.zCm - 350) < 1e-9);
  // p95 of a paraboloid sits just under the peak.
  assert.ok(m.max_depth_cm > 8.5 && m.max_depth_cm <= 10.5, `max ${m.max_depth_cm}`);
  // The mask stops where depression falls under the threshold, so it is a little smaller than the ellipse.
  assert.ok(m.length_cm > 30 && m.length_cm <= 41, `length ${m.length_cm}`);
  assert.ok(m.width_cm > 18 && m.width_cm <= 26, `width ${m.width_cm}`);
  const trueArea = Math.PI * 40 * 25 * cmPerPx * cmPerPx / 10000; // m2
  assert.ok(m.area_m2 > 0.5 * trueArea && m.area_m2 <= 1.05 * trueArea, `area ${m.area_m2}`);
  // Volume of a paraboloid = 1/2 * pi * a * b * peak.
  const trueVol = 0.5 * Math.PI * 40 * 25 * cmPerPx * cmPerPx * 10.5 / 1000; // litres
  assert.ok(m.volume_l > 0.7 * trueVol && m.volume_l <= 1.02 * trueVol, `volume ${m.volume_l} vs ${trueVol}`);
  assert.ok(r.rim.length > 20);
  assert.ok(r.profile.length > 50);
  assert.ok(r.confidence.depth <= 0.35);
});

test('robust to surface noise', () => {
  const r = measurePothole({ ...scene({ noise: 0.05 }), cmPerPx: 0.5, focalPx: 700 });
  assert.equal(r.maskSource, 'depth');
  assert.ok(r.measurements.max_depth_cm > 7 && r.measurements.max_depth_cm < 12);
});

test('weak depth signal reports no numbers instead of near-zero depth', () => {
  const r = measurePothole({ ...scene({ R: 0 }), cmPerPx: 0.5, focalPx: 700 });
  assert.equal(r.maskSource, 'box');
  assert.equal(r.weakSignal, true);
  assert.ok(r.flags.includes('no_clear_depression'));
  for (const v of Object.values(r.measurements)) assert.equal(v, null);
  assert.equal(r.confidence.depth, 0);
});

test('viewing angle from the road surface: 45 degrees and dashcam-like', () => {
  // Ground plane with the horizon at row yh: disparity = k * (y - yh). Principal row 150, f = 300.
  const make = (yh) => {
    const W = 400, H = 300, depth = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) depth[y * W + x] = 0.5 * (y - yh);
    return { depth, W, H, box: { x: 170, y: 125, w: 60, h: 50 } };
  };
  const a45 = measurePothole({ ...make(-150), cmPerPx: 0.5, focalPx: 300, principal: { x: 200, y: 150 } });
  assert.ok(Math.abs(a45.viewAngleDeg - 45) < 1, `angle ${a45.viewAngleDeg}`);
  const low = measurePothole({ ...make(80), cmPerPx: 0.5, focalPx: 300, principal: { x: 200, y: 150 } });
  assert.ok(low.viewAngleDeg < 20, `angle ${low.viewAngleDeg}`);
});

test('no reference means no centimetre values', () => {
  const r = measurePothole({ ...scene(), cmPerPx: null });
  for (const v of Object.values(r.measurements)) assert.equal(v, null);
  assert.equal(r.zCm, null);
});

test('PAVER pothole matrix', () => {
  assert.equal(classifyPothole(20, 150, 0.02).severity, 'low');
  assert.equal(classifyPothole(25, 460, 0.1).severity, 'low'); // inclusive upper edges: row 1, column 2
  assert.equal(classifyPothole(25, 461, 0.1).severity, 'medium');
  assert.equal(classifyPothole(26, 461, 0.2).severity, 'high');
  assert.equal(classifyPothole(60, 150, 0.02).severity, 'medium');
  assert.equal(classifyPothole(40, 300, 0.05).severity, 'medium');
  assert.equal(classifyPothole(10, 300, 0.05).severity, null);
  assert.equal(classifyPothole(30, 80, 0.01).severity, null);
  const big = classifyPothole(20, 900, 1.6);
  assert.equal(big.severity, 'medium');
  assert.equal(big.equivalentCount, 3);
  assert.equal(classifyPothole(40, 900, 1.6).severity, 'high');
  assert.equal(classifyPothole(NaN, 300, 0).reason, 'no_scale');
});

test('material estimate', () => {
  assert.equal(materialKg(0), null);
  assert.ok(Math.abs(materialKg(10) - 10 / 1000 * 2000 * 1.1) < 1e-9);
});

test('contour lines of a paraboloid are circles at the right radius', () => {
  const n = 81, R = 10, a = 30;
  const v = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = ((i - 40) ** 2 + (j - 40) ** 2) / a ** 2;
    v[j * n + i] = q < 1 ? R * (1 - q) : 0;
  }
  for (const level of [2, 5, 8]) {
    const s = contourLevel(v, n, n, level);
    assert.ok(s.length > 40, `segments at ${level}`);
    const r = a * Math.sqrt(1 - level / R);
    for (let k = 0; k < s.length; k += 2) assert.ok(Math.abs(Math.hypot(s[k] - 40, s[k + 1] - 40) - r) < 0.6);
  }
  assert.equal(contourLevel(v, n, n, 11).length, 0);
});

test('percentile', () => {
  assert.equal(percentile([1, 2, 3, 4, 5], 0.5), 3);
  assert.ok(Number.isNaN(percentile([], 0.5)));
});
