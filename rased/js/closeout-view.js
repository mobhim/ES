// Contractor close-out view (#closeout). Real reports only: those saved on this device with a real GPS fix.
// The comparison runs on the device (js/closeout.js). For a report this device already sent to
// the Rased server, the server compares against the estimate it stored (it does not trust the
// device's copy) and logs the error; otherwise the device logs it.
import { compareCloseout, closeoutStats, closeoutSummaryAr } from './closeout.js';
import { closeoutLog, logCloseout, myReports, patchMyReport } from './device-store.js';
import { isRealLocation } from './mapview.js';
import { fmtRange } from './report.js';
import * as agentApi from './agent-client.js';
import * as audit from './audit.js';

const $ = (s) => document.querySelector(s);
let reports = [];

function label(r) {
  const d = new Date(r.created_at).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { day: 'numeric', month: 'short' });
  return `${r.title_ar || 'بلاغ'} · ${d}${r.mine ? ' · من هذا الجهاز' : ''}`;
}

function showEstimate() {
  const r = reports.find((x) => x.id === $('#coReport').value);
  const e = r?.estimate;
  $('#coEstimate').textContent = !e?.max_depth_cm ? 'لا تقدير محفوظ لهذا البلاغ.'
    : `تقدير راصد لأقصى عمق: ${fmtRange({ lo: e.max_depth_cm[0], hi: e.max_depth_cm[2] }, 1)} سم (الوسط ${e.max_depth_cm[1]})`
      + (e.mix_kg ? `، والخلطة: ${fmtRange({ lo: e.mix_kg[0], hi: e.mix_kg[1] }, 0)} كغ.` : '.');
}

function renderLog() {
  const log = closeoutLog();
  const s = closeoutStats(log);
  // Contractor scorecard: reports where the inspector marked damage inside an earlier patch.
  const failed = myReports().filter((r) => r.failed_repair).length;
  // owner, 2026-12-04: flagged for review, not a contractor record (no automatic attribution)
  const score = failed ? ` للمراجعة: ${failed} من بلاغات هذا الجهاز ضرر داخل ترقيع سابق (مؤشر على معالجة غير سليمة)؛ ولا يحدد النظام مسؤولية المقاول تلقائيًا.` : '';
  $('#coStats').textContent = (!s.depth.n ? 'لا إغلاقات مسجّلة بعد على هذا الجهاز.'
    : `${s.depth.n} إغلاق: الوسيط المطلق لخطأ العمق ${s.depth.median_abs_error_pct}٪، والعمق الفعلي داخل نطاق راصد في ${s.depth.within_range_pct}٪ منها.`
      + (s.mix.n ? ` الخلطة داخل التقدير في ${s.mix.within_range_pct}٪ (الوسيط المطلق للخطأ ${s.mix.median_abs_error_pct}٪).` : '')
      + ' هذه الأرقام تقيس التقدير التجريبي ولا تُنشر دقةً قبل 20 حفرة مقاسة على الأقل.') + score;
  $('#coTable tbody').replaceChildren(...log.slice().reverse().map((c) => {
    const tr = document.createElement('tr');
    const td = (t) => { const x = document.createElement('td'); x.textContent = t; return x; };
    const d = c.comparison.depth, m = c.comparison.mix;
    tr.append(td(c.title || c.report_id.slice(0, 8)), td(`${fmtRange({ lo: d.estimate_cm[0], hi: d.estimate_cm[2] }, 1)} سم`),
      td(`${d.actual_cm} سم`), td(d.within_range ? 'نعم' : `لا (${d.error_pct > 0 ? '+' : ''}${d.error_pct}٪)`),
      td(m ? `${m.actual_kg} كغ ${m.within_range ? '✓' : '✗'}` : '—'));
    return tr;
  }));
}

async function submit() {
  const err = $('#coErr');
  err.hidden = true;
  const r = reports.find((x) => x.id === $('#coReport').value);
  const depth = parseFloat($('#coDepth').value), mixRaw = $('#coMix').value.trim();
  const mix = mixRaw === '' ? null : parseFloat(mixRaw);
  if (!r?.estimate?.max_depth_cm) { err.textContent = 'اختر بلاغًا له تقدير محفوظ.'; err.hidden = false; return; }
  if (!(depth > 0 && depth <= 100)) { err.textContent = 'أدخل العمق الفعلي بالسنتيمتر (أكبر من 0 وحتى 100).'; err.hidden = false; return; }
  if (mix !== null && !(mix >= 0 && mix <= 20000)) { err.textContent = 'كمية الخلطة غير صالحة.'; err.hidden = false; return; }
  const name = $('#coName').value.trim();
  if (!name) { err.textContent = 'اكتب اسم من يسجّل الإغلاق؛ يُسجَّل في سجل التدقيق.'; err.hidden = false; $('#coName').focus(); return; }
  let cmp = compareCloseout(r.estimate, depth, mix), text = closeoutSummaryAr(cmp), where = 'قورن على هذا الجهاز.';
  // A report this device sent: the server compares with its own stored estimate.
  if (r.mine && r.sent && (await agentApi.agentHealth()) && agentApi.hasCode()) {
    try {
      const res = await agentApi.sendCloseout({ report_id: r.id, actual_max_depth_cm: depth, mix_used_kg: mix });
      cmp = res.closeout.comparison; text = res.summary_ar; where = 'قارنه خادم راصد بالتقدير المحفوظ لديه وسجّل الفرق.';
    } catch (e) { where = `تعذّر الإرسال إلى الخادم (${e.messageAr || 'خطأ'})، فقورن على هذا الجهاز.`; }
  }
  logCloseout({ id: crypto.randomUUID(), report_id: r.id, title: r.title_ar, created_at: new Date().toISOString(), demo: !!r.demo, comparison: cmp });
  if (r.mine) patchMyReport(r.id, { status: 'closed' });
  // Governance audit trail: the closure, who recorded it, and the measurement on site (js/audit.js).
  const chain = await audit.record(r.id, { step: 'close', at: new Date().toISOString(), by: name, detail_ar: text,
    data: { actual_max_depth_cm: depth, mix_used_kg: mix, within_range: cmp.depth.within_range, error_cm: cmp.depth.error_cm, error_pct: cmp.depth.error_pct } });
  audit.setInspectorName(name);
  $('#coOut').hidden = false;
  $('#coOut').dataset.decision = cmp.depth.within_range ? 'complete' : 'ungraded';
  $('#coDecision').textContent = cmp.depth.within_range ? 'العمق الفعلي داخل نطاق راصد' : 'العمق الفعلي خارج نطاق راصد';
  $('#coText').textContent = text;
  $('#coMeta').textContent = `${where} الخطأ عن القيمة الوسطى ${cmp.depth.error_cm > 0 ? '+' : ''}${cmp.depth.error_cm} سم (${cmp.depth.error_pct}٪).`
    + (chain ? ` سُجّل الإغلاق في سجل التدقيق (الخطوة ${chain.length}).` : ' لا سجل تدقيق لهذا البلاغ على هذا الجهاز.');
  renderLog();
}

let wired = false;
export async function openCloseout() {
  reports = myReports().filter((r) => isRealLocation(r) && r.estimate?.max_depth_cm && r.status !== 'closed').map((r) => ({ ...r, mine: true }));
  const sel = $('#coReport');
  sel.replaceChildren(...reports.map((r) => { const o = document.createElement('option'); o.value = r.id; o.textContent = label(r); return o; }));
  if (!wired) {
    sel.addEventListener('change', showEstimate);
    $('#coSubmit').addEventListener('click', submit);
    wired = true;
  }
  showEstimate();
  if (!$('#coName').value) $('#coName').value = audit.inspectorName();
  if (!reports.length) $('#coEstimate').textContent = 'لا تتوفر بيانات بعد — احفظ بلاغًا من الفحص بموقع GPS حقيقي، ثم سجّل إغلاقه هنا.';
  $('#coSubmit').disabled = !reports.length;
  renderLog();
  // the closed repair-verification loop, below the close-out form (js/verify-view.js)
  import('./verify-view.js').then((m) => m.openVerify()).catch((e) => console.warn('verify loop', e));
}
