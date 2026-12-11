// From an early alert to the field: «أرسل مفتشًا براصد» on the overview stores the alert as the inspector's task
// (sessionStorage: this tab only). Rased shows it above the capture step, and a report saved while the task is open
// carries the alert's id, so the case that comes back from the field is linked to the alert that sent the inspector.
// Nothing is invented: no task exists until someone presses the button on a real alert.
// Board review C13 / U-01 (owner, 2026-12-11): early alerts are the only source. The falsified Cox timing model no
// longer creates a task, and a timing task left in this tab's storage by an earlier version is dropped, not shown.

const KEY = 'sahood.dispatch.v1';

export function currentTask() {
  try {
    const t = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (t && t.source === 'timing') { clearTask(); return null; }
    return t && t.id && t.h ? t : null;
  } catch { return null; }
}
export function clearTask() { try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ } }

/** The link a saved report keeps: which alert sent the inspector, for which neighbourhood and asset class. */
export function taskLink(t = currentTask()) {
  return t ? { alert_id: t.id, class: t.class, hood: t.h, muni: t.m, dispatched_at: t.at } : null;
}

export function taskTextAr(t) {
  return `مهمة فحص من التنبيه ⁦${t.id}⁩ (${t.level_ar}): حي ${t.h}، ${t.m} — ${t.class_ar}. السبب المحتمل: ${t.cause_ar}. الإجراء المقترح: ${t.action_ar}`;
}

/** Show (or remove) the task banner above Rased's capture step. */
export function mountBanner(doc = document) {
  const host = doc.querySelector('#s-capture');
  if (!host) return null;
  host.parentElement.querySelector('#dispatchTask')?.remove();
  const t = currentTask();
  if (!t) return null;
  const box = doc.createElement('div');
  box.id = 'dispatchTask'; box.className = 'dispatch-task'; box.setAttribute('role', 'status'); box.dir = 'rtl';
  const p = doc.createElement('p'); p.textContent = taskTextAr(t);
  const note = doc.createElement('p'); note.className = 'muted small';
  note.textContent = 'صوّر المواضع في الحي بموقع GPS؛ كل بلاغ تحفظه الآن يُربط بهذا التنبيه في سجل الحالة.';
  const done = doc.createElement('button'); done.type = 'button'; done.className = 'btn small'; done.textContent = 'إنهاء المهمة';
  done.addEventListener('click', () => { clearTask(); box.remove(); });
  box.append(p, note, done);
  host.before(box);
  return box;
}
