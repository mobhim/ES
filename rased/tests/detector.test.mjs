import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeDetections, decodeAssets, validManifest, hasDetector, detectPotholes, detectAssets, detectorClasses, VPP_CLASSES } from '../js/detector.js';

// A manifest as notebooks/finetune_rfdetr_vpp.ipynb writes it (column 0 = no-object slot).
const M = {
  model: 'model.onnx', input: [384, 384], input_name: 'input', output_boxes: 'dets', output_logits: 'labels',
  box_format: 'cxcywh_normalized', mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225], resize: 'stretch',
  logit_classes: { 1: 'pothole', 2: 'excavation_barrier', 3: 'dilapidated_sidewalk' }, pothole_column: 1, score_threshold: 0.5,
};
const C = 4;
function outputs(queries) {
  const boxes = new Float32Array(queries.length * 4), logits = new Float32Array(queries.length * C).fill(-9);
  queries.forEach((q, i) => { boxes.set(q.box, i * 4); for (const [k, v] of Object.entries(q.logits)) logits[i * C + Number(k)] = v; });
  return { boxes, logits, n: queries.length };
}

test('validManifest accepts the notebook manifest and rejects unsafe or incomplete ones', () => {
  assert.ok(validManifest(M));
  assert.ok(!validManifest(null));
  assert.ok(!validManifest({ ...M, model: '../x.onnx' }));
  assert.ok(!validManifest({ ...M, input: [384] }));
  assert.ok(!validManifest({ ...M, input: [20000, 384] }));
  assert.ok(!validManifest({ ...M, std: [0.2, 0, 0.2] }));
  assert.ok(!validManifest({ ...M, box_format: 'xyxy' }));
  assert.ok(!validManifest({ ...M, pothole_column: 2 }), 'pothole column must name the pothole class');
  assert.ok(!validManifest({ ...M, input_name: 'a b; c' }));
});

test('decodeDetections keeps confident potholes in canvas pixels, best first', () => {
  const o = outputs([
    { box: [0.5, 0.5, 0.2, 0.1], logits: { 1: 2.0 } },     // pothole 0.88
    { box: [0.2, 0.8, 0.1, 0.1], logits: { 1: 0.5 } },     // pothole 0.62
    { box: [0.7, 0.3, 0.1, 0.1], logits: { 1: -1 } },      // 0.27, below threshold
  ]);
  const d = decodeDetections(o.boxes, o.logits, o.n, C, M, 1000, 800);
  assert.equal(d.length, 2);
  assert.deepEqual(d[0].box, { x: 400, y: 360, w: 200, h: 80 });
  assert.equal(d[0].label, 'pothole');
  assert.ok(d[0].score > d[1].score && Math.abs(d[0].score - 1 / (1 + Math.exp(-2))) < 1e-6);
});

test('decodeDetections never reports excavation works or sidewalks as potholes', () => {
  const o = outputs([
    { box: [0.5, 0.5, 0.2, 0.2], logits: { 1: 1.0, 2: 3.0 } },  // barrier wins
    { box: [0.3, 0.3, 0.2, 0.2], logits: { 3: 4.0 } },          // sidewalk only
  ]);
  assert.deepEqual(decodeDetections(o.boxes, o.logits, o.n, C, M, 640, 480), []);
});

test('decodeDetections clips to the canvas, drops tiny boxes and duplicates', () => {
  const o = outputs([
    { box: [0.02, 0.02, 0.2, 0.2], logits: { 1: 3 } },     // runs off the top-left corner
    { box: [0.03, 0.03, 0.2, 0.2], logits: { 1: 2.5 } },   // near-duplicate of the first
    { box: [0.9, 0.9, 0.005, 0.005], logits: { 1: 4 } },   // 3 px: noise
  ]);
  const d = decodeDetections(o.boxes, o.logits, o.n, C, M, 1000, 1000);
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].box, { x: 0, y: 0, w: 120, h: 120 });
  assert.deepEqual(decodeDetections(o.boxes, o.logits, o.n, 1, M, 1000, 1000), [], 'pothole column outside the output');
});

test('without installed weights the hook is off and returns [] without any request', async () => {
  const realFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('no network in this test'); };
  try {
    assert.equal(await hasDetector(), false);
    assert.deepEqual(await detectPotholes({ width: 10, height: 10 }), []);
    assert.deepEqual(await detectAssets({ width: 10, height: 10 }), []);
    assert.deepEqual(await detectorClasses(), []);
    assert.equal(calls, 0);
  } finally { globalThis.fetch = realFetch; }
});

test('decodeAssets labels each box with its best VPP class and its twin asset type', () => {
  const o = outputs([
    { box: [0.5, 0.5, 0.2, 0.2], logits: { 1: 1.0, 2: 3.0 } },  // excavation barrier
    { box: [0.3, 0.3, 0.2, 0.2], logits: { 3: 4.0 } },          // dilapidated sidewalk
    { box: [0.7, 0.7, 0.2, 0.2], logits: { 1: 2.0 } },          // pothole
    { box: [0.1, 0.9, 0.1, 0.1], logits: { 2: -2 } },           // below threshold
  ]);
  const d = decodeAssets(o.boxes, o.logits, o.n, C, M, 1000, 1000);
  assert.deepEqual(d.map((x) => [x.label, x.asset_type]), [['dilapidated_sidewalk', 'sidewalk'], ['excavation_barrier', 'excavation_barrier'], ['pothole', 'pavement']]);
  // a manifest naming a class outside VPP is ignored, never guessed
  assert.deepEqual(decodeAssets(o.boxes, o.logits, o.n, C, { ...M, logit_classes: { 1: 'graffiti' } }, 1000, 1000), []);
  assert.equal(VPP_CLASSES.excavation_barrier.asset_type, 'excavation_barrier');
});
