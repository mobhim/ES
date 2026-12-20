// «المواصفات» at a glance (Phase 1 simplify): accuracy, privacy and limits, one or two lines each, above the full
// specifications, which stay under «التفاصيل الكاملة». Numbers come only from the data files: the VPP test split
// (data/detector-eval.json, image level) and the diagnostic field test (data/field-check.json, made by ES-rased
// scripts/field/publish_field_check.py). The two are never mixed: 93.5% is image-level precision on the VPP test
// split, not field accuracy. Depth is measured only from a 3D phone scan.

const n = (x) => (x == null ? '—' : Number(x).toLocaleString('en-US'));
const pct1 = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
/** Short form of the held-out caveat (ticket overlap and orientation, ES-rased docs/detector/v14_test_ticket_clean.json
    and V14_PLAN.md §7-§8): no figure of its own beyond the 390 overlapping images. */
export const HELD_OUT_SHORT_AR = '390 منها تشترك في رقم البلاغ مع صور التدريب، والأرقام على الصور بالاتجاه المحفوظ، والصور القائمة كما يلتقطها الجوال سجّلت أقل على التحقق.';

/** v14: the full held-out test in both orientations, with box precision under 0.70 said plainly. */
/** k of n as a percentage with one decimal (the counts are in the data file, A4). */
export const kn = (c) => `${((c.k / c.n) * 100).toFixed(1)}%`;
function v14Line(ev) {
  // owner condition 1a (2026-12-14): the in-browser detector can differ slightly from the evaluated pipeline (E5_PARITY.md)
  const page = ev.page_path?.ar ? ` ${ev.page_path.ar}` : '';
  // engineering review (owner, 2026-12-19, A1): counts, not bare percentages; image level and per pothole kept apart
  const st = ev.full.stored, uc = ev.full.upright.counts, sc = st.counts;
  return `على صور بلدي المنشورة (اختبار VPP، ${n(ev.test.images)} صورة): يكتشف وجود حفرة في ${n(uc.image_recall.k)} من ${n(uc.image_recall.n)} صورة حفر قائمة (${kn(uc.image_recall)}) و${n(sc.image_recall.k)} بالاتجاه المحفوظ (${kn(sc.image_recall)})؛ وعلى مستوى الحفرة الواحدة يجد ${n(sc.object_recall.k)} من ${n(sc.object_recall.n)} حفرة (${kn(sc.object_recall)})، ودقة مربعاته ${st.box_precision.toFixed(3)}، أقل من 0.70؛ ${HELD_OUT_V14_AR}${page}`;
}
export const HELD_OUT_V14_AR = '390 منها تشترك في رقم البلاغ مع صور التدريب.';
export const FIELD_NOT_RERUN_AR = 'لم يُعَد الاختبار الميداني على هذا الإصدار بعد.';

export function specsSummaryHtml(ev, fc) {
  // the field check (data/field-check.json) was run on v13: never shown as v14's; said so until it is rerun on v14
  if (ev?.schema === 'rased.detector-eval/2') return listHtml(v14Line(ev), fc && String(fc.detector).startsWith('rased-detector-v14') ? fc : null, FIELD_NOT_RERUN_AR);
  const im = ev?.decision?.image || null;
  // board review C14 (owner, 2026-12-11): the held-out caveat sits with the figures; full text in detector-eval-view.js
  const vpp = im ? `على صور بلدي المنشورة (اختبار VPP، ${n(im.images)} صورة): يكتشف وجود حفرة في الصورة بدقة ${pct1(im.precision)} واسترجاع ${pct1(im.recall)}؛ ${HELD_OUT_SHORT_AR}` : '';
  return listHtml(vpp, fc);
}

function listHtml(vpp, fc, noField = '') {
  const field = noField && !fc ? ` ${noField}` : fc ? ` ${fc.name_ar}: اقترح الكاشف حفرة في ${n(fc.pothole_photos_suggested)} من ${n(fc.pothole_photos)} صورة حفرة، وأنذر خطأً في ${n(fc.no_pothole_false_alarms)} من ${n(fc.no_pothole_photos)} صورة بلا حفر.` : '';
  return `<ul class="plain" id="specsKeyList">
      <li id="specsAccuracy"><b>الدقة:</b> ${vpp}${field} العمق يُقاس من مسح ثلاثي الأبعاد من الجوال فقط، لا من صورة.</li>
      <li id="specsPrivacy"><b>الخصوصية:</b> تُحلَّل الصورة على جهازك وتُطمس الوجوه واللوحات قبل أي تصدير؛ استرجاع اللوحات السعودية لم يُقَس.</li>
      <li id="specsLimits"><b>الحدود:</b> الكاشف يقترح الحفر فقط ويؤكده المفتش؛ الأغطية والترقيعات والشقوق خارج نطاقه.</li>
    </ul>`;
}

/** Fill #specsKey (idempotent). A file that cannot load leaves its sentence out; the limits always show. */
export async function mountSpecsSummary(box) {
  if (!box || box.dataset.filled) return;
  const get = (f) => fetch(new URL(`../data/${f}`, import.meta.url)).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const evalFile = await import('./detector.js').then((m) => m.detectorEvalFile()).catch(() => 'detector-eval.json');
  const [ev, fc] = await Promise.all([get(evalFile), get('field-check.json')]);
  box.innerHTML = specsSummaryHtml(ev, fc);
  box.dataset.filled = '1';
}
