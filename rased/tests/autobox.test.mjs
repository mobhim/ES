import test from 'node:test';
import assert from 'node:assert/strict';
import { proposeBox, iou } from '../js/autobox.js';

// Synthetic road: disparity falls linearly towards a horizon far above the frame, plus
// mild noise; a paraboloid depression (3 % of the local disparity) sits at a known place.
function scene({ W = 320, H = 240, hole = { cx: 200, cy: 160, a: 40, b: 28 }, depthPct = 0.03, seed = 3, darken = 30 } = {}) {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5);
  const depth = new Float32Array(W * H), gray = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const plane = 0.5 * (y + 600);
    let r = 0;
    if (hole) {
      const q = ((x - hole.cx) / hole.a) ** 2 + ((y - hole.cy) / hole.b) ** 2;
      r = q < 1 ? depthPct * (1 - q) : 0;
    }
    depth[y * W + x] = plane * (1 - r) + rnd() * 0.4;
    gray[y * W + x] = 130 + rnd() * 20 - (r > 0 ? darken : 0);
  }
  return { depth, gray, W, H };
}

test('finds a synthetic pothole', () => {
  const s = scene();
  const p = proposeBox(s);
  assert.ok(p, 'a proposal');
  const truth = { x: 160, y: 132, w: 80, h: 56 };
  assert.ok(iou(p.box, truth) > 0.5, `IoU ${iou(p.box, truth).toFixed(2)}`);
  assert.ok(p.score > 0 && p.score <= 1);
});

test('works without the photo cue', () => {
  const s = scene({ hole: { cx: 90, cy: 120, a: 30, b: 30 } });
  const p = proposeBox({ depth: s.depth, W: s.W, H: s.H });
  assert.ok(iou(p.box, { x: 60, y: 90, w: 60, h: 60 }) > 0.5);
});

test('a flat road gives nothing confident', () => {
  const s = scene({ hole: null });
  const p = proposeBox(s);
  assert.ok(!p || p.score < 0.3, `score ${p?.score}`);
});

test('prefers the deeper of two depressions', () => {
  const s = scene({ hole: { cx: 220, cy: 170, a: 35, b: 25 }, depthPct: 0.05 });
  // add a shallow one elsewhere
  for (let y = 0; y < s.H; y++) for (let x = 0; x < s.W; x++) {
    const q = ((x - 80) / 30) ** 2 + ((y - 170) / 20) ** 2;
    if (q < 1) s.depth[y * s.W + x] *= 1 - 0.012 * (1 - q);
  }
  const p = proposeBox(s);
  assert.ok(p.box.x > 150, `picked x=${p.box.x}`);
});

test('iou', () => {
  assert.equal(iou({ x: 0, y: 0, w: 10, h: 10 }, { x: 0, y: 0, w: 10, h: 10 }), 1);
  assert.equal(iou({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 0, w: 10, h: 10 }), 0);
});
