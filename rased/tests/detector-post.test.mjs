// js/detector-post.js against the Python reference (sahood-provenance v14/scripts/e5_pipeline.py post()): the fixture
// holds E4's raw outputs and the INT8 feature model's features for a few VALIDATION photos (no test image), made by
// v14/scripts/e5_post_fixture.py (SHA-256 ae7173cd…258c2). The full parity run on 96 test photos is in ES-rased
// docs/detector/E5_PARITY.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { postProcess, head, cropRect, iouXYXY, validPostParams } from '../js/detector-post.js';
import { decodeDetections, validManifest } from '../js/detector.js';

const FX = JSON.parse(readFileSync(new URL('fixtures/detector-post.json', import.meta.url), 'utf8'));
const MAN = JSON.parse(readFileSync(new URL('../models/rased-detector-v14/manifest.json', import.meta.url), 'utf8'));
const HV = JSON.parse(readFileSync(new URL('../models/rased-detector-v14/post/verifier.json', import.meta.url), 'utf8'));
const HP = JSON.parse(readFileSync(new URL('../models/rased-detector-v14/post/photo.json', import.meta.url), 'utf8'));
const sig = (x) => 1 / (1 + Math.exp(-x));

function half(b64) {   // float16 little-endian -> numbers
  const u = new Uint16Array(Uint8Array.from(Buffer.from(b64, 'base64')).buffer), out = new Float32Array(u.length);
  for (let i = 0; i < u.length; i++) {
    const h = u[i], s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023;
    out[i] = e === 0 ? s * 2 ** -14 * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * 2 ** (e - 15) * (1 + f / 1024);
  }
  return out;
}
const run = (c, P = MAN.post.params) => postProcess(c.boxes, c.logits, c.n, c.c, P,
  async (qs) => qs.map((q) => (c.crops[q] ? head(HV, half(c.crops[q])) : 1)), async () => head(HP, half(c.photo)));

test('the fixture covers a cover veto, a de-duplication, two kept boxes, one, and none', () => {
  assert.deepEqual([...new Set(FX.cases.map((c) => c.why))].sort(), ['nms', 'none', 'one', 'two', 'veto']);
  for (const k of Object.keys(FX.params)) assert.equal(MAN.post.params[k], FX.params[k], `manifest param ${k} = the reference's`);
});

test('postProcess equals the Python reference on every query (score within 1e-6) and keeps the same boxes', async () => {
  for (const c of FX.cases) {
    const L = await run(c);
    for (let q = 0; q < c.n; q++) assert.ok(Math.abs(sig(L[q * c.c]) - sig(c.expected_logit0[q])) < 1e-6, `${c.why}/${c.view} query ${q}`);
    for (let q = 0; q < c.n; q++) for (let j = 1; j < c.c; j++) assert.equal(L[q * c.c + j], Math.fround(c.logits[q * c.c + j]), 'other columns untouched');
    const py = Float32Array.from(c.logits); for (let q = 0; q < c.n; q++) py[q * c.c] = c.expected_logit0[q];
    const A = decodeDetections(c.boxes, L, c.n, c.c, MAN, 1000, 800), B = decodeDetections(c.boxes, py, c.n, c.c, MAN, 1000, 800);
    assert.deepEqual(A.map((a) => a.box), B.map((b) => b.box), `${c.why}/${c.view}`);
  }
});

test('the input logits are not modified; suppressed candidates get -30', async () => {
  const c = FX.cases.find((x) => x.why === 'veto' || x.why === 'nms');
  const before = Float32Array.from(c.logits), L = await run(c);
  assert.deepEqual(Float32Array.from(c.logits), before);
  assert.ok([...Array(c.n).keys()].some((q) => L[q * c.c] === -30));
});

test('no candidate: no feature-model call at all', async () => {
  const c = FX.cases.find((x) => x.why === 'none'); let calls = 0;
  await postProcess(c.boxes, c.logits, c.n, c.c, MAN.post.params, async (qs) => { calls++; return qs.map(() => 1); }, async () => { calls++; return 0.5; });
  assert.equal(calls, 0);
});

test('cropRect grows the box by 20% per side, floors / ceils and clips, and refuses a crop under 2 px', () => {
  const b = new Float32Array([0.5, 0.5, 0.2, 0.1, 0.0001, 0.0001, 0.0001, 0.0001]);
  assert.deepEqual(cropRect(b, 0, 1000, 500, 0.2), { x: 360, y: 215, w: 280, h: 70 });
  assert.equal(cropRect(b, 1, 1000, 500, 0.2), null);
  assert.ok(Math.abs(iouXYXY([0, 0, 2, 2], [1, 1, 3, 3]) - 1 / 7) < 1e-12);
});

test('the v14 manifest has a valid post block; a broken one is refused', () => {
  assert.ok(validManifest(MAN) && validPostParams(MAN.post.params));
  assert.equal(MAN.score_threshold, 0.3);
  assert.equal(MAN.logit_classes['3'], 'utility_cover');
  for (const bad of [{ ...MAN.post, schema: 'x' }, { ...MAN.post, params: { ...MAN.post.params, k: 0 } }, { ...MAN.post, verifier: { file: '../x.json', sha256: MAN.post.verifier.sha256 } },
    { ...MAN.post, photo: { file: 'post/photo.json', sha256: 'abc' } }, { ...MAN.post, feature_model: { ...MAN.post.feature_model, dir: '../x' } }]) {
    assert.ok(!validManifest({ ...MAN, post: bad }), JSON.stringify(bad).slice(0, 80));
  }
  assert.ok(!validManifest({ ...MAN, eval: '../secret.json' }));
});
