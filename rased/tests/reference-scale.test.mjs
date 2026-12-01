// Reference-object scale (js/reference-scale.js): the A4 homography recovers known lengths on the road plane under a
// tilted camera, the ruler and the depth ruler give exact lengths in the simple case, every number carries an error
// from the tap uncertainty, and nothing is returned when the reference is unusable. Geometry built here is test input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../js/reference-scale.js';

// A camera looking down at the road at an angle: a fixed projective map from plane centimetres to image pixels.
const CAM = [7.2, 1.1, 300, -0.6, 4.1, 180, 0.0009, 0.0041, 1];
const img = (p) => R.applyH(CAM, p);
const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b} (±${tol})`);

test('homography: four points map exactly, and the inverse map returns them', () => {
  const src = [[0, 0], [10, 0], [10, 5], [0, 5]], dst = src.map(img);
  const H = R.homography(dst, src);
  for (const p of [[0, 0], [10, 5], [3, 2], [20, -4]]) { const q = R.applyH(H, img(p)); near(q[0], p[0], 1e-6); near(q[1], p[1], 1e-6); }
  assert.equal(R.homography([[0, 0], [1, 1], [2, 2], [3, 3]], src), null, 'collinear points give no homography');
});

test('A4: corners in any order; length and width of a known rectangle under perspective, within a few millimetres', () => {
  const sheet = [[0, 0], [29.7, 0], [29.7, 21], [0, 21]].map(img);
  const shuffled = [sheet[2], sheet[0], sheet[3], sheet[1]];
  // a 62 × 38 cm pothole beside the sheet
  const length = [[40, 5], [102, 5]].map(img), width = [[70, -10], [70, 28]].map(img);
  const m = R.measureWithA4(shuffled, length, width);
  near(m.length_cm.value[1], 62, 0.3); near(m.width_cm.value[1], 38, 0.3);
  assert.equal(m.length_cm.method, 'ورقة A4 مع تصحيح المنظور');
  assert.ok(m.length_cm.value[0] < 62 && 62 < m.length_cm.value[2], 'the true length is inside the error range');
  assert.ok(m.length_cm.error_cm > 0 && m.length_cm.confidence > 0.3 && m.length_cm.confidence <= R.POLICY.cap.a4);
  assert.deepEqual(m.reference, { kind: 'a4', size_cm: [21, 29.7] });
  // without the correction the same pixels would give a wrong answer: the sheet's own long edge in pixels
  const naive = Math.hypot(length[0][0] - length[1][0], length[0][1] - length[1][1]) / (Math.hypot(sheet[0][0] - sheet[1][0], sheet[0][1] - sheet[1][1]) / 29.7);
  assert.ok(Math.abs(naive - 62) > 2, `perspective matters here (naive ${naive.toFixed(1)} cm)`);
});

test('A4: a larger tap uncertainty widens the range and lowers the confidence; a far pothole is flagged', () => {
  const sheet = [[0, 0], [29.7, 0], [29.7, 21], [0, 21]].map(img), length = [[40, 5], [102, 5]].map(img);
  const a = R.measureWithA4(sheet, length, null, 2), b = R.measureWithA4(sheet, length, null, 8);
  assert.ok(b.length_cm.error_cm > a.length_cm.error_cm && b.length_cm.confidence < a.length_cm.confidence);
  assert.equal(a.width_cm, null);
  const far = R.measureWithA4(sheet, [[300, 5], [362, 5]].map(img), null);
  assert.ok(far.warnings_ar.some((w) => /بعيدة عن الورقة/.test(w)));
});

test('A4: unusable corners give nothing (three points, a crossed quad, a sheet too small to see)', () => {
  assert.equal(R.measureWithA4([[0, 0], [10, 0], [10, 10]], null, null), null);
  assert.equal(R.orderCorners([[0, 0], [100, 0], [50, 10], [50, 5]]), null);
  assert.equal(R.measureWithA4([[0, 0], [20, 0], [20, 14], [0, 14]], [[0, 0], [5, 0]], null), null);
});

test('ruler: exact in a straight-down photo, no perspective correction claimed, confidence capped lower than A4', () => {
  const ruler = [[100, 400], [400, 400]];                 // a 30 cm ruler: 10 px per cm
  const m = R.measureWithRuler(ruler, 30, [[100, 200], [620, 200]], [[300, 100], [300, 480]]);
  near(m.length_cm.value[1], 52, 0.01); near(m.width_cm.value[1], 38, 0.01);
  assert.equal(m.length_cm.method, 'مسطرة بطول معلوم (بلا تصحيح منظور)');
  assert.ok(m.length_cm.confidence <= R.POLICY.cap.ruler && R.POLICY.cap.ruler < R.POLICY.cap.a4);
  assert.ok(m.warnings_ar.some((w) => /بلا تصحيح منظور/.test(w)));
  assert.equal(R.measureWithRuler(ruler, 0, [[0, 0], [1, 1]], null), null);
  assert.equal(R.measureWithRuler([[0, 0], [10, 0]], 30, [[0, 0], [1, 1]], null), null, 'a ruler of a few pixels is refused');
});

test('depth: only from a vertical ruler in the photo, with its error; otherwise not measurable', () => {
  // marks 10 cm apart are 120 px apart; surface line to bottom is 78 px → 6.5 cm
  const d = R.depthFromRuler([[500, 100], [500, 220]], 10, [500, 300], [500, 378]);
  near(d.depth_cm.value[1], 6.5, 0.01);
  assert.equal(d.depth_cm.method, 'مسطرة في الصورة');
  assert.ok(d.depth_cm.value[0] < 6.5 && d.depth_cm.value[2] > 6.5 && d.depth_cm.error_cm > 0);
  assert.equal(R.depthFromRuler(null, 10, [0, 0], [0, 5]), null);
  assert.equal(R.depthFromRuler([[500, 100], [500, 220]], 10, [500, 300], null), null);
  assert.equal(R.fieldAr(null), 'غير قابل للقياس');
  assert.match(R.fieldAr(d.depth_cm), /^6\.5 سم \(± /);
});

test('policy: the caps and the tap uncertainty are policy settings, not measured accuracy', () => {
  assert.equal(R.POLICY.kind, 'policy');
  assert.deepEqual(Object.keys(R.METHOD_AR), ['a4', 'ruler', 'depth_ruler']);
});
