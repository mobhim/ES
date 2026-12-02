// «دقة القياس على بيانات منشورة» in Rased's specifications (rased/data/bench.json, written by ES-rased
// scripts/bench/evaluate.py): Rased run on the RGB photo only, its max depth against a 3D reference named plainly; and
// the engineering tier's scan arithmetic checked on LiDAR point clouds. Each dataset cited; no tuning on any of them.

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
const n = (x, d = 0) => (x == null ? '—' : Number(x).toLocaleString('en-US', { maximumFractionDigits: d, minimumFractionDigits: d }));

/** One plain sentence from the numbers: is photo-only depth a measurement? */
function verdict(s) {
  if (!s || s.median_abs_err_mm == null) return '';
  const worse = s.median_abs_err_mm > s.reference_median_mm;
  return `<p><b style="font-weight:600">الخلاصة:</b> في هذا الاختبار حجبت قاعدة الصدق العمق من الصورة وحدها في أغلب الحفر (${pct(s.hidden_share)} محجوب، و${pct(s.not_measured_share)} بلا إشارة). وحين أُعطي رقم، فوسيط خطئه ${n(s.median_abs_err_mm)} مم ${worse ? 'أكبر من' : 'قريب من'} وسيط عمق الحفرة نفسها (${n(s.reference_median_mm)} مم): العمق من صورة واحدة ليس قياسًا. لذلك لا يعرض راصد أي عمق ولا أبعاد ولا مساحة من صورة؛ القياس من مسح ثلاثي الأبعاد فقط.</p>`;
}

export function benchHtml(b) {
  const rows = Object.entries(b.sets).map(([k, s]) => {
    const src = b.sources[k];
    return `<tr data-set="${k}"><td>${esc(src.name)}<span class="muted small"> · ${esc(src.cite)} · ${esc(src.licence)}</span></td><td>${esc(src.reference_ar)}</td>
      <td class="num">${n(s.items)}</td><td class="num">${n(s.depth_given)}</td><td class="num">${pct(s.hidden_share)}</td><td class="num">${pct(s.not_measured_share)}</td>
      <td class="num">${n(s.mae_mm, 1)}</td><td class="num">${n(s.median_abs_err_mm, 1)}</td><td class="num">${pct(s.within_10mm)} / ${pct(s.within_20mm)}</td>
      <td class="num">${n(s.pearson, 2)}</td><td class="num">${n(s.iou_mean, 2)}</td></tr>`;
  }).join('');
  const v = b.scan_validation;
  const scan = v ? `<p class="muted small">المستوى الهندسي (مسح ثلاثي الأبعاد): حساب العمق والمساحة والحجم متحقق منه على ${esc(v.source_ar)}، مرجعه ${esc(v.reference_ar)}، على الانخفاضات الموسومة فقط
      (${n(v.test.with_damage)} رقعة اختبار و${n(v.train.with_damage)} رقعة تدريب، دون أي ضبط عليها): وُجدت ${n(v.test.found_when_damaged)} من ${n(v.test.with_damage)}، وخطأ أقصى العمق ${n(v.test.max_depth_mae_mm, 1)} مم،
      والمساحة ${pct(v.test.area_median_rel_err)} والحجم ${pct(v.test.volume_median_rel_err)} (وسيط الخطأ النسبي)، وإنذار خاطئ في ${n(v.test.false_alarms_on_clean)} من ${n(v.test.without_damage)} رقعة سليمة.
      المرجع يستعمل الحساب نفسه على النقاط الموسومة، فهذا تحقق من الطريقة لا من دقة جهاز المسح.</p>` : '';
  return `<h3 class="h3">دقة القياس على بيانات منشورة</h3>
    <p>راصد على صورة الجوال وحدها (المنتج كما هو، وقاعدة الصدق مفعّلة)، وأقصى عمقه مقارنًا بمرجع ثلاثي الأبعاد من البيانات نفسها: أعمق نقطة في الحفرة الموسومة تحت مستوى الطريق المحيط بها. لم يُضبط أي شيء على هذه البيانات.</p>
    <div class="table-wrap"><table class="cases" id="benchTable"><thead><tr><th>البيانات</th><th>المرجع</th><th>حفر</th><th>أُعطي عمق</th><th>أخفته قاعدة الصدق</th><th>بلا إشارة عمق</th>
      <th>متوسط الخطأ (مم)</th><th>وسيط الخطأ (مم)</th><th>ضمن ±10 / ±20 مم</th><th>الارتباط</th><th>تطابق المنطقة (IoU)</th></tr></thead><tbody>${rows}</tbody></table></div>
    ${verdict(b.sets.pothrgbd)}
    <p class="muted small">${esc(b.method_ar)}</p>${scan}`;
}

export async function mountBench(box) {
  if (!box || box.querySelector('#benchEval')) return;
  try {
    const r = await fetch(new URL('../data/bench.json', import.meta.url));
    if (!r.ok) return;
    const div = document.createElement('div');
    div.className = 'spec'; div.id = 'benchEval';
    div.innerHTML = benchHtml(await r.json());
    box.append(div);
  } catch { /* offline or missing: nothing shown */ }
}
