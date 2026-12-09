// The analysis timeline «فحص الصورة ← كشف ← قياس ← تقرير», for the on-device run and for
// the agent's run. Each phase shows its state and one line from the step that produced it.

import { PRELIM_SEVERITY_AR, NEEDS_SCAN_AR, SCAN_TOOL_PHOTO_ONLY_AR, SCAN_TOOLS, SCAN_SEVERITY_AR, SCAN_LABEL_AR, shownSeverity, REC_NEEDS_SCAN_AR } from './plausibility.js';
import { SOURCE_AR } from './suggestion.js';

export const PHASES = [['quality', 'فحص الصورة'], ['detect', 'كشف'], ['measure', 'قياس'], ['report', 'تقرير']];
const STATE_AR = { done: 'تم', attention: 'يحتاج انتباه', skipped: 'لم يُنفَّذ', pending: 'قيد التنفيذ' };
const BOX_SOURCE_AR = { auto: 'اقتراح تلقائي أقرّه المستخدم', auto_adjusted: 'اقتراح تلقائي عدّله المستخدم', user: 'حدّده المستخدم', detector: 'نموذج الكشف', demo: 'تحديد مسبق في الصورة التجريبية', ...SOURCE_AR };

/** Phases of the on-device run, from the page state after analysis. */
export function localPhases(s, { bandAr, confidenceAr }) {
  const qBad = [...s.quality.checks, ...(s.postChecks || [])].filter((c) => !c.ok && c.id !== 'depth_signal');
  const r = s.result, m = s.metrics;
  const isVoid = s.surfaceInfo?.cls === 'subsurface_void', patch = s.surface?.inPatch ? ' · داخل ترقيع سابق' : '';
  const bad = isVoid ? qBad.filter((c) => c.id !== 'view_angle') : qBad;
  const lowerBound = !!m?.max_depth_cm?.lowerBound;
  // a pothole measured on an imported 3D scan: the measure and severity steps follow the scan (never for a void)
  const sev = shownSeverity(s), scanOn = !isVoid && (sev.reason === 'scan' || sev.reason === 'scan_unclassified');
  const gated = !isVoid && !!s.gate && s.gate.hidden.length > 0;
  // «إعادة الحساب: تكبير ← تصحيح المنظور ← مقارنة» — the steps that actually ran, and the winner.
  const R = s.recalc;
  // Perspective is always corrected (one factor per angle); «منظر علوي» when the full bird's-eye
  // projection was used (?rectify=1 with a measured angle).
  const rc = R?.on ? `إعادة الحساب: ${[R.zoomed && 'تكبير', R.rectified ? 'تصحيح المنظور (منظر علوي)' : 'تصحيح المنظور', 'مقارنة'].filter(Boolean).join(' ← ')}`
    + (R.winnerAr && !r.weakSignal ? ` (${R.winnerAr})` : '') : '';
  return [
    { phase: 'quality', state: bad.length ? 'attention' : 'done', detail: bad.length ? bad[0].warn_ar.split('.')[0] : 'الإضاءة والوضوح والتأطير مقبولة' },
    { phase: 'detect', state: 'done', detail: (isVoid ? 'تجويف تحت السطح · ' : '') + BOX_SOURCE_AR[s.boxSource || 'user'] + patch },
    { phase: 'measure', state: scanOn ? 'done' : isVoid || r.weakSignal || lowerBound || gated ? 'attention' : 'done',
      // owner, 2026-12-04: the photo's depth recalculation (`rc`) is no longer named in the trail (no depth from a photo)
      detail: scanOn ? `${SCAN_LABEL_AR}: أقصى عمق ${s.scanMeasure.max_depth_cm[1]} سم` : (isVoid ? 'لا قياس: عمق التجويف مخفي تحت السطح'
        : r.noDepth ? 'تقدير العمق من الصورة غير متاح: الموضع من المربع فقط'
        : r.weakSignal ? (s.recalc?.on ? 'لم يظهر منخفض واضح بأي طريقة' : 'إشارة العمق ضعيفة: لا قياس بالسنتيمتر')
          : gated && !s.gate.depth.shown ? 'لا يُقاس العمق ولا الأبعاد من صورة'
          : gated ? 'الطول والعرض غير قابلين للقياس من هذه الصورة'
          : lowerBound ? 'العمق حد أدنى: قاع الحفرة غير ظاهر'
            : `عمق على الجهاز · ${confidenceAr(s.scale.confidence)}`) },
    { phase: 'report', state: sev.band ? 'done' : 'attention',
      detail: isVoid ? `عالية: فحص ميداني عاجل · ${PRELIM_SEVERITY_AR}`
        : scanOn ? (sev.band ? `${bandAr(sev.band)} (${SCAN_LABEL_AR}) · ${SCAN_SEVERITY_AR}` : 'بلا تصنيف من المسح')
        : s.severity.band ? `${bandAr(s.severity.band)} (${s.severity.reason === 'area_only' ? 'من المساحة ونوع الضرر فقط' : 'تقديري'}) · ${PRELIM_SEVERITY_AR}` : m ? 'بلا تصنيف' : 'أعد التصوير' },
  ];
}

/**
 * The agent's response as the trace shows it. The two measuring tools (estimate_depth, measure_geometry) run only on
 * an imported 3D scan. With a photo only they are never listed as run: a server or a recording older than that rule may
 * still list them, so they are taken out here, and the response says they were skipped and why.
 */
export function normalizeAgent(resp) {
  if (!resp || resp.evidence === 'scan') return resp;
  // Display-only guard (owner, 2026-12-04; plausibility.js recommendationShown): with no accepted 3D scan the agent's
  // depth-based recommendation (its recommend_treatment line and the «التوصية: …» sentence of its fixed-words text) is
  // shown as REC_NEEDS_SCAN_AR. A subsurface void's field check does not depend on depth and is kept.
  const isVoid = resp.report?.defects?.[0]?.type === 'subsurface_void';
  const steps = (resp.steps || []).filter((st) => !SCAN_TOOLS.includes(st.tool))
    .map((st) => (!isVoid && st.tool === 'recommend_treatment' ? { ...st, summary_ar: REC_NEEDS_SCAN_AR } : st));
  const narrative = isVoid || typeof resp.narrative_ar !== 'string' ? resp.narrative_ar
    : resp.narrative_ar.replace(/التوصية: [^.]*\./g, REC_NEEDS_SCAN_AR);
  const skipped = resp.skipped_tools?.length ? resp.skipped_tools
    : [{ tools: [...SCAN_TOOLS], phase: 'measure', name_ar: SCAN_TOOL_PHOTO_ONLY_AR, reason_ar: NEEDS_SCAN_AR }];
  const phases = (resp.phases || []).map((p) => (steps.some((st) => st.phase === p.phase) ? p
    : { ...p, state: 'skipped', tools: [] }));
  return { ...resp, evidence: 'photo', steps, phases, skipped_tools: skipped, narrative_ar: narrative };
}

/** Phases from the agent's response: the summary of the last step in each phase, and the tools under their shown names. */
export function agentPhases(resp) {
  return PHASES.map(([id]) => {
    const ph = resp.phases.find((p) => p.phase === id) || { state: 'skipped' };
    const steps = resp.steps.filter((st) => st.phase === id);
    const last = steps.find((st) => st.attention) || steps[steps.length - 1];
    const isVoid = resp.report?.defects?.[0]?.type === 'subsurface_void';
    // tools that are not available for this evidence: the measuring tools on a photo
    const sk = steps.length ? null : (resp.skipped_tools || []).find((k) => k.phase === id);
    if (sk) {
      return { phase: id, state: 'skipped', detail: isVoid ? `لا قياس: عمق التجويف مخفي تحت السطح · ${sk.reason_ar}` : sk.reason_ar, tools: [sk.name_ar] };
    }
    const skipped = id === 'measure' && isVoid ? 'لا قياس: عمق التجويف مخفي تحت السطح' : 'لم يُنفَّذ: قرّر الوكيل التوقف قبله';
    return { phase: id, state: ph.state, detail: last ? last.summary_ar : skipped, tools: [...new Set(steps.map((st) => st.tool_ar || st.tool))] };
  });
}

export function renderTimeline(ol, phases, { pending = false } = {}) {
  ol.replaceChildren(...PHASES.map(([id, ar], i) => {
    const p = phases?.find((x) => x.phase === id) || { state: pending ? 'pending' : 'skipped', detail: '' };
    const li = document.createElement('li');
    li.dataset.state = p.state;
    const head = document.createElement('p'); head.className = 'tl-head';
    const n = document.createElement('span'); n.className = 'tl-n'; n.textContent = String(i + 1); n.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span'); name.className = 'tl-name'; name.textContent = ar;
    const st = document.createElement('span'); st.className = 'tl-state'; st.textContent = STATE_AR[p.state] || '';
    head.append(n, name, st);
    const d = document.createElement('p'); d.className = 'tl-detail'; d.textContent = p.detail || '';
    li.append(head, d);
    if (p.tools?.length) {
      const t = document.createElement('p'); t.className = 'tl-tools'; t.textContent = p.tools.join(' · ');
      t.dir = /[؀-ۿ]/.test(t.textContent) ? 'rtl' : 'ltr';   // tool names are Latin, the measuring tools' shown name is Arabic
      li.append(t);
    }
    return li;
  }));
}
