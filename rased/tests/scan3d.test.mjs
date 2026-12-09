// Engineering tier (js/scan3d.js): depth, area and volume from a 3D scan. The scans here are generated inside the test
// (a tilted road with a bowl of known size); they are test inputs only, never product data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseScan, measureScan, smallestEigvec, detectUpAxis, SCAN_RULES } from '../js/scan3d.js';

// a 1.2 m x 1.2 m road patch, Y up, tilted 3°, 4 mm points, mm noise, with a spherical-cap pothole (radius 0.15 m, 50 mm deep)
function scan({ depth = 0.05, r = 0.15, step = 0.004, noise = 0.001, seed = 7 } = {}) {
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 2;
  const tilt = Math.tan((3 * Math.PI) / 180), pts = [];
  for (let x = -0.6; x <= 0.6; x += step) for (let z = -0.6; z <= 0.6; z += step) {
    const d2 = x * x + z * z; let y = x * tilt + rnd() * noise;
    if (d2 < r * r) y -= depth * (1 - d2 / (r * r));
    pts.push(x, y, z);
  }
  return Float64Array.from(pts);
}

test('a bowl of known size: max depth, area and volume', () => {
  const m = measureScan(scan(), { up: [0, 1, 0] });
  assert.equal(m.found, true);
  assert.ok(Math.abs(m.max_depth_cm[1] - 5.0) < 0.3, `depth ${m.max_depth_cm[1]}`);         // 50 mm, within 3 mm
  // the cap deeper than the threshold tau: radius r*sqrt(1 - tau/depth)
  const tau = m.tau_mm / 1000, rr = 0.15 * Math.sqrt(1 - tau / 0.05);
  assert.ok(Math.abs(m.area_m2 - Math.PI * rr * rr) / (Math.PI * rr * rr) < 0.15, `area ${m.area_m2}`);
  const vol = (Math.PI * 0.05 * 0.15 * 0.15) / 2 * 1000;    // the whole paraboloid bowl, litres (the measured part excludes the shallow rim)
  assert.ok(m.volume_l > 0.5 * vol && m.volume_l < 1.1 * vol, `volume ${m.volume_l} vs ${vol}`);
  assert.ok(Math.abs(m.length_cm - 2 * rr * 100) < 3 && Math.abs(m.width_cm - 2 * rr * 100) < 3);
  assert.ok(m.max_depth_cm[0] < m.max_depth_cm[1] && m.max_depth_cm[2] > m.max_depth_cm[1]);
});

test('a flat road: nothing found; upside down: the depression is above the road, so nothing found either', () => {
  assert.equal(measureScan(scan({ depth: 0 }), { up: [0, 1, 0] }).found, false);
  assert.equal(measureScan(scan(), { up: [0, -1, 0] }).found, false);
});

test('PLY (ascii, binary little and big endian) and OBJ give the same points', () => {
  const P = Float64Array.from([0, 0, 0, 1, 0.5, -2, 3.25, 4, 5, -1, -1, -1, 0.1, 0.2, 0.3, 2, 2, 2, 7, 8, 9, 1, 1, 1, 0, 1, 0, 1, 0, 1, 5, 5, 5]);
  const N = P.length / 3, enc = new TextEncoder();
  const ascii = enc.encode(`ply\nformat ascii 1.0\nelement vertex ${N}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n`
    + Array.from({ length: N }, (_, i) => `${P[3 * i]} ${P[3 * i + 1]} ${P[3 * i + 2]} 200`).join('\n') + '\n3 0 1 2\n');
  for (const le of [true, false]) {
    const head = enc.encode(`ply\nformat binary_${le ? 'little' : 'big'}_endian 1.0\nelement vertex ${N}\nproperty double x\nproperty double y\nproperty double z\nproperty uchar red\nend_header\n`);
    const body = new DataView(new ArrayBuffer(N * 25));
    for (let i = 0; i < N; i++) { for (let a = 0; a < 3; a++) body.setFloat64(i * 25 + a * 8, P[3 * i + a], le); body.setUint8(i * 25 + 24, 9); }
    const b = new Uint8Array(head.length + body.byteLength); b.set(head); b.set(new Uint8Array(body.buffer), head.length);
    assert.deepEqual([...parseScan(b, 'x.ply')], [...P]);
  }
  assert.deepEqual([...parseScan(ascii, 'x.ply')].map((x) => +x.toFixed(4)), [...P]);
  const obj = enc.encode(Array.from({ length: N }, (_, i) => `v ${P[3 * i]} ${P[3 * i + 1]} ${P[3 * i + 2]}`).join('\n') + '\nf 1 2 3\n');
  assert.throws(() => parseScan(enc.encode('hello'), 'x.txt'));
  assert.equal(parseScan(enc.encode(Array.from({ length: 12 }, () => 'v 0 0 0').join('\n')), 'a.obj').length, 36);
  assert.deepEqual([...parseScan(obj, 'x.obj')], [...P]);
});

test('eigenvector helper: the normal of a plane', () => {
  const v = smallestEigvec([[4, 0, 0], [0, 0.01, 0], [0, 0, 3]]);
  assert.ok(Math.abs(Math.abs(v[1]) - 1) < 1e-9);
});

test('licence fix (owner, 2026-12-09): no benchmark table, no RSRD figure and no PothRGBD / Rui Fan figure ships to ES', () => {
  // RSRD is CC BY-NC (B-07); the photo-depth bench measured the removed depth model and stays in ES-rased only (D4).
  for (const f of ['../js/bench-view.js', '../data/bench.json']) assert.equal(existsSync(new URL(f, import.meta.url)), false, f);
  const shipped = ['../view.html', '../js/app.js', '../js/scan3d.js', '../js/real-page.js', '../js/plausibility.js', '../../index.html']
    .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  assert.doesNotMatch(shipped, /RSRD|PothRGBD|Rui Fan|29\/29|1\.7 ?mm|1\.7 ?مم/);
});

// ---- imported scans: the local ring of pavement, the up axis, and the quality gate (owner, 2026-12-02) ----
// A generated road (test input only): `size` m square, `camber` (crowned across x), `dish` (the road sags around the
// pothole), `edge` (extra noise beyond 1 m from the middle, as a scan's edges have), one bowl, and the up axis.
function road({ size = 2.4, step = 0.01, noise = 0.001, camber = 0, dish = 0, edge = 0, hole = { cx: 0.3, cz: 0.1, r: 0.2, depth: 0.08 }, up = 'y', seed = 11 } = {}) {
  let s = seed; const rnd = () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648 - 0.5) * 2;
  const pts = [], h = size / 2;
  for (let x = -h; x <= h; x += step) for (let z = -h; z <= h; z += step) {
    const d2 = (x - hole.cx) ** 2 + (z - hole.cz) ** 2;
    let y = -camber * x * x + dish * d2 + rnd() * (noise + (Math.hypot(x, z) > 1 ? edge : 0));
    if (d2 < hole.r * hole.r) y -= hole.depth * (1 - d2 / (hole.r * hole.r));
    if (up === 'y') pts.push(x, y, z); else pts.push(x, z, y);
  }
  return Float64Array.from(pts);
}

test('a cambered road with noisy edges: the depth is measured against the ring of pavement around the pothole', () => {
  const P = road({ camber: 0.02, edge: 0.03 });
  const m = measureScan(P);
  assert.equal(m.found, true);
  assert.equal(m.reference, 'local_ring');
  assert.ok(m.ring.inner_cm >= 25 && m.ring.outer_cm - m.ring.inner_cm === 35 && m.ring.sectors >= 9, JSON.stringify(m.ring));
  assert.ok(Math.abs(m.max_depth_cm[1] - 8) < 0.5, `depth against the ring ${m.max_depth_cm[1]}`);
  assert.ok(m.plane_sd_mm < m.whole_scan_sd_mm, 'the ring is quieter than the whole scan');
  // the result says which depression it measured: here not the largest (the noisy edge is larger and has no ring)
  assert.ok(m.picked.rank > 1 && m.picked.rank <= m.picked.candidates, JSON.stringify(m.picked));
  assert.equal(m.picked.larger_skipped.length, m.picked.rank - 1);
  assert.ok(m.picked.larger_skipped.every((x) => ['no_ring', 'no_pothole'].includes(x.why) && x.area_m2 > 0 && x.distance_cm >= 0));
  assert.ok(Math.abs(m.picked.distance_cm - Math.hypot(30, 10)) < 6, `the pothole sits 32 cm from the middle: ${m.picked.distance_cm}`);
  assert.equal(m.plan, undefined, 'the top-down raster only when asked');
  assert.equal(m.plane_sd_mm, m.ring.sd_mm);
  assert.ok(m.ring.residual_sd_mm >= m.ring.sd_mm * 0.5 && m.ring.residual_sd_mm < 10, `plain residual SD of the ring ${m.ring.residual_sd_mm}`);
  const whole = measureScan(P, { local: false });
  assert.equal(whole.reference, 'whole_scan');
  assert.ok(whole.max_depth_cm[2] - whole.max_depth_cm[1] > m.max_depth_cm[2] - m.max_depth_cm[1], 'a tighter error against the ring');
});

test('the up axis is detected: a Y-up scan (Scaniverse OBJ) and a Z-up one give the same pothole', () => {
  const y = road(), z = road({ up: 'z' });
  assert.equal(detectUpAxis(y), 'y');
  assert.equal(detectUpAxis(z), 'z');
  const a = measureScan(y), b = measureScan(z);
  assert.deepEqual([a.up_axis, b.up_axis], ['y', 'z']);
  assert.equal(a.found && b.found, true);
  assert.ok(Math.abs(a.max_depth_cm[1] - b.max_depth_cm[1]) < 0.05 && Math.abs(a.area_m2 - b.area_m2) < 0.005);
  assert.ok(Math.abs(a.max_depth_cm[1] - 8) < 0.4);
});

test('which depression was measured: rank, place, and a top-down raster for the page', () => {
  const m = measureScan(road(), { gate: true, plan: true });
  assert.deepEqual([m.picked.rank, m.picked.candidates, m.picked.larger_skipped], [1, 1, []]);
  assert.ok(Math.abs(m.picked.distance_cm - 32) < 4 && m.picked.at.every((v) => v > 0 && v < 1), JSON.stringify(m.picked));
  const pl = m.plan;
  assert.ok(Math.max(pl.w, pl.h) <= 72 && pl.depth_mm.length === pl.w * pl.h && pl.measured.length === pl.w * pl.h && pl.other.length === pl.w * pl.h);
  const cells = pl.measured.reduce((a, b) => a + b, 0), area = cells * (pl.cell_cm / 100) ** 2;
  assert.ok(Math.abs(area - m.area_m2) / m.area_m2 < 0.35, `the red cells cover the measured area: ${area} vs ${m.area_m2}`);
  const at = Math.floor(pl.centre[1]) * pl.w + Math.floor(pl.centre[0]);
  assert.equal(pl.measured[at], 1, 'the centre is inside the red cells');
  assert.ok(pl.depth_mm[at] > 50, `and deep there: ${pl.depth_mm[at]} mm`);
  assert.ok(pl.ring.inner > 0 && pl.ring.outer > pl.ring.inner && Math.abs((pl.ring.outer - pl.ring.inner) * pl.cell_cm - 35) < 1);
  // a larger depression that is passed over is on the raster too, by its rank
  const e = measureScan(road({ camber: 0.02, edge: 0.03 }), { gate: true, plan: true });
  assert.ok(e.picked.rank > 1 && e.plan.other.some((r) => r === 1), 'the largest, not measured, is marked');
  assert.ok(e.plan.other.every((r, q) => !(r && e.plan.measured[q])));
  // nothing of the kind on a rejected scan
  const bad = measureScan(road({ noise: 0.02 }), { gate: true, plan: true });
  assert.ok(bad.rejected && !('picked' in bad) && !('plan' in bad));
});

test('no ring of pavement around the pothole (it sits at the edge of the scan): the whole-scan plane stays, and says so', () => {
  const P = road({ size: 1.2, step: 0.005, hole: { cx: 0.42, cz: 0.42, r: 0.12, depth: 0.05 } });
  const m = measureScan(P);
  assert.equal(m.found, true);
  assert.equal(m.reference, 'whole_scan');
  assert.equal(m.ring, undefined);
  assert.ok(Math.abs(m.max_depth_cm[1] - 5) < 0.4);
});

const NUMBERS = ['max_depth_cm', 'area_m2', 'volume_l', 'length_cm', 'width_cm', 'pothole_points', 'inPothole'];
test('quality gate: a quiet ring and a depth that holds across ring sizes pass, with the numbers', () => {
  const m = measureScan(road({ camber: 0.02, edge: 0.03 }), { gate: true });
  assert.equal(m.found, true);
  assert.equal(m.rejected, undefined);
  assert.equal(m.quality.ok, true);
  assert.equal(m.quality.ring_sd_mm, m.ring.residual_sd_mm, 'the gate tests the plain residual SD of the measuring ring');
  assert.ok(m.quality.rings.length >= 3 && m.quality.ring_sd_mm <= 10 && m.quality.depth_spread_mm <= 10, JSON.stringify(m.quality));
  assert.deepEqual(m.quality.limits, { ring_sd_mm: 10, depth_spread_mm: 10, min_rings: 3 });
  // the gate does not change the measurement
  const { quality, ...rest } = m, plain = measureScan(road({ camber: 0.02, edge: 0.03 }));
  assert.deepEqual({ ...rest, inPothole: null }, { ...plain, inPothole: null });
});

test('quality gate: a noisy ring, a depth that moves with the ring size, or no ring are rejected with no number', () => {
  const cases = {
    ring_noisy: road({ noise: 0.02 }),                                                           // 2 cm scatter on the pavement
    depth_unstable: road({ dish: 0.06, hole: { cx: 0, cz: 0, r: 0.3, depth: 0.12 } }),           // the road sags around the pothole
    no_ring: road({ size: 1.2, step: 0.005, hole: { cx: 0.42, cz: 0.42, r: 0.12, depth: 0.05 } }),
    surface_noisy: road({ noise: 0.06, hole: { cx: 0, cz: 0, r: 0.15, depth: 0.04 } }),          // nothing can be told apart
  };
  for (const [reason, P] of Object.entries(cases)) {
    const m = measureScan(P, { gate: true });
    assert.equal(m.found, false, reason);
    assert.equal(m.rejected, true, reason);
    assert.equal(m.quality.ok, false, reason);
    assert.equal(m.quality.reason, reason, JSON.stringify(m.quality));
    for (const k of NUMBERS) assert.ok(!(k in m), `${reason}: ${k} must not be reported`);
  }
  // a flat, quiet road is not a rejection: there is simply no pothole
  const flat = measureScan(road({ hole: { cx: 0, cz: 0, r: 0.2, depth: 0 } }), { gate: true });
  assert.equal(flat.found, false);
  assert.equal(flat.rejected, undefined);
});

test('the page imports through the gate, and the validation does not use it', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /S3\.measureScan\(P, \{ gate: true, plan: true \}\)/);
  assert.equal((app.match(/measureScan\(/g) || []).length, 1, 'one import path');
  assert.deepEqual([SCAN_RULES.gate_ring_sd_m, SCAN_RULES.gate_depth_spread_m, SCAN_RULES.gate_min_rings, SCAN_RULES.gate_rings.length], [0.010, 0.010, 3, 4]);
});
