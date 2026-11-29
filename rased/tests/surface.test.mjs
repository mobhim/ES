import test from 'node:test';
import assert from 'node:assert/strict';
import { voidCue, applySurface, VOID, IN_PATCH, VOID_HIDDEN } from '../js/surface.js';

// Synthetic grey road W×H with a painter callback for luma per pixel.
function img(W, H, paint) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = paint(x, y), i = (y * W + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255;
  }
  return { data, width: W, height: H };
}
const box = { x: 100, y: 100, w: 100, h: 100 };
const noise = (x, y) => ((x * 7 + y * 13) % 11) - 5;

test('dark enclosed opening with no floor detail is a void', () => {
  const im = img(300, 300, (x, y) => ((x - 150) ** 2 + (y - 150) ** 2 < 25 ** 2 ? 12 + (noise(x, y) > 3 ? 4 : 0) : 120 + noise(x, y)));
  const c = voidCue(im, box);
  assert.equal(c.suspect, true, JSON.stringify(c));
  assert.ok(c.share > 0.1 && c.share < 0.3);
  assert.equal(c.enclosed, 1);
});

test('a shadow reaching the box edge is not a void', () => {
  const im = img(300, 300, (x, y) => (x >= 100 && x < 160 && y >= 100 && y < 200 ? 15 : 120 + noise(x, y)));
  assert.equal(voidCue(im, box).suspect, false);
});

test('plain road and a shallow grey dip are not voids', () => {
  assert.equal(voidCue(img(300, 300, (x, y) => 120 + noise(x, y)), box).suspect, false);
  const dip = img(300, 300, (x, y) => ((x - 150) ** 2 + (y - 150) ** 2 < 30 ** 2 ? 85 : 120) + noise(x, y));
  assert.equal(voidCue(dip, box).suspect, false);
});

test('a dark opening with a visible, textured floor is not a void', () => {
  const im = img(300, 300, (x, y) => ((x - 150) ** 2 + (y - 150) ** 2 < 25 ** 2 ? ((x + y) % 6 < 3 ? 5 : 60) : 120 + noise(x, y)));
  assert.equal(voidCue(im, box).suspect, false);
});

test('void: severity high, no depth/area/volume, urgent check', () => {
  const sev = { band: { from: 'low', to: 'medium', single: false }, severity: null, top: 'medium', reason: 'range' };
  const m = { max_depth_cm: { lo: 1, mid: 2, hi: 3 }, avg_depth_cm: {}, length_cm: { lo: 20, mid: 30, hi: 40 }, width_cm: {}, area_m2: {}, volume_l: {} };
  const a = applySurface(sev, m, { void: true });
  assert.equal(a.cls, VOID.code);
  assert.equal(a.severity.top, 'high');
  assert.equal(a.severity.severity, 'high');
  for (const k of VOID_HIDDEN) assert.equal(a.metrics[k], undefined);
  assert.ok(a.metrics.length_cm);
  assert.deepEqual(a.flags, ['urgent_field_inspection']);
  assert.ok(m.max_depth_cm, 'input not mutated');
  // A weak depth signal (no metrics) still becomes a high-severity void.
  assert.equal(applySurface({ band: null, severity: null, reason: 'weak_depth_signal' }, null, { void: true }).severity.top, 'high');
});

test('inside a patch: note and scorecard flag, severity unchanged', () => {
  const sev = { band: { from: 'medium', to: 'medium', single: true }, severity: 'medium', top: 'medium', reason: 'matrix' };
  const a = applySurface(sev, null, { inPatch: true });
  assert.equal(a.severity, sev);
  assert.deepEqual(a.flags, [IN_PATCH.code]);
  assert.deepEqual(a.notes_ar, [IN_PATCH.ar]);
  assert.equal(applySurface(sev, null, {}).flags.length, 0);
});
