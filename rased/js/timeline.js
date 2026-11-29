// The analysis timeline «فحص الصورة ← كشف ← قياس ← تقرير», for the on-device run and for
// the agent's run. Each phase shows its state and one line from the step that produced it.

export const PHASES = [['quality', 'فحص الصورة'], ['detect', 'كشف'], ['measure', 'قياس'], ['report', 'تقرير']];
const STATE_AR = { done: 'تم', attention: 'يحتاج انتباه', skipped: 'لم يُنفَّذ', pending: 'قيد التنفيذ' };
const BOX_SOURCE_AR = { auto: 'اقتراح تلقائي أقرّه المستخدم', auto_adjusted: 'اقتراح تلقائي عدّله المستخدم', user: 'حدّده المستخدم', detector: 'نموذج الكشف', demo: 'تحديد مسبق في الصورة التجريبية' };

/** Phases of the on-device run, from the page state after analysis. */
export function localPhases(s, { bandAr, confidenceAr }) {
  const qBad = [...s.quality.checks, ...(s.postChecks || [])].filter((c) => !c.ok && c.id !== 'depth_signal');
  const r = s.result, m = s.metrics;
  return [
    { phase: 'quality', state: qBad.length ? 'attention' : 'done', detail: qBad.length ? qBad[0].warn_ar.split('.')[0] : 'الإضاءة والوضوح والتأطير مقبولة' },
    { phase: 'detect', state: 'done', detail: BOX_SOURCE_AR[s.boxSource || 'user'] },
    { phase: 'measure', state: r.weakSignal ? 'attention' : 'done',
      detail: r.weakSignal ? 'إشارة العمق ضعيفة: لا قياس بالسنتيمتر' : `عمق على الجهاز · ${confidenceAr(s.scale.confidence)}` },
    { phase: 'report', state: s.severity.band ? 'done' : 'attention',
      detail: s.severity.band ? `${bandAr(s.severity.band)} (تقديري)` : m ? 'بلا تصنيف' : 'أعد التصوير' },
  ];
}

/** Phases from the agent's response: the summary of the last step in each phase. */
export function agentPhases(resp) {
  return PHASES.map(([id]) => {
    const ph = resp.phases.find((p) => p.phase === id) || { state: 'skipped' };
    const steps = resp.steps.filter((st) => st.phase === id);
    const last = steps.find((st) => st.attention) || steps[steps.length - 1];
    return { phase: id, state: ph.state, detail: last ? last.summary_ar : 'لم يُنفَّذ: قرّر الوكيل التوقف قبله', tools: steps.map((st) => st.tool) };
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
      const t = document.createElement('p'); t.className = 'tl-tools'; t.dir = 'ltr'; t.textContent = p.tools.join(' · ');
      li.append(t);
    }
    return li;
  }));
}
