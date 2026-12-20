// The pure parts of «ثلاثي الأبعاد» inside Rased (js/scanmesh.js): the shipped mesh decoded, its depth colour, and what is
// written beside it. No three.js and no DOM here, so the unit tests (rased/tests/scanmesh.test.mjs) run them as the page does.
import { modeLabel, tableRows, scaleNote, cmText, rampRgb, SEVERITY_SOURCE_AR, SEVERITY_LABEL_AR, TAPE_LABEL_AR } from './hologram3d-core.js';

export const DATA = new URL('../hologram-demo/hologram-data/', import.meta.url);
export const HINT_AR = 'اسحب للتدوير، وقرّب بإصبعين أو بعجلة الفأرة.';
export const NO_WEBGL_AR = 'المتصفح لا يعرض المجسّم (WebGL غير متاح)؛ هذه صورة ثابتة للسطح نفسه من أعلى، ملوّنة بالعمق.';
const n = (x) => x.toLocaleString('en-US');
/** How the shape on screen relates to the scan: its own triangles, decimated or (when it fits as it is) all of them. */
export const SHAPE_AR = (d) => `الشكل هو سطح المسح نفسه (${d.to_triangles < d.from_triangles ? `${n(d.to_triangles)} مثلثًا بعد التخفيف من ${n(d.from_triangles)}` : `${n(d.to_triangles)} مثلثًا، كما في المسح`})، بلا صورة ولا إحداثيات، والعمق بمقياسه الحقيقي دون تضخيم.`;
export const DIAMETER_AR = 'متوسط القطر';
// darker = deeper, as on the report sheet, stopping at Adobe: Qasr Brown is the stage's own colour
export const DEEP_T = 0.62;
export const STAGE_BG = 0x1d150f;

/** A shipped mesh (sahood.scan-mesh/1) as three's arrays, in mm: X = x, Y = z (up), Z = -y. */
export function decodeMesh(doc) {
  if (doc?.schema !== 'sahood.scan-mesh/1') throw new Error('not a scan mesh');
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const pb = bytes(doc.pos_b64), ib = bytes(doc.idx_b64), u = doc.unit_mm;
  const dv = new DataView(pb.buffer), pos = new Float32Array(doc.nv * 3);
  let zMin = Infinity, zMax = -Infinity;
  for (let i = 0; i < doc.nv; i++) {
    const x = dv.getInt16(6 * i, true) * u, y = dv.getInt16(6 * i + 2, true) * u, z = dv.getInt16(6 * i + 4, true) * u;
    pos[3 * i] = x; pos[3 * i + 1] = z; pos[3 * i + 2] = -y;
    if (z < zMin) zMin = z; if (z > zMax) zMax = z;
  }
  const idx = doc.index_bytes === 2 ? new Uint16Array(ib.buffer, 0, doc.nt * 3) : new Uint32Array(ib.buffer, 0, doc.nt * 3);
  for (const k of idx) if (k >= doc.nv) throw new Error('mesh index out of range');
  return { pos, idx, zMin, zMax, radius: doc.radius_mm, nv: doc.nv, nt: doc.nt };
}

/** Depth colour of a height z (mm, up from the pavement plane) for a pothole of max depth deepMm: [r, g, b] 0..255. */
export const depthRgb = (z, deepMm) => rampRgb(Math.max(0, Math.min(1, -z / deepMm)) * DEEP_T);

/** What goes beside the scan: the label, the rows (depth, tape, mean diameter, PAVER severity, date) and the notes. */
export function readings(pack) {
  const rows = Object.fromEntries(tableRows(pack).map((r) => [r.key, r]));
  const m = pack.measures || {}, scan = pack.scan || {};
  const L = scan.length_cm ?? (m.length_mm != null ? m.length_mm / 10 : null), W = scan.width_cm ?? (m.width_mm != null ? m.width_mm / 10 : null);
  const out = [];
  // value: as read (and as the probe reads it); num + unit: drawn as the standalone page does, the number left to right
  // (a range «3–4» must not turn into «4–3» in a right-to-left line)
  const nu = (key, label, num, unit) => ({ key, label, value: `${num} ${unit}`, num, unit });
  if (rows.max_depth?.value != null) out.push(nu('max_depth', rows.max_depth.label, rows.max_depth.value, rows.max_depth.unit));
  if (rows.tape?.value != null) out.push(nu('tape', TAPE_LABEL_AR, rows.tape.value, rows.tape.unit));
  if (rows.max_depth?.value != null && L != null && W != null) {
    out.push({ ...nu('diameter', DIAMETER_AR, cmText((L + W) / 2), 'سم'), sub: `الطول ${cmText(L)} × العرض ${cmText(W)} سم` });
  }
  const b = rows.band;
  out.push({ key: 'severity', label: SEVERITY_LABEL_AR, value: b?.value ?? b?.none ?? '', mark: b?.band || null });
  if (/^\d{4}-\d{2}-\d{2}$/.test(pack.acceptance?.scan_date || '')) out.push({ key: 'date', label: 'تاريخ المسح', value: pack.acceptance.scan_date, mono: true });
  return { label: modeLabel(pack), rows: out, notes: [scaleNote(pack), SEVERITY_SOURCE_AR].filter(Boolean) };
}
