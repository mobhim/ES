// Measurement gate (js/plausibility.js): photo-only evidence never shows depth, size, area or volume (owner, 2026-12-02);
// the confidence thresholds and physical caps are kept internally (`plausible`) to decide whether a severity band can
// be given from the size seen. The Python port is checked against this file by ES-rased test_parity.py.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, gateMetrics, severityWithoutDepth, DEPTH_HIDDEN_AR, BOTH_HIDDEN_AR, REASON_AR } from '../js/plausibility.js';

const rng = (lo, hi) => ({ lo, mid: (lo + hi) / 2, hi });
const M = { max_depth_cm: rng(3, 12), avg_depth_cm: rng(1, 5), length_cm: rng(40, 80), width_cm: rng(30, 60), area_m2: rng(0.1, 0.3), volume_l: rng(2, 9) };

test('a photo never shows depth, length, width, area or volume, at any confidence', () => {
  for (const conf of [0.9, 0.5, 0.3, 0.15, 0.05, NaN]) {
    const g = gateMetrics(M, conf);
    assert.deepEqual(g.metrics, {}, `confidence ${conf}`);
    assert.deepEqual(g.hidden, ['area_m2', 'avg_depth_cm', 'length_cm', 'max_depth_cm', 'volume_l', 'width_cm']);
    assert.equal(g.depth.shown, false); assert.equal(g.lateral.shown, false);
  }
  assert.equal(gateMetrics(M, 0.9).depth.reason, 'photo_only');
  assert.match(REASON_AR.photo_only, /ليست قياسًا/); assert.doesNotMatch(REASON_AR.photo_only, /PothRGBD/);
  assert.match(BOTH_HIDDEN_AR, /يحتاج مسح ثلاثي الأبعاد للقياس/); assert.match(DEPTH_HIDDEN_AR, /يحتاج مسح ثلاثي الأبعاد للقياس/);
  assert.doesNotMatch(BOTH_HIDDEN_AR + DEPTH_HIDDEN_AR, /قراءة الميل/);
  assert.equal(gateMetrics(null, 0.9).metrics, null);
});

test('internal checks: depth needs confidence 0.3, size the grading floor 0.15; only a plausible size gives a severity input', () => {
  assert.equal(LIMITS.depth.minConfidence, 0.3);
  assert.equal(LIMITS.lateral.minConfidence, 0.15);
  assert.ok(gateMetrics(M, 0.3).depth.plausible);
  const g = gateMetrics(M, 0.15);
  assert.equal(g.depth.plausible, false); assert.equal(g.depth.reason, 'low_confidence');
  assert.ok(g.lateral.plausible);
  assert.deepEqual(g.severity_metrics, { length_cm: M.length_cm, width_cm: M.width_cm });
  assert.equal(gateMetrics(M, 0.075).lateral.reason, 'low_confidence');
  assert.equal(gateMetrics(M, 0.075).severity_metrics, null);
  assert.equal(gateMetrics(M, NaN).depth.reason, 'low_confidence');
});

test('caps: depth 30 cm, size one lane (360 cm), lower bound by its value', () => {
  assert.equal(LIMITS.depth.capCm, 30);
  assert.equal(LIMITS.lateral.capCm, 360);
  assert.ok(gateMetrics({ ...M, max_depth_cm: rng(5, 30) }, 0.5).depth.plausible);
  assert.equal(gateMetrics({ ...M, max_depth_cm: rng(5, 30.1) }, 0.5).depth.reason, 'implausible');
  assert.equal(gateMetrics({ ...M, max_depth_cm: { lo: 31, mid: 31, hi: 31, lowerBound: true } }, 0.5).depth.reason, 'implausible');
  const g = gateMetrics({ ...M, width_cm: rng(100, 400) }, 0.5);
  assert.equal(g.lateral.reason, 'implausible');
  assert.ok(g.depth.plausible && !g.lateral.plausible && g.severity_metrics === null);
});

test('severity without depth spans every depth row of PAVER', () => {
  const band = (lo, hi) => { const b = severityWithoutDepth({ length_cm: rng(lo, hi), width_cm: rng(lo, hi) }); return [b.from, b.to]; };
  assert.deepEqual(band(15, 15), ['low', 'medium']);
  assert.deepEqual(band(30, 30), ['low', 'medium']); // 200–460 mm: L, M, M over the depth rows
  assert.deepEqual(band(60, 60), ['medium', 'high']);
  assert.deepEqual(band(90, 90), ['medium', 'high']);
  assert.deepEqual(band(8, 8), ['below', 'below']);
  assert.equal(severityWithoutDepth({ max_depth_cm: rng(1, 2) }), null);

});
