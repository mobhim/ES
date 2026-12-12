// Hologram demo viewer (rased/hologram-demo/index.html): the three modes say what they are, an illustrative or estimated
// pack can never carry a measurement, the estimated band stays locked until its registered test passes, and the
// page is a demo route: not linked from the site and without any data in the repository.
// The packs built below are test inputs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import {
  MODES, BANDS, EMPTY_AR, bandOf, depthColor, modeAllowed, firstMode, decodePack, illustrativeField, rimOf, toResult,
  profileAt, shownMeasures, attribution, ROAD_COLOR,
} from '../js/hologram3d-core.js';

const R = new URL('../', import.meta.url), ES = new URL('../../', import.meta.url);
const read = (u, base = R) => readFileSync(new URL(u, base), 'utf8');
const b64 = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength).toString('base64');

function measuredPack(over = {}) {
  const nx = 8, ny = 6, d = new Int16Array(nx * ny), lab = new Uint8Array(nx * ny);
  for (let y = 1; y < 5; y++) for (let x = 2; x < 6; x++) { d[y * nx + x] = 300 + 10 * x; lab[y * nx + x] = 1; }   // 30.0 mm + x mm
  d[0] = -32768;                                                                                                   // no reading
  return { schema: 'sahood.hologram-pack/1', mode: 'measured', id: 't', dataset: 'pothrgbd', licence: 'CC-BY-4.0', credit: 'Yurdakul & Taşdemir 2025',
    doi: '10.21227/z8eq-sf60', nx, ny, cell_mm: 5, depth_01mm_b64: b64(d), label_b64: b64(lab),
    measures: { max_depth_mm: 35, area_cm2: 4, volume_l: 0.013, quality: 'ok', band: 'medium', near_edge: false, ring_sd_mm: 2 }, ...over };
}
const outlinePack = (over = {}) => ({ schema: 'sahood.hologram-pack/1', mode: 'illustrative', id: 'o', dataset: 'vpp', licence: 'CC-BY-4.0',
  credit: 'AlElaiwi et al., VPP v5', doi: '10.17632/bb7b8vtwry.5', w: 100, h: 80, polygon: [[20, 20], [80, 20], [80, 60], [20, 60]], ...over });

test('each mode carries the owner\'s on-screen label, and only the measured mode shows numbers', () => {
  assert.equal(MODES.illustrative.label, 'تمثيل توضيحي، ليس قياسًا');
  assert.equal(MODES.estimated.label, 'تقدير تقريبي لفئة العمق، يؤكده المفتش');
  assert.equal(MODES.measured.label, 'قياس بكاميرا عمق/فيديو، يؤكده المفتش');
  assert.deepEqual(Object.entries(MODES).map(([k, m]) => [k, m.numbers, m.bands]), [['illustrative', false, false], ['estimated', false, true], ['measured', true, true]]);
  assert.equal(EMPTY_AR, 'لا تتوفر بيانات بعد');
});

test('EXPRO bands: under 25, 25 to 50, over 50 mm; colour, shape and words together', () => {
  assert.deepEqual([0, 24.9, 25, 50, 50.1, 300].map(bandOf), [0, 0, 1, 1, 2, 2]);
  assert.deepEqual(BANDS.map((b) => b.color), ['#19C37D', '#E8B931', '#E5484D']);
  assert.equal(new Set(BANDS.map((b) => b.shape)).size, 3);
  assert.deepEqual(BANDS.map((b) => b.ar), ['أقل من 25 مم', '25–50 مم', 'أكثر من 50 مم']);
  assert.equal(depthColor(1), ROAD_COLOR);
  assert.equal(depthColor(30), '#E8B931');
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
  assert.ok(rimOf(f.mask, f.w, f.h).every(([x, y]) => f.mask[y * f.w + x] === 1));
  assert.throws(() => illustrativeField([[0, 0]], 10, 10));
});

test('the object given to PotholeViewer: real units only when measured; «after» levels the outlined area', () => {
  const m = toResult(decodePack(measuredPack()));
  assert.equal(m.cmPerPx, 0.5);
  assert.ok(Math.abs(m.depthCm[1 * 8 + 5] - 3.5) < 1e-6);
  assert.ok(Math.abs(m.measurements.max_depth_cm - 3.5) < 1e-6);
  assert.equal(m.depthCm[0], 0, 'a cell without a reading is drawn at road level');
  assert.equal(Math.max(...toResult(decodePack(measuredPack()), { after: true }).depthCm), 0);
  const o = toResult(decodePack(outlinePack()));
  assert.equal(o.depthCm, null, 'no scale: the viewer draws a relative shape');
  assert.ok(Number.isNaN(o.measurements.max_depth_cm));
  assert.equal(Math.max(...toResult(decodePack(outlinePack()), { after: true }).rel), 0);
});

test('cross-section: a row of the field, in mm when measured and unitless otherwise', () => {
  const f = decodePack(measuredPack());
  const p = profileAt(f, 0.5);
  assert.equal(p.unit, 'mm');
  assert.equal(p.points.length, 8);
  assert.equal(p.max, 35);
  assert.equal(profileAt(f, 0).max, null, 'a row outside the outline has no depth to report');
  assert.equal(profileAt(decodePack(outlinePack()), 0.5).unit, null);
});

test('dataset content is shown only with its credit, licence and the changes made', () => {
  const a = attribution(measuredPack());
  assert.equal(a.licence, 'CC BY 4.0');
  assert.equal(a.licenceUrl, 'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(a.sourceUrl, 'https://doi.org/10.21227/z8eq-sf60');
  assert.match(a.changes, /العمق المقاس/);
  assert.match(attribution(outlinePack()).changes, /توضيحي/);
  assert.throws(() => attribution({ ...outlinePack(), licence: 'unknown' }));
  assert.throws(() => attribution({ ...outlinePack(), credit: '' }));
  assert.equal(attribution({ ...measuredPack(), licence: 'MIT', doi: null, source_url: 'https://github.com/ruirangerfan/stereo_pothole_datasets' }).licence, 'MIT');
});

test('the page: its own CSP with the import-map hash, no inline code, reuses the site\'s 3D view', () => {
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
  const js = read('js/hologram3d.js');
  for (const dep of ["from './viewer3d.js'", "from './surface.js'", "from './contours.js'", "from './hologram3d-core.js'"]) assert.ok(js.includes(dep), dep);
  assert.match(js, /new PotholeViewer\(/);
  assert.match(js, /catch \(e\) \{[^}]*state\.no3d = true/, 'a WebGL failure falls back to the 2D view');
  assert.doesNotMatch(js, /innerHTML|insertAdjacentHTML|document\.write/);
});

test('a demo route only: not linked from the site, not cached by the service worker, and no data in the repository', () => {
  for (const [f, base] of [['index.html', ES], ['summary.html', ES], ['sw.js', ES], ['index.html', R], ['view.html', R], ['sw.js', R], ['nav-link.js', R], ['js/app.js', R], ['js/real-page.js', R]]) {
    assert.doesNotMatch(read(f, base), /hologram3d/, `${f} must not mention the demo page`);
  }
  assert.equal(existsSync(new URL('hologram-demo/hologram-data', R)), false, 'the packs live outside the repository');
  assert.match(read('.gitignore', ES), /^rased\/hologram-demo\/hologram-data\/$/m);
});
