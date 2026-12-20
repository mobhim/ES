// Hologram demo viewer, pure part (no DOM, no three.js): modes and their on-screen labels, the severity of a measured
// pothole by the site's own PAVER / ASTM D6433 function (plausibility.js scanSeverity), the estimated mode's depth bands,
// height-field packs, the display model (one regular grid, cleaned for drawing), the closed outline, plan
// dimensions, the section A–A, the data table, the hologram's callouts and build-in timeline, attribution lines.
//
// Three modes, and what each may show:
//   illustrative  a VPP outline with a unitless schematic dip. No depth number, no band: every value «غير مقاس».
//   estimated     the same shape with an estimated depth band. Allowed only when the registered test passed
//                 (ES-rased docs/hologram/REGISTER.md, R-3D-01): index.register.passed === true.
//   measured      a height field measured by a depth camera, a stereo rig, a scaled video reconstruction or the owner's
//                 phone LiDAR scans (Al-Ahsa; only the scans the shipped quality gate passed). Its label
//                 names the source. Its values appear only when the pack's scale check is «confirmed» on a basis
//                 the viewer can state (ES-rased docs/hologram/SCALE_CHECK.md), and that sentence goes with them;
//                 until then every value reads «بانتظار التحقق من المقياس» and the shape is drawn without any
//                 unit. A pack with partial coverage shows its sizes as «… على الأقل».
// Drawing and measuring are kept apart: displayModel() cleans and smooths a copy for the drawings only; every number
// on the sheet comes from the pack's measures or from the unsmoothed readings (sectionAt).
// The page reads ./hologram-data/, shipped with the site since 2026-12-15 (owner): outline packs of the photos the site
// already publishes (VPP and CPRID examples, CC BY 4.0) and the owner's own scans as geometry and measurements only. ES-rased scripts/hologram/export_site.py writes it; Rui Fan,
// RSRD and PothRGBD packs never ship.

import { scanSeverity } from './plausibility.js';
import { POTHOLE, SEVERITY_AR, SEVERITY_NAME_AR } from './rules.js';

export const MODES = Object.freeze({
  illustrative: { ar: 'توضيحي', label: 'تمثيل توضيحي، ليس قياسًا', numbers: false, bands: false },
  estimated: { ar: 'فئة تقديرية', label: 'تقدير تقريبي لفئة العمق، يؤكده المفتش', numbers: false, bands: true },
  measured: { ar: 'مقاس', numbers: true, bands: true },
});
// A measured pack's label says how it was measured (owner, 2026-12-13). A pack with another method is refused.
export const MEASURED_LABELS = Object.freeze({
  stereo: 'قياس بكاميرا مجسّمة، يؤكده المفتش',
  rgbd: 'قياس بكاميرا عمق، يؤكده المفتش',
  video: 'قياس من فيديو، يؤكده المفتش',
  lidar: 'قياس حقيقي — مسح ميداني، الأحساء',          // the owner's own Al-Ahsa scans (owner's label, 2026-12-19)
});
/** The on-screen label of a pack: its source for a measured pack, the mode's sentence otherwise. */
export function modeLabel(pack) {
  if (pack?.mode !== 'measured') return MODES[pack.mode].label;
  const l = MEASURED_LABELS[pack.method];
  if (!l) throw new Error('measured pack without a known method');
  return l;
}
export const SCALE_PENDING_AR = 'بانتظار التحقق من المقياس';
export const AT_LEAST_AR = 'على الأقل';
/**
 * How a confirmed scale was established, in the words shown beside the values (owner, 2026-12-13;
 * docs/hologram/SCALE_CHECK.md). stereo_baseline: the clouds' own baseline against the camera maker's.
 */
const SCALE_BASIS_AR = {
  stereo_baseline: (sc) => (Number.isInteger(sc.baseline_mm) && sc.baseline_mm > 0 ? `المقياس مستنتج من قاعدة الكاميرا المجسّمة (${sc.baseline_mm} مم)` : ''),
  // a phone LiDAR scan is exported in metres; it is shown only with the owner's tape reading beside it, and only
  // when its depth is within 1 cm of that reading (owner, 2026-12-14: the sentence and the tolerance; the tape itself
  // is good to about ± 5 mm). A scan that disagrees with its tape, or does not say how far it is from it, shows no
  // number at all, so the «± 1 سم» in the sentence is true of every pack that carries it.
  lidar_tape: (sc, pack) => (pack.method === 'lidar' && pack.tape?.agrees === true && tapeText(pack) && tapeWithin(pack) ? 'المقياس من مسح LiDAR بالمتر، وعمقه مطابق لقراءة الشريط (± 1 سم)' : ''),
};
/** Tolerance of a field scan's depth against its tape reading, in mm (owner, 2026-12-14). */
export const TAPE_TOLERANCE_MM = 10;
const tapeWithin = (pack) => Number.isFinite(pack?.tape?.outside_mm) && Math.abs(pack.tape.outside_mm) <= TAPE_TOLERANCE_MM;
/** The owner's tape reading of a field scan's depth, in cm: '9' or '3–4'. null when the pack has none. */
export function tapeText(pack) {
  const t = pack?.tape?.cm, ok = (x) => typeof x === 'number' && Number.isFinite(x) && x > 0;
  if (ok(t)) return String(+t.toFixed(1));
  if (Array.isArray(t) && t.length === 2 && ok(t[0]) && ok(t[1]) && t[0] < t[1]) return `${+t[0].toFixed(1)}–${+t[1].toFixed(1)}`;
  return null;
}
/** The sentence that goes with a measured pack's values: where its scale comes from. '' when it has no stated basis. */
export const scaleNote = (pack) => (pack?.mode === 'measured' && pack.scale_check?.status === 'confirmed' && SCALE_BASIS_AR[pack.scale_check.basis]?.(pack.scale_check, pack)) || '';
/** May this measured pack show numbers? Its scale check is confirmed AND the viewer can say on what basis. */
export const scaleConfirmed = (pack) => scaleNote(pack) !== '';
/**
 * A synthetic fixture of the browser probe (make_test_packs.py), never data: stamped on the hologram, on the sheet and
 * on the sheet's picture, and never exported or printed from the page's buttons.
 */
export const TEST_INPUT_AR = 'مدخل اختبار · ليس بيانات ولا قياسًا';
export const NO_EXPORT_TEST_AR = 'مدخل اختبار: لا يُصدَّر ولا يُطبع.';
export const isTestInput = (pack) => !!pack && (pack.test_input === true || pack.scale_check?.test_input === true || pack.dataset === 'test');
export const exportAllowed = (pack) => !!pack && !isTestInput(pack);
/** What stands where a value may not be shown. */
export const noneText = (pack) => (pack?.mode === 'measured' && !scaleConfirmed(pack) ? SCALE_PENDING_AR : NOT_MEASURED_AR);
export const EMPTY_AR = 'لا تتوفر بيانات بعد';
export const LOCKED_AR = 'غير مفعّل: لم يجتز التقدير اختباره المسجّل.';
export const NO_3D_AR = 'العرض ثلاثي الأبعاد غير متاح في هذا المتصفح؛ يظهر المسقط والمقطع والجدول.';
export const NOT_MEASURED_AR = 'غير مقاس';
export const NO_SCALE_AR = 'بلا مقياس';
export const NOT_RECORDED_AR = 'غير مسجّل';

// The ESTIMATED mode's depth bands (locked until R-3D-01 passes): a predicted depth range, not a severity.
// SAHOOD rules §8: colour and shape together, never colour alone, and no green for a level (green means «متوقَّع»
// only). The three bands take the guide's «مستقر», «مراقبة» and «مرتفع» marks; the words are the depth ranges.
export const BANDS = Object.freeze([
  { key: 'low', ar: 'أقل من 25 مم', color: '#8B8070', shape: 'ring' },
  { key: 'medium', ar: '25–50 مم', color: '#AD7A05', shape: 'dot' },
  { key: 'high', ar: 'أكثر من 50 مم', color: '#C8600F', shape: 'triangle' },
]);
// Depth levels drawn on a measured surface (25 and 50 mm: the depth rows of PAVER's pothole table, rules.js POTHOLE).
// They are levels in words, not a severity: a pothole's severity needs its diameter too (below).
export const BAND_EDGES_MM = Object.freeze([...POTHOLE.depthUpperMm.filter(Number.isFinite)]);

// A measured pothole's severity (owner, 2026-12-19): only the site's own function, plausibility.js scanSeverity
// (rules.js: the ASTM D6433 pothole matrix, values from the PAVER manual), max depth × mean diameter, with no threshold of
// this viewer's own. A field scan gives it the scan's own numbers (pack.scan, the record's); another measured pack its
// max depth, length, width and area as one value. Without a diameter: «الخطورة غير قابلة للحساب».
export const SEVERITY_LABEL_AR = 'الخطورة (PAVER)';
export const SEVERITY_NONE_AR = 'الخطورة غير قابلة للحساب';
// the rule's name as the rest of the site writes it (rules.js SEVERITY_NAME_AR, main since 2026-12-19)
export const SEVERITY_SOURCE_AR = `الخطورة وفق ${SEVERITY_NAME_AR}، بأقصى العمق ومتوسط القطر؛ قيمها من دليل PAVER العام.`;
// the guide's marks, by severity: the shape goes with the words, never the colour alone
export const SEVERITY_MARKS = Object.freeze({
  below: { key: 'below', color: '#8B8070', shape: 'ring' }, low: { key: 'low', color: '#8B8070', shape: 'ring' },
  medium: { key: 'medium', color: '#AD7A05', shape: 'dot' }, high: { key: 'high', color: '#C8600F', shape: 'triangle' },
});
const okNum = (x) => typeof x === 'number' && Number.isFinite(x);
/** The numbers plausibility.js scanSeverity reads, from a measured pack; null when it has no diameter. */
function severityInput(pack) {
  if (pack.scan && pack.scan.found === true) return okNum(pack.scan.length_cm) && okNum(pack.scan.width_cm) ? pack.scan : null;
  const m = pack.measures || {};
  if (!okNum(m.length_mm) || !okNum(m.width_mm) || !okNum(m.max_depth_mm)) return null;
  const d = m.max_depth_mm / 10;
  return { found: true, max_depth_cm: [d, d, d], length_cm: m.length_mm / 10, width_cm: m.width_mm / 10, area_m2: okNum(m.area_cm2) ? m.area_cm2 / 1e4 : 0,
    volume_l: m.volume_l ?? 0, cell_cm: 0 };
}
/**
 * { text, mark, band } of a measured pack, or null for a pack that shows no number. A partial reading (every size a
 * lower bound) settles the class only upward: «لا تقل عن …», as the report page writes it.
 */
export function paverSeverity(pack) {
  const inp = severityInput(pack);
  if (!inp) return { text: SEVERITY_NONE_AR, mark: null, band: null };
  const s = scanSeverity(inp);
  if (!s?.band) return { text: 'الخطورة غير مصنّفة من المسح', mark: null, band: null };
  const { from, to, single } = s.band, partial = !!pack.measures?.partial;
  const text = partial ? (from === 'below' ? 'دون حد التصنيف على الأقل' : `لا تقل عن ${SEVERITY_AR[from]}`)
    : single ? (from === 'below' ? SEVERITY_AR.below : SEVERITY_AR[from]) : `${SEVERITY_AR[from]} إلى ${SEVERITY_AR[to]}`;
  return { text, mark: SEVERITY_MARKS[partial ? from : to], band: s.band };
}

// Drawing colours: brand neutrals only.
export const INK = '#2A1F17';          // Qasr Brown: lines and text
export const INK_2 = '#5B5141';        // secondary text, thin lines
export const PAPER = '#F1E8D7';        // Light Sand: the sheet
export const GROUND = '#E9DDC5';       // road surface in the drawings
export const STONE = '#CDBB9B';        // grid and rules
export const HATCH = '#A99A6E';        // section hatching
export const PATCH_COLOR = '#6F4E33';  // the «after» patch (Adobe)
// Depth gradient, darker = deeper: road tone, Poster Sand, Adobe, Qasr Brown.
export const RAMP = Object.freeze([[0, '#E9DDC5'], [0.18, '#DFC7A2'], [0.62, '#6F4E33'], [1, '#2A1F17']]);
// The hologram's light on its dark stage (SAHOOD rules §8 and §10, dark mode): neutral sand below 25 mm, the
// «مراقبة» mark's colour from 25 to 50 mm, the «مرتفع» mark's colour above 50 mm; the rings carry their value in
// words, so no level is told by colour alone. Without a scale everything is neutral sand.
export const HOLO = Object.freeze({ light: '#F1E8D7', sand: '#DFC7A2', text2: '#BDB1A6', low: '#B8AFA3', medium: '#E8B931', high: '#F08A3C', panel: '#1D150F', line: '#524032' });

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const RAMP_RGB = RAMP.map(([t, h]) => [t, hex(h)]);

/** Colour of the depth gradient at t in 0..1 (0 = road level, 1 = the scale's deepest): [r, g, b] in 0..255. */
export function rampRgb(t) {
  const x = Math.max(0, Math.min(1, Number.isFinite(t) ? t : 0));
  for (let k = 1; k < RAMP_RGB.length; k++) {
    const [t0, a] = RAMP_RGB[k - 1], [t1, b] = RAMP_RGB[k];
    if (x <= t1) { const f = (x - t0) / (t1 - t0); return [0, 1, 2].map((c) => Math.round(a[c] + (b[c] - a[c]) * f)); }
  }
  return RAMP_RGB[RAMP_RGB.length - 1][1].slice();
}

/** Estimated-mode depth band index of a depth in mm: 0 below 25, 1 from 25 to 50 inclusive, 2 above 50 (same as common.band_of). */
export function bandOf(mm) {
  if (mm < BAND_EDGES_MM[0]) return 0;
  return mm <= BAND_EDGES_MM[1] ? 1 : 2;
}

/** May this mode be opened with this index? The estimated band needs the registered test to have passed. */
export function modeAllowed(mode, index) {
  if (!MODES[mode] || !index) return false;
  if (mode === 'estimated' && index.register?.passed !== true) return false;
  return Array.isArray(index[mode]) && index[mode].length > 0;
}

/** The first mode with data, best evidence first; null when there is none. */
export function firstMode(index) {
  return ['measured', 'estimated', 'illustrative'].find((m) => modeAllowed(m, index)) || null;
}

function bytes(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** The owner's own field scan (owner, 2026-12-15: geometry and measurements only until a privacy review). */
export const isOwnerScan = (pack) => !!pack && (pack.licence === 'OWNER' || pack.method === 'lidar' || pack.dataset === 'field');

/** A pack's photo bytes (JPEG), or null. Never for an owner's scan: its «صورة» view stays off even if a photo came with it. */
export function photoBytes(pack) {
  return pack.photo_jpeg_b64 && !isOwnerScan(pack) ? bytes(pack.photo_jpeg_b64) : null;
}

/**
 * Decode and check a pack. Returns a field: { mode, w, h, unitCm (null = no scale), depthMm (Float32Array, NaN =
 * no reading) or rel (unitless 0..1), mask (Uint8Array), poly (outline packs: the outline in field cells),
 * noData (share of cells without a reading) }.
 * Throws on a pack that is not what its mode says (a number in an illustrative pack, a wrong size).
 */
export function decodePack(pack) {
  if (pack?.schema !== 'sahood.hologram-pack/1' || !MODES[pack.mode]) throw new Error('not a hologram pack');
  if (pack.mode === 'measured') {
    const { nx, ny } = pack;
    const raw = bytes(pack.depth_01mm_b64), lab = bytes(pack.label_b64);
    if (!(nx > 3 && ny > 3) || raw.length !== nx * ny * 2 || lab.length !== nx * ny || !(pack.cell_mm > 0)) throw new Error('measured pack: wrong size');
    if (pack.measures?.quality !== 'ok' || !(pack.measures.max_depth_mm > 0)) throw new Error('measured pack without an accepted measurement');
    modeLabel(pack);                                       // a measured pack must name its source
    const dv = new DataView(raw.buffer), depthMm = new Float32Array(nx * ny);
    let nan = 0;
    for (let i = 0; i < nx * ny; i++) {
      const q = dv.getInt16(i * 2, true);
      if (q === -32768) { depthMm[i] = NaN; nan++; } else depthMm[i] = q / 10;
    }
    if (!scaleConfirmed(pack)) {
      // scale not confirmed: the shape alone, unitless (0 at road level, 1 at its deepest); no reading leaves here
      const clean = cleanForDisplay(depthMm, nx, ny), rel = new Float32Array(nx * ny);
      let top = 0;
      for (let i = 0; i < clean.length; i++) if (lab[i] && clean[i] > top) top = clean[i];
      if (top > 0) for (let i = 0; i < rel.length; i++) rel[i] = Math.max(0, Math.min(1, clean[i] / top));
      return { mode: 'measured', pending: true, w: nx, h: ny, unitCm: null, rel, mask: lab, noData: nan / (nx * ny) };
    }
    return { mode: 'measured', w: nx, h: ny, unitCm: pack.cell_mm / 10, depthMm, mask: lab, noData: nan / (nx * ny) };
  }
  // illustrative / estimated: an outline only. A depth, a volume or a measure in such a pack is refused.
  if (pack.measures || pack.depth_01mm_b64 || pack.max_depth_mm != null) throw new Error(`${pack.mode} pack must not carry a measurement`);
  if (pack.mode === 'estimated' && !BANDS.some((b) => b.key === pack.band_pred)) throw new Error('estimated pack without a band');
  if (pack.mode === 'illustrative' && pack.band_pred) throw new Error('illustrative pack must not carry a band');
  // field_box (a published photo shown whole): the shape is built over the pothole's surroundings only; the polygon and
  // the photo keep the photo's own pixels
  const fb = Array.isArray(pack.field_box) && pack.field_box.length === 4 ? pack.field_box : null;
  const f = fb ? illustrativeField(pack.polygon.map(([x, y]) => [x - fb[0], y - fb[1]]), fb[2] - fb[0], fb[3] - fb[1]) : illustrativeField(pack.polygon, pack.w, pack.h);
  return { mode: pack.mode, unitCm: null, noData: 0, ...f, bandPred: pack.band_pred || null };
}

/** Squared Euclidean distance transform of one line (Felzenszwalb and Huttenlocher), in place helper. */
function edt1d(f, n, d, v, z) {
  let k = 0;
  v[0] = 0; z[0] = -1e20; z[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
    k++; v[k] = q; z[k] = s; z[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]; }
}

/** Distance (in cells) of every inside cell to the nearest outside cell; the grid's border counts as outside. */
export function distanceInside(mask, w, h) {
  const W = w + 2, H = h + 2, BIG = 1e12, g = new Float64Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) g[(y + 1) * W + x + 1] = BIG;
  const n = Math.max(W, H), f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), z = new Float64Array(n + 1);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = g[y * W + x];
    edt1d(f, H, d, v, z);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    edt1d(f, W, d, v, z);
    for (let x = 0; x < W; x++) g[y * W + x] = d[x];
  }
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[y * w + x] = Math.sqrt(g[(y + 1) * W + x + 1]);
  return out;
}

/**
 * Illustrative shape from an outline alone: a smooth, unitless bowl (0 at the outline, 1 at the point furthest
 * from it). It is a drawing aid, not depth: it is made from the outline's geometry and nothing else.
 * polygon: [[x, y], ...] in pixels of a w x h crop. Works on a grid of at most 128 cells a side.
 */
export function illustrativeField(polygon, w, h) {
  if (!Array.isArray(polygon) || polygon.length < 3 || !(w > 3 && h > 3)) throw new Error('outline pack: no polygon');
  const k = Math.min(1, 128 / Math.max(w, h));
  const gw = Math.max(4, Math.round(w * k)), gh = Math.max(4, Math.round(h * k));
  const poly = polygon.map(([x, y]) => [x * (gw / w), y * (gh / h)]);
  const mask = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y++) {                       // even-odd scanline fill at cell centres
    const xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x0, y0] = poly[i], [x1, y1] = poly[j], cy = y + 0.5;
      if ((y0 > cy) !== (y1 > cy)) xs.push(x0 + ((cy - y0) / (y1 - y0)) * (x1 - x0));
    }
    xs.sort((a, b) => a - b);
    for (let s = 0; s + 1 < xs.length; s += 2) for (let x = Math.max(0, Math.ceil(xs[s] - 0.5)); x <= Math.min(gw - 1, Math.floor(xs[s + 1] - 0.5)); x++) mask[y * gw + x] = 1;
  }
  const d = distanceInside(mask, gw, gh);
  let max = 0;
  for (let i = 0; i < d.length; i++) if (d[i] > max) max = d[i];
  const rel = new Float32Array(gw * gh);
  // a bowl: steep at the outline, level at the bottom
  if (max > 0) for (let i = 0; i < rel.length; i++) { const t = Math.min(1, d[i] / max); rel[i] = t * (2 - t); }
  // the outline in cell-centre coordinates (cell (x, y) covers x..x+1 in polygon units)
  return { w: gw, h: gh, rel, mask, poly: poly.map(([x, y]) => [x - 0.5, y - 0.5]) };
}

// ---------------------------------------------------------------- display model (drawing only)
const median = (a) => { const s = Float64Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

/**
 * Drawing only: readings that stand alone or jump away from their neighbours are taken out (NaN), then gaps are
 * filled from their neighbours. Returns a new array; the input is not changed.
 */
export function cleanForDisplay(src, w, h) {
  const out = Float32Array.from(src), med = new Float32Array(w * h), res = [], near = new Uint8Array(w * h), nb = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    nb.length = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const v = src[yy * w + xx];
      if (Number.isFinite(v)) nb.push(v);
    }
    near[i] = nb.length;
    med[i] = nb.length ? median(nb) : NaN;
    if (Number.isFinite(src[i]) && nb.length >= 3) res.push(Math.abs(src[i] - med[i]));
  }
  const sigma = 1.4826 * median(res), limit = Math.max(5, 4 * sigma);        // mm; never tighter than 5 mm
  for (let i = 0; i < out.length; i++) {
    if (!Number.isFinite(src[i])) continue;
    if (near[i] < 2) out[i] = NaN;                                            // an isolated reading
    else if (near[i] >= 3 && Math.abs(src[i] - med[i]) > limit) out[i] = med[i];   // a spike
  }
  for (let pass = 0; pass < 64; pass++) {                                     // fill gaps from finite neighbours
    let left = 0;
    const prev = Float32Array.from(out);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (Number.isFinite(prev[i])) continue;
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const v = prev[yy * w + xx];
        if (Number.isFinite(v)) { s += v; n++; }
      }
      if (n) out[i] = s / n; else left++;
    }
    if (!left) break;
  }
  for (let i = 0; i < out.length; i++) if (!Number.isFinite(out[i])) out[i] = 0;   // nothing near: road level
  return out;
}

function bilinear(src, w, h, x, y) {
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(x))), y0 = Math.max(0, Math.min(h - 1, Math.floor(y)));
  const x1 = Math.min(w - 1, x0 + 1), y1 = Math.min(h - 1, y0 + 1);
  const fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
  return (src[y0 * w + x0] * (1 - fx) + src[y0 * w + x1] * fx) * (1 - fy) + (src[y1 * w + x0] * (1 - fx) + src[y1 * w + x1] * fx) * fy;
}

/** Edge-preserving smoothing (bilateral, 5 x 5): walls stay, grain goes. Drawing only. */
export function bilateral(src, w, h, sigmaS, sigmaR) {
  const out = new Float32Array(w * h), R = 2, ks = 1 / (2 * sigmaS * sigmaS), kr = 1 / (2 * sigmaR * sigmaR);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = src[y * w + x];
    let s = 0, n = 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const v = src[yy * w + xx], g = Math.exp(-(dx * dx + dy * dy) * ks - (v - c) * (v - c) * kr);
      s += v * g; n += g;
    }
    out[y * w + x] = s / n;
  }
  return out;
}

function gaussian(src, w, h, sigma) {
  const R = Math.max(1, Math.round(2 * sigma)), k = [];
  for (let d = -R; d <= R; d++) k.push(Math.exp(-(d * d) / (2 * sigma * sigma)));
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let pass = 0; pass < 2; pass++) {
    const a = pass ? tmp : src, b = pass ? out : tmp;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0;
      for (let d = -R; d <= R; d++) {
        const xx = pass ? x : x + d, yy = pass ? y + d : y;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        s += a[yy * w + xx] * k[d + R]; n += k[d + R];
      }
      b[y * w + x] = s / n;
    }
  }
  return out;
}

/** Join marching-squares segments [x0, y0, x1, y1, ...] into polylines; closed ones first, longest first. */
export function chainLoops(seg) {
  const key = (x, y) => `${Math.round(x * 1024)},${Math.round(y * 1024)}`;
  const at = new Map(), n = seg.length / 4, used = new Uint8Array(n);
  for (let s = 0; s < n; s++) for (const e of [0, 1]) {
    const k = key(seg[s * 4 + e * 2], seg[s * 4 + e * 2 + 1]);
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(s);
  }
  const loops = [];
  for (let s = 0; s < n; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const pts = [[seg[s * 4], seg[s * 4 + 1]], [seg[s * 4 + 2], seg[s * 4 + 3]]];
    let closed = false;
    for (;;) {
      const [x, y] = pts[pts.length - 1];
      const next = (at.get(key(x, y)) || []).find((q) => !used[q]);
      if (next === undefined) { closed = key(x, y) === key(pts[0][0], pts[0][1]); break; }
      used[next] = 1;
      const a = [seg[next * 4], seg[next * 4 + 1]], b = [seg[next * 4 + 2], seg[next * 4 + 3]];
      pts.push(key(a[0], a[1]) === key(x, y) ? b : a);
    }
    if (closed) pts.pop();
    loops.push({ closed, pts });
  }
  return loops.sort((a, b) => (b.closed - a.closed) || (Math.abs(area(b.pts)) - Math.abs(area(a.pts))));
}

function area(p) {
  let a = 0;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) a += (p[j][0] * p[i][1] - p[i][0] * p[j][1]);
  return a / 2;
}

/** One corner-cutting pass (Chaikin) on a closed polyline: the same shape with softer corners. Drawing only. */
export function chaikin(p) {
  const out = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
  }
  return out;
}

/**
 * The one closed outline of a mask, in cell coordinates: the 0.5 level of the lightly blurred mask, the largest
 * closed loop only. contour(v, nx, ny, level) is the page's marching squares (contours.js).
 */
export function maskLoop(mask, w, h, contour) {
  const W = w + 2, H = h + 2, f = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) f[(y + 1) * W + x + 1] = mask[y * w + x] ? 1 : 0;
  const loops = chainLoops(contour(gaussian(f, W, H, 1.5), W, H, 0.5)).filter((l) => l.closed && l.pts.length >= 3);
  if (!loops.length) return [];
  return chaikin(chaikin(loops[0].pts.map(([x, y]) => [x - 1, y - 1])));
}

/**
 * Longest extent and the extent across it, from the cells inside the outline (principal axes, the same rule as
 * measure3d.py). Cell coordinates: { c, u, v, lu: [min, max], lv: [min, max], lengthCells, widthCells }.
 */
export function planDims(inside, w, h) {
  let n = 0, sx = 0, sy = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside[y * w + x]) { n++; sx += x; sy += y; }
  if (n < 3) return null;
  const cx = sx / n, cy = sy / n;
  let sxx = 0, sxy = 0, syy = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside[y * w + x]) { sxx += (x - cx) ** 2; sxy += (x - cx) * (y - cy); syy += (y - cy) ** 2; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  let u = [Math.cos(th), Math.sin(th)], v = [-Math.sin(th), Math.cos(th)];
  const ext = (a) => { let lo = Infinity, hi = -Infinity; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (inside[y * w + x]) { const p = (x - cx) * a[0] + (y - cy) * a[1]; if (p < lo) lo = p; if (p > hi) hi = p; } return [lo, hi]; };
  let lu = ext(u), lv = ext(v);
  if (lv[1] - lv[0] > lu[1] - lu[0]) { [u, v] = [v, u]; [lu, lv] = [lv, lu]; }
  return { c: [cx, cy], u, v, lu, lv, lengthCells: lu[1] - lu[0] + 1, widthCells: lv[1] - lv[0] + 1 };
}

/** Vertical exaggeration that still fits: the largest of 5, 4, 3, 2 with the drawn depth within `share` of the span. */
export function exaggeration(depthMm, spanCm, share = 0.6) {
  for (const n of [5, 4, 3, 2]) if ((depthMm / 10) * n * 1.15 <= share * spanCm) return n;
  return 1;
}

/** A round grid step in cm that gives about 6 to 14 lines across the span: 10 cm for a road-sized patch. */
export function gridStepCm(spanCm, coarse = false) {
  const steps = [1, 2, 5, 10, 20, 50, 100];
  const s = steps.find((x) => spanCm / x <= 14) || 100;
  return coarse ? steps[Math.min(steps.length - 1, steps.indexOf(s) + 1)] : s;
}

/**
 * For the «بعد» picture only (a visualisation, never a measurement): how much of each display cell the patch covers,
 * 0..1. The outline's cells, with inlets narrower than about 6% of the grid closed, and a feathered edge.
 */
export function patchWeight(inside, gw, gh) {
  const r = Math.max(2, Math.round(0.03 * Math.max(gw, gh)));
  const pass = (src, grow) => {                       // separable box max (grow) or min (shrink), radius r
    const tmp = new Uint8Array(gw * gh), out = new Uint8Array(gw * gh), hit = grow ? 1 : 0;
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      let v = 1 - hit;
      for (let a = Math.max(0, i - r); a <= Math.min(gw - 1, i + r); a++) if (src[j * gw + a] === hit) { v = hit; break; }
      tmp[j * gw + i] = v;
    }
    for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
      let v = 1 - hit;
      for (let b = Math.max(0, j - r); b <= Math.min(gh - 1, j + r); b++) if (tmp[b * gw + i] === hit) { v = hit; break; }
      out[j * gw + i] = v;
    }
    return out;
  };
  const closed = pass(pass(inside, true), false), f = new Float32Array(gw * gh);
  for (let i = 0; i < f.length; i++) f[i] = closed[i] || inside[i] ? 1 : 0;
  return gaussian(f, gw, gh, 0.9);
}

/**
 * The display model: road and pothole on ONE regular grid of square cells, cleaned and lightly smoothed for the
 * drawings. cells = grid cells along the longer side (fewer on a phone).
 * { measured, gw, gh, step (field cells per display cell), cellCm (null without a scale), z (display depth: mm, or
 *   0..1 without a scale), inside, loop (the closed outline, display cells), dims, zTop (the depth scale's end),
 *   maxShown, deepest {i, j}, exagSection, exag3d, relDepth (unitless depth of the bowl in display cells) }
 * contour = contours.js contourLevel (needed for a measured mask).
 */
export function displayModel(field, { cells = 112, contour = null, coarse = false } = {}) {
  const { w, h } = field, measured = !!field.unitCm;
  const step = Math.max(w - 1, h - 1) / (Math.max(8, cells) - 1);
  const gw = Math.max(4, Math.round((w - 1) / step) + 1), gh = Math.max(4, Math.round((h - 1) / step) + 1);
  const src = measured ? cleanForDisplay(field.depthMm, w, h) : field.rel;
  let z = new Float32Array(gw * gh);
  const inside = new Uint8Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const x = Math.min(w - 1, i * step), y = Math.min(h - 1, j * step);
    z[j * gw + i] = bilinear(src, w, h, x, y);
    inside[j * gw + i] = field.mask[Math.round(y) * w + Math.round(x)] ? 1 : 0;
  }
  if (measured) {
    let top = 0;
    for (let i = 0; i < z.length; i++) if (inside[i] && z[i] > top) top = z[i];
    z = bilateral(z, gw, gh, 1.25, Math.max(3, 0.1 * top));
    for (let i = 0; i < z.length; i++) z[i] = Math.max(-0.15 * top, z[i]);      // bumps above the road, kept small
  } else {
    z = gaussian(z, gw, gh, 1);
    for (let i = 0; i < z.length; i++) z[i] = inside[i] ? Math.max(0, z[i]) : 0;
  }
  let loop = [];
  if (field.poly) loop = chaikin(field.poly.map(([x, y]) => [x / step, y / step]));
  else if (contour) loop = maskLoop(inside, gw, gh, contour);
  let maxShown = 0, deepest = { i: gw >> 1, j: gh >> 1 };
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) { const v = z[j * gw + i]; if (inside[j * gw + i] && v > maxShown) { maxShown = v; deepest = { i, j }; } }
  const cellCm = measured ? field.unitCm * step : null;
  const dims = planDims(inside, gw, gh);
  const spanCm = measured ? (gw - 1) * cellCm : null;
  const zTop = measured ? Math.max(60, Math.ceil(maxShown / 10) * 10) : 1;
  const relDepth = dims ? 0.3 * dims.widthCells : 0.15 * Math.min(gw, gh);
  return {
    measured, gw, gh, step, cellCm, z, inside, patch: patchWeight(inside, gw, gh), loop, dims, zTop, maxShown, deepest, relDepth, coarse,
    gridCm: measured ? gridStepCm(spanCm, coarse) : null,
    exagSection: measured ? exaggeration(zTop, spanCm) : null,
    exag3d: measured ? exaggeration(Math.max(1, maxShown), dims ? dims.lengthCells * cellCm : spanCm, 0.3) : null,
  };
}

/**
 * Section A–A: the display row at t in 0..1 (0 = the plan's top edge), drawn left to right as on the plan.
 * { j, crosses (the cut meets the outline), pts: [{ i, z, inside }] (drawing), deepest: { i, mm } or null }.
 * deepest is the deepest UNSMOOTHED reading inside the outline on the field row under the cut; null without a
 * scale or when the cut misses the outline.
 */
export function sectionAt(field, m, t) {
  const j = Math.max(0, Math.min(m.gh - 1, Math.round(t * (m.gh - 1))));
  const pts = [];
  let crosses = false;
  for (let i = 0; i < m.gw; i++) { const inside = !!m.inside[j * m.gw + i]; crosses ||= inside; pts.push({ i, z: m.z[j * m.gw + i], inside, patch: m.patch[j * m.gw + i] }); }
  let deepest = null;
  if (m.measured) {
    const row = Math.max(0, Math.min(field.h - 1, Math.round(j * m.step)));
    for (let x = 0; x < field.w; x++) {
      const v = field.depthMm[row * field.w + x];
      if (field.mask[row * field.w + x] && Number.isFinite(v) && (deepest === null || v > deepest.mm)) deepest = { i: x / m.step, mm: v };
    }
  }
  return { j, t: j / (m.gh - 1), crosses, pts, deepest };
}

/** The window of the display grid the 3D drawing shows: the outline's box with a margin, so the pothole fills the frame. */
export function windowAround(m, margin = 0.16) {
  let i0 = m.gw, i1 = -1, j0 = m.gh, j1 = -1;
  for (let j = 0; j < m.gh; j++) for (let i = 0; i < m.gw; i++) if (m.inside[j * m.gw + i]) { if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; }
  if (i1 < 0) return { i0: 0, i1: m.gw - 1, j0: 0, j1: m.gh - 1 };
  const pad = Math.max(3, Math.round(margin * Math.max(i1 - i0, j1 - j0)));
  return { i0: Math.max(0, i0 - pad), i1: Math.min(m.gw - 1, i1 + pad), j0: Math.max(0, j0 - pad), j1: Math.min(m.gh - 1, j1 + pad) };
}

// ---------------------------------------------------------------- numbers and the data table
const num = (v, d = 0) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
/** A length for the sheet, in cm: one decimal under 20 cm. */
export const cmText = (cm) => num(cm, cm < 20 ? 1 : 0);

/** Numbers a pack may put on screen. Only a measured pack whose scale is confirmed has any. */
export function shownMeasures(pack) {
  if (!scaleConfirmed(pack)) return null;
  const m = pack.measures;
  return {
    maxDepthMm: m.max_depth_mm, meanDepthMm: m.mean_depth_mm ?? null, areaCm2: m.area_cm2 ?? null, volumeL: m.volume_l ?? null,
    lengthCm: m.length_mm != null ? m.length_mm / 10 : null, widthCm: m.width_mm != null ? m.width_mm / 10 : null,
    severity: paverSeverity(pack), ringSdMm: m.ring_sd_mm,
    // part of the outline has no reading (stereo finds nothing on a dark floor): every size is then a lower bound
    partial: !!m.partial, coverage: m.label_coverage ?? null,
  };
}

const METHOD_AR = {
  stereo: 'كاميرا مجسّمة؛ العمق تحت مستوى الطريق المحيط بالحفرة',
  rgbd: 'كاميرا عمق؛ العمق تحت مستوى الطريق المحيط بالحفرة',
  video: 'فيديو بمرجع مقياس؛ العمق تحت مستوى الطريق المحيط بالحفرة',
  lidar: 'مسح LiDAR من جوال (Scaniverse)؛ العمق تحت مستوى الرصف المحيط بالحفرة',
  outline: 'حدود آلية من الصورة (SAM 2.1)؛ الشكل توضيحي بلا عمق',
};

/**
 * Rows of the sheet's data table. A measurement row has value = null when the pack may not show it, and the sheet
 * prints row.none for it («غير مقاس», or «بانتظار التحقق من المقياس»). atLeast marks a lower bound: the sheet
 * writes «على الأقل» after the unit. Source, method and date are not measurements and are always given.
 * A field scan with the owner's tape reading gets one more row right after the measured max depth: «قراءة الشريط».
 * [{ key, label, value, unit, kind: 'measure' | 'tape' | 'band' | 'meta', none?, atLeast?, band?, note? }]
 */
export const TAPE_LABEL_AR = 'قراءة الشريط';
export function tableRows(pack) {
  const m = shownMeasures(pack), none = noneText(pack), atLeast = !!m?.partial;
  const row = (key, label, x, text, unit) => ({ key, label, value: m && x != null ? text(x) : null, unit, kind: 'measure', none, atLeast: atLeast && m && x != null });
  const est = pack.mode === 'estimated' ? BANDS.find((b) => b.key === pack.band_pred) : null;
  const lic = LICENCES[pack.licence];
  return [
    row('length', 'الطول', m?.lengthCm, cmText, 'سم'),
    row('width', 'العرض', m?.widthCm, cmText, 'سم'),
    row('area', 'المساحة', m?.areaCm2, (x) => num(x, x < 100 ? 1 : 0), 'سم²'),
    row('max_depth', 'أقصى عمق', m?.maxDepthMm, (x) => num(x), 'مم'),
    ...(m && tapeText(pack) ? [{ key: 'tape', label: TAPE_LABEL_AR, value: tapeText(pack), unit: 'سم', kind: 'tape' }] : []),
    row('mean_depth', 'متوسط العمق', m?.meanDepthMm, (x) => num(x), 'مم'),
    row('volume', 'الحجم', m?.volumeL, (x) => num(x, x < 1 ? 3 : 2), 'لتر'),
    // a measured pack: the site's PAVER / ASTM D6433 severity; the (locked) estimated mode: its predicted depth range
    m ? { key: 'band', label: SEVERITY_LABEL_AR, value: m.severity.text, unit: null, kind: 'band', none, band: m.severity.mark, note: null }
      : { key: 'band', label: est ? 'فئة العمق التقديرية' : SEVERITY_LABEL_AR, value: est ? `تقدير: ${est.ar}` : null, unit: null, kind: 'band', none, band: est, note: null },
    { key: 'source', label: 'المصدر والترخيص', value: `${pack.dataset_name || pack.dataset || NOT_RECORDED_AR} · ${lic ? lic.name : NOT_RECORDED_AR}`, unit: null, kind: 'meta' },
    { key: 'method', label: 'الطريقة', value: METHOD_AR[pack.method] || (pack.mode === 'measured' ? (pack.source_ar || NOT_RECORDED_AR) : METHOD_AR.outline), unit: null, kind: 'meta' },
    { key: 'date', label: 'تاريخ المعالجة', value: /^\d{4}-\d{2}-\d{2}$/.test(pack.made || '') ? pack.made : NOT_RECORDED_AR, unit: null, kind: 'meta', mono: true },
  ];
}

/** One line about partial coverage for the sheet's note, or '' (measured packs with a confirmed scale only). */
export function coverageNote(pack) {
  const m = shownMeasures(pack);
  if (!m?.partial || m.coverage == null) return '';
  return `تغطية القياس ${Math.round(m.coverage * 100)}% من مساحة الحفرة: أجزاء من القاع بلا قراءة، فكل مقاس حدّ أدنى («${AT_LEAST_AR}»).`;
}

// ---------------------------------------------------------------- the hologram
/**
 * What the hologram's floating callouts say: the same strings as the sheet's table (they are made from its rows).
 * null when the pack may show no number (outline packs, an unconfirmed scale): nothing is floated then.
 * { depth, tape (field scans: the owner's tape reading, shown with the depth), length, width: { label, value, unit, atLeast } | null, band: { band, text, note } }
 */
export function calloutModel(pack) {
  if (!shownMeasures(pack)) return null;
  const rows = Object.fromEntries(tableRows(pack).map((r) => [r.key, r]));
  const pick = (r) => (r.value == null ? null : { label: r.label, value: r.value, unit: r.unit, atLeast: !!r.atLeast });
  return { depth: pick(rows.max_depth), tape: rows.tape ? pick(rows.tape) : null, length: pick(rows.length), width: pick(rows.width), band: { band: rows.band.band, text: rows.band.value, note: rows.band.note } };
}

export const BUILD_MS = 1500;
const clamp01 = (t) => Math.max(0, Math.min(1, t));
/**
 * The build-in, `ms` after it starts (1.5 s in all): the scan beam crosses the plate, the surface rises behind it,
 * then the 25 mm and the 50 mm rings light up and the callouts fade in. Past the end, or under reduced motion
 * (ms = Infinity), it is the finished picture.
 */
export function buildPhase(ms) {
  if (!(ms < BUILD_MS)) return { beam: 1, rise: 1, ring25: 1, ring50: 1, callouts: 1, done: true };
  const t = Math.max(0, ms), b = clamp01(t / 800), r = clamp01((t - 300) / 800);
  return {
    beam: b * b * (3 - 2 * b), rise: 1 - (1 - r) ** 3,
    ring25: clamp01((t - 1100) / 220), ring50: clamp01((t - 1200) / 300), callouts: clamp01((t - 1150) / 350), done: false,
  };
}

/** Drawing quality of the hologram for a device: grid cells, bloom, pixel ratio. A weak phone starts without bloom. */
export function qualityFor({ coarse = false, memory = 4, cores = 4, dpr = 1 } = {}) {
  const weak = coarse && (memory <= 4 || cores <= 4);
  return { cells: coarse ? 72 : 128, bloom: !weak, pixelRatio: Math.min(weak ? 1.5 : 2, dpr || 1) };
}
/** One step down when the measured frame rate is low: first the bloom, then the pixel ratio. null = keep. */
export function stepDown(q, fps) {
  if (!(fps > 0)) return null;
  if (q.bloom && fps < 45) return { ...q, bloom: false };
  if (q.pixelRatio > 1 && fps < 30) return { ...q, pixelRatio: 1 };
  return null;
}

/** AR places the hologram at real size, so it is offered for a measured pack with a confirmed scale only. */
export const arAllowed = (pack, xrSupported) => !!xrSupported && scaleConfirmed(pack);

const LICENCES = {
  'CC-BY-4.0': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  MIT: { name: 'MIT', url: 'https://opensource.org/license/mit' },
  OWNER: { name: 'بيانات ميدانية للمالك، غير منشورة', url: null },       // the owner's own scans: no open licence, no link
};
const CHANGES = {
  illustrative: 'قُصّت الصورة حول الحفرة، ورُسمت حدودها آليًا (SAM 2.1)، والشكل المجسّم توضيحي من الحدود وحدها.',
  estimated: 'قُصّت الصورة حول الحفرة، ورُسمت حدودها آليًا (SAM 2.1)، وفئة العمق تقدير آلي.',
  measured: 'حُوّل العمق المقاس إلى سطح تحت مستوى الطريق المحيط، ونُعّم الرسم للعرض فقط، وقُصّت الصورة حول الحفرة.',
};

/** Attribution of the dataset content on screen (CC BY needs credit, licence, source and the changes made). */
const CHANGES_PUBLISHED = 'الصورة كما هي في أمثلة راصد المنشورة، ورُسمت حدود الحفرة آليًا (SAM 2.1)، والشكل المجسّم توضيحي من الحدود وحدها.';
const CHANGES_LIDAR = 'حُوّل المسح إلى سطح تحت مستوى الرصف المحيط بالحفرة، ونُعّم الرسم للعرض فقط؛ لا يُعرض موقع المسح ولا صورته.';
const OLD_RULE_AR = { surface_noisy: 'سطح المسح مشوّش', ring_noisy: 'حلقة الرصف مشوّشة', too_few_rings: 'حلقات القياس أقل من ثلاث', depth_unstable: 'العمق غير ثابت بين الحلقات', no_ring: 'لا حلقة رصف حول الحفرة' };
export const NOT_BLIND_AR = 'غير أعمى (مضبوط على نفس المسوح)';
/**
 * How a field scan came to be accepted, said on the sheet and under the hologram: the reference-surface rule that
 * accepted it was tuned on these same scans, and the shipped rule's own result stands beside it. '' for other packs.
 */
export function acceptanceNote(pack) {
  const a = pack?.acceptance;
  if (pack?.mode !== 'measured' || !a || a.blind !== false || !a.old_rule) return '';
  const old = a.old_rule.gate === 'passed' ? 'مقبول' : `مرفوض (${OLD_RULE_AR[a.old_rule.reason] || 'بوابة الجودة'})`;
  return `قبول هذا المسح بقاعدة السطح المرجعي الجديدة: ${NOT_BLIND_AR}. القاعدة المعتمدة في الموقع: ${old}.`;
}
export function attribution(pack) {
  const lic = LICENCES[pack.licence];
  if (!lic || !pack.credit) throw new Error('pack without a licence or a credit: not shown');
  return {
    credit: pack.credit, licence: lic.name, licenceUrl: lic.url,
    sourceUrl: pack.doi ? `https://doi.org/${pack.doi}` : (pack.source_url || null),
    changes: pack.method === 'lidar' ? CHANGES_LIDAR : pack.published_file ? CHANGES_PUBLISHED : CHANGES[pack.mode],
  };
}
