// Severity from a photo is a first estimate (owner, 2026-12-02, after the Al-Ahsa field test: 11 of 11 multi-angle sites got
// different labels across angles). The severity that counts — case record, map cases, statistics — is the inspector's choice;
// until the inspector chooses it is «بانتظار تأكيد المفتش». No depth model and no depth-map box proposer ship.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PRELIM_SEVERITY_AR, PENDING_INSPECTOR_AR, SEVERITY_CHOICES, countedSeverity, countedSeverityAr } from '../js/plausibility.js';
import * as CR from '../js/case-record.js';
import { localPhases } from '../js/timeline.js';
import { CONFIG } from '../js/config.js';

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('the words, the same as the backend', () => {
  assert.equal(PRELIM_SEVERITY_AR, 'تقدير أولي — يؤكده المفتش');
  assert.equal(PENDING_INSPECTOR_AR, 'بانتظار تأكيد المفتش');
  assert.deepEqual(SEVERITY_CHOICES, ['low', 'medium', 'high']);
  assert.equal(countedSeverityAr(null), PENDING_INSPECTOR_AR);
  assert.match(countedSeverityAr('high'), /عالية \(اختيار المفتش\)/);
});

test('only the inspector\'s choice counts; a photo severity never does', () => {
  assert.equal(countedSeverity({ severity: 'high' }), null);
  assert.equal(countedSeverity({ severity: 'high', inspector_severity: 'low' }), 'low');
  assert.equal(countedSeverity({ inspector_severity: 'below' }), null, 'the inspector picks low, medium or high');
  assert.equal(countedSeverity(null), null);
});

test('case record: the counted severity is the inspector\'s; the photo estimate is kept apart and labelled', () => {
  const base = { id: 'aaaaaaaa-1111', created_at: '2026-12-02T08:00:00.000Z', lat: 25.38, lon: 49.587, damage_class: 'pothole' };
  const photo = { top: 'medium', band: { from: 'medium', to: 'high' }, reason: 'area_only', label_ar: PRELIM_SEVERITY_AR };
  const waiting = CR.newCase({ ...base, severity: null, inspector_severity: null, photo_severity: photo });
  assert.equal(waiting.damage.severity, null);
  assert.equal(waiting.damage.severity_ar, PENDING_INSPECTOR_AR);
  assert.deepEqual(waiting.damage.photo_estimate, photo);
  const chosen = CR.newCase({ ...base, severity: 'high', inspector_severity: 'high', photo_severity: photo });
  assert.equal(chosen.damage.severity, 'high');
  // an older report that only carries the photo's severity in `severity` does not count either
  assert.equal(CR.newCase({ ...base, severity: 'high' }).damage.severity, null);
});

test('reports saved before the rule: the photo severity moves to photo_severity and stops counting', async () => {
  const store = new Map([['rased.reports.v1', JSON.stringify([{ id: 'old', lat: 1, lon: 2, severity: 'high' },
    { id: 'new', lat: 1, lon: 2, severity: 'low', inspector_severity: 'low', photo_severity: null }])]]);
  globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  const { myReports } = await import('../js/device-store.js');
  const [old, neu] = myReports();
  assert.equal(old.severity, null); assert.equal(old.inspector_severity, null);
  assert.deepEqual(old.photo_severity, { top: 'high', band: null, reason: null, label_ar: PRELIM_SEVERITY_AR });
  assert.equal(neu.severity, 'low');
});

test('screen, card, PDF and timeline label a photo severity; the counted line says who decides', async () => {
  const { reportTexts } = await import('../js/report.js');
  const s = { severity: { top: 'high', band: { from: 'medium', to: 'high' }, reason: 'area_only' }, bandAr: 'متوسطة إلى عالية', result: { weakSignal: false },
    metrics: {}, gate: { depth: { shown: false }, lateral: { shown: false, plausible: true }, hidden: ['max_depth_cm'] }, surface: {} };
  const t = reportTexts(s);
  assert.ok(t.title.endsWith(PRELIM_SEVERITY_AR));
  assert.equal(t.counted_ar, `الخطورة المعتمدة: ${PENDING_INSPECTOR_AR}`);
  assert.equal(reportTexts({ ...s, inspectorSeverity: 'medium' }).counted_ar, 'الخطورة المعتمدة: متوسطة (اختيار المفتش)');
  assert.ok(!reportTexts({ ...s, result: { weakSignal: true } }).title.includes(PRELIM_SEVERITY_AR), 'no severity, no label');
  const ph = localPhases({ quality: { checks: [] }, postChecks: [], result: {}, metrics: {}, severity: s.severity, gate: s.gate, scale: { confidence: 0.5 }, surface: {} },
    { bandAr: () => 'متوسطة إلى عالية', confidenceAr: () => '' });
  assert.ok(ph.find((p) => p.phase === 'report').detail.endsWith(PRELIM_SEVERITY_AR));
  // the PDF prints the counted line next to the photo estimate
  assert.match(src('../js/report-pdf.js'), /M\.damage\.counted_ar/);
});

test('the page: an inspector choice in the review step, saved as the severity that counts; map pins use it', () => {
  const app = src('../js/app.js');
  assert.match(app, /severity: state\.inspectorSeverity \|\| null/);
  assert.match(app, /photo_severity: top \|\| sev\.band \? \{ top, band:/);
  assert.match(app, /id = 'inspSev'/);
  const nav = src('../nav-link.js');
  assert.match(nav, /var s = r\.inspector_severity;/);
  assert.doesNotMatch(nav, /'بلا تصنيف'/);
});

test('no depth model and no depth-map box proposer ship (licence fix F1)', () => {
  assert.equal(CONFIG.AUTO_PROPOSE, undefined);
  assert.equal(CONFIG.MODEL_ID, undefined);
  for (const f of ['../js/autobox.js', '../js/fast-depth.js', '../js/depth-core.js', '../js/depth-worker.js', '../models/depth-anything-v2-small']) {
    assert.equal(existsSync(new URL(f, import.meta.url)), false, f);
  }
});
