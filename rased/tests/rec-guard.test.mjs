// Critical-claim fix (owner, 2026-12-04, report v3 and SAHOOD_Report_short.pdf): a recommendation that depends on depth
// is rendered only beside an ACCEPTED 3D scan, with the scan as its source; a photo alone, or a scan the quality gate
// rejected, shows «التوصية تحتاج عمقًا مقيسًا من مسح ثلاثي الأبعاد؛ القرار للمفتش.» and the decision stays with the
// inspector. Display-only: the treatment, severity and cost are computed as before (checked below).
// Scans: only the owner's REAL field scans (fixtures/scan-quality-real.json, numbers only); no synthetic scan.
// The whole flow on the page, with the real accepted OBJ 165151, is checked by ES-rased scripts/rased_in_sahood/scanprobe.mjs
// (photo only: referenceprobe.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { REC_NEEDS_SCAN_AR, REC_SOURCE_SCAN_AR, SCAN_LABEL_AR, recommendationShown, recSourceAr } from '../js/plausibility.js';
import { IN_PATCH } from '../js/surface.js';
import { TREATMENT } from '../js/rules.js';

const REAL = JSON.parse(readFileSync(new URL('./fixtures/scan-quality-real.json', import.meta.url), 'utf8'));
// a real scan result as the page holds it after the quality gate (js/scan3d.js measureScan with gate: true)
const asScan = (s) => (s.accepted ? { found: true, rejected: false, max_depth_cm: s.max_depth_cm, quality: { ok: true, checks: s.checks } }
  : { found: false, rejected: true, quality: { ok: false, reason: s.reason, checks: s.checks } });
const src = (f) => readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
const NAMES = Object.values(TREATMENT).map((t) => t.ar);

// a photo-only state as app.js leaves it: every measurement hidden by the plausibility gate, a first severity estimate
const PHOTO = { severity: { top: 'medium', band: { from: 'low', to: 'medium', single: false }, reason: 'area_only' }, bandAr: 'منخفضة إلى متوسطة',
  result: { weakSignal: false }, metrics: {}, surface: {},
  gate: { depth: { shown: false }, lateral: { shown: false, plausible: true }, hidden: ['area_m2', 'avg_depth_cm', 'length_cm', 'max_depth_cm', 'volume_l', 'width_cm'] } };

test('the owner\'s exact words', () => {
  assert.equal(REC_NEEDS_SCAN_AR, 'التوصية تحتاج عمقًا مقيسًا من مسح ثلاثي الأبعاد؛ القرار للمفتش.');
  // item 2, short form (owner, 2026-12-04): the same sentence on the review step, the PDF and the close-out line
  const SHORT = 'ضرر داخل ترقيع سابق يُعلَّم للمراجعة، ولا يحدد النظام مسؤولية المقاول تلقائيًا.';
  assert.equal(IN_PATCH.scorecard_ar, SHORT);
  for (const f of ['report-pdf.js', 'closeout-view.js']) assert.ok(src(f).includes(SHORT), f);
  for (const f of ['surface.js', 'report-pdf.js', 'closeout-view.js']) assert.doesNotMatch(src(f), /يُنسب إلى المقاول|سجل أداء المقاول|ويظل الإسناد/, f);
});

// ---------------------------------------------------------------- case 1: photo only
test('photo only: no depth-based recommendation on the card or the PDF; the treatment itself is computed as before', async () => {
  const { reportTexts, treatmentFor } = await import('../js/report.js');
  assert.equal(recommendationShown(PHOTO), false);
  assert.equal(recSourceAr(PHOTO), '');
  const t = reportTexts(PHOTO);
  assert.equal(t.treatment, REC_NEEDS_SCAN_AR);
  assert.equal(t.treatment_detail, '');
  assert.equal(t.treatment_source, '');
  for (const n of NAMES) assert.ok(!t.treatment.includes(n) && !t.treatment_detail.includes(n), n);
  // display-only: the value behind it is unchanged
  assert.equal(treatmentFor(PHOTO, 'medium').code, 'hot_mix_patch');
  // inside an earlier patch: flagged for review, no contractor named as responsible
  const p = reportTexts({ ...PHOTO, surface: { inPatch: true } });
  assert.equal(p.treatment, REC_NEEDS_SCAN_AR);
  assert.ok(p.sub.includes(IN_PATCH.ar));
});

test('photo only: the review step renders the guard, and «سبب القرار» has no depth computed or chosen from the photo', () => {
  const app = src('app.js');
  assert.match(app, /const recOk = recommendationShown\(state\);/);
  assert.match(app, /\$\('#recTitle'\)\.textContent = !recOk \? REC_NEEDS_SCAN_AR : /);
  assert.match(app, /\$\('#recDetail'\)\.textContent = \(!recOk \? '' : /);
  const body = app.slice(app.indexOf('function rationale()'), app.indexOf('function avgDiameter('));
  assert.ok(body.length > 500);
  assert.doesNotMatch(body, /أُعيد الحساب|اختير العمق/);
  // the case record's «الإجراء الموصى به» follows the same guard
  assert.match(src('verify-view.js'), /m\.tier === 'engineering' \|\| rec\.damage\.type === 'subsurface_void' \? rec\.recommended_action\?\.ar \|\| '—' : REC_NEEDS_SCAN_AR/);
});

test('photo only: the analysis trail names no depth recalculation', async () => {
  const { localPhases } = await import('../js/timeline.js');
  const ph = localPhases({ ...PHOTO, quality: { checks: [] }, postChecks: [], scale: { confidence: 0.5 },
    recalc: { on: true, zoomed: true, rectified: true, winnerAr: 'الصورة كاملة، طريق منحني', of: 3, agree: 2 } }, { bandAr: () => 'منخفضة إلى متوسطة', confidenceAr: () => '' });
  const m = ph.find((x) => x.phase === 'measure');
  assert.equal(m.detail, 'لا يُقاس العمق ولا الأبعاد من صورة');
});

test('photo only: the agent\'s treatment line and «التوصية: …» sentence are shown as the guard; a void keeps its field check', async () => {
  const { normalizeAgent } = await import('../js/timeline.js');
  const resp = { evidence: 'photo', decision_ar: 'تقرير مكتمل', report: { defects: [{ type: 'pothole' }] },
    phases: [{ phase: 'report', state: 'done' }],
    steps: [{ tool: 'classify_severity', phase: 'report', summary_ar: 'منخفضة إلى متوسطة' }, { tool: 'recommend_treatment', phase: 'report', summary_ar: 'ترقيع بالخلطة الساخنة' }],
    narrative_ar: 'حفرة. الخطورة منخفضة إلى متوسطة: تقدير أولي — يؤكده المفتش. التوصية: ترقيع بالخلطة الساخنة. الأرقام تقديرية من صورة واحدة، ويلزم اعتماد مفتش.' };
  const a = normalizeAgent(resp);
  assert.equal(a.steps.find((s) => s.tool === 'recommend_treatment').summary_ar, REC_NEEDS_SCAN_AR);
  assert.ok(a.narrative_ar.includes(REC_NEEDS_SCAN_AR));
  for (const n of NAMES) assert.ok(!a.narrative_ar.includes(n), n);
  assert.ok(a.narrative_ar.startsWith('حفرة. الخطورة') && a.narrative_ar.endsWith('ويلزم اعتماد مفتش.'), 'only the recommendation sentence is replaced');
  const v = normalizeAgent({ ...resp, report: { defects: [{ type: 'subsurface_void' }] },
    steps: [{ tool: 'recommend_treatment', phase: 'report', summary_ar: 'فحص ميداني عاجل' }], narrative_ar: 'تجويف. التوصية: فحص ميداني عاجل.' });
  assert.equal(v.steps[0].summary_ar, 'فحص ميداني عاجل');
  assert.equal(v.narrative_ar, 'تجويف. التوصية: فحص ميداني عاجل.');
});

test('no valid scan (the owner\'s real scans the quality gate rejected): the decision stays with the inspector', async () => {
  const { reportTexts } = await import('../js/report.js');
  const rejected = REAL.filter((s) => !s.accepted);
  assert.ok(rejected.length >= 6);
  for (const s of rejected) {
    const st = { ...PHOTO, scanMeasure: asScan(s) };
    assert.equal(recommendationShown(st), false, s.scan);
    assert.equal(reportTexts(st).treatment, REC_NEEDS_SCAN_AR, s.scan);
  }
});

// ---------------------------------------------------------------- case 2: photo + an accepted real 3D scan
test('photo + the accepted real scan 165151: the recommendation is shown, sourced to the scan and its measured depth', () => {
  const s = REAL.find((x) => x.scan === '165151');
  assert.ok(s?.accepted);
  const st = { ...PHOTO, scanMeasure: asScan(s) };
  assert.equal(recommendationShown(st), true);
  assert.equal(REC_SOURCE_SCAN_AR, `مصدر التوصية: قياس ${SCAN_LABEL_AR} مقبول`);
  assert.equal(recSourceAr(st), `${REC_SOURCE_SCAN_AR} (أقصى عمق ⁦8.6–9.7⁩ سم).`);
  // every accepted real scan passes the guard and is sourced to its own depth
  for (const a of REAL.filter((x) => x.accepted)) {
    const sa = { ...PHOTO, scanMeasure: asScan(a) };
    assert.equal(recommendationShown(sa), true, a.scan);
    assert.ok(recSourceAr(sa).includes(`${a.max_depth_cm[0].toFixed(1)}–${a.max_depth_cm[2].toFixed(1)}`), a.scan);
  }
  // a void is never graded or treated by a scan of its opening: its field check stays, with no scan source
  const v = { ...st, surfaceInfo: { cls: 'subsurface_void' } };
  assert.equal(recommendationShown(v), true);
  assert.equal(recSourceAr(v), '');
});

test('with an accepted scan the review step and the card take the treatment from the scan\'s severity and say its source', () => {
  const app = src('app.js');
  // `top` comes from shownSeverity(state), which is the scan's severity whenever a pothole was measured on a scan
  assert.match(app, /const r = state\.result, m = state\.metrics, sev = shownSeverity\(state\), s = state\.scale;/);
  assert.match(app, /\$\{scanOn \? ` \$\{NO_COST_SCAN_AR\}\. \$\{recSourceAr\(state\)\}` : /);
  assert.match(src('report.js'), /treatment_detail: !recOk \? '' : `\$\{t\?\.detail_ar \|\| ''\}\$\{t && scanOn \? ` \$\{recSourceAr\(s\)\}` : ''\}`\.trim\(\)/);
});
