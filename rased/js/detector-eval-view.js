// «دقة كاشف الأضرار» in Rased's specifications: the trained detector's numbers on a test split whose images it never
// saw (390 of them share a report ticket with training images: DETECTOR_TICKET_NOTE_AR), with the model hash (rased/data/detector-eval.json, written by ES-rased scripts/detector/ingest_eval.py). Until a
// training run is brought back, it says so and shows the reserved test split, never a number.

const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = (x) => (x == null ? '—' : Number(x).toLocaleString('en-US'));
const pct1 = (x) => (x == null ? '—' : `${(x * 100).toFixed(1)}%`);
// Attribution required by CC BY 4.0 (VPP) and the RF-DETR licence; also in models/rased-detector/NOTICE.md.
export const DETECTOR_CREDIT_AR = 'الكاشف RF-DETR (Roboflow، ترخيص Apache-2.0) مدرَّب على مجموعة «Saudi Arabia Public Roads Visual Pollution Dataset» (VPP v5، Mendeley Data، '
  + 'doi 10.17632/bb7b8vtwry.5، ترخيص CC BY 4.0؛ AlElaiwi وآخرون، Mathematics 2023، doi 10.3390/math11010186).';

// Split-integrity disclosure (licence audit 2026-12-09, split_integrity.md C4-C5): a proven bound, no figure changed.
export const DETECTOR_DUP_NOTE_AR = 'في عينة الاختبار 13 صورة شبه مكرّرة لصور في التدريب أو التحقق؛ رقما مستوى الصورة يتغيّران بها 0.61 نقطة مئوية على الأكثر.';

// Held-out disclosure (board review C14, RED-P1; owner, 2026-12-11): figures unchanged.
//   Ticket overlap: ES-rased docs/detector/v14_test_ticket_clean.json counts (390 of the 2,985 scored test images share a
//   report ticket with a training image; 2,595 do not). Orientation: ES-rased docs/detector/V14_PLAN.md §8, the drafted
//   line used verbatim (its validation figures are §7: image recall at 0.37, as stored vs upright by the rule).
export const DETECTOR_TICKET_NOTE_AR = 'ليست كل صور الاختبار منفصلة عن التدريب: 390 من 2,985 صورة اختبار تشترك في رقم البلاغ (التذكرة) نفسه مع صور في التدريب.';
export const DETECTOR_ORIENT_NOTE_AR = 'قيست نسب الكشف المنشورة على صور مجموعة VPP بالاتجاه الذي حُفظت به في الملفات، وكثير منها مخزّن مائلاً على جنبه؛ وعند تعديل صور التحقق إلى وضعها القائم كما يلتقطها الجوال انخفضت نسبة اكتشاف الصور التي فيها حفرة من 92.5% إلى 86.4%.';
const heldOutNote = () => `<span class="muted small" id="detectorHeldOutNote">${DETECTOR_TICKET_NOTE_AR} ${DETECTOR_ORIENT_NOTE_AR}</span>`;

/** v13 and later: the image-level result (the claim allowed), the box result (not a claim), and «suggestion only». */
function suggestionHtml(d) {
  const dec = d.decision, im = dec.image || {}, bx = dec.box || {};
  return `<p id="detectorImageLevel"><b>هل في الصورة حفرة؟</b> يكتشف الكاشف وجود حفرة في الصورة بدقة ${pct1(im.precision)} واسترجاع ${pct1(im.recall)} على ${n(im.images)} صورة اختبار محجوزة من VPP
      (عتبة ${dec.threshold} اختيرت على عينة التحقق).${d.eval_note_ar ? ` <b id="detectorEvalNote">${esc(d.eval_note_ar)}</b>.` : ''}
      <span class="muted small" id="detectorDupNote">${DETECTOR_DUP_NOTE_AR}</span> ${heldOutNote()}</p>
    <p id="detectorBoxLevel">أما مكان الحفرة (المربع) فلم يجتز قاعدته المكتوبة قبل النتيجة: دقة المربعات ${pct1(bx.precision)} واسترجاعها ${pct1(bx.recall)} عند العتبة نفسها،
      والحد ${pct(d.wire_rule.pothole_precision)}. لذلك يظهر المربع في راصد <b>«اقتراح آلي: يؤكده المفتش»</b> فقط: يحرّكه المفتش أو يرسم غيره أو يحذفه،
      ولا يُحلَّل ولا يُسجَّل حتى يؤكده، وإن لم يجد الكاشف حفرة فوق العتبة يرسم المفتش المربع كما كان.</p>`;
}

export function detectorEvalHtml(d) {
  const split = `عينة اختبار محجوزة: ${n(d.split.test)} صورة من مجموعة VPP لم تدخل التدريب ولا اختيار النموذج (${n(d.split.train)} للتدريب و${n(d.split.valid)} للتحقق)، `
    + `مثبّتة ببصمة <code dir="ltr">${esc(d.test_set_sha256.slice(0, 16))}…</code>؛ استُبعدت ${n(d.test_dropped_as_duplicates)} صورة مكررة المحتوى.`;
  if (d.status !== 'evaluated') {
    return `<h3 class="h3">دقة كاشف الأضرار</h3><p>${esc(d.status_ar)}</p><p class="muted small">${split}</p>`;
  }
  const rows = Object.entries(d.per_class).map(([c, v]) => `<tr><td>${esc(d.class_ar[c] || c)}</td><td class="num">${pct(v.ap50)}</td><td class="num">${pct(v.precision)}</td><td class="num">${pct(v.recall)}</td><td class="num">${n(v.gt_boxes)}</td></tr>`).join('');
  const dec = d.decision;
  if (dec.mode === 'suggestion') {
    return `<h3 class="h3">دقة كاشف الأضرار</h3>
    ${suggestionHtml(d)}
    <p class="muted small">mAP@0.5 على عينة الاختبار ${pct(d.map50)}. المربعات لكل فئة عند عتبة ${d.threshold}:</p>
    <div class="table-wrap"><table class="cases"><thead><tr><th>الفئة</th><th>AP@0.5</th><th>الدقة</th><th>الاسترجاع</th><th>مربعات الاختبار</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted small">${split} بصمة النموذج (ONNX): <code dir="ltr">${esc(d.onnx_sha256)}</code>. الأرقام على صور بلدي المنشورة، لا على صور الأحساء الميدانية، ولم يُختبر مع مفتشين.</p>
    <p class="muted small" id="detectorCredit">${DETECTOR_CREDIT_AR}</p>`;
  }
  return `<h3 class="h3">دقة كاشف الأضرار</h3>
    <p>${esc(d.model)} مدرَّب على مجموعة VPP، ومقيس مرة واحدة على عينة الاختبار المحجوزة: mAP@0.5 ${pct(d.map50)}، وmAP@0.5:0.95 ${pct(d.map50_95)}. الدقة والاسترجاع عند عتبة ثقة ${d.threshold} اختيرت على عينة التحقق.${d.eval_note_ar ? ` <b id="detectorEvalNote">${esc(d.eval_note_ar)}</b>.` : ''} ${heldOutNote()}</p>
    <div class="table-wrap"><table class="cases"><thead><tr><th>الفئة</th><th>AP@0.5</th><th>الدقة</th><th>الاسترجاع</th><th>مربعات الاختبار</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="muted small">${split} بصمة النموذج (ONNX): <code dir="ltr">${esc(d.onnx_sha256)}</code>.</p>
    <p class="muted small">${dec.wire ? `يُقترح المربع تلقائيًا في راصد للفئات: ${dec.suggest_classes.map((c) => esc(d.class_ar[c] || c)).join('، ')}؛ ويبقى تأكيد النوع للمفتّش.` : `لا يُوصل بالراصد: ${esc(dec.why_ar)}. يبقى المربع يرسمه المفتّش.`}
      قاعدة الربط مكتوبة قبل النتيجة: دقة الحفر ${pct(d.wire_rule.pothole_precision)} فأعلى واسترجاعها ${pct(d.wire_rule.pothole_recall)} فأعلى. الأرقام على صور بلدي المنشورة، لا على صور الأحساء الميدانية.</p>`;
}

/** Mount under the specifications (idempotent). Missing file: the block is simply not shown. */
export async function mountDetectorEval(box) {
  if (!box || box.querySelector('#detectorEval')) return;
  try {
    const r = await fetch(new URL('../data/detector-eval.json', import.meta.url));
    if (!r.ok) return;
    const div = document.createElement('div');
    div.className = 'spec'; div.id = 'detectorEval';
    div.innerHTML = detectorEvalHtml(await r.json());
    box.append(div);
  } catch { /* offline or missing: nothing shown */ }
}
