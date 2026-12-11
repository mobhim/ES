// «توقيت الصيانة» — the neighbourhood card section (map layer) and the admin board block («لوحة المسؤول»): the
// preventive list or its disabled state, the agreement with early alerts and the quarterly ranking, and an empty
// break-even template. Loaded only when the map mode or the admin fold is opened (lazy).
// Data: data/real/pothole-timing.json (ES-rased scripts/timing/publish.py). Every number names its source.
// Board review C13 / U-01 (owner, 2026-12-11): the Cox timing model did not beat the neighbourhood-rate baseline
// (falsification register), so it neither creates inspector tasks nor prices anything: no «أرسل مفتشًا» from a timing
// card, and no riyal or P from it in the admin block. The baseline is not used in its place either: a timing list or a
// riyal figure from it would need a new pre-registered entry first. timing-core.js keeps cost() for backend parity.
import * as TC from './timing-core.js';

const ROOT = new URL('../', import.meta.url);          // …/rased/
let DOC = null, LOADING = null;
const NF = new Intl.NumberFormat('en-US');
const fmt = (v) => (v == null ? '—' : NF.format(v));
const pc = (x) => (x == null ? '—' : `${Math.floor(x * 100 + 0.5)}%`);

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v); else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
}
const src = (t) => el('span', { class: 'tm-src', text: ` — المصدر: ${t}` });

export function css() {
  if (document.head.querySelector('link[data-timing-css]')) return;
  document.head.append(el('link', { rel: 'stylesheet', href: new URL('css/timing.css', ROOT).href, 'data-timing-css': '' }));
}

export async function load() {
  if (DOC) return DOC;
  if (!LOADING) {
    css();
    LOADING = fetch(new URL('../data/real/pothole-timing.json', ROOT), { cache: 'no-cache' }).then((r) => {
      if (!r.ok) throw new Error(`pothole-timing.json ${r.status}`);
      return r.json();
    }).then((d) => {
      d.byHL = new Map(Object.entries(d.hoods).filter(([, h]) => h.hl != null).map(([k, h]) => [h.hl, k]));
      DOC = d; return d;
    });
  }
  return LOADING;
}
export const doc = () => DOC;

const S = { threshold: 0.5, horizon: 90 };
export function settings() { return { ...S }; }
export function setSettings(o) { Object.assign(S, o); }

export function stateOf(key) {
  const h = DOC.hoods[key];
  return TC.windowState(h.window, DOC.as_of, S.threshold, S.horizon, h.enough);
}
export function classOfHL(k) {
  const key = DOC?.byHL.get(k);
  return key ? TC.mapClass(stateOf(key), DOC.as_of) : null;
}

function exploratory() {
  return DOC.model.rule.fired ? el('p', { class: 'tm-label', role: 'note', text: DOC.model.rule.label_ar }) : null;
}

function definitions() {
  const d = DOC.definitions_ar;
  return el('details', { class: 'tm-defs' }, el('summary', { text: 'التعريفات والتحفظات' }),
    el('ul', { class: 'small' }, [d.level, d.all_open, `الإصلاح هنا = ${d.proxy}`, d.overcount, d.category, d.closure_reason, d.enough, d.pothole_level, d.decision,
      DOC.model.spec.ph_disclosure_ar, `أوامر عمل الأمانة: ${d.work_orders}`].filter(Boolean).map((t) => el('li', { text: t }))));
}

/** The info card section for one neighbourhood (by the map's hoods-940 index or by the timing key). */
export function hoodSection(ref) {
  const key = typeof ref === 'number' ? DOC.byHL.get(ref) : ref;
  const sec = el('section', { class: 'tw-sec tm-sec', 'data-timing': key || '' }, el('h3', { class: 'h3', text: 'توقيت الصيانة' }),
    el('p', { class: 'tm-level', text: TC.LEVEL_AR }), exploratory());
  if (!key) {
    sec.append(el('p', { class: 'muted', text: 'لا بلاغات حفر مسجّلة لهذا الحي في 2026 (ملفات 940 التي تتضمن التصنيف التخصصي).' }), definitions());
    return sec;
  }
  const add = (...xs) => sec.append(...xs.filter((x) => x != null));   // DOM append would print «null»
  const h = DOC.hoods[key], st = stateOf(key), S940 = 'بلاغات 940 (المنصة الوطنية للبيانات المفتوحة)', MODEL = 'نموذج البقاء (docs/timing/model_report.json)';
  const e = h.enough;
  add(
    el('p', { class: `tm-state s-${st.state}`, 'data-state': st.state }, el('b', { text: st.text_ar }), st.days_since_ar ? ` · ${st.days_since_ar}` : ''),
    st.cap_ar ? el('p', { class: 'muted small', text: `${st.cap_ar}. ${TC.DECISION_AR}.` }) : null,
    el('ul', { class: 'tm-facts small' },
      el('li', {}, `إغلاقات بلاغات الحفر: ${fmt(h.closures.n)}، وسيط أيام الإغلاق ${fmt(h.closures.median_days_to_close)}`, src(S940)),
      el('li', {}, `${DOC.definitions_ar.proxy}: عاد بلاغ حفر في الحي خلال 30 يومًا بعد ${fmt(h.observed.within_30)} من ${fmt(h.observed.n)} إغلاقًا (${pc(h.observed.share_30)})`, src(S940)),
      el('li', { class: 'tm-caveat', text: DOC.definitions_ar.overcount }),
      el('li', {}, `حلقات ${fmt(e.episodes)}، أحداث ${fmt(e.events)}، متابعة بعد آخر إغلاق ${fmt(e.followup_days)} يومًا (آخر إغلاق ${e.last_closure || '—'})`, src(S940))));
  if (h.window) {
    const w = h.window;
    const pts = [30, 60, 90].map((t) => {
      if (t > w.cap_days) return el('li', { text: `S(${t}): ${st.cap_ar || `تمتد التوقعات إلى ${w.curve_until} فقط`}` });
      const [r, lo, hi] = TC.riskAt(w, t);
      return el('li', {}, `S(${t}) = ${pc(1 - r)} [${pc(1 - hi)}–${pc(1 - lo)}]`, src(MODEL));
    });
    add(el('p', { class: 'twm-fc-sub', text: 'نسبة الإغلاقات التي لم يعد بعدها بلاغ حفر (S)' }), el('ul', { class: 'small' }, pts),
      w.isotonic_applied ? el('p', { class: 'muted small', text: DOC.model.isotonic_ar }) : null,
      el('p', { class: 'twm-fc-sub', text: 'أهم عاملين لهذا الحي' }),
      el('ul', { class: 'small' }, w.drivers.map((d) => el('li', { text: `${d.ar}: ${fmt(d.value)} (${d.direction === 'up' ? 'يرفع' : 'يخفض'} احتمال العودة)` }))),
      el('p', { class: 'small' }, `تصاريح حفر سارية خلال 28 يومًا قبل آخر إغلاق: ${fmt(h.permits_28)}`, src('تصاريح الحفر (البيانات المفتوحة؛ حتى 2026-06-30)')),
      w.reported_after_last_closure ? el('p', { class: 'small', text: `سُجّل بلاغ حفر جديد في ${w.next_report_day} بعد آخر إغلاق.` }) : null);
  } else {
    add(el('p', { class: 'muted small', text: h.message_ar }));
  }
  const sg = h.signals;
  add(el('p', { class: 'twm-fc-sub', text: 'التنبيه يقول أين، والتوقيت يقول متى' }),
    el('ul', { class: 'small' },
      el('li', { text: sg.alert ? `تنبيه مبكر للطرق: ${sg.alert.level_ar}` : 'لا تنبيه مبكر للطرق' }),
      el('li', { text: sg.rank ? `ترتيب الربع: ${fmt(sg.rank.rank)} من ${fmt(sg.rank.of)}${sg.rank.top20 ? ' (ضمن أعلى 20%)' : ''}` : 'لا ترتيب ربعي' }),
      h.cross ? el('li', { class: h.cross.where !== h.cross.when ? 'tm-conflict' : '', text: h.cross.text_ar }) : null),
    el('p', { class: 'small', text: `الدليل الميداني من راصد: ${DOC.history.rased.approved_with_coordinates ? `${fmt(DOC.history.rased.approved_with_coordinates)} سجلًا معتمدًا` : 'لا سجلات معتمدة بعد'} (لا يدخل تدريب النموذج).` }),
    el('p', { class: 'muted small', id: 'tmNoDispatch', text: NO_TASK_AR }),
    definitions());
  return sec;
}
/** Why a timing card has no «أرسل مفتشًا براصد» (board review C13): tasks come from the early alerts only. */
export const NO_TASK_AR = 'استكشافي: التوقيت لا يُنشئ مهمة فحص، لأن نموذجه لم يتفوق على خط المقارنة؛ مهام المفتشين من التنبيهات المبكرة فقط.';

// ---------------------------------------------------------------- «لوحة المسؤول»
function listBlock() {
  const pl = DOC.admin.preventive_list;
  const box = el('div', { class: 'tm-list', id: 'tmList' }, el('h4', { class: 'am-h3', text: 'حان وقت الصيانة الوقائية' }));
  if (pl.disabled) {
    box.append(el('p', { class: 'tm-disabled', role: 'status' }, el('b', { text: 'القائمة معطّلة. ' }), pl.reason_ar,
      `: النموذج لم يتفوق على خط المقارنة (${DOC.model.rule.best_baseline === 'B2_hood_rate' ? 'معدل الحي التاريخي' : 'كابلان-ماير'}) في كتلة الاختبار، حسب قاعدة سجل التفنيد المثبتة قبل التقييم.`));
    return box;
  }
  box.append(el('ul', {}, pl.items.map((it) => el('li', {}, el('b', { text: it.hood }), ` — ${it.text_ar} (${it.weeks ? `خلال ${it.weeks} أسابيع` : 'الآن'}). `,
    `الأسباب: ${it.reasons.map((r) => r.ar).join('، ')}.`, src(it.source_ar.join('؛ '))))));
  return box;
}

function modelTable() {
  const m = DOC.model.test.models, NAME = { M_cox: 'النموذج (كوكس)', B1_km_pooled: 'كابلان-ماير المجمّع', B2_hood_rate: 'معدل الحي التاريخي' };
  const ci = (x) => (x ? `[${x[0].toFixed(3)}–${x[1].toFixed(3)}]` : '');
  const cal = (c) => ['30', '60', '90'].map((t) => (c[t] == null ? 'غير قابل للحساب' : c[t].toFixed(3))).join(' / ');
  return el('div', { class: 'tw' }, el('table', { id: 'tmModel' },
    el('caption', { class: 'muted small', text: `كتلة الاختبار ${DOC.model.blocks.test[0]} – ${DOC.model.blocks.test[1]}: ${fmt(DOC.model.test.n)} حلقة، ${fmt(DOC.model.test.events)} حدثًا` }),
    el('thead', {}, el('tr', {}, ['', 'C-index [95%]', 'Brier المتكامل', 'المعايرة 30/60/90', 'أعلى 20%'].map((t) => el('th', { scope: 'col', text: t })))),
    el('tbody', {}, Object.entries(m).map(([k, v]) => el('tr', {}, el('td', { text: NAME[k] || k }),
      el('td', { class: 'num', text: v.c_index == null ? 'C-index غير قابل للحساب' : `${v.c_index.toFixed(3)} ${ci(v.c_index_ci95)}` }),
      el('td', { class: 'num', text: v.ibs.toFixed(3) }), el('td', { class: 'num', text: cal(v.calibration) }), el('td', { class: 'num', text: pc(v.top20_share) }))))));
}

/** The money screen without a model behind it (board review C13): the break-even rule as an empty template. No price,
    no P, no riyal: P would come only from a model that passes a rule registered before it is evaluated. */
function breakevenTemplate() {
  const best = DOC.model.rule.best_baseline === 'B2_hood_rate' ? 'معدل الحي التاريخي' : 'كابلان-ماير';
  const box = el('div', { class: 'tm-calc', id: 'tmCalc' }, el('h4', { class: 'am-h3', text: 'قالب عتبة التعادل (فارغ)' }));
  box.append(el('p', { class: 'tm-label', role: 'note', id: 'tmNoMoney',
    text: `استكشافي: لا مبلغ بالريال ولا احتمال عودة من نموذج التوقيت، لأنه لم يتفوق على خط المقارنة (${best}). ولا يُحسب من خط المقارنة قبل قيد جديد في سجل التفنيد.` }));
  box.append(el('p', { class: 'small', dir: 'rtl' }, 'القاعدة: الوقاية أقل تكلفة حين ', el('span', { dir: 'ltr', text: 'C_inspection + C_preventive < E × P × C_reactive' }),
    '. P احتمال عودة الضرر خلال الأفق، وE فعالية الإجراء الوقائي، والتكاليف من عقود الأمانة؛ كلها فارغة هنا.'));
  return box;
}

/** The admin block, filled into a host element. */
export function adminBlock() {
  const ag = DOC.admin.agreement, sc = DOC.admin.state_counts;
  const STATE = { open_now: 'مفتوحة الآن', starts: 'تبدأ لاحقًا', none_in_h: 'لا نافذة خلال H', insufficient: 'بيانات غير كافية' };
  return el('div', { class: 'tm-admin', id: 'tmAdmin' },
    el('p', { class: 'tm-level', text: `${TC.LEVEL_AR} · حتى آخر بيانات ${DOC.as_of}` }), exploratory(),
    el('p', { class: 'sub', text: DOC.goal_ar }),
    listBlock(),
    el('h4', { class: 'am-h3', text: 'التنبيه يقول أين، والتوقيت يقول متى' }),
    el('p', { class: 'small', id: 'tmAgree' }, `نسبة الاتفاق: ${pc(ag.rate)} من ${fmt(ag.compared)} حيًا ببيانات كافية (كلاهما ${fmt(ag.both)}، لا هذا ولا ذاك ${fmt(ag.neither)}، تنبيه بلا نافذة ${fmt(ag.where_only)}، نافذة بلا تنبيه ${fmt(ag.when_only)}). الخلاف = «إشارتان متعارضتان — يُفضّل مراجعة بشرية».`, src('alerts-940.json و forecast-940.json')),
    el('p', { class: 'small', text: `حالات النافذة (عتبة 50%، H = 90): ${Object.entries(sc).map(([k, v]) => `${STATE[k] || k} ${fmt(v)}`).join('، ')}.` }),
    el('details', { class: 'sh-more' }, el('summary', { text: 'النموذج مقابل خطوط المقارنة' }), modelTable(),
      el('p', { class: 'muted small', text: `${DOC.model.rule.indistinct_ar || ''} سجل التفنيد ${DOC.built_from.register}؛ التجميد ${DOC.built_from.tuning}. model_hash ${DOC.model.model_hash.slice(0, 12)}…، seed ${DOC.model.seed}.` })),
    breakevenTemplate(),
    el('p', { class: 'muted small', text: `أوامر عمل الأمانة: ${DOC.work_orders.text_ar}` }),
    definitions());
}
