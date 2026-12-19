// The closed repair-verification loop: one case record per Rased report, from the damage to the engineer's decision.
//
//   report (before photo, measurements) → work order and contractor code (typed by the user) → after photo →
//   Rased compares the after photo (damage still present? patch present?) and SUGGESTS accept or review →
//   the engineer approves or rejects with a reason.
//
// Every step is appended to the case's SHA-256 audit chain (js/audit.js). Records live on this device
// (localStorage) and are sent to the Rased server when it accepts real data (js/agent-client.js sendCase).
// Nothing is seeded: the list is empty until a real case is recorded.
// Contractors (board review C13/C26, owner 2026-12-11): a contractor is recorded only as a pseudonymous code, as in
// ES-rased docs/maintenance_import_spec.md (contractor_id; the Amanah keeps the key); a name is refused. The page shows
// no ranking of contractors: contractorIndicators stays for parity with the server but no view renders it.
//
// The pure functions here have a Python twin (ES-rased backend/rased/caseloop.py, parity-tested through
// tests/fixtures/caseloop-parity.json).

import { SEVERITY_CHOICES, countedSeverityAr } from './plausibility.js';
import { classifyPothole, SEVERITY_AR, SEVERITY_NAME_AR } from './rules.js';

export const SCHEMA = 'rased.case/1';
export const STATUS_AR = { open: 'مفتوحة', work_ordered: 'صدر أمر العمل', repaired: 'أُصلحت — بانتظار التحقق', verified: 'تحقق راصد — بانتظار قرار المهندس',
  approved: 'معتمدة', rejected: 'مرفوضة — يُعاد الإصلاح' };
export const SUGGEST_AR = { accept: 'اقتراح راصد: قبول', review: 'اقتراح راصد: مراجعة ميدانية' };
export const NOT_MEASURABLE_AR = 'لا يُقاس من صورة — يحتاج مسح ثلاثي الأبعاد';
/** Policy settings for an engineer to approve (not measured values). */
export const POLICY = Object.freeze({ kind: 'policy', match_max_m: 25, gps_poor_m: 20, duplicate_m: 8, recurrence_m: 15, depression_score: 0.2, patch_contrast: 0.12 });
const KEY = 'rased.caserecords.v1', MAX = 300;

const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const tri = (x, d = 1) => (x && Number.isFinite(x.mid) ? [round(x.lo, d), round(x.mid, d), round(x.hi, d)] : null);

/** One measured number with how it was obtained and how far to trust it; hidden numbers stay «غير قابل للقياس». */
export function measureField(range, hidden, method, confidence, digits = 1) {
  const v = hidden ? null : tri(range, digits);
  return { value: v, method: v ? method : null, confidence: v && Number.isFinite(confidence) ? round(confidence, 2) : null, note_ar: v ? null : NOT_MEASURABLE_AR };
}

// ---------------------------------------------------------------- inspector measurements (owner, 2026-12-19)
// Optional fields the inspector types from a tape or a ruler in the field: maximum depth, mean diameter (or area) and the
// number of potholes, so LTPP and PCI severities can be derived later. A severity is computed only when a measured depth
// (a 3D scan or the inspector) and a diameter (or area) exist: never from a photo. It follows the PAVER / ASTM D6433
// matrix (js/rules.js) and, like every computed band, does not count: the inspector's choice is the severity that counts.
export const INSPECTOR_MEASURE_LIMITS = Object.freeze({ depth_mm: [1, 300], diameter_mm: [10, 5000], area_m2: [0.0001, 50], count: [1, 500] });
export const INSPECTOR_METHOD_AR = 'قياس المفتش';
export const MEASURED_SEVERITY_LABEL_AR = 'محسوبة من قياس — يعتمدها المفتش';
export const NEEDS_MEASURES_AR = 'لا تُحسب الخطورة إلا من عمق مقيس (مسح ثلاثي الأبعاد أو قياس المفتش) مع القطر أو المساحة، ولا تُحسب من صورة.';
const SCAN_METHOD_AR = 'مسح ثلاثي الأبعاد';

/** The inspector's typed values, checked: null when nothing was typed; a value out of range throws RangeError(field). */
export function inspectorMeasure(input) {
  const out = {};
  let any = false;
  for (const [k, [lo, hi]] of Object.entries(INSPECTOR_MEASURE_LIMITS)) {
    const v = input?.[k];
    if (v == null || v === '') { out[k] = null; continue; }
    const x = Number(v);
    if (!Number.isFinite(x) || x < lo || x > hi || (k === 'count' && !Number.isInteger(x))) throw new RangeError(k);
    out[k] = k === 'area_m2' ? round(x, 4) : k === 'count' ? x : round(x, 0);
    any = true;
  }
  return any ? { ...out, method: 'inspector', method_ar: INSPECTOR_METHOD_AR } : null;
}

/**
 * The severity from measurements only. Depth: the inspector's, else an accepted 3D scan's (case `measure.tier`
 * 'engineering'). Diameter: the inspector's, else the circle of the inspector's area, else the scan's mean of length and
 * width. A photo estimate (tiers 'basic' / 'advanced') is never read. Missing either: no severity.
 */
export function measuredSeverity(rec) {
  const im = rec?.inspector_measure || null, ms = rec?.measure || {};
  const scan = ms.tier === 'engineering' && ms.depth_cm?.method === SCAN_METHOD_AR;
  const mid = (f) => (Array.isArray(f?.value) && Number.isFinite(f.value[1]) ? f.value[1] : null);
  const fin = (x) => typeof x === 'number' && Number.isFinite(x);
  const depth = fin(im?.depth_mm) ? { mm: im.depth_mm, source: 'inspector' }
    : scan && mid(ms.depth_cm) != null ? { mm: round(mid(ms.depth_cm) * 10, 0), source: 'scan' } : null;
  const diameter = fin(im?.diameter_mm) ? { mm: im.diameter_mm, source: 'inspector' }
    : fin(im?.area_m2) ? { mm: round(2 * Math.sqrt(im.area_m2 / Math.PI) * 1000, 0), source: 'inspector_area' }
      : scan && mid(ms.length_cm) != null && mid(ms.width_cm) != null ? { mm: round(((mid(ms.length_cm) + mid(ms.width_cm)) / 2) * 10, 0), source: 'scan' } : null;
  const area_m2 = fin(im?.area_m2) ? im.area_m2 : scan && fin(ms.area_m2) ? round(ms.area_m2, 4) : null;
  const count = Number.isInteger(im?.count) ? im.count : null;
  const base = { standard: 'PAVER / ASTM D6433 (depth x diameter)', standard_ar: SEVERITY_NAME_AR, depth, diameter, area_m2, count };
  if (!depth || !diameter) return { ...base, severity: null, severity_ar: null, reason: 'needs_measured_depth_and_diameter', equivalent_count: null, label_ar: NEEDS_MEASURES_AR };
  const c = classifyPothole(depth.mm, diameter.mm, area_m2 ?? 0);
  return { ...base, severity: c.severity, severity_ar: SEVERITY_AR[c.severity || 'below'], reason: c.reason,
    equivalent_count: c.equivalentCount || null, label_ar: MEASURED_SEVERITY_LABEL_AR };
}

/** The case with the inspector's measurements (re)recorded and the measured severity recomputed. */
export function setInspectorMeasure(rec, input) {
  const next = { ...rec, inspector_measure: inspectorMeasure(input) };
  return { ...next, damage: { ...rec.damage, measured_severity: measuredSeverity(next) } };
}

/**
 * A new case record from a saved Rased report. `rep` is the device report (js/app.js saveReport) and `match` the
 * map-matching result (matchSegment below, or null when the twin is not loaded).
 */
export function newCase(rep, match = null) {
  const m = rep.measure || {};
  const rec = {
    schema: SCHEMA, case_id: rep.id, created_at: rep.created_at, status: 'open',
    location: { lat: rep.lat, lon: rep.lon, accuracy_m: rep.accuracy_m ?? null, source: rep.location_source || 'gps' },
    segment: match,
    // the severity that counts is the inspector's choice (null = «بانتظار تأكيد المفتش»); the photo's estimate is kept apart
    damage: { type: rep.damage_class || 'pothole', severity: SEVERITY_CHOICES.includes(rep.inspector_severity) ? rep.inspector_severity : null,
      severity_ar: countedSeverityAr(SEVERITY_CHOICES.includes(rep.inspector_severity) ? rep.inspector_severity : null),
      photo_estimate: rep.photo_severity || null, inside_earlier_patch: !!rep.failed_repair },
    // tier 'basic' = Rased's estimate from one photo; 'advanced' = a reference object in the frame (js/reference-scale.js)
    measure: { tier: m.tier || 'basic', length_cm: m.length_cm || measureField(null, true), width_cm: m.width_cm || measureField(null, true), depth_cm: m.depth_cm || measureField(null, true),
      ...(m.reference ? { reference: m.reference } : {}), ...(m.depth_reference ? { depth_reference: m.depth_reference } : {}), ...(m.rased_estimate ? { rased_estimate: m.rased_estimate } : {}) },
    before_photo: { sha256: rep.photo_sha256 || null, kept: 'on_device' },
    recommended_action: rep.treatment || null,
    inspector: rep.inspector || null,
    // the early alert that sent the inspector (js/dispatch.js), so the field result returns to the alert it answers
    dispatch: rep.dispatch || null,
    work_order: null, contractor: null, warranty: null, repair_date: null,
    after_photo: null, verification: null, decision: null,
    // optional, typed by the inspector (owner, 2026-12-19): depth, diameter or area, count; null when none
    inspector_measure: rep.inspector_measure || null,
  };
  rec.damage.measured_severity = measuredSeverity(rec);
  return rec;
}

// ---------------------------------------------------------------- geometry (shared with the twin's locate rule)
const R = 6371008.8, RAD = Math.PI / 180;
export function distM(a, b) {
  const p1 = a[0] * RAD, p2 = b[0] * RAD, dp = p2 - p1, dl = (b[1] - a[1]) * RAD;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** Distance from a point to a polyline, metres (equirectangular around the point; fine below a few km). */
export function pointLineM(p, line) {
  const k = Math.cos(p[0] * RAD) * 111320, ky = 110540;
  let best = Infinity;
  for (let i = 0; i < line.length; i++) {
    const a = line[i], b = line[Math.min(i + 1, line.length - 1)];
    const ax = (a[1] - p[1]) * k, ay = (a[0] - p[0]) * ky, bx = (b[1] - p[1]) * k, by = (b[0] - p[0]) * ky;
    const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy;
    const t = L ? Math.max(0, Math.min(1, -(ax * vx + ay * vy) / L)) : 0;
    best = Math.min(best, Math.hypot(ax + t * vx, ay + t * vy));
  }
  return best;
}

/**
 * Map matching: the nearest OSM centreline among `candidates` [{id, osm, name, line}], with the distance, the
 * threshold and an accuracy flag. A point farther than the threshold is NOT assigned to a segment.
 *   flag 'ok'          within the threshold and the GPS accuracy is good enough to tell streets apart
 *   flag 'low_accuracy' within the threshold but the reported GPS accuracy is worse than POLICY.gps_poor_m,
 *                       or worse than the gap to the second-nearest street
 *   flag 'unmatched'   no centreline within the threshold
 */
export function matchSegment(lat, lon, accuracyM, candidates, policy = POLICY) {
  const d = candidates.map((c) => ({ c, m: pointLineM([lat, lon], c.line) })).sort((a, b) => a.m - b.m || (a.c.id < b.c.id ? -1 : 1));
  const base = { method: 'nearest_osm_centreline', method_ar: 'أقرب محور طريق في OpenStreetMap', threshold_m: policy.match_max_m, gps_accuracy_m: accuracyM ?? null };
  if (!d.length || d[0].m > policy.match_max_m) {
    return { ...base, matched: false, flag: 'unmatched', flag_ar: 'لا محور طريق ضمن الحد؛ لم تُنسب الحالة إلى مقطع', segment_id: null, osm_way: null, name: null,
      distance_m: d.length ? round(d[0].m, 1) : null };
  }
  const gap = d.length > 1 ? d[1].m - d[0].m : null;
  const poor = (accuracyM != null && accuracyM > policy.gps_poor_m) || (accuracyM != null && gap != null && d[1].c.osm !== d[0].c.osm && accuracyM > gap);
  return { ...base, matched: true, flag: poor ? 'low_accuracy' : 'ok',
    flag_ar: poor ? 'دقة الموقع لا تكفي للجزم بالشارع؛ يُراجَع المقطع' : 'مطابقة ضمن الحد',
    segment_id: d[0].c.id, osm_way: d[0].c.osm ?? null, name: d[0].c.name ?? null, distance_m: round(d[0].m, 1),
    second_nearest_m: gap != null ? round(d[1].m, 1) : null };
}

/** Earlier open cases within POLICY.duplicate_m of this point (the same damage reported twice). */
export function duplicatesOf(rec, cases, policy = POLICY) {
  return cases.filter((c) => c.case_id !== rec.case_id && !['approved'].includes(c.status)
    && distM([c.location.lat, c.location.lon], [rec.location.lat, rec.location.lon]) <= policy.duplicate_m)
    .map((c) => ({ case_id: c.case_id, distance_m: round(distM([c.location.lat, c.location.lon], [rec.location.lat, rec.location.lon]), 1) }))
    .sort((a, b) => a.distance_m - b.distance_m || (a.case_id < b.case_id ? -1 : 1));
}

// ---------------------------------------------------------------- the loop's steps (each returns the new record)
const day = (iso) => String(iso).slice(0, 10);
export function addDays(isoDay, n) { const d = new Date(`${day(isoDay)}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** A pseudonymous contractor code (e.g. C-0123): the same pattern as ES-rased scripts/central/import_work_orders.py
    CONTRACTOR_RE. Anything else, a name above all, is not a code. */
export const CONTRACTOR_CODE_RE = /^[A-Za-z]{1,4}-?[0-9A-Za-z]{3,20}$/;
export const contractorCode = (s) => { const t = String(s ?? '').trim(); return CONTRACTOR_CODE_RE.test(t) ? t : null; };
export const CONTRACTOR_CODE_AR = 'رمز المقاول المستعار فقط (مثل C-0123)، لا اسمه؛ تحفظ الأمانة مفتاح الرموز.';

/** Work order and contractor code typed by the user; the warranty window in days from the repair date. A contractor
    entry that is not a pseudonymous code is refused (throws), never stored. The code is also kept under `name`, the
    field the server's case validator reads (ES-rased backend/rased/caseloop.py). */
export function setWorkOrder(rec, { ref, text, contractor, warrantyDays, repairDate, by, at }) {
  const typed = clean(contractor, 120), code = contractorCode(typed);
  if (typed && !code) throw new Error('work_order: contractor must be a pseudonymous code');
  const days = Number.isFinite(+warrantyDays) && +warrantyDays > 0 ? Math.round(+warrantyDays) : null;
  const rd = /^\d{4}-\d{2}-\d{2}$/.test(repairDate || '') ? repairDate : null;
  return { ...rec, status: rec.after_photo ? rec.status : 'work_ordered',
    work_order: { ref: clean(ref, 60), text: clean(text, 300), by: clean(by, 80), at },
    contractor: code ? { code, name: code, kind: 'pseudonymous_code', entered_by: clean(by, 80), source_ar: 'رمز مستعار أدخله المستخدم' } : null,
    repair_date: rd,
    warranty: days && rd ? { days, starts: rd, ends: addDays(rd, days), source_ar: 'أدخله المستخدم من العقد' } : days ? { days, starts: null, ends: null, source_ar: 'أدخله المستخدم من العقد' } : null };
}

/**
 * Rased's reading of the after photo → a SUGGESTION, never a decision.
 * signals: {quality_ok, depression: {found, score}, void_suspect, patch: {found, contrast}}
 *   damage still present  = a depression the detector would propose (score ≥ POLICY.depression_score) or a void cue
 *   patch present         = a darker, smoother region against the surrounding road (contrast ≥ POLICY.patch_contrast)
 *   accept  only when the photo is usable, no damage is seen and a patch is seen; anything else → review.
 * Licence fix (owner, 2026-12-09): the depth model was removed, so js/verify.js sends depression and void_suspect as null
 * (not checked); damage_present is then null and the suggestion is always a field review. Same rule as the server.
 */
export function suggest(signals, policy = POLICY) {
  const checked = signals.depression != null;
  const dep = !!signals.depression?.found && (signals.depression.score ?? 0) >= policy.depression_score;
  const damage = checked ? dep || !!signals.void_suspect : null;
  const patch = !!signals.patch?.found && (signals.patch.contrast ?? 0) >= policy.patch_contrast;
  const why = [];
  if (!signals.quality_ok) why.push('جودة الصورة لا تكفي للمقارنة');
  if (!checked) why.push('فحص بقاء الضرر من الصورة غير متاح');
  if (dep) why.push('خريطة العمق ما زالت تُظهر انخفاضًا في السطح');
  if (signals.void_suspect) why.push('فتحة داكنة بلا قاع ظاهر');
  if (!patch) why.push('لم يظهر ترقيع واضح في الصورة');
  const suggestion = signals.quality_ok && damage === false && patch ? 'accept' : 'review';
  if (suggestion === 'accept') why.push('لا انخفاض ظاهر في السطح، وظهر ترقيع مكان الضرر');
  return { damage_present: damage, patch_present: patch, suggestion, suggestion_ar: SUGGEST_AR[suggestion], why_ar: why,
    rule_ar: 'قبول مقترح فقط حين تكون الصورة صالحة ولا يظهر انخفاض ويظهر ترقيع؛ وما عدا ذلك مراجعة ميدانية. القرار للمهندس.',
    calibration_ar: 'مؤشر بصري من صورة واحدة لم تُقَس دقته ميدانيًا بعد؛ لا يُعتمد وحده.' };
}

export function setAfterPhoto(rec, { sha256, at, signals }) {
  const v = suggest(signals);
  return { ...rec, status: 'verified', after_photo: { sha256: sha256 || null, at, kept: 'on_device' },
    verification: { ...v, at, signals: { quality_ok: !!signals.quality_ok, depression_score: signals.depression?.found ? round(signals.depression.score ?? 0, 2) : null,
      void_suspect: signals.void_suspect == null ? null : !!signals.void_suspect, patch_contrast: signals.patch?.found ? round(signals.patch.contrast ?? 0, 2) : null } } };
}

/** The engineer's decision. A reason is required to reject, and to approve against Rased's suggestion. */
export function decide(rec, { status, reason, by, at }) {
  if (!['approved', 'rejected'].includes(status)) throw new Error('decision: approved or rejected');
  if (!rec.after_photo || !rec.verification) throw new Error('decision: no after photo');
  const r = clean(reason, 300), name = clean(by, 80);
  if (!name) throw new Error('decision: engineer name required');
  const against = (status === 'approved') !== (rec.verification.suggestion === 'accept');
  if ((status === 'rejected' || against) && !r) throw new Error('decision: reason required');
  return { ...rec, status, decision: { status, reason: r || null, by: name, at, against_suggestion: against } };
}

// ---------------------------------------------------------------- contractor indicators (recorded cases only)
// Not rendered (board review C13/C26): they return only with a contractor pilot and its safeguards (codes, a minimum
// count per row, intervals). Kept unchanged for parity with ES-rased backend/rased/caseloop.py.
/**
 * Per contractor name as typed: repairs with an after photo, engineer decisions, pass rate, recurrences and days to
 * recurrence. A recurrence is a LATER case within POLICY.recurrence_m of a repaired case, created after its repair
 * date. Counted from recorded cases only; a small count proves nothing, and a recurrence can come from causes
 * outside the contractor's scope (new excavation, water, traffic), which is why every row carries `caveats_ar`.
 */
export function contractorIndicators(cases, policy = POLICY) {
  const by = new Map();
  const repaired = cases.filter((c) => c.contractor?.name && c.after_photo);
  for (const c of repaired) {
    const k = c.contractor.name;
    if (!by.has(k)) by.set(k, { contractor: k, repairs: 0, approved: 0, rejected: 0, pending: 0, recurrences: 0, recurrences_in_warranty: 0, days: [] });
    const r = by.get(k);
    r.repairs++;
    if (c.decision?.status === 'approved') r.approved++; else if (c.decision?.status === 'rejected') r.rejected++; else r.pending++;
    const rd = c.repair_date || day(c.after_photo.at);
    const later = cases.filter((x) => x.case_id !== c.case_id && day(x.created_at) > rd
      && distM([x.location.lat, x.location.lon], [c.location.lat, c.location.lon]) <= policy.recurrence_m)
      .sort((a, b) => (a.created_at < b.created_at ? -1 : 1))[0];
    if (later) {
      const n = Math.round((Date.parse(`${day(later.created_at)}T00:00:00Z`) - Date.parse(`${rd}T00:00:00Z`)) / 86400000);
      r.recurrences++; r.days.push(n);
      if (c.warranty?.ends && day(later.created_at) <= c.warranty.ends) r.recurrences_in_warranty++;
    }
  }
  return [...by.values()].map((r) => {
    const decided = r.approved + r.rejected, d = [...r.days].sort((a, b) => a - b);
    return { contractor: r.contractor, repairs: r.repairs, approved: r.approved, rejected: r.rejected, pending: r.pending,
      pass_rate: decided ? round(r.approved / decided, 2) : null, recurrences: r.recurrences, recurrences_in_warranty: r.recurrences_in_warranty,
      median_days_to_recurrence: d.length ? (d.length % 2 ? d[(d.length - 1) / 2] : round((d[d.length / 2 - 1] + d[d.length / 2]) / 2, 1)) : null,
      small_sample: r.repairs < 10 };
  }).sort((a, b) => b.repairs - a.repairs || (a.contractor < b.contractor ? -1 : 1));
}
export const CAVEATS_AR = [
  'مؤشر من الحالات المسجّلة في راصد فقط، وليس حكمًا على المقاول ولا تقييمًا تعاقديًا.',
  'تكرار الضرر قد يأتي من خارج نطاق عمل المقاول: حفرية جديدة، أو مياه، أو حمل مروري، أو أساس الطريق.',
  'يُحسب التكرار ضمن الضمان فقط حين يُدخل المستخدم مدة الضمان وتاريخ الإصلاح من العقد.',
  'أقل من 10 إصلاحات مسجّلة لا تكفي للمقارنة بين المقاولين.',
];

// ---------------------------------------------------------------- storage (this device)
function all() { try { const m = JSON.parse(localStorage.getItem(KEY) || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; } }
export const loadCases = () => Object.values(all()).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
export const loadCase = (id) => all()[id] || null;
export function saveCase(rec) {
  try {
    const m = all(); m[rec.case_id] = rec;
    const keep = Object.values(m).sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).slice(-MAX);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep.map((c) => [c.case_id, c]))));
    return true;
  } catch { return false; }
}
