// js/detector.js resizeLinear against cv2.resize(INTER_LINEAR) of the OpenCV build the E5 reference ran on (5.1.0): the
// fixture holds small synthetic images from a seeded generator (no photo), made by sahood-provenance
// v14/scripts/e5_resize_fixture.py. ES-rased docs/detector/E5_PARITY.md has the check on the 96 parity photos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resizeLinear, validManifest } from '../js/detector.js';

const FX = JSON.parse(readFileSync(new URL('fixtures/detector-resize.json', import.meta.url), 'utf8'));
const MAN = JSON.parse(readFileSync(new URL('../models/rased-detector-v14/manifest.json', import.meta.url), 'utf8'));
const V13 = JSON.parse(readFileSync(new URL('../models/rased-detector/manifest.json', import.meta.url), 'utf8'));
const bytes = (b64) => Uint8Array.from(Buffer.from(b64, 'base64'));

test('resizeLinear equals OpenCV INTER_LINEAR byte for byte on the upscale-to-512 case (the detector input path)', () => {
  const c = FX.cases.find((k) => k.W === 512);
  const out = resizeLinear(bytes(c.rgba_b64), c.w, { x: 0, y: 0, w: c.w, h: c.h }, c.W, c.H);
  assert.equal(createHash('sha256').update(out).digest('hex'), c.cv2_sha256);
});

// The synthetic images are half raw noise, so they hit rounding ties far more often than photos: up to 2.4% of values
// here (a 12 x 10 image enlarged), about 5 in 10,000 on the 96 parity photos at 224 x 224 (E5_PARITY.md).
test('resizeLinear on small up- and downscales: every value within 1 of OpenCV, ties only (under 3%)', () => {
  assert.equal(FX.opencv, '5.1.0');
  for (const c of FX.cases.filter((k) => k.cv2_b64)) {
    const ref = bytes(c.cv2_b64), out = resizeLinear(bytes(c.rgba_b64), c.w, { x: 0, y: 0, w: c.w, h: c.h }, c.W, c.H);
    assert.equal(out.length, ref.length);
    let off = 0;
    for (let i = 0; i < ref.length; i++) { const d = Math.abs(out[i] - ref[i]); assert.ok(d <= 1, `${c.w}x${c.h}->${c.W}x${c.H} at ${i}: ${out[i]} vs ${ref[i]}`); off += d; }
    assert.ok(off <= 0.03 * ref.length, `${c.w}x${c.h}->${c.W}x${c.H}: ${off} of ${ref.length} differ`);
  }
});

test('a rectangle of a larger image resizes like the same pixels cut out first (the crop path)', () => {
  const c = FX.cases[0], px = bytes(c.rgba_b64), r = { x: 5, y: 7, w: 30, h: 41 };
  const cut = new Uint8Array(r.w * r.h * 4);
  for (let y = 0; y < r.h; y++) cut.set(px.subarray(((r.y + y) * c.w + r.x) * 4, ((r.y + y) * c.w + r.x + r.w) * 4), y * r.w * 4);
  assert.deepEqual(resizeLinear(px, c.w, r, 24, 24), resizeLinear(cut, r.w, { x: 0, y: 0, w: r.w, h: r.h }, 24, 24));
});

test('only v14 asks for the OpenCV resampling; v13 keeps the browser resize it was installed with', () => {
  assert.equal(MAN.resample, 'cv2_linear');
  assert.equal(V13.resample, undefined);
  assert.ok(validManifest(MAN) && validManifest(V13));
  assert.equal(validManifest({ ...MAN, resample: 'bicubic' }), false);
});
