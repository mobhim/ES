// Measurement gate (Python port: ES-rased backend/rased/plausibility.py; parity-tested).
//
// Photo-only evidence never shows a number (owner, 2026-12-02): depth, length, width, area and volume from a photo are
// not a measurement (PothRGBD benchmark, docs/bench: median depth error larger than the median pothole). Every one of
// those fields is removed from `metrics`, so it can never be displayed, saved or quoted; the message is «يحتاج مسح ثلاثي
// الأبعاد للقياس». Depth and area come only from a 3D scan (js/scan3d.js, labelled «من مسح ثلاثي الأبعاد»).
// The two checks below are kept INTERNALLY (`plausible`): when the size seen in the photo passes them, a severity band is
// still given from that size and the visual class («تقدير من الصورة»), with no number shown.
//  1. scale confidence (js/scale.js scaleConfidence: 0.7 / 0.5 / 0.3 / 0.15 by how wide the
//     camera-distance range is, halved when cues disagree, 0.15 on a shallow view);
//  2. a physical plausibility cap on the upper end of the range.
// Depth multiplies the distance error by the relative-depth model's error, so it needs more:
// confidence ≥ 0.3 (distance range within ×2.2). Length, width and area depend on the distance
// only, so they keep the existing grading floor (0.15). Volume needs both.
// When depth is hidden, severity comes from the area (mean diameter) and the visual class only,
// labelled as such; the cost (which needs the volume) is not shown.

import { POTHOLE } from './rules.js';

export const LIMITS = {
  depth: {
    minConfidence: 0.3,
    capCm: 30,
    fields: ['max_depth_cm', 'avg_depth_cm', 'volume_l'],
    capSource: 'A pothole goes through the asphalt layer into the base course (Pavement Interactive, Potholes); '
      + 'a full-depth flexible-pavement patch is the surface plus base thickness, at most 300 mm (Iowa DOT Standard '
      + 'Specifications 2212); typical potholes are 50-100 mm deep (Roads & Bridges). Deeper than 30 cm is a void or a '
      + 'measurement error, not a pothole depth.',
  },
  lateral: {
    minConfidence: 0.15,
    capCm: 360,
    fields: ['length_cm', 'width_cm', 'area_m2', 'volume_l'],
    capSource: 'One travel lane is 3.6 m (12 ft) at most on arterials (FHWA, Lane Width); a defect longer or wider than '
      + 'a lane is a failed pavement section measured by area, not one pothole.',
  },
};

export const DEPTH_HIDDEN_AR = 'لا يُقاس العمق من صورة — يحتاج مسح ثلاثي الأبعاد للقياس';
export const LATERAL_HIDDEN_AR = 'لا يُقاس الطول ولا العرض ولا المساحة من صورة — يحتاج مسح ثلاثي الأبعاد للقياس';
export const AREA_ONLY_AR = 'تقدير من الصورة ونوع الضرر، دون أي رقم قياس';
export const BOTH_HIDDEN_AR = 'لا يُقاس العمق ولا الأبعاد ولا المساحة من صورة — يحتاج مسح ثلاثي الأبعاد للقياس';
export const SCAN_LABEL_AR = 'من مسح ثلاثي الأبعاد';
// Severity from a photo is a first estimate (owner, 2026-12-02, after the Al-Ahsa field test: 11 of 11 multi-angle sites
// got different labels across angles). The severity that counts (case record, map cases, statistics) is the inspector's
// choice; until then «بانتظار تأكيد المفتش». Same strings in ES-rased backend/rased/plausibility.py.
export const PRELIM_SEVERITY_AR = 'تقدير أولي — يؤكده المفتش';
export const PENDING_INSPECTOR_AR = 'بانتظار تأكيد المفتش';
export const SEVERITY_CHOICES = ['low', 'medium', 'high'];
// The agent's two measuring tools run only on an imported 3D scan (owner, 2026-12-02). With a photo only they are never
// called: the trace shows them skipped, under this name and with this reason. A severity built on scan numbers has its
// own label; it still needs the inspector, whose choice is the only one that counts. Same strings in ES-rased
// backend/rased/plausibility.py.
export const NEEDS_SCAN_AR = 'يحتاج مسح ثلاثي الأبعاد';
export const SCAN_TOOL_AR = 'قياس من مسح ثلاثي الأبعاد';
export const SCAN_TOOL_PHOTO_ONLY_AR = 'قياس من مسح ثلاثي الأبعاد (غير متاح لصورة فقط)';
export const SCAN_SEVERITY_AR = 'مبني على قياس من مسح ثلاثي الأبعاد — يؤكده المفتش';
export const SCAN_TOOLS = ['estimate_depth', 'measure_geometry'];
const rnd = (v, d) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
/** What the agent is sent about an imported 3D scan (js/scan3d.js measureScan): its measured numbers, or null when no
 *  pothole was measured on a scan. Absent = photo only, and the agent's measuring tools do not run. */
export function scanBlock(sc) {
  if (!sc?.found || !Array.isArray(sc.max_depth_cm)) return null;
  return {
    max_depth_cm: sc.max_depth_cm.map((v) => rnd(v, 2)), length_cm: rnd(sc.length_cm, 1), width_cm: rnd(Math.min(sc.width_cm, sc.length_cm), 1),
    area_m2: rnd(sc.area_m2, 4), volume_l: rnd(sc.volume_l, 2), cell_cm: rnd(sc.cell_cm, 2), plane_sd_mm: rnd(sc.plane_sd_mm, 2),
    points: sc.points, sha256: sc.sha256 || null,
  };
}
const CHOICE_AR = { low: 'منخفضة', medium: 'متوسطة', high: 'عالية' };
/** The severity that counts: the inspector's choice only; a photo estimate never counts. */
export const countedSeverity = (rep) => (SEVERITY_CHOICES.includes(rep?.inspector_severity) ? rep.inspector_severity : null);
/** Arabic for the counted severity, or the pending state. */
export const countedSeverityAr = (sev) => (CHOICE_AR[sev] ? `${CHOICE_AR[sev]} (اختيار المفتش)` : PENDING_INSPECTOR_AR);
export const REASON_AR = {
  low_confidence: 'الثقة في المقياس منخفضة',
  implausible: 'النطاق يتجاوز الحد المعقول فيزيائيًا',
  photo_only: 'صورة فقط: العمق والأبعاد من الصورة ليست قياسًا (اختبار PothRGBD)',
};

/** Upper end of the depth range (a lower bound counts by its value). */
function depthTop(m) {
  const d = m.max_depth_cm;
  if (!d) return null;
  return d.lowerBound ? d.lo : d.hi;
}

/**
 * Photo-only evidence: nothing is shown. `plausible` keeps the internal checks for the severity band only.
 * @param {object|null} m metric ranges (js/scale.js metricRanges, maybe a lower bound)
 * @param {number} confidence scale confidence
 * @returns {{metrics: object|null, depth: {shown: false, plausible: boolean, reason: string, top_cm: number|null},
 *   lateral: {shown: false, plausible: boolean, reason: string, top_cm: number|null}, hidden: string[],
 *   severity_metrics: {length_cm, width_cm}|null}}
 */
export function gateMetrics(m, confidence) {
  if (!m) return { metrics: m, depth: { shown: false, plausible: false, reason: 'photo_only', top_cm: null }, lateral: { shown: false, plausible: false, reason: 'photo_only', top_cm: null }, hidden: [], severity_metrics: null };
  const dTop = depthTop(m);
  const lTop = m.length_cm && m.width_cm ? Math.max(m.length_cm.hi, m.width_cm.hi) : null;
  const dReason = !(confidence >= LIMITS.depth.minConfidence) ? 'low_confidence'
    : dTop != null && dTop > LIMITS.depth.capCm ? 'implausible' : null;
  const lReason = !(confidence >= LIMITS.lateral.minConfidence) ? 'low_confidence'
    : lTop != null && lTop > LIMITS.lateral.capCm ? 'implausible' : null;
  const out = { ...m };
  const hidden = new Set();
  for (const k of [...LIMITS.depth.fields, ...LIMITS.lateral.fields]) { if (k in out) hidden.add(k); delete out[k]; }
  return {
    metrics: out,
    depth: { shown: false, plausible: !dReason, reason: dReason || 'photo_only', top_cm: dTop },
    lateral: { shown: false, plausible: !lReason, reason: lReason || 'photo_only', top_cm: lTop },
    hidden: [...hidden].sort(),
    // internal only: the size behind the severity band; never displayed, saved or sent
    severity_metrics: !lReason && m.length_cm && m.width_cm ? { length_cm: m.length_cm, width_cm: m.width_cm } : null,
  };
}

const SEV_RANK = { below: 0, low: 1, medium: 2, high: 3 };

/** PAVER classes a pothole of this mean diameter can have over every depth row (min or max). */
function classOverDepth(diameterMm, which) {
  if (!(diameterMm >= POTHOLE.minDiameterMm)) return 'below';
  if (diameterMm > POTHOLE.diameterUpperMm[2]) return which === 'min' ? 'medium' : 'high'; // large-area rule
  const col = POTHOLE.diameterUpperMm.findIndex((u) => diameterMm <= u);
  const classes = POTHOLE.matrix.map((row) => row[col]).sort((a, b) => SEV_RANK[a] - SEV_RANK[b]);
  return which === 'min' ? classes[0] : classes[classes.length - 1];
}

/**
 * Severity band without depth: from the mean-diameter range and the visual class «pothole».
 * The lowest class at the small end (shallowest depth row), the highest at the large end.
 * @returns {{from, to, single, basis: 'area_class'}|null}
 */
export function severityWithoutDepth(m) {
  if (!m?.length_cm || !m?.width_cm) return null;
  const d = (k) => ((m.length_cm[k] + m.width_cm[k]) / 2) * 10;
  let from = classOverDepth(d('lo'), 'min'), to = classOverDepth(d('hi'), 'max');
  if (SEV_RANK[from] > SEV_RANK[to]) [from, to] = [to, from];
  return { from, to, single: from === to, basis: 'area_class' };
}
