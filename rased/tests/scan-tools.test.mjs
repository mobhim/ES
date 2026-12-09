// The agent's two measuring tools (estimate_depth, measure_geometry) run only on an imported 3D scan (owner, 2026-12-02).
// With a photo only the trace shows them skipped, «قياس من مسح ثلاثي الأبعاد (غير متاح لصورة فقط)», reason «يحتاج مسح
// ثلاثي الأبعاد»; with a scan the page sends the scan's measured numbers and the trace shows «قياس من مسح ثلاثي الأبعاد».
// A severity from scan numbers has its own label; only the inspector's choice counts in both cases.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NEEDS_SCAN_AR, SCAN_TOOL_AR, SCAN_TOOL_PHOTO_ONLY_AR, SCAN_SEVERITY_AR, PRELIM_SEVERITY_AR, SCAN_TOOLS, scanBlock,
  NO_COST_SCAN_AR, SCAN_REJECTED_AR, SCAN_REJECT_WHY_AR, scanMetrics, scanSeverity, shownSeverity, scanPickedAr } from '../js/plausibility.js';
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
  // the demo's recorded agent replay was removed with the depth model (owner decision D2, 2026-12-09)
  assert.doesNotMatch(app, /replayAgent/);
  // (a reset to null, when the evidence changes, is not a reply)
  assert.equal((app.match(/state\.agent = (?!null)/g) || []).length, 1, 'the server reply, normalized');
  assert.match(app, /state\.agent = null;\s+\/\/ an agent answer given before this import was about other evidence/);
});

// ---- with a scan: the severity on the device follows the scan under its own label, and no cost is shown (owner, 2026-12-02) ----
const SC = { found: true, method: 'scan3d', reference: 'local_ring', ring: { inner_cm: 35.2, outer_cm: 70.2, points: 20411, sectors: 12, sd_mm: 2.72, residual_sd_mm: 3.4 },
  max_depth_cm: [5.6, 6.2, 6.8], length_cm: 48, width_cm: 35.5, area_m2: 0.1312, volume_l: 4.85, cell_cm: 1.2, plane_sd_mm: 3, points: 182000, sha256: 'cd'.repeat(32), file: 'pothole.obj' };
const PHOTO_SEV = { top: 'high', band: { from: 'medium', to: 'high' }, reason: 'area_only' };
const STATE = { severity: PHOTO_SEV, bandAr: 'متوسطة', result: { weakSignal: false }, metrics: {}, surface: {},
  gate: { depth: { shown: false }, lateral: { shown: false, plausible: true }, hidden: ['max_depth_cm', 'length_cm', 'width_cm', 'area_m2', 'volume_l'] } };

test('the words for no cost and for a rejected scan', () => {
  assert.equal(NO_COST_SCAN_AR, 'لا تُعرض كلفة: أسعار الوحدات افتراضات عرض وليست بدقة قياس المسح');
  assert.equal(SCAN_REJECTED_AR, 'المسح غير صالح للقياس — أعد المسح أقرب وبمساحة أصغر');
  for (const k of ['ring_noisy', 'surface_noisy', 'depth_unstable', 'too_few_rings', 'no_ring']) {
    assert.ok(SCAN_REJECT_WHY_AR[k], k);
    assert.doesNotMatch(SCAN_REJECT_WHY_AR[k], /\d/, 'the reason is in words: a rejected scan shows no number');
  }
  assert.doesNotMatch(SCAN_REJECTED_AR, /\d/);
});

test('severity from the scan: the same ends as the agent, its own label, never for a void or a rejected scan', () => {
  assert.deepEqual(scanMetrics(SC), { max_depth_cm: { lo: 5.6, mid: 6.2, hi: 6.8 }, length_cm: { lo: 46.8, mid: 48, hi: 49.2 }, width_cm: { lo: 34.3, mid: 35.5, hi: 36.7 },
    area_m2: { lo: 0.1312, mid: 0.1312, hi: 0.1312 }, volume_l: { lo: 4.85, mid: 4.85, hi: 4.85 } });
  const sv = scanSeverity(SC);      // the agent's own test gives medium for the same numbers (backend tests/test_agent.py)
  assert.deepEqual(sv, { band: { from: 'medium', to: 'medium', single: true }, severity: 'medium', top: 'medium', reason: 'scan', label_ar: SCAN_SEVERITY_AR });
  assert.equal(shownSeverity({ severity: PHOTO_SEV, scanMeasure: SC }).reason, 'scan');
  assert.equal(shownSeverity({ severity: PHOTO_SEV, scanMeasure: null }), PHOTO_SEV);
  assert.equal(shownSeverity({ severity: PHOTO_SEV, scanMeasure: SC, surfaceInfo: { cls: 'subsurface_void' } }), PHOTO_SEV, 'a void: the scan of its opening does not grade it');
  const rejected = { found: false, rejected: true, quality: { ok: false, reason: 'ring_noisy' }, file: 'big.obj', sha256: 'ab'.repeat(32) };
  assert.equal(scanBlock(rejected), null);       // the agent gets no scan: photo-only flow
  assert.equal(scanMetrics(rejected), null);
  assert.equal(scanSeverity(rejected), null);
  assert.equal(shownSeverity({ severity: PHOTO_SEV, scanMeasure: rejected }), PHOTO_SEV);
  assert.equal(scanSeverity({ found: false, area_m2: 0 }), null);
});

test('which depression was measured: said in words, a warning when it is not the largest, and sent to the agent', () => {
  const one = { ...SC, picked: { rank: 1, candidates: 1, distance_cm: 32, at: [0.6, 0.5], larger_skipped: [] } };
  assert.equal(scanPickedAr(one), 'الانخفاض المقيس: الانخفاض الوحيد الظاهر في المسح، مركزه على بعد 32 سم من مركز المسح، وطوله 48 سم وعرضه 35.5 سم.');
  assert.match(scanPickedAr({ ...one, picked: { ...one.picked, candidates: 3 } }), /^الانخفاض المقيس: أكبر انخفاض في المسح \(من 3 انخفاضات ظاهرة فيه\)،/);
  const second = { ...SC, picked: { rank: 2, candidates: 4, distance_cm: 32, at: [0.6, 0.5], larger_skipped: [{ rank: 1, area_m2: 1.9, distance_cm: 140, why: 'no_ring' }] } };
  const w = scanPickedAr(second);
  assert.match(w, /^تنبيه: الانخفاض المقيس هو ثاني أكبر انخفاض في المسح لا الأكبر، مركزه على بعد 32 سم من مركز المسح/);
  assert.match(w, /أكبر انخفاض \(مساحته 1\.9 م²، على بعد 140 سم من المركز\) استُبعد لأن المسح لا يحيط به من كل الجهات/);
  assert.match(w, /تحقّق من المنظر العلوي أن المظلّل بالأحمر هو الحفرة المقصودة\.$/);
  assert.match(scanPickedAr({ ...second, picked: { ...second.picked, larger_skipped: [{ rank: 1, area_m2: 0.4, distance_cm: 90, why: 'no_pothole' }] } }), /استُبعد لأنه ليس انخفاضًا عن الرصف المحيط به/);
  assert.equal(scanPickedAr({ found: false, rejected: true }), '');
  assert.equal(scanPickedAr(SC), '', 'a result from before the rule says nothing rather than guess');
  assert.deepEqual([scanBlock(second).picked_rank, scanBlock(second).candidates, scanBlock(second).centre_distance_cm], [2, 4, 32]);
  assert.ok(!('picked_rank' in scanBlock(SC)));
  const app = src('app.js');
  assert.match(app, /\.\.\.scanPickedNodes\(s, p\),/);
  assert.match(app, /const line = p\(text, s\.picked\.rank > 1 \? 'refbox-warn' : ''\); line\.id = 'scanPicked';/);
  assert.match(app, /cv\.id = 'scanPlan';/);
  assert.match(app, /picked: sc\.picked \|\| null, picked_ar: scanPickedAr\(sc\) \|\| null \},/);
});

test('card, PDF and timeline with a scan: the scan label, the scan numbers, no cost', async () => {
  const { reportTexts } = await import('../js/report.js');
  const { localPhases } = await import('../js/timeline.js');
  const t = reportTexts({ ...STATE, scanMeasure: SC, cost: { label_ar: 'خلطة', mass_kg: { lo: 1, hi: 2 }, total_sar: { lo: 10, hi: 20 }, status: 'x' } });
  assert.equal(t.title, `الخطورة متوسطة · ${SCAN_SEVERITY_AR}`);
  assert.ok(!t.title.includes(PRELIM_SEVERITY_AR));
  assert.equal(t.top, 'medium');
  assert.equal(t.costLine, `${NO_COST_SCAN_AR}.`);
  assert.doesNotMatch(t.costLine, /ريال|كغ/);
  assert.match(t.sub, /من مسح ثلاثي الأبعاد/);
  assert.deepEqual(t.cells.map((c) => c[1].replace(/[⁦⁩]/g, '')), ['5.6–6.8', '—', '47–49', '34–37', '0.13', '4.9']);
  assert.match(t.treatment, /المعالجة المقترحة/);
  // a void keeps its own decision, whatever was scanned
  const v = reportTexts({ ...STATE, severity: { top: 'high', band: { from: 'high', to: 'high', single: true }, reason: 'subsurface_void' }, bandAr: 'عالية',
    surfaceInfo: { cls: 'subsurface_void' }, scanMeasure: SC });
  assert.ok(v.title.endsWith(PRELIM_SEVERITY_AR) && !v.title.includes(SCAN_SEVERITY_AR));
  // a rejected scan changes nothing: the photo's first estimate, no scan number
  const r = reportTexts({ ...STATE, bandAr: 'متوسطة إلى عالية', scanMeasure: { found: false, rejected: true, quality: { reason: 'ring_noisy' } } });
  assert.ok(r.title.endsWith(PRELIM_SEVERITY_AR));
  assert.ok(r.cells.every((c) => c[1] === 'غير مقيس' || c[1] === '—'), JSON.stringify(r.cells));
  const base = { quality: { checks: [] }, postChecks: [], result: {}, metrics: {}, severity: PHOTO_SEV, gate: STATE.gate, scale: { confidence: 0.5 }, surface: {} };
  const ph = localPhases({ ...base, scanMeasure: SC }, { bandAr: () => 'متوسطة', confidenceAr: () => '' });
  assert.ok(ph.find((p) => p.phase === 'report').detail.endsWith(SCAN_SEVERITY_AR));
  assert.deepEqual([ph.find((p) => p.phase === 'measure').state, ph.find((p) => p.phase === 'measure').detail], ['done', 'من مسح ثلاثي الأبعاد: أقصى عمق 6.2 سم']);
  const ph0 = localPhases({ ...base, scanMeasure: { found: false, rejected: true } }, { bandAr: () => 'متوسطة إلى عالية', confidenceAr: () => '' });
  assert.ok(ph0.find((p) => p.phase === 'report').detail.endsWith(PRELIM_SEVERITY_AR));
});

test('wiring on the page: the scan label on the severity box, no cost with a scan, the rejection with no number', () => {
  const app = src('app.js');
  assert.match(app, /else if \(scanOn && sev\.band\) \$\('#sevTitle'\)\.textContent \+= ` · \$\{SCAN_SEVERITY_AR\}`;/);
  assert.match(app, /const scanShown = \(\) => !isVoid\(\) && !!scanMetrics\(state\.scanMeasure\);/);
  assert.match(app, /const photoSeverityShown = \(\) => !scanShown\(\) &&/);
  assert.match(app, /state\.cost = !scanOn && t && depthMeasured/);
  assert.match(app, /sev = shownSeverity\(state\), s = state\.scale;/);
  assert.match(app, /severity: shownSeverity\(state\), bandAr: bandAr\(shownSeverity\(state\)\.band\),/);
  assert.match(app, /else if \(s\.rejected\) \{[^\n]*\n\s*const bad = p\(SCAN_REJECTED_AR, 'refbox-warn'\); bad\.id = 'scanRejected';/);
  assert.match(app, /await renderReview\(\);\s+\/\/ the severity box, the treatment and the trace follow the scan/);
  // what is saved: the inspector's choice is the severity; the scan's band is kept apart under its label, like the photo's
  assert.match(app, /severity: state\.inspectorSeverity \|\| null,/);
  assert.match(app, /scan_severity: scanShown\(\) \? \{[^\n]*label_ar: SCAN_SEVERITY_AR \} : null,/);
  assert.match(app, /scan_rejected: state\.scanMeasure\?\.rejected \?/);
  assert.match(src('report.js'), /severity_label_ar: sev\.label_ar \|\| PRELIM_SEVERITY_AR,/);
});
