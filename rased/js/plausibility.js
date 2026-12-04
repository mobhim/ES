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

import { POTHOLE, classifyRange } from './rules.js';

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
    // which depression of the scan this is (rank 1 = the largest), so the agent's report says it too
    ...(sc.picked ? { picked_rank: sc.picked.rank, candidates: sc.picked.candidates, centre_distance_cm: sc.picked.distance_cm } : {}),
  };
}
// The scan quality gate (js/scan3d.js `gate`, owner 2026-12-02): a scan whose ring of pavement is noisier than 10 mm, or
// whose depth moves by more than 10 mm between ring sizes, is not measured: this message, and no number of any kind.
export const SCAN_REJECTED_AR = 'المسح غير صالح للقياس — أعد المسح أقرب وبمساحة أصغر';
export const SCAN_REJECT_WHY_AR = {
  ring_noisy: 'سطح الرصف حول الحفرة في المسح مضطرب، فلا يصلح مرجعًا للعمق',
  surface_noisy: 'سطح الطريق في المسح مضطرب أو غير مستوٍ، فلا يتميّز فيه انخفاض الحفرة',
  depth_unstable: 'العمق يتغيّر كثيرًا بتغيّر حلقة الرصف المرجعية',
  too_few_rings: 'الرصف حول الحفرة في المسح لا يكفي لمقارنة العمق على ثلاث حلقات',
  no_ring: 'المسح لا يحيط بالحفرة من كل الجهات',
};
// Why a scan was accepted or rejected (prompt 4, owner 2026-12-04): one line per failed check of the gate, from the values
// the gate already computes (js/scan3d.js `quality.checks`); thresholds and measurement unchanged. A rejected scan's lines
// carry no number; an accepted scan shows its measured values in small text.
export const SCAN_ACCEPTED_AR = 'قُبل المسح: الرصف حول الحفرة مستوٍ وقراءات العمق ثابتة';
export const SCAN_CHECK_FAIL_AR = {
  ring_sd: 'الرصف حول الحفرة غير واضح في المسح — اقترب وغطِّ ما حول الحفرة',
  depth_spread: 'قراءات العمق متذبذبة — أعد المسح بحركة أبطأ وإضاءة أفضل',
  rings: 'المسح لا يغطي ما يكفي حول الحفرة — وسّع المسح قليلًا',
};
export const SCAN_INPUT_FAIL_AR = {
  not_metres: 'ملف المسح أكبر بكثير من حفرة وما حولها: غالبًا ليس بوحدة المتر — صدّره من Scaniverse بوحدة المتر واقتصر على الحفرة وما حولها',
  bad_points: 'ملف المسح فيه نقاط تالفة — صدّره من جديد',
};
/** The card's lines for a gated scan result: rejected → one line per failed check (no number); accepted → the accepted line and the values. */
export function scanGateLines(r) {
  const q = r?.quality; if (!q) return null;
  const checks = q.checks || [];
  if (r.rejected) {
    const lines = checks.filter((c) => c.pass === false).map((c) => (c.check === 'input' ? SCAN_INPUT_FAIL_AR[c.reason] : SCAN_CHECK_FAIL_AR[c.check])).filter(Boolean);
    return { ok: false, lines: lines.length ? [...new Set(lines)] : [SCAN_REJECTED_AR] };
  }
  const by = Object.fromEntries(checks.map((c) => [c.check, c]));
  const v = [];
  if (by.ring_sd) v.push(`تشتّت الرصف حول الحفرة ${by.ring_sd.value_mm} مم (الحد ${by.ring_sd.limit_mm} مم)`);
  if (by.depth_spread && by.depth_spread.value_mm != null) v.push(`تغيّر العمق بين حلقات الرصف ${by.depth_spread.value_mm} مم (الحد ${by.depth_spread.limit_mm} مم)`);
  if (by.rings) v.push(`على ${by.rings.value} من ${by.rings.of} حلقات (الحد الأدنى ${by.rings.limit})`);
  return { ok: true, lines: [SCAN_ACCEPTED_AR], values_ar: v.join('، ') };
}
// Which depression of the scan was measured (js/scan3d.js `picked`), in words: the engine takes the largest depression that
// has a ring of pavement around it and is a pothole against that ring, so it may not be the largest one in the scan. The
// inspector is told which, where and how big, and warned when a larger one was passed over.
export const SCAN_ORD_AR = ['', 'أكبر', 'ثاني أكبر', 'ثالث أكبر', 'رابع أكبر', 'خامس أكبر'];
export const SCAN_SKIP_WHY_AR = { no_ring: 'لأن المسح لا يحيط به من كل الجهات', no_pothole: 'لأنه ليس انخفاضًا عن الرصف المحيط به' };
export function scanPickedAr(sc) {
  const p = sc?.picked;
  if (!sc?.found || !p) return '';
  const where = `مركزه على بعد ${p.distance_cm} سم من مركز المسح، وطوله ${sc.length_cm} سم وعرضه ${sc.width_cm} سم`;
  if (p.rank === 1) {
    return `الانخفاض المقيس: ${p.candidates > 1 ? `أكبر انخفاض في المسح (من ${p.candidates} انخفاضات ظاهرة فيه)` : 'الانخفاض الوحيد الظاهر في المسح'}، ${where}.`;
  }
  const skipped = (p.larger_skipped || []).map((x) => `${SCAN_ORD_AR[x.rank]} انخفاض (مساحته ${x.area_m2} م²، على بعد ${x.distance_cm} سم من المركز) استُبعد ${SCAN_SKIP_WHY_AR[x.why]}`).join('؛ ');
  return `تنبيه: الانخفاض المقيس هو ${SCAN_ORD_AR[p.rank]} انخفاض في المسح لا الأكبر، ${where}. ${skipped}. تحقّق من المنظر العلوي أن المظلّل بالأحمر هو الحفرة المقصودة.`;
}
// No cost beside a scan either (owner, 2026-12-02): the unit prices are display assumptions, and a cost next to a measured
// depth would read as equally precise. Same words as backend/rased/plausibility.py.
export const NO_COST_SCAN_AR = 'لا تُعرض كلفة: أسعار الوحدات افتراضات عرض وليست بدقة قياس المسح';
/** The scan's numbers as ranges, as the agent's measure_geometry builds them: the depth by the scatter of its reference
 *  surface, the length and width by one grid cell, the area and volume as measured. Null when no pothole was measured. */
export function scanMetrics(sc) {
  const b = scanBlock(sc);
  if (!b) return null;
  const span = (v, e) => ({ lo: Math.max(0, v - e), mid: v, hi: v + e });
  const [lo, mid, hi] = b.max_depth_cm;
  return { max_depth_cm: { lo, mid, hi }, length_cm: span(b.length_cm, b.cell_cm), width_cm: span(b.width_cm, b.cell_cm),
    area_m2: span(b.area_m2, 0), volume_l: span(b.volume_l, 0) };
}
/** The severity band from an imported scan's numbers: the same table and the same ends as the agent (rules.py
 *  band_from_metrics), so the box on the device and the agent agree. It is labelled SCAN_SEVERITY_AR and, like the
 *  photo's, never counts before the inspector chooses. Null when no pothole was measured on a scan. */
export function scanSeverity(sc) {
  const m = scanMetrics(sc);
  if (!m) return null;
  const end = (k) => ({ depthMm: m.max_depth_cm[k] * 10, diameterMm: ((m.length_cm[k] + m.width_cm[k]) / 2) * 10, areaM2: m.area_m2[k] });
  const band = classifyRange(end('lo'), end('hi'));
  if (!band || SCAN_RANK[band.to] - SCAN_RANK[band.from] > 2) return { band: null, severity: null, top: null, reason: 'scan_unclassified', label_ar: SCAN_SEVERITY_AR };
  return { band, severity: band.single && band.from !== 'below' ? band.from : null, top: band.to === 'below' ? null : band.to, reason: 'scan', label_ar: SCAN_SEVERITY_AR };
}
const SCAN_RANK = { below: 0, low: 1, medium: 2, high: 3 };
/** The severity a screen shows for a report state: the scan's when a pothole was measured on an imported scan (never for
 *  a subsurface void, whose depth no scan of the opening shows), else the photo's first estimate. */
export function shownSeverity(s) {
  const isVoid = s?.surfaceInfo?.cls === 'subsurface_void';
  return (!isVoid && scanSeverity(s?.scanMeasure)) || s?.severity;
}
// Display-only guard on the recommendation (owner, 2026-12-04, report v3). A treatment is chosen by severity, and a
// pothole's severity depends on its depth: it is rendered only when an ACCEPTED 3D scan measured the pothole (a rejected
// scan has no measurement, so scanMetrics is null), and then with the scan as its stated source. A photo alone, or a scan
// the quality gate rejected, shows REC_NEEDS_SCAN_AR instead and the decision stays with the inspector. A subsurface
// void's urgent field check does not depend on depth, so it is still shown. Nothing here changes how a value is
// computed: the treatment, severity and report fields are computed as before; only what is rendered changes.
export const REC_NEEDS_SCAN_AR = 'التوصية تحتاج عمقًا مقيسًا من مسح ثلاثي الأبعاد؛ القرار للمفتش.';
export const REC_SOURCE_SCAN_AR = 'مصدر التوصية: قياس من مسح ثلاثي الأبعاد مقبول';
export function recommendationShown(s) {
  return s?.surfaceInfo?.cls === 'subsurface_void' || !!scanMetrics(s?.scanMeasure);
}
/** The source line beside a recommendation built on an accepted scan, with the scan's measured depth; '' otherwise. */
export function recSourceAr(s) {
  if (s?.surfaceInfo?.cls === 'subsurface_void') return '';
  const m = scanMetrics(s?.scanMeasure);
  if (!m) return '';
  const d = m.max_depth_cm, f = (v) => v.toFixed(1);
  return `${REC_SOURCE_SCAN_AR} (أقصى عمق ⁦${f(d.lo)}–${f(d.hi)}⁩ سم).`;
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
