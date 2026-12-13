// Hologram demo viewer (rased/hologram-demo/index.html), the report sheet: the three modes say what they are, an
// illustrative or estimated pack can never carry a measurement, the estimated band stays locked until its registered
// test passes, values are printed in the measured mode only («غير مقاس» otherwise), the drawings are cleaned for
// display while every number stays the unsmoothed one, no level is shown in green, and the page is a demo route:
// not linked from the site and without any data in the repository.
// The packs built below are test inputs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { contourLevel } from '../js/contours.js';
import {
  MODES, BANDS, BAND_EDGES_MM, RAMP, EMPTY_AR, NOT_MEASURED_AR, NO_SCALE_AR, bandOf, rampRgb, modeAllowed, firstMode, decodePack,
  illustrativeField, cleanForDisplay, maskLoop, planDims, patchWeight, exaggeration, gridStepCm, displayModel, sectionAt,
  windowAround, shownMeasures, tableRows, attribution,
} from '../js/hologram3d-core.js';
import { drawPlan, drawSection, drawDepthScale, drawSheet } from '../js/hologram3d-draw.js';

const R = new URL('../', import.meta.url), ES = new URL('../../', import.meta.url);
const read = (u, base = R) => readFileSync(new URL(u, base), 'utf8');
const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');
const NUMBER = /\d[\d.,]*\s*(مم|mm|سم|لتر|cm)/;          // a measurement-looking number

function measuredPack(over = {}) {
  const nx = 8, ny = 6, d = new Int16Array(nx * ny), lab = new Uint8Array(nx * ny);
  for (let y = 1; y < 5; y++) for (let x = 2; x < 6; x++) { d[y * nx + x] = 300 + 10 * x; lab[y * nx + x] = 1; }   // 30.0 mm + x mm
  d[0] = -32768;                                                                                                   // no reading
  return { schema: 'sahood.hologram-pack/1', mode: 'measured', id: 't', dataset: 'pothrgbd', dataset_name: 'TEST INPUT', method: 'rgbd', made: '2026-12-13',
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

test('each mode carries the owner\'s on-screen label, and only the measured mode shows numbers', () => {
  assert.equal(MODES.illustrative.label, 'تمثيل توضيحي، ليس قياسًا');
  assert.equal(MODES.estimated.label, 'تقدير تقريبي لفئة العمق، يؤكده المفتش');
  assert.equal(MODES.measured.label, 'قياس بكاميرا عمق/فيديو، يؤكده المفتش');
  assert.deepEqual(Object.entries(MODES).map(([k, m]) => [k, m.numbers, m.bands]), [['illustrative', false, false], ['estimated', false, true], ['measured', true, true]]);
  assert.equal(EMPTY_AR, 'لا تتوفر بيانات بعد');
  assert.equal(NOT_MEASURED_AR, 'غير مقاس');
});

test('EXPRO bands: under 25, 25 to 50, over 50 mm; a mark and words together, never green', () => {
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
  for (const f of ['js/hologram3d-core.js', 'js/hologram3d-draw.js', 'js/hologram3d-view.js', 'js/hologram3d.js', 'css/hologram3d.css']) {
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
  assert.equal(m[6].value, '25–50 مم');
  assert.equal(m[6].band.shape, 'dot');
  assert.equal(tableRows(measuredPack({ measures: { ...measuredPack().measures, near_edge: true } }))[6].note, 'على الحد بين فئتين: يُتحقق بالمسطرة');
  for (const pack of [outlinePack(), outlinePack({ mode: 'estimated', band_pred: 'high' })]) {
    const rows = tableRows(pack);
    assert.deepEqual(rows.map((r) => r.key), keys);
    assert.ok(rows.slice(0, 6).every((r) => r.kind === 'measure' && r.value === null), `${pack.mode}: no measurement value`);
    assert.ok(rows.slice(7).every((r) => r.kind === 'meta' && typeof r.value === 'string' && r.value.length > 0));
  }
  assert.equal(tableRows(outlinePack())[6].value, null, 'illustrative: no band');
  const est = tableRows(outlinePack({ mode: 'estimated', band_pred: 'high' }))[6];
  assert.equal(est.value, 'تقدير: أكثر من 50 مم');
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
  assert.ok(g.texts.includes('ورقة تقرير حفرة') && g.texts.includes(MODES.illustrative.label) && g.texts.includes('عرض تجريبي، ليس للنشر'));
  assert.ok(!g.texts.some((s) => NUMBER.test(s)), 'no measurement-looking number');
  assert.ok(g.texts.some((s) => s.includes('AlElaiwi')) && g.texts.some((s) => s.includes('CC BY 4.0')), 'attribution in the title block');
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
  for (const s of ['>مجسّم<', '>سطح<', '>صورة<', '>قبل<', '>بعد<', '>هولوقرام<', '>إعادة الزاوية<', '>تنزيل PNG<', '>طباعة / PDF<']) assert.ok(html.includes(s), s);
  const js = read('js/hologram3d.js');
  for (const dep of ["from './hologram3d-view.js'", "from './hologram3d-draw.js'", "from './surface.js'", "from './contours.js'", "from './hologram3d-core.js'"]) assert.ok(js.includes(dep), dep);
  const view = read('js/hologram3d-view.js');
  for (const dep of ["from 'three'", "from '../vendor/three/OrbitControls.js'", "from './hologram.js'", "from './contours.js'"]) assert.ok(view.includes(dep), dep);
  assert.doesNotMatch(js + view, /from '\.\/viewer3d\.js'/, 'the site\'s own 3D view is left alone');
  assert.match(js, /catch \(e\) \{[^}]*state\.no3d = true/, 'a WebGL failure keeps the plan, the section and the table');
  assert.match(view, /MeshLambertMaterial/, 'soft shading without specular');
  assert.doesNotMatch(view, /MeshPhong|MeshStandard|MeshPhysical|PointsMaterial|new THREE\.Points/, 'no specular material and no point cloud');
  assert.match(view, /ELEVATION = \(35 \* Math\.PI\) \/ 180, FILL = 0\.6/);
  for (const src of [js, view, read('js/hologram3d-draw.js'), read('js/hologram3d-core.js')]) assert.doesNotMatch(src, /innerHTML|insertAdjacentHTML|document\.write/);
  const css = read('css/hologram3d.css');
  assert.match(css, /@media print\{\s*@page\{size:A4 portrait/);
  assert.match(css, /aspect-ratio:210\/297/);
});

test('a demo route only: not linked from the site, not cached by the service worker, and no data in the repository', () => {
  for (const [f, base] of [['index.html', ES], ['summary.html', ES], ['sw.js', ES], ['index.html', R], ['view.html', R], ['sw.js', R], ['nav-link.js', R], ['js/app.js', R], ['js/real-page.js', R]]) {
    assert.doesNotMatch(read(f, base), /hologram3d|hologram-demo/, `${f} must not mention the demo page`);
  }
  assert.equal(existsSync(new URL('hologram-demo/hologram-data', R)), false, 'the packs live outside the repository');
  assert.match(read('.gitignore', ES), /^rased\/hologram-demo\/hologram-data\/$/m);
});
