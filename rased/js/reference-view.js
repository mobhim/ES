// «قياس بمرجع في الصورة»: the inspector taps a reference object in the photo (an A4 sheet's four corners, or the two
// ends of a ruler of a typed length), then the pothole's length and width; optionally a ruler standing in the pothole
// for the depth. The numbers come from js/reference-scale.js, each with its method, error and confidence.
// Without a reference nothing here is produced, and the depth stays «غير قابل للقياس».
import * as RS from './reference-scale.js';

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
// the taps each mode needs, in order: [key, how many points, prompt]
const STEPS = {
  a4: [['ref', 4, 'انقر زوايا ورقة A4 الأربع (بأي ترتيب).'], ['length', 2, 'انقر طرفي أطول امتداد للحفرة.'], ['width', 2, 'انقر طرفي عرض الحفرة.']],
  ruler: [['ref', 2, 'انقر طرفي المسطرة الموضوعة بجانب الحفرة.'], ['length', 2, 'انقر طرفي أطول امتداد للحفرة.'], ['width', 2, 'انقر طرفي عرض الحفرة.']],
  depth: [['marks', 2, 'انقر علامتين على المسطرة القائمة داخل الحفرة تعرف المسافة بينهما.'], ['surface', 1, 'انقر موضع خط سطح الطريق على المسطرة.'], ['bottom', 1, 'انقر قاعدة المسطرة عند قاع الحفرة.']],
};
const COLORS = { ref: '#0E7FC0', length: '#E51E43', width: '#FF7A00', marks: '#0E7FC0', surface: '#1F6B3A', bottom: '#93104A' };

/** Compute the result from the tapped points: {length_cm, width_cm, depth_cm, warnings_ar, reference, tap_px}. */
export function compute(mode, pts, { rulerCm = null, marksCm = null, tapPx = RS.POLICY.tap_px } = {}) {
  const out = { mode, length_cm: null, width_cm: null, depth_cm: null, warnings_ar: [], reference: null, depth_reference: null, tap_px: tapPx };
  const full = (k, n) => (pts[k] || []).length === n;
  if (mode !== 'depth' && full('ref', mode === 'a4' ? 4 : 2)) {
    const L = full('length', 2) ? pts.length : null, W = full('width', 2) ? pts.width : null;
    const m = mode === 'a4' ? RS.measureWithA4(pts.ref, L, W, tapPx) : RS.measureWithRuler(pts.ref, rulerCm, L, W, tapPx);
    if (m) Object.assign(out, { length_cm: m.length_cm, width_cm: m.width_cm, warnings_ar: m.warnings_ar, reference: m.reference });
    else out.warnings_ar.push(mode === 'a4' ? 'زوايا الورقة غير صالحة: يجب أن تكون أربع زوايا لشكل محدّب والورقة واضحة في الصورة.' : 'المسطرة غير صالحة: اكتب طولها بالسنتيمتر وانقر طرفيها.');
  }
  if (full('marks', 2) && full('surface', 1) && full('bottom', 1)) {
    const d = RS.depthFromRuler(pts.marks, marksCm, pts.surface[0], pts.bottom[0], tapPx);
    if (d) Object.assign(out, { depth_cm: d.depth_cm, depth_reference: d.reference });
    else out.warnings_ar.push('قياس العمق غير صالح: اكتب المسافة بين العلامتين بالسنتيمتر.');
  }
  return out;
}

/**
 * Open the dialog on a photo canvas. Resolves to the result (see compute) when the inspector saves, or null on cancel.
 * `existing` restores an earlier result's points.
 */
export function openReference(photoCanvas, existing = null) {
  return new Promise((resolve) => {
    const dlg = el('dialog', { class: 'refdlg', id: 'refDlg', dir: 'rtl', 'aria-labelledby': 'refDlgH' });
    const cv = el('canvas', { class: 'refdlg-cv', id: 'refCanvas', role: 'img', 'aria-label': 'الصورة: انقر النقاط المطلوبة' });
    const k = Math.min(1, 1280 / Math.max(photoCanvas.width, photoCanvas.height));
    cv.width = Math.round(photoCanvas.width * k); cv.height = Math.round(photoCanvas.height * k);
    const g = cv.getContext('2d');
    let mode = existing?.mode === 'ruler' ? 'ruler' : 'a4', depthOn = false;
    const pts = { ref: [], length: [], width: [], marks: [], surface: [], bottom: [] };
    if (existing?.points) for (const [key, v] of Object.entries(existing.points)) if (pts[key]) pts[key] = v.map((p) => [p[0], p[1]]);
    const rulerCm = el('input', { id: 'refRulerCm', type: 'number', min: '1', max: '500', step: '0.1', inputmode: 'decimal', value: existing?.reference?.length_cm ?? '' });
    const marksCm = el('input', { id: 'refMarksCm', type: 'number', min: '1', max: '200', step: '0.1', inputmode: 'decimal', value: existing?.depth_reference?.marks_cm ?? '' });
    const hint = el('p', { class: 'refdlg-hint', id: 'refHint', role: 'status' });
    const out = el('div', { class: 'refdlg-out', id: 'refOut' });
    const steps = () => [...STEPS[mode], ...(depthOn ? STEPS.depth : [])];
    const next = () => steps().find(([key, n]) => pts[key].length < n) || null;
    const result = () => compute(mode, pts, { rulerCm: parseFloat(rulerCm.value), marksCm: parseFloat(marksCm.value) });
    const draw = () => {
      g.drawImage(photoCanvas, 0, 0, cv.width, cv.height);
      for (const [key, list] of Object.entries(pts)) {
        if (!list.length) continue;
        g.strokeStyle = COLORS[key]; g.fillStyle = COLORS[key]; g.lineWidth = 3;
        const P = list.map((p) => [p[0] * k, p[1] * k]);
        if (key === 'ref' && list.length === 4) { const o = RS.orderCorners(P); if (o) { g.beginPath(); o.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.stroke(); } }
        else if (P.length === 2) { g.beginPath(); g.moveTo(P[0][0], P[0][1]); g.lineTo(P[1][0], P[1][1]); g.stroke(); }
        for (const p of P) { g.beginPath(); g.arc(p[0], p[1], 6, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); g.strokeStyle = COLORS[key]; g.lineWidth = 3; }
      }
      const n = next(), r = result();
      hint.textContent = n ? n[2] : 'اكتملت النقاط. راجع النتيجة ثم احفظ، أو امسح وأعد.';
      const row = (label, f) => el('p', {}, el('b', { text: `${label}: ` }), f ? `${RS.fieldAr(f)} · ${f.method} · ثقة ${f.confidence}` : 'غير قابل للقياس من هذه الصورة');
      out.replaceChildren(row('الطول', r.length_cm), row('العرض', r.width_cm), row('العمق', r.depth_cm),
        ...r.warnings_ar.map((w) => el('p', { class: 'small refdlg-warn', text: w })),
        el('p', { class: 'muted small', text: 'الخطأ المذكور من عدم دقة النقر (± 3 بكسل لكل نقطة). الثقة سقفها إعداد سياسة لكل طريقة، ودقة الطريقة الفعلية تُقاس بعدّة التحقق الميداني. بلا مسطرة قائمة في الحفرة يبقى العمق غير قابل للقياس.' }));
      save.disabled = !(r.length_cm || r.width_cm || r.depth_cm);
    };
    cv.addEventListener('click', (e) => {
      const n = next(); if (!n) return;
      const b = cv.getBoundingClientRect();
      pts[n[0]].push([((e.clientX - b.left) * cv.width / b.width) / k, ((e.clientY - b.top) * cv.height / b.height) / k]);
      draw();
    });
    const modeBtn = (m, label) => { const b = el('button', { type: 'button', class: 'chip', 'data-ref-mode': m, 'aria-pressed': String(mode === m), text: label }); b.addEventListener('click', () => { mode = m; pts.ref = []; pts.length = []; pts.width = []; sync(); }); return b; };
    const chips = el('div', { class: 'refdlg-modes', role: 'group', 'aria-label': 'المرجع' }, modeBtn('a4', 'ورقة A4 (21 × 29.7 سم)'), modeBtn('ruler', 'مسطرة بطول أكتبه'));
    const depthChk = el('input', { type: 'checkbox', id: 'refDepthOn' });
    depthChk.addEventListener('change', () => { depthOn = depthChk.checked; if (!depthOn) { pts.marks = []; pts.surface = []; pts.bottom = []; } sync(); });
    const rulerF = el('label', { class: 'refdlg-f', id: 'refRulerF' }, el('span', { text: 'طول المسطرة (سم)' }), rulerCm);
    const marksF = el('label', { class: 'refdlg-f', id: 'refMarksF' }, el('span', { text: 'المسافة بين العلامتين (سم)' }), marksCm);
    const save = el('button', { type: 'button', class: 'btn primary', id: 'refSave', text: 'احفظ القياس' });
    const clear = el('button', { type: 'button', class: 'btn', id: 'refClear', text: 'امسح النقاط' });
    const cancel = el('button', { type: 'button', class: 'btn ghost', id: 'refCancel', text: 'إلغاء' });
    function sync() {
      chips.querySelectorAll('[data-ref-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.refMode === mode)));
      rulerF.hidden = mode !== 'ruler'; marksF.hidden = !depthOn;
      draw();
    }
    rulerCm.addEventListener('input', draw); marksCm.addEventListener('input', draw);
    clear.addEventListener('click', () => { for (const key of Object.keys(pts)) pts[key] = []; draw(); });
    const close = (v) => { dlg.close(); dlg.remove(); resolve(v); };
    cancel.addEventListener('click', () => close(null));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); close(null); });
    save.addEventListener('click', () => close({ ...result(), points: Object.fromEntries(Object.entries(pts).map(([key, v]) => [key, v.map((p) => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100])])) }));   // kept to 0.01 px so the saved points reproduce the saved numbers
    dlg.append(el('h2', { class: 'h3', id: 'refDlgH', text: 'قياس بمرجع في الصورة' }),
      el('p', { class: 'muted small', text: 'ضع ورقة A4 أو مسطرة على سطح الطريق بجانب الحفرة قبل التصوير. للعمق: أوقف مسطرة داخل الحفرة عموديًا.' }),
      chips, rulerF, el('label', { class: 'refdlg-chk' }, depthChk, el('span', { text: 'في الصورة مسطرة قائمة داخل الحفرة (لقياس العمق)' })), marksF,
      hint, el('div', { class: 'refdlg-stage' }, cv), out, el('div', { class: 'row' }, save, clear, cancel));
    document.body.append(dlg);
    dlg.showModal();
    sync();
  });
}
