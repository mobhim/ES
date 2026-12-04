// The Rased report as a PDF: the same approach as the twin's evidence report (js/twin.js printReport) — a hidden
// box filled with the report, printed alone in the SAHOOD Dark Qasr Brown identity (css/rased.css, @media print),
// so the browser's «Save as PDF» writes it. No library.
//
// pdfModel() is pure: it only arranges facts it is given (report texts shared with the card PNG, the agent's
// own text and source line, the sealed audit trail). Anything absent is said to be absent; nothing is filled in.
import { rows as auditRows, verdictAr } from './audit.js';

export const DEPTH_RULE_AR = 'قاعدة صدق العمق: كل رقم نطاق تقديري (أدنى–أعلى) من صورة واحدة. ما لا تكفي له الصورة مكتوب «غير مقيس» بلا رقم، والعمق الذي لا يظهر قاعه حدّ أدنى (≥)، والتجويف تحت السطح بلا عمق.';
export const SIGN_FIELDS_AR = ['الاسم', 'الصفة', 'القرار (اعتماد / تعديل / رفض)', 'التاريخ', 'التوقيع'];

/**
 * @param {object} p
 * @param {string} p.id @param {string} p.createdAt
 * @param {object} p.texts reportTexts() of report.js (title, sub, cells, treatment, …)
 * @param {{lat:number, lon:number, accuracy_m?:number}|null} p.gps
 * @param {{decision_ar?:string, narrative_ar?:string, source_ar?:string}|null} p.agent
 * @param {Array} p.chain sealed audit chain (js/audit.js); @param {object} p.verdict verify() result
 * @param {{photo?:string, holo?:string, card?:string}} p.images object URLs
 * @param {boolean} [p.saved] the case is saved on this device
 */
export function pdfModel(p) {
  const t = p.texts, chain = p.chain || [];
  const approved = chain.filter((c) => c.step === 'approve').pop() || null;
  const closed = chain.filter((c) => c.step === 'close').pop() || null;
  const d = new Date(p.createdAt);
  return {
    id: p.id,
    date_ar: isNaN(d) ? '—' : d.toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'long', timeStyle: 'short' }),
    location_ar: p.gps ? `⁦${p.gps.lat}, ${p.gps.lon}⁩${p.gps.accuracy_m ? ` (دقة نحو ${p.gps.accuracy_m} م، GPS من الجهاز)` : ''}` : 'لم يُضف موقع لهذا التقرير.',
    photo_source_ar: t.photoSource,
    images: {
      photo: p.images?.photo || null, holo: p.images?.holo || null, card: p.images?.card || null,
      photo_ar: 'الصورة بعد طمس الوجوه ولوحات السيارات', holo_ar: 'المجسّم (هولوغرام) من الصورة نفسها',
      card_ar: 'بطاقة البلاغ المحفوظة على الجهاز (الصورة مطموسة، والمجسّم بجانبها)',
      missing_holo_ar: 'المجسّم غير متاح على هذا الجهاز لهذا التقرير.',
    },
    damage: { type_ar: t.damage_ar, title: t.title, sub: t.sub, counted_ar: t.counted_ar || 'الخطورة المعتمدة: بانتظار تأكيد المفتش', in_patch_ar: t.in_patch_ar, source: t.severity_source },
    cells: t.cells.map(([label, val, unit]) => ({ label, val, unit: val === 'غير مقيس' || val === '—' ? '' : unit })),
    depth_rule_ar: DEPTH_RULE_AR,
    treatment: { line: t.treatment, detail: t.treatment_detail, cost: t.costLine, source: t.treatment_source,
      contractor_ar: t.in_patch ? 'الضرر داخل ترقيع سابق: يُعلَّم للمراجعة، ولا يحدد النظام مسؤولية المقاول تلقائيًا؛ ويظل الإسناد خاضعًا لمراجعة الجهة المختصة وأدلة أمر العمل.' : '' },
    agent: p.agent && (p.agent.narrative_ar || p.agent.decision_ar)
      ? { decision: p.agent.decision_ar || '', text: p.agent.narrative_ar || '', source: p.agent.source_ar || '' } : null,
    agent_absent_ar: 'لم يُشغَّل وكيل Azure لهذا التقرير؛ التفسير من قواعد ثابتة على الجهاز.',
    audit: auditRows(chain), audit_verdict_ar: verdictAr(p.verdict, !p.saved),
    status_ar: [
      approved ? `اعتمده ${approved.by || 'مفتش لم يُذكر اسمه'} في ${new Date(approved.at).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'medium' })}.` : 'لم يُعتمد بعد.',
      closed ? `أُغلق: ${closed.detail_ar}` : 'لم يُغلق بعد.',
    ].join(' '),
    sign_fields: SIGN_FIELDS_AR,
    footer_ar: 'بيانات حقيقية فقط: كل رقم هنا من تحليل هذه الصورة على الجهاز أو من الوكيل بمصدره، وما لا يتوفر مذكور كذلك. يحتاج اعتماد مفتش قبل أي إجراء.',
  };
}

// ---------------------------------------------------------------- DOM
function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'text') n.textContent = v; else if (v != null) n.setAttribute(k, v); }
  n.append(...kids.filter(Boolean));
  return n;
}

/** Fill the print box with the model. Returns a promise that settles when its images are decoded. */
export function renderPdf(box, M) {
  const sec = (title, ...k) => el('section', {}, el('h2', { text: title }), ...k);
  const ev = (t) => (t ? el('p', { class: 'ev', text: t }) : null);
  const fig = (src, cap) => el('figure', {}, el('img', { src, alt: cap }), el('figcaption', { text: cap }));
  const imgs = M.images.card ? [fig(M.images.card, M.images.card_ar)]
    : [M.images.photo && fig(M.images.photo, M.images.photo_ar), M.images.holo ? fig(M.images.holo, M.images.holo_ar) : el('p', { class: 'ev', text: M.images.missing_holo_ar })];
  box.replaceChildren(
    el('header', {}, el('p', { class: 'rs-brand', text: 'صاهود · راصد الحفر' }), el('h1', { text: 'تقرير فحص حفرة' }),
      el('p', { text: `${M.date_ar} · ⁦${M.id}⁩` }), el('p', { text: `الموقع: ${M.location_ar}` }), ev(M.photo_source_ar)),
    sec('الصورة والمجسّم', el('div', { class: 'figs' }, ...imgs)),
    sec('نوع الضرر والخطورة', el('p', { text: `${M.damage.type_ar} · ${M.damage.title}` }), el('p', { text: M.damage.counted_ar }), el('p', { text: M.damage.sub }), ev(M.damage.source && `مصدر جدول الخطورة: ${M.damage.source}`)),
    sec('القياسات', el('table', {}, el('tbody', {}, ...M.cells.map((c) => el('tr', {}, el('th', { text: c.label }), el('td', { text: `${c.val}${c.unit ? ` ${c.unit}` : ''}` }))))), ev(M.depth_rule_ar)),
    sec('المعالجة حسب السبب', el('p', { text: M.treatment.line }), ev(M.treatment.detail), ev(M.treatment.cost), M.treatment.contractor_ar ? el('p', { text: M.treatment.contractor_ar }) : null, ev(M.treatment.source && `المصدر: ${M.treatment.source}`)),
    sec('تقرير وكيل Azure', ...(M.agent ? [el('p', { text: M.agent.decision }), el('p', { text: M.agent.text }), ev(M.agent.source)] : [ev(M.agent_absent_ar)])),
    sec('سجل التدقيق (SHA-256)', el('ol', { class: 'audit' }, ...M.audit.map((r) => el('li', {},
      el('p', { text: `${r.step_ar} · ${r.by} · ${r.at}` }), r.detail ? el('p', { class: 'ev', text: r.detail }) : null,
      el('p', { class: 'hash', dir: 'ltr', text: `sha256 ${r.hash}${r.prev ? ` · prev ${r.prev.slice(0, 16)}` : ' · first step'}` })))),
    ev(M.audit_verdict_ar), el('p', { text: M.status_ar })),
    sec('اعتماد المفتّش', el('div', { class: 'sign' }, ...M.sign_fields.map((f) => el('p', {}, el('span', { text: f }), el('span', { class: 'line' }))))),
    el('footer', { text: M.footer_ar }));
  return Promise.all([...box.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
}

/**
 * Print the box alone (the browser's «Save as PDF»), as the twin's evidence report does. While printing, the box
 * is a direct child of <body> and everything else is display:none, so the PDF has only the report's own pages,
 * full-bleed (a temporary @page with no margin; the box's padding repeats on each page).
 */
export async function printCase(box, M) {
  await renderPdf(box, M);
  const home = box.parentNode, next = box.nextSibling;
  const page = document.createElement('style');
  page.textContent = '@page { size: A4; margin: 0; }';
  document.head.append(page);
  document.body.append(box);
  document.documentElement.classList.add('rased-printing');
  let restored = false;
  const done = () => {
    if (restored) return; restored = true;
    document.documentElement.classList.remove('rased-printing');
    page.remove();
    if (home) home.insertBefore(box, next && next.parentNode === home ? next : null);
    removeEventListener('afterprint', done);
  };
  addEventListener('afterprint', done);
  window.print();
  // Browsers that never fire afterprint; a test can hold the print state (window.__rasedKeepPrint) to save a PDF.
  if (!window.__rasedKeepPrint) setTimeout(done, 1000);
}
