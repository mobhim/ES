// Hologram demo viewer (rased/hologram-demo/index.html), the hologram and its report sheet: every pack says what it
// is (the measured label names its source), an illustrative or estimated pack can never carry a measurement, the
// estimated band stays locked until its registered test passes, values are shown for a measured pack with a confirmed
// scale only («غير مقاس» or «بانتظار التحقق من المقياس» otherwise), a partial reading is a lower bound («على الأقل»),
// the hologram's callouts are the sheet's own strings, its build-in lasts 1.5 s, the drawings are cleaned for display
// while every number stays the unsmoothed one, no level is shown in green, and the page is public since 2026-12-15
// («ثلاثي الأبعاد», linked from Rased's tabs) with its data shipped under the rules tested at the end of this file.
// The packs built below are test inputs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { contourLevel } from '../js/contours.js';
import {
  MODES, MEASURED_LABELS, BANDS, SEVERITY_LABEL_AR, SEVERITY_NONE_AR, SEVERITY_SOURCE_AR, SEVERITY_MARKS, paverSeverity, BAND_EDGES_MM, RAMP, HOLO, EMPTY_AR, NOT_MEASURED_AR, NO_SCALE_AR, SCALE_PENDING_AR, AT_LEAST_AR, BUILD_MS,
  bandOf, rampRgb, modeAllowed, firstMode, modeLabel, scaleConfirmed, scaleNote, noneText, decodePack,
  isTestInput, isOwnerScan, photoBytes, exportAllowed, TEST_INPUT_AR, NO_EXPORT_TEST_AR, tapeText, acceptanceNote, TAPE_LABEL_AR, NOT_BLIND_AR,
  illustrativeField, cleanForDisplay, maskLoop, planDims, patchWeight, exaggeration, gridStepCm, displayModel, sectionAt,
  windowAround, shownMeasures, tableRows, coverageNote, calloutModel, buildPhase, qualityFor, stepDown, arAllowed, attribution,
} from '../js/hologram3d-core.js';
import { drawPlan, drawSection, drawDepthScale, drawSheet, DARK_INKS } from '../js/hologram3d-draw.js';

const R = new URL('../', import.meta.url), ES = new URL('../../', import.meta.url);
const read = (u, base = R) => readFileSync(new URL(u, base), 'utf8');
const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
const NUMBER = /\d[\d.,]*\s*(مم|mm|سم|لتر|cm)/;          // a measurement-looking number

function measuredPack(over = {}) {
  const nx = 8, ny = 6, d = new Int16Array(nx * ny), lab = new Uint8Array(nx * ny);
  for (let y = 1; y < 5; y++) for (let x = 2; x < 6; x++) { d[y * nx + x] = 300 + 10 * x; lab[y * nx + x] = 1; }   // 30.0 mm + x mm
  d[0] = -32768;                                                                                                   // no reading
  return { schema: 'sahood.hologram-pack/1', mode: 'measured', id: 't', dataset: 'pothrgbd', dataset_name: 'TEST INPUT', method: 'rgbd', made: '2026-12-13',
    scale_check: { status: 'confirmed', basis: 'stereo_baseline', baseline_mm: 120, decided: '2026-12-13', by: 'owner' },
    licence: 'CC-BY-4.0', credit: 'Yurdakul & Taşdemir 2025', doi: '10.21227/z8eq-sf60', nx, ny, cell_mm: 5, depth_01mm_b64: b64(d), label_b64: b64(lab),
    measures: { max_depth_mm: 35, mean_depth_mm: 33.5, area_cm2: 4, volume_l: 0.013, length_mm: 20, width_mm: 20, quality: 'ok', band: 'medium', near_edge: false, ring_sd_mm: 2 }, ...over };
}
const outlinePack = (over = {}) => ({ schema: 'sahood.hologram-pack/1', mode: 'illustrative', id: 'o', dataset: 'vpp', dataset_name: 'TEST INPUT', method: 'outline', made: '2026-12-13',
  licence: 'CC-BY-4.0', credit: 'AlElaiwi et al., VPP v5', doi: '10.17632/bb7b8vtwry.5', w: 100, h: 80, polygon: [[20, 20], [80, 20], [80, 60], [20, 60]], ...over });

/** A measured field (test input): an elliptical bowl 40 mm deep on a 60 x 48 grid of 5 mm cells, road at 0. */
function bowlField() {
  const w = 60, h = 48, depthMm = new Float32Array(w * h), mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const r = Math.hypot((x - 30) / 18, (y - 24) / 11);
    if (r < 1) { depthMm[y * w + x] = 40 * (1 - r * r); mask[y * w + x] = 1; }
  }
  return { mode: 'measured', w, h, unitCm: 0.5, depthMm, mask, noData: 0 };
}

/** A stand-in 2D context that records the text drawn. */
function fakeCtx() {
  const texts = [], store = {};
  return new Proxy(store, {
    get(t, k) {
      if (k === 'texts') return texts;
      if (k === 'fillText') return (s) => { texts.push(String(s)); };
      if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
      if (k === 'createLinearGradient') return () => ({ addColorStop() {} });
      return k in t ? t[k] : () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
}

test('each pack carries the owner\'s on-screen label for its source, and only the measured mode shows numbers', () => {
  assert.equal(MODES.illustrative.label, 'تمثيل توضيحي، ليس قياسًا');
  assert.equal(MODES.estimated.label, 'تقدير تقريبي لفئة العمق، يؤكده المفتش');
  assert.equal(MODES.measured.label, undefined, 'the measured label depends on the source');
  assert.deepEqual({ ...MEASURED_LABELS }, { stereo: 'قياس بكاميرا مجسّمة، يؤكده المفتش', rgbd: 'قياس بكاميرا عمق، يؤكده المفتش', video: 'قياس من فيديو، يؤكده المفتش',
    lidar: 'قياس حقيقي — مسح ميداني، الأحساء' });
  for (const [method, label] of Object.entries(MEASURED_LABELS)) assert.equal(modeLabel(measuredPack({ method })), label);
  assert.equal(modeLabel(outlinePack()), 'تمثيل توضيحي، ليس قياسًا');
  assert.equal(modeLabel(outlinePack({ mode: 'estimated', band_pred: 'low' })), 'تقدير تقريبي لفئة العمق، يؤكده المفتش');
  assert.throws(() => modeLabel(measuredPack({ method: 'outline' })), /known method/, 'a measured pack must name a measuring source');
  assert.throws(() => decodePack(measuredPack({ method: undefined })), /known method/);
  assert.deepEqual(Object.entries(MODES).map(([k, m]) => [k, m.numbers, m.bands]), [['illustrative', false, false], ['estimated', false, true], ['measured', true, true]]);
  assert.equal(EMPTY_AR, 'لا تتوفر بيانات بعد');
  assert.equal(NOT_MEASURED_AR, 'غير مقاس');
});

test('estimated-mode depth bands (locked; not a severity): under 25, 25 to 50, over 50 mm; a mark and words together, never green', () => {
  assert.deepEqual([0, 24.9, 25, 50, 50.1, 300].map(bandOf), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual([...BAND_EDGES_MM], [25, 50]);
  assert.deepEqual(BANDS.map((b) => b.color), ['#8B8070', '#AD7A05', '#C8600F'], 'the guide\'s stable / watch / high marks');
  assert.deepEqual(BANDS.map((b) => b.shape), ['ring', 'dot', 'triangle']);
  assert.deepEqual(BANDS.map((b) => b.ar), ['أقل من 25 مم', '25–50 مم', 'أكثر من 50 مم']);
});

test('brand colours only: no green anywhere in the viewer, and the depth gradient gets darker with depth', () => {
  const hue = (r, g, b) => {
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    if (d < 24) return null;                                    // a neutral has no hue to speak of
    const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
  };
  for (const f of ['js/hologram3d-core.js', 'js/hologram3d-draw.js', 'js/hologram3d-view.js', 'js/hologram3d-stage.js', 'js/hologram3d.js', 'css/hologram3d.css']) {
    const src = read(f);
    for (const m of src.matchAll(/(?:#|0x)([0-9a-fA-F]{6})\b/g)) {
      const [r, g, b] = [0, 2, 4].map((k) => parseInt(m[1].slice(k, k + 2), 16)), h = hue(r, g, b);
      assert.ok(h === null || h < 70 || h > 200, `${f}: ${m[0]} is green`);
    }
    assert.doesNotMatch(src, /--sh-(forecast|oasis|signal|data-forecast|sight-dot)/, `${f} must not use the forecast green`);
  }
  const lum = (t) => { const [r, g, b] = rampRgb(t); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (let k = 1; k <= 20; k++) assert.ok(lum(k / 20) < lum((k - 1) / 20), `darker at ${k / 20}`);
  assert.deepEqual(RAMP.map(([, c]) => c), ['#E9DDC5', '#DFC7A2', '#6F4E33', '#2A1F17']);
  // the hologram's light on the dark stage: sand under 25 mm, then the guide's dark-surface watch and high marks
  assert.equal(HOLO.sand, '#DFC7A2');
  for (const [k, c] of Object.entries(HOLO)) { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)), h = hue(r, g, b); assert.ok(h === null || h < 70, `${k} ${c}`); }
  const stage = read('js/hologram3d-stage.js');
  // severity only from the site's PAVER function (owner, 2026-12-19): the surface has one neutral tone, the depth rings are neutral
  assert.ok(stage.includes('uLow: col(HOLO.sand), uLight: col(HOLO.light)') && !/uMed|uHigh|uBanded|smoothstep\(24\.0/.test(stage), 'no colour by depth alone');
  assert.ok(stage.includes('const RING_COLOR = { 25: HOLO.light, 50: HOLO.light };'));
});

test('the estimated band is locked until its registered test passed', () => {
  const idx = { illustrative: [{ key: 'a' }], estimated: [{ key: 'b' }], measured: [] };
  assert.equal(modeAllowed('estimated', idx), false);
  assert.equal(modeAllowed('estimated', { ...idx, register: { passed: false } }), false);
  assert.equal(modeAllowed('estimated', { ...idx, register: { passed: 'yes' } }), false);
  assert.equal(modeAllowed('estimated', { ...idx, register: { passed: true } }), true);
  assert.equal(modeAllowed('measured', idx), false, 'no data, no mode');
  assert.equal(firstMode(idx), 'illustrative');
  assert.equal(firstMode({ ...idx, measured: [{ key: 'm' }] }), 'measured');
  assert.equal(firstMode({}), null);
});

test('a measured pack decodes to millimetres; a pack that is not an accepted measurement is refused', () => {
  const f = decodePack(measuredPack());
  assert.equal(f.unitCm, 0.5);
  assert.ok(Number.isNaN(f.depthMm[0]));
  assert.equal(f.depthMm[1 * 8 + 2], 32);
  assert.ok(Math.abs(f.noData - 1 / 48) < 1e-9);
  assert.throws(() => decodePack(measuredPack({ measures: { quality: 'ring_noisy', max_depth_mm: 35 } })), /accepted measurement/);
  assert.throws(() => decodePack(measuredPack({ nx: 9 })), /wrong size/);
  assert.throws(() => decodePack({ ...measuredPack(), schema: 'x' }), /not a hologram pack/);
});

test('an illustrative or estimated pack never carries a depth, a measure or (for illustrative) a band', () => {
  const f = decodePack(outlinePack());
  assert.equal(f.unitCm, null);
  assert.equal(f.depthMm, undefined);
  assert.equal(f.poly.length, 4);
  assert.equal(shownMeasures(outlinePack()), null);
  assert.throws(() => decodePack(outlinePack({ measures: { max_depth_mm: 40 } })), /must not carry a measurement/);
  assert.throws(() => decodePack(outlinePack({ max_depth_mm: 40 })), /must not carry a measurement/);
  assert.throws(() => decodePack(outlinePack({ band_pred: 'high' })), /must not carry a band/);
  assert.throws(() => decodePack(outlinePack({ mode: 'estimated' })), /without a band/);
  assert.equal(decodePack(outlinePack({ mode: 'estimated', band_pred: 'high' })).bandPred, 'high');
});

test('the illustrative shape comes from the outline alone: 0 outside, deepest in the middle, no unit', () => {
  const f = illustrativeField([[20, 20], [80, 20], [80, 60], [20, 60]], 100, 80);
  const at = (x, y) => f.rel[y * f.w + x];
  assert.equal(at(5, 5), 0);
  assert.equal(f.mask[5 * f.w + 5], 0);
  assert.ok(Math.abs(f.mask.reduce((a, b) => a + b, 0) - 60 * 40) <= 2);
  assert.ok(at(50, 40) > at(30, 40) && at(30, 40) > at(21, 40) && at(21, 40) > 0);
  assert.ok(Math.max(...f.rel) === 1);
  assert.throws(() => illustrativeField([[0, 0]], 10, 10));
});

test('data table: ten rows; values in the measured mode only, «غير مقاس» (null) otherwise; source, method and date always', () => {
  const keys = ['length', 'width', 'area', 'max_depth', 'mean_depth', 'volume', 'band', 'source', 'method', 'date'];
  const m = tableRows(measuredPack());
  assert.deepEqual(m.map((r) => r.key), keys);
  assert.deepEqual(m.slice(0, 6).map((r) => `${r.value} ${r.unit}`), ['2.0 سم', '2.0 سم', '4.0 سم²', '35 مم', '34 مم', '0.013 لتر']);
  assert.deepEqual([m[6].label, m[6].value, m[6].band.shape], [SEVERITY_LABEL_AR, 'دون حد التصنيف', 'ring'], 'a 2 cm pothole is under PAVER\'s 100 mm diameter');
  for (const pack of [outlinePack(), outlinePack({ mode: 'estimated', band_pred: 'high' })]) {
    const rows = tableRows(pack);
    assert.deepEqual(rows.map((r) => r.key), keys);
    assert.ok(rows.slice(0, 6).every((r) => r.kind === 'measure' && r.value === null), `${pack.mode}: no measurement value`);
    assert.ok(rows.slice(7).every((r) => r.kind === 'meta' && typeof r.value === 'string' && r.value.length > 0));
  }
  assert.equal(tableRows(outlinePack())[6].value, null, 'illustrative: no band');
  const est = tableRows(outlinePack({ mode: 'estimated', band_pred: 'high' }))[6];
  assert.equal(est.value, 'تقدير: أكثر من 50 مم');
  assert.equal(est.label, 'فئة العمق التقديرية');
  assert.equal(est.band.shape, 'triangle');
  assert.match(m[7].value, /TEST INPUT · CC BY 4\.0/);
  assert.match(m[8].value, /كاميرا عمق/);
  assert.match(tableRows(outlinePack())[8].value, /توضيحي بلا عمق/);
  assert.equal(m[9].value, '2026-12-13');
  assert.equal(tableRows(measuredPack({ made: undefined }))[9].value, 'غير مسجّل');
});

test('display cleaning: a stray spike, an isolated reading and gaps are removed from the drawing only', () => {
  const w = 12, h = 10, src = new Float32Array(w * h).fill(NaN);
  for (let y = 0; y < h; y++) for (let x = 0; x < 6; x++) src[y * w + x] = 2;       // road readings on the left half
  src[4 * w + 3] = 400;                                                             // a spike (the stray vertical line)
  src[5 * w + 10] = 80;                                                             // one reading far from any other
  const before = Float32Array.from(src), out = cleanForDisplay(src, w, h);
  assert.deepEqual(src, before, 'the readings themselves are not touched');
  assert.ok(out.every((v) => Number.isFinite(v)));
  assert.equal(out[4 * w + 3], 2, 'the spike takes its neighbours\' median');
  assert.ok(Math.max(...out) <= 2 + 1e-6, 'neither the spike nor the lone reading is drawn');
});

test('display model: one regular square grid, smoothed for drawing, with one closed outline', () => {
  const f = bowlField();
  f.depthMm[10 * f.w + 5] = 300;                                 // a stray reading on the road
  f.depthMm[30 * f.w + 30] = NaN;                                // a hole in the pothole
  const m = displayModel(f, { cells: 96, contour: contourLevel });
  assert.equal(m.measured, true);
  assert.deepEqual([m.gw, m.gh], [96, 77]);
  assert.ok(Math.abs(m.cellCm - 0.5 * m.step) < 1e-9 && Math.abs((m.gw - 1) * m.cellCm - 29.5) < 1e-6, 'square cells of a stated size');
  assert.equal(m.z.length, m.gw * m.gh);
  assert.ok(m.z.every((v) => Number.isFinite(v)));
  const road = [];
  for (let i = 0; i < m.z.length; i++) if (!m.inside[i]) road.push(m.z[i]);
  assert.ok(Math.max(...road) < 12, 'the stray reading is not drawn');
  assert.ok(m.maxShown > 34 && m.maxShown <= 40.5, `the bowl keeps its depth: ${m.maxShown}`);
  assert.ok(Math.abs(m.deepest.i - 48) <= 3 && Math.abs(m.deepest.j - 38.5) <= 3);
  assert.equal(m.zTop, 60);
  assert.equal(m.gridCm, 5);
  assert.equal(displayModel(f, { cells: 60, contour: contourLevel, coarse: true }).gridCm, 10, 'a coarser grid on a phone');
  // the outline: one closed loop on the ellipse
  assert.ok(m.loop.length > 40);
  for (const [x, y] of m.loop) { const r = Math.hypot((x * m.step - 30) / 18, (y * m.step - 24) / 11); assert.ok(r > 0.86 && r < 1.14, `outline point off the rim: ${r}`); }
  assert.ok(Math.abs(m.dims.lengthCells * m.cellCm - 18) < 1.2 && Math.abs(m.dims.widthCells * m.cellCm - 11) < 1.2);
  // without a scale: no unit, no grid step, no exaggeration
  const o = displayModel(decodePack(outlinePack()), { cells: 64, contour: contourLevel });
  assert.deepEqual([o.measured, o.cellCm, o.gridCm, o.exagSection, o.exag3d, o.zTop], [false, null, null, null, null, 1]);
  assert.equal(o.loop.length, 8, 'the pack\'s outline with softened corners');
  assert.ok(o.z.every((v, i) => (o.inside[i] ? v >= 0 && v <= 1 : v === 0)));
});

test('section A–A: the drawing is smoothed, the reported depth is the unsmoothed reading on the cut', () => {
  const f = bowlField();
  f.depthMm[24 * f.w + 22] = 47.5;                                // one deeper reading on the middle row, inside the outline
  const m = displayModel(f, { cells: 96, contour: contourLevel });
  const s = sectionAt(f, m, 24 / (f.h - 1));
  assert.equal(s.pts.length, m.gw);
  assert.equal(s.crosses, true);
  assert.equal(s.deepest.mm, 47.5, 'the number is the reading itself');
  assert.ok(Math.abs(s.deepest.i * m.step - 22) < 1e-6);
  assert.ok(Math.max(...s.pts.map((p) => p.z)) < 44, 'the drawn line is the smoothed surface');
  const edge = sectionAt(f, m, 0);
  assert.deepEqual([edge.j, edge.crosses, edge.deepest], [0, false, null]);
  const o = decodePack(outlinePack()), om = displayModel(o, { cells: 64, contour: contourLevel });
  assert.equal(sectionAt(o, om, 0.5).deepest, null, 'no scale, no depth to report');
});

test('outline, plan dimensions, patch and stated scales', () => {
  const w = 60, h = 50, disc = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - 30, y - 25) <= 14) disc[y * w + x] = 1;
  disc[2 * w + 2] = 1;                                           // a speck far from the pothole
  const loop = maskLoop(disc, w, h, contourLevel);
  assert.ok(loop.length > 30);
  for (const [x, y] of loop) assert.ok(Math.abs(Math.hypot(x - 30, y - 25) - 14) < 1.6, 'one loop, on the rim (the speck is left out)');
  const rect = new Uint8Array(w * h);
  for (let y = 20; y < 30; y++) for (let x = 10; x < 50; x++) rect[y * w + x] = 1;
  const d = planDims(rect, w, h);
  assert.deepEqual([d.lengthCells, d.widthCells].map((v) => Math.round(v)), [40, 10]);
  assert.ok(Math.abs(Math.abs(d.u[0]) - 1) < 1e-6, 'length along the long axis');
  assert.equal(planDims(new Uint8Array(w * h), w, h), null);
  assert.deepEqual(windowAround({ gw: w, gh: h, inside: rect }, 0.1), { i0: 6, i1: 53, j0: 16, j1: 33 });
  // «بعد»: an inlet two cells wide is closed; far road is not patched
  for (let y = 20; y < 26; y++) for (const x of [30, 31]) rect[y * w + x] = 0;
  const p = patchWeight(rect, w, h);
  assert.ok(p[22 * w + 30] > 0.9 && p[25 * w + 20] > 0.95 && p[5 * w + 5] === 0);
  // stated scales: 10 cm grid for a road-sized patch; exaggeration 5 unless the drawing would not fit
  assert.deepEqual([100, 140, 60, 21, 9].map((s) => gridStepCm(s)), [10, 10, 5, 2, 1]);
  assert.deepEqual([[40, 100], [60, 30], [45, 12]].map(([mm, cm]) => exaggeration(mm, cm)), [5, 2, 1]);
});

test('drawings: numbers with units in the measured mode only; «غير مقاس» and «بلا مقياس» otherwise', () => {
  const f = bowlField(), m = displayModel(f, { cells: 96, contour: contourLevel }), sec = sectionAt(f, m, 0.5), r = { x: 0, y: 0, w: 420, h: 300 };
  let g = fakeCtx();
  const frame = drawPlan(g, r, m, { cutJ: sec.j, lengthCm: 18.2, widthCm: 11.4, northDeg: undefined });
  assert.ok(frame.right > frame.left && frame.bottom > frame.top);
  for (const s of ['18.2 سم', '11.4 سم', 'شبكة 5 سم', 'الشمال غير مسجّل', 'A', '25 مم']) assert.ok(g.texts.includes(s), `plan text: ${s} in ${g.texts.join(' | ')}`);
  assert.ok(!g.texts.includes('ش'), 'no north arrow without a recorded heading');
  g = fakeCtx(); drawPlan(g, r, m, { cutJ: sec.j, lengthCm: 18.2, widthCm: 11.4, northDeg: 30 });
  assert.ok(g.texts.includes('ش') && !g.texts.includes('الشمال غير مسجّل'));
  g = fakeCtx();
  const out = drawSection(g, r, m, sec, {});
  assert.match(out.note, /^أعمق نقطة في المقطع: 40 مم$/);
  for (const s of [`مقياس رأسي ×${m.exagSection}`, '25 مم', '50 مم', '0', 'مستوى الطريق', out.note]) assert.ok(g.texts.includes(s), `section text: ${s}`);
  g = fakeCtx(); assert.equal(drawSection(g, r, m, sectionAt(f, m, 0), {}).note, 'المقطع خارج حدود الحفرة');
  g = fakeCtx(); assert.equal(drawSection(g, r, m, sec, { after: true }).note, 'بعد الترقيع: تصوّر، ليس قياسًا');
  g = fakeCtx(); drawDepthScale(g, { x: 0, y: 0, w: 230, h: 34 }, m);
  assert.deepEqual(g.texts, ['العمق (مم)', '0', '25', '50', '60']);
  // without a scale
  const of = decodePack(outlinePack()), om = displayModel(of, { cells: 64, contour: contourLevel }), osec = sectionAt(of, om, 0.5);
  g = fakeCtx();
  drawPlan(g, r, om, { cutJ: osec.j, lengthCm: null, widthCm: null });
  assert.equal(drawSection(g, r, om, osec, {}).note, 'أعمق نقطة: غير مقاس');
  drawDepthScale(g, { x: 0, y: 0, w: 230, h: 34 }, om);
  assert.equal(g.texts.filter((s) => s === NOT_MEASURED_AR).length, 2, 'length and width say «غير مقاس»');
  assert.ok(g.texts.filter((s) => s === NO_SCALE_AR).length >= 3, 'plan, section and depth scale say «بلا مقياس»');
  assert.ok(!g.texts.some((s) => /\d/.test(s)), `no digit on an illustrative drawing: ${g.texts.join(' | ')}`);
});

test('the exported sheet prints the same rows: «غير مقاس» for every value outside the measured mode', () => {
  const pack = outlinePack(), of = decodePack(pack), om = displayModel(of, { cells: 64, contour: contourLevel }), osec = sectionAt(of, om, 0.5);
  const g = fakeCtx();
  drawSheet(g, 1240, 1754, { model: om, sec: osec, plan: { cutJ: osec.j, lengthCm: null, widthCm: null }, after: false, rows: tableRows(pack), modeLabel: MODES.illustrative.label,
    id: pack.id, attr: attribution(pack), view: null, viewTitle: 'منظور ثلاثي الأبعاد', viewNote: '', viewMissing: 'x', scale: false, tableNote: '', logo: null });
  assert.equal(g.texts.filter((s) => s === NOT_MEASURED_AR).length, 2 + 7, 'two dimensions and seven table rows');
  assert.ok(g.texts.includes('ورقة تقرير حفرة') && g.texts.includes(MODES.illustrative.label) && g.texts.includes('عرض تجريبي'));
  assert.ok(!g.texts.some((s) => NUMBER.test(s)), 'no measurement-looking number');
  assert.ok(g.texts.some((s) => s.includes('AlElaiwi')) && g.texts.some((s) => s.includes('CC BY 4.0')), 'attribution in the title block');
});

test('scale gate: a measured pack shows no number until its source\'s scale check is confirmed', () => {
  assert.equal(SCALE_PENDING_AR, 'بانتظار التحقق من المقياس');
  // «confirmed» without a basis the viewer can state is not enough either: no stated basis, no number
  for (const sc of [undefined, { status: 'pending' }, { status: 'Confirmed' }, { status: true }, { status: 'confirmed' }, { status: 'confirmed', basis: 'other' },
    { status: 'confirmed', basis: 'stereo_baseline' }, { status: 'confirmed', basis: 'stereo_baseline', baseline_mm: '120' }, { status: 'pending', basis: 'stereo_baseline', baseline_mm: 120 }]) {
    const pack = measuredPack({ scale_check: sc });
    assert.equal(scaleConfirmed(pack), false);
    assert.equal(scaleNote(pack), '');
    assert.equal(noneText(pack), SCALE_PENDING_AR);
    const f = decodePack(pack);
    assert.deepEqual([f.pending, f.unitCm, f.depthMm], [true, null, undefined], 'the shape alone leaves the pack, unitless');
    assert.ok(Math.max(...f.rel) === 1 && Math.min(...f.rel) === 0);
    assert.equal(shownMeasures(pack), null);
    assert.equal(calloutModel(pack), null, 'nothing floats over the hologram');
    assert.equal(coverageNote(pack), '');
    assert.equal(arAllowed(pack, true), false, 'no real-size AR without a confirmed scale');
    const rows = tableRows(pack);
    assert.ok(rows.slice(0, 7).every((r) => r.value === null && r.none === SCALE_PENDING_AR));
    assert.ok(rows.slice(7).every((r) => typeof r.value === 'string' && r.value.length > 0), 'source, method and date still given');
    const m = displayModel(f, { cells: 64, contour: contourLevel }), sec = sectionAt(f, m, 0.5);
    assert.deepEqual([m.measured, m.cellCm, m.gridCm, m.exag3d], [false, null, null, null]);
    const g = fakeCtx(), o = { none: noneText(pack) };
    drawPlan(g, { x: 0, y: 0, w: 420, h: 300 }, m, { ...o, cutJ: sec.j, lengthCm: null, widthCm: null });
    assert.equal(drawSection(g, { x: 0, y: 0, w: 420, h: 300 }, m, sec, o).note, `أعمق نقطة: ${SCALE_PENDING_AR}`);
    assert.equal(g.texts.filter((s) => s === SCALE_PENDING_AR).length, 2, 'length and width');
    assert.ok(!g.texts.some((s) => /\d/.test(s)), `no digit on a pending drawing: ${g.texts.join(' | ')}`);
  }
  assert.equal(scaleConfirmed(measuredPack()), true);
  assert.equal(noneText(outlinePack()), NOT_MEASURED_AR);
  assert.equal(scaleConfirmed({ ...outlinePack(), scale_check: { status: 'confirmed' } }), false, 'an outline has no scale to confirm');
});

test('accepted scale (owner, 2026-12-13): values are shown with the sentence that says where the scale comes from', () => {
  const NOTE = 'المقياس مستنتج من قاعدة الكاميرا المجسّمة (120 مم)';
  const pack = measuredPack();
  assert.equal(scaleNote(pack), NOTE);
  assert.equal(scaleConfirmed(pack), true);
  assert.equal(scaleNote(outlinePack()), '', 'an outline has no scale');
  // the page writes it with the values on both views, and the exported sheet carries the sheet's note
  const page = read('js/hologram3d.js');
  assert.ok(page.includes("if (shownMeasures(state.pack)) out.push(`${scaleNote(state.pack)}.`"), 'first sentence of the sheet\'s note');
  assert.ok(page.includes("$('#h3HoloNote').textContent = [scaleNote(pack) && `${scaleNote(pack)}.`"), 'under the hologram\'s readout');
  assert.ok(page.includes('tableNote: tableNote(), logo'), 'the PNG sheet prints the same note');
  const f = decodePack(pack), m = displayModel(f, { cells: 64, contour: contourLevel }), sec = sectionAt(f, m, 0.5), g = fakeCtx();
  drawSheet(g, 1240, 1754, { model: m, sec, plan: { cutJ: sec.j, lengthCm: 2, widthCm: 2 }, after: false, rows: tableRows(pack), modeLabel: modeLabel(pack),
    id: pack.id, attr: attribution(pack), view: null, viewTitle: 'x', viewNote: '', viewMissing: 'x', scale: false, tableNote: `${NOTE}.`, logo: null });
  assert.ok(g.texts.some((s) => s.includes(NOTE)), 'on the exported sheet');
  assert.ok(!g.texts.includes(TEST_INPUT_AR), 'and no test stamp on a pack that is not a test input');
});

test('a synthetic test input is stamped on both views and on the sheet\'s picture, and is never exported or printed', () => {
  assert.equal(TEST_INPUT_AR, 'مدخل اختبار · ليس بيانات ولا قياسًا');
  for (const over of [{ test_input: true }, { dataset: 'test' }, { scale_check: { ...measuredPack().scale_check, test_input: true } }]) {
    assert.equal(isTestInput(measuredPack(over)), true);
    assert.equal(exportAllowed(measuredPack(over)), false);
  }
  assert.equal(isTestInput(outlinePack({ test_input: true })), true);
  for (const pack of [measuredPack(), outlinePack(), measuredPack({ test_input: 'true' }), measuredPack({ test_input: 1 })]) {
    assert.equal(isTestInput(pack), false);
    assert.equal(exportAllowed(pack), true);
  }
  assert.equal(exportAllowed(null), false);
  const page = read('js/hologram3d.js'), html = read('hologram-demo/index.html');
  assert.match(page, /function downloadPng\(\) \{\n  if \(!exportAllowed\(state\.pack\)\) return;/, 'no PNG of a test input');
  assert.ok(page.includes("$('#h3Print').addEventListener('click', () => { if (!exportAllowed(state.pack)) return; prepareStill(); window.print(); });"), 'no print of a test input');
  assert.ok(page.includes("for (const id of ['#h3Png', '#h3Print']) { $(id).disabled = test; $(id).title = test ? NO_EXPORT_TEST_AR : ''; }"));
  assert.ok(page.includes('  stampTestInput(state.pack);\n}'), 'set with the shared controls: with or without 3D');
  assert.equal(NO_EXPORT_TEST_AR, 'مدخل اختبار: لا يُصدَّر ولا يُطبع.');
  for (const id of ['h3HoloTest', 'h3SheetTest']) assert.match(html, new RegExp(`<p class="h3-test[^"]*" id="${id}" hidden></p>`));
  // the sheet's picture (what the probe reads back) says so across the sheet and in the title block
  const pack = measuredPack({ test_input: true }), f = decodePack(pack), m = displayModel(f, { cells: 64, contour: contourLevel }), sec = sectionAt(f, m, 0.5), g = fakeCtx();
  drawSheet(g, 1240, 1754, { model: m, sec, plan: { cutJ: sec.j, lengthCm: 2, widthCm: 2 }, after: false, rows: tableRows(pack), modeLabel: modeLabel(pack),
    id: pack.id, attr: attribution(pack), view: null, viewTitle: 'x', viewNote: '', viewMissing: 'x', scale: false, tableNote: '', logo: null, testInput: TEST_INPUT_AR });
  assert.equal(g.texts.filter((s) => s === TEST_INPUT_AR).length, 2, 'across the sheet and in the title block');
  assert.ok(!g.texts.includes('عرض تجريبي، ليس للنشر'));
  // no fixture in the site repository: the page folder holds the page and its shipped data, and no page script names a test pack
  assert.deepEqual(readdirSync(new URL('hologram-demo/', R)).sort(), ['hologram-data', 'index.html']);
  for (const f of ['js/hologram3d.js', 'js/hologram3d-core.js', 'js/hologram3d-draw.js', 'js/hologram3d-view.js', 'js/hologram3d-stage.js', 'hologram-demo/index.html']) {
    assert.ok(!/test_measured|test_partial|test_pending|test_illustrative|test_estimated/.test(read(f)), `${f} names no fixture`);
  }
});

// A field scan pack as the pipeline writes it (ES-rased scripts/hologram/field_scan_check.mjs); the numbers are test inputs.
const lidarPack = (over = {}) => measuredPack({ dataset: 'field', dataset_name: 'TEST INPUT', method: 'lidar', licence: 'OWNER', credit: 'TEST INPUT', doi: null,
  scale_check: { status: 'confirmed', basis: 'lidar_tape' }, tape: { cm: 3, outside_mm: 0, agrees: true },
  acceptance: { rule: 'robust-reference/1', blind: false, old_rule: { gate: 'rejected', reason: 'ring_noisy' } }, ...over });

test('the owner\'s LiDAR scans: their own label, the tape reading beside the measured depth, and no number without an agreeing tape', () => {
  const pack = lidarPack(), rows = tableRows(pack), keys = rows.map((r) => r.key);
  assert.equal(modeLabel(pack), 'قياس حقيقي — مسح ميداني، الأحساء', 'the owner\'s label (2026-12-19)');
  assert.equal(scaleNote(pack), 'المقياس من مسح LiDAR بالمتر، وعمقه مطابق لقراءة الشريط (± 1 سم)', 'the owner\'s sentence (2026-12-14)');
  // within 1 cm of the tape value or range, either side
  for (const tape of [{ cm: [3, 4], outside_mm: 3, agrees: true }, { cm: 9, outside_mm: -10, agrees: true }, { cm: 3, outside_mm: 10, agrees: true }]) assert.equal(scaleConfirmed(lidarPack({ tape })), true, JSON.stringify(tape));
  assert.equal(keys[keys.indexOf('max_depth') + 1], 'tape', 'the tape row comes right after the measured max depth');
  assert.deepEqual(rows.find((r) => r.key === 'tape'), { key: 'tape', label: TAPE_LABEL_AR, value: '3', unit: 'سم', kind: 'tape' });
  assert.equal(TAPE_LABEL_AR, 'قراءة الشريط');
  assert.equal(tapeText(lidarPack({ tape: { cm: [3, 4], agrees: true } })), '3–4');
  assert.equal(tapeText(lidarPack({ tape: { cm: 4.5, agrees: true } })), '4.5');
  for (const bad of [undefined, {}, { cm: 0 }, { cm: '3' }, { cm: [4, 3] }, { cm: [3] }, { cm: NaN }]) assert.equal(tapeText(lidarPack({ tape: bad })), null);
  const c = calloutModel(pack);
  assert.deepEqual(c.tape, { label: TAPE_LABEL_AR, value: '3', unit: 'سم', atLeast: false }, 'the tape floats with the depth');
  assert.equal(calloutModel(measuredPack()).tape, null, 'other sources have no tape');
  assert.ok(!tableRows(measuredPack()).some((r) => r.key === 'tape'));
  // never a number for a scan whose depth disagrees with its tape, that has no tape reading, that does not say how
  // far it is from its tape, or that claims to agree from more than 1 cm away
  for (const tape of [{ cm: 3, outside_mm: -58.8, agrees: false }, { cm: 3, outside_mm: 0 }, undefined, { outside_mm: 0, agrees: true }, { cm: 3, agrees: true },
    { cm: 3, outside_mm: 10.1, agrees: true }, { cm: [3, 4], outside_mm: -12, agrees: true }, { cm: 3, outside_mm: '0', agrees: true }]) {
    const p = lidarPack({ tape });
    assert.equal(scaleConfirmed(p), false, JSON.stringify(tape));
    assert.equal(shownMeasures(p), null);
    assert.equal(calloutModel(p), null);
    assert.ok(tableRows(p).slice(0, 7).every((r) => r.value === null && r.none === SCALE_PENDING_AR) && !tableRows(p).some((r) => r.key === 'tape'));
  }
  assert.equal(scaleConfirmed(measuredPack({ scale_check: { status: 'confirmed', basis: 'lidar_tape' }, tape: { cm: 3, outside_mm: 0, agrees: true } })), false, 'the LiDAR basis is for LiDAR packs only');
  // the page shows it: in the readout under the hologram, on the depth chip, in the table and on the PNG
  const page = read('js/hologram3d.js');
  assert.ok(page.includes("['max_depth', 'tape', 'length', 'width', 'band'].includes(r.key)"));
  assert.ok(page.includes("...(c.tape ? [el('small', { class: 'h3-tape' }, `${c.tape.label} `, ...valueNodes(c.tape))] : [])"));
  const f = decodePack(pack), m = displayModel(f, { cells: 64, contour: contourLevel }), sec = sectionAt(f, m, 0.5), g = fakeCtx();
  drawSheet(g, 1240, 1754, { model: m, sec, plan: { cutJ: sec.j, lengthCm: 2, widthCm: 2 }, after: false, rows, modeLabel: modeLabel(pack),
    id: pack.id, attr: attribution(pack), view: null, viewTitle: 'x', viewNote: '', viewMissing: 'x', scale: false, tableNote: '', logo: null });
  assert.ok(g.texts.includes(TAPE_LABEL_AR) && g.texts.includes('3 سم'), 'the tape row is on the exported sheet');
  // the owner's own data: no open licence and no link; the changes line says the place is not shown
  const a = attribution(pack);
  assert.deepEqual([a.licence, a.licenceUrl, a.sourceUrl], ['بيانات ميدانية للمالك، غير منشورة', null, null]);
  assert.match(a.changes, /لا يُعرض موقع المسح/);
  assert.ok(page.includes("a.licenceUrl ? el('a', { href: a.licenceUrl"), 'no link is drawn for a licence without one');
});

test('acceptance by the new reference rule is said as not blind, with the shipped rule\'s result beside it', () => {
  assert.equal(NOT_BLIND_AR, 'غير أعمى (مضبوط على نفس المسوح)');
  assert.equal(acceptanceNote(lidarPack()), `قبول هذا المسح بقاعدة السطح المرجعي الجديدة: ${NOT_BLIND_AR}. القاعدة المعتمدة في الموقع: مرفوض (حلقة الرصف مشوّشة).`);
  assert.match(acceptanceNote(lidarPack({ acceptance: { rule: 'robust-reference/1', blind: false, old_rule: { gate: 'passed', reason: null } } })), /القاعدة المعتمدة في الموقع: مقبول\.$/);
  for (const [reason, ar] of [['surface_noisy', 'سطح المسح مشوّش'], ['too_few_rings', 'حلقات القياس أقل من ثلاث'], ['depth_unstable', 'العمق غير ثابت بين الحلقات'], ['other', 'بوابة الجودة']]) {
    assert.ok(acceptanceNote(lidarPack({ acceptance: { blind: false, old_rule: { gate: 'rejected', reason } } })).includes(`مرفوض (${ar})`));
  }
  for (const pack of [measuredPack(), outlinePack(), lidarPack({ acceptance: undefined }), lidarPack({ acceptance: { blind: true, old_rule: { gate: 'passed' } } }), lidarPack({ acceptance: { blind: false } })]) assert.equal(acceptanceNote(pack), '');
  const page = read('js/hologram3d.js');
  assert.ok(page.includes("accepted = shownMeasures(state.pack) ? acceptanceNote(state.pack) : ''") && page.includes('scaleNote(pack) && acceptanceNote(pack)'), 'on the sheet\'s note and under the hologram, with the values only');
});

test('partial reading: every size is a lower bound in words («على الأقل»), and the band is settled only upward', () => {
  assert.equal(AT_LEAST_AR, 'على الأقل');
  const part = (band, depth) => measuredPack({ measures: { ...measuredPack().measures, length_mm: 300, width_mm: 300, area_cm2: 700, max_depth_mm: depth, partial: true, label_coverage: 0.64 } });
  const rows = tableRows(part('medium', 35));
  assert.ok(rows.slice(0, 6).every((r) => r.atLeast === true && r.value !== null));
  assert.equal(rows[6].value, 'لا تقل عن متوسطة', 'PAVER: 35 mm × 300 mm is medium; a lower bound settles it only upward');
  assert.equal(tableRows(part('low', 12))[6].value, 'دون حد التصنيف على الأقل', 'a lower bound under 13 mm settles nothing');
  assert.equal(tableRows(part('high', 61))[6].value, 'لا تقل عن متوسطة');
  assert.equal(coverageNote(part('medium', 35)), 'تغطية القياس 64% من مساحة الحفرة: أجزاء من القاع بلا قراءة، فكل مقاس حدّ أدنى («على الأقل»).');
  assert.equal(coverageNote(measuredPack()), '');
  assert.ok(tableRows(measuredPack()).slice(0, 6).every((r) => r.atLeast === false));
  const f = bowlField(), m = displayModel(f, { cells: 96, contour: contourLevel }), sec = sectionAt(f, m, 0.5), r = { x: 0, y: 0, w: 420, h: 300 };
  let g = fakeCtx();
  drawPlan(g, r, m, { cutJ: sec.j, lengthCm: 18.2, widthCm: 11.4, atLeast: true });
  assert.ok(g.texts.includes('18.2 سم على الأقل') && g.texts.includes('11.4 سم على الأقل'), g.texts.join(' | '));
  g = fakeCtx();
  assert.equal(drawSection(g, r, m, sec, { atLeast: true }).note, 'أعمق نقطة في المقطع: 40 مم على الأقل');
  for (const src of ['js/hologram3d-core.js', 'js/hologram3d-draw.js', 'js/hologram3d.js', 'js/hologram3d-stage.js']) assert.doesNotMatch(read(src).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''), /[≥≤]/, `${src}: a mirrored sign must not stand for «على الأقل»`);
  g = fakeCtx();
  const pack = part('medium', 35), pf = decodePack(pack), pm = displayModel(pf, { cells: 64, contour: contourLevel }), ps = sectionAt(pf, pm, 0.5);
  drawSheet(g, 1240, 1754, { model: pm, sec: ps, plan: { cutJ: ps.j, lengthCm: 2, widthCm: 2, atLeast: true }, after: false, rows: tableRows(pack), modeLabel: modeLabel(pack),
    id: pack.id, attr: attribution(pack), view: null, viewTitle: 'منظور ثلاثي الأبعاد', viewNote: '', viewMissing: 'x', scale: false, tableNote: coverageNote(pack), logo: null });
  assert.ok(g.texts.includes('35 مم على الأقل') && g.texts.includes('لا تقل عن متوسطة') && g.texts.includes(MEASURED_LABELS.rgbd), g.texts.join(' | ').slice(0, 600));
});

test('hologram callouts: the sheet\'s own strings, for a measured pack with a confirmed scale only', () => {
  const pack = measuredPack(), c = calloutModel(pack), rows = Object.fromEntries(tableRows(pack).map((r) => [r.key, r]));
  for (const [k, key] of [['depth', 'max_depth'], ['length', 'length'], ['width', 'width']]) assert.deepEqual(c[k], { label: rows[key].label, value: rows[key].value, unit: rows[key].unit, atLeast: false });
  assert.deepEqual([c.depth.value, c.depth.unit, c.length.value, c.width.value], ['35', 'مم', '2.0', '2.0']);
  assert.deepEqual([c.band.text, c.band.band.shape, c.band.note], ['دون حد التصنيف', 'ring', null]);
  const p = calloutModel(measuredPack({ measures: { ...pack.measures, partial: true, label_coverage: 0.7 } }));
  assert.ok(p.depth.atLeast && p.length.atLeast && p.width.atLeast);
  assert.equal(p.band.text, 'دون حد التصنيف على الأقل');
  assert.equal(calloutModel(measuredPack({ measures: { ...pack.measures, length_mm: null, width_mm: null } })).length, null, 'a size that was not measured is not floated');
  for (const o of [outlinePack(), outlinePack({ mode: 'estimated', band_pred: 'high' }), measuredPack({ scale_check: { status: 'pending' } })]) assert.equal(calloutModel(o), null, o.mode);
  // the dark profile beside the blade uses the stage's inks, not the paper's
  assert.deepEqual({ ...DARK_INKS }, { ink: HOLO.light, ink2: HOLO.text2, paper: HOLO.panel, hatch: HOLO.line });
});

test('build-in: 1.5 s in all; the beam leads, the surface rises behind it, then the 25 mm and the 50 mm rings and the callouts', () => {
  assert.equal(BUILD_MS, 1500);
  assert.deepEqual(buildPhase(0), { beam: 0, rise: 0, ring25: 0, ring50: 0, callouts: 0, done: false });
  const end = { beam: 1, rise: 1, ring25: 1, ring50: 1, callouts: 1, done: true };
  for (const ms of [1500, 1501, 9e9, Infinity, NaN]) assert.deepEqual(buildPhase(ms), end, `finished at ${ms}`);
  assert.deepEqual(buildPhase(-50), buildPhase(0));
  let prev = buildPhase(0);
  for (let ms = 10; ms < 1500; ms += 10) {
    const p = buildPhase(ms);
    assert.equal(p.done, false);
    for (const k of ['beam', 'rise', 'ring25', 'ring50', 'callouts']) { assert.ok(p[k] >= prev[k] - 1e-12 && p[k] >= 0 && p[k] <= 1, `${k} at ${ms}`); }
    assert.ok(p.ring50 <= p.ring25, 'the 25 mm ring lights first');
    if (p.ring25 > 0) assert.ok(p.rise === 1 && p.beam === 1, 'rings light only on the risen surface');
    if (p.rise > 0) assert.ok(p.beam > 0, 'the surface rises behind the beam');
    prev = p;
  }
  const last = buildPhase(1499);
  assert.ok(last.ring25 === 1 && last.ring50 > 0.99 && last.callouts > 0.99, 'nothing jumps at the end');
});

test('phone quality: fewer cells; a weak phone starts without bloom; a low measured frame rate steps down once or twice', () => {
  assert.deepEqual(qualityFor({ coarse: false, memory: 8, cores: 8, dpr: 2 }), { cells: 128, bloom: true, pixelRatio: 2 });
  assert.deepEqual(qualityFor({ coarse: false, memory: 2, cores: 2, dpr: 1 }), { cells: 128, bloom: true, pixelRatio: 1 });
  assert.deepEqual(qualityFor({ coarse: true, memory: 8, cores: 8, dpr: 3 }), { cells: 72, bloom: true, pixelRatio: 2 });
  assert.deepEqual(qualityFor({ coarse: true, memory: 4, cores: 8, dpr: 3 }), { cells: 72, bloom: false, pixelRatio: 1.5 });
  assert.deepEqual(qualityFor({ coarse: true, memory: 8, cores: 4, dpr: 1 }), { cells: 72, bloom: false, pixelRatio: 1 });
  const q = { cells: 72, bloom: true, pixelRatio: 2 };
  assert.equal(stepDown(q, 58), null);
  assert.deepEqual(stepDown(q, 40), { cells: 72, bloom: false, pixelRatio: 2 }, 'the bloom goes first');
  assert.equal(stepDown({ ...q, bloom: false }, 40), null);
  assert.deepEqual(stepDown({ ...q, bloom: false }, 24), { cells: 72, bloom: false, pixelRatio: 1 });
  assert.equal(stepDown({ cells: 72, bloom: false, pixelRatio: 1 }, 10), null, 'nothing left to drop');
  for (const bad of [0, NaN, null, undefined]) assert.equal(stepDown(q, bad), null, 'no reading, no change');
});

test('AR at real size: only where the browser has it and the pack is a measurement with a confirmed scale', () => {
  assert.equal(arAllowed(measuredPack(), true), true);
  assert.equal(arAllowed(measuredPack(), false), false);
  assert.equal(arAllowed(measuredPack(), undefined), false);
  assert.equal(arAllowed(outlinePack(), true), false);
  assert.equal(arAllowed(outlinePack({ mode: 'estimated', band_pred: 'high' }), true), false);
  const stage = read('js/hologram3d-stage.js');
  assert.match(stage, /isSessionSupported\('immersive-ar'\)/);
  assert.match(stage, /if \(!this\.unitM\) throw new Error\('AR needs a measured surface'\)/);
  assert.match(stage, /exag: 1, animate: false, dims: false/, 'real size: no vertical exaggeration in AR');
});

test('dataset content is shown only with its credit, licence and the changes made', () => {
  const a = attribution(measuredPack());
  assert.equal(a.licence, 'CC BY 4.0');
  assert.equal(a.licenceUrl, 'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(a.sourceUrl, 'https://doi.org/10.21227/z8eq-sf60');
  assert.match(a.changes, /العمق المقاس/);
  assert.match(a.changes, /للعرض فقط/);
  assert.match(attribution(outlinePack()).changes, /توضيحي/);
  assert.throws(() => attribution({ ...outlinePack(), licence: 'unknown' }));
  assert.throws(() => attribution({ ...outlinePack(), credit: '' }));
  assert.equal(attribution({ ...measuredPack(), licence: 'MIT', doi: null, source_url: 'https://github.com/ruirangerfan/stereo_pothole_datasets' }).licence, 'MIT');
});

test('the page: its own CSP with the import-map hash, no inline code, the sheet\'s parts and the hologram\'s controls', () => {
  const html = read('hologram-demo/index.html');
  const im = html.match(/<script type="importmap">([^<]+)<\/script>/)[1];
  const hash = createHash('sha256').update(im).digest('base64');
  assert.ok(html.includes(`script-src 'self' 'sha256-${hash}'`), 'the CSP hash is the import map\'s');
  assert.match(html, /default-src 'none'/);
  assert.match(html, /connect-src 'self'/);
  assert.doesNotMatch(html, /unsafe-inline|unsafe-eval|https?:\/\/(?!www\.w3\.org)/);
  assert.doesNotMatch(html, /\sstyle="|\son[a-z]+="/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  assert.match(html, /<p class="h3-empty" id="h3Empty" hidden>لا تتوفر بيانات بعد<\/p>/);
  for (const id of ['h3Sheet', 'h3Label', 'h3Plan', 'h3Grip', 'h3Section', 'h3Viewer', 'h3Scale', 'h3Photo', 'h3Table', 'h3Logo', 'h3Id', 'h3BlockMode', 'h3Info', 'h3No3d']) assert.ok(html.includes(`id="${id}"`), id);
  for (const id of ['h3Screens', 'h3Holo', 'h3HoloBox', 'h3HoloLabel', 'h3Callouts', 'h3HoloFoot', 'h3HoloId', 'h3HoloSide', 'h3HoloProfile', 'h3BladeAt', 'h3HoloRead', 'h3HoloNote', 'h3HoloInfo', 'h3Blade', 'h3Ar', 'h3ArOverlay']) assert.ok(html.includes(`id="${id}"`), id);
  for (const s of ['>مجسّم<', '>سطح<', '>صورة<', '>قبل<', '>بعد<', '>ثلاثي الأبعاد<', '>ورقة تقرير<', '>إعادة الزاوية<', '>تنزيل PNG<', '>طباعة / PDF<']) assert.ok(html.includes(s), s);
  assert.ok(html.indexOf('data-screen="holo" aria-pressed="true"') > 0 && html.indexOf('data-screen="holo"') < html.indexOf('data-screen="sheet"'), 'the hologram is the view the page opens on');
  assert.match(html, /<article class="h3-sheet" id="h3Sheet"[^>]* hidden>/);
  assert.match(html, /<button type="button" id="h3Ar" hidden>/, 'AR stays hidden until the browser and the pack allow it');
  const js = read('js/hologram3d.js');
  for (const dep of ["from './hologram3d-view.js'", "from './hologram3d-stage.js'", "from './hologram3d-draw.js'", "from './surface.js'", "from './contours.js'", "from './hologram3d-core.js'"]) assert.ok(js.includes(dep), dep);
  const view = read('js/hologram3d-view.js'), stage = read('js/hologram3d-stage.js');
  for (const dep of ["from 'three'", "from '../vendor/three/OrbitControls.js'", "from './contours.js'"]) { assert.ok(view.includes(dep), dep); assert.ok(stage.includes(dep), dep); }
  assert.ok(stage.includes("from './hologram.js'"), 'the stage stands on the original hologram\'s ground');
  assert.doesNotMatch(js + view + stage, /from '\.\/viewer3d\.js'/, 'the site\'s own 3D view is left alone');
  // no new dependency: every import is three itself, the vendored OrbitControls or a file of the page
  for (const src of [js, view, stage, read('js/hologram3d-draw.js'), read('js/hologram3d-core.js')]) {
    for (const m of src.matchAll(/^(?:import|\} from)[^'\n]*'([^']+)'/gm)) assert.match(m[1], /^(three|\.\.\/vendor\/three\/OrbitControls\.js|\.\/(contours|surface|hologram|hologram3d-(core|draw|view|stage)|rules|plausibility)\.js)$/, m[1]);
  }
  assert.doesNotMatch(stage, /EffectComposer|UnrealBloom|postprocessing|examples\/jsm/, 'the bloom is the stage\'s own three passes');
  assert.doesNotMatch(stage, /PointsMaterial|new THREE\.Points|MeshPhong|MeshStandard|MeshPhysical/, 'one continuous mesh, no point cloud, no specular');
  assert.match(stage, /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/);
  assert.match(stage, /if \(!animate \|\| RM\.matches\) \{ this\._applyBuild\(buildPhase\(Infinity\)\)/, 'reduced motion: the finished picture at once');
  assert.match(stage, /this\.idle && this\.built && !RM\.matches/, 'no idle rotation under reduced motion');
  assert.match(stage, /controls\.addEventListener\('start', \(\) => \{ this\.idle = false;/, 'the idle rotation stops on touch');
  assert.match(stage, /FOV = 40/);
  assert.match(stage, /SCAN_PERIOD_MS = 4200/);
  assert.match(js, /\$\('#h3Ar'\)\.hidden = !\(holo && arAllowed\(state\.pack, state\.xr\)\)/, 'AR is offered through arAllowed only');
  assert.match(js, /if \(!c\) return;/, 'no callout is built without calloutModel');
  assert.match(js, /catch \(e\) \{[^}]*state\.no3d = true/, 'a WebGL failure keeps the plan, the section and the table');
  assert.match(view, /MeshLambertMaterial/, 'soft shading without specular');
  assert.doesNotMatch(view, /MeshPhong|MeshStandard|MeshPhysical|PointsMaterial|new THREE\.Points/, 'no specular material and no point cloud');
  assert.match(view, /ELEVATION = \(35 \* Math\.PI\) \/ 180, FILL = 0\.6/);
  for (const src of [js, view, stage, read('js/hologram3d-draw.js'), read('js/hologram3d-core.js')]) assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|document\.write/);
  const css = read('css/hologram3d.css');
  assert.match(css, /@media print\{\s*@page\{size:A4 portrait/);
  assert.match(css, /aspect-ratio:210\/297/);
});

// The public page «ثلاثي الأبعاد» (owner, 2026-12-15): linked from Rased's tabs, cached by the service worker, labels
// renamed, and the shipped data (ES-rased scripts/hologram/export_site.py) holds VPP outlines and the owner's own scans
// only: never a Rui Fan / stereo_pothole_datasets pack (B-08), never RSRD or PothRGBD, never a photo of an owner's scan.
const DATA = new URL('hologram-demo/hologram-data/', R);
const DENY = /\bfan\b|fan_dataset|ruirangerfan|stereo[_ ]pothole|ozgunalp|\brsrd\b|pothrgbd|pothole-?600/i;
const texts = (o) => (o && typeof o === 'object' ? Object.entries(o).flatMap(([k, v]) => (k.endsWith('_b64') ? [k] : [k, ...texts(v)])) : typeof o === 'string' ? [o] : []);
const shipped = () => {
  const index = JSON.parse(readFileSync(new URL('index.json', DATA), 'utf8'));
  // the scans' own meshes (mesh/, owner 2026-12-20) are not packs: rased/tests/scanmesh.test.mjs checks them
  const files = readdirSync(DATA, { recursive: true }).map(String).filter((f) => f.endsWith('.json') && f !== 'index.json' && !f.startsWith('mesh/')).sort();
  return { index, files, packs: files.map((f) => JSON.parse(readFileSync(new URL(f, DATA), 'utf8'))) };
};

test('the 3D page: «ثلاثي الأبعاد» is Rased\'s own sub-view now (no link out), the old page still served and cached, every «هولوقرام» label renamed', () => {
  // owner, 2026-12-20: the tab shows the scans inside the section (js/scanmesh.js); the old URL keeps working, unlinked
  assert.match(read('view.html'), /<a class="toplink" href="#rased" data-sub="3d">ثلاثي الأبعاد<\/a>\n<\/nav>/, 'the last Rased tab, a sub-view');
  assert.doesNotMatch(read('view.html'), /href="[^"]*hologram-demo/, 'the section no longer links to the standalone page');
  const sw = read('sw.js', ES);
  for (const f of ["R('hologram-demo/index.html')", "R('css/hologram3d.css')", "R('hologram-demo/hologram-data/index.json')"]) assert.ok(sw.includes(f), f);
  for (const m of ['hologram3d', 'hologram3d-core', 'hologram3d-draw', 'hologram3d-stage', 'hologram3d-view']) assert.ok(sw.includes(`'${m}'`), m);
  const html = read('hologram-demo/index.html');
  for (const f of ['hologram-demo/index.html', 'js/hologram3d.js', 'js/hologram3d-core.js', 'js/hologram3d-draw.js', 'js/hologram3d-stage.js', 'js/hologram3d-view.js', 'view.html']) {
    assert.doesNotMatch(read(f), /هولوقرام|هولوغرام/, `${f}: renamed «ثلاثي الأبعاد»`);
  }
  assert.ok(html.includes('data-screen="holo" aria-pressed="true">ثلاثي الأبعاد</button>'));
  assert.ok(html.includes('data-screen="sheet" aria-pressed="false">ورقة تقرير</button>'), '«ورقة تقرير» kept');
  assert.doesNotMatch(html + read('js/hologram3d-draw.js'), /ليس للنشر/, 'a public page does not say «ليس للنشر»');
  assert.doesNotMatch(read('.gitignore', ES), /hologram-data/, 'the packs ship with the site');
});

test('the shipped 3D data: outlines of the photos the site already publishes (VPP, CPRID; CC BY 4.0, credited) and owner scans only; no Rui Fan, RSRD or PothRGBD pack', () => {
  const { index, files, packs } = shipped();
  assert.equal(index.schema, 'sahood.hologram-index/1');
  const listed = Object.entries(index).filter(([, v]) => Array.isArray(v)).flatMap(([mode, v]) => v.map((e) => `${mode}/${e.key}.json`)).sort();
  assert.deepEqual(files, listed, 'every shipped pack is listed, and nothing else is in the folder');
  assert.ok(!('estimated' in index) && !index.register, 'no estimated band ships');
  for (const [i, p] of packs.entries()) {
    const f = files[i];
    assert.ok(['vpp', 'cprid', 'field'].includes(p.dataset), `${f}: dataset ${p.dataset}`);
    assert.equal(p.id, f.replace(/^.*\/|\.json$/g, ''), f);
    assert.ok(!texts(p).some((t) => DENY.test(t)), `${f}: names no refused source`);
    assert.ok(!isTestInput(p), `${f}: no test input`);
    if (p.dataset !== 'field') {
      const doi = { vpp: '10.17632/bb7b8vtwry.5', cprid: '10.17632/t576ydh9v8.4' }[p.dataset];
      assert.deepEqual([p.mode, p.method, p.licence, p.doi], ['illustrative', 'outline', 'CC-BY-4.0', doi], f);
      const a = attribution(p);
      assert.ok(a.credit && a.licence === 'CC BY 4.0' && a.sourceUrl === `https://doi.org/${doi}` && a.changes.startsWith('الصورة كما هي في أمثلة راصد'), `${f}: the CC BY attribution line`);
      assert.equal(p.measures, undefined, `${f}: an outline carries no measurement`);
      // only photos the site already publishes, byte for byte (owner, 2026-12-15)
      assert.match(p.published_file, /^rased\/demo\/(vpp\/vpp_\d\d|cprid-2)\.jpg$/, f);
      const site = readFileSync(new URL(p.published_file, ES));
      assert.ok(Buffer.from(p.photo_jpeg_b64, 'base64').equals(site), `${f}: the photo is ${p.published_file} as published`);
      assert.equal(createHash('sha256').update(site).digest('hex'), p.photo_sha256, f);
    } else {
      assert.deepEqual([p.mode, p.method, p.licence], ['measured', 'lidar', 'OWNER'], f);
      assert.ok(!Object.keys(p).some((k) => /photo|texture|image|jpe?g|png|rgb/i.test(k)), `${f}: geometry and measurements only`);
    }
  }
  for (const e of [...(index.measured || []), ...(index.illustrative || [])]) assert.ok(!DENY.test(e.key) && e.dataset !== 'fan', e.key);
});

test('a published photo shown whole: the 3D shape is built over field_box, the outline stays in photo pixels', () => {
  const whole = outlinePack({ w: 1000, h: 800, polygon: [[420, 320], [580, 320], [580, 480], [420, 480]], field_box: [380, 280, 620, 520] });
  const f = decodePack(whole), crop = decodePack(outlinePack({ w: 240, h: 240, polygon: [[40, 40], [200, 40], [200, 200], [40, 200]] }));
  assert.deepEqual([f.w, f.h], [crop.w, crop.h], 'the same grid as a crop of the same area');
  assert.deepEqual([...f.mask], [...crop.mask]);
  assert.ok(f.w > 100, 'not the coarse grid of the whole photo');
});

test('the photo view is off for the owner\'s scans, even when a photo came with the pack', () => {
  const photo = { photo_jpeg_b64: 'QUJD' };
  const own = lidarPack(photo);
  assert.equal(isOwnerScan(own), true);
  assert.equal(photoBytes(own), null);
  for (const over of [{ licence: 'OWNER' }, { method: 'lidar' }, { dataset: 'field' }]) assert.equal(photoBytes(outlinePack({ ...photo, ...over })), null, JSON.stringify(over));
  assert.deepEqual([...photoBytes(outlinePack(photo))], [65, 66, 67], 'a VPP outline keeps its CC BY photo');
  assert.equal(isOwnerScan(outlinePack()), false);
  const js = read('js/hologram3d.js');
  assert.ok(js.includes("if (b.dataset.view === 'photo') b.disabled = !state.photo;"), 'no photo, no «صورة» button');
  assert.ok(js.includes("if (!photo && state.view === 'photo') state.view = 'solid';"), 'an owner\'s scan never opens on the photo');
});

test('severity of a measured pothole: only the site\'s PAVER / ASTM D6433 function (plausibility.js scanSeverity), never a depth band of the viewer', async () => {
  const { scanSeverity } = await import('../js/plausibility.js');
  // a field scan: the record's own numbers (165151 of 2026-12-02: 9.11 cm, 58.3 × 57.8 cm) -> exactly what the report page says
  const scan = { found: true, max_depth_cm: [8.57, 9.11, 9.66], length_cm: 58.3, width_cm: 57.8, area_m2: 0.2323, volume_l: 9.33, cell_cm: 1.02 };
  const field = lidarPack({ scan, measures: { ...measuredPack().measures, max_depth_mm: 91.1, length_mm: 583, width_mm: 578, area_cm2: 2323, volume_l: 9.33 } });
  assert.deepEqual(paverSeverity(field).band, scanSeverity(scan).band);
  assert.deepEqual([paverSeverity(field).text, paverSeverity(field).mark.shape], ['عالية', 'triangle']);
  // 4-5cm of 2026-12-03: 4.18 cm deep but 56.2 × 41 cm wide -> high by depth × diameter (a depth band alone would say 25–50 mm)
  const wide = { ...scan, max_depth_cm: [3.78, 4.18, 4.58], length_cm: 56.2, width_cm: 41, area_m2: 0.1339, cell_cm: 0.96 };
  assert.equal(paverSeverity(lidarPack({ scan: wide })).text, 'عالية');
  assert.equal(paverSeverity(lidarPack({ scan: { ...scan, max_depth_cm: [3.18, 4.3, 5.42], length_cm: 43.2, width_cm: 26.5, area_m2: 0.0747 } })).text, 'متوسطة');
  // another measured pack: its one value, through the same function
  assert.equal(paverSeverity(measuredPack({ measures: { ...measuredPack().measures, max_depth_mm: 35, length_mm: 300, width_mm: 300 } })).text, 'متوسطة');
  // no diameter: nothing is guessed
  for (const p of [measuredPack({ measures: { ...measuredPack().measures, length_mm: null } }), lidarPack({ scan: { ...scan, width_cm: undefined } })]) {
    assert.deepEqual(paverSeverity(p), { text: SEVERITY_NONE_AR, mark: null, band: null });
    assert.equal(tableRows(p).find((r) => r.key === 'band').value, 'الخطورة غير قابلة للحساب');
  }
  assert.equal(SEVERITY_LABEL_AR, 'الخطورة (PAVER)');
  assert.equal(SEVERITY_SOURCE_AR, 'الخطورة وفق مصفوفة العمق × القطر (PAVER / ASTM D6433)، بأقصى العمق ومتوسط القطر؛ قيمها من دليل PAVER العام.', 'the site\'s own rule name (rules.js SEVERITY_NAME_AR)');
  assert.deepEqual(Object.values(SEVERITY_MARKS).map((m) => m.shape), ['ring', 'ring', 'dot', 'triangle']);
  // no EXPRO left on the 3D page's files
  for (const f of ['js/hologram3d-core.js', 'js/hologram3d-draw.js', 'js/hologram3d-stage.js', 'js/hologram3d.js', 'hologram-demo/index.html']) assert.doesNotMatch(read(f), /EXPRO|فئة EXPRO/, f);
  assert.ok(read('js/hologram3d.js').includes('SEVERITY_SOURCE_AR);'), 'the source sentence is on the sheet\'s note');
});
