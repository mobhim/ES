// The agent's two measuring tools (estimate_depth, measure_geometry) run only on an imported 3D scan (owner, 2026-12-02).
// With a photo only the trace shows them skipped, «قياس من مسح ثلاثي الأبعاد (غير متاح لصورة فقط)», reason «يحتاج مسح
// ثلاثي الأبعاد»; with a scan the page sends the scan's measured numbers and the trace shows «قياس من مسح ثلاثي الأبعاد».
// A severity from scan numbers has its own label; only the inspector's choice counts in both cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NEEDS_SCAN_AR, SCAN_TOOL_AR, SCAN_TOOL_PHOTO_ONLY_AR, SCAN_SEVERITY_AR, PRELIM_SEVERITY_AR, SCAN_TOOLS, scanBlock } from '../js/plausibility.js';
import { agentPhases, normalizeAgent } from '../js/timeline.js';

const src = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const step = (tool, phase, summary_ar, extra = {}) => ({ tool, phase, ok: true, attention: false, summary_ar, ...extra });
const phases = (steps) => ['quality', 'detect', 'measure', 'report'].map((phase) => {
  const mine = steps.filter((s) => s.phase === phase);
  return { phase, state: mine.length ? 'done' : 'skipped', tools: mine.map((s) => s.tool) };
});
const SKIP = [{ tools: ['estimate_depth', 'measure_geometry'], phase: 'measure', name_ar: SCAN_TOOL_PHOTO_ONLY_AR, reason_ar: NEEDS_SCAN_AR }];

test('the words', () => {
  assert.equal(NEEDS_SCAN_AR, 'يحتاج مسح ثلاثي الأبعاد');
  assert.equal(SCAN_TOOL_PHOTO_ONLY_AR, 'قياس من مسح ثلاثي الأبعاد (غير متاح لصورة فقط)');
  assert.equal(SCAN_TOOL_AR, 'قياس من مسح ثلاثي الأبعاد');
  assert.equal(SCAN_SEVERITY_AR, 'مبني على قياس من مسح ثلاثي الأبعاد — يؤكده المفتش');
  assert.equal(PRELIM_SEVERITY_AR, 'تقدير أولي — يؤكده المفتش');
  assert.deepEqual(SCAN_TOOLS, ['estimate_depth', 'measure_geometry']);
});

test('a photo only: the measure phase shows the two tools skipped, by their shown name and with the reason', () => {
  const steps = [step('check_capture_quality', 'quality', 'الصورة صالحة للتحليل'), step('detect_damage', 'detect', 'حفرة · تحديد المستخدم'),
    step('classify_severity', 'report', `متوسطة (من المساحة ونوع الضرر فقط) · ${PRELIM_SEVERITY_AR}`), step('compose_report', 'report', 'مسودة تقرير مكتمل')];
  const resp = normalizeAgent({ evidence: 'photo', skipped_tools: SKIP, steps, phases: phases(steps), report: { defects: [{ type: 'pothole' }] } });
  const m = agentPhases(resp).find((p) => p.phase === 'measure');
  assert.deepEqual(m, { phase: 'measure', state: 'skipped', detail: NEEDS_SCAN_AR, tools: [SCAN_TOOL_PHOTO_ONLY_AR] });
  const shown = agentPhases(resp).flatMap((p) => p.tools).join(' ');
  assert.ok(!shown.includes('estimate_depth') && !shown.includes('measure_geometry'));
  assert.equal(resp.steps.length, 4);
});

test('a reply from a server or a recording older than the rule is shown the same way', () => {
  const steps = [step('check_capture_quality', 'quality', 'الصورة صالحة للتحليل'), step('detect_damage', 'detect', 'حفرة · تحديد مسبق'),
    step('estimate_depth', 'measure', 'إشارة عمق واضحة'), step('measure_geometry', 'measure', 'أقصى عمق 4.8–13.3 سم · ثقة متوسطة'),
    step('classify_severity', 'report', 'متوسطة (مؤقت)'), step('compose_report', 'report', 'مسودة تقرير مكتمل')];
  const resp = normalizeAgent({ steps, phases: phases(steps), report: { defects: [{ type: 'pothole' }] } });   // no `evidence` field at all
  assert.equal(resp.evidence, 'photo');
  assert.deepEqual(resp.steps.map((s) => s.tool), ['check_capture_quality', 'detect_damage', 'classify_severity', 'compose_report']);
  assert.deepEqual(resp.skipped_tools, SKIP);
  const m = agentPhases(resp).find((p) => p.phase === 'measure');
  assert.deepEqual([m.state, m.detail, m.tools], ['skipped', NEEDS_SCAN_AR, [SCAN_TOOL_PHOTO_ONLY_AR]]);
  assert.ok(!JSON.stringify(agentPhases(resp)).includes('13.3'), 'a photo depth from an old reply is not shown');
});

test('a subsurface void on a photo keeps its own line, with the reason', () => {
  const steps = [step('check_capture_quality', 'quality', 'ok'), step('detect_damage', 'detect', 'تجويف تحت السطح'), step('classify_severity', 'report', 'عالية'), step('compose_report', 'report', 'مسودة')];
  const m = agentPhases(normalizeAgent({ evidence: 'photo', skipped_tools: SKIP, steps, phases: phases(steps), report: { defects: [{ type: 'subsurface_void' }] } })).find((p) => p.phase === 'measure');
  assert.equal(m.detail, `لا قياس: عمق التجويف مخفي تحت السطح · ${NEEDS_SCAN_AR}`);
  assert.deepEqual(m.tools, [SCAN_TOOL_PHOTO_ONLY_AR]);
});

test('a 3D scan: the two tools ran and are shown under one name, with the scan line', () => {
  const steps = [step('check_capture_quality', 'quality', 'ok'), step('detect_damage', 'detect', 'حفرة'),
    step('estimate_depth', 'measure', 'من مسح ثلاثي الأبعاد · 182000 نقطة', { tool_ar: SCAN_TOOL_AR }),
    step('measure_geometry', 'measure', 'من مسح ثلاثي الأبعاد: أقصى عمق 5.6–6.8 سم', { tool_ar: SCAN_TOOL_AR }),
    step('classify_severity', 'report', `متوسطة · ${SCAN_SEVERITY_AR}`), step('compose_report', 'report', 'مسودة تقرير مكتمل')];
  const raw = { evidence: 'scan', skipped_tools: [], steps, phases: phases(steps), report: { defects: [{ type: 'pothole' }] } };
  const resp = normalizeAgent(raw);
  assert.equal(resp, raw, 'a scan reply is left as it is');
  const m = agentPhases(resp).find((p) => p.phase === 'measure');
  assert.deepEqual(m, { phase: 'measure', state: 'done', detail: 'من مسح ثلاثي الأبعاد: أقصى عمق 5.6–6.8 سم', tools: [SCAN_TOOL_AR] });
  assert.ok(agentPhases(resp).find((p) => p.phase === 'report').tools.includes('classify_severity'));
});

test('the scan block the agent is sent: the scan numbers, or nothing', () => {
  assert.equal(scanBlock(null), null);
  assert.equal(scanBlock(undefined), null);
  assert.equal(scanBlock({ found: false, area_m2: 0.001 }), null);
  const sc = { found: true, method: 'scan3d', max_depth_cm: [5.613, 6.2, 6.787], length_cm: 48.04, width_cm: 35.52, area_m2: 0.13124, volume_l: 4.853,
    cell_cm: 1.2, plane_sd_mm: 2.999, points: 182000, sha256: 'cd'.repeat(32), file: 'pothole.ply', inPothole: new Uint8Array(4), rules: {} };
  assert.deepEqual(scanBlock(sc), { max_depth_cm: [5.61, 6.2, 6.79], length_cm: 48, width_cm: 35.5, area_m2: 0.1312, volume_l: 4.85,
    cell_cm: 1.2, plane_sd_mm: 3, points: 182000, sha256: 'cd'.repeat(32) });
  assert.deepEqual(Object.keys(scanBlock(sc)).sort(), ['area_m2', 'cell_cm', 'length_cm', 'max_depth_cm', 'plane_sd_mm', 'points', 'sha256', 'volume_l', 'width_cm']);
});

test('wiring: the bundle carries the scan block, and every agent reply goes through normalizeAgent', () => {
  assert.match(src('agent-client.js'), /scan: scanBlock\(s\.scanMeasure\),/);
  const app = src('app.js');
  assert.match(app, /state\.agent = normalizeAgent\(await agentApi\.analyzeWithAgent\(bundle\)\);/);
  assert.match(app, /const a = normalizeAgent\(\{\s*\.\.\.a0, evidence: 'photo',/);
  assert.equal((app.match(/state\.agent = /g) || []).length, 2, 'the server reply and the recorded replay: both normalized');
});
