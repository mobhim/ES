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

export function specsSummaryHtml(ev, fc) {
  const im = ev?.decision?.image || null;
  // board review C14 (owner, 2026-12-11): the held-out caveat sits with the figures; full text in detector-eval-view.js
  const vpp = im ? `على صور بلدي المنشورة (اختبار VPP، ${n(im.images)} صورة): يكتشف وجود حفرة في الصورة بدقة ${pct1(im.precision)} واسترجاع ${pct1(im.recall)}؛ ${HELD_OUT_SHORT_AR}` : '';
  const field = fc ? ` ${fc.name_ar}: اقترح الكاشف حفرة في ${n(fc.pothole_photos_suggested)} من ${n(fc.pothole_photos)} صورة حفرة، وأنذر خطأً في ${n(fc.no_pothole_false_alarms)} من ${n(fc.no_pothole_photos)} صورة بلا حفر.` : '';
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
  const [ev, fc] = await Promise.all([get('detector-eval.json'), get('field-check.json')]);
  box.innerHTML = specsSummaryHtml(ev, fc);
  box.dataset.filled = '1';
}
