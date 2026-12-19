// Severity thresholds and treatment rules for Rased.
//
// The rule is the ASTM D6433 pothole matrix: maximum depth crossed with mean diameter (owner, 2026-12-19, after the
// independent review of 17 Dec 2026; it replaces the earlier project rule «EXPRO, not PAVER»). D6433 itself was not
// available, so the values are quoted from the public-domain "PAVER Distress Identification Manual - Asphalt Surfaced
// Roads & Parking Lots" (US Army Corps of Engineers ERDC-CERL, June 2009), from which ASTM D6433 derives. EXPRO's
// Pavement Maintenance Plan (Vol. 6 Ch. 14, Annex 1) copies the FHWA LTPP pothole definition and bands by depth alone;
// Rased does not apply that table (SEVERITY_EXPRO_NOTE_AR). The Saudi Highway Code (RGA) was not available.
// TODO: verify against the Saudi Highway Code first, then the current ASTM D6433.
// The same table is planned as config/severity_thresholds.yaml on the server.

export const SEVERITY_SOURCE = {
  name: 'ASTM D6433 pothole matrix (maximum depth x mean diameter), values from the PAVER manual',
  document: 'PAVER Distress Identification Manual, Asphalt Surfaced Roads & Parking Lots (US Army ERDC-CERL, 2009)',
  location: 'Distress 13 (Potholes), p. 32, Table 1',
  url: 'https://transportation.erdc.dren.mil/triservice/downloads/PAVER/Road%20Asphalt%20Distress%20Manual.pdf',
  not_applied: 'EXPRO Pavement Maintenance Plan (Vol. 6 Ch. 14, Annex 1), after FHWA LTPP: depth-only bands',
  status: 'TODO: verify against the Saudi Highway Code and ASTM D6433',
};
/** The rule's name wherever a severity is explained (owner, 2026-12-19). */
export const SEVERITY_NAME_AR = 'مصفوفة العمق × القطر (PAVER / ASTM D6433)';
/** The one note on EXPRO (owner's words, 2026-12-19). */
export const SEVERITY_EXPRO_NOTE_AR = 'جدول إكسبرو (عن LTPP) يعتمد العمق وحده؛ نحن نطبق مصفوفة العمق × القطر وفق ASTM D6433';

// Pothole matrix for average diameter up to 760 mm. Rows: maximum depth bands,
// columns: average diameter bands. Band edges are inclusive at the upper end,
// following TM 5-623 ("1/2 to 1", ">1 to 2", ">2" inches).
export const POTHOLE = {
  minDepthMm: 13,
  minDiameterMm: 100,
  depthUpperMm: [25, 50, Infinity],
  diameterUpperMm: [200, 460, 760],
  matrix: [
    ['low', 'low', 'medium'],
    ['low', 'medium', 'high'],
    ['medium', 'medium', 'high'],
  ],
  // Over 760 mm: area / 0.5 m2 gives an equivalent count; severity by depth only.
  large: { equivalentAreaM2: 0.5, mediumMaxDepthMm: 25 },
};

/**
 * Classify one pothole.
 * @param {number} maxDepthMm
 * @param {number} avgDiameterMm
 * @param {number} areaM2
 * @returns {{severity: 'low'|'medium'|'high'|null, reason: string, equivalentCount: number}}
 */
export function classifyPothole(maxDepthMm, avgDiameterMm, areaM2) {
  if (!Number.isFinite(maxDepthMm) || !Number.isFinite(avgDiameterMm)) {
    return { severity: null, reason: 'no_scale', equivalentCount: 0 };
  }
  if (maxDepthMm < POTHOLE.minDepthMm || avgDiameterMm < POTHOLE.minDiameterMm) {
    return { severity: null, reason: 'below_threshold', equivalentCount: 0 };
  }
  if (avgDiameterMm > POTHOLE.diameterUpperMm[2]) {
    const severity = maxDepthMm <= POTHOLE.large.mediumMaxDepthMm ? 'medium' : 'high';
    const equivalentCount = Math.max(1, Math.round((areaM2 || 0) / POTHOLE.large.equivalentAreaM2));
    return { severity, reason: 'large_area_rule', equivalentCount };
  }
  const row = POTHOLE.depthUpperMm.findIndex((u) => maxDepthMm <= u);
  const col = POTHOLE.diameterUpperMm.findIndex((u) => avgDiameterMm <= u);
  return { severity: POTHOLE.matrix[row][col], reason: 'matrix', equivalentCount: 1 };
}

// Order used for bands: below the classification threshold, then low → high.
const SEV_RANK = { below: 0, low: 1, medium: 2, high: 3 };

/**
 * Provisional severity band from a measurement range. PAVER's matrix grows with both depth
 * and diameter, so the low end of the range gives the lowest class and the high end the highest.
 * @param {{depthMm:number, diameterMm:number, areaM2:number}} lo
 * @param {{depthMm:number, diameterMm:number, areaM2:number}} hi
 * @returns {{from: 'below'|'low'|'medium'|'high', to: 'below'|'low'|'medium'|'high', single: boolean}|null}
 */
export function classifyRange(lo, hi) {
  const a = classifyPothole(lo.depthMm, lo.diameterMm, lo.areaM2);
  const b = classifyPothole(hi.depthMm, hi.diameterMm, hi.areaM2);
  if (a.reason === 'no_scale' || b.reason === 'no_scale') return null;
  let from = a.severity || 'below', to = b.severity || 'below';
  if (SEV_RANK[from] > SEV_RANK[to]) [from, to] = [to, from];
  return { from, to, single: from === to };
}

// Treatment mapping and material estimate. Procedures are named after
// FHWA-RD-99-168 "Materials and Procedures for Repair of Potholes in
// Asphalt-Surfaced Pavements". That manual does not cover hot mix or
// full-depth repair, so those entries need a source. TODO: verify.
export const TREATMENT = {
  low: {
    code: 'surface_patch',
    ar: 'ترقيع سطحي',
    detail_ar: 'تنظيف الحفرة ثم وضع الخلطة ودمكها بإطارات المركبة مع تحديب خفيف.',
    source: 'FHWA-RD-99-168 §3.2.1 (throw-and-roll)',
    verified: false,
  },
  medium: {
    code: 'hot_mix_patch',
    ar: 'ترقيع بالخلطة الساخنة',
    detail_ar: 'إزالة الماء والمخلفات، وتربيع الحواف حتى الرصف السليم، ثم الفرش والدمك بهزاز.',
    source: 'FHWA-RD-99-168 §3.2.2 (semi-permanent); hot-mix choice TODO: verify',
    verified: false,
  },
  high: {
    code: 'full_depth_repair',
    ar: 'إصلاح كامل العمق',
    detail_ar: 'يحتاج قرار مهندس بعد معاينة الطبقات أسفل الحفرة.',
    source: 'TODO: verify (Saudi Highway Code or MOMRA Road Maintenance Manual)',
    verified: false,
  },
};

export const MATERIAL = {
  // In-place cold-mix density inferred from the cost worksheet in FHWA-RD-99-168
  // (Fig. 9, 2.0 t per m3). Hot-mix density has no verified source yet.
  densityKgM3: 2000,
  densitySource: 'FHWA-RD-99-168 Fig. 9 (inferred, cold mix); TODO: verify',
  // Allowance for compaction and waste. Assumption, no source. TODO: verify.
  wasteFactor: 1.1,
};

/** @returns {number|null} approximate material mass in kg */
export function materialKg(volumeLitres) {
  if (!Number.isFinite(volumeLitres) || volumeLitres <= 0) return null;
  return (volumeLitres / 1000) * MATERIAL.densityKgM3 * MATERIAL.wasteFactor;
}

export const SEVERITY_AR = { low: 'منخفضة', medium: 'متوسطة', high: 'عالية', below: 'دون حد التصنيف' };
