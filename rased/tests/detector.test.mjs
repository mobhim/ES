import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeDetections, decodeAssets, validManifest, hasDetector, detectPotholes, detectAssets, detectorClasses, detectorThreshold, VPP_CLASSES } from '../js/detector.js';
import { CONFIG } from '../js/config.js';
import { MODEL_FILES } from '../js/model-files.js';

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

test('when the manifest cannot be read the hook returns [] and the inspector draws the box (one request, no retry)', async () => {
  const realFetch = globalThis.fetch; let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error('no network in this test'); };
  try {
    assert.equal(await hasDetector(), false);
    assert.deepEqual(await detectPotholes({ width: 10, height: 10 }), []);
    assert.deepEqual(await detectAssets({ width: 10, height: 10 }), []);
    assert.deepEqual(await detectorClasses(), []);
    assert.equal(await detectorThreshold(), 0.5, 'no manifest: the default, never a lower one');
    assert.equal(calls, CONFIG.DETECTOR_MODEL_DIR ? 1 : 0);
  } finally { globalThis.fetch = realFetch; }
});

test('v14 is wired (E4 + post-processing, threshold 0.300); v13 stays installed as the one-line fallback', () => {
  assert.equal(CONFIG.DETECTOR_MODEL_DIR, 'rased-detector-v14');
  const dir = new URL('../models/rased-detector-v14/', import.meta.url);
  const man = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
  assert.ok(validManifest(man) && man.post);
  assert.equal(man.score_threshold, 0.3);
  const ev = JSON.parse(readFileSync(new URL(`../data/${man.eval}`, import.meta.url), 'utf8'));
  assert.equal(ev.threshold, man.score_threshold, 'the published figures are at the installed threshold');
  const sums = readFileSync(new URL('../vendor/CHECKSUMS.txt', import.meta.url), 'utf8');
  const sha = (u) => createHash('sha256').update(readFileSync(u)).digest('hex');
  for (const f of ['manifest.json', 'config.json', 'onnx/model.onnx', 'LICENSE', 'NOTICE.md', 'post/verifier.json', 'post/photo.json']) {
    assert.ok(sums.includes(`${sha(new URL(f, dir))}  models/rased-detector-v14/${f}`), `CHECKSUMS line for ${f}`);
  }
  for (const h of [man.post.verifier, man.post.photo]) assert.equal(sha(new URL(h.file, dir)), h.sha256, `${h.file} pinned in the manifest`);
  const onnx = readFileSync(new URL('onnx/model.onnx', dir));
  assert.equal(sha(new URL('onnx/model.onnx', dir)), ev.models.candidate.onnx_sha256, 'the weights are the scored ones');
  assert.deepEqual(MODEL_FILES['models/rased-detector-v14/onnx/model.onnx'], { size: onnx.length, sha256: ev.models.candidate.onnx_sha256 });
  const fdir = new URL(`../models/${man.post.feature_model.dir}/`, import.meta.url), fx = readFileSync(new URL('onnx/model.onnx', fdir));
  assert.deepEqual(MODEL_FILES[`models/${man.post.feature_model.dir}/onnx/model.onnx`], { size: fx.length, sha256: ev.models.feature_model.onnx_sha256 });
  for (const f of ['config.json', 'onnx/model.onnx', 'LICENSE', 'NOTICE.md']) assert.ok(sums.includes(`${sha(new URL(f, fdir))}  models/${man.post.feature_model.dir}/${f}`), `CHECKSUMS line for feature ${f}`);
  assert.ok(Object.hasOwn(MODEL_FILES, 'models/rased-detector/onnx/model.onnx'), 'v13 stays pinned (fallback)');
});

test('detector v13 stays installed as DETECTOR_GUIDE.md says: package files, CHECKSUMS, model-files, manifest threshold', () => {
  const dir = new URL('../models/rased-detector/', import.meta.url);
  const man = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
  assert.ok(validManifest(man));
  assert.equal(man.logit_classes[String(man.pothole_column)], 'pothole');
  const ev = JSON.parse(readFileSync(new URL('../data/detector-eval.json', import.meta.url), 'utf8'));
  // the page shows a box from the threshold the image-level gate was measured at (chosen on valid), nothing lower
  assert.equal(man.score_threshold, ev.decision.threshold);
  assert.equal(man.score_threshold, ev.pothole_image_level.threshold);
  assert.equal(ev.pothole_image_level.chosen_on, 'valid');
  const onnx = readFileSync(new URL('onnx/model.onnx', dir));
  const sha = createHash('sha256').update(onnx).digest('hex');
  assert.equal(sha, ev.onnx_sha256, 'the weights are the evaluated ones');
  assert.deepEqual(MODEL_FILES['models/rased-detector/onnx/model.onnx'], { size: onnx.length, sha256: sha });
  const sums = readFileSync(new URL('../vendor/CHECKSUMS.txt', import.meta.url), 'utf8');
  for (const f of ['manifest.json', 'config.json', 'onnx/model.onnx', 'LICENSE', 'NOTICE.md']) {
    const h = createHash('sha256').update(readFileSync(new URL(f, dir))).digest('hex');
    assert.ok(sums.includes(`${h}  models/rased-detector/${f}`), `CHECKSUMS line for ${f}`);
  }
  assert.equal(ev.decision.mode, 'suggestion');
  assert.deepEqual(ev.decision.suggest_classes, ['pothole']);
});

test('the detector NOTICE states the model, data licence, both test results and «suggestion only», with no JSON dump', () => {
  const t = readFileSync(new URL('../models/rased-detector/NOTICE.md', import.meta.url), 'utf8');
  for (const s of ['RF-DETR small', '16 epochs completed', 'VPP', 'CC BY 4.0', 'doi 10.17632/bb7b8vtwry.5', 'Apache-2.0',
    'precision 93.5%, recall 91.9%', '2,985', 'precision 67.7%', '**suggestion only**', 'اقتراح آلي: يؤكده المفتش', 'not tested with']) assert.ok(t.includes(s), s);
  assert.doesNotMatch(t, /[{}]|"per_class"|None of/, 'no JSON dump, no «None of 16 planned epochs»');
  assert.ok(!t.includes(String.fromCharCode(13)), 'stored byte for byte with LF');
});

test('at the installed threshold a pothole at 0.37 is shown and one just below is not', () => {
  const m = { ...M, score_threshold: 0.37 };
  const logit = (p) => Math.log(p / (1 - p));
  const o = outputs([{ box: [0.5, 0.5, 0.2, 0.2], logits: { 1: logit(0.371) } }, { box: [0.2, 0.2, 0.2, 0.2], logits: { 1: logit(0.369) } }]);
  const d = decodeDetections(o.boxes, o.logits, o.n, C, m, 1000, 1000);
  assert.equal(d.length, 1);
  assert.ok(Math.abs(d[0].score - 0.371) < 1e-6);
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
