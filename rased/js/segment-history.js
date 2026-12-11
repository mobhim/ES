// Digital repair history of a road segment: every recorded Rased case map-matched to it, in time order, with its
// work order, repair, Rased's verification, the engineer's decision and any recurrence, and how far the history can
// be trusted. Segment ids are stable: «S<OSM way id>-<part>» (the twin cuts an OSM way into parts at fixed lengths).
//
// What is NOT on a segment, by design:
//   - 940 reports: the open data has no coordinates, so they stay at neighbourhood level and are never assigned here;
//   - excavation permits: the published files give a neighbourhood and a street name, no coordinates, so they stay
//     at neighbourhood level too. They join a segment's history only when a permit carries coordinates.
// Pure functions; the Python twin is ES-rased backend/rased/caseloop.py segment_history (parity-tested).
import { POLICY, distM, contractorCode } from './case-record.js';
import { PENDING_INSPECTOR_AR } from './plausibility.js';

export const EVENT_AR = { case: 'حالة مسجّلة', duplicate: 'بلاغ مكرر للضرر نفسه', work_order: 'أمر عمل', repair: 'إصلاح (صورة بعد)',
  verification: 'مقارنة راصد', decision: 'قرار المهندس', recurrence: 'تكرار بعد الإصلاح' };
export const NOT_ON_SEGMENT_AR = [
  'بلاغات 940: البيانات المفتوحة بلا إحداثيات، فتبقى على مستوى الحي ولا تُنسب إلى مقطع.',
  'تصاريح الحفريات: الملفات المنشورة تذكر الحي واسم الشارع بلا إحداثيات، فتبقى على مستوى الحي إلى أن تصل بإحداثياتها.',
];
const day = (iso) => String(iso).slice(0, 10);

/** Cases matched to this segment (a case whose match is 'unmatched' belongs to no segment). */
export const casesOn = (segmentId, cases) => cases.filter((c) => c.segment?.matched && c.segment.segment_id === segmentId);

/**
 * The segment's timeline: [{at, kind, case_id, ar, flag}] oldest first.
 * A recurrence is a case created after an earlier case's repair date, within POLICY.recurrence_m of it.
 * A duplicate is a case within POLICY.duplicate_m of an earlier case that was not yet repaired.
 */
export function segmentTimeline(segmentId, cases, policy = POLICY) {
  const on = casesOn(segmentId, cases).sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.case_id < b.case_id ? -1 : 1));
  const ev = [];
  on.forEach((c, i) => {
    const p = [c.location.lat, c.location.lon];
    const earlier = on.slice(0, i).map((x) => ({ x, d: distM([x.location.lat, x.location.lon], p) }));
    // an earlier case at the same spot that is still unrepaired makes this a duplicate report of the same damage;
    // otherwise an earlier repaired case nearby makes it a recurrence after that repair
    const dup = earlier.find(({ x, d }) => d <= policy.duplicate_m && !x.after_photo);
    const rec = !dup && earlier.find(({ x, d }) => d <= policy.recurrence_m && x.after_photo && day(c.created_at) > (x.repair_date || day(x.after_photo.at)));
    ev.push({ at: c.created_at, kind: rec ? 'recurrence' : dup ? 'duplicate' : 'case', case_id: c.case_id, flag: c.segment.flag,
      of: rec ? rec.x.case_id : dup ? dup.x.case_id : null,
      ar: `${c.damage.type} · ${c.damage.severity || PENDING_INSPECTOR_AR} · على بعد ${c.segment.distance_m} م من المحور${c.segment.flag === 'low_accuracy' ? ' · دقة الموقع ضعيفة' : ''}` });
    if (c.work_order) ev.push({ at: c.work_order.at, kind: 'work_order', case_id: c.case_id, flag: null, of: null, ar: `${c.work_order.ref || 'بلا رقم'}${contractorCode(c.contractor?.code ?? c.contractor?.name) ? ` · ${contractorCode(c.contractor.code ?? c.contractor.name)}` : ''}` });
    if (c.after_photo) ev.push({ at: c.after_photo.at, kind: 'repair', case_id: c.case_id, flag: null, of: null, ar: c.repair_date ? `تاريخ الإصلاح ${c.repair_date}` : 'تاريخ الإصلاح غير مسجّل' });
    if (c.verification) ev.push({ at: c.verification.at, kind: 'verification', case_id: c.case_id, flag: c.verification.suggestion, of: null, ar: c.verification.suggestion_ar });
    if (c.decision) ev.push({ at: c.decision.at, kind: 'decision', case_id: c.case_id, flag: c.decision.status, of: null,
      ar: `${c.decision.status === 'approved' ? 'اعتماد' : 'رفض'} · ${c.decision.by}${c.decision.reason ? ` · ${c.decision.reason}` : ''}` });
  });
  const order = ['case', 'duplicate', 'recurrence', 'work_order', 'repair', 'verification', 'decision'];
  return ev.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.case_id < b.case_id ? -1 : a.case_id > b.case_id ? 1 : order.indexOf(a.kind) - order.indexOf(b.kind)));
}

/**
 * How far the segment's history can be trusted: 'none' (no case), 'low', 'medium' or 'high', with the reasons.
 *   high    at least 3 cases, every location matched with good accuracy, and every repair has an engineer's decision
 *   low     a single case, or any low-accuracy match, or a repair with no decision
 *   medium  otherwise
 */
export function dataConfidence(segmentId, cases) {
  const on = casesOn(segmentId, cases);
  if (!on.length) return { level: 'none', level_ar: 'لا سجل', why_ar: ['لا حالة مسجّلة على هذا المقطع'], cases: 0, repairs: 0, decided: 0, recurrences: 0 };
  const repairs = on.filter((c) => c.after_photo), decided = repairs.filter((c) => c.decision);
  const weak = on.filter((c) => c.segment.flag === 'low_accuracy').length;
  const why = [];
  if (on.length === 1) why.push('حالة واحدة فقط');
  if (weak) why.push(`${weak} من ${on.length} بدقة موقع ضعيفة`);
  if (repairs.length > decided.length) why.push(`${repairs.length - decided.length} إصلاح بلا قرار مهندس`);
  const level = why.length ? 'low' : on.length >= 3 ? 'high' : 'medium';
  if (!why.length) why.push(level === 'high' ? 'ثلاث حالات فأكثر بمواقع دقيقة، وكل إصلاح له قرار مهندس' : 'مواقع دقيقة، وأقل من ثلاث حالات');
  const tl = segmentTimeline(segmentId, cases);
  return { level, level_ar: { low: 'منخفضة', medium: 'متوسطة', high: 'عالية' }[level], why_ar: why, cases: on.length, repairs: repairs.length,
    decided: decided.length, recurrences: tl.filter((e) => e.kind === 'recurrence').length };
}

/** Segments that have at least one case, most cases first: [{segment_id, osm_way, name, cases, repairs, recurrences, confidence}]. */
export function segmentsWithHistory(cases) {
  const ids = new Map();
  for (const c of cases) if (c.segment?.matched) ids.set(c.segment.segment_id, c.segment);
  return [...ids.entries()].map(([id, s]) => { const d = dataConfidence(id, cases); return { segment_id: id, osm_way: s.osm_way, name: s.name, cases: d.cases, repairs: d.repairs, recurrences: d.recurrences, confidence: d.level }; })
    .sort((a, b) => b.cases - a.cases || (a.segment_id < b.segment_id ? -1 : 1));
}
