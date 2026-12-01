// Governance audit trail of a Rased case: who captured it and when, every edit, the measurement, the agent's
// report, who saved it, who approved it, and its closure with the measurement on site. Each step is sealed with
// SHA-256 over its own fields and the previous step's hash, so changing or removing any earlier step breaks every
// hash after it (verify() says where). Stored on this device only (localStorage). A step is recorded only when it
// happens; nothing is filled in afterwards and no step is ever invented.

export const STEP_AR = { capture: 'التقاط', edit: 'تعديل', measure: 'قياس', agent: 'تقرير الوكيل', submit: 'تسجيل البلاغ', approve: 'اعتماد', close: 'إغلاق',
  // the repair-verification loop (js/case-record.js)
  work_order: 'أمر العمل والمقاول', after_photo: 'صورة بعد الإصلاح', verify: 'مقارنة راصد', decide: 'قرار المهندس' };
export const NO_NAME_AR = 'الاسم غير مذكور';
const KEY = 'rased.audit.v1', NAME_KEY = 'rased.inspector.v1', MAX_CASES = 300;

/** JSON with keys sorted at every level: the bytes that are hashed. */
export function canonical(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
}

export async function sha256Hex(text) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** The fields a step's hash covers. */
const body = (caseId, n, s, prev) => ({ case_id: caseId, n, step: s.step, at: s.at, by: s.by ?? null, detail_ar: s.detail_ar ?? '', data: s.data ?? null, prev });

/** Seal recorded steps [{step, at, by, detail_ar, data}] into a chain for one case. */
export async function seal(caseId, steps) {
  const out = [];
  let prev = null;
  for (const s of steps) {
    if (!STEP_AR[s.step] || !s.at) throw new Error(`audit: bad step ${s.step}`);
    const b = body(caseId, out.length + 1, s, prev);
    const hash = await sha256Hex(canonical(b));
    out.push({ ...b, hash });
    prev = hash;
  }
  return out;
}

/** Append one step to a sealed chain. */
export async function append(chain, step) {
  const caseId = chain[0]?.case_id;
  if (!caseId) throw new Error('audit: empty chain');
  const b = body(caseId, chain.length + 1, step, chain[chain.length - 1].hash);
  return [...chain, { ...b, hash: await sha256Hex(canonical(b)) }];
}

/** Recompute every hash: {ok, n, brokenAt (1-based step number or null)}. */
export async function verify(chain) {
  let prev = null;
  for (let i = 0; i < chain.length; i++) {
    const c = chain[i];
    const b = body(c.case_id, i + 1, c, prev);
    if (c.prev !== prev || c.n !== i + 1 || c.case_id !== chain[0].case_id || (await sha256Hex(canonical(b))) !== c.hash) return { ok: false, n: chain.length, brokenAt: i + 1 };
    prev = c.hash;
  }
  return { ok: true, n: chain.length, brokenAt: null };
}

// ---------------------------------------------------------------- storage (this device)
function all() { try { const m = JSON.parse(localStorage.getItem(KEY) || '{}'); return m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { return {}; } }
export function load(caseId) { const c = all()[caseId]; return Array.isArray(c) ? c : []; }
export function store(caseId, chain) {
  try {
    const m = all(); m[caseId] = chain;
    const last = (c) => (Array.isArray(c) && c.length ? c[c.length - 1].at : '') || '';
    const keep = Object.entries(m).sort((a, b) => last(a[1]).localeCompare(last(b[1]))).slice(-MAX_CASES);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keep)));
    return true;
  } catch { return false; }
}
/** Append a step to a stored case and save it. Returns the new chain, or null when the case has no chain. */
export async function record(caseId, step) {
  const c = load(caseId);
  if (!c.length) return null;
  const next = await append(c, step);
  return store(caseId, next) ? next : null;
}

export function inspectorName() { try { return (localStorage.getItem(NAME_KEY) || '').trim(); } catch { return ''; } }
export function setInspectorName(n) { try { localStorage.setItem(NAME_KEY, String(n || '').trim().slice(0, 80)); } catch { /* storage unavailable */ } }

// ---------------------------------------------------------------- display
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString('ar-SA-u-nu-latn-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' }); };

/** One line per step, for the screen, the PDF and tests: «اعتماد · الاسم · التاريخ · التفاصيل · #hash». */
export function rows(chain) {
  return chain.map((c) => ({ n: c.n, step: c.step, step_ar: STEP_AR[c.step], by: c.by || NO_NAME_AR, at: when(c.at), detail: c.detail_ar, hash: c.hash, short: c.hash.slice(0, 12), prev: c.prev }));
}

export function verdictAr(v, pending) {
  if (!v || !v.n) return 'لا خطوات مسجّلة بعد.';
  const base = v.ok ? `السلسلة سليمة: ${v.n} ${v.n === 1 ? 'خطوة' : v.n === 2 ? 'خطوتان' : v.n <= 10 ? 'خطوات' : 'خطوة'}، كل خطوة مختومة بـ SHA-256 مع بصمة الخطوة السابقة.`
    : `السلسلة مكسورة عند الخطوة ${v.brokenAt}: تغيّر سجل هذه الخطوة أو ما قبلها بعد تسجيله.`;
  return pending ? `${base} لم يُحفظ البلاغ بعد.` : base;
}

/** <ol class="rs-audit"> with one <li> per step (DOM; for the report card, the dialog, the map drawer and the PDF). */
export function timelineEl(chain, v, { pending = false, full = false } = {}) {
  const wrap = document.createElement('div'); wrap.className = 'rs-audit-box';
  const h = document.createElement('p'); h.className = 'rs-audit-h'; h.textContent = 'سجل التدقيق';
  const ol = document.createElement('ol'); ol.className = 'rs-audit';
  for (const r of rows(chain)) {
    const li = document.createElement('li'); li.dataset.step = r.step;
    const head = document.createElement('p'); head.className = 'rs-audit-row';
    const s = document.createElement('b'); s.textContent = r.step_ar;
    const meta = document.createElement('span'); meta.textContent = ` · ${r.by} · ${r.at}`;
    head.append(s, meta);
    const d = document.createElement('p'); d.className = 'rs-audit-d'; d.textContent = r.detail;
    const hs = document.createElement('p'); hs.className = 'rs-audit-hash'; hs.dir = 'ltr';
    hs.textContent = full ? `sha256 ${r.hash}${r.prev ? ` ← ${r.prev.slice(0, 12)}` : ' (first)'}` : `#${r.short}`;
    li.append(head, d, hs);
    ol.append(li);
  }
  const foot = document.createElement('p'); foot.className = 'rs-audit-v'; foot.dataset.ok = String(!!v?.ok); foot.textContent = verdictAr(v, pending);
  wrap.append(h, ol, foot);
  return wrap;
}
