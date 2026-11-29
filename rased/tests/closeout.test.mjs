import test from 'node:test';
import assert from 'node:assert/strict';
import { compareCloseout, closeoutStats, closeoutSummaryAr } from '../js/closeout.js';
import { mergeReports, priority, haversineM } from '../js/cases.js';

test('close-out: inside the range, signed error against the middle', () => {
  const c = compareCloseout({ max_depth_cm: [2, 4.5, 9], mix_kg: [20, 60] }, 7, 35);
  assert.equal(c.depth.within_range, true);
  assert.equal(c.depth.error_cm, -2.5);
  assert.equal(c.depth.error_pct, -36);
  assert.equal(c.mix.within_range, true);
  assert.match(closeoutSummaryAr(c), /داخل النطاق/);
});

test('close-out: outside the range is said so; stats summarise the log', () => {
  const a = compareCloseout({ max_depth_cm: [2, 4.5, 9] }, 12, null);
  assert.equal(a.depth.within_range, false);
  assert.equal(a.mix, null);
  const s = closeoutStats([{ comparison: a }, { comparison: compareCloseout({ max_depth_cm: [2, 4.5, 9] }, 4.5, null) }]);
  assert.equal(s.depth.n, 2);
  assert.equal(s.depth.within_range_pct, 50);
  assert.equal(s.depth.median_abs_error_pct, 31); // |−62.5| and 0 → median 31.25
});

test('cases: reports within 8 m merge, the worst severity wins, priority rises', () => {
  const at = (id, dLatM, sev, t) => ({ id, lat: 25.3757 + dLatM / 111320, lon: 49.5734, severity: sev, created_at: t });
  const cases = mergeReports([at('a', 0, 'low', '1'), at('b', 5, 'high', '2'), at('c', 30, 'medium', '3')], 8);
  assert.equal(cases.length, 2);
  const big = cases.find((c) => c.count === 2);
  assert.equal(big.severity, 'high');
  assert.equal(big.priority, priority('high', 2));
  assert.ok(priority('high', 2) > priority('high', 1));
  assert.ok(Math.abs(haversineM(25, 49, 25 + 1 / 111320 * 100, 49) - 100) < 1);
});
