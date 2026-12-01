// Engineering tier (js/scan3d.js): depth, area and volume from a 3D scan. The scans here are generated inside the test
// (a tilted road with a bowl of known size); they are test inputs only, never product data. The method's accuracy on
// real LiDAR point clouds is in docs/bench (RSRD), not here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseScan, measureScan, smallestEigvec } from '../js/scan3d.js';
import { benchHtml } from '../js/bench-view.js';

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

test('benchmark table on the Rased page: references named plainly, never a tape measure', () => {
  const B = JSON.parse(readFileSync(new URL('../data/bench.json', import.meta.url), 'utf8'));
  const h = benchHtml(B);
  for (const s of ['كاميرا عمق RealSense', 'سحابة نقاط ستيريو', 'PothRGBD', 'Rui Fan', 'IoU']) assert.ok(h.includes(s), s);
  assert.doesNotMatch(h, /شريط|tape/i);
  if (B.scan_validation) assert.match(h, /سحابة نقاط LiDAR/);
  assert.equal((h.match(/<tr data-set=/g) || []).length, Object.keys(B.sets).length);
});
