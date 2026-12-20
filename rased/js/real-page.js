// Real data only, across the SAHOOD page. Imported by rased/nav-link.js right after the page's own scripts.
// It builds the governance home screen, fills each page with real open data, and removes from the page every
// panel that has no real content or repeats a number shown elsewhere (the platform's locked code still writes
// into some of them at load, so their markup stays in index.html and the nodes are removed here). Until it has
// run, the containers it fills stay hidden (a static rule in index.html: `:not(.sh-done)`).
//
// Each real number appears in one place: totals and the governance cards on the home screen; municipality
// totals and rising neighbourhoods on the risk map; the excavation detail on «لماذا تتكرر؟»; the match rate,
// gaps and sources on «عن المنظومة». One small source line per page, the full sources on «عن المنظومة».
//
// Sources: window.MODEL.open_data (Amanah 940 reports and excavation permits, national open data platform),
// window.MODEL.network (OpenStreetMap). The risk map's own layers come from js/twin-map.js.

const MD = (typeof window !== 'undefined' && window.MODEL) || {}, O = MD.open_data || null;
import { rankMoveAr } from './twin-map-core.js';   // «لماذا هنا؟»: rank against the previous frozen ranking

const $ = (s, r = document) => r.querySelector(s);
const NF = new Intl.NumberFormat('en-US');
const fmt = (v) => (v == null ? '—' : NF.format(Math.round(v)));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SRC = 'المنصة الوطنية للبيانات المفتوحة — أمانة الأحساء';
const ODURL = 'https://open.data.gov.sa/ar/datasets?q=%D8%A3%D9%85%D8%A7%D9%86%D8%A9%20%D8%A7%D9%84%D8%A3%D8%AD%D8%B3%D8%A7%D8%A1';
const GISURL = 'https://gis-2026.alhasa.gov.sa/portal/apps/webappviewer/index.html?id=56d562327701419887f54d61407b1f31';
const done = (el) => el && el.classList.add('sh-done');
/** Panels with no real content, or that repeat a number shown elsewhere, are deleted from the page, not hidden. */
const drop = (el) => el?.remove();
const img = (rel) => (typeof import.meta !== 'undefined' ? new URL(rel, import.meta.url).href : rel);
/** Arabic count noun: 1 بلاغ، 2 بلاغان، 3–10 بلاغات، 11+ بلاغًا. */
export const reportsAr = (n) => (n === 1 ? 'بلاغ' : n === 2 ? 'بلاغان' : n >= 3 && n <= 10 ? 'بلاغات' : 'بلاغًا');
/** The map counts reports, not road condition (board review C14, RED-P1 (c); owner, 2026-12-11): a 940 report is a reported
    request, not a confirmed defect. A sub-label in the map's scope line (the view title «خريطة المخاطر» is pinned by the
    navigation, and the map's word budget has no room for an extra line). */
export const REPORTED_AR = 'بلاغات مُبلَّغة، لا حالة الطريق ولا عطل مؤكد: لكل حي، بلا إحداثيات تُوزّعها على الشوارع.';
export const MESSAGE = 'صاهود: أولويات صيانة الطرق مبنية على البيانات — من البلاغ إلى الإصلاح الصحيح بخطوات أقل';

const Q = O ? O.quarters : [], QA = O ? O.quarters_ar : [];
const LF = O ? Q.indexOf(O.last_full_quarter) : -1;              // last complete quarter (2026-q2)
const XI = O ? O.exc_quarters.indexOf(Q[LF]) : -1;
const MUNIS = O ? Object.entries(O.munis).filter(([, v]) => v.road.reduce((a, b) => a + b, 0) >= 500) : [];
const sum = (a) => a.reduce((s, x) => s + x, 0);
const EXCAVATION = ['تعديات ومخالفات في تنفيذ الحفريات', 'حفريات خدمات غير مؤمنة', 'هبوط مسار حفرية خدمات', 'تاخر في اغلاق الحفريات'];
const POTHOLES = 'اصلاح الحفر و صيانة المطبات';

/** A small JSON file; a dropped connection is retried up to 3 times. */
async function loadJSON(url, tries = 3) {
  for (let i = 0; ; i++) {
    let r = null;
    try { r = await fetch(url, { cache: 'no-cache' }); } catch (e) { if (i >= tries) throw e; }
    if (r) {
      if (r.ok) return r.json();
      if (r.status < 500 || i >= tries) throw new Error(`${url} ${r.status}`); // a 404 is not retried
    }
    await new Promise((ok) => setTimeout(ok, 300 * (i + 1)));
  }
}

function css() {
  if ($('link[data-sh-real]')) return Promise.resolve();
  return new Promise((ok) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = new URL('../css/real-page.css', import.meta.url).href; l.dataset.shReal = '';
    l.onload = l.onerror = ok; document.head.append(l);
  });
}

// ---------------------------------------------------------------- reader path (owner, 2026-12-05)
// Each page answers one question: the core stays visible, supporting detail folds under a native <details> (closed
// unless `open`) with a specific summary. Folding never removes anything: the nodes are moved inside, unchanged.
/** Fold `nodes` under one <details>, put where the first node was. `summary`: text, or a heading element moved in. */
function fold(nodes, summary, { id = '', open = false } = {}) {
  const list = nodes.filter(Boolean); if (!list.length) return null;
  const d = document.createElement('details'); d.className = 'sh-more sh-fold'; if (id) d.id = id; d.open = open;
  const s = document.createElement('summary');
  if (typeof summary === 'string') s.textContent = summary; else s.append(summary);
  list[0].before(d); d.append(s, ...list);
  return d;
}
/** «في هذه الصفحة»: compact links to each page's main sections, under its «المشكلة» box. */
export const STRIPS = {
  overview: [['shGov', 'أبرز الأرقام'], ['shAlerts', 'التنبيهات المبكرة'], ['shDashboard', 'لوحة المسؤول'], ['shQSec', 'حسب الربع']],
  causes: [['shTypes', 'أنواع البلاغات'], ['excSec', 'الحفريات'], ['shPatterns', 'الأنماط المتكررة'], ['shClimate', 'المناخ'], ['shCauseTable', 'السبب المحتمل']],
  about: [['shToday', 'ماذا يعمل اليوم'], ['shDistinct', 'ما يميّز صاهود'], ['shGrpEvidence', 'الأدلة'], ['shGrpTrial', 'التجربة'], ['shData', 'البيانات والحوكمة']],
};
export function stripHtml(view) {
  return `<span class="sh-strip-h">في هذه الصفحة</span>${STRIPS[view].map(([id, ar]) => `<a href="#${view}" data-sh-sec="${id}">${ar}</a>`).join('')}`;
}
/** The story path: one «التالي» link at the end of each page (Rased has its own, in rased/view.html). */
export const NEXT = { overview: ['#map', 'التالي: خريطة المخاطر'], map: ['#rased', 'التالي: راصد الحفر'], causes: ['#about', 'التالي: عن المنظومة'], about: ['#overview', 'العودة إلى النظرة العامة'] };
const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Go to a section: switch tab through the router if needed, wait until the section is rendered, then scroll to it and
 *  move the focus to its title. Returns false when the section never appeared. */
export async function goSection(view, id, timeout = 15000) {
  if (location.hash.slice(1) !== view) location.hash = view;
  const t0 = Date.now();
  for (;;) {
    const v = document.getElementById(`v-${view}`), el = document.getElementById(id);
    if (v?.classList.contains('on') && el && v.contains(el) && el.getClientRects().length && !/جارٍ تحميل/.test(el.textContent)) {
      await pause(60);
      const top = document.querySelector('.top'), stick = top && /sticky|fixed/.test(getComputedStyle(top).position) ? top.getBoundingClientRect().height : 0;
      scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + scrollY - stick - 8), behavior: reducedMotion() ? 'auto' : 'smooth' });
      const f = el.matches('h1, h2, h3') ? el : el.querySelector('h2, h3') || el;
      if (!f.hasAttribute('tabindex')) f.setAttribute('tabindex', '-1');
      f.focus({ preventScroll: true });
      return true;
    }
    if (Date.now() - t0 > timeout) return false;
    await pause(80);
  }
}
function readerPath() {
  for (const view of Object.keys(STRIPS)) {
    const v = $(`#v-${view}`); if (!v || v.querySelector(':scope > .sh-strip')) continue;
    const nav = document.createElement('nav'); nav.className = 'sh-strip'; nav.setAttribute('aria-label', 'في هذه الصفحة'); nav.innerHTML = stripHtml(view);
    const box = v.querySelector(':scope > .sh-3q'); if (box) box.after(nav); else v.prepend(nav);
  }
  for (const [view, [href, ar]] of Object.entries(NEXT)) {
    const v = $(`#v-${view}`); if (!v || v.querySelector(':scope > .sh-nextpage-row')) continue;
    const p = document.createElement('p'); p.className = 'sh-nextpage-row';
    p.innerHTML = `<a class="btn pri sh-nextpage" href="${href}">${ar}</a>`;
    v.append(p);
  }
  if (window.__shReaderPath) return;
  window.__shReaderPath = true;
  const go = (a) => {
    if (a.dataset.shSec) { goSection(a.getAttribute('href').slice(1), a.dataset.shSec); return true; }
    // «التالي»: the router switches the tab and scrolls to the top; the focus goes to the new page's title
    const to = a.getAttribute('href');
    const t = $('#title');
    if (t) { if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1'); setTimeout(() => t.focus({ preventScroll: true }), 400); }
    if (location.hash === to) scrollTo(0, 0);
    return false;
  };
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-sh-sec], a.sh-nextpage'); if (!a) return;
    if (go(a)) e.preventDefault();
  });
  // Space activates the strip and «التالي» links too (Enter already does)
  document.addEventListener('keydown', (e) => {
    if (e.key !== ' ' || e.defaultPrevented) return;
    const a = e.target.closest?.('a[data-sh-sec], a.sh-nextpage'); if (!a) return;
    e.preventDefault(); a.click();
  });
}

/** One small source line per page, at its foot. */
function srcline(view, html) {
  const v = $(`#v-${view}`); if (!v) return;
  v.querySelectorAll(':scope > .srcline').forEach((x) => x.remove());
  const d = document.createElement('p'); d.className = 'srcline sh-srcline';
  d.innerHTML = `<span>المصدر:</span> ${html}`;
  v.append(d);
}
const S_940 = `<a class="more" href="${ODURL}" target="_blank" rel="noopener">بلاغات 940 وتصاريح الحفريات، ${SRC}</a>`;

// ---------------------------------------------------------------- home
/** The three cards, titled by the smart-government track's categories: a title, its real number, one line.
 *  Each number appears only here. No time-saved figure: none has been measured. Each card carries its own claim tag
 *  (`tag`): the first is real data, the second an estimate from a photo, the third a recommendation from real data. */
export function govCards(o) {
  const all = sum(o.reports_by_quarter), road = sum(o.road_by_quarter);
  const st = o.road_subtypes_2026, exc = sum(EXCAVATION.map((k) => st[k] || 0));
  return [
    { k: 'resources', tag: 'real', title: 'توجيه الموارد بالبيانات', n: fmt(all), unit: `بلاغ (${fmt(road)} طرق)`,
      t: 'أولويات الصيانة حيًا حيًا من بلاغات 940 الحقيقية، لتذهب الفرق حيث يتكرر الضرر.' },
    { k: 'triage', tag: 'analysis', title: 'تصنيف آلي، وتوجيه بقرار بشري', n: '1', unit: 'صورة جوال لكل حالة',
      t: 'صورة الجوال توثّق الحالة ويقترح الكاشف موضع الحفرة، ويحدّد المفتّش نوع الضرر والخطورة المعتمدة؛ العمق من مسح ثلاثي الأبعاد فقط.' },
    { k: 'evidence', tag: 'analysis', title: 'قرار مبني على الدليل', n: fmt(exc), unit: 'بلاغ حفريات مباشر في 2026',
      t: 'التوصية: لا يُغلق تصريح الحفر إلا بعد فحص سطح الطريق بعد الردم، مع سجل تدقيق لكل حالة.' },
  ];
}
export const GUIDE = [
  ['الأولويات', 'أين تتكرر بلاغات الطرق.', '#map', 'خريطة المخاطر', null],
  ['تسجيل الحالة', 'صوّر الحفرة لتوثيقها؛ القياس بمسح ثلاثي الأبعاد.', '#rased', 'راصد الحفر', null],
  ['المتابعة', 'اعتماد الحالة؛ التحقق من الإصلاح في المرحلة القادمة.', '#rased', 'الإغلاق في راصد', 'closeout'],
];

/** Every view answers three questions near its top (Phase 1): the municipal problem, what the system does, the result. */
export const THREE_Q = {
  overview: ['بلاغات الطرق تتكرر في الأحياء نفسها، والفرق توزَّع بلا ترتيب من البيانات.', 'يرتّب الأحياء من بلاغات 940 وينبّه مبكرًا.', 'أولويات وتوصيات فحص يعتمدها المسؤول.'],
  map: ['أين تتركز بلاغات الطرق؟', 'يرتّب الأحياء للربع القادم من بلاغات 940.', 'أي الأحياء تُفحص أولًا، بدقة مختبَرة.'],
  causes: ['لماذا تعود البلاغات في الحي نفسه؟', 'يربط البلاغات بالحفريات والمناخ.', 'سبب محتمل لكل حي مع دليله.'],
  about: ['صيانة الطرق تُدار ببلاغات متفرقة بلا ترتيب ولا قياس موثّق.', 'يرتّب الأولويات من البيانات المفتوحة ويوثّق الحالة في الميدان براصد.', 'قرار صيانة يُعرف مصدر كل رقم فيه، والإنسان يعتمد.'],
};
export function threeQHtml([p, d, r]) {
  return `<p><b>المشكلة:</b> ${p}</p><p><b>ما يفعله صاهود:</b> ${d}</p><p><b>ما تحصل عليه:</b> ${r}</p>`;
}
function threeQ() {
  const at = { overview: () => $('#hero'), map: () => null, causes: () => null, about: () => $('#v-about .pitch') };
  for (const [v, q] of Object.entries(THREE_Q)) {
    const view = $(`#v-${v}`); if (!view || view.querySelector('.sh-3q')) continue;
    const box = document.createElement('div'); box.className = 'sh-3q'; box.setAttribute('aria-label', 'الصفحة في ثلاثة أسطر'); box.innerHTML = threeQHtml(q);
    const after = at[v]();
    if (after) after.after(box); else view.prepend(box);
    drop(view.querySelector(':scope > .lede'));
  }
}

function home() {
  const hero = $('#hero'); if (!hero || !O || $('.sh-home')) return;
  // Old home content: KPI tiles, rising neighbourhoods (now on the map), municipality list (on the map).
  drop($('#heroN')); drop($('#figs')); drop($('#topAlerts')?.closest('.cols')); drop($('#pciSec'));
  drop($('#tourGo')); drop(hero.querySelector('.am-hero-l'));
  hero.classList.add('sh-hero');
  const media = document.createElement('div');
  media.className = 'sh-hero-media';
  media.innerHTML = `
    <a class="sh-thumb" href="#map"><img src="${img('../img/home-map.jpg')}" width="640" height="400" alt="لقطة من خريطة المخاطر: بلاغات الطرق لكل بلدية فوق خريطة OpenStreetMap للأحساء" loading="eager"><span>خريطة المخاطر</span></a>
    <p class="sh-cap">لقطة حقيقية: الخريطة ببلاغات 940 للربع الثاني 2026 فوق خريطة OpenStreetMap (© مساهمو OpenStreetMap، ODbL).</p>`;
  const cta = document.createElement('div');
  cta.className = 'sh-cta';
  cta.innerHTML = '<a class="btn pri" href="#map">افتح الخريطة</a><a class="btn" href="#rased">جرّب راصد</a>';
  hero.firstElementChild.append(cta);
  hero.append(media);
  done(hero);

  const box = document.createElement('div');
  box.className = 'sh-home';
  box.innerHTML = `
    <section class="sh-gov" id="shGov" aria-label="الحوكمة في ثلاثة أرقام">${govCards(O).map((c) => `
      <div class="sh-card" data-k="${c.k}" data-claim-kind="${c.tag}"><h2>${c.title}</h2><p class="sh-num"><b>${c.n}</b><span>${c.unit}</span></p><p>${c.t}</p></div>`).join('')}</section>
    <section class="sec sh-guide" aria-labelledby="shGuideH"><details class="sh-more sh-fold" id="shGuideFold"><summary><h2 id="shGuideH">كيف تستخدمه</h2></summary>
      <ol class="sh-stepper">${GUIDE.map(([t, s, href, label, sub], i) => `
        <li><span class="sh-i">${i + 1}</span><b>${t}</b><span>${s}</span><a class="more" href="${href}"${sub ? ` data-sh-sub="${sub}"` : ''}>${label}</a></li>`).join('')}</ol></details></section>`;
  hero.after(box);
  box.addEventListener('click', (e) => {
    const a = e.target.closest('[data-sh-sub]');
    if (a && window.__rasedOpenSub) { e.preventDefault(); window.__rasedOpenSub(a.dataset.shSub); }
  });
}

/**
 * «التنبيهات المبكرة» on the overview: neighbourhoods flagged by an alert rule that beat its baseline when tested on its
 * own, each with a suggested preventive action whose first step is a Rased field inspection
 * (data/real/alerts-940.json, ES-rased scripts/forecast/build_alerts.py). A signal, never a confirmed defect.
 * Each rule's precision is shown with its own rule; no single figure is applied to all alerts. Only live rules raise
 * alerts (owner, 2026-12-02): «ارتفاع فوق المعتاد» failed two backtests and is documented as rejected; «النمط المزمن»
 * is a validated signal for roads only. There is no watch list.
 */
/** The fixed limit and each rule's tested precision, said once above the alerts table (owner, 2026-12-04): the same
 *  numbers each row used to repeat (the triggers' own `precision`). */
export function alertParamsAr(doc) {
  const pct = (x) => `${Math.round(x * 100)}%`;
  const prec = (key, cls) => doc.alerts.find((a) => a.class === cls && a.triggers.some((t) => t.key === key && t.tested))
    ?.triggers.find((t) => t.key === key).precision;
  const hr = prec('hotspot', 'road'), hl = prec('hotspot', 'lighting'), cr = prec('chronic', 'road');
  // compact (the overview's word budget, owner 2026-12-04): the limit, then each rule's tested precision
  const hot = hr != null || hl != null ? `الحد ${pct(doc.rules.hotspot.min_probability)} (قاعدة دقتها في الاختبار ${[hr != null && `${pct(hr)} للطرق`, hl != null && `${pct(hl)} للإنارة`].filter(Boolean).join(' و')})` : '';
  const chr = cr != null ? `النمط المزمن: دقته ${pct(cr)}` : '';
  return [hot, chr].filter(Boolean).join('؛ ') + '.';
}
export function alertsHtml(doc, cls = 'all', linkOf = () => null, limit = 5) {
  const rows = doc.alerts.filter((a) => cls === 'all' || a.class === cls);
  const c = doc.counts, tot = (k) => (c[k] ? c[k].high + c[k].medium : 0), pct = (x) => `${Math.round(x * 100)}%`;
  const chips = [['all', 'الكل'], ['road', 'الطرق'], ['lighting', 'الإنارة']];
  const ev = (t) => (t.tested ? `<span class="sh-ev">${esc(t.ar)} <span class="sh-dim">(قاعدة دقتها ${pct(t.precision)} في الاختبار)</span></span>`
    : `<span class="sh-ev sh-untested">${esc(t.ar)} <span class="sh-dim">(نمط غير مثبت: لم يتفوق في الاختبار)</span></span>`);
  const hood = (a) => { const k = linkOf(a); return `${k != null ? `<a class="more" href="#map" data-pc-hood="${k}">${esc(a.h)}</a>` : esc(a.h)}<span class="sh-dim"> · ${esc(a.m)} · ${esc(a.class_ar)}</span>`; };
  // «لماذا» (owner, 2026-12-04): the tested triggers as short points with the same numbers, read from each trigger's own
  // text (as published by build_alerts.py); the fixed limit and each rule's precision are said once above the table
  // (alertParamsAr). A rounded 100% reads «99% فأكثر». A text in another form is shown as it is.
  const point = (t) => {
    if (!t.tested) return [ev(t)];
    const h = t.key === 'hotspot' && /^التوقع (\d+) بلاغًا يضعه ضمن أعلى 20% \(الترتيب (\d+)\)، واحتمال ذلك (\d+)% \(الحد \d+%\)$/.exec(t.ar);
    if (h) return [`التوقع ${h[1]} بلاغًا يضعه ضمن أعلى 20% (الترتيب ${h[2]})`, `احتمال ذلك ${+h[3] >= 100 ? '99% فأكثر' : `${h[3]}%`}`];
    const q = t.key === 'chronic' && /في (\d+) من (\d+) أرباع/.exec(t.ar);
    return [q ? `ضمن أعلى 20% في ${q[1]} من ${q[2]} أرباع` : esc(t.ar)];
  };
  const why = (a) => `<ul class="sh-why">${a.triggers.flatMap(point).map((x) => `<li>${x}</li>`).join('')}</ul>`;
  const row = (a) => {
    return `<tr data-level="${a.level}" data-class="${a.class}"><td><span class="sh-lv l-${a.level}">${esc(a.level_ar)}</span></td>
      <td>${hood(a)}</td>
      <td>${why(a)}</td>
      <td>${esc(a.cause.ar)} <span class="pc-conf c-${a.cause.conf}">(ثقة ${esc(a.cause.conf_ar)})</span></td>
      <td>${esc(a.action.ar)}<span class="sh-ev"><a class="more" href="#rased" data-dispatch="${esc(a.id)}">أرسل مفتشًا براصد</a></span></td></tr>`;
  };
  const RULES_AR = { probability: 'توقع ضمن الأعلى واحتمال 60% فأعلى', surge: 'ارتفاع فوق المعتاد', chronic: 'نمط مزمن' };
  const ruleRows = ['road', 'lighting'].flatMap((k) => Object.keys(RULES_AR).map((n) => {
    const r = doc.rule_backtest[k][n];
    return `<tr data-rule="${n}" data-class="${k}" data-passed="${r.passed}" data-live="${r.live}"><td>${RULES_AR[n]}</td><td>${k === 'road' ? 'الطرق' : 'الإنارة'}</td><td>${pct(r.precision)}</td><td>${pct(r.recall)}</td><td>${pct(r.baseline_precision)}</td><td>${r.live ? esc(r.status_ar) : `<b>${esc(r.status_ar)}</b>`}</td></tr>`;
  })).join('');
  return `<h2>التنبيهات المبكرة</h2>
    <p class="sub">أحياء نتوقع أن تكون الأعلى بلاغات في ${esc(doc.target_ar)}. التنبيه يعني: افحص الحي، لا أن الضرر مؤكد.</p>
    <div class="sh-tally"><div><b>${fmt(doc.total)}</b>تنبيهًا<span class="sh-dim">${fmt(tot('road'))} للطرق و${fmt(tot('lighting'))} للإنارة</span></div>
      <div><b>${fmt((c.road?.high || 0) + (c.lighting?.high || 0))}</b>بمستوى «عالٍ»<span class="sh-dim">انطبقت عليه قاعدتان أو أكثر، أو احتمال ${pct(doc.rules.high.min_probability)} فأعلى</span></div>
      <div><b>${fmt(c.road?.chronic || 0)}</b>نمط مزمن في الطرق<span class="sh-dim">ضمن الأعلى في ${doc.rules.chronic.min_quarters} أرباع من 6؛ إشارة مثبتة للطرق وحدها</span></div></div>
    <div class="sh-cls" role="group" aria-label="فئة الأصول">${chips.map(([k, ar]) => `<button type="button" class="chip" aria-pressed="${k === cls}" data-alert-class="${k}">${ar}</button>`).join('')}</div>
    <p class="sh-dim" id="shAlertParams">${alertParamsAr(doc)}</p>
    <div class="tw"><table id="shAlertTable"><thead><tr><th>المستوى</th><th>الحي</th><th>لماذا</th><th>السبب المحتمل</th><th>الإجراء الوقائي المقترح</th></tr></thead><tbody>${rows.slice(0, limit).map(row).join('')}</tbody></table></div>
    <details class="sh-more" id="shAlertMore"><summary>${rows.length > limit ? `بقية التنبيهات (${fmt(rows.length - limit)}) ` : ''}ودقة كل قاعدة في الاختبار</summary>
    ${rows.length > limit ? `<div class="tw"><table id="shAlertRest"><tbody>${rows.slice(limit).map(row).join('')}</tbody></table></div>` : ''}
    <p class="sh-dim sh-issue" id="shAlertIssue">${esc(doc.issue_ar)}</p>
    <p class="sh-dim">لكل قاعدة دقتها، ولا تنطبق نسبة واحدة على كل التنبيهات.</p>
    <h3 class="am-h3">دقة كل قاعدة في الاختبار</h3>
    <p class="sh-dim">${esc(doc.tested_ar)} الدقة: نسبة الأحياء التي رفعتها القاعدة وكانت فعلًا ضمن أعلى 20% في الربع التالي. الاسترجاع: نسبة الأحياء الأعلى التي التقطتها.</p>
    <div class="tw"><table id="shRuleTable"><thead><tr><th>القاعدة</th><th>الفئة</th><th>الدقة</th><th>الاسترجاع</th><th>دقة خط المقارنة</th><th>الحكم</th></tr></thead><tbody>${ruleRows}</tbody></table></div>
    <p class="sh-dim">${esc(doc.rule_backtest.road.chronic.untested_ar)}</p>
    <p class="sh-dim" id="shRejected">${esc(doc.rejected.surge.ar)}</p>
    <p class="sh-dim" id="shNotValidated">${esc(doc.not_validated.lighting.chronic.ar)}</p>
    <p class="sh-dim" id="shAlertRule">حدود القواعد الحيّة: توقع ضمن أعلى 20% واحتمال ${pct(doc.rules.hotspot.min_probability)} فأعلى (الطرق والإنارة)؛ أو ضمن أعلى 20% في ${doc.rules.chronic.min_quarters} أرباع من 6 (الطرق وحدها). السبب المحتمل يختار الإجراء فقط ولا يرفع تنبيهًا. ${esc(doc.rules.note_ar)}</p>
    <p class="sh-dim">${esc(doc.no_alerts_ar.sidewalk)}</p></details>`;
}

/**
 * «لوحة المسؤول» on the overview: what is expected next quarter, the proactive recommendations (alerts grouped by
 * municipality and action, with a suggested split of inspection rounds), and the performance indicators computed today
 * at municipality level (data/real/indicators-940.json, ES-rased scripts/central/build_indicators.py). The contractor
 * level and the verification pass rate say plainly what they wait for. Also the before/after baseline and its method.
 */
export function dashboardHtml(al, ind, fc, cls = 'roads') {
  const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`), v = (x) => (x == null ? '—' : fmt(x));
  const c = ind.classes[cls], light = fc.classes.lighting;
  const high = (al.counts.road?.high || 0) + (al.counts.lighting?.high || 0);
  const chips = Object.entries(ind.classes).map(([k, x]) => `<button type="button" class="chip" aria-pressed="${k === cls}" data-ind-class="${k}">${esc(x.class_ar)}</button>`).join('');
  // reader path (owner, 2026-12-05): visible = the title and the existing ranking-accuracy line; everything else is in
  // one fold «لوحة المسؤول: التوصيات وجولات الفحص والمؤشرات», unchanged (its own nested fold included)
  return `<h2>لوحة المسؤول</h2>
    <div class="sh-tally" id="shDashKpi">
      <div><b>${pct(fc.backtest.published.precision_at_k)}</b>من الأحياء التي رتّبها صاهود ضمن أعلى 20% كانت فعلًا الأعلى بلاغات<span class="sh-dim">الطرق، في الاختبار؛ تطابق الترتيب ${fc.backtest.published.spearman.toFixed(2)}، بين ${fmt(fc.hoods)} حيًا</span></div></div>
    <details class="sh-more sh-fold" id="shDashFold"><summary>لوحة المسؤول: التوصيات وجولات الفحص والمؤشرات</summary>
    <p class="sub">أي الأحياء أولى في ${esc(fc.target_ar)}، وأين تذهب الفرق أولًا. التوصيات اقتراح يعتمده المسؤول.</p>
    <div class="sh-tally" id="shDashKpiMore">
      <div><b>${pct(light.backtest.published.precision_at_k)}</b>دقة ترتيب أولوية الإنارة<span class="sh-dim">تطابق الترتيب ${light.backtest.published.spearman.toFixed(2)}، بين ${fmt(light.hoods)} حيًا. يرتّب الأحياء، ولا يتوقع عدد البلاغات بدقة (خطأ العدد نحو ${pct(fc.backtest.published.wape)} للطرق و${pct(light.backtest.published.wape)} للإنارة)</span></div>
      <div><b>${fmt(high)}</b>تنبيهًا بمستوى «عالٍ»<span class="sh-dim">من ${fmt(al.total)} تنبيهًا مبكرًا</span></div>
      <div><b>${v(ind.classes.roads.closure.median_days)}</b>أيام وسيط إغلاق بلاغ الطرق اليوم<span class="sh-dim">و${v(ind.classes.lighting.closure.median_days)} لبلاغ الإنارة (خط الأساس)</span></div></div>
    <h3 class="am-h3">التوصيات الاستباقية</h3>
    <div class="tw"><table id="shRecs"><thead><tr><th>البلدية</th><th>الفئة</th><th>الإجراء المقترح</th><th>أحياء</th><th>منها عالٍ</th><th>أمثلة</th></tr></thead><tbody>${al.recommendations.slice(0, 8).map((r) =>
      `<tr><td>${esc(r.m)}</td><td>${esc(r.class_ar)}</td><td>${esc(r.action)}<span class="sh-ev">السبب المحتمل الغالب: ${esc(r.cause_ar)}</span></td><td class="sh-n">${fmt(r.alerts)}</td><td class="sh-n">${fmt(r.high)}</td><td>${r.hoods.map(esc).join('، ')}${r.hoods_more ? ` و${fmt(r.hoods_more)} أخرى` : ''}</td></tr>`).join('')}</tbody></table></div>
    <details class="sh-more" id="shDashMore"><summary>التفاصيل: توزيع جولات الفحص، مؤشرات الأداء، التكرار بعد الإغلاق، أعمال المعالجة، قياس الأثر</summary>
    <p class="sh-dim sh-issue" id="shDashIssue">${esc(fc.issue_ar)}</p>
    <h3 class="am-h3">توزيع جولات الفحص المقترح</h3>
    <div class="tw"><table id="shAlloc"><thead><tr><th>البلدية</th><th>تنبيهات عالية</th><th>تنبيهات متوسطة</th><th>طرق</th><th>إنارة</th><th>الحصة المقترحة</th></tr></thead><tbody>${al.allocation.rows.map((r) =>
      `<tr><td>${esc(r.m)}</td><td class="sh-n">${fmt(r.high)}</td><td class="sh-n">${fmt(r.medium)}</td><td class="sh-n">${fmt(r.road)}</td><td class="sh-n">${fmt(r.lighting)}</td><td class="sh-n">${pct(r.share)}</td></tr>`).join('')}</tbody></table></div>
    <p class="sh-dim">${esc(al.allocation.rule_ar)}</p>
    <h3 class="am-h3">مؤشرات الأداء</h3>
    <p class="sh-dim">${esc(ind.level_ar)}. ${esc(ind.period.excluded_ar)}</p>
    <div class="sh-cls" role="group" aria-label="فئة الأصول">${chips}</div>
    <div class="tw"><table id="shInd"><thead><tr><th>البلدية</th><th>بلاغات</th><th>وسيط مدة الإغلاق (يوم)</th><th>90% خلال (يوم)</th><th>أُغلق خلال 7 أيام</th><th>وسيط أيام العودة</th></tr></thead><tbody>
      ${Object.entries(c.by_municipality).map(([m, x]) => `<tr><td>${esc(m)}</td><td class="sh-n">${fmt(x.reports)}</td><td class="sh-n">${v(x.closure.median_days)}</td><td class="sh-n">${v(x.closure.p90_days)}</td><td class="sh-n">${pct(x.closure.within_7_days)}</td><td class="sh-n">${v(x.repeat.median_days_to_next)}</td></tr>`).join('')}
      <tr class="on"><td>الأحساء كلها</td><td class="sh-n">${fmt(c.reports)}</td><td class="sh-n">${v(c.closure.median_days)}</td><td class="sh-n">${v(c.closure.p90_days)}</td><td class="sh-n">${pct(c.closure.within_7_days)}</td><td class="sh-n">${v(c.repeat.median_days_to_next)}</td></tr></tbody></table></div>
    <p class="sh-dim" id="shIndCaveat">${esc(ind.repeat_caveat_ar)}</p>
    <div class="tw"><table id="shIndWait"><tbody>
      <tr><td><b style="font-weight:500">نسبة اجتياز التحقق (راصد)</b></td><td>${ind.verification.pass_rate == null ? esc(ind.verification.status_ar) : `${pct(ind.verification.pass_rate)} من ${fmt(ind.verification.decided)} حالة`}</td></tr>
      <tr><td><b style="font-weight:500">المؤشرات الأربعة لكل مقاول</b></td><td>${esc(ind.contractor_level.status_ar)}</td></tr></tbody></table></div>
    ${recurHtml(ind.recurrence_after_closure)}
    ${treatmentHtml(ind.treatment_city)}
    <details class="sh-more" id="shImpact"><summary>قياس الأثر قبل وبعد: خط الأساس والطريقة</summary>
      <p class="sh-dim">خط الأساس اليوم من بيانات الأمانة المنشورة، قبل أي تطبيق: وسيط إغلاق بلاغ الطرق ${v(ind.classes.roads.closure.median_days)} أيام و90% خلال ${v(ind.classes.roads.closure.p90_days)} يومًا. لا يُدَّعى تحسّن: لم يُقَس شيء بعد التطبيق.</p>
      <ol class="sh-plain">
        <li>يُختار حي التجربة مع الأمانة من التنبيهات المبكرة، ويثبَّت قبل البدء.</li>
        <li>تُحدَّد قبل البدء ثلاثة إلى خمسة أحياء مقارنة من البلدية نفسها، سلسلة بلاغاتها أقرب ما يكون لحي التجربة، وتبقى على الإجراء المعتاد.</li>
        <li>في حي التجربة يمر كل إصلاح بحلقة التحقق في راصد (صورة قبل، أمر عمل، صورة بعد، قرار المهندس) ربعًا كاملًا على الأقل.</li>
        <li>بعد نشر الربع التالي تُعاد المؤشرات نفسها بالسكربت نفسه للمجموعتين: مدة الإغلاق، التكرار بعد الإغلاق، أيام العودة، وعدد البلاغات مقابل نطاق التوقع المنشور مسبقًا.</li>
        <li>الحكم بفرق الفروق: (التجربة بعد − قبل) − (المقارنة بعد − قبل)، لأن المطر والنمو العام يحركان المجموعتين معًا.</li>
        <li>ربع واحد في حي واحد عيّنة صغيرة: تُنشر الأرقام بأعدادها، ولا تُعمَّم وفورات منها.</li>
      </ol></details></details></details>`;
}

/** «توقيت الصيانة الوقائية» inside «لوحة المسؤول»: one closed fold; its module and data load only when opened
    (rased/js/timing-view.js: the preventive list or its disabled state, the agreement rate, an empty break-even
    template; no riyal and no inspector task from the falsified Cox model, board review C13). */
let TIMING_FOLD = null;
export function timingFold() {
  if (TIMING_FOLD) return TIMING_FOLD;
  const d = document.createElement('details');
  d.className = 'sh-more sh-fold'; d.id = 'shTimingFold';
  d.innerHTML = '<summary>توقيت الصيانة الوقائية: متى تُصلَح الطريق قبل عودة الضرر</summary><div id="shTimingHost"><p class="sh-dim">جارٍ التحميل…</p></div>';
  d.addEventListener('toggle', () => {
    if (!d.open || d.dataset.loaded) return;
    d.dataset.loaded = '1';
    import('./timing-view.js').then(async (TV) => { await TV.load(); d.querySelector('#shTimingHost').replaceChildren(TV.adminBlock()); })
      .catch(() => { d.querySelector('#shTimingHost').innerHTML = '<p class="sh-dim">لا تتوفر بيانات بعد: تعذّر تحميل ملف التوقيت.</p>'; delete d.dataset.loaded; });
  });
  TIMING_FOLD = d;
  return d;
}

/** «مؤشر تكرار البلاغ بعد الإغلاق» against each neighbourhood's own base rate (indicators-940.json); never repair verification. */
export function recurHtml(rc) {
  if (!rc) return '';
  const pct = (x) => (x == null ? '—' : `${Math.round(x * 100)}%`);
  const rows = Object.values(rc.classes).flatMap((c) => Object.entries(c.windows).map(([w, x]) =>
    `<tr><td>${esc(c.class_ar)}</td><td class="sh-n">${w} يومًا</td><td class="sh-n">${fmt(x.closures)}</td><td class="sh-n">${pct(x.after_closure)}</td><td class="sh-n">${pct(x.base_rate)}</td><td class="sh-n">${x.ratio}</td></tr>`)).join('');
  return `<h3 class="am-h3" id="shRecurH">${esc(rc.name_ar)}</h3>
    <p class="sh-dim">${esc(rc.definition_ar)}</p>
    <div class="tw"><table id="shRecur"><thead><tr><th>الفئة</th><th>المدة</th><th>إغلاقات</th><th>تلاها بلاغ</th><th>المعدل الأساسي للحي</th><th>النسبة</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sh-verdict" id="shRecurVerdict">${esc(rc.verdict_ar)}</p>
    <p class="sh-dim">${esc(rc.policy_ar)} ${esc(rc.limit_ar)}</p>`;
}

/** City-level treatment works beside the city's 940 reports (indicators-940.json `treatment_city`): descriptive only. */
export function treatmentHtml(tr) {
  if (!tr) return '';
  const f = (v) => (v == null ? '—' : fmt(Math.round(v)));
  const g = (a, k, x) => (a[k] || {})[x];
  const rows = Object.entries(tr.months).map(([m, a]) => `<tr><td>${esc(m)}</td><td class="sh-n">${f(g(a, 'pothole_repair', 'value'))}</td><td class="sh-n">${f(g(a, 'pothole_repair', 'reports'))}</td>`
    + `<td class="sh-n">${f(g(a, 'sidewalk_repair', 'value'))}</td><td class="sh-n">${f(g(a, 'sidewalk_repair', 'reports'))}</td><td class="sh-n">${f(g(a, 'pole_repair', 'value'))}</td><td class="sh-n">${f(g(a, 'pole_repair', 'reports'))}</td></tr>`).join('');
  return `<details class="sh-more" id="shTreatment"><summary>${esc(tr.name_ar)}: الإصلاح المنفّذ شهريًا بجانب بلاغات 940</summary>
    <p class="sh-dim">${esc(tr.limit_ar)} ${esc(tr.gaps_ar)}</p>
    <div class="tw"><table><thead><tr><th>الشهر</th><th>حفر الشوارع (م²)</th><th>بلاغات الطرق</th><th>الأرصفة (م طولي)</th><th>بلاغات الأرصفة</th><th>أعمدة الإنارة</th><th>بلاغات الإنارة</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sh-dim">${esc(tr.note_ar)} المصدر: ${esc(tr.source.publisher)}، «${esc(tr.source.name_ar)}».</p></details>`;
}

// ---------------------------------------------------------------- overview: the one quarterly chart
function overview() {
  if (!O) return;
  const road = O.road_by_quarter, m = Math.max(...road);
  const arc = $('#arc1');
  arc.innerHTML = `<div class="sh-qchart" role="img" aria-label="بلاغات الطرق والأرصفة حسب الربع">${road.map((n, i) =>
    `<div class="sh-q${i === LF ? ' on' : ''}${Q[i] === O.partial ? ' partial' : ''}"><b>${fmt(n)}</b><i style="--h:${Math.max(4, (n / m) * 100)}%"></i><span>${QA[i].replace(' (ناقص)', '')}</span></div>`).join('')}</div>
    <div class="sh-sr"><table><caption>بلاغات الطرق والأرصفة حسب الربع</caption><tbody>${road.map((n, i) => `<tr><th scope="row">${QA[i]}</th><td>${fmt(n)}</td></tr>`).join('')}</tbody></table></div>`;
  done(arc);
  const leg = arc.parentElement.querySelector('.legend');
  if (leg) leg.innerHTML = `<span><i class="sh-k"></i>ربع منشور</span><span><i class="sh-k on"></i>آخر ربع منشور</span>${O.partial ? '<span><i class="sh-k partial"></i>منشور ناقصًا</span>' : ''}`;
  // reader path (owner, 2026-12-05): the quarterly chart folds under its own title, at the end of the page
  const chartSec = arc.closest('.sec');
  if (chartSec && !chartSec.querySelector(':scope > .sh-fold')) {
    chartSec.id = 'shQSec';
    fold([...chartSec.children], chartSec.querySelector('.head-row h2') || 'بلاغات الطرق والأرصفة حسب الربع', { id: 'shQChart' });
  }
  // early alerts: one section on the overview, filled when its JSON arrives; removed if it cannot load.
  // Order (owner, 2026-12-05): hero → «المشكلة» → the three cards → alerts → manager's board → quarterly chart
  const v = $('#v-overview');
  if (v && !$('#shAlerts')) {
    const sec = document.createElement('div'); sec.className = 'sec sh-about'; sec.id = 'shAlerts';
    sec.innerHTML = '<p class="sub">جارٍ تحميل التنبيهات…</p>';
    ($('.sh-home') || chartSec || v.lastElementChild).after(sec);
    let doc = null, cls = 'all';
    const paint = () => { sec.innerHTML = alertsHtml(doc, cls, (a) => a.k); };
    // the manager's dashboard below the alerts: needs the alerts, the indicators and the forecast; removed if any cannot load
    const dash = document.createElement('div'); dash.className = 'sec sh-about'; dash.id = 'shDashboard';
    dash.innerHTML = '<p class="sub">جارٍ تحميل لوحة المسؤول…</p>';
    sec.after(dash);
    if (chartSec) dash.after(chartSec);
    let ind = null, fcd = null, icls = 'roads';
    const paintDash = () => {
      if (!(doc && ind && fcd)) return;
      // a class switch repaints the board: its open folds stay open and the focus stays on the chosen chip
      const opened = [...dash.querySelectorAll('details[id]')].filter((d) => d.open).map((d) => d.id);
      dash.innerHTML = dashboardHtml(doc, ind, fcd, icls);
      for (const id of opened) { const d = dash.querySelector(`#${id}`); if (d) d.open = true; }
      dash.append(timingFold());   // the same node across repaints: its inputs and open state are kept
    };
    Promise.all([loadJSON(new URL('../../data/real/indicators-940.json', import.meta.url).href), loadJSON(new URL('../../data/real/forecast-940.json', import.meta.url).href)])
      .then(([a, b]) => { ind = a; fcd = b; paintDash(); }).catch(() => drop(dash));
    dash.addEventListener('click', (e) => {
      const c = e.target.closest('[data-ind-class]'); if (!c) return;
      icls = c.dataset.indClass; paintDash(); dash.querySelector(`[data-ind-class="${icls}"]`)?.focus();
    });
    loadJSON(new URL('../../data/real/alerts-940.json', import.meta.url).href).then((d) => { doc = d; paint(); paintDash(); }).catch(() => { drop(sec); drop(dash); });
    sec.addEventListener('click', (e) => {
      const c = e.target.closest('[data-alert-class]'); if (c) { cls = c.dataset.alertClass; paint(); return; }
      const d = e.target.closest('[data-dispatch]');
      if (d && doc) {   // the alert sends an inspector: Rased opens with the neighbourhood as its task (js/dispatch.js)
        const a = doc.alerts.find((x) => x.id === d.dataset.dispatch);
        try { sessionStorage.setItem('sahood.dispatch.v1', JSON.stringify({ id: a.id, class: a.class, class_ar: a.class_ar, m: a.m, h: a.h, k: a.k ?? null, level_ar: a.level_ar, action_ar: a.action.ar, cause_ar: a.cause.ar, at: new Date().toISOString() })); } catch { /* storage unavailable */ }
        return;
      }
      const h = e.target.closest('[data-pc-hood]'); if (!h) return;
      const k = Number(h.dataset.pcHood), open = () => window.__twinMap?.openHood(k);
      if (window.__twinMap) setTimeout(open, 400); else addEventListener('twinmap:ready', () => setTimeout(open, 400), { once: true });
    });
  }
  srcline('overview', S_940);
}

// ---------------------------------------------------------------- risk map
function purgeMap() {
  const LMap = typeof LM !== 'undefined' ? LM : null; // eslint-disable-line no-undef
  if (LMap && window.L) {
    const kill = [];
    LMap.eachLayer((l) => {
      if (l instanceof L.Polyline && !String(l.options.pane || '').startsWith('twin')) kill.push(l); // simulated risk lines
      if (l instanceof L.Canvas && !String(l.options.pane || '').startsWith('twin')) kill.push(l);
    });
    kill.forEach((l) => LMap.removeLayer(l));
    try { if (typeof LLow !== 'undefined' && LLow) { LLow.clearLayers(); LMap.removeLayer(LLow); LLow = null; } } catch { /* not defined */ } // eslint-disable-line no-undef, no-global-assign
    try { if (typeof LG !== 'undefined' && LG) LG.clearLayers(); } catch { /* not defined */ } // eslint-disable-line no-undef
  }
  drop($('#mapChips'));
  drop($('.am-real'));
  const leg = $('#mapNote')?.parentElement;
  if (leg) { [...leg.children].forEach((c) => { if (c.id !== 'mapNote') c.remove(); }); }
  // The map's one source line is the twin's (js/twin-map.js); this note only points at the legend.
  if ($('#mapNote')) $('#mapNote').textContent = 'المفتاح والمصدر في لوحة «سجل الطرق».';
}

/** Rising neighbourhoods: last complete quarter against the mean of the quarters before it (real 940 data). */
export function risingRows(o) {
  return o.hoods_rising.map((h) => ({ hood: h.h, muni: h.m, last: h.last, mean: h.mean, up: h.last - h.mean, osm: h.osm || null }));
}

/**
 * Next-quarter forecast on the risk map's side panel: the top neighbourhoods, then «ما دقة التوقع؟» with the real
 * backtest numbers (data/real/forecast-940.json, made by ES-rased scripts/forecast/build_forecast.py from the original
 * 940 files). The verdict is stated as tested: which method is published and whether machine learning beat it.
 */
export const VERDICT_AR = 'اختبرنا نماذج تعلّم آلة متعددة على أرباع لم تدخل التدريب، ونُشر الأدق، وهو المتوسط التاريخي. النماذج الأعقد تحتاج سجلات صيانة أكثر لتتفوق.';
export const FC_CLASSES = [['road', 'الطرق'], ['lighting', 'الإنارة'], ['sidewalk', 'الأرصفة']];
const fcDoc = (all, cls) => (!all ? null : cls === 'road' ? all : all.classes?.[cls] ?? null);
const fcChips = (all, cls) => `<div class="sh-cls" role="group" aria-label="فئة الأصول">${FC_CLASSES.filter(([k]) => fcDoc(all, k)).map(([k, ar]) =>
  `<button type="button" class="chip" aria-pressed="${k === cls}" data-fc-class="${k}">${ar}</button>`).join('')}</div>`;

/** Sidewalks: nine months of data. What was observed, the two baseline tests as they are, and the honest verdict. */
function sidewalkHtml(all, fc, linkOf) {
  const b = fc.backtest, m = b.published, pct = (x) => `${Math.round(x * 100)}%`;
  return `<div class="sh-fc" id="shForecast" data-class="sidewalk"><h4>بلاغات الأرصفة: ما رُصد، ولماذا لا يُعتمد ترتيبها بعد</h4>${fcChips(all, 'sidewalk')}
    <p class="sh-warn" id="shFcVerdict">${esc(fc.verdict_ar)}</p>
    <div class="tw"><table><thead><tr><th>الحي</th>${fc.quarters_ar.map((q) => `<th>${esc(q)}</th>`).join('')}<th>المتوسط</th></tr></thead><tbody>${fc.hoods_list.slice(0, 10).map((h) => {
      const k = linkOf(h);
      return `<tr><td>${k != null ? `<button type="button" class="sh-link" data-hood="${k}">${esc(h.h)}</button>` : esc(h.h)}<span class="sh-dim"> · ${esc(h.m)}</span></td>${h.q.map((x) => `<td class="sh-n">${fmt(x)}</td>`).join('')}<td class="sh-n">${h.pred}</td></tr>`;
    }).join('')}</tbody></table></div>
    <div class="sh-fcq" id="shFcQuality"><h4>ما دقة الترتيب؟</h4>
      <p class="sh-dim">${fmt(fc.reports_2026)} بلاغ أرصفة في ${fmt(fc.hoods_with_reports)} حيًا خلال ${fc.months_available} أشهر. الاختبار الممكن: «${esc(b.method_tested_ar)}» على ${b.quarters_ar.map((q, i) => `${q} (${fmt(b.hoods[i])} حيًا، ${fmt(b.reports_in_test_quarter[i])} بلاغًا)`).join(' و')}.</p>
      <p class="sh-dim" id="shFcScale">حجم الخطأ: متوسط البلاغات الفعلية ${m.mean_actual.toFixed(2)} للحي في الربع، والخطأ النسبي (WAPE) ${pct(m.wape)}: الخطأ أكبر من حجم البلاغات نفسها.</p>
      <div class="sh-fckv"><div><b>${m.mae.toFixed(2)}</b>متوسط الخطأ (توقُّع صفر للجميع يعطي ${m.mae_of_predicting_zero.toFixed(2)})</div><div><b>${m.spearman.toFixed(2)}</b>تطابق الترتيب (سبيرمان)</div><div><b>${pct(m.precision_at_k)}</b>دقة أعلى 20%</div></div>
      <p class="sh-verdict">هذه الأرقام ضعيفة: الربع السابق لا يدل على مواضع بلاغات الأرصفة في الربع التالي. لا نموذج مدرَّب، ولا فئات خطورة، ولا نطاق.</p>
      <ul class="sh-plain sh-dim">${fc.limits_ar.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="sh-dim">بيانات غير متوفرة: ${fc.missing_ar.map(esc).join('، ')}.</p>
    </div></div>`;
}

export function forecastHtml(all, linkOf = () => null, cls = 'road', impact = IMPACT, why = WHY) {
  const fc = fcDoc(all, cls) || fcDoc(all, 'road');
  if (!fc) return `<div class="sh-fc" id="shForecast"><h4>توقع الربع التالي</h4><p class="sh-dim">لا تتوفر بيانات بعد.</p></div>`;
  if (fc.class === 'sidewalk') return sidewalkHtml(all, fc, linkOf);
  const b = fc.backtest, p = b.published, pct = (x) => `${Math.round(x * 100)}%`;
  const top = fc.hoods_list.slice(0, 10);
  // The owner's wording (2026-12-01): several learned models were tested on quarters outside training and the most
  // accurate method is published. Nothing here says that artificial intelligence does the forecasting.
  const verdict = fc.model_beats_baseline
    ? `اختبرنا نماذج تعلّم آلة متعددة على أرباع لم تدخل التدريب، ونُشر الأدق، وهو «${esc(fc.method_ar)}».`
    : VERDICT_AR;
  const vl = b.vs_last, dc = all.date_check;
  const cov = b.interval_coverage.map((c) => pct(c.coverage)).join(' و');
  // The interval is named by its measured coverage on the latest fold (build_forecast.interval_note): «نطاق 80%» only when it
  // covered 75–85%, else «نطاق تقديري»; the measured coverage is always beside it.
  const iv = fc.interval || {};
  const road = fc.class === 'road';
  // Coverage on the same backtest folds (data/real/impact-coverage-940.json, ES-rased scripts/forecast/impact_coverage.py):
  // one descriptive sentence, the forecast beside «the last quarter alone»; nothing when the file did not load.
  const impactAr = impact?.classes?.[fc.class]?.headline_ar || '';
  // Evidence rebuild R3 (owner-approved rows 8–9, 2026-12-19): Spearman skill against «the last quarter alone» with its 95% interval.
  const sk = impact?.classes?.[fc.class]?.skill, rhoLast = sk ? sk.rho_last : vl.last.spearman;
  return `<div class="sh-fc" id="shForecast" data-class="${fc.class}"><h4>ترتيب أولوية الأحياء: بلاغات ${esc(fc.class_ar)} في ${esc(fc.target_ar)}</h4>${fcChips(all, fc.class)}
    <p class="sh-dim" id="shFcPeriod">${why?.current ? `مجمَّد في ${esc(why.current.frozen_ar)} من بيانات حتى ${esc(why.current.cutoff_ar)}. ` : ''}يساعد على ترتيب جولات التفتيش.</p>
    <div class="tw"><table><thead><tr><th>الحي</th><th>الدرجة</th><th>العدد المتوقَّع (يحدد الترتيب)</th><th>${esc(iv.short_ar || 'نطاق تقديري')}</th>${why ? '<th>مقابل الترتيب السابق</th>' : ''}</tr></thead><tbody>${top.map((h) => {
      const k = linkOf(h), mv = why?.classes?.[fc.class]?.rows?.[`${h.m}|${h.h}`];
      return `<tr><td><i class="sh-tier t-${h.tier}"></i>${k != null ? `<button type="button" class="sh-link" data-hood="${k}">${esc(h.h)}</button>` : esc(h.h)}<span class="sh-dim"> · ${esc(h.m)}</span></td><td class="sh-n">${h.score}</td><td class="sh-n">${fmt(h.pred)}</td><td class="sh-n">${h.lo != null ? `<bdi dir="ltr">${fmt(h.lo)}–${fmt(h.hi)}</bdi>` : '—'}</td>${why ? `<td>${mv ? rankMoveAr(mv.rank, mv.prev_rank) : '—'}</td>` : ''}</tr>`;
    }).join('')}</tbody></table></div>
    <div class="sh-fcq" id="shFcQuality"><h4>ما دقة الترتيب؟</h4>
      <div class="sh-fckv"><div><b>${p.spearman.toFixed(2)}</b>سبيرمان<span class="sh-dim" id="shFcRhoLast">الربع السابق ${rhoLast.toFixed(2)}</span></div><div><b>${pct(p.precision_at_k)}</b>من أعلى 20% ترتيبًا كانت فعلًا في أعلى 20%</div><div><b>${pct(p.wape)}</b>خطأ العدد (WAPE)</div></div>
      <p class="sh-verdict">${verdict}</p>
      ${impactAr ? `<p class="sh-dim" id="shFcCoverage">${esc(impactAr)}</p>` : ''}
      <details class="sh-more" id="shFcMore"><summary>التفاصيل: طريقة الترتيب والاختبار، المقارنة كاملة، الحدود</summary>
      <p class="sh-dim" id="shFcPurpose">${esc(all.purpose_ar || '')}</p>
      <p class="sh-dim sh-issue">${esc(fc.issue_ar || all.issue_ar || '')}</p>
      ${all.ledger_ar ? `<p class="sh-dim" id="shFcLedger">${esc(all.ledger_ar)}</p>` : ''}
      ${all.q3_status_ar ? `<p class="sh-dim" id="shFcQ3">${esc(all.q3_status_ar)}</p>` : ''}
      <p class="sh-dim">${road ? 'درجة أولوية الطريق' : 'درجة الأولوية'}: ترتيب ${fmt(fc.hoods)} حيًا حسب بلاغات ${esc(fc.class_ar)} المتوقعة، ${esc(fc.origin_ar)}. ${road ? 'ليست مؤشر حالة الرصف (PCI).' : 'ليست قياسًا لحالة الأعمدة.'} لوّن الخريطة بها من «تلوين الطرق حسب».</p>
      ${iv.label_ar ? `<p class="sh-dim" id="shFcInterval" data-calibrated="${iv.calibrated ? 1 : 0}">${esc(iv.label_ar)}</p>` : ''}
      <p class="sh-dim">اختبار زمني على ${b.quarters_ar.join('، ')}: يتدرّب على ما قبل الربع فقط ثم يُقاس على ربع لم يره (${b.hoods.join('، ')} حيًا).</p>
      <p class="sh-dim" id="shFcScale">${esc(b.wape_note_ar)}</p>
      <p class="sh-dim" id="shFcVsLast">مقابل أبسط خط أساس ممكن («الربع السابق فقط»: خطأ ${vl.last.mae.toFixed(2)}، خطأ نسبي ${pct(vl.last.wape)}، سبيرمان ${vl.last.spearman.toFixed(2)}، دقة أعلى 20% ${pct(vl.last.precision_at_k)}): المتوسط التاريخي يخفض خطأ العدد ${vl.mae_cut_pct.toFixed(0)}% ويرفع تطابق الترتيب ${vl.spearman_gain.toFixed(2)} ودقة أعلى 20% ${vl.precision_gain_points.toFixed(1)} نقطة. ${sk ? esc(sk.skill_ar) : 'أما نسبة البلاغات في أعلى 20% من الأحياء فالفرق صغير (السطر أعلاه)، فلا يُقال إن التوقع يتفوق على الربع السابق.'} جرّبنا تصاريح الحفريات ولم تتفوق بوضوح (اختبار مسجّل مسبقًا، 4 ديسمبر 2026).</p>
        <div class="tw"><table><thead><tr><th>الطريقة</th><th>الخطأ</th><th>الخطأ النسبي</th><th>سبيرمان</th><th>دقة أعلى 20%</th><th>استرجاع</th><th>PR-AUC</th></tr></thead><tbody>${Object.entries(b.models).map(([k, m]) =>
          `<tr${k === fc.method ? ' class="on"' : ''}><td>${esc(m.name_ar)}</td><td class="sh-n">${m.mae.toFixed(2)}</td><td class="sh-n">${pct(m.wape)}</td><td class="sh-n">${m.spearman.toFixed(3)}</td><td class="sh-n">${pct(m.precision_at_k)}</td><td class="sh-n">${pct(m.recall_at_k)}</td><td class="sh-n">${m.pr_auc.toFixed(2)}</td></tr>`).join('')}</tbody></table></div>
        <p class="sh-dim">أعلى 20% من الأحياء توقعًا جمعت ${pct(p.share_of_reports_in_top_k)} من البلاغات الفعلية. احتمال «ضمن أعلى 20%»: مقياس براير ${b.prob.brier.toFixed(3)} مقابل ${b.prob.brier_climatology.toFixed(3)} لنسبة ثابتة بلا معرفة (الأقل أفضل). النطاق (هدفه 80%) احتوى القيمة الفعلية في ${cov} من الأحياء عند اختباره على ${b.interval_coverage.length} أرباع لاحقة.</p>
        <div class="tw"><table><caption class="sh-dim">المعايرة: الاحتمال المتوقَّع مقابل ما حدث</caption><thead><tr><th>الاحتمال</th><th>أحياء</th><th>حدث فعلًا</th></tr></thead><tbody>${b.prob.reliability.map((r) =>
          `<tr><td>${r.bin}</td><td class="sh-n">${fmt(r.n)}</td><td class="sh-n">${r.observed == null ? '—' : pct(r.observed)}</td></tr>`).join('')}</tbody></table></div>
        <div class="tw"><table><caption class="sh-dim">حسب البلدية (الطريقة المنشورة)</caption><thead><tr><th>البلدية</th><th>أحياء</th><th>الخطأ</th><th>سبيرمان</th></tr></thead><tbody>${Object.entries(b.by_municipality).map(([m, v]) =>
          `<tr><td>${esc(m)}</td><td class="sh-n">${fmt(v.hoods)}</td><td class="sh-n">${v.mae.toFixed(1)}</td><td class="sh-n">${v.spearman.toFixed(2)}</td></tr>`).join('')}</tbody></table></div>
        ${dc ? `<p class="sh-dim" id="shFcDates">التحقق من تواريخ الإنشاء في الملفات السبعة: ${esc(dc.method_ar)} في ملفات الأرباع الثلاثة الأولى من 2025: ${fmt(dc.ambiguous_2025_q1_q3)} تاريخًا ملتبسًا من ${fmt(dc.rows_2025_q1_q3)} (${(dc.ambiguous_share_2025_q1_q3 * 100).toFixed(1)}%، والمتوقع من التقويم ${(dc.expected_ambiguous_share * 100).toFixed(1)}%). ${esc(dc.ambiguous_ar)} ${esc(dc.contrast_ar)}</p>` : ''}
      <ul class="sh-plain sh-dim">${fc.limits_ar.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="sh-dim">بيانات غير متوفرة للتوقع: ${fc.missing_ar.map(esc).join('، ')}.</p>
      </details>
    </div></div>`;
}

/**
 * «خطر بعد المطر» on the risk map's side panel (owner, 2026-12-14): the post-rain model that passed register v2 (target b),
 * from data/real/forecast-v2-940.json (ES-rased scripts/forecast2/publish_site.py). Visible: ONE summary line (the top row,
 * its uplift and range, read from the file); behind one toggle: the top 5 by rain uplift with range and one plain reason,
 * the overlap note, the limits line, the next-quarter (target a) result line, and under «التفاصيل والحدود» the
 * probabilities, the three reasons, the test, every limit, the method and the 940 licence line (B-04 conditions).
 * Nothing when the file did not load.
 */
// one decimal at the ends (never «100%» or «0%», and no «>» that RTL text would flip)
const pcR = (x) => (x >= 0.99 || x < 0.01 ? `${Math.min(99.9, Math.max(0.1, x * 100)).toFixed(1)}%` : `${Math.round(x * 100)}%`);
// rain uplift in percentage points, signed; the sign stays before the number inside an LTR isolate
const ptR = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(1)}`;
/**
 * Ranks whose uplift ranges overlap are not meaningfully ordered (owner, 2026-12-14). Returns the runs of consecutive
 * ranks [first, last] (1-based) in which each row's range [u_lo, u_hi] overlaps the next row's; a lone rank is no run.
 */
export function overlapRuns(rows) {
  const runs = []; let s = 0;
  for (let i = 1; i <= rows.length; i++) {
    const ov = i < rows.length && rows[i].u_lo <= rows[i - 1].u_hi && rows[i - 1].u_lo <= rows[i].u_hi;
    if (!ov) { if (i - 1 > s) runs.push([s + 1, i]); s = i; }
  }
  return runs;
}
// the line for those runs, from the data; '' when no two neighbouring ranks overlap
export function overlapNoteAr(rows) {
  const runs = overlapRuns(rows); if (!runs.length) return '';
  const all = runs.length === 1 && runs[0][0] === 1 && runs[0][1] === rows.length;
  const which = all ? `المراتب كلها من 1 إلى ${rows.length}` : runs.map(([a, b]) => (b - a === 1 ? `المرتبتين ${a} و${b}` : `المراتب من ${a} إلى ${b}`)).join('، و');
  return `تتداخل نطاقات ${which} (نطاق كل حي مع نطاق الذي يليه)، فترتيبها فيما بينها ليس فرقًا مؤكدًا.`;
}
export function postRainHtml(doc, n = 5, more = 15) {
  const b = doc?.b; if (!b?.rows?.length) return '';
  // Collapsed (owner, 2026-12-14, word budget): one summary line stays visible; the simplified card (top 5, one plain
  // reason each, one limits line) and the next-quarter result line sit behind one toggle; the rest is under
  // «التفاصيل والحدود» inside it. Lists, not tables: the side panel is narrow and its tables do not wrap.
  const [y, mo, d] = b.event_day.split('-').map(Number);
  const top = b.rows.slice(0, n), r0 = top[0], note = overlapNoteAr(top);
  // the range in words, each number isolated: an LTR run inside RTL parentheses reorders them
  const up = (r) => `<b><bdi dir="ltr">${ptR(r.u)}</bdi> نقطة</b> <span class="sh-dim">(النطاق من <bdi dir="ltr">${ptR(r.u_lo)}</bdi> إلى <bdi dir="ltr">${ptR(r.u_hi)}</bdi>)</span>`;
  const brief = (r) => `<li style="margin-bottom:.45em">${esc(r.h)}<span class="sh-dim"> · ${esc(r.m)}</span>: ${up(r)}
        ${r.why_ar ? `<span class="sh-dim sh-pr-why" style="display:block">السبب الأبرز: ${esc(r.why_ar)}</span>` : ''}</li>`;
  const full = (r) => `<li style="margin-bottom:.6em">${esc(r.h)}<span class="sh-dim"> · ${esc(r.m)}</span>: ${up(r)}
        <span class="sh-dim" style="display:block">الاحتمال بعد المطر ${pcR(r.p)} (النطاق من ${pcR(r.lo)} إلى ${pcR(r.hi)})، وبلا مطر ${pcR(r.p0)}</span>
        ${r.why_ar ? `<span class="sh-dim" style="display:block">السبب الأبرز للزيادة: ${esc(r.why_ar)} (<bdi dir="ltr">+${r.why_pts.toFixed(1)}</bdi> نقطة فوق متوسط الأحياء)</span>` : ''}
        <span class="sh-dim sh-pr-reasons" style="display:block">أسباب الاحتمال: ${r.reasons_ar.map(esc).join('؛ ')}</span></li>`;
  const list = (rs, f, start = 1) => `<ol class="sh-pr-list" start="${start}" style="padding-inline-start:1.4em">${rs.map(f).join('')}</ol>`;
  return `<div class="sh-fc" id="shPostRain">
    <p id="shPrSummary"><b>أعلى زيادة مقدَّرة للخطر بعد المطر:</b> ${esc(r0.h)}<span class="sh-dim"> · ${esc(r0.m)}</span> (<bdi dir="ltr">${ptR(r0.u)}</bdi> نقطة، من <bdi dir="ltr">${ptR(r0.u_lo)}</bdi> إلى <bdi dir="ltr">${ptR(r0.u_hi)}</bdi>)</p>
    <details class="sh-more" id="shPrToggle"><summary>الأحياء الخمسة الأولى والحدود</summary>
    <h4>${esc(b.title_ar)}</h4>
    <p id="shPrLead">${esc(b.headline_ar)}<span class="sh-dim" style="display:block">${esc(b.uplift_title_ar)} بالنقاط المئوية، بعد مطر ${d} ${MONTH_AR[mo - 1]} ${y}</span></p>
    ${list(top, brief)}
    ${note ? `<p class="sh-dim" id="shPrOverlap">${esc(note)}</p>` : ''}
    <p class="sh-warn" id="shPrLimit">${esc(b.limit_line_ar)}.</p>
    ${doc.a?.text_ar ? `<h4>ترتيب أولوية الطرق للربع التالي</h4><p class="sh-verdict" id="shFcV2">${esc(doc.a.text_ar)}. <span class="sh-dim">${esc(doc.a.note_ar || '')}</span></p>` : ''}
    <details class="sh-more" id="shPrDetails"><summary>التفاصيل والحدود</summary>
      <p class="sh-dim" id="shPrWhat">${esc(b.what_ar)} ${esc(b.event_ar)}</p>
      <p class="sh-dim" id="shPrUplift">${esc(b.uplift_def_ar)} ${esc(b.uplift_summary_ar)}</p>
      <p class="sh-dim" id="shPrDisplay">${esc(b.uplift_disclosure_ar)}</p>
      <p class="sh-verdict" id="shPrTest">${esc(b.test_ar)}</p>
      <h4>حدود يجب معرفتها</h4>
      <ul class="sh-plain sh-dim" id="shPrLimits">${b.limits_ar.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
      <h4 style="margin-bottom:.3em">أعلى ${fmt(n + more)} حيًا من ${fmt(b.hoods)} حيًا لها بلاغ طرق سابق</h4>
      ${list(b.rows.slice(0, n + more), full)}
      <p class="sh-dim" id="shPrWhy">${esc(b.why_note_ar)} ${esc(b.reasons_note_ar)} ${esc(b.range_ar)}</p>
      ${b.ceiling_note_ar ? `<p class="sh-dim" id="shPrCeiling">${esc(b.ceiling_note_ar)}</p>` : ''}
      <p class="sh-dim" id="shPrMethod">${esc(b.method_ar)}</p>
      <p class="sh-dim" id="shPrLicence">${esc(doc.licence.attribution_ar)} <a class="more" href="${esc(doc.licence.notice)}" target="_blank" rel="noopener">نص الرخصة وشروطها</a>.</p>
    </details>
    </details>
  </div>`;
}

/**
 * «قاعدة البيانات المركزية» on «عن المنظومة»: the linked tables with their real row counts, the tables that wait for
 * the Amanah's records (shown empty, with what fills them), and how asset classes come from the 940 categories
 * (data/real/central-db.json, built by ES-rased scripts/central/build_db.py; schema in docs/DATA_MODEL.md).
 */
export function centralHtml(db) {
  const T = Object.fromEntries(db.tables.map((t) => [t.table, t]));
  const order = ['report_940', 'category', 'permit', 'hood', 'osm_segment', 'climate_day', 'rased_case', 'rased_audit_step', 'maintenance_record', 'contractor'];
  const link = { report_940: 'الحي، التصنيف، فئة الأصل، الملف', category: 'فئة الأصل', permit: 'الحي (تصريح على عدة أحياء يُقسم بينها)', hood: 'البلدية، حدود OpenStreetMap',
    osm_segment: 'الحي، معرّف الطريق في OpenStreetMap', climate_day: 'التاريخ (كل الجداول)', rased_case: 'المقطع، الحي، المقاول', rased_audit_step: 'حالة راصد',
    maintenance_record: 'المقطع، الحي، المقاول، فئة الأصل', contractor: 'سجلات الصيانة، حالات راصد' };
  const cl = db.asset_classes.filter((c) => c.class_id !== 'other'), cm = db.sources.find((x) => x.source_id === 'climate');
  return `<h2>قاعدة البيانات المركزية</h2>
    <p class="sub">نموذج بيانات واحد يربط كل ما لدى صاهود من بيانات حقيقية عن الأحساء: ${fmt(db.reports.total)} بلاغ 940 بكل فئاته، وتصاريح الحفريات، وشبكة الطرق، والمناخ اليومي. الجداول التي تنتظر سجلات الأمانة موجودة وفارغة، ولا يُصطنع فيها شيء.</p>
    <div class="tw"><table><thead><tr><th>الجدول</th><th>الصفوف</th><th>يرتبط بـ</th></tr></thead><tbody>${order.map((k) => T[k]).filter(Boolean).map((t) =>
      `<tr${t.rows ? '' : ' class="sh-empty"'}><td><b style="font-weight:500">${esc(t.name_ar)}</b>${t.rows ? '' : `<span class="sh-ev sh-dim" style="display:block">${esc(t.empty_why_ar || '')}</span>`}</td><td class="sh-n${t.rows ? '' : ' sh-zero'}">${t.rows ? fmt(t.rows) : 'فارغ'}</td><td>${esc(link[t.table] || '')}</td></tr>`).join('')}</tbody></table></div>
    <h3 class="am-h3">فئات الأصول من تصنيفات بلاغات 940</h3>
    <div class="tw"><table><thead><tr><th>الفئة</th><th>البلاغات</th><th>القاعدة</th><th>الفترة</th></tr></thead><tbody>${cl.map((c) =>
      `<tr><td><b style="font-weight:500">${esc(c.name_ar)}</b></td><td class="sh-n">${fmt(c.reports)}</td><td>${esc(c.rule_ar)}</td><td>${esc(c.period)}</td></tr>`).join('')}</tbody></table></div>
    <p class="sh-dim">الربط: ${fmt(db.reports.with_neighbourhood)} بلاغًا مرتبطًا بحي من ${fmt(db.links.neighbourhoods)} حيًا (${fmt(db.links.neighbourhoods_with_osm)} منها بحدود أو نقطة في OpenStreetMap)، و${fmt(db.permits.linked_to_neighbourhood)} تصريحًا مرتبطًا بحي، و${fmt(db.links.segments_linked_to_neighbourhood)} مقطعًا من ${fmt(db.links.segments)} مرتبطًا بحي. البلاغات والتصاريح بلا إحداثيات، فترتبط بالحي لا بالمقطع.</p>
    <p class="sh-dim">المناخ: ${esc(cm.name_ar)}، ${fmt(db.climate.days)} يومًا من ${db.climate.from} إلى ${db.climate.to}. المصدر: <a class="more" href="${esc(cm.url)}" target="_blank" rel="noopener">${esc(cm.publisher)}</a> (${esc(cm.licence)})؛ ${esc(cm.note_ar)}.</p>`;
}

let dpMuni = 'الهفوف', fcCls = 'road', IMPACT = null, WHY = null, V2 = null;
function dp() {
  const box = $('#dp'); if (!box || !O) return;
  const v = O.munis[dpMuni]; if (!v) return;
  const api = window.__twinMap, layer = api?.layer?.();
  const hoods = api ? api.hoodsOf(dpMuni) : [];
  const unm = layer ? layer.unmatched.filter((h) => h.muni === dpMuni) : [];
  const road = v.road, mx = Math.max(1, ...road);
  const keyOf = (osm) => (osm && layer ? layer.hoods.find((x) => x.osm === osm)?.k ?? null : null);
  box.innerHTML = `<div class="head-row"><h3>${esc(dpMuni)}</h3><span class="sev s-low">بيانات مفتوحة</span></div>
    <div class="sh-munis" role="group" aria-label="البلدية">${MUNIS.map(([n]) => `<button type="button" class="chip" aria-pressed="${n === dpMuni}" data-muni="${esc(n)}">${esc(n)}</button>`).join('')}</div>
    <div class="kv"><div><b>${fmt(road[LF])}</b>بلاغ طرق، ${QA[LF]}</div><div><b>${fmt(sum(road))}</b>بلاغ طرق في 7 أرباع</div><div><b>${fmt(sum(v.exc))}</b>تصريح حفر منذ 2025</div></div>
    <div class="sh-mini" role="img" aria-label="بلاغات الطرق في ${esc(dpMuni)} حسب الربع">${road.map((n, i) => `<div class="sh-q${i === LF ? ' on' : ''}${Q[i] === O.partial ? ' partial' : ''}" title="${QA[i]}: ${fmt(n)}"><i style="--h:${Math.max(4, (n / mx) * 100)}%"></i><span>${Q[i].replace(/^20(\d\d)-q(\d)$/, 'ر$2 $1')}</span></div>`).join('')}</div>
    <p class="sh-scope" id="shReported" role="note">${REPORTED_AR}</p>
    ${api && hoods.length ? `<h4>الأحياء على الخريطة</h4><ul class="rows sh-hoods">${hoods.slice(0, 8).map((h) => `<li title="${h.kind === 'polygon' ? 'حدود من OpenStreetMap' : 'نقطة من OpenStreetMap (بلا حدود)'}"><button type="button" class="sh-link t" data-hood="${h.k}">${esc(h.name)}</button><span class="v">${fmt(h.road[LF])}<small>${QA[LF]}</small></span></li>`).join('')}</ul>` : ''}
    ${unm.length ? `<details class="sh-more"><summary>أحياء بلا حدود في OpenStreetMap: ${fmt(unm.length)} حيًا، ${fmt(unm.reduce((s, h) => s + sum(h.road), 0))} بلاغ طرق</summary><ul class="sh-plain">${unm.slice(0, 25).map((h) => `<li>${esc(h.name940)} <span class="sh-dim">${fmt(h.road[LF])} في ${QA[LF]}</span></li>`).join('')}</ul>${unm.length > 25 ? '<p class="sh-dim">والقائمة تعرض أعلى 25.</p>' : ''}</details>` : ''}
    <div class="sh-rising" id="shRising"><h4>أحياء ارتفعت بلاغات طرقها في ${QA[LF]}</h4>
      <p class="sh-dim">مقابل متوسط أرباعها السابقة (أحياء متوسطها 10 بلاغات فأكثر).</p>
      <div class="tw"><table><thead><tr><th>الحي</th><th>${QA[LF]}</th><th>متوسط سابق</th><th>الزيادة</th></tr></thead><tbody>${risingRows(O).map((r) => {
        const k = keyOf(r.osm);
        return `<tr><td>${k != null ? `<button type="button" class="sh-link" data-hood="${k}">${esc(r.hood)}</button>` : esc(r.hood)}<span class="sh-dim"> · ${esc(r.muni)}</span></td><td class="sh-n">${fmt(r.last)}</td><td class="sh-n">${fmt(r.mean)}</td><td class="sh-n">+${fmt(r.up)}</td></tr>`;
      }).join('')}</tbody></table></div></div>
    ${forecastHtml(api?.forecast?.() ?? null, (h) => h.k, fcCls)}
    ${postRainHtml(V2)}`;
  done(box);
}
function wireDp() {
  const box = $('#dp'); if (!box) return;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-muni]'); if (b) { dpMuni = b.dataset.muni; dp(); return; }
    const c = e.target.closest('[data-fc-class]');
    if (c) { fcCls = c.dataset.fcClass; window.__twinMap?.setForecastClass?.(fcCls); dp(); $('#shForecast')?.scrollIntoView({ block: 'nearest' }); return; }
    const h = e.target.closest('[data-hood]'); if (h && window.__twinMap) window.__twinMap.openHood(Number(h.dataset.hood));
  });
  addEventListener('twinmap:ready', dp);
  loadJSON(new URL('../../data/real/impact-coverage-940.json', import.meta.url).href).then((d) => { IMPACT = d; dp(); }).catch(() => {});
  loadJSON(new URL('../../data/real/forecast-why-940.json', import.meta.url).href).then((d) => { WHY = d; dp(); }).catch(() => {});
  loadJSON(new URL('../../data/real/forecast-v2-940.json', import.meta.url).href).then((d) => { V2 = d; dp(); }).catch(() => {});
}

/**
 * «السبب المحتمل حسب الحي» on «لماذا تتكرر؟»: how many neighbourhoods each rule points to first, then the
 * neighbourhoods with most road reports and their probable cause, confidence and first piece of evidence
 * (data/real/causes-940.json, ES-rased scripts/forecast/build_causes.py). A probable cause, never a diagnosis.
 */
const TREND_AR = { rising: 'صاعد', falling: 'هابط', steady: 'مستقر', new: 'جديد', none: '—' };
const MONTH_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const monthAr = (m) => `${MONTH_AR[+m.slice(5) - 1]} ${m.slice(0, 4)}`;

/** Recurring patterns per neighbourhood and asset class (18 complete months): the chronic neighbourhoods and their share. */
export function patternsHtml(doc, linkOf = () => null, notValidatedAr = '') {
  const P = doc.patterns, pct = (x) => `${Math.round(x * 100)}%`;
  const table = (s, rows = P[s].top) => `<div class="tw"><table><thead><tr><th>الحي</th><th>أرباع ضمن أعلى 20% (من 6)</th><th>أشهر فيها بلاغات (من 18)</th><th>الاتجاه</th><th>البلاغات في الأرباع الستة</th></tr></thead><tbody>${rows.map((h) => {
    const k = linkOf(h);
    return `<tr><td>${k != null ? `<a class="more" href="#map" data-pc-hood="${k}">${esc(h.h)}</a>` : esc(h.h)}<span class="sh-dim"> · ${esc(h.m)}</span></td><td class="sh-n">${h.quarters_in_top20}</td><td class="sh-n">${h.months_with_reports}</td><td>${TREND_AR[h.trend]}</td><td class="sh-n"><bdi dir="ltr">${h.quarters.map(fmt).join(' · ')}</bdi></td></tr>`;
  }).join('')}</tbody></table></div>`;
  // the chronic tally (and, in the fold, the trends and the lighting pattern)
  const tally = (cls, trends) => `<div class="sh-tally">${cls.map((s) => `<div><b>${fmt(P[s].chronic)}</b>${s === 'road' ? `حيًا مزمنًا في بلاغات ${esc(P[s].class_ar)}` : `حيًا بنمط متكرر في بلاغات ${esc(P[s].class_ar)} (وصفي، غير مثبت)`}<span class="sh-dim">تجمع ${pct(P[s].chronic_share_of_reports)} من بلاغات الفئة، من ${fmt(P[s].hoods)} حيًا</span></div>${trends ? `
      <div><b>${fmt(P[s].trends.rising || 0)}</b>حيًا اتجاه بلاغات ${esc(P[s].class_ar)} فيه صاعد<span class="sh-dim">و${fmt(P[s].trends.falling || 0)} هابط، و${fmt(P[s].every_month)} فيها بلاغ في كل شهر</span></div>` : ''}`).join('')}</div>`;
  return `<h2>الأنماط المتكررة</h2>
    <p class="sub">هل يتكرر ظهور الحي بين الأعلى بلاغات ربعًا بعد ربع؟ من يناير 2025 إلى يونيو 2026.</p>
    ${tally(['road'], false)}
    <details class="sh-more sh-fold" id="shPatternFold"><summary>جدول الأحياء المزمنة وتفاصيل النمط</summary>
    <h3 class="am-h3">الأحياء المزمنة في بلاغات الطرق</h3>${table('road', P.road.top.slice(0, 10))}
    <details class="sh-more" id="shPatternMore"><summary>التفاصيل: بقية الأحياء، الاتجاهات، القاعدة، ونمط الإنارة</summary>
    ${tally(['road', 'lighting'], true)}
    ${P.road.top.length > 10 ? table('road', P.road.top.slice(10)) : ''}
    <p class="sh-dim">${esc(P.rule_ar)}</p>
    <p class="sh-dim">التكرار هنا تكرار بلاغات في الحي نفسه، لا إثبات أن الضرر نفسه عاد: البلاغات بلا إحداثيات. الأرصفة غير مشمولة لأن بياناتها ستة أشهر فقط.</p>
    <details class="sh-more" id="shLightPattern"><summary>نمط متكرر في بلاغات الإنارة (وصفي، غير مثبت إشارةً)</summary>${notValidatedAr ? `<p class="sh-dim">${esc(notValidatedAr)}</p>` : ''}${table('lighting')}</details></details></details>`;
}

/** Climate against the reports, as measured: the findings in words (including where there is no relation), then the months. */
export function climateHtml(doc) {
  const c = doc.climate;
  return `<h2>المناخ والبلاغات</h2>
    <p class="sub" id="shClimateLead">${esc(c.findings_ar[0] || '')}</p>
    <details class="sh-more sh-fold" id="shClimateMore"><summary>بقية النتائج والأرقام شهرًا شهرًا</summary>
      <p class="sh-dim">${esc(c.source_ar)}. ${esc(c.wet_rule_ar)}؛ الأشهر الماطرة في الفترة: ${c.wet_months.map(monthAr).join('، ')}.</p>
      <ul class="sh-plain" id="shClimateFindings">${c.findings_ar.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
      <div class="tw"><table><thead><tr><th>الشهر</th><th>المطر (ملم)</th><th>أيام 43° فأكثر</th><th>بلاغات الطرق</th><th>بلاغات الإنارة</th><th>بلاغات تجمع المياه والسيول</th></tr></thead><tbody>${c.months.map((m) =>
        `<tr${c.wet_months.includes(m.month) ? ' class="on"' : ''}><td>${monthAr(m.month)}</td><td class="sh-n">${m.rain_mm.toFixed(1)}</td><td class="sh-n">${fmt(m.hot_days_43)}</td><td class="sh-n">${fmt(m.roads)}</td><td class="sh-n">${fmt(m.lighting)}</td><td class="sh-n">${fmt(m.ponding)}</td></tr>`).join('')}</tbody></table></div>
    </details>`;
}

export function causesHtml(doc, linkOf = () => null) {
  const t = doc.first_cause_tally, n = (k) => (t[k] ? t[k].low + t[k].medium : 0), med = (k) => (t[k] ? t[k].medium : 0);
  const keys = ['excavation_reinstatement', 'water_drainage', 'recurrence_after_repair', 'unknown'];
  const rows = doc.hoods_list.slice(0, 12);
  return `<h2>السبب المحتمل حسب الحي</h2>
    <p class="sub">سبب محتمل لكل حي بقواعد معلنة. ${esc(doc.disclaimer_ar)}</p>
    <div class="sh-tally">${keys.map((k) => `<div><b>${fmt(n(k))}</b>${esc(doc.cause_ar[k])}${med(k) ? `<span class="sh-dim">منها ${fmt(med(k))} بثقة متوسطة</span>` : ''}</div>`).join('')}</div>
    <details class="sh-more sh-fold" id="shCauseFold"><summary>جدول الأحياء وسببها المحتمل ودليله</summary>
    <details class="sh-more" id="shCauseNotes"><summary>كيف تُقرأ الأرقام</summary><p class="sh-dim">عدد الأحياء حسب سببها المحتمل الأول، من ${fmt(doc.hoods)} حيًا فيها بلاغات طرق في النصف الأول من 2026. «غير معروف» يعني أن البيانات المفتوحة لا تكفي للترجيح. لا ثقة «عالية» من البيانات المفتوحة وحدها. ${esc(doc.rules.climate.note_ar)}</p></details>
    <div class="tw"><table><thead><tr><th>الحي</th><th>بلاغات الطرق</th><th>السبب المحتمل</th><th>الثقة</th><th>يلزم للتأكيد</th></tr></thead><tbody>${rows.map((h) => {
      const c = h.causes[0], k = linkOf(h);
      return `<tr><td>${k != null ? `<a class="more" href="#map" data-pc-hood="${k}">${esc(h.h)}</a>` : esc(h.h)}<span class="sh-dim"> · ${esc(h.m)}</span></td><td class="sh-n">${fmt(h.road_h1_2026)}</td>
        <td>${esc(c.ar)}<span class="sh-ev">${esc(c.evidence[0].ar)}</span></td><td><span class="pc-conf c-${c.conf}">${esc(c.conf_ar)}</span></td><td>${esc(c.needs[0])}</td></tr>`;
    }).join('')}</tbody></table></div>
    <details class="sh-more" id="shNeedsMore"><summary>أسباب لا تُقيَّم بعد: المواد وأداء المقاول</summary>
    <div class="tw"><table id="shNeedsRecords"><thead><tr><th>السبب</th><th>الوضع</th><th>الأداة وما تحتاجه</th></tr></thead><tbody>${doc.needs_records.map((x) =>
      `<tr><td><b style="font-weight:500">${esc(x.ar)}</b></td><td><span class="pc-conf c-wait">${esc(x.status_ar)}</span></td><td>${esc(x.tool_ar)}<span class="sh-ev">يلزم: ${x.needs.map(esc).join('، ')}.</span></td></tr>`).join('')}</tbody></table></div>
    <p class="sh-dim">البطاقة الكاملة لكل حي (كل الأسباب المحتملة وأدلتها، للطرق والإنارة) في بطاقته على <a class="more" href="#map">خريطة المخاطر</a>. حدود القواعد إعداد سياسة يعتمده المهندس.</p></details></details>`;
}

// ---------------------------------------------------------------- لماذا تتكرر؟ (root causes)
function causes() {
  if (!O) return;
  drop($('#cChips'));
  drop($('#cPat')?.closest('.sec')); // factor weights and patterns: no real data
  $('#cTitle').textContent = 'أنواع بلاغات الطرق في 2026';
  const sub = $('#cTitle').nextElementSibling; if (sub) sub.textContent = 'بلاغات 940 «الطرق والأرصفة» في 2026 حسب التصنيف التخصصي. ما يقوله المبلّغ، لا السبب الجذري.';
  const st = Object.entries(O.road_subtypes_2026).filter(([k]) => !EXCAVATION.includes(k)); // their total is on a home card
  const top = st.slice(0, 8), rest = st.slice(8).reduce((s, [, n]) => s + n, 0);
  const rows = rest ? [...top, ['أنواع أخرى', rest]] : top, mx = Math.max(...rows.map(([, n]) => n));
  $('#cBars').innerHTML = rows.map(([k, n]) => `<div class="fb sh-fb" style="--w:${(n / mx) * 100}%;--c:var(--sh-data-actual, var(--rail))"><span>${esc(k)}</span><i></i><b>${fmt(n)}</b></div>`).join('');
  done($('#cBars'));
  const cols = $('#cBars')?.closest('.cols'); if (cols) { cols.classList.add('sh-one'); cols.id = 'shTypes'; }
  // reader path (owner, 2026-12-05): heading + summary stay, the bars fold
  if (!$('#shTypesFold')) fold([$('#cBars')], 'أعداد البلاغات حسب النوع', { id: 'shTypesFold' });
  const ex = $('#excSec');
  if (ex) {
    drop(ex.querySelector('.am-pick')); // the recommendation is the «الامتثال» card on the home screen
    const c = ex.querySelector('.am-cite');
    if (c) {
      c.textContent = c.textContent.split('المصدر:')[0].trim(); // one source line per page (below)
      const d = document.createElement('details'); d.className = 'sh-more'; d.id = 'shExcWhy';
      d.innerHTML = '<summary>ارتباط لا سببية: لماذا</summary>'; c.before(d); d.append(c);
    }
    // reader path (owner, 2026-12-05): heading + summary stay, the tables (and the note above) fold
    if (!$('#shExcFold')) fold([...ex.children].filter((x) => !x.matches('h2, p.sub')), 'مؤشرات الارتباط وأكثر الأحياء حفرًا', { id: 'shExcFold' });
  }
  // probable cause per neighbourhood: one section on this page, filled when its JSON arrives; removed if it cannot load
  const v = $('#v-causes');
  if (v && !$('#shCauses')) {
    const sec = document.createElement('div'); sec.className = 'sec sh-about'; sec.id = 'shCauses';
    sec.innerHTML = '<p class="sub">جارٍ تحميل الأسباب المحتملة…</p>';
    (ex || $('#cBars')?.closest('.sec') || v.lastElementChild).after(sec);
    // the alerts file says why the lighting pattern is not a validated signal; the section still fills without it
    const nv = loadJSON(new URL('../../data/real/alerts-940.json', import.meta.url).href).then((al) => al.not_validated?.lighting?.chronic?.ar || '').catch(() => '');
    Promise.all([loadJSON(new URL('../../data/real/causes-940.json', import.meta.url).href), nv])
      // reader path (owner, 2026-12-05): the three parts as cards (name, one-line summary, key figure; detail folded)
      .then(([doc, nvAr]) => { sec.innerHTML = `<div id="shPatterns" class="sh-pcard">${patternsHtml(doc, (h) => h.k, nvAr)}</div><div id="shClimate" class="sh-block sh-pcard">${climateHtml(doc)}</div><div id="shCauseTable" class="sh-block sh-pcard">${causesHtml(doc, (h) => h.k)}</div>`; })
      .catch(() => drop(sec));
    sec.addEventListener('click', (e) => {
      const a = e.target.closest('[data-pc-hood]'); if (!a) return;
      const k = Number(a.dataset.pcHood), open = () => window.__twinMap?.openHood(k);
      if (window.__twinMap) setTimeout(open, 400); else addEventListener('twinmap:ready', () => setTimeout(open, 400), { once: true });
    });
  }
  srcline('causes', S_940);
}

// ---------------------------------------------------------------- عن المنظومة (with the former «النموذج والبيانات»)
/** Data quality: real values only (the match of 940 neighbourhood names to OSM, the incomplete quarter, gaps). */
export function qualityRows(o) {
  const m = o.hood_match;
  return {
    match: [
      ['أحياء بلاغات 940 على الخريطة', `${fmt(m.hoods_matched)} من ${fmt(m.hoods_940)} حيًا (${fmt(m.hoods_polygon)} بحدود و${fmt(m.hoods_point)} نقطة من OpenStreetMap)`],
      ['بلاغات الطرق في هذه الأحياء', `${Math.round(m.rate_reports * 100)}% من بلاغات الطرق المسجّلة بحي (${fmt(m.road_reports_matched)} من ${fmt(m.road_reports_with_hood)})`],
      ['بلاغات طرق بلا حي في الملف', fmt(m.road_reports_total - m.road_reports_with_hood)],
      o.partial ? ['الربع الناقص', `${o.quarters_ar[o.quarters.indexOf(o.partial)]}: الملف المنشور لا يغطي الربع كاملًا`] : ['الربع الثالث 2026', o.q3_note_ar || ''],
      ['تصاريح حفر خارج الأرباع المنشورة', fmt(o.excavation_unplaced)],
    ],
    missing: [
      ['إحداثيات البلاغات', 'أمانة الأحساء: تطبيق بلدي ومركز البلاغات 940', 'الملفات المفتوحة على مستوى الحي فقط، فلا تنبؤ مقطعًا مقطعًا بعد.'],
      ['حالة الرصف (PCI)', 'أمانة الأحساء: طبقة الشوارع في مستكشف الأحساء الجغرافي', 'الخانة موجودة وفارغة في النسخة العامة: 0 من 5,671 شارعًا (27 نوفمبر 2026). يحتاج مسحًا لحالة الرصف وطريقة تعتمدها الأمانة.'],
      ['سجلات الصيانة وأوامر العمل', 'أمانة الأحساء: إدارة التشغيل والصيانة', 'لا تتوفر بيانات بعد؛ تلزم لأوزان الأسباب الجذرية.'],
      ['من نفّذ كل إصلاح (العقود)', 'أمانة الأحساء: إدارة العقود والمشتريات', 'لا تتوفر بيانات بعد؛ راصد يسجّل الضرر داخل ترقيع سابق حتى تصل.'],
      ['نتائج فحص المواد والدمك', 'مختبرات الأمانة وتقارير الاستلام', 'لا تتوفر بيانات بعد.'],
    ],
  };
}
/**
 * The partnership path: SAHOOD sits inside the Amanah's existing report flow and works with its records; it does not
 * replace Baladi or the Amanah's systems. Each step says who does it and whether it runs today.
 * state: 'amanah' = exists today at the Amanah; 'today' = SAHOOD does it today on the published open data;
 *        'export' = needs the regular export the partnership asks for.
 */
export const PARTNERSHIP = [
  ['بلدي', 'المواطن يرفع البلاغ عبر بلدي أو 940.', 'amanah'],
  ['الأمانة تسجّل البلاغ', 'ويُحفظ منه نسخة في صاهود.', 'export'],
  ['صاهود يضيف', 'الأولوية والسبب المحتمل لكل بلاغ وحي؛ والتكرار حين تصل البلاغات بإحداثياتها.', 'today'],
  ['البلدية', 'توجّه العمل بالأولوية والتنبيهات المبكرة.', 'amanah'],
  ['المقاول', 'ينفّذ أمر العمل.', 'amanah'],
  // owner, 2026-12-04 (report v3): the before/after documentation is a trial demo, not operational; no state chip
  ['الإصلاح', 'توثيق قبل وبعد ضمن عرض تجريبي غير معتمد تشغيليًا؛ والتحقق المعتمد من جودة الإصلاح في المرحلة القادمة.', 'trial'],
  ['الإغلاق', 'يُغلق البلاغ في نظام الأمانة.', 'amanah'],
  ['سجل الصيانة يعود لصاهود', 'ماذا أُصلح وأين ومتى ومن نفّذ.', 'export'],
  ['صاهود يعيد الحساب مع كل ربع', 'التوقع والتنبيهات والأنماط من جديد، ويُختبر كل ذلك على ما لم يره.', 'today'],
];
export const PARTNER_STATE_AR = { amanah: 'قائم لدى الأمانة', today: 'يعمل اليوم على البيانات المفتوحة', export: 'يحتاج تصديرًا دوريًا', trial: '' };
export const PARTNERSHIP_NOTES = [
  'صاهود يعمل مع سجلات الأمانة القائمة، ولا يستبدل بلدي ولا أنظمة الأمانة.',
  'اليوم تعمل المنصة على البيانات المفتوحة المنشورة فقط: ملفات ربع سنوية على مستوى الحي، بلا إحداثيات وبلا سجلات صيانة.',
  'الشراكة تحتاج تصديرًا دوريًا للبلاغات وسجلات الصيانة: ملفات يومية أو أسبوعية أولًا، ثم ربطًا آليًا (API) لاحقًا.',
];
export function partnershipHtml() {
  return `<h2>مسار الشراكة: صاهود داخل مسار بلاغات الأمانة</h2>
    <p class="sub">شراكة داخل المسار القائم، لا نظامًا منفصلًا. كل خطوة مكتوب من يقوم بها وهل تعمل اليوم.</p>
    <ol class="sh-path" id="shPath">${PARTNERSHIP.map(([t, d, s], i) => `<li data-state="${s}"><span class="sh-i">${i + 1}</span><b>${t}</b><span>${d}</span>${PARTNER_STATE_AR[s] ? `<em class="sh-st s-${s}">${PARTNER_STATE_AR[s]}</em>` : ''}</li>`).join('')}</ol>
    <ul class="sh-plain" id="shPathNotes">${PARTNERSHIP_NOTES.map((t) => `<li>${t}</li>`).join('')}</ul>`;
}

/**
 * Every statement on the platform belongs to one of four kinds, shown as a small tag beside each section's title:
 *   real = published or recorded real data, shown as it is;   analysis = computed from real data (forecast, rule, estimate);
 *   demo = an illustration (example photos, a policy setting shown for discussion);   planned = not built or not available yet.
 * CLAIMS maps each section of the five pages to its kind; scripts/rased_in_sahood/claimsprobe.mjs fails on an untagged section.
 */
export const CLAIM_AR = { real: 'بيانات حقيقية', analysis: 'تحليل', demo: 'عرض توضيحي', planned: 'مخطط له' };
export const CLAIMS = [
  // overview
  ['.sh-gov .sh-card[data-k="resources"]', 'real'], ['.sh-gov .sh-card[data-k="triage"]', 'analysis'], ['.sh-gov .sh-card[data-k="evidence"]', 'analysis'],
  ['.sh-guide', 'demo'], ['#v-overview .sec:has(#arc1)', 'real'], ['#shDashboard', 'analysis'], ['#shAlerts', 'analysis'],
  // risk map
  ['#v-map .sec:has(#map)', 'real'], ['#dp', 'real'], ['#shRising', 'real'], ['#shForecast', 'analysis'], ['#shFcQuality', 'analysis'],
  // why does it recur?
  ['#v-causes .sec:has(#cBars)', 'real'], ['#excSec', 'real'], ['#shPatterns', 'analysis'], ['#shClimate', 'analysis'], ['#shCauseTable', 'analysis'],
  // about
  ['#v-about .am-hero, #v-about .sec:has(.am-hero)', 'real'], ['#shPartnership', 'planned'], ['#shPromises', 'analysis'], ['#shTrack', 'analysis'], ['#shBaseline', 'real'], ['#shToday', 'analysis'], ['#shToday .sh-now', 'analysis'], ['#shToday .sh-next', 'planned'],
  ['#shGovern', 'real'], ['#shData', 'real'], ['#shFairness', 'analysis'], ['#shCentral', 'real'], ['#shQuality', 'real'], ['#shSources', 'real'], ['#shClaims', 'real'],
  ['#v-about .sec:has(#pilotHood)', 'planned'], ['#v-about .sec:has(.goal)', 'planned'], ['#v-about .sec:has(.am-hint)', 'analysis'],
  // Rased
  ['#v-rased #s-capture', 'demo'], ['#v-rased #s-analyze', 'analysis'], ['#v-rased #s-review', 'analysis'], ['#v-rased #s-send', 'analysis'],
  // the repair closure and verification loop are a trial demo, not operational (owner, 2026-12-04)
  ['#v-rased #mapView', 'real'], ['#v-rased #closeoutView', 'demo'], ['#verifyLoop', 'demo'], ['#v-rased #twinView', 'analysis'], ['#v-rased #specsView', 'analysis'],
];
/** Tag a container's own title (its first h1/h2/h3/h4). Idempotent. */
function tagOne(box, tag) {
  const h = box.matches('h1,h2,h3,h4') ? box : box.querySelector('h1, h2, h3, h4');
  if (!h || h.querySelector(':scope > .sh-claim')) return !!h;
  const s = document.createElement('span');
  s.className = `sh-claim c-${tag}`; s.dataset.claim = tag; s.textContent = CLAIM_AR[tag];
  h.append(' ', s);
  return true;
}
export function tagClaims(root = document) {
  for (const [sel, tag] of CLAIMS) { let list = []; try { list = root.querySelectorAll(sel); } catch { list = []; } list.forEach((b) => tagOne(b, tag)); }
  // any other section title on the five pages that no rule names: left visibly untagged for the probe to catch
}
export function claimsLegendHtml() {
  return `<h2>تصنيف كل معلومة في المنصة</h2><p class="sub">بجانب عنوان كل قسم وسمٌ يقول ما نوع ما فيه. لا يُعرض تحليل على أنه بيانات، ولا مخطط على أنه قائم.</p>
    <div class="tw"><table id="shClaimTable"><tbody>
      <tr><td><span class="sh-claim c-real">${CLAIM_AR.real}</span></td><td>أرقام منشورة أو مسجّلة كما هي: بلاغات 940، تصاريح الحفريات، شبكة OpenStreetMap، المناخ اليومي، حالات راصد المسجّلة.</td></tr>
      <tr><td><span class="sh-claim c-analysis">${CLAIM_AR.analysis}</span></td><td>محسوب من البيانات الحقيقية: التوقع واختباره، التنبيهات، الأنماط، السبب المحتمل، تقدير راصد الأولي من الصورة، درجات الأولوية. ليس حقيقة مقيسة في الميدان.</td></tr>
      <tr><td><span class="sh-claim c-demo">${CLAIM_AR.demo}</span></td><td>للتوضيح فقط: صور الأمثلة المنشورة (VPP)، وشرح طريقة الاستخدام. لا يدخل في أي رقم.</td></tr>
      <tr><td><span class="sh-claim c-planned">${CLAIM_AR.planned}</span></td><td>غير منفّذ أو غير متوفر بعد: التصدير الدوري من الأمانة، التجربة الميدانية، التنبؤ مقطعًا مقطعًا، مؤشرات المقاولين.</td></tr>
    </tbody></table></div>`;
}

/**
 * «العدالة في الأولوية» (audit F-20): the neighbourhood ranking by expected reports beside two normalised rankings,
 * reports per km of OSM road and per km of main road (data/real/fairness-940.json, ES-rased
 * scripts/forecast/build_fairness.py), and how far they agree. A second view shown beside the count, not a replacement.
 */
export function fairnessHtml(f) {
  const lst = (a) => (a.length ? a.map(esc).join('، ') : 'لا أحد');
  const top = (o, key, val) => o[key].map((x) => `<li>${esc(x.h)} <span class="sh-dim">· ${esc(x.m)} · ${val(x)}</span></li>`).join('');
  const block = (b) => {
    const o = f[b];
    return `<div data-basis="${b}"><h3 class="am-h3">لكل كيلومتر من ${esc(f.basis_ar[b])}</h3>
      <p>${fmt(o.hoods)} حيًا بحدود معروفة وطول ${o.min_km} كم فأكثر. تطابق الترتيبين (سبيرمان) ${o.spearman_count_vs_per_km}؛ بقي ${fmt(o.top20_kept)} من ${fmt(o.k)} أحياء في الأعلى 20% بالطريقتين.</p>
      <p class="sh-dim">يدخل الأعلى بالنسبة لكل كم: ${lst(o.top20_new)}. ويخرج منه: ${lst(o.top20_left)}.</p>
      <div class="cols" style="margin-top:0"><div><b style="font-weight:500">الأعلى بالعدد</b><ol class="sh-plain">${top(o, 'top_by_count', (x) => `${fmt(Math.round(x.pred))} بلاغ`)}</ol></div>
        <div><b style="font-weight:500">الأعلى لكل كم</b><ol class="sh-plain">${top(o, 'top_by_per_km', (x) => `${x.per_km} بلاغ/كم على ${x['km_' + b]} كم`)}</ol></div></div></div>`;
  };
  const a = f.all;
  // reader path (owner, 2026-12-05): the H2 stays; the body folds under the section's own key-finding line, moved into
  // the summary unchanged (same id)
  return `<h2>العدالة في الأولوية: العدد ولكل كيلومتر</h2>
    <details class="sh-more sh-fold" id="shFairFold"><summary id="shFairLead">لكل كيلومتر من كل الطرق العامة: تطابق الترتيبين (سبيرمان) ${a.spearman_count_vs_per_km}، وبقي ${fmt(a.top20_kept)} من ${fmt(a.k)} أحياء في الأعلى 20% بالطريقتين.</summary>
    <p class="sub">${esc(f.why_ar)}</p>
    <details class="sh-more" id="shFairMore"><summary>التفاصيل: الأحياء التي تدخل وتخرج، والطرق الرئيسية، والقاعدة</summary>
    <p class="sh-dim">المقياس: ${esc(f.measure_ar)} لـ${esc(f.target_ar)}.</p>
    ${block('all')}${block('main')}
    <p class="sh-dim">${esc(f.policy_ar)} المصدر: ${esc(f.source_ar)}</p></details></details>`;
}

/**
 * «وعدنا / نفّذنا / ننتظر بيانات»: each of the seven commitments in the submission text (ES/PRODUCT.md, Mechanism and
 * Capabilities) against what the platform does today. state: done / partial / waiting. Every number comes from the
 * published data files; what waits for data names the data and the party that holds it. Contractor evaluation waits
 * for the Amanah's maintenance records: no contractor name or figure is ever filled in before they arrive.
 */
export const PROMISE_STATE_AR = { done: 'يعمل الآن', partial: 'يعمل جزئيًا', waiting: 'بانتظار البيانات' };
export function promisesRows(db, fc, ca, al, ind = null) {
  const pc = (x) => `${Math.round(x * 100)}%`;
  const lt = fc.classes.lighting, sw = fc.classes.sidewalk, rb = al.rule_backtest;
  const live = ['road', 'lighting'].map((c) => ['probability', 'surge', 'chronic'].filter((k) => rb[c][k].live).length);
  const tally = ca.first_cause_tally || {}, sumv = (o) => Object.values(o || {}).reduce((s, v) => s + v, 0);
  const nCards = Object.values(tally).reduce((s, o) => s + sumv(o), 0), unknown = sumv(tally.unknown);
  return [
    { promise: 'قاعدة بيانات مركزية تربط البلاغات السابقة وسجلات الصيانة وأداء المقاولين والبيانات الجغرافية والمناخية', state: 'partial',
      today: `${fmt(db.reports.total)} بلاغ 940 و${fmt(db.permits.total)} تصريح حفر و${fmt(db.links.segments)} مقطع طريق من OpenStreetMap و${fmt(db.climate.days)} يوم مناخ في نموذج بيانات واحد بمفاتيح مترابطة. جدولا سجلات الصيانة والمقاولين جاهزان وفارغان.`,
      waits: 'سجلات الصيانة وأوامر العمل، من أمانة الأحساء (إدارة الصيانة)؛ واستضافة القاعدة لدى الأمانة بدل ملف محلي.' },
    { promise: 'نماذج تعلّم الآلة تكتشف الأنماط المتكررة', state: 'partial',
      today: `أنماط بقواعد عتبات معلنة لا بنموذج تعلّم آلة: ${fmt(ca.patterns.road.chronic)} حيًا مزمنًا تجمع ${pc(ca.patterns.road.chronic_share_of_reports)} من بلاغات الطرق (إشارة مثبتة في الاختبار). نمط الإنارة (${fmt(ca.patterns.lighting.chronic)} حيًا) وصفي غير مثبت.`,
      waits: 'بلاغات بإحداثياتها وسجلات صيانة، من أمانة الأحساء: بها يمكن تدريب نموذج على مستوى الموقع واختباره.' },
    { promise: 'تتنبأ بالأصول الأكثر عرضة للتلف (طرق، إنارة، أرصفة)', state: 'partial',
      today: `ترتيب أولوية الأحياء حسب البلاغات المتوقعة، لا تلف الأصل نفسه: الطرق والإنارة مختبَران على أرباع لم تدخل التدريب (${fc.method_ar}؛ دقة أعلى 20% ${pc(fc.backtest.published.precision_at_k)} و${pc(lt.backtest.published.precision_at_k)}). الأرصفة: ${fmt(sw.reports_2026)} بلاغًا في ${sw.months_available} أشهر، لا تكفي.`,
      waits: 'بلاغات بإحداثياتها، ومسح حالة الرصف، وجرد أعمدة الإنارة والأرصفة، من أمانة الأحساء.' },
    { promise: 'تحلل السبب الجذري (مناخ، مواد، مقاول)', state: 'partial',
      today: `سبب محتمل لكل حي بقواعد معلنة وثقة منخفضة أو متوسطة، و${fmt(unknown)} من ${fmt(nCards)} حيًا «غير معروف». المطر مقيس من CHIRPS v3؛ المواد والمقاول لا يُقيَّمان بعد.`,
      waits: 'سجلات الصيانة بالمواد المستعملة والمقاول المنفّذ ونتائج فحص المواد والدمك، من أمانة الأحساء (إدارة العقود والمختبرات).' },
    { promise: 'تنبيهات مبكرة وإجراء وقائي قبل تفاقم المشكلة', state: 'done',
      today: `${fmt(al.total)} تنبيهًا لـ${al.target_ar} من القواعد الحيّة وحدها (${live[0]} للطرق و${live[1]} للإنارة)، لكل منها دقتها المنشورة، مع إجراء وقائي أول خطوة فيه فحص براصد. قاعدة «ارتفاع فوق المعتاد» رُفضت بعد اختبارين ولا تُصدر شيئًا.`,
      waits: 'ملف الربع الرابع 2026 من المنصة الوطنية للبيانات المفتوحة، لتقييم التوقعين المجمَّدين في السجل على الفعلي.' },
    { promise: 'تقييم أداء المقاولين بمؤشرات فعلية', state: 'waiting',
      // «مؤشر تكرار البلاغ بعد الإغلاق» (owner, 2026-12-02) moves this commitment only when it is a signal; it is stated either way
      today: 'لا مؤشرات مقاول اليوم، ولا أسماء ولا أرقام مقاولين في المنصة. أدوات الحساب جاهزة في قاعدة البيانات وحلقة التحقق في راصد.'
        + (ind?.recurrence_after_closure ? ` ${ind.recurrence_after_closure.name_ar} على مستوى الحي: ${ind.recurrence_after_closure.verdict_ar}` : ''),
      waits: 'بانتظار سجلات الصيانة من الأمانة: أمر العمل، والمقاول المنفّذ، وتاريخ الإصلاح، وعودة البلاغ بعده (أمانة الأحساء، إدارة العقود والصيانة).' },
    { promise: 'توصيات استباقية لتحديد الأولويات وتوزيع الموارد', state: 'done',
      today: `لوحة المسؤول: ترتيب الأولوية، وتوصيات مجمّعة حسب البلدية والإجراء (${fmt(al.recommendations_total)} توصية)، وحصص جولات الفحص المقترحة (قاعدة سياسة يعتمدها المسؤول)، ومؤشرات الإغلاق على مستوى البلدية.`,
      waits: 'سجلات الصيانة لقياس أثر كل توصية بعد تنفيذها.' },
  ];
}
export function promisesHtml(db, fc, ca, al, ind = null) {
  const rows = promisesRows(db, fc, ca, al, ind);
  const n = (s) => rows.filter((r) => r.state === s).length;
  return `<h2>وعدنا، نفّذنا، ننتظر بيانات</h2>
    <p class="sub">كل التزام في نص المشاركة مقابل ما يعمل اليوم: ${n('done')} يعمل الآن، و${n('partial')} يعمل جزئيًا، و${n('waiting')} بانتظار البيانات. ما ينتظر بيانات مكتوب معه نوعها والجهة التي تملكها.</p>
    <div class="tw"><table id="shPromiseTable"><thead><tr><th>الالتزام في نص المشاركة</th><th>الحالة</th><th>ما يعمل اليوم</th><th>ما ينتظره ومن أين</th></tr></thead><tbody>${rows.map((r) =>
      `<tr data-state="${r.state}"><td><b style="font-weight:500">${esc(r.promise)}</b></td><td><span class="sh-st s-${r.state}">${PROMISE_STATE_AR[r.state]}</span></td><td>${esc(r.today)}</td><td>${esc(r.waits)}</td></tr>`).join('')}</tbody></table></div>`;
}

const daysAr = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومان' : n >= 3 && n <= 10 ? 'أيام' : 'يومًا');
const Q_AR = { 'q1': 'الربع الأول', 'q2': 'الربع الثاني', 'q3': 'الربع الثالث', 'q4': 'الربع الرابع' };
const qAr = (q) => `${Q_AR[q.slice(5)]} ${q.slice(0, 4)}`;
/**
 * Report closure time today (the track's baseline), from data/real/closure-time-940.json, made by ES-rased
 * scripts/real940/closure_time.py from the ORIGINAL 940 CSVs: only the complete quarters whose closure dates show no
 * day/month swap. No time-saved claim: nothing has been measured against it yet.
 */
export function baselineHtml(ct, sat = null) {
  const b = ct.baseline, n = Math.round(b.median);
  // One sentence from the national Balady complaint files (data/real/satisfaction-closure.json, ES-rased
  // scripts/complaints/satisfaction_closure.py): satisfaction against closure time, an association, with its source.
  const satAr = sat?.headline_ar ? `<p class="sh-dim" id="shSatClosure">${esc(sat.headline_ar)} (${esc(sat.source_short_ar || '')})</p>` : '';
  const swapQ = Object.entries(b.excluded_quarters).filter(([, why]) => why === 'swap').map(([q]) => qAr(q));
  const incQ = Object.entries(b.excluded_quarters).filter(([, why]) => why === 'incomplete').map(([q]) => qAr(q));
  // reader path (owner, 2026-12-05): the H2 stays; the body folds. No shorter line states the finding, so the summary is
  // the H2 wording + «— التفاصيل والأرقام» (the owner's rule)
  const title = `زمن إغلاق بلاغ الطرق اليوم: الوسيط ${fmt(n)} ${daysAr(n)}`;
  return `<h2>${title}</h2>
    <details class="sh-more sh-fold" id="shBaseFold"><summary>${title} — التفاصيل والأرقام</summary>
    <p class="sub">خط الأساس لمسار الحكومة الذكية: من إنشاء البلاغ إلى إغلاقه في النظام، لبلاغات 940 «${esc(ct.category)}» المغلقة في ${b.quarters.map(qAr).join(' و')} (${fmt(b.n)} بلاغًا).</p>
    <div class="kv"><div><b>${fmt(b.median)}</b>الوسيط (يوم)</div><div><b>${fmt(b.p75)}</b>يُغلق 75% خلالها (يوم)</div><div><b>${fmt(b.p90)}</b>يُغلق 90% خلالها (يوم)</div></div>
    <div class="tw"><table><thead><tr><th>البلدية</th><th>بلاغات</th><th>الوسيط</th><th>75%</th><th>90%</th></tr></thead><tbody>${Object.entries(b.by_municipality).map(([m, v]) =>
      `<tr><td>${esc(m)}</td><td class="sh-n">${fmt(v.n)}</td><td class="sh-n">${fmt(v.median)}</td><td class="sh-n">${fmt(v.p75)}</td><td class="sh-n">${fmt(v.p90)}</td></tr>`).join('')}</tbody></table></div>
    ${satAr}
    <details class="sh-more" id="shBaseMore"><summary>ما استُبعد ولماذا</summary><p class="am-cite">استُبعدت ${swapQ.join(' و')}: في ملفاتها الأصلية ${fmt(b.swapped_closures_in_excluded)} تاريخ إغلاق قبل تاريخ الإنشاء، وكلها يصح بتبديل اليوم والشهر، فلا يُوثق بتواريخ إغلاقها. واستُبعد ${incQ.join(' و')} لأن ملفه ناقص. البلاغات التي لم تُغلق عند النشر (${fmt(b.open_at_publication_excluded)}) ليست في الحساب، فقد يكون الزمن الحقيقي أطول قليلًا. إغلاق البلاغ في النظام لا يعني بالضرورة إتمام الإصلاح، ولا أرقام لوقت موفَّر قبل قياسه. ${esc(ct.source_ar)}.</p></details></details>`;
}

/** SAHOOD against the smart-government track's four categories: what works today, and what comes next. */
export const TRACK = [
  ['أتمتة الإجراءات', 'تقرير الحالة آليًا: البطاقة وملف PDF من صورة الجوال، والقياس من مسح ثلاثي الأبعاد، وسجل تدقيق يُختم لكل خطوة.', 'تصدير الحالات المعتمدة إلى نظام أوامر العمل في الأمانة.'],
  ['التصنيف والتوجيه الآلي للطلبات', 'يقترح كاشف راصد موضع الحفرة في الصورة ويؤكده المفتش، ولا يقدّر الخطورة من صورة؛ يحدّد المفتّش نوع الضرر والخطورة المعتمدة، ويدمج البلاغات المكررة ضمن 8 م في حالة واحدة بأولوية محسوبة على الخريطة.', 'توجيه الحالة إلى فريق البلدية المختص حسب نوعها وموقعها.'],
  ['النماذج التنبؤية لتوزيع الموارد', 'توقع بلاغات الطرق لكل حي في الربع التالي بنطاق وفئة ودرجة أولوية، مختبَر على أرباع لم يرها؛ أرقام الاختبار على خريطة المخاطر. اختُبرت نماذج تعلّم آلة متعددة على أرباع لم تدخل التدريب، ونُشر الأدق، وهو المتوسط التاريخي.', 'التنبؤ مقطعًا مقطعًا حين تصل البلاغات بإحداثياتها.'],
  ['دعم القرار المبني على البيانات', 'خريطة المخاطر ببلاغات 940، وعلاقة الحفريات بالبلاغات، وجودة البيانات معلنة، ومصدر لكل رقم.', 'ربط سجلات الصيانة والعقود لقياس أثر كل قرار.'],
];
/** B-04 (owner, 2026-12-14): Balady/MOMRAH open data on the Saudi Open Data Platform are under «a Creative Commons licence»
 *  whose variant is not stated. Conditions: credit Balady/MOMRAH and the portal, ship the licence statement and the
 *  usage conditions with derived data (data/real/LICENSE-open-data.txt), no implied official endorsement. */
export const OD_LICENCE_AR = `بيانات <a class="more" href="https://balady.gov.sa/ar/about-balady/open-data" target="_blank" rel="noopener">منصة بلدي (وزارة البلديات والإسكان)</a>، رخصة المشاع الإبداعي (لم يُحدَّد نوعها)، و<a class="more" href="data/real/LICENSE-open-data.txt" target="_blank" rel="noopener">نص الرخصة وشروطها</a>؛ ولا يعني ذلك اعتمادًا رسميًا`;
export const SOURCES = [
  ['بلاغات 940', `أمانة الأحساء، <a class="more" href="${ODURL}" target="_blank" rel="noopener">المنصة الوطنية للبيانات المفتوحة</a>؛ ${OD_LICENCE_AR}`, 'يناير 2025 إلى سبتمبر 2026، 7 أرباع على مستوى الحي', 'النظرة العامة، خريطة المخاطر، خطر بعد المطر، لماذا تتكرر؟، وزمن الإغلاق في هذه الصفحة'],
  ['تصاريح الحفريات', `أمانة الأحساء، <a class="more" href="${ODURL}" target="_blank" rel="noopener">المنصة الوطنية للبيانات المفتوحة</a>؛ ${OD_LICENCE_AR}`, 'يناير 2025 إلى يونيو 2026', 'خريطة المخاطر، لماذا تتكرر؟'],
  ['المطر اليومي', '<a class="more" href="https://www.chc.ucsb.edu/data/chirps3" target="_blank" rel="noopener">CHIRPS v3</a>، مركز مخاطر المناخ بجامعة كاليفورنيا سانتا باربرا (CC BY 4.0)، متوسط 56 خلية على واحة الأحساء؛ الحرارة: ERA5-Land (كوبرنيكوس، CC BY 4.0) في اختبار الحر المسجّل مسبقًا فقط، ولا تُعرض قيمها', 'يناير 2023 إلى أكتوبر 2026، يوميًا', 'قاعدة البيانات المركزية في هذه الصفحة'],
  ['حدود البلديات والأحياء ومحاور الشوارع', `أمانة الأحساء، <a class="more" href="${GISURL}" target="_blank" rel="noopener">مستكشف الأحساء الجغرافي</a>`, 'تحديث آني', 'خلفية خريطة المخاطر'],
  ['شبكة الطرق وحدود الأحياء', '<a class="more" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL)', `${fmt(MD.network?.segments)} مقطعًا`, 'خريطة المخاطر'],
  ['أهداف الأمانة', 'التقارير السنوية لأمانة الأحساء (الإدارة العامة للشراكات والمسؤولية المجتمعية)', '2022 إلى 2025', 'هذه الصفحة'],
  ['قواعد القياس والخطورة والمعالجة', 'مصفوفة العمق × القطر وفق ASTM D6433 (قيمها من PAVER، US Army ERDC-CERL)، FHWA-RD-99-168، Iowa DOT 2212', 'مذكورة مع كل رقم في تقرير راصد', 'راصد الحفر'],
];

/** «الإسناد والتراخيص» on «عن» (licence fix, owner, 2026-12-09): facts from the licence audit's inventory only. The 940
 *  open data: B-04 resolved with conditions (owner, 2026-12-14; CC variant unstated), see OD_LICENCE_AR. Folded, so the
 *  about page's word budget holds. */
export const CREDITS = {
  data: [
    'خريطة الأساس وشبكة الطرق وحدود الأحياء: © <a class="more" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">مساهمو OpenStreetMap</a>، رخصة <a class="more" href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>. والملفات المنشورة المشتقة منها (segments.js وmap-layer.json وhoods-940.json وغيرها) متاحة بالرخصة نفسها: <a class="more" href="data/LICENSE-ODbL.txt" target="_blank" rel="noopener">إشعار ODbL</a>.',
    'بلاغات 940 وتصاريح الحفريات: أمانة الأحساء، <a class="more" href="' + ODURL + '" target="_blank" rel="noopener">المنصة الوطنية للبيانات المفتوحة</a>؛ ' + OD_LICENCE_AR + ' من الوزارة أو الأمانة.',
    'الحرارة في اختبار الحر: ERA5-Land (Copernicus Climate Change Service، CC BY 4.0؛ Muñoz Sabater 2019، doi:10.24381/cds.e2161bac). Contains modified Copernicus Climate Change Service information [2026]. Neither the European Commission nor ECMWF is responsible for any use that may be made of the Copernicus information or data it contains.',
    'المطر اليومي: <a class="more" href="https://www.chc.ucsb.edu/data/chirps3" target="_blank" rel="noopener">CHIRPS v3</a> (Climate Hazards Center, UC Santa Barbara)، CC BY 4.0.',
    'الارتفاعات (التوأم وخريطة المقاطع)، Copernicus DEM GLO-90: produced using Copernicus WorldDEM™-90 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved. The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM™-90.',
    'ملف الطقس القديم data/weather.csv (لا يدخل في أي رقم معروض): <a class="more" href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a>، أرشيف ERA5 (CC BY 4.0).',
    'صور الأمثلة وتدريب الكاشف: VPP v5 (<a class="more" href="https://doi.org/10.17632/bb7b8vtwry.5" target="_blank" rel="noopener">doi:10.17632/bb7b8vtwry.5</a>)، وصورة الوضع الآمن: CPRID v4 (<a class="more" href="https://doi.org/10.17632/t576ydh9v8.4" target="_blank" rel="noopener">doi:10.17632/t576ydh9v8.4</a>)، رخصة CC BY 4.0.',
  ],
  code: [
    'RF-DETR (Roboflow) وDINOv2-small (Meta) وTransformers.js وLPD-YuNet وPP-OCRv3 (OpenCV Zoo): Apache-2.0.',
    'YuNet وthree.js وonnxruntime-web: MIT، مع <a class="more" href="rased/vendor/ort/ThirdPartyNotices.txt" target="_blank" rel="noopener">إشعارات الطرف الثالث</a> لـonnxruntime-web.',
    'Leaflet: BSD-2-Clause.',
    'خطوط IBM Plex Sans Arabic وIBM Plex Mono وInter وNoto Naskh Arabic: OFL-1.1.',
    'نصوص التراخيص مع الملفات نفسها في مجلدات vendor/ وmodels/.',
  ],
};

/** Licence line for the Rased example photos (CC BY 4.0 attribution; owner, 2026-12-05). */
export const VPP_SOURCE_HTML = 'صور الأمثلة في راصد من مجموعة VPP (AlElaiwi وآخرون، جامعة الملك فيصل)، '
  + '<a class="more" href="https://doi.org/10.17632/bb7b8vtwry.5" target="_blank" rel="noopener">doi:10.17632/bb7b8vtwry.5</a>، رخصة '
  + '<a class="more" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>';

export const PITCH_AR ='من البلاغ إلى الإصلاح الصحيح بخطوات أقل: يرتّب صاهود أولويات الصيانة من بلاغات 940 المتكررة، ويوثّق راصد الحفرة بصورة الجوال مع اقتراح آلي يؤكده المفتش، ويقيس العمق بمسح ثلاثي الأبعاد (نسخة أولى)، مع سجل تدقيق لخطوات راصد.';
/**
 * «من التنبؤ إلى صيانة مبنية على الأدلة» (prompt 3): five steps, each with what it does today, its status chip (existing
 * chip styles) and who decides: an automatic suggestion is never shown as a human decision. Status as verified in the
 * Phase 0 audit (docs/audit/2026-12_audit.md): there is no supervisor screen, so the supervisor step is «بقرار بشري»
 * and never «يعمل الآن» (labels: owner, 2026-12-05). Repair verification on the server is «المرحلة القادمة» (a device-only trial exists in Rased).
 */
export const JOURNEY_STATE = { done: ['s-done', 'يعمل الآن'], manual: ['s-amanah', 'بقرار بشري'], trial: ['s-partial', 'نسخة أولى'], next: ['s-waiting', 'المرحلة القادمة'] };
export const JOURNEY = [
  { t: 'التنبؤ', d: 'يرتّب الأحياء كل ربع من بلاغات 940', st: ['done'], who: 'آلي، والمسؤول يعتمد', href: '#map' },
  { t: 'المفتش', d: 'يتوجّه للحي حسب الترتيب', st: ['manual'], who: 'قرار بشري', href: '#map' },
  { t: 'راصد', d: 'صورة + اقتراح آلي يؤكده المفتش + مسح ثلاثي الأبعاد من الجوال', st: ['done', 'trial'], stAr: [null, 'المسح: نسخة أولى'], who: 'اقتراح آلي، والمفتش يؤكد', href: '#rased' },
  { t: 'التقرير', d: 'الوكيل يكتب مسودة من أدوات القياس فقط، ويعتمدها المفتش', st: ['done'], who: 'مسودة آلية، والمفتش يعتمد', href: '#rased' },
  { t: 'المشرف', d: 'يعتمد الأولوية والمتابعة؛ التحقق من الإصلاح', st: ['manual', 'next'], stAr: [null, 'التحقق: المرحلة القادمة'], who: 'قرار بشري', href: null },
];
export const DISTINCT_LEAD_AR = 'صاهود لا يكتفي بأن يكشف، بل يُثبت:';
export const DISTINCT_AR = [
  'يرفض القياس إذا لم يجتز المسح بوابة الجودة، بدل أن يعطي رقمًا غير موثوق.',
  'يجمّد توقعاته قبل أن يرى النتائج، ويقارن نفسه علنًا بأبسط بديل.',
  'لا رقم في التقرير إلا من أداة قياس، والمفتش يعتمد.',
];
/** The impact table «مؤشر لكل ميزة»: the owner's values, every number read from its data file (none typed here). */
export function impactRows(im, fc, ct) {
  const p1 = (x) => `${(x * 100).toFixed(1)}%`;
  const cov = im?.classes?.road?.top20, sc = fc?.scans;      // data/real/impact-coverage-940.json: coverage@20%, four folds
  return [
    ['التنبؤ', 'نسبة بلاغات الطرق القادمة في أعلى 20% من الأحياء', cov ? `${p1(cov.forecast.mean)} (الربع السابق وحده ${p1(cov.last.mean)})<span class="sh-ev sh-dim"> (بين ${p1(cov.forecast.min)} و${p1(cov.forecast.max)} في الأرباع الأربعة المختبرة)</span>` : 'لا تتوفر بيانات بعد', 'سجل مجمّد كل ربع'],
    ['الكاشف', 'الحفر المقترحة / الإنذار الخاطئ', fc ? `${fmt(fc.pothole_photos_suggested)} من ${fmt(fc.pothole_photos)} / ${fmt(fc.no_pothole_false_alarms)} من ${fmt(fc.no_pothole_photos)} صورة بلا حفر` : 'لا تتوفر بيانات بعد', 'عيّنة ميدانية ثابتة'],
    ['القياس', 'المسوح المقبولة / أرقام خاطئة مقابل المتر', sc ? `${fmt(sc.accepted_with_tape)} من ${fmt(sc.scans_with_tape)} / ${sc.accepted_wrong_over_1cm === 0 ? 'صفر' : fmt(sc.accepted_wrong_over_1cm)}<span class="sh-ev sh-dim"> (${esc(sc.qualifier_ar)})</span>` : 'لا تتوفر بيانات بعد', '30 مسحًا مقابل المتر'],
    ['التقرير', 'أرقام غير صادرة من أداة', 'ممنوعة بالتصميم ومختبرة آليًا', 'مراجعة كل تقرير معتمد'],
    ['الإغلاق', 'وسيط زمن إغلاق بلاغ الطرق', ct ? `${fmt(Math.round(ct.baseline.median))} ${daysAr(Math.round(ct.baseline.median))}` : 'لا تتوفر بيانات بعد', 'مقارنة ببلدية لا تستخدم صاهود'],
  ];
}
export function journeyHtml(im, fc, ct) {
  const chip = (k, ar) => `<em class="sh-st ${JOURNEY_STATE[k][0]}" data-state="${k}">${ar || JOURNEY_STATE[k][1]}</em>`;
  return `<h3 class="am-h3" id="shJourneyH">من التنبؤ إلى صيانة مبنية على الأدلة <span class="sh-dim" lang="en" dir="ltr">From Prediction to Evidence-Based Maintenance</span></h3>
    <ol class="sh-path sh-jsteps" id="shJourneySteps">${JOURNEY.map((j, i) => `<li data-step="${i + 1}"><span class="sh-i">${i + 1}</span><b>${j.href ? `<a class="more" href="${j.href}">${j.t}</a>` : j.t}</b><span>${j.d}.</span>${j.st.map((k, n) => chip(k, j.stAr?.[n])).join('')}<span class="sh-dim sh-who">${j.who}</span></li>`).join('')}</ol>
    <p class="sh-dim" id="shJourneyCase">معرّف الحالة يربط خطواتها في راصد بسجل التدقيق.</p>
    <div class="sh-distinct" id="shDistinct"><h3 class="am-h3">ما الذي يميّز صاهود؟</h3><p>${DISTINCT_LEAD_AR}</p><ul class="sh-plain">${DISTINCT_AR.map((t) => `<li>${t}</li>`).join('')}</ul></div>
    <details class="sh-more sh-fold" id="shImpactFold"><summary>مؤشر لكل ميزة — التفاصيل والأرقام</summary>
    <div class="tw"><table id="shImpactTable"><caption class="sh-dim">مؤشر لكل ميزة</caption><thead><tr><th>الميزة</th><th>المؤشر</th><th>اليوم</th><th>في التجربة</th></tr></thead><tbody>${impactRows(im, fc, ct).map(([a, b, c, d]) =>
      `<tr><td><b style="font-weight:500">${a}</b></td><td>${b}</td><td>${c}</td><td>${d}</td></tr>`).join('')}</tbody></table></div></details>`;
}

function about() {
  const v = $('#v-about'); if (!v || !O || v.querySelector('#shQuality')) return;
  drop($('#probSec'));                    // budget table out; its figures are on the home screen or the map
  drop($('#caps')?.closest('.sec'));      // repeated the home screen's guide
  const pitch = $('#v-about .pitch p');
  if (pitch && pitch.textContent.trim() !== PITCH_AR) {
    pitch.textContent = PITCH_AR;
  }
  // reader path (owner, 2026-12-05): the before/after comparison under the pitch folds; it has no H2, so its summary
  // is its existing label «التحول المستهدف» + «— التفاصيل والأرقام» (the owner's rule for these folds)
  const shift = $('#v-about .pitch .shift');
  if (shift && !$('#shShiftFold')) fold([shift], `${shift.getAttribute('aria-label') || 'التحول المستهدف'} — التفاصيل والأرقام`, { id: 'shShiftFold' });
  const ph = $('#pilotHood');
  if (ph) ph.innerHTML = 'تُختار البلدية الفرعية مع فريق الأمانة من أعلى البلديات في بلاغات الطرق على <a class="more" href="#map">خريطة المخاطر</a>.';
  // one trial method across the product (IMPACT_MEASUREMENT.md, the dashboard): difference in differences
  for (const li of ph?.closest('.sec')?.querySelectorAll('li') || []) {
    // photo-only evidence gives no measurement (owner, 2026-12-02): the pilot documents cases by photo, measures by 3D scan
    if (/قياس حالات الحي بالجوال/.test(li.textContent)) li.textContent = 'توثيق حالات الحي بالجوال في راصد: صورة للكشف يؤكدها المفتش، ومسح ثلاثي الأبعاد لقياس العمق والمساحة؛ طلاب الكلية التقنية ومتطوعو الأمانة. اعتماد كل حالة وإغلاق إصلاحها، مع سجل تدقيق لكل خطوة.';
    if (/الربع نفسه من العام السابق/.test(li.textContent)) li.textContent = 'مقارنة الحي بثلاثة إلى خمسة أحياء مقارنة تُحدَّد قبل البدء، بفرق الفروق: (الحي بعد − قبل) − (المقارنة بعد − قبل)، مع عدد الإصلاحات المغلقة بقياسها.';
  }
  const secs = [...v.querySelectorAll(':scope > .sec')];
  const flowSec = $('.flow', v)?.closest('.sec');
  const goalsSec = secs.find((s) => /أهداف أمانة الأحساء/.test(s.querySelector('h2')?.textContent || ''));
  const goalSec = secs.find((s) => s.querySelector('.goal'));
  const pilotSec = ph?.closest('.sec');
  const mk = (id, html) => { const s = document.createElement('div'); s.className = 'sec sh-about'; if (id) s.id = id; s.innerHTML = html; return s; };

  const today = mk('shToday', `<h2>ماذا يعمل اليوم وماذا بعد</h2>
    <div id="shJourney" class="sh-journey"><p class="sub">جارٍ تحميل المسار…</p></div>
    <div class="sh-nextbox">
      <div class="sh-next"><details class="sh-more sh-fold" id="shNextFold"><summary><h3 class="am-h3" style="margin-top:0">ماذا بعد</h3></summary><ul class="sh-plain">
        <li>التنبؤ مقطعًا مقطعًا: يحتاج بلاغات بإحداثياتها.</li>
        <li>حسابات فردية وأدوار للمفتش والمشرف؛ المشرف يعتمد يدويًا اليوم.</li>
        <li>تقييم المقاولين وأسباب المواد: يحتاج سجلات الصيانة.</li>
      </ul></details></div>
    </div>
    <details class="sh-more" id="shTodayMore"><summary>التفاصيل: ما يعمل اليوم، مسار الشراكة، الالتزامات</summary>
    <div class="cols" style="margin-top:0">
      <div class="sh-now"><h3 class="am-h3" style="margin-top:0">يعمل اليوم</h3><ul class="sh-plain sh-ticks">
        <li>ترتيب أولوية الأحياء كل ربع من بلاغات 940 الحقيقية، مختبَر على أرباع لم يرها.</li>
        <li>تنبيهات مبكرة بإجراء وقائي، ولوحة للمسؤول.</li>
        <li>راصد: صورة الجوال مع اقتراح آلي لموضع الحفرة يؤكده المفتش، والعمق من مسح ثلاثي الأبعاد فقط.</li>
        <li>تقرير مسودة من أدوات القياس يعتمده المفتش، وسجل تدقيق مختوم بـ SHA-256، وملف PDF.</li>
      </ul></div>
    </div></details>`);
  const track = mk('shTrack', `<h2>صاهود في مسار حلول الحكومة الذكية</h2><p class="sub">ما يقدّمه اليوم في كل فئة من فئات المسار، وما بعده. لا أرقام لوقت موفَّر قبل قياسه.</p>
    <div class="tw"><table><thead><tr><th>فئة المسار</th><th>في صاهود اليوم</th><th>الخطوة التالية</th></tr></thead><tbody>${TRACK.map(([a, b, c]) => `<tr><td><b style="font-weight:500">${a}</b></td><td>${b}</td><td>${c}</td></tr>`).join('')}</tbody></table></div>`);
  const gov = mk('shGovern', `<h2>حوكمة البيانات والقرار</h2><p class="sub">ما يُطبَّق اليوم في المنصة.</p>
    <div class="tw"><table><thead><tr><th>المبدأ</th><th>كيف يُطبَّق</th></tr></thead><tbody>
      <tr><td><b style="font-weight:500">العدالة في الأولوية</b></td><td>الترتيب بعدد البلاغات يُعرض بجانبه ترتيب البلاغات لكل كيلومتر طريق، لأن الحي الذي يبلّغ أكثر لا يعني أنه الأسوأ. المقارنة في هذه الصفحة.</td></tr>
      <tr><td><b style="font-weight:500">الإنسان يقرر</b></td><td>المنصة ترتّب وتقيس، والمفتّش وحده يعتمد الحالة ويغلقها، باسمه.</td></tr>
      <tr><td><b style="font-weight:500">سجل تدقيق لا يُعدَّل بصمت</b></td><td>كل خطوة في حالة راصد (الالتقاط، التعديلات، القياس، الاعتماد، الإغلاق) مختومة بـ SHA-256 مع بصمة الخطوة السابقة، فأي تغيير يكسر السلسلة ويظهر.</td></tr>
      <tr><td><b style="font-weight:500">الصدق في البيانات</b></td><td>بيانات حقيقية فقط، وكل رقم مرة واحدة مع مصدره، وما لم يتوفر مكتوب «لا تتوفر بيانات بعد».</td></tr>
      <tr><td><b style="font-weight:500">صدق القياس</b></td><td>الصورة لا تعطي قياسًا ولا تقديرًا للخطورة: لا يقدّر راصد العمق من صورة. العمق من مسح ثلاثي الأبعاد، ولا يظهر إلا إذا اجتاز المسح بوابة الجودة.</td></tr>
      <tr><td><b style="font-weight:500">الخصوصية</b></td><td>تُطمس الوجوه واللوحات والنصوص تلقائيًا قدر الإمكان قبل أن تغادر الصورة الجهاز، ثم يراجع المفتّش الصورة ويطمس يدويًا ما فات. كاشف اللوحات مدرَّب على لوحات غير سعودية، واسترجاعه على اللوحات السعودية لم يُقَس بعد.</td></tr>
    </tbody></table></div>`);
  const q = qualityRows(O);
  const quality = mk('shQuality', `<h2>جودة البيانات</h2><p class="sub">ما طابقناه، وما ينقص، والجهة التي تملك كل نوع ناقص. أرقام حقيقية فقط.</p>
    <div class="tw"><table style="min-width:0"><tbody>${q.match.map(([k, val]) => `<tr><th scope="row">${k}</th><td>${val}</td></tr>`).join('')}</tbody></table></div>
    <h3 class="am-h3">بيانات ناقصة والجهة التي تملكها</h3>
    <div class="tw"><table><thead><tr><th>النوع</th><th>الجهة</th><th>الوضع</th></tr></thead><tbody>${q.missing.map(([a, b, c]) => `<tr><td><b style="font-weight:500">${a}</b></td><td>${b}</td><td>${c}</td></tr>`).join('')}</tbody></table></div>`);
  const sources = mk('shSources', `<h2>المصادر</h2><p class="sub">كل مصدر في المنصة، والجهة، والفترة، وأين يظهر.</p>
    <div class="tw"><table><thead><tr><th>البيانات</th><th>الجهة والمصدر</th><th>الفترة</th><th>أين تظهر</th></tr></thead><tbody>${SOURCES.map(([a, b, c, d]) => `<tr><td><b style="font-weight:500">${a}</b></td><td>${b}</td><td>${c}</td><td>${d}</td></tr>`).join('')}</tbody></table></div>
    <p class="am-cite" id="shVppSource">${VPP_SOURCE_HTML}</p>
    <details class="sh-more" id="shCredits"><summary>الإسناد والتراخيص</summary>
      <p class="am-cite"><b style="font-weight:500">البيانات</b></p><ul class="am-cite">${CREDITS.data.map((t) => `<li>${t}</li>`).join('')}</ul>
      <p class="am-cite"><b style="font-weight:500">المكتبات والنماذج</b></p><ul class="am-cite">${CREDITS.code.map((t) => `<li>${t}</li>`).join('')}</ul></details>
    <p class="am-cite"><a class="more" href="summary.html">ملخص المشروع في صفحة واحدة للطباعة</a></p>`);
  // the partnership path replaces the older «كيف تعمل المنظومة» diagram
  if (flowSec) { flowSec.id = 'shPartnership'; flowSec.classList.add('sh-about'); flowSec.innerHTML = partnershipHtml(); }
  ($('.pitch', v) || v.firstElementChild).after(today);
  const todayFold = today.querySelector('#shTodayMore');
  const opt = (u) => loadJSON(u).catch(() => null);
  Promise.all([opt(new URL('../../data/real/impact-coverage-940.json', import.meta.url).href), opt(new URL('../data/field-check.json', import.meta.url).href),
    opt(new URL('../../data/real/closure-time-940.json', import.meta.url).href)])
    .then(([im, fcheck, ct]) => { const j = today.querySelector('#shJourney'); if (j) j.innerHTML = journeyHtml(im, fcheck, ct); });
  // Closure time today (one place on the site): filled when its small JSON arrives; removed if it cannot load.
  // the seven commitments of the submission text against what works today (one section; removed if a file cannot load)
  const promises = mk('shPromises', '<p class="sub">جارٍ تحميل جدول الالتزامات…</p>');
  todayFold.append(...[flowSec, promises].filter(Boolean));
  // «عن المنظومة» in four groups (owner, 2026-12-05; mapping: ui_judges/about_mapping_B3.md): nothing removed, every
  // section keeps its H2, id and claim tag. Groups 2 and 3 are titled wrappers that are not .sec (no new tag).
  const grp = (id, title) => { const g = document.createElement('div'); g.className = 'sh-grp'; g.id = id; g.innerHTML = `<h2 class="sh-grp-h">${title}</h2>`; return g; };
  // B4: one small legend of the claim tags at the top of this page («تحليل» kept: renaming it would break the overview's word budget)
  const legend = document.createElement('p'); legend.className = 'sh-legend'; legend.id = 'shLegend';
  legend.innerHTML = `<span class="sh-claim c-real">${CLAIM_AR.real}</span> <span class="sh-claim c-analysis">${CLAIM_AR.analysis}</span> محسوب من البيانات <span class="sh-claim c-demo">${CLAIM_AR.demo}</span> <span class="sh-claim c-planned">${CLAIM_AR.planned}</span>`;
  today.before(legend);
  const real = (f) => loadJSON(new URL(`../../data/real/${f}`, import.meta.url).href);
  Promise.all(['central-db.json', 'forecast-940.json', 'causes-940.json', 'alerts-940.json', 'indicators-940.json'].map(real))
    .then(([db, fc, ca, al, ind]) => { promises.innerHTML = promisesHtml(db, fc, ca, al, ind); })
    .catch(() => drop(promises));
  const base = mk('shBaseline', '<p class="sub">جارٍ تحميل زمن الإغلاق…</p>');
  const evidence = grp('shGrpEvidence', 'الأدلة');
  today.after(evidence);
  evidence.append(base);
  Promise.all([loadJSON(new URL('../../data/real/closure-time-940.json', import.meta.url).href),
    loadJSON(new URL('../../data/real/satisfaction-closure.json', import.meta.url).href).catch(() => null)])
    .then(([ct, sat]) => { base.innerHTML = baselineHtml(ct, sat); })
    .catch(() => drop(base));
  const data = mk('shData', `<h2>البيانات والحوكمة</h2>
    <p class="sub">بيانات حقيقية فقط.</p>
    <details class="sh-more" id="shDataMore"><summary>التفاصيل: مصادر البيانات، الحوكمة، تصنيف كل معلومة، قاعدة البيانات المركزية، جودة البيانات، المصادر</summary>
    <p class="sub" id="shDataSources">بيانات حقيقية فقط: بلاغات 940 وتصاريح الحفريات من المنصة الوطنية للبيانات المفتوحة (أمانة الأحساء)، وشبكة الطرق من OpenStreetMap، والمطر من CHIRPS v3. لكل رقم مصدره، وما لم يتوفر مكتوب «لا تتوفر بيانات بعد».</p></details>`);
  const dataFold = data.querySelector('#shDataMore');
  // the central database: one section, filled when its small JSON arrives; removed if it cannot load
  const central = mk('shCentral', '<p class="sub">جارٍ تحميل قاعدة البيانات المركزية…</p>');
  loadJSON(new URL('../../data/real/central-db.json', import.meta.url).href)
    .then((db) => { central.innerHTML = centralHtml(db); })
    .catch(() => drop(central));
  dataFold.append(gov, mk('shClaims', claimsLegendHtml()), central, quality, sources);
  // fairness of the priority (audit F-20): the count beside reports per km of road; removed if its file cannot load
  const fair = mk('shFairness', '<p class="sub">جارٍ تحميل مقارنة الأولوية…</p>');
  base.after(fair);
  const trial = grp('shGrpTrial', 'التجربة مع الأمانة');
  evidence.after(trial);
  if (pilotSec) {
    trial.append(pilotSec);
    const pd = pilotSec.querySelector('details');
    if (pd) {
      pd.append(...[track, goalsSec, goalSec].filter(Boolean));
      const sm = pd.querySelector('summary'); if (sm) sm.textContent = 'التفاصيل: ما نحتاجه، مؤشرات النجاح، ما لا تشمله التجربة، تدفق البيانات، الشركاء، الحكومة الذكية، أهداف الأمانة، الهدف النهائي';
    } else trial.append(...[track, goalsSec, goalSec].filter(Boolean));
  } else trial.append(...[track, goalsSec, goalSec].filter(Boolean));
  trial.after(data);
  // links to the sources open the fold they sit in
  v.addEventListener('click', (e) => { if (e.target.closest('a[href="#shSources"]')) dataFold.open = true; });
  loadJSON(new URL('../../data/real/fairness-940.json', import.meta.url).href)
    .then((f) => { fair.innerHTML = fairnessHtml(f); })
    .catch(() => drop(fair));
  // planned («مخطط») rows have no real content
  v.querySelectorAll('tr').forEach((tr) => { if ([...tr.querySelectorAll('.sev.s-high')].some((s) => s.textContent.trim() === 'مخطط')) tr.remove(); });
  srcline('about', '<a class="more" href="#shSources">المصادر كاملة في هذه الصفحة</a>');
}

// ---------------------------------------------------------------- run
export async function run() {
  await css();
  const steps = [home, overview, purgeMap, dp, wireDp, causes, about, threeQ, readerPath];
  for (const f of steps) { try { f(); } catch (e) { console.warn('real-page', f.name, e); } }
  for (const s of ['#cPat', '#cChips', '#mapChips']) done($(s));
  document.querySelectorAll('.view > .srcline:not(.sh-srcline)').forEach((x) => x.remove());
  document.documentElement.classList.add('sh-real');
  window.__shReal = { dp, purgeMap, ready: true };
  // claim tags beside every section title; sections fill later (JSON, lazy views), so tag again whenever the page changes
  tagClaims();
  let t = 0;
  new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => tagClaims(), 250); }).observe(document.body, { childList: true, subtree: true });
}
if (typeof document !== 'undefined') run();
