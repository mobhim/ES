// «توقيت الصيانة» — pure logic shared by the map layer, the neighbourhood card and «لوحة المسؤول» (rased/js/timing-view.js).
// Mirrors ES-rased backend/rased/timing.py window_state() and cost(); parity: tests/timing.test.mjs reads
// tests/fixtures/timing-parity.json written by the backend test. No DOM.

export const LEVEL_AR = 'المستوى: حي';
export const DECISION_AR = 'النافذة إشارة توقيت — القرار يعتمد أيضًا على توفر الفرق والميزانية والموسم';
export const SCENARIO_AR = 'سيناريو بأسعار يدخلها المستخدم، وليس توفيرًا محققًا';
export const BREAKEVEN_AR = 'عتبة التعادل، ليست فعالية مقاسة';
export const USER_E_AR = 'سيناريو المستخدم، ليس تقديرًا من البيانات';
export const SENS_E_AR = 'سيناريو فعالية غير مقاسة';
export const POLICIES = {
  1: { ar: 'فحص فقط', def_ar: 'زيارة مفتش براصد داخل النافذة لتوثيق الحالة؛ لا عمل صيانة (تكلفة الوقاية = 0)، والهدف جمع بيانات ميدانية.' },
  2: { ar: 'فحص + ترقيع أو ختم استباقي', def_ar: 'فحص ثم ترقيع أو ختم سطحي استباقي للمواضع الضعيفة داخل النافذة.' },
  3: { ar: 'فحص + إصلاح كامل قبل ظهور الضرر', def_ar: 'فحص ثم إصلاح كامل للمواضع الضعيفة قبل أن يصبح الضرر قابلًا للإبلاغ.' },
};

const DAY = 86400000;
const d0 = (s) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (s, n) => iso(d0(s) + n * DAY);
const daysBetween = (a, b) => Math.round((d0(b) - d0(a)) / DAY);
const pct = (x) => Math.floor(x * 100 + 0.5);
const r4 = (x) => Number(x.toFixed(4));
const r2 = (x) => Number(x.toFixed(2));

/** (risk, lo, hi) at day t after the last closure; beyond the cap the last value holds (non-decreasing). */
export function riskAt(w, t) {
  const i = Math.min(Math.max(t, 1), w.cap_days) - 1;
  return [w.risk[i], w.lo[i], w.hi[i]];
}

/** Exactly four states: starts / open_now / none_in_h / insufficient. */
export function windowState(w, asOf, threshold = 0.5, horizon = 90, enough = null) {
  if (!w || !enough || !enough.enough) {
    const e = enough || { episodes: 0, events: 0, followup_days: 0 };
    return { state: 'insufficient', text_ar: `بيانات غير كافية لتحديد النافذة (حلقات: ${e.episodes}، أحداث: ${e.events}، متابعة: ${e.followup_days} يوم)` };
  }
  const n = daysBetween(w.last_closure, asOf), lim = Math.min(horizon, w.cap_days);
  let tStar = null;
  for (let t = 1; t <= lim; t++) if (w.risk[t - 1] >= threshold) { tStar = t; break; }
  const base = { days_since_last_closure: n, days_since_ar: `أيام منذ آخر إغلاق: ${n}`, curve_until: w.curve_until, cap_ar: `تمتد التوقعات إلى ${w.curve_until} فقط` };
  if (tStar == null) {
    const [r, lo, hi] = riskAt(w, lim);
    const s = 1 - r, sLo = 1 - hi, sHi = 1 - lo;
    return { ...base, state: 'none_in_h', h: lim, s_h: r4(s), s_h_ci: [r4(sLo), r4(sHi)], text_ar: `لا نافذة خلال ${lim} يومًا — S(${lim})=${pct(s)}% [${pct(sLo)}–${pct(sHi)}%]` };
  }
  let start = addDays(w.last_closure, tStar);
  if (start <= asOf) {
    if (riskAt(w, n)[0] >= threshold && n >= 30) return { ...base, state: 'open_now', start, text_ar: 'النافذة مفتوحة الآن' };
    const min30 = addDays(w.last_closure, 30);
    if (min30 > start) start = min30;
  }
  return { ...base, state: 'starts', start, text_ar: `النافذة تبدأ متوقعًا في ${start}` };
}

/** Expected cost over H per neighbourhood, or the missing fields. Never a default price or effectiveness. */
export function cost(policy, cReactive, cPreventive, cInspection, p, pCi, eUser = null) {
  const missing = [['policy', policy], ['c_reactive', cReactive], ['c_preventive', cPreventive], ['c_inspection', cInspection]].filter(([, v]) => v == null).map(([k]) => k);
  if (policy === 1 && cPreventive != null && cPreventive !== 0) throw new Error('bad_args: inspection-only has zero preventive cost');
  if (missing.length) return { riyal: null, missing };
  if (cReactive <= 0 || p <= 0) return { riyal: null, missing: [], e_star: null, note_ar: 'لا تُحسب عتبة التعادل: احتمال العودة أو تكلفة الإصلاح التفاعلي صفر.' };
  const eStar = (cInspection + cPreventive) / (p * cReactive);
  const out = { riyal: true, missing: [], a_reactive: r2(p * cReactive), e_star: r4(eStar), e_star_ar: BREAKEVEN_AR,
    e_star_ci: [pCi[1], pCi[0]].map((q) => (q > 0 ? r4((cInspection + cPreventive) / (q * cReactive)) : null)) };
  if (eUser != null) {
    const b = cInspection + cPreventive + (1 - eUser) * p * cReactive;
    Object.assign(out, { e_user: eUser, e_user_ar: USER_E_AR, b_preventive: r2(b), pays_off: cInspection + cPreventive < eUser * p * cReactive });
  }
  return out;
}

/** Map class of a neighbourhood's state at the user's threshold and horizon (as of the data end). */
export function mapClass(st, asOf) {
  if (st.state === 'insufficient') return 'insufficient';
  if (st.state === 'none_in_h') return 'none';
  if (st.state === 'open_now') return 'soon';
  return daysBetween(asOf, st.start) <= 28 ? 'soon' : 'later';
}

/** The sensitivity rows (each parameter named): threshold (policy), E (unmeasured scenario), prices, horizon. */
export function sensitivity(w, asOf, enough, base) {
  const rows = [];
  for (const t of [0.3, 0.5, 0.7]) rows.push({ param: 'threshold', value: t, label_ar: `عتبة النافذة ${Math.round(t * 100)}% (سياسة تحرّك تاريخ النافذة — ليست سعرًا)`, state: windowState(w, asOf, t, base.h, enough) });
  if (base.policy == null || [base.cr, base.cp, base.ci].some((v) => v == null)) return rows;
  const pAt = (h) => (h > w.cap_days ? null : riskAt(w, h));
  const run = (h, k = 1, e = null) => { const r = pAt(h); return r ? cost(base.policy, base.cr * k, base.cp * k, base.ci * k, r[0], [r[1], r[2]], e) : null; };
  for (const e of [0.25, 0.5, 0.75]) rows.push({ param: 'E', value: e, label_ar: `E = ${Math.round(e * 100)}% — ${SENS_E_AR}`, cost: run(base.h, 1, e) });
  for (const k of [0.5, 0.75, 1, 1.25, 1.5]) rows.push({ param: 'prices', value: k, label_ar: `الأسعار ${k === 1 ? 'كما أُدخلت' : `${k > 1 ? '+' : '−'}${Math.round(Math.abs(k - 1) * 100)}%`}`, cost: run(base.h, k, base.e) });
  for (const h of [30, 90, 180]) rows.push({ param: 'H', value: h, label_ar: `الأفق ${h} يومًا`, cost: run(h, 1, base.e), cap_ar: h > w.cap_days ? `غير متاح: تمتد التوقعات إلى ${w.curve_until} فقط` : null });
  return rows;
}
