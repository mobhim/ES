// The closed repair-verification loop in the close-out view (#closeout): for a case saved on this device with a real
// GPS fix — work order and contractor (typed by the user), the after photo, Rased's comparison and SUGGESTION, the
// engineer's decision with a reason, the case record, and the contractor indicators from recorded cases only.
// Every step is appended to the case's SHA-256 audit chain (js/audit.js). Nothing is seeded: empty until a real
// case is recorded. The markup is built here (the section's HTML file is not edited).
import * as CR from './case-record.js';
import { PENDING_INSPECTOR_AR, REC_NEEDS_SCAN_AR } from './plausibility.js';
import * as audit from './audit.js';
import { myReports } from './device-store.js';
import { isRealLocation } from './mapview.js';
import * as agentApi from './agent-client.js';

const NO_DATA = 'لا تتوفر بيانات بعد';
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};
const fmtV = (f, unit) => (f?.value ? `⁦${f.value[0]}–${f.value[2]}⁩ ${unit}` : CR.NOT_MEASURABLE_AR);
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' }); };
let box = null, current = null, pending = null;

/** Make sure every real-GPS report on this device has its case record (the record is created when a report is saved;
    this covers reports saved before the loop existed). */
function syncRecords() {
  for (const r of myReports().filter(isRealLocation)) if (!CR.loadCase(r.id)) CR.saveCase(CR.newCase(r, null));
}

async function step(rec, s) {
  const chain = await audit.record(rec.case_id, s);
  CR.saveCase(rec);
  return chain;
}

/** Send the record and its chain to the Rased server when it accepts real data; say plainly where the case lives. */
async function push(rec) {
  const chain = audit.load(rec.case_id);
  const h = await agentApi.agentHealth();
  if (!h || !agentApi.hasCode()) return 'محفوظة على هذا الجهاز. خادم راصد غير متصل أو بلا رمز دخول.';
  if (!h.real_data_allowed) return 'محفوظة على هذا الجهاز. خادم النموذج الأولي لا يقبل بيانات حقيقية بعد، فلم تُرسل.';
  try { const r = await agentApi.sendCase(rec, chain); return `حُفظت على خادم راصد أيضًا (${r.steps} خطوة في سجل التدقيق).`; }
  catch (e) { return `محفوظة على هذا الجهاز. تعذّر الحفظ على الخادم (${e.messageAr || 'خطأ'}).`; }
}

function recordTable(rec) {
  const m = rec.measure, s = rec.segment;
  const mf = (f) => (f?.value ? `${f.error_cm != null ? `(± ${f.error_cm}) · ` : ''}${f.method || '—'} · ثقة ${f.confidence ?? '—'}` : '');
  const rows = [
    ['رقم الحالة', rec.case_id], ['الحالة', CR.STATUS_AR[rec.status]],
    ['المقطع (OpenStreetMap)', s ? (s.matched ? `${s.name || '—'} · ⁦${s.osm_way || s.segment_id}⁩` : s.flag_ar) : `${NO_DATA}: التوأم غير محمّل عند الحفظ`],
    ['مطابقة الموقع', s ? `${s.method_ar} · المسافة ${s.distance_m ?? '—'} م · الحد ${s.threshold_m} م · ${s.flag_ar}` : '—'],
    ['الإحداثيات ودقة GPS', `⁦${rec.location.lat.toFixed(6)}, ${rec.location.lon.toFixed(6)}⁩ · ${rec.location.accuracy_m != null ? `دقة نحو ${rec.location.accuracy_m} م` : 'الدقة غير مسجّلة'}`],
    ['نوع الضرر والخطورة المعتمدة', `${rec.damage.type} · ${rec.damage.severity_ar || rec.damage.severity || PENDING_INSPECTOR_AR}${rec.damage.inside_earlier_patch ? ' · داخل ترقيع سابق' : ''}`],
    ['مستوى الدقة', m.tier === 'engineering' ? 'من مسح ثلاثي الأبعاد' : m.tier === 'advanced' ? 'قياس بمرجع في الصورة (سُحب من الصفحة: صورة فقط)' : 'صورة فقط: لا قياس، يحتاج مسح ثلاثي الأبعاد'],
    ['الطول', `${fmtV(m.length_cm, 'سم')} ${mf(m.length_cm)}`], ['العرض', `${fmtV(m.width_cm, 'سم')} ${mf(m.width_cm)}`], ['العمق', `${fmtV(m.depth_cm, 'سم')} ${mf(m.depth_cm)}`],
    ['صورة قبل الإصلاح', rec.before_photo.sha256 ? `على الجهاز · ⁦sha256 ${rec.before_photo.sha256.slice(0, 16)}…⁩` : 'على الجهاز'],
    // display-only guard (owner, 2026-12-04): a depth-based action is shown only for a case measured on an accepted 3D scan
    ['الإجراء الموصى به', m.tier === 'engineering' || rec.damage.type === 'subsurface_void' ? rec.recommended_action?.ar || '—' : REC_NEEDS_SCAN_AR],
    ['أمر العمل', rec.work_order ? `${rec.work_order.ref || '—'} — ${rec.work_order.text || ''}` : 'لم يُسجَّل'],
    ['المقاول (أدخله المستخدم)', rec.contractor?.name || 'لم يُسجَّل'],
    ['الضمان', rec.warranty ? (rec.warranty.ends ? `${rec.warranty.days} يومًا: من ${rec.warranty.starts} إلى ${rec.warranty.ends}` : `${rec.warranty.days} يومًا (تاريخ الإصلاح غير مسجّل)`) : 'لم يُسجَّل'],
    ['صورة بعد الإصلاح', rec.after_photo ? `${when(rec.after_photo.at)}${rec.after_photo.sha256 ? ` · ⁦sha256 ${rec.after_photo.sha256.slice(0, 16)}…⁩` : ''}` : 'لم تُلتقط'],
    ['مقارنة راصد', rec.verification ? `${rec.verification.suggestion_ar} — ضرر ظاهر: ${rec.verification.damage_present == null ? 'غير متاح' : rec.verification.damage_present ? 'نعم' : 'لا'}، ترقيع ظاهر: ${rec.verification.patch_present ? 'نعم' : 'لا'}` : '—'],
    ['قرار المهندس', rec.decision ? `${rec.decision.status === 'approved' ? 'اعتماد' : 'رفض'} · ${rec.decision.by} · ${when(rec.decision.at)}${rec.decision.reason ? ` · ${rec.decision.reason}` : ''}` : 'لم يُتخذ'],
  ];
  return el('div', { class: 'table-wrap' }, el('table', { class: 'cases vl-rec' }, el('tbody', {}, rows.map(([k, v]) => el('tr', {}, el('th', { scope: 'row', text: k }), el('td', { text: v }))))));
}

function indicators() {
  const rows = CR.contractorIndicators(CR.loadCases());
  const sec = el('section', { class: 'vl-ind', id: 'vlContractors' }, el('h3', { class: 'h3', text: 'مؤشر جودة الإصلاح حسب المقاول' }));
  if (!rows.length) { sec.append(el('p', { class: 'muted', id: 'vlIndEmpty', text: `${NO_DATA} — يمتلئ من الحالات التي سُجّل لها مقاول وصورة بعد الإصلاح.` })); }
  else {
    sec.append(el('div', { class: 'table-wrap' }, el('table', { class: 'cases' },
      el('thead', {}, el('tr', {}, ['المقاول', 'إصلاحات', 'معتمدة', 'مرفوضة', 'نسبة الاعتماد', 'تكرارات', 'ضمن الضمان', 'وسيط أيام التكرار'].map((t) => el('th', { scope: 'col', text: t })))),
      el('tbody', {}, rows.map((r) => el('tr', {}, el('td', { text: r.contractor + (r.small_sample ? ' (عيّنة صغيرة)' : '') }), ...[r.repairs, r.approved, r.rejected,
        r.pass_rate == null ? '—' : `${Math.round(r.pass_rate * 100)}%`, r.recurrences, r.recurrences_in_warranty, r.median_days_to_recurrence ?? '—'].map((v) => el('td', { class: 'num', text: String(v) }))))))));
  }
  sec.append(el('ul', { class: 'muted small vl-caveats' }, CR.CAVEATS_AR.map((t) => el('li', { text: t }))));
  return sec;
}

function render() {
  const cases = CR.loadCases();
  const sel = el('select', { id: 'vlCase', 'aria-label': 'الحالة' }, cases.map((c) => el('option', { value: c.case_id, text: `${c.case_id.slice(0, 8)} · ${String(c.created_at).slice(0, 10)} · ${CR.STATUS_AR[c.status]}` })));
  if (current && cases.some((c) => c.case_id === current)) sel.value = current; else current = cases[0]?.case_id || null;
  sel.addEventListener('change', () => { current = sel.value; pending = null; render(); });
  const rec = current ? CR.loadCase(current) : null;
  const out = el('p', { class: 'vl-status', id: 'vlStatus', role: 'status' });
  const kids = [el('h2', { class: 'h2', id: 'h-verify', tabindex: '-1', text: 'حلقة التحقق من الإصلاح' }),
    el('p', { class: 'muted', text: 'من الضرر إلى قرار المهندس: أمر العمل والمقاول، صورة بعد الإصلاح، مقارنة راصد (اقتراح فقط)، ثم اعتماد أو رفض بسبب. كل خطوة تُختم في سجل التدقيق.' })];
  if (!rec) {
    kids.push(el('p', { class: 'tw-none', id: 'vlEmpty', text: `${NO_DATA} — احفظ بلاغًا من الفحص بموقع GPS حقيقي، فتظهر حالته هنا.` }), indicators());
    box.replaceChildren(...kids);
    return;
  }
  const name = el('input', { id: 'vlName', type: 'text', maxlength: '80', autocomplete: 'name', value: audit.inspectorName() });
  const field = (label, input) => el('label', { class: 'vl-f' }, el('span', { text: label }), input);
  // 1. work order and contractor
  const wo = { ref: el('input', { id: 'vlRef', type: 'text', maxlength: '60', value: rec.work_order?.ref || '' }),
    text: el('input', { id: 'vlText', type: 'text', maxlength: '300', value: rec.work_order?.text || '' }),
    contractor: el('input', { id: 'vlContractor', type: 'text', maxlength: '120', value: rec.contractor?.name || '' }),
    days: el('input', { id: 'vlDays', type: 'number', min: '1', max: '7300', inputmode: 'numeric', value: rec.warranty?.days || '' }),
    date: el('input', { id: 'vlDate', type: 'date', value: rec.repair_date || '' }) };
  const saveWo = el('button', { type: 'button', class: 'btn', id: 'vlSaveWo', text: 'سجّل أمر العمل' });
  saveWo.addEventListener('click', async () => {
    const by = name.value.trim();
    if (!by) { out.textContent = 'اكتب اسمك أولًا؛ يُسجَّل مع الخطوة في سجل التدقيق.'; name.focus(); return; }
    if (!wo.ref.value.trim() && !wo.text.value.trim() && !wo.contractor.value.trim()) { out.textContent = 'اكتب رقم أمر العمل أو وصفه أو اسم المقاول.'; return; }
    const at = new Date().toISOString();
    const next = CR.setWorkOrder(rec, { ref: wo.ref.value, text: wo.text.value, contractor: wo.contractor.value, warrantyDays: wo.days.value, repairDate: wo.date.value, by, at });
    audit.setInspectorName(by);
    await step(next, { step: 'work_order', at, by, detail_ar: `أمر العمل ${next.work_order.ref || 'بلا رقم'}${next.contractor ? `، المقاول: ${next.contractor.name}` : ''}${next.warranty ? `، الضمان ${next.warranty.days} يومًا` : ''}`,
      data: { ref: next.work_order.ref, contractor: next.contractor?.name ?? null, warranty_days: next.warranty?.days ?? null, repair_date: next.repair_date } });
    const where = await push(next); render(); document.querySelector('#vlStatus').textContent = `سُجّل أمر العمل. ${where}`;
  });
  // 2. after photo → Rased's comparison
  const file = el('input', { id: 'vlAfter', type: 'file', accept: 'image/*', capture: 'environment' });
  const cmp = el('div', { class: 'vl-cmp', id: 'vlCompare' });
  const showVerification = (v, thumb) => cmp.replaceChildren(
    thumb ? el('img', { class: 'vl-thumb', src: thumb, alt: 'صورة بعد الإصلاح' }) : null,
    el('p', { class: `vl-sug s-${v.suggestion}`, id: 'vlSuggestion', text: v.suggestion_ar }),
    el('p', { text: `ضرر ما زال ظاهرًا: ${v.damage_present == null ? 'غير متاح' : v.damage_present ? 'نعم' : 'لا'} · ترقيع ظاهر: ${v.patch_present ? 'نعم' : 'لا'}` }),
    el('ul', { class: 'small' }, v.why_ar.map((t) => el('li', { text: t }))),
    el('p', { class: 'muted small', text: `${v.rule_ar} ${v.calibration_ar}` }));
  if (rec.verification) showVerification(rec.verification, null);
  file.addEventListener('change', async () => {
    const f = file.files?.[0]; if (!f) return;
    const by = name.value.trim();
    if (!by) { out.textContent = 'اكتب اسمك أولًا؛ يُسجَّل مع الخطوة في سجل التدقيق.'; file.value = ''; name.focus(); return; }
    out.textContent = 'يقارن راصد صورة بعد الإصلاح على جهازك…';
    try {
      const { analyseAfterPhoto } = await import('./verify.js');
      const a = await analyseAfterPhoto(f), at = new Date().toISOString();
      const next = CR.setAfterPhoto(rec, { sha256: a.sha256, at, signals: a.signals });
      audit.setInspectorName(by);
      await audit.record(next.case_id, { step: 'after_photo', at, by, detail_ar: 'التُقطت صورة بعد الإصلاح؛ بقيت على الجهاز ولم تُرفع', data: { photo_sha256: a.sha256 || null } });
      await step(next, { step: 'verify', at: new Date().toISOString(), by: 'راصد (آلي)', detail_ar: `${next.verification.suggestion_ar}: ${next.verification.why_ar.join('، ')}`,
        data: { ...next.verification.signals, damage_present: next.verification.damage_present, patch_present: next.verification.patch_present, suggestion: next.verification.suggestion } });
      pending = a.thumb;
      const where = await push(next); render(); document.querySelector('#vlStatus').textContent = `قارن راصد الصورة واقترح، والقرار للمهندس. ${where}`;
    } catch (e) { out.textContent = `تعذّر تحليل الصورة: ${e.message || e}`; }
  });
  // 3. the engineer's decision
  const reason = el('input', { id: 'vlReason', type: 'text', maxlength: '300', placeholder: 'السبب (إلزامي عند الرفض أو عند مخالفة اقتراح راصد)' });
  const decideBtn = (status, label) => {
    const b = el('button', { type: 'button', class: status === 'approved' ? 'btn primary' : 'btn', id: status === 'approved' ? 'vlApprove' : 'vlReject', text: label });
    b.disabled = !rec.verification || !!rec.decision;
    b.addEventListener('click', async () => {
      const at = new Date().toISOString();
      let next;
      try { next = CR.decide(rec, { status, reason: reason.value, by: name.value, at }); }
      catch (e) { out.textContent = /name/.test(e.message) ? 'اكتب اسم المهندس صاحب القرار.' : /reason/.test(e.message) ? 'اكتب سبب القرار: الرفض، أو مخالفة اقتراح راصد، يحتاج سببًا مكتوبًا.' : 'التقط صورة بعد الإصلاح أولًا.'; return; }
      audit.setInspectorName(next.decision.by);
      await step(next, { step: 'decide', at, by: next.decision.by, detail_ar: `${status === 'approved' ? 'اعتمد المهندس الإصلاح' : 'رفض المهندس الإصلاح'}${next.decision.reason ? `: ${next.decision.reason}` : ''}${next.decision.against_suggestion ? ' (خلاف اقتراح راصد)' : ''}`,
        data: { status, reason: next.decision.reason, against_suggestion: next.decision.against_suggestion } });
      const where = await push(next); render(); document.querySelector('#vlStatus').textContent = `سُجّل قرار المهندس. ${where}`;
    });
    return b;
  };
  const chain = audit.load(rec.case_id);
  const auditBox = el('div', { id: 'vlAudit' });
  if (chain.length) audit.verify(chain).then((v) => auditBox.replaceChildren(audit.timelineEl(chain, v)));
  else auditBox.append(el('p', { class: 'muted small', text: 'لا سجل تدقيق لهذه الحالة على هذا الجهاز.' }));
  if (pending && rec.verification) showVerification(rec.verification, pending);
  kids.push(
    el('div', { class: 'vl-row' }, field('الحالة', sel), field('اسمك (يُسجَّل مع كل خطوة)', name)),
    recordTable(rec),
    el('fieldset', { class: 'vl-fs' }, el('legend', { text: '1 · أمر العمل والمقاول (يكتبهما المستخدم)' }),
      el('div', { class: 'vl-row' }, field('رقم أمر العمل', wo.ref), field('وصف العمل', wo.text), field('المقاول', wo.contractor), field('مدة الضمان (يوم)', wo.days), field('تاريخ الإصلاح', wo.date)), saveWo),
    el('fieldset', { class: 'vl-fs' }, el('legend', { text: '2 · صورة بعد الإصلاح ومقارنة راصد' }),
      el('p', { class: 'muted small', text: 'تُحلَّل الصورة على جهازك ولا تُرفع. راصد يقترح فقط.' }), field('صورة بعد الإصلاح', file), cmp),
    el('fieldset', { class: 'vl-fs' }, el('legend', { text: '3 · قرار المهندس' }), field('سبب القرار', reason), el('div', { class: 'row' }, decideBtn('approved', 'اعتماد الإصلاح'), decideBtn('rejected', 'رفض — يُعاد الإصلاح'))),
    out, auditBox, indicators());
  box.replaceChildren(...kids);
}

/** Mount the loop under the close-out form (once), and refresh it each time the view opens. */
export function openVerify() {
  const host = document.querySelector('#closeoutView') || document.querySelector('#h-closeout')?.closest('section');
  if (!host) return null;
  box ||= host.querySelector('#verifyLoop') || host.appendChild(el('section', { class: 'vl', id: 'verifyLoop', 'aria-labelledby': 'h-verify', dir: 'rtl' }));
  syncRecords();
  render();
  return box;
}
