// Measurement plausibility gate (Python port: ES-rased backend/rased/plausibility.py; parity-tested).
//
// A number is shown only when the photo can support it. Two checks per measurement family:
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

export const DEPTH_HIDDEN_AR = 'العمق غير قابل للقياس من هذه الصورة — يحتاج صورة بالجوال مع قراءة الميل';
export const LATERAL_HIDDEN_AR = 'الطول والعرض والمساحة غير قابلة للقياس من هذه الصورة — يحتاج صورة بالجوال مع قراءة الميل';
export const AREA_ONLY_AR = 'من المساحة ونوع الضرر فقط، دون عمق';
export const BOTH_HIDDEN_AR = 'العمق والأبعاد غير قابلة للقياس من هذه الصورة — يحتاج صورة بالجوال مع قراءة الميل';
export const REASON_AR = {
  low_confidence: 'الثقة في المقياس منخفضة',
  implausible: 'النطاق يتجاوز الحد المعقول فيزيائيًا',
};

/** Upper end of the depth range (a lower bound counts by its value). */
function depthTop(m) {
  const d = m.max_depth_cm;
  if (!d) return null;
  return d.lowerBound ? d.lo : d.hi;
}

/**
 * Hide what the photo cannot support.
 * @param {object|null} m metric ranges (js/scale.js metricRanges, maybe a lower bound)
 * @param {number} confidence scale confidence
 * @returns {{metrics: object|null, depth: {shown: boolean, reason: string|null, top_cm: number|null},
 *   lateral: {shown: boolean, reason: string|null, top_cm: number|null}, hidden: string[]}}
 */
export function gateMetrics(m, confidence) {
  if (!m) return { metrics: m, depth: { shown: true, reason: null, top_cm: null }, lateral: { shown: true, reason: null, top_cm: null }, hidden: [] };
  const dTop = depthTop(m);
  const lTop = m.length_cm && m.width_cm ? Math.max(m.length_cm.hi, m.width_cm.hi) : null;
  const dReason = !(confidence >= LIMITS.depth.minConfidence) ? 'low_confidence'
    : dTop != null && dTop > LIMITS.depth.capCm ? 'implausible' : null;
  const lReason = !(confidence >= LIMITS.lateral.minConfidence) ? 'low_confidence'
    : lTop != null && lTop > LIMITS.lateral.capCm ? 'implausible' : null;
  const out = { ...m };
  const hidden = new Set();
  if (dReason) for (const k of LIMITS.depth.fields) { if (k in out) hidden.add(k); delete out[k]; }
  if (lReason) for (const k of LIMITS.lateral.fields) { if (k in out) hidden.add(k); delete out[k]; }
  return {
    metrics: out,
    depth: { shown: !dReason, reason: dReason, top_cm: dTop },
    lateral: { shown: !lReason, reason: lReason, top_cm: lTop },
    hidden: [...hidden].sort(),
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
