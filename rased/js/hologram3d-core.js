// Hologram demo viewer, pure part (no DOM, no three.js): modes and their on-screen labels, EXPRO depth bands,
// height-field packs, the illustrative shape, cross-sections and attribution lines.
//
// Three modes, and what each may show:
//   illustrative  a VPP outline with a unitless schematic dip. No depth number, no band.
//   estimated     the same shape with an estimated depth band. Allowed only when the registered test passed
//                 (ES-rased docs/hologram/REGISTER.md, R-3D-01): index.register.passed === true.
//   measured      a height field measured by a depth camera, a stereo rig or a scaled video reconstruction.
// The data never ships with the site: the page reads ./hologram-data/, which exists only on a local demo server.

export const MODES = Object.freeze({
  illustrative: { ar: 'توضيحي', label: 'تمثيل توضيحي، ليس قياسًا', numbers: false, bands: false },
  estimated: { ar: 'فئة تقديرية', label: 'تقدير تقريبي لفئة العمق، يؤكده المفتش', numbers: false, bands: true },
  measured: { ar: 'مقاس', label: 'قياس بكاميرا عمق/فيديو، يؤكده المفتش', numbers: true, bands: true },
});
export const EMPTY_AR = 'لا تتوفر بيانات بعد';
export const LOCKED_AR = 'غير مفعّل: لم يجتز التقدير اختباره المسجّل.';
export const NO_3D_AR = 'العرض ثلاثي الأبعاد غير متاح في هذا المتصفح؛ يظهر المسقط والمقطع.';

// EXPRO Pavement Maintenance Plan (EOM-ZM0-PL-000050): pothole severity by depth alone.
// Colour, shape and words together (SAHOOD rule: never colour alone). The words are the depth ranges themselves.
export const BANDS = Object.freeze([
  { key: 'low', ar: 'أقل من 25 مم', color: '#19C37D', shape: 'ring' },
  { key: 'medium', ar: '25–50 مم', color: '#E8B931', shape: 'dot' },
  { key: 'high', ar: 'أكثر من 50 مم', color: '#E5484D', shape: 'diamond' },
]);
export const BAND_EDGES_MM = Object.freeze([25, 50]);
export const ROAD_COLOR = '#8B8070';       // at or above the road plane: neutral stone, not a band
export const PATCH_COLOR = '#524032';      // the «after» patch
export const NEUTRAL_TOP = '#F1E8D7';      // illustrative shape and every outline: light sand ...
export const NEUTRAL_DEEP = '#6F4E33';     // ... to adobe brown; never a band colour

/** EXPRO band index of a depth in mm: 0 below 25, 1 from 25 to 50 inclusive, 2 above 50 (same as common.band_of). */
export function bandOf(mm) {
  if (mm < BAND_EDGES_MM[0]) return 0;
  return mm <= BAND_EDGES_MM[1] ? 1 : 2;
}

/** Colour of one surface point: neutral at the road plane (under 2 mm), else its band's colour. */
export function depthColor(mm) {
  return mm < 2 ? ROAD_COLOR : BANDS[bandOf(mm)].color;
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

/** A pack's photo bytes (JPEG), or null. */
export function photoBytes(pack) {
  return pack.photo_jpeg_b64 ? bytes(pack.photo_jpeg_b64) : null;
}

/**
 * Decode and check a pack. Returns a field: { mode, w, h, unitCm (null = no scale), depthMm (Float32Array, NaN =
 * no reading) or rel (unitless 0..1), mask (Uint8Array), noData (share of cells without a reading) }.
 * Throws on a pack that is not what its mode says (a number in an illustrative pack, a wrong size).
 */
export function decodePack(pack) {
  if (pack?.schema !== 'sahood.hologram-pack/1' || !MODES[pack.mode]) throw new Error('not a hologram pack');
  if (pack.mode === 'measured') {
    const { nx, ny } = pack;
    const raw = bytes(pack.depth_01mm_b64), lab = bytes(pack.label_b64);
    if (!(nx > 3 && ny > 3) || raw.length !== nx * ny * 2 || lab.length !== nx * ny || !(pack.cell_mm > 0)) throw new Error('measured pack: wrong size');
    if (pack.measures?.quality !== 'ok' || !(pack.measures.max_depth_mm > 0)) throw new Error('measured pack without an accepted measurement');
    const dv = new DataView(raw.buffer), depthMm = new Float32Array(nx * ny);
    let nan = 0;
    for (let i = 0; i < nx * ny; i++) {
      const q = dv.getInt16(i * 2, true);
      if (q === -32768) { depthMm[i] = NaN; nan++; } else depthMm[i] = q / 10;
    }
    return { mode: 'measured', w: nx, h: ny, unitCm: pack.cell_mm / 10, depthMm, mask: lab, noData: nan / (nx * ny) };
  }
  // illustrative / estimated: an outline only. A depth, a volume or a measure in such a pack is refused.
  if (pack.measures || pack.depth_01mm_b64 || pack.max_depth_mm != null) throw new Error(`${pack.mode} pack must not carry a measurement`);
  if (pack.mode === 'estimated' && !BANDS.some((b) => b.key === pack.band_pred)) throw new Error('estimated pack without a band');
  if (pack.mode === 'illustrative' && pack.band_pred) throw new Error('illustrative pack must not carry a band');
  const f = illustrativeField(pack.polygon, pack.w, pack.h);
  return { mode: pack.mode, unitCm: null, noData: 0, ...f, bandPred: pack.band_pred || null };
}

/**
 * Illustrative shape from an outline alone: a smooth, unitless dip (0 at the outline, 1 at the point furthest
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
  // two-pass chamfer distance to the outside
  const d = new Float32Array(gw * gh), INF = 1e9, D1 = 1, D2 = Math.SQRT2;
  for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : d[y * gw + x]);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = y * gw + x;
    if (d[i]) d[i] = Math.min(d[i], at(x - 1, y) + D1, at(x, y - 1) + D1, at(x - 1, y - 1) + D2, at(x + 1, y - 1) + D2);
  }
  let max = 0;
  for (let y = gh - 1; y >= 0; y--) for (let x = gw - 1; x >= 0; x--) {
    const i = y * gw + x;
    if (d[i]) d[i] = Math.min(d[i], at(x + 1, y) + D1, at(x, y + 1) + D1, at(x + 1, y + 1) + D2, at(x - 1, y + 1) + D2);
    if (d[i] > max) max = d[i];
  }
  const rel = new Float32Array(gw * gh);
  if (max > 0) for (let i = 0; i < rel.length; i++) { const t = Math.min(1, d[i] / max); rel[i] = t * t * (3 - 2 * t); }
  return { w: gw, h: gh, rel, mask };
}

/** Cells of the mask that touch a cell outside it: [[x, y], ...]. */
export function rimOf(mask, w, h) {
  const out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!mask[y * w + x]) continue;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !mask[y * w + x - 1] || !mask[y * w + x + 1] || !mask[(y - 1) * w + x] || !mask[(y + 1) * w + x]) out.push([x, y]);
  }
  return out;
}

/**
 * The object PotholeViewer.show() reads (rased/js/viewer3d.js), built from a decoded field.
 * after = true draws the repaired state: the outlined area level with the road (a picture of the repair, not data).
 * Cells without a reading are drawn at road level; their share is field.noData and is shown to the reader.
 */
export function toResult(field, { after = false } = {}) {
  const { w, h, mask } = field, n = w * h;
  const base = { region: { x: 0, y: 0, w, h }, mask, rim: rimOf(mask, w, h), axis: [1, 0], profile: [], deepest: { x: 0, y: 0 }, weakSignal: false, noise: 1e-3 };
  if (field.unitCm) {
    const depthCm = new Float32Array(n);
    let max = 0;
    for (let i = 0; i < n; i++) {
      const v = Number.isFinite(field.depthMm[i]) ? field.depthMm[i] / 10 : 0;
      depthCm[i] = after && mask[i] ? 0 : v;
      if (mask[i] && v > max) max = v;
    }
    return { ...base, depthCm, rel: null, cmPerPx: field.unitCm, measurements: { max_depth_cm: max } };
  }
  const rel = after ? new Float32Array(n) : field.rel;
  // After the repair the shape is flat: a tiny floor keeps the viewer's relative scale finite.
  return { ...base, depthCm: null, rel, cmPerPx: null, measurements: { max_depth_cm: NaN }, weakSignal: after, noise: after ? 1e-3 : 1e-6 };
}

/**
 * Cross-section along one row of the field. t in 0..1 picks the row (0 = top). Returns
 * { row, unit: 'mm' | null, points: [{ s, v, inside }] } with s in cm (or cells without a scale), v in mm (or 0..1),
 * and max = the deepest value inside the outline on this row (null when the row misses the outline).
 */
export function profileAt(field, t) {
  const row = Math.max(0, Math.min(field.h - 1, Math.round(t * (field.h - 1))));
  const points = [];
  let max = null;
  for (let x = 0; x < field.w; x++) {
    const i = row * field.w + x, inside = !!field.mask[i];
    const v = field.unitCm ? field.depthMm[i] : field.rel[i];
    points.push({ s: field.unitCm ? x * field.unitCm : x, v: Number.isFinite(v) ? v : null, inside });
    if (inside && Number.isFinite(v) && (max === null || v > max)) max = v;
  }
  return { row, unit: field.unitCm ? 'mm' : null, points, max };
}

/** Numbers a mode may put on screen. Only a measured pack has any. */
export function shownMeasures(pack) {
  if (pack.mode !== 'measured') return null;
  const m = pack.measures, band = BANDS.find((b) => b.key === m.band);
  return {
    maxDepthMm: m.max_depth_mm, areaCm2: m.area_cm2 ?? null, volumeL: m.volume_l ?? null, band,
    // within 5 mm of 25 or 50 mm the band is not settled by this measurement
    nearEdge: !!m.near_edge, ringSdMm: m.ring_sd_mm,
  };
}

const LICENCES = {
  'CC-BY-4.0': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
  MIT: { name: 'MIT', url: 'https://opensource.org/license/mit' },
};
const CHANGES = {
  illustrative: 'قُصّت الصورة حول الحفرة، ورُسمت حدودها آليًا (SAM 2.1)، والشكل المجسّم توضيحي من الحدود وحدها.',
  estimated: 'قُصّت الصورة حول الحفرة، ورُسمت حدودها آليًا (SAM 2.1)، وفئة العمق تقدير آلي.',
  measured: 'حُوّل العمق المقاس إلى سطح فوق مستوى الطريق المحيط، وقُصّت الصورة حول الحفرة.',
};

/** Attribution of the dataset content on screen (CC BY needs credit, licence, source and the changes made). */
export function attribution(pack) {
  const lic = LICENCES[pack.licence];
  if (!lic || !pack.credit) throw new Error('pack without a licence or a credit: not shown');
  return {
    credit: pack.credit, licence: lic.name, licenceUrl: lic.url,
    sourceUrl: pack.doi ? `https://doi.org/${pack.doi}` : (pack.source_url || null),
    changes: CHANGES[pack.mode],
  };
}
