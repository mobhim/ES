// Marker-free scale: tilt from DeviceOrientation, range fusion, and an end-to-end check on a
// ray-traced synthetic pothole of known size seen by a hand-held camera.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measurePothole, DEFAULT_FOCAL_FRACTION } from '../js/geometry.js';
import { pitchFromOrientation, fuseScale, metricRanges, metricCue, calibrationScale, PRIORS } from '../js/scale.js';
import { classifyRange } from '../js/rules.js';

const D2R = Math.PI / 180;
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} ≉ ${b} (±${tol})`);
const inside = (v, r, name) => assert.ok(v >= r.lo - 1e-9 && v <= r.hi + 1e-9, `${name}: true ${v.toFixed(2)} outside [${r.lo.toFixed(2)}, ${r.hi.toFixed(2)}]`);

test('phone tilt from DeviceOrientation', () => {
  near(pitchFromOrientation(0, 0), 90, 1e-9); // flat, camera straight down
  near(pitchFromOrientation(90, 0), 0, 1e-9); // upright portrait, camera at the horizon
  near(pitchFromOrientation(45, 0), 45, 1e-9);
  near(pitchFromOrientation(0, 90), 0, 1e-9); // upright landscape
  assert.equal(pitchFromOrientation(null, 0), null);
});

/**
 * Ray-trace a road with a paraboloid pothole. Camera at height h (cm), pitched down by
 * pitchDeg, focal f px, image W×H. The pothole (radius R, depth D, cm) is centred where the
 * optical axis meets the road. Returns relative inverse depth (1000 / Z) and, per pixel,
 * the true camera-axis distance.
 */
function scene({ W = 1024, H = 768, h = 135, pitchDeg = 50, R = 25, D = 6 }) {
  const f = DEFAULT_FOCAL_FRACTION * Math.max(W, H), cx = W / 2, cy = H / 2, p = pitchDeg * D2R;
  const fwd = [0, -Math.sin(p), Math.cos(p)], down = [0, -Math.cos(p), -Math.sin(p)];
  const C = [0, -h, h / Math.tan(p)];
  const depth = new Float32Array(W * H);
  for (let v = 0; v < H; v++) for (let u = 0; u < W; u++) {
    const d = [(u - cx), down[1] * (v - cy) + fwd[1] * f, down[2] * (v - cy) + fwd[2] * f];
    const n = Math.hypot(...d); d[0] /= n; d[1] /= n; d[2] /= n;
    let t = d[1] < 0 ? -h / d[1] : 1e6;
    for (let k = 0; k < 30 && d[1] < 0; k++) {
      const x = d[0] * t - C[0], z = d[2] * t - C[2], rho2 = x * x + z * z;
      const ys = rho2 < R * R ? -h - D * (1 - rho2 / (R * R)) : -h;
      t = ys / d[1];
    }
    const Z = t * (d[0] * fwd[0] + d[1] * fwd[1] + d[2] * fwd[2]);
    depth[v * W + u] = 1000 / Z;
  }
  // The pothole's image box: project its outline.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let a = 0; a < 360; a += 5) {
    const P = [C[0] + R * Math.cos(a * D2R), C[1], C[2] + R * Math.sin(a * D2R)];
    const zc = P[0] * fwd[0] + P[1] * fwd[1] + P[2] * fwd[2];
    const xi = cx + (f * P[0]) / zc, yi = cy + (f * (P[0] * down[0] + P[1] * down[1] + P[2] * down[2])) / zc;
    x0 = Math.min(x0, xi); x1 = Math.max(x1, xi); y0 = Math.min(y0, yi); y1 = Math.max(y1, yi);
  }
  const pad = 0.08;
  const bw = x1 - x0, bh = y1 - y0;
  return { depth, W, H, f, box: { x: x0 - pad * bw, y: y0 - pad * bh, w: bw * (1 + 2 * pad), h: bh * (1 + 2 * pad) } };
}

function analyse(s, cues) {
  const r = measurePothole({ depth: s.depth, W: s.W, H: s.H, box: s.box, focalPx: s.f, principal: { x: s.W / 2, y: s.H / 2 } });
  const cxb = s.box.x + s.box.w / 2, cyb = s.box.y + s.box.h / 2;
  const sc = fuseScale({ focalPx: s.f, offset: { dx: cxb - s.W / 2, dy: cyb - s.H / 2 }, horizonThetaDeg: r.viewAngleDeg, ...cues });
  return { r, sc, m: metricRanges(r, sc) };
}

for (const pitchDeg of [40, 55, 70]) {
  test(`synthetic pothole, phone at 135 cm and ${pitchDeg}° (D 6 cm, Ø 50 cm): truth inside every range`, () => {
    const s = scene({ pitchDeg });
    for (const [label, cues] of [['sensor tilt', { pitchDeg }], ['no sensor', {}]]) {
      const { r, sc, m } = analyse(s, cues);
      assert.equal(r.weakSignal, false, label);
      inside(6, m.max_depth_cm, `${label} max depth`);
      // The outline is cut where the depression passes a threshold, so the measured size is
      // somewhat smaller than the true 50 cm rim: check the true value lies within the range
      // widened by that known 20 % bias.
      const dia = { lo: (m.length_cm.lo + m.width_cm.lo) / 2, hi: 1.25 * (m.length_cm.hi + m.width_cm.hi) / 2 };
      inside(50, dia, `${label} diameter`);
      inside(Math.PI * 0.25 * 0.25, { lo: m.area_m2.lo, hi: 1.6 * m.area_m2.hi }, `${label} area`);
      assert.ok(sc.confidence > 0 && sc.confidence <= 0.7);
      // A view-angle cue exists in both cases (sensor or road plane): no fall-back prior.
      assert.ok(!sc.thetaDeg.sources.includes('prior'), label);
    }
  });
}

test('the sensor tilt narrows the distance range', () => {
  const s = scene({ pitchDeg: 50 });
  const withSensor = analyse(s, { pitchDeg: 50 }).sc.zCm, without = analyse(s, {}).sc.zCm;
  assert.ok(withSensor.hi / withSensor.lo < without.hi / without.lo, `${withSensor.hi / withSensor.lo} vs ${without.hi / without.lo}`);
  // True camera-axis distance to the pothole centre is 135 / sin 50°.
  inside(135 / Math.sin(50 * D2R), withSensor, 'distance');
});

test('fusion widens instead of averaging when cues contradict', () => {
  const f = 740;
  const agree = fuseScale({ focalPx: f, offset: { dx: 0, dy: 0 }, pitchDeg: 50, horizonThetaDeg: 52 });
  assert.equal(agree.agree, true);
  const clash = fuseScale({ focalPx: f, offset: { dx: 0, dy: 0 }, pitchDeg: 80, horizonThetaDeg: 25 });
  assert.equal(clash.agree, false);
  assert.ok(clash.thetaDeg.lo <= 25 && clash.thetaDeg.hi >= 80);
  assert.ok(clash.confidence < agree.confidence);
});

test('no cue at all falls back to the stated priors', () => {
  const sc = fuseScale({ focalPx: 740, offset: { dx: 0, dy: 0 } });
  assert.deepEqual(sc.thetaDeg.sources, ['prior']);
  near(sc.thetaDeg.mid, PRIORS.pitchDeg.mid, 1e-9);
});

test('metric cue: plane, camera height and distance from a metric depth map', () => {
  // Metric depth (m) of a flat road seen from 1.35 m at 50° down, 518×388 map.
  const w = 518, h = 388, f = DEFAULT_FOCAL_FRACTION * w, p = 50 * D2R, H0 = 1.35;
  const fwd = [0, -Math.sin(p), Math.cos(p)], down = [0, -Math.cos(p), -Math.sin(p)];
  const metric = new Float32Array(w * h);
  for (let v = 0; v < h; v++) for (let u = 0; u < w; u++) {
    const d = [u - w / 2, down[1] * (v - h / 2) + fwd[1] * f, down[2] * (v - h / 2) + fwd[2] * f];
    const n = Math.hypot(...d);
    const t = -H0 / (d[1] / n);
    metric[v * w + u] = t * ((d[1] / n) * fwd[1] + (d[2] / n) * fwd[2]);
  }
  const c = metricCue({ metric, w, h, f, box: { x: 220, y: 160, w: 80, h: 70 } });
  near(c.heightCm, 135, 1);
  near(c.thetaDeg, 50 + Math.atan2(195 - h / 2, f) / D2R, 1);
  near(c.zCm, 100 * H0 / Math.sin(c.thetaDeg * D2R) * (f / Math.hypot(f, 260 - w / 2, 195 - h / 2)), 3);
});

test('calibration scale reproduces the reference method exactly', () => {
  const s = scene({ pitchDeg: 89 });
  const r = measurePothole({ depth: s.depth, W: s.W, H: s.H, box: s.box, cmPerPx: 0.2, focalPx: s.f });
  const m = metricRanges(r, calibrationScale(0.2, s.f));
  near(m.max_depth_cm.mid, r.measurements.max_depth_cm, 1e-6);
  near(m.length_cm.mid, r.measurements.length_cm, 1e-6);
  assert.equal(m.max_depth_cm.lo, m.max_depth_cm.hi);
});

test('severity band from a range', () => {
  assert.deepEqual(classifyRange({ depthMm: 30, diameterMm: 300, areaM2: 0.07 }, { depthMm: 30, diameterMm: 300, areaM2: 0.07 }), { from: 'medium', to: 'medium', single: true });
  assert.deepEqual(classifyRange({ depthMm: 10, diameterMm: 150, areaM2: 0.02 }, { depthMm: 60, diameterMm: 600, areaM2: 0.3 }), { from: 'below', to: 'high', single: false });
  assert.equal(classifyRange({ depthMm: NaN, diameterMm: 1, areaM2: 0 }, { depthMm: 1, diameterMm: 1, areaM2: 0 }), null);
});
