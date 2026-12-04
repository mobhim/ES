// Phase 3 (prompt 4): why a 3D scan was accepted or rejected. Each failed-check mapping is tested on the gate results of the
// owner's REAL field scans (fixtures/scan-quality-real.json, written by ES-rased scripts/field/scan_reasons.mjs from the
// scans outside the repo: numbers only). No synthetic scan. No real scan fails the depth-spread check, so that mapping is
// checked as text only (said in the Phase 3 report). Thresholds and measurement are unchanged (scan_reasons.mjs checks
// every outcome and depth against the recorded field results).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SCAN_ACCEPTED_AR, SCAN_CHECK_FAIL_AR, SCAN_INPUT_FAIL_AR, SCAN_REJECTED_AR, scanGateLines } from '../js/plausibility.js';
import { scanInputCheck, SCAN_RULES } from '../js/scan3d.js';

const REAL = JSON.parse(readFileSync(new URL('./fixtures/scan-quality-real.json', import.meta.url), 'utf8'));
const asResult = (s) => (s.accepted ? { found: true, rejected: false, max_depth_cm: s.max_depth_cm, quality: { ok: true, checks: s.checks } }
  : { found: false, rejected: true, quality: { ok: false, reason: s.reason, checks: s.checks } });

test('the owner\'s exact lines', () => {
  assert.equal(SCAN_ACCEPTED_AR, 'قُبل المسح: الرصف حول الحفرة مستوٍ وقراءات العمق ثابتة');
  assert.deepEqual(SCAN_CHECK_FAIL_AR, {
    ring_sd: 'الرصف حول الحفرة غير واضح في المسح — اقترب وغطِّ ما حول الحفرة',
    depth_spread: 'قراءات العمق متذبذبة — أعد المسح بحركة أبطأ وإضاءة أفضل',
    rings: 'المسح لا يغطي ما يكفي حول الحفرة — وسّع المسح قليلًا',
  });
});

test('real scans: nine, three accepted; each check that failed on a real scan has its line', () => {
  assert.equal(REAL.length, 9);
  assert.equal(REAL.filter((s) => s.accepted).length, 3);
  const failed = new Set(REAL.flatMap((s) => s.checks.filter((c) => c.pass === false).map((c) => c.check)));
  assert.deepEqual([...failed].sort(), ['ring_sd', 'rings'], 'ring SD and ring coverage fail on real scans; depth spread never does');
});

test('ring SD failed (real scans: ring_noisy and surface_noisy) → «الرصف حول الحفرة غير واضح…», no number', () => {
  const rs = REAL.filter((s) => ['ring_noisy', 'surface_noisy'].includes(s.reason));
  assert.ok(rs.length >= 2);
  for (const s of rs) {
    const l = scanGateLines(asResult(s));
    assert.equal(l.ok, false);
    assert.deepEqual(l.lines, [SCAN_CHECK_FAIL_AR.ring_sd], s.scan);
    assert.doesNotMatch(l.lines.join(' '), /\d/, 'a rejected scan shows no number');
  }
});

test('fewer than three rings (real scan: too_few_rings) → «المسح لا يغطي ما يكفي…»; an unevaluated spread is not a failure', () => {
  const s = REAL.find((x) => x.reason === 'too_few_rings');
  assert.ok(s);
  assert.equal(s.checks.find((c) => c.check === 'depth_spread').pass, null, 'no ring: the spread is not evaluated');
  assert.deepEqual(scanGateLines(asResult(s)).lines, [SCAN_CHECK_FAIL_AR.rings]);
});

test('accepted real scans → the accepted line and the measured values beside their limits', () => {
  for (const s of REAL.filter((x) => x.accepted)) {
    const l = scanGateLines(asResult(s));
    assert.equal(l.ok, true);
    assert.deepEqual(l.lines, [SCAN_ACCEPTED_AR]);
    const sd = s.checks.find((c) => c.check === 'ring_sd');
    assert.ok(l.values_ar.includes(`${sd.value_mm} مم (الحد 10 مم)`), l.values_ar);
    assert.match(l.values_ar, /على 4 من 4 حلقات/);
  }
});

test('input check before measuring (audit A14): non-finite values and non-metre files are refused with their own line', () => {
  assert.equal(scanInputCheck(Float64Array.from([0, 0, 0, NaN, 1, 1])).reason, 'bad_points');
  assert.equal(scanInputCheck(Float64Array.from([0, 0, 0, 200, 0, 150])).reason, 'not_metres');
  assert.equal(scanInputCheck(Float64Array.from([0, 0, 0, 2.5, 0.1, 1.8])).ok, true);
  assert.equal(SCAN_RULES.gate_ring_sd_m, 0.010, 'gate thresholds unchanged');
  assert.equal(SCAN_RULES.gate_depth_spread_m, 0.010);
  assert.equal(SCAN_RULES.gate_min_rings, 3);
  for (const reason of ['bad_points', 'not_metres']) {
    const l = scanGateLines({ rejected: true, quality: { reason, checks: [{ check: 'input', pass: false, reason }] } });
    assert.deepEqual(l.lines, [SCAN_INPUT_FAIL_AR[reason]]);
  }
  assert.deepEqual(scanGateLines({ rejected: true, quality: { reason: 'x', checks: [] } }).lines, [SCAN_REJECTED_AR]);
});

test('detector scope and the box\'s meaning beside every suggestion (Phase 3)', async () => {
  const { DETECTOR_SCOPE_AR, BOX_KIND_AR } = await import('../js/suggestion.js');
  assert.equal(DETECTOR_SCOPE_AR, 'يقترح الحفر فقط؛ الأغطية والعيوب الأخرى ليست ضمن نطاقه');
  assert.match(BOX_KIND_AR, /لموضع الحفرة، لا قياس هندسي/);
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /\$\{BOX_KIND_AR\}\. \$\{DETECTOR_SCOPE_AR\}\. لا يُحلَّل ولا يُسجَّل حتى تؤكده/);
});
