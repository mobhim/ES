import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeFaces, decodePlates, platePriors, nms, boxIou, FACE, PLATE } from '../js/privacy.js';

test('LPD-YuNet priors match the model output length (4385 at 320×240)', () => {
  assert.equal(platePriors(320, 240).length, 4385);
});

test('face decode: one confident cell becomes one box at the right place', () => {
  const out = {};
  for (const s of FACE.strides) {
    const n = (FACE.size / s) ** 2;
    out[`cls_${s}`] = { data: new Float32Array(n) };
    out[`obj_${s}`] = { data: new Float32Array(n) };
    out[`bbox_${s}`] = { data: new Float32Array(n * 4) };
  }
  // stride 16, row 10, col 20: centre (20+0.5)*16, (10+0.5)*16; size e^1*16
  const cols = FACE.size / 16, i = 10 * cols + 20;
  out.cls_16.data[i] = 0.9; out.obj_16.data[i] = 0.9;
  out.bbox_16.data.set([0.5, 0.5, 1, 1], i * 4);
  const d = decodeFaces(out);
  assert.equal(d.length, 1);
  const w = Math.exp(1) * 16;
  assert.ok(Math.abs(d[0].x - (20.5 * 16 - w / 2)) < 1e-6);
  assert.ok(Math.abs(d[0].y - (10.5 * 16 - w / 2)) < 1e-6);
  assert.ok(Math.abs(d[0].score - 0.9) < 1e-6);
});

test('plate decode: corners from loc offsets around a prior', () => {
  const pri = platePriors();
  const n = pri.length, loc = new Float32Array(n * 14), conf = new Float32Array(n * 2), iou = new Float32Array(n);
  const k = 100;
  conf[k * 2 + 1] = 0.81; iou[k] = 1;
  // zero offsets: all 4 corners at the prior centre → degenerate box at (cx*w, cy*h)
  const d = decodePlates({ loc: { data: loc }, conf: { data: conf }, iou: { data: iou } });
  assert.equal(d.length, 1);
  assert.ok(Math.abs(d[0].x - pri[k][0] * PLATE.w) < 1e-4);
  assert.ok(Math.abs(d[0].score - 0.9) < 1e-6);
});

test('nms keeps the best of overlapping boxes', () => {
  const k = nms([{ x: 0, y: 0, w: 10, h: 10, score: 0.6 }, { x: 1, y: 1, w: 10, h: 10, score: 0.9 }, { x: 50, y: 50, w: 5, h: 5, score: 0.5 }]);
  assert.equal(k.length, 2);
  assert.equal(k[0].score, 0.9);
  assert.equal(boxIou({ x: 0, y: 0, w: 2, h: 2 }, { x: 1, y: 0, w: 2, h: 2 }), 1 / 3);
});
