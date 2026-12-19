// Owner, 2026-12-19 (engineering review, item 3): optional inspector fields for depth, diameter (or area) and count in the
// case record; a severity is computed only when a measured depth (3D scan or inspector) and a diameter exist, never from a
// photo; the rule is the PAVER / ASTM D6433 depth × diameter matrix, named as such, with the one note on EXPRO (item 2).
// The cases below are repeated verbatim in ES-rased backend/tests/test_caseloop.py (MeasuredSeverityParity).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as CR from '../js/case-record.js';
import { SEVERITY_NAME_AR, SEVERITY_EXPRO_NOTE_AR, SEVERITY_SOURCE } from '../js/rules.js';

const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const scan = (depthCm, lenCm, widCm, area) => ({ tier: 'engineering', depth_cm: { value: [depthCm - 0.2, depthCm, depthCm + 0.2], method: 'مسح ثلاثي الأبعاد' },
  length_cm: { value: [lenCm - 1, lenCm, lenCm + 1] }, width_cm: { value: [widCm - 1, widCm, widCm + 1] }, area_m2: area });
const photo = { tier: 'basic', length_cm: { value: [40, 45, 50], method: 'x' }, width_cm: { value: [30, 35, 40], method: 'x' }, depth_cm: { value: [3, 4, 5], method: 'x' } };

export const CASES = [
  // [name, inspector_measure input, measure, expected severity, reason, depth source, diameter source]
  ['inspector depth and diameter: 30 mm x 150 mm is low under the matrix (moderate under depth-only bands)', { depth_mm: 30, diameter_mm: 150, count: 2 }, null, 'low', 'matrix', 'inspector', 'inspector'],
  ['inspector 30 mm x 300 mm', { depth_mm: 30, diameter_mm: 300 }, null, 'medium', 'matrix', 'inspector', 'inspector'],
  ['inspector 60 mm x 500 mm', { depth_mm: 60, diameter_mm: 500 }, null, 'high', 'matrix', 'inspector', 'inspector'],
  ['inspector area only: 0.05 m2 is a 252 mm circle', { depth_mm: 20, area_m2: 0.05 }, null, 'low', 'matrix', 'inspector', 'inspector_area'],
  ['over 760 mm: the large-area rule', { depth_mm: 40, diameter_mm: 900, area_m2: 1.3 }, null, 'high', 'large_area_rule', 'inspector', 'inspector'],
  ['below the classification threshold', { depth_mm: 10, diameter_mm: 300 }, null, null, 'below_threshold', 'inspector', 'inspector'],
  ['an accepted scan alone: 56 mm deep, 415 mm across is medium', null, scan(5.6, 42, 41, 0.14), 'medium', 'matrix', 'scan', 'scan'],
  ['the inspector depth wins over the scan', { depth_mm: 20 }, scan(5.6, 42, 41, 0.14), 'low', 'matrix', 'inspector', 'scan'],
  ['diameter without a depth: nothing', { diameter_mm: 300, count: 1 }, null, null, 'needs_measured_depth_and_diameter', null, 'inspector'],
  ['depth without a diameter: nothing', { depth_mm: 40 }, null, null, 'needs_measured_depth_and_diameter', 'inspector', null],
  ['a photo estimate is never read', null, photo, null, 'needs_measured_depth_and_diameter', null, null],
  ['a photo estimate and an inspector diameter: still no depth', { diameter_mm: 300 }, photo, null, 'needs_measured_depth_and_diameter', null, 'inspector'],
];

test('measured severity: only from a measured depth and a diameter, by the PAVER / ASTM D6433 matrix', () => {
  for (const [name, input, measure, sev, reason, dsrc, csrc] of CASES) {
    const r = CR.measuredSeverity({ inspector_measure: CR.inspectorMeasure(input), measure });
    assert.equal(r.severity, sev, name);
    assert.equal(r.reason, reason, name);
    assert.equal(r.depth?.source ?? null, dsrc, name);
    assert.equal(r.diameter?.source ?? null, csrc, name);
    assert.equal(r.standard_ar, SEVERITY_NAME_AR);
    if (reason === 'needs_measured_depth_and_diameter') assert.equal(r.label_ar, CR.NEEDS_MEASURES_AR);
  }
});

test('inspector fields: optional, checked against limits, kept in the case record; the counted severity stays the inspector\'s', () => {
  assert.equal(CR.inspectorMeasure({}), null);
  assert.equal(CR.inspectorMeasure({ depth_mm: '', count: '' }), null);
  assert.deepEqual(CR.inspectorMeasure({ depth_mm: '31.6', diameter_mm: 240, count: 3 }),
    { depth_mm: 32, diameter_mm: 240, area_m2: null, count: 3, method: 'inspector', method_ar: CR.INSPECTOR_METHOD_AR });
  for (const bad of [{ depth_mm: 0 }, { depth_mm: 400 }, { diameter_mm: -5 }, { area_m2: 80 }, { count: 1.5 }, { count: 0 }, { depth_mm: 'abc' }])
    assert.throws(() => CR.inspectorMeasure(bad), RangeError, JSON.stringify(bad));
  const base = { id: 'abcdef12', created_at: '2026-12-19T08:00:00Z', lat: 25.38, lon: 49.58, measure: { tier: 'basic' } };
  const none = CR.newCase({ ...base, inspector_severity: null });
  assert.equal(none.inspector_measure, null);
  assert.equal(none.damage.measured_severity.severity, null);
  const c = CR.newCase({ ...base, inspector_severity: 'high', inspector_measure: CR.inspectorMeasure({ depth_mm: 30, diameter_mm: 150, count: 2 }) });
  assert.equal(c.inspector_measure.count, 2);
  assert.equal(c.damage.measured_severity.severity, 'low');
  assert.equal(c.damage.severity, 'high', 'the inspector\'s choice is the severity that counts');
  const later = CR.setInspectorMeasure(none, { depth_mm: 60, diameter_mm: 500 });
  assert.equal(later.damage.measured_severity.severity, 'high');
  assert.equal(later.damage.severity, null);
});

test('the review step has the optional fields, saves them, and never computes a severity from the photo', () => {
  const app = src('js/app.js');
  assert.match(app, /lg\.textContent = 'قياس المفتش \(اختياري\)'/);
  for (const k of ['depth_mm', 'diameter_mm', 'area_m2', 'count']) assert.ok(app.includes(`['${k}', `), k);
  assert.match(app, /inspector_measure: im\.value,/);
  assert.match(app, /measuredSeverity\(\{ inspector_measure: value, measure: scanShown\(\) \? scanCaseMeasure\(\) : null \}\)/);
  assert.match(app, /const sev = \{ band: null, severity: null, reason: 'no_depth_model' \};/, 'the photo flow sets no severity');
});

test('the severity rule is named PAVER / ASTM D6433 (depth × diameter) with the one EXPRO note; no «جدول PAVER» left', () => {
  assert.equal(SEVERITY_EXPRO_NOTE_AR, 'جدول إكسبرو (عن LTPP) يعتمد العمق وحده؛ نحن نطبق مصفوفة العمق × القطر وفق ASTM D6433');
  assert.match(SEVERITY_SOURCE.name, /ASTM D6433 pothole matrix \(maximum depth x mean diameter\)/);
  assert.match(SEVERITY_SOURCE.not_applied, /EXPRO .*LTPP.*depth-only/);
  assert.ok(src('view.html').includes(`${SEVERITY_EXPRO_NOTE_AR}.`), 'the note in the specifications');
  for (const f of ['js/app.js', 'js/report.js', 'view.html', 'js/real-page.js']) assert.ok(!src(f).includes('جدول PAVER'), f);
});
