// «سجل الطرق» (was «التوأم الرقمي»; renamed per board review C13, owner 2026-12-11): the road-asset panel inside the
// Rased section (sub-view #twinView). Code names keep «twin».
// Real data only: OpenStreetMap assets, Rased reports with a real GPS location (on this device),
// the Amanah's open data (municipality level), CHIRPS v3 rain. Anything without real data shows
// «لا تتوفر بيانات بعد» and what would be needed. Numbers come from js/twin-engine.js, the same
// engine the agent runs on the server (parity-tested).
import * as E from './twin-engine.js';
import { PENDING_INSPECTOR_AR } from './plausibility.js';
import * as CA from './causes.js';
import * as SH from './segment-history.js';
import { loadCases, contractorCode, CONTRACTOR_CODE_AR } from './case-record.js';

const BASE = new URL('../twin/v1/', import.meta.url);
const KEY_REPORTS = 'rased.reports.v1', KEY_REPAIRS = 'rased.twin.repairs.v1';
const $ = (s, root = document) => root.querySelector(s);
const NF = new Intl.NumberFormat('en-US');
const fmt = (v) => (v == null ? '—' : NF.format(v));
const Q_AR = { 1: 'الربع الأول', 2: 'الربع الثاني', 3: 'الربع الثالث', 4: 'الربع الرابع' };
const quarterAr = (q) => { const [y, n] = String(q).split('-Q'); return `${Q_AR[n] || n} ${y}`; };
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const TYPE_AR = { pavement: 'رصف الطريق', sidewalk: 'الرصيف', excavation_barrier: 'حواجز الحفريات' };
const REPAIR_AR = { surface_patch: 'ترقيع سطحي', hot_mix_patch: 'ترقيع بالخلطة الساخنة', full_depth_repair: 'إصلاح كامل العمق', sidewalk_repair: 'إصلاح رصيف', barrier_fix: 'إصلاح حاجز' };

let D = null;              // loaded twin: index, cfg, ids, files cache
let loading = null;
const ui = { type: 'pavement', muni: 'hofuf', query: '', asset: null };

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
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}, ...kids) {
  const n = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) n.setAttribute(k, v);
  for (const c of kids.flat()) if (c) n.append(c);
  return n;
}

/** The empty state every part shows without real data. */
function empty(missing, steps) {
  const box = el('div', { class: 'tw-empty', role: 'note' },
    el('p', { class: 'tw-empty-h', text: E.NO_DATA_AR }),
    missing ? el('p', { class: 'muted', text: missing }) : null);
  if (steps?.length) box.append(el('ol', { class: 'tw-steps' }, steps.map((s) => el('li', { text: s }))));
  return box;
}

// ---------------------------------------------------------------- data
/** fetch that retries a dropped connection (reset) or a 5xx up to `tries` times before giving up. */
export async function fetchRetry(url, opts, tries = 3, fetchFn = fetch) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetchFn(url, opts);
      if (r.ok || i >= tries || r.status < 500) return r;
    } catch (e) { if (i >= tries) throw e; }
    await new Promise((ok) => setTimeout(ok, 300 * (i + 1)));
  }
}

async function getJSON(rel) {
  const r = await fetchRetry(new URL(rel, BASE), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${rel} ${r.status}`);
  return r.json();
}

export async function load() {
  if (D) return D;
  if (!loading) {
    loading = (async () => {
      const index = await getJSON('index.json');
      const cfg = await getJSON('config.json');
      const base = `${index.hierarchy.region.code}/${index.hierarchy.amanah.key}/`;
      const ids = await getJSON(`${base}pavement-index.json`);
      D = { index, base, ids, files: {},
        cfg: { standard: cfg.condition_standard, importance: cfg.importance, params: cfg.twin_params, asset_types: cfg.asset_types },
        ctx: { asof: index.asof, climate: index.climate, municipalities: index.municipalities, open_data: index.open_data, model: index.model, imports: {} } };
      return D;
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

export async function assetsOf(type, muni) {
  const key = `${type}-${muni}`;
  if (!(key in D.files)) {
    const rel = `${D.base}${key}.json`;
    D.files[key] = D.index.files[rel] ? (await getJSON(rel)).assets : [];
  }
  return D.files[key];
}

function readJSON(key, fallback) {
  try { const v = JSON.parse(localStorage.getItem(key) || ''); return v ?? fallback; } catch { return fallback; }
}
/** This device's Rased reports that carry a real GPS location (demo locations never enter). */
export const deviceReports = () => (Array.isArray(readJSON(KEY_REPORTS, [])) ? readJSON(KEY_REPORTS, []) : []).filter(E.isRealReport);
const deviceRepairs = (id) => ((readJSON(KEY_REPAIRS, {}) || {})[id] || []);

// ---------------------------------------------------------------- locating
/** Nearest pavement segment on the page's own road lines (window.SEGS, same order as the twin). */
function locatePavement(lat, lon) {
  const rows = window.SEGS?.rows;
  if (!rows || !D) return null;
  const cands = [];
  rows.forEach((row, i) => { const p = row[0][0]; if (Math.abs(p[0] - lat) < 0.03 && Math.abs(p[1] - lon) < 0.03) cands.push([String(i), row[0]]); });
  const hit = E.locate(lat, lon, cands, D.cfg.params.locate.max_distance_m);
  if (!hit) return null;
  const [id, muni] = D.ids[Number(hit.id)];
  return { id, muni, distance_m: hit.distance_m };
}

async function locateSidewalk(lat, lon) {
  const all = [];
  for (const mk of Object.keys(D.index.municipalities)) all.push(...await assetsOf('sidewalk', mk));
  const hit = E.locate(lat, lon, all.map((a) => [a.id, a.geom]), D.cfg.params.locate.max_distance_m);
  return hit ? { ...hit, muni: all.find((a) => a.id === hit.id).muni } : null;
}

/** Road centrelines near a point, for map matching (js/case-record.js matchSegment): [{id, osm, name, line}].
    `id` is the twin's stable segment id («S<OSM way id>-<part>») and `osm` the OSM way it was cut from. */
export function pavementCandidates(lat, lon, deg = 0.004) {
  const S = window.SEGS, out = [];
  if (!S?.rows || !D) return out;
  S.rows.forEach((row, i) => {
    if (!row[0].some((p) => Math.abs(p[0] - lat) < deg && Math.abs(p[1] - lon) < deg)) return;
    const id = D.ids[i][0], m = /^S(\d+)-/.exec(id);
    out.push({ id, osm: m ? `w${m[1]}` : null, name: S.names?.[row[4]] ?? null, line: row[0] });
  });
  return out;
}

/** Nearest pavement segment {id, muni, distance_m} at a location, once the twin is loaded. */
export function locatePavementAt(lat, lon) { return locatePavement(lat, lon); }
/** The asset's OSM name, or its class and place («طريق محلي رئيسي · حي النعاثل»). */
export function displayName(a) { return E.displayName(a, D.cfg); }

/** The twin link the agent bundle may carry: an asset found from a real GPS fix, or the place a
 *  public post names. The location itself never leaves the phone. */
export async function twinLinkFor(state) {
  try {
    await load();
    if (state.gps && !state.gps.demo) {
      const hit = locatePavement(state.gps.lat, state.gps.lon);
      if (hit) return { asset_id: hit.id };
    }
    const pl = state.demo?.place;
    if (pl?.source && pl.level === 'amanah') return { place: { level: 'amanah', source: pl.source } };
    if (pl?.muni && pl?.source) return { place: { muni: pl.muni, hood: pl.hood || null, source: pl.source } };
  } catch { /* the twin is optional for the agent */ }
  return null;
}

// ---------------------------------------------------------------- charts (single series: one hue, hover titles, table view)
function barChart({ values, labels, titles, extra, unit, aria }) {
  const W = 560, H = 180, padB = 34, padT = 14, n = values.length + (extra ? 1 : 0);
  const max = Math.max(...values.filter((v) => v != null), extra ? extra.hi : 0) || 1;
  const bw = Math.min(40, (W - 16) / n - 10), step = (W - 16) / n;
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  const g = svg('svg', { viewBox: `0 0 ${W} ${H}`, class: 'tw-chart', role: 'img', 'aria-label': aria, dir: 'ltr' });
  g.append(svg('line', { x1: 8, x2: W - 8, y1: H - padB, y2: H - padB, class: 'tw-axis' }));
  values.forEach((v, i) => {
    const x = 8 + i * step + (step - bw) / 2;
    if (v != null) {
      const top = y(v), h = H - padB - top, rr = Math.min(4, h / 2);
      const path = `M${x},${H - padB} V${top + rr} Q${x},${top} ${x + rr},${top} H${x + bw - rr} Q${x + bw},${top} ${x + bw},${top + rr} V${H - padB} Z`;
      g.append(svg('path', { d: path, class: `tw-bar${titles?.[i]?.partial ? ' partial' : ''}` }, svg('title', {}, document.createTextNode(titles?.[i]?.text || `${labels[i]}: ${fmt(v)} ${unit}`))));
    }
    const [a, b] = String(labels[i]).split('\n');
    g.append(svg('text', { x: x + bw / 2, y: H - padB + 14, class: 'tw-tick' }, document.createTextNode(a)));
    if (b) g.append(svg('text', { x: x + bw / 2, y: H - padB + 27, class: 'tw-tick' }, document.createTextNode(b)));
  });
  if (extra) {
    const i = values.length, x = 8 + i * step + (step - bw) / 2;
    g.append(svg('rect', { x, y: y(extra.hi), width: bw, height: Math.max(2, y(extra.lo) - y(extra.hi)), rx: 3, class: 'tw-range' },
      svg('title', {}, document.createTextNode(extra.title))));
    g.append(svg('line', { x1: x - 3, x2: x + bw + 3, y1: y(extra.mean), y2: y(extra.mean), class: 'tw-mean' }));
    const [a, b] = String(extra.label).split('\n');
    g.append(svg('text', { x: x + bw / 2, y: H - padB + 14, class: 'tw-tick' }, document.createTextNode(a)));
    if (b) g.append(svg('text', { x: x + bw / 2, y: H - padB + 27, class: 'tw-tick' }, document.createTextNode(b)));
  }
  return g;
}

function tableView(caption, head, rows) {
  return el('details', { class: 'tw-table' }, el('summary', { text: 'عرض الأرقام جدولًا' }),
    el('div', { class: 'table-wrap' }, el('table', { class: 'cases' }, el('caption', { class: 'sr-only', text: caption }),
      el('thead', {}, el('tr', {}, head.map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, rows.map((r) => el('tr', {}, r.map((c) => el('td', { text: c }))))))));
}

const qLabel = (q) => { const [y, n] = String(q).split('-Q'); return `ر${n}\n${y}`; };

// ---------------------------------------------------------------- area (open data, municipality level)
function renderArea() {
  const box = $('#twArea');
  const mi = D.index.municipalities[ui.muni];
  const head = el('div', { class: 'tw-area-head' },
    el('h2', { class: 'h3', text: `بلدية ${mi.ar}` }),
    el('p', { class: 'muted', text: `${fmt(mi.segments)} مقطع طريق (${fmt(mi.network_km)} كم من OpenStreetMap)، و${fmt(mi.sidewalks)} رصيفًا مسجّلًا في OpenStreetMap.` }));
  const area = E.areaContext({ type: 'pavement', muni: ui.muni }, D.ctx);
  if (!area.available) { box.replaceChildren(head, empty(area.missing_ar)); return; }
  const fc = area.forecast;
  // one basis: the neighbourhoods' observed quarters and the forecast published on the site (forecast-940.json)
  const qs = fc?.quarters || [], rr = fc?.series || [];
  const chart = barChart({
    values: rr, labels: qs.map(qLabel), unit: 'بلاغ',
    titles: qs.map((q, i) => ({ partial: false, text: `${quarterAr(q)}: ${fmt(rr[i])} بلاغ في أحياء البلدية` })),
    extra: fc?.mean != null ? { lo: 0, mean: fc.mean, hi: fc.mean, label: qLabel(fc.target), title: `المتوقع ${quarterAr(fc.target)}: نحو ${fmt(fc.mean)} بلاغ (التوقع المنشور، ${fc.method_ar})` } : null,
    aria: `بلاغات الطرق في أحياء بلدية ${mi.ar} لكل ربع، والتوقع المنشور`,
  });
  const facts = el('dl', { class: 'tw-facts' },
    fc?.mean != null ? el('div', {}, el('dt', { text: `بلاغات الطرق في أحيائها، ${quarterAr(fc.last_complete)}` }), el('dd', { class: 'num', text: fmt(fc.last_quarter_reports) })) : null,
    fc?.mean != null ? el('div', {}, el('dt', { text: `المتوقع، ${quarterAr(fc.target)}` }), el('dd', { class: 'num', text: `نحو ${fmt(fc.mean)}` }),
      el('dd', { class: 'muted small', text: `التوقع المنشور على الموقع (${fc.method_ar})؛ أداة لترتيب الأولوية لا لتقدير العدد: خطأ العدد في الاختبار ${Math.round((fc.wape ?? 0) * 100)}%` })) : null,
    area.permits ? el('div', {}, el('dt', { text: 'تصاريح الحفريات (2025 – منتصف 2026)' }), el('dd', { class: 'num', text: fmt(area.permits.permits) }),
      el('dd', { class: 'muted small', text: `${fmt(area.permits.trench_km)} كم أطوال حفر` })) : null);
  box.replaceChildren(head, facts, el('figure', { class: 'tw-fig' }, chart,
    el('figcaption', { class: 'muted small' }, `بلاغات 940 فئة «الطرق والأرصفة» في أحياء البلدية المعروفة: البيانات نفسها التي يتنبأ منها الموقع. المصدر: ${area.source}. `,
      `العمود الأخير التوقع المنشور على الموقع لـ${fc?.target ? quarterAr(fc.target) : 'الربع المستهدف'}.`)),
  tableView('بلاغات الطرق لكل ربع', ['الربع', 'البلاغات'], qs.map((q, i) => [quarterAr(q), fmt(rr[i])])));
}

// ---------------------------------------------------------------- asset list
async function renderList() {
  const box = $('#twList');
  const at = D.cfg.asset_types.types[ui.type];
  if (ui.type === 'excavation_barrier') {
    const reps = deviceReports().filter((x) => E.reportType(x) === 'excavation_barrier');
    box.replaceChildren(el('h2', { class: 'h3', text: 'حواجز الحفريات' }),
      reps.length ? el('ul', { class: 'tw-plain' }, reps.map((x) => el('li', { text: `${x.created_at.slice(0, 10)} · ${x.lat.toFixed(5)}، ${x.lon.toFixed(5)}` })))
        : empty('لا بلاغات حواجز حفريات بموقع حقيقي على هذا الجهاز. سجّل رصدًا من الأسفل.'));
    void at; // the detector status stays in the config; the kind is not detected yet, so it is not shown
    return;
  }
  const assets = await assetsOf(ui.type, ui.muni);
  const reps = deviceReports().filter((x) => E.reportType(x) === ui.type);
  const q = ui.query.trim();
  const shown = q ? assets.filter((a) => (a.name || '').includes(q) || (a.hood || '').includes(q)) : assets;
  const states = shown.map((a) => E.assetState(a, reps.filter((x) => near(x, a)), deviceRepairs(a.id), D.ctx, D.cfg));
  const ranked = E.rank(states, 15);
  const withEv = states.filter((s) => s.priority.available).length;
  box.replaceChildren(
    el('h2', { class: 'h3', text: `${TYPE_AR[ui.type]} في البلدية` }),
    el('p', { class: 'muted', text: `${fmt(shown.length)} أصلًا${q ? ` يطابق «${q}»` : ''}. ${withEv ? `${fmt(withEv)} منها عليها بلاغات راصد بموقع حقيقي وتتقدّم الترتيب.` : 'لا بلاغات راصد بموقع حقيقي عليها بعد، فالترتيب حسب الأهمية فقط (سياسة).'}` }),
    ranked.length ? el('div', { class: 'table-wrap' }, el('table', { class: 'cases tw-rank' },
      el('thead', {}, el('tr', {}, ['', 'الأصل', 'الحي', 'الأولوية', 'الأهمية', 'بلاغات'].map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, ranked.map((r) => el('tr', {},
        el('td', { class: 'num', text: r.rank }),
        el('td', {}, el('button', { type: 'button', class: 'linkish', text: E.displayName(r, D.cfg), onclick: () => openAsset(r.asset_id) }),
          el('span', { class: 'muted small tw-id', dir: 'ltr', text: ` ${r.asset_id}` })),
        el('td', { text: r.hood_ar || r.hood || '—' }), el('td', { text: r.priority_ar || '—' }), el('td', { class: 'num', text: r.importance }),
        el('td', { class: 'num', text: r.open_reports })))))) : empty('لا أصول مطابقة.'));
}

const near = (rep, a) => {
  const line = a.geom || (a.i != null && window.SEGS?.rows?.[a.i]?.[0]) || [a.mid];
  return E.pointLineM([rep.lat, rep.lon], line) <= D.cfg.params.locate.max_distance_m;
};

// ---------------------------------------------------------------- one asset
export async function findAsset(id) {
  for (const t of ['pavement', 'sidewalk']) {
    for (const mk of Object.keys(D.index.municipalities)) {
      if (t === 'pavement' && !id.startsWith('S')) continue;
      const a = (await assetsOf(t, mk)).find((x) => x.id === id);
      if (a) return a;
    }
  }
  return null;
}

async function openAsset(id) {
  const a = await findAsset(id);
  if (!a) return;
  ui.asset = a;
  renderAsset();
  $('#twAsset').scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  $('#twAssetH')?.focus({ preventScroll: true });
}

/** The asset's live state from this device's real-location reports and recorded repairs. */
export function assetStateFor(a) {
  const all = deviceReports();
  const reps = all.filter((x) => E.reportType(x) === a.type && near(x, a));
  const nearby = all.filter((x) => !reps.includes(x));
  return E.assetState(a, reps, deviceRepairs(a.id), D.ctx, D.cfg, nearby);
}

function block(title, ...kids) { return el('section', { class: 'tw-block' }, el('h3', { class: 'tw-h', text: title }), ...kids); }

function renderAsset() {
  renderAssetCard($('#twAsset'), ui.asset, { prefix: 'tw', withMap: true, printBox: $('#twPrint'), rerender: renderAsset });
}

/**
 * The twin card for one asset into any container (the Rased panel, or the drawer on the SAHOOD
 * risk map). opts: {prefix: id prefix, withMap: draw the small map, printBox: element for the
 * evidence report, rerender: called after a recorded repair changes the state}.
 */
export function renderAssetCard(box, a, { prefix = 'tw', withMap = true, printBox = null, rerender = null } = {}) {
  const st = assetStateFor(a), cfg = D.cfg;
  const clsAr = cfg.importance.class_ar[a.cls] || a.cls;
  const muniAr = D.index.municipalities[a.muni]?.ar || '';
  const head = el('header', { class: 'tw-asset-head' },
    el('h2', { class: 'h3', id: `${prefix}AssetH`, tabindex: '-1', text: E.displayName(a, cfg) }),
    el('p', { class: 'muted', text: [st.asset_type_ar, clsAr, a.hood_ar || a.hood, muniAr, `${fmt(a.len_m)} م`].filter(Boolean).join(' · ') }));
  const summary = el('p', { class: 'tw-summary' }, summaryOf(a, st, cfg).join(' '));
  const mapBox = withMap ? el('div', { class: 'tw-map', id: `${prefix}Map`, role: 'img', 'aria-label': 'موقع الأصل على الخريطة' }) : null;

  const imp = st.importance;
  const impB = block('الأهمية', el('p', { class: 'tw-big num', text: `${imp.score} / 100` }),
    el('p', { class: 'muted small', text: `لماذا: ${importanceWhy(imp, clsAr) || 'تصنيف الطريق وحده'}. سياسة يعتمدها المهندس.` }));

  const p = st.priority;
  const priB = block('الأولوية', p.available
    ? el('div', {}, el('p', { class: 'tw-big', text: p.level_ar }),
      p.days ? el('p', { text: `أصلح خلال ${p.days[0]}–${p.days[1]} يومًا (${p.days_source})` }) : none('مدة الإصلاح تحتاج اتفاقية مستوى الخدمة من الأمانة.'))
    : none('تمتلئ ببلاغ من راصد بموقع حقيقي على هذا المقطع.'));

  const hist = block('السجل والتغيّرات', st.history.length
    ? el('div', {}, el('ol', { class: 'tw-timeline' }, st.flags.map((f) => {
      const r = st.reports.find((x) => x.id === f.report_id);
      return el('li', {}, el('time', { datetime: r.created_at.slice(0, 10), text: r.created_at.slice(0, 10) }),
        el('span', { text: ` ${r.damage_class === 'subsurface_void' ? 'تجويف' : r.severity ? `خطورة ${r.severity}` : `${r.damage_class} · ${PENDING_INSPECTOR_AR}`}` }),
        f.flags.map((x) => el('span', { class: `tw-flag f-${x.flag}`, text: x.ar })));
    })))
    : none('يمتلئ ببلاغات راصد بموقع حقيقي على هذا المقطع.'));

  const causes = block('الأسباب المرجّحة (بالأدلة)', st.root_causes.length
    ? el('ul', { class: 'tw-plain' }, st.root_causes.map((x) => el('li', {}, el('b', { text: x.ar }),
      el('ul', { class: 'tw-ev' }, x.evidence.map((e) => el('li', { class: 'muted small', text: `${e.source}: ${e.ar}${e.ids ? ` (${e.ids.join('، ')})` : ''}` }))))))
    : none('تُذكر حين يوجد دليل: بلاغ متكرر، أو حفرية قريبة، أو انخفاض موثّق.'));

  const ce = E.contractorEvidence(st);
  const contr = block('المقاولون (من الأدلة فقط)', ce.available
    ? el('ul', { class: 'tw-plain' }, ce.attributed.map((x) => el('li', { text: `${contractorCode(x.contractor) || 'مقاول بلا رمز مستعار'} · ${REPAIR_AR[x.treatment] || x.treatment || ''} · ${x.repair_date || ''} · بلاغات «داخل ترقيع» بعده: ${x.failed_repair_reports_after.length}` })))
    : none('يحتاج سجل إصلاح حقيقي برمز المقاول المستعار.'));

  const repairs = block('آخر إصلاح معروف', st.repairs.length
    ? el('ul', { class: 'tw-plain' }, st.repairs.map((x) => el('li', { text: `${x.date} · ${REPAIR_AR[x.treatment] || x.treatment}${contractorCode(x.contractor) ? ` · ${contractorCode(x.contractor)}` : ''} · المصدر: ${x.source}` })))
    : none('يحتاج سجل إصلاح من الأمانة أو مسجّلًا هنا (التفاصيل الفنية).'));

  const rw = E.repairWindow(a, st.reports.filter((x) => st.open_report_ids.includes(x.id)), D.ctx, cfg);
  const cl = D.index.climate;
  const rain = barChart({ values: cl.months.map((m) => m.rain_mm), labels: cl.months.map((m) => String(m.m)), unit: 'مم',
    titles: cl.months.map((m) => ({ text: `${MONTHS_AR[m.m - 1]}: ${m.rain_mm} مم في المتوسط (${m.years} سنوات)` })), aria: 'متوسط المطر الشهري في الأحساء' });
  const win = block('نافذة الإصلاح',
    rw.available ? el('p', { text: rw.rain_ar || '' }) : none(rw.missing_ar),
    rw.available ? el('dl', { class: 'tw-kv' },
      el('dt', { text: 'تحوّل الضرر إلى كامل العمق' }), el('dd', {}, rw.progression.available === false ? E.NO_DATA_AR : `${rw.progression.months[0]}–${rw.progression.months[1]} شهر (${rw.progression.source})`),
      el('dt', { text: 'ساعات منخفضة الحركة' }), el('dd', {}, rw.low_traffic.available === false ? E.NO_DATA_AR : rw.low_traffic),
      el('dt', { text: 'التوفير بالإصلاح الآن' }), el('dd', {}, rw.saving_sar ? `${fmt(rw.saving_sar[0])}–${fmt(rw.saving_sar[1])} ريال` : E.NO_DATA_AR)) : null,
    el('figure', { class: 'tw-fig' }, rain, el('figcaption', { class: 'muted small', text: `${cl.rainy_definition_ar} المصدر: ${cl.source}، ${cl.period[0]} إلى ${cl.period[1]}.` })));

  const scen = block('ماذا لو', scenarioControls(a, st, prefix));

  // technical details, collapsed: the standard and its import steps, the importance weights, repair entry, sources
  const c = st.condition;
  const cond = block('حالة الأصل (تقدير من بلاغات راصد)', c.available
    ? el('div', {}, el('p', { class: 'tw-big num', text: c.pci[1] == null ? `${c.pci[0]}` : `${c.pci[0]}–${c.pci[1]}` }),
      el('p', { text: `${c.band_ar} · ثقة ${c.confidence_ar}` }), el('p', { class: 'muted small', text: c.range_note_ar }))
    : empty(c.missing_ar, c.needs));
  const weights = block('أوزان الأهمية',
    el('ul', { class: 'tw-parts' }, imp.parts.map((x) => el('li', {}, el('span', { text: x.count == null ? x.ar : `${x.ar}: ${x.count}` }),
      el('span', { class: 'tw-meter', style: `--v:${Math.min(1, x.value / 0.55)}`, 'aria-hidden': 'true' }), el('span', { class: 'num', text: `+${Math.round(x.value * 100)}` })))),
    el('p', { class: 'muted small', text: `${imp.status}. ضمن ${imp.radius_m} م. ${imp.coverage_note_ar}` }),
    p.available ? el('p', { class: 'muted small', text: `${p.formula} = ${p.index} (سياسة)` }) : null);
  const entry = block('تسجيل إصلاح', repairForm(a, prefix, () => (rerender ? rerender() : renderAssetCard(box, a, { prefix, withMap, printBox, rerender }))),
    el('p', { class: 'muted small', text: 'يُنسب الضرر لمقاول فقط عبر سجل إصلاح حقيقي (مستورد أو مسجّل هنا) وبلاغ «داخل ترقيع سابق».' }));
  const rainTable = block('المطر الشهري (جدول)', tableView('متوسط المطر الشهري', ['الشهر', 'مم'], cl.months.map((m) => [MONTHS_AR[m.m - 1], String(m.rain_mm)])),
    el('p', { class: 'muted small', text: `المصادر: OpenStreetMap ${a.osm || ''} (ODbL)، و${cl.source}، والمنصة الوطنية للبيانات المفتوحة (أمانة الأحساء).` }));
  const tech = el('details', { class: 'tw-tech' }, el('summary', { text: 'التفاصيل الفنية' }),
    el('div', { class: 'tw-grid' }, cond, weights, entry, rainTable));

  const actions = el('div', { class: 'row' },
    el('button', { type: 'button', class: 'btn primary', text: 'تقرير الأدلة (PDF)', onclick: () => printReport(a, st, rw, printBox || box.querySelector('.tw-print') || box.appendChild(el('div', { class: 'tw-print', 'aria-hidden': 'true' }))) }));
  // The neighbourhood's real 940 road reports (open data, neighbourhood level; never spread to streets).
  const hoodB = block('بلاغات الحي (940)', el('p', { class: 'muted small', text: 'جارٍ التحميل…' }));
  hoodReports(a).then((h) => hoodB.replaceChildren(hoodB.firstChild, ...h)).catch(() => hoodB.replaceChildren(hoodB.firstChild, none('تعذّر تحميل بلاغات الأحياء.')));
  hist.querySelector('h3').textContent = 'التغيّرات من بلاغات راصد';
  // Digital repair history of this segment: recorded Rased cases map-matched to it (js/segment-history.js)
  const tl = SH.segmentTimeline(a.id, loadCases()), dc = SH.dataConfidence(a.id, loadCases());
  const histB = block('السجل الرقمي للمقطع', tl.length
    ? el('div', {}, el('p', { class: 'small', text: `${dc.cases} حالة، ${dc.repairs} إصلاح، ${dc.recurrences} تكرار بعد إصلاح · ثقة البيانات: ${dc.level_ar} (${dc.why_ar.join('، ')})` }),
      el('ol', { class: 'tw-timeline sh-hist' }, tl.map((e) => el('li', { 'data-kind': e.kind }, el('time', { datetime: e.at, text: String(e.at).slice(0, 10) }),
        el('span', { text: ` ${SH.EVENT_AR[e.kind]} · ${e.ar}` }), el('span', { class: 'muted small', dir: 'ltr', text: ` ${e.case_id.slice(0, 8)}` })))))
    : none('يمتلئ من حالات راصد المسجّلة بموقع GPS على هذا المقطع: الحالة، أمر العمل، الإصلاح، مقارنة راصد، قرار المهندس.'),
    el('ul', { class: 'muted small tw-plain' }, SH.NOT_ON_SEGMENT_AR.map((t) => el('li', { text: t }))));
  histB.classList.add('tw-hist');
  // Probable cause (rule-based, never certain): the segment's own Rased evidence with its neighbourhood's open-data card.
  const pcB = block('السبب المحتمل', el('p', { class: 'muted small', text: 'جارٍ التحميل…' }));
  pcB.classList.add('tw-pc');
  CA.loadCauses().then((doc) => {
    const pc = CA.probableCause(st.root_causes, CA.hoodCardOf(doc, a.muni, a.hood));
    const d = el('div', { class: 'pc-card' }); d.innerHTML = CA.cardHtml(pc, doc.period_ar);
    pcB.replaceChildren(pcB.firstChild, d);
  }).catch(() => pcB.replaceChildren(pcB.firstChild, none('تعذّر تحميل بطاقات الأسباب المحتملة.')));

  // The card keeps only: the name, the importance and why, the neighbourhood's real reports, and the change
  // flags from real Rased reports. The priority, causes, contractors, repairs, repair window, «ماذا لو» and the
  // PCI/engineering details stay in the code (and in the evidence report) but are not shown (owner, 2026-12-01).
  void priB; void causes; void contr; void repairs; void win; void scen; void tech;
  box.hidden = false;
  box.replaceChildren(head, summary, ...(mapBox ? [mapBox] : []), el('div', { class: 'tw-grid' }, impB, hoodB, pcB, histB, hist), actions);
  if (mapBox) drawMap(mapBox, a, st);
  return st;
}

let hoodsPromise = null;
/** The neighbourhood of an asset in the real 940 file: its road reports per quarter, or why it has none. */
async function hoodReports(a) {
  hoodsPromise ||= getJSON(`${D.base}hoods-940.json`);
  const HL = await hoodsPromise;
  const name = a.hood_ar || a.hood;
  const norm = (s) => String(s || '').replace(/^(حي|بلدة|قرية)\s+/, '').replace(/^ال/, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, '');
  const h = name ? HL.hoods.find((x) => norm(x.name) === norm(name) || norm(x.name940) === norm(name)) : null;
  if (!h) return [none(name ? `الحي «${name}» غير مطابق في بلاغات 940 المفتوحة.` : 'لا حي معروف لهذا المقطع في OpenStreetMap.')];
  const qi = HL.quarters.indexOf(HL.partial) > 0 ? HL.quarters.indexOf(HL.partial) - 1 : HL.quarters.length - 1;
  const prev = h.road.slice(0, qi), mean = prev.length ? prev.reduce((s, x) => s + x, 0) / prev.length : null;
  return [
    el('p', { class: 'tw-big num', text: fmt(h.road[qi]) }),
    el('p', { text: `بلاغ طرق وأرصفة في ${h.name940 || h.name}، ${HL.quarters_ar[qi]}${mean != null ? `؛ متوسط أرباعه السابقة ${fmt(Math.round(mean))}` : ''}.` }),
    el('p', { class: 'muted small', text: `${HL.source_ar}. ${HL.no_xy_ar}.` }),
  ];
}

/** One line for an item without real data: «لا تتوفر بيانات بعد» and what data would fill it. */
function none(what) {
  return el('p', { class: 'tw-none' }, el('b', { text: E.NO_DATA_AR }), what ? ` — ${what}` : '');
}

/** The importance score's reasons in words, strongest first. */
function importanceWhy(imp, clsAr) {
  return imp.parts.filter((x) => x.value > 0).sort((x, y) => y.value - x.value).slice(0, 3)
    .map((x) => (x.key === 'class' ? `تصنيفه ${clsAr}` : `${x.count} ${x.ar} ضمن ${imp.radius_m} م`)).join('، ');
}

/** Two or three plain sentences: what and where, why it matters, and what the evidence says. */
function summaryOf(a, st, cfg) {
  const clsAr = cfg.importance.class_ar[a.cls] || a.cls, imp = st.importance;
  const place = [a.hood_ar || a.hood, D.index.municipalities[a.muni]?.ar].filter(Boolean).join('، ');
  const out = [`${a.type === 'sidewalk' ? 'رصيف' : 'مقطع طريق'} ${clsAr} بطول ${fmt(a.len_m)} م${place ? ` في ${place}` : ''}.`];
  const why = importanceWhy(imp, clsAr);
  out.push(`أهميته ${imp.score} من 100${why ? ` (${why})` : ''}.`);
  const n = st.reports.length, ar = st.area;
  let ev = n ? `عليه ${fmt(n)} ${n === 1 ? 'بلاغ' : 'بلاغات'} من راصد بموقع حقيقي${st.priority.available ? `، والأولوية ${st.priority.level_ar}` : ''}.`
    : 'لا بلاغات من راصد بموقع حقيقي عليه بعد، فلا أولوية ولا حالة رصف محسوبة له.';
  const rr = ar?.available && Array.isArray(ar.road_reports) ? ar.road_reports : null;
  if (rr && rr.length >= 2) ev += ` وفي بلدية ${ar.muni_ar} ${fmt(rr[rr.length - 2])} بلاغ طرق في ${quarterAr(ar.quarters[ar.quarters.length - 2])} (بيانات مفتوحة، على مستوى البلدية).`;
  out.push(ev);
  return out;
}

function scenarioControls(a, st, prefix = 'tw') {
  const out = el('div', { class: 'tw-scen-out', 'aria-live': 'polite' });
  const delay = el('input', { type: 'range', min: '0', max: String(D.cfg.params.scenarios.max_delay_months), value: '3', id: `${prefix}Delay`, dir: 'ltr' });
  const delayOut = el('output', { for: `${prefix}Delay`, class: 'num', text: '3 أشهر' });
  const repair = el('select', { id: `${prefix}Repair` }, ['none', 'surface_patch', 'hot_mix_patch', 'full_depth_repair'].map((k) => el('option', { value: k, text: k === 'none' ? 'بلا إصلاح' : REPAIR_AR[k] })));
  const rainy = el('input', { type: 'checkbox', id: `${prefix}Rainy` }), permit = el('input', { type: 'checkbox', id: `${prefix}Permit` });
  const run = () => {
    const n = Number(delay.value);
    delayOut.textContent = n === 1 ? 'شهر واحد' : n === 2 ? 'شهران' : `${n} ${n >= 3 && n <= 10 ? 'أشهر' : 'شهرًا'}`;
    const s = E.scenario(a, st.reports.filter((x) => st.open_report_ids.includes(x.id)), D.ctx, D.cfg,
      { delay_months: n, repair: repair.value, rainy: rainy.checked ? true : null, permit: permit.checked });
    const rows = [];
    const f = s.area_forecast;
    rows.push(['بلاغات الطرق المتوقعة في البلدية', f.available === false ? f.missing_ar : `نحو ${fmt(f.mean)} في ${quarterAr(f.target)} (التوقع المنشور، ${f.level_ar})`]);
    if (s.season_effect) rows.push(['أثر الموسم الشتوي', s.season_effect.available === false ? s.season_effect.missing_ar : E.NO_DATA_AR]);
    if (s.permit_association) rows.push(['تصريح حفر قريب', s.permit_association.note_ar]);
    rows.push(['تدهور الأصل نفسه', s.asset_deterioration.missing_ar]);
    if (s.refail_12m) rows.push(['احتمال الانهيار مجددًا خلال 12 شهرًا', s.refail_12m.available === false ? s.refail_12m.missing_ar : `${s.refail_12m.rate}`]);
    if (s.cost_sar) rows.push(['كلفة الإصلاح', s.cost_sar.available === false ? s.cost_sar.missing_ar : `${fmt(s.cost_sar.sar[0])}–${fmt(s.cost_sar.sar[1])} ريال`]);
    out.replaceChildren(el('dl', { class: 'tw-kv' }, rows.flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })])));
  };
  [delay, repair, rainy, permit].forEach((x) => x.addEventListener('input', run));
  run();
  return el('div', {},
    el('div', { class: 'tw-ctl' },
      el('div', { class: 'field' }, el('label', { for: `${prefix}Delay`, text: 'تأخير الصيانة' }), el('div', { class: 'tw-range-row' }, delay, delayOut)),
      el('div', { class: 'field' }, el('label', { for: `${prefix}Repair`, text: 'الإصلاح بعد التأخير' }), repair),
      el('label', { class: 'check' }, rainy, el('span', { text: 'في موسم الأمطار' })),
      el('label', { class: 'check' }, permit, el('span', { text: 'مع تصريح حفر قريب' }))),
    out);
}

function repairForm(a, prefix = 'tw', done = renderAsset) {
  const f = el('form', { class: 'tw-form' });
  const date = el('input', { type: 'date', id: `${prefix}RepDate`, required: true, max: D.index.asof, dir: 'ltr' });
  const type = el('select', { id: `${prefix}RepType` }, Object.entries(REPAIR_AR).map(([k, v]) => el('option', { value: k, text: v })));
  const who = el('input', { id: `${prefix}RepWho`, maxlength: '25', autocomplete: 'off', dir: 'ltr', placeholder: 'C-0123' });
  const src = el('input', { id: `${prefix}RepSrc`, required: true, maxlength: '120', autocomplete: 'off', placeholder: 'مثال: أمر عمل رقم … أو محضر استلام' });
  const msg = el('p', { class: 'muted small', role: 'status' });
  f.append(el('details', {}, el('summary', { text: 'سجّل إصلاحًا معروفًا لهذا الأصل' }),
    el('div', { class: 'tw-ctl' },
      el('div', { class: 'field' }, el('label', { for: `${prefix}RepDate`, text: 'تاريخ الإصلاح' }), date),
      el('div', { class: 'field' }, el('label', { for: `${prefix}RepType`, text: 'نوع الإصلاح' }), type),
      el('div', { class: 'field' }, el('label', { for: `${prefix}RepWho`, text: 'رمز المقاول المستعار (إن عُرف)' }), who),
      el('div', { class: 'field' }, el('label', { for: `${prefix}RepSrc`, text: 'المصدر (مطلوب)' }), src)),
    el('div', { class: 'row' }, el('button', { type: 'submit', class: 'btn small', text: 'احفظ على هذا الجهاز' })), msg));
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!date.value || !src.value.trim()) { msg.textContent = 'التاريخ والمصدر مطلوبان: لا يُحفظ إصلاح بلا مصدر حقيقي.'; return; }
    if (who.value.trim() && !contractorCode(who.value)) { msg.textContent = CONTRACTOR_CODE_AR; who.focus(); return; }   // board review C13/C26
    const all = readJSON(KEY_REPAIRS, {}) || {};
    (all[a.id] ||= []).push({ date: date.value, treatment: type.value, contractor: contractorCode(who.value), source: src.value.trim(), asset_type: a.type });
    try { localStorage.setItem(KEY_REPAIRS, JSON.stringify(all)); } catch { msg.textContent = 'التخزين غير متاح على هذا الجهاز.'; return; }
    done();
  });
  return f;
}

function drawMap(box, a, st) {
  if (typeof L === 'undefined') { box.replaceChildren(empty('الخريطة غير محمّلة في هذه الصفحة.')); return; }
  const line = a.geom || window.SEGS?.rows?.[a.i]?.[0] || [a.mid];
  const map = L.map(box, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">OpenStreetMap contributors</a>، رخصة ODbL' }).addTo(map);
  const pl = L.polyline(line, { color: '#7A4B1F', weight: 6, opacity: 0.9 }).addTo(map);
  for (const r of st.reports) L.circleMarker([r.lat, r.lon], { radius: 6, color: '#F1E8D7', weight: 2, fillColor: '#C8600F', fillOpacity: 1 }).addTo(map).bindTooltip(r.created_at.slice(0, 10));
  map.fitBounds(pl.getBounds(), { padding: [24, 24], maxZoom: 17 });
}

// ---------------------------------------------------------------- budget, registry, model, observation
function renderBudget() { renderBudgetInto($('#twBudget'), ui.muni, 'tw'); }

/** The budget allocator for one municipality into any container. */
export function renderBudgetInto(box, muni, prefix = 'tw') {
  const B = D.cfg.params.budget;
  const ctxb = D.index.budget_context;
  const input = el('input', { type: 'number', id: `${prefix}BudgetIn`, min: '1000', step: '1000', inputmode: 'numeric', dir: 'ltr', value: '' });
  const out = el('div', { 'aria-live': 'polite' });
  const run = async () => {
    const assets = await assetsOf('pavement', muni);
    const reps = deviceReports().filter((x) => E.reportType(x) === 'pavement');
    const states = assets.map((a) => E.assetState(a, reps.filter((x) => near(x, a)), deviceRepairs(a.id), D.ctx, D.cfg));
    const items = E.budgetItems(states, D.ctx, D.cfg);
    if (!items.available) { out.replaceChildren(empty(items.missing_ar, ['استورد أسعار الوحدات المعتمدة: python -m rased.twin.imports import unit_rates <ملف>',
      'واستورد مدد تحوّل الضرر من سجلات الصيانة: python -m rased.twin.imports import progression <ملف>'])); return; }
    const res = E.allocate(items.items, Number(input.value) || 0, D.cfg, true);
    out.replaceChildren(el('p', { text: `المصروف ${fmt(res.spent_sar)} من ${fmt(res.budget_sar)} ريال.` }));
  };
  input.addEventListener('change', run);
  box.replaceChildren(
    el('h2', { class: 'h3', text: 'توزيع الميزانية على الأحياء' }),
    el('div', { class: 'tw-ctl' }, el('div', { class: 'field' }, el('label', { for: `${prefix}BudgetIn`, text: 'الميزانية (ريال)' }), input)),
    out,
    el('p', { class: 'tw-rule' }, el('b', { text: 'قاعدة العدالة: ' }), B.rule_ar),
    el('h3', { class: 'tw-h', text: 'ميزانية الأمانة المنشورة (سياق)' }),
    el('div', { class: 'table-wrap' }, el('table', { class: 'cases' }, el('thead', {}, el('tr', {}, ['السنة', 'البند', 'المبلغ (ريال)'].map((h) => el('th', { scope: 'col', text: h })))),
      el('tbody', {}, ctxb.rows.map((r) => el('tr', {}, el('td', { class: 'num', text: r.year }), el('td', { text: r.item_ar }), el('td', { class: 'num', text: fmt(r.amount_sar) })))))),
    el('p', { class: 'muted small', text: `المصدر: ${ctxb.source}. ${ctxb.note_ar}` }),
    el('p', { class: 'muted small', text: 'المنافسات المرساة: لم يُعثر على مصدر عام بترخيص يسمح بإعادة الاستعمال، فلم تُضَف. صيغة الاستيراد جاهزة (tenders).' }));
  run();
}

function renderRegistry() {
  // Shown: the active types only, and nothing about detection (no detector is trained yet). The types that need
  // training data and the detector notes stay in the config (owner, 2026-12-01).
  const types = Object.fromEntries(Object.entries(D.cfg.asset_types.types).filter(([, t]) => t.status !== 'needs_training_data'));
  $('#twRegistry').replaceChildren(el('h2', { class: 'h3', text: 'سجل أنواع الأصول' }),
    el('ul', { class: 'tw-plain' }, Object.entries(types).map(([k, t]) => el('li', {},
      el('b', { text: t.ar }), el('span', { class: `tw-status s-${t.status}`, text: String(t.status_ar).replace(/،\s*وكشف[\s\S]*$/, '') }),
      t.steps_ar ? el('details', {}, el('summary', { text: 'خطوات الإضافة' }), el('ol', { class: 'tw-steps' }, t.steps_ar.map((s) => el('li', { text: s })))) : null))));
}

function renderModel() {
  // one forecast engine (audit F-05): the twin shows the forecast the site publishes, with the site's own test
  const m = D.index.model;
  $('#twModel').replaceChildren(el('h2', { class: 'h3', text: 'التوقع في سجل الطرق' }),
    el('p', { text: `سجل الطرق لا يحمل نموذج توقع خاصًا به: يعرض التوقع المنشور على الموقع نفسه (${m.method_ar}) لـ${quarterAr(m.target)}، `
      + `ورقم البلدية مجموع توقع أحيائها. خطأ الاختبار ${Math.round(m.wape * 100)}% من حجم البلاغات، على أرباع لم تدخل التدريب.` }),
    el('p', { class: 'muted small' }, 'تفاصيل الاختبار في «ما دقة التوقع؟» على ', el('a', { class: 'more', href: '../#map', text: 'خريطة المخاطر' }),
      '. لا تنبؤ على مستوى المقطع: لا بلاغات مفتوحة بإحداثيات.'));
}

function renderObserve() {
  const type = el('select', { id: 'twObsType' }, el('option', { value: 'dilapidated_sidewalk', text: 'رصيف متهالك' }), el('option', { value: 'excavation_barrier', text: 'حاجز حفريات' }));
  const msg = el('p', { class: 'muted small', role: 'status' });
  const btn = el('button', { type: 'button', class: 'btn', text: 'سجّل بموقعي الحالي' });
  btn.addEventListener('click', () => {
    if (!('geolocation' in navigator)) { msg.textContent = 'المتصفح لا يدعم تحديد الموقع، ولا يُسجَّل رصد بلا موقع حقيقي.'; return; }
    msg.textContent = 'جارٍ تحديد الموقع…';
    navigator.geolocation.getCurrentPosition(async (p) => {
      const rep = { id: crypto.randomUUID(), lat: +p.coords.latitude.toFixed(6), lon: +p.coords.longitude.toFixed(6), accuracy_m: Math.round(p.coords.accuracy),
        created_at: new Date().toISOString(), severity: null, damage_class: type.value, failed_repair: false, demo: false, source: 'device', status: 'open',
        location_source: 'gps', title_ar: type.value === 'excavation_barrier' ? 'حاجز حفريات' : 'رصيف متهالك', estimate: {} };
      const { saveMyReport } = await import('./device-store.js');
      if (!saveMyReport(rep)) { msg.textContent = 'تعذّر الحفظ (التخزين غير متاح).'; return; }
      const hit = rep.damage_class === 'dilapidated_sidewalk' ? await locateSidewalk(rep.lat, rep.lon) : null;
      msg.textContent = `حُفظ على هذا الجهاز (دقة ${rep.accuracy_m} م).${rep.damage_class === 'dilapidated_sidewalk' ? (hit ? ' ربطه سجل الطرق برصيف مسجّل.' : ' لا رصيف مسجّل في OpenStreetMap قريب منه.') : ''}`;
      renderList();
    }, () => { msg.textContent = 'لم يُسمح بالموقع؛ لا يُسجَّل رصد بلا موقع حقيقي.'; }, { enableHighAccuracy: true, timeout: 15000 });
  });
  $('#twObserve').replaceChildren(el('h2', { class: 'h3', text: 'سجّل رصدًا لرصيف أو حواجز حفريات' }),
    el('p', { class: 'muted', text: 'بموقعك الحقيقي فقط. إلى أن يُدرَّب كاشف VPP يحدد المفتش النوع بنفسه. يبقى الرصد على هذا الجهاز.' }),
    el('div', { class: 'tw-ctl' }, el('div', { class: 'field' }, el('label', { for: 'twObsType', text: 'النوع' }), type), btn), msg);
}

function renderSources() {
  $('#twSources').replaceChildren(el('h2', { class: 'h3', text: 'المصادر والتراخيص' }),
    el('ul', { class: 'tw-plain' }, D.index.sources.map((s) => el('li', { class: 'muted small', text: `${s.name}: ${s.use}${s.licence ? ` (${s.licence})` : ''}${s.attribution ? `، ${s.attribution}` : ''}` }))),
    el('p', { class: 'muted small', text: `${D.index.licence_note} إصدار سجل الطرق ⁦${D.index.version}⁩.` }));
}

// ---------------------------------------------------------------- evidence report (print → PDF)
function printReport(a, st, rw, box = $('#twPrint')) {
  const c = st.condition, p = st.priority, area = st.area;
  const sec = (t, ...k) => el('section', {}, el('h2', { text: t }), ...k);
  const ev = (t) => el('p', { class: 'ev', text: t });
  box.replaceChildren(
    el('header', {}, el('p', { class: 'brand', text: 'صاهود · راصد الحفر' }), el('h1', { text: `تقرير أدلة: ${E.displayName(a, D.cfg)}` }),
      el('p', { text: `${st.asset_type_ar} · ${a.hood || ''} · ${D.index.municipalities[a.muni]?.ar || ''} · ⁦${a.id}⁩ · تاريخ البيانات ⁦${D.index.asof}⁩ · إصدار ⁦${D.index.version}⁩` })),
    sec('حالة الأصل (تقدير من بلاغات راصد)', el('p', { text: c.available ? `${c.pci.join('–')} (${c.band_ar})` : `${E.NO_DATA_AR}: ${c.missing_ar}` }), ev(`الطريقة: ${c.method_ar || '—'}. ${c.source || ''}`)),
    sec('الأهمية', el('p', { text: `${st.importance.score} / 100 (سياسة)` }), ...st.importance.parts.map((x) => ev(`${x.ar}${x.count == null ? '' : `: ${x.count}`} → ${x.value}`)), ev(st.importance.source)),
    sec('الأولوية', el('p', { text: p.available ? `${p.level_ar} (${p.index})` : `${E.NO_DATA_AR}: ${p.missing_ar}` })),
    sec('بلاغات راصد (موقع حقيقي)', st.reports.length ? el('ul', {}, st.reports.map((r) => el('li', { text: `${r.created_at.slice(0, 10)} · ${r.id} · ${r.damage_class} · ${r.severity || PENDING_INSPECTOR_AR}` })))
      : el('p', { text: E.NO_DATA_AR })),
    sec('الأسباب المرجّحة', st.root_causes.length ? el('ul', {}, st.root_causes.map((x) => el('li', { text: `${x.ar}: ${x.evidence.map((e) => `${e.source} — ${e.ar}`).join('؛ ')}` }))) : el('p', { text: 'لا دليل بعد.' })),
    sec('البلدية (بيانات مفتوحة)', area.available ? el('p', { text: (area.forecast?.mean != null ? `بلاغات الطرق في أحيائها: ${area.forecast.series.join('، ')} (${area.forecast.quarters.join('، ')}). `
        + `التوقع المنشور ${quarterAr(area.forecast.target)}: نحو ${area.forecast.mean}. ` : `التوقع: ${E.NO_DATA_AR}. `)
      + (area.hood_forecast?.pred != null ? `حي ${area.hood_forecast.h}: ${area.hood_forecast.pred} (${area.hood_forecast.interval_ar || 'نطاق تقديري'}: ${area.hood_forecast.lo}–${area.hood_forecast.hi}). ` : '')
      + `تصاريح الحفر: ${area.permits?.permits ?? '—'}.` }) : el('p', { text: area.missing_ar }), ev(area.source || '')),
    sec('الطقس ونافذة الإصلاح', el('p', { text: rw.available ? rw.rain_ar : rw.missing_ar }), ev(`${D.index.climate.source}، ${D.index.climate.period.join(' – ')}`)),
    sec('اعتماد المهندس', el('div', { class: 'sign' },
      ...['الاسم', 'رقم الهيئة السعودية للمهندسين', 'القرار (اعتماد / تعديل / رفض)', 'التاريخ', 'التوقيع'].map((t) => el('p', {}, el('span', { text: t }), el('span', { class: 'line' }))))),
    el('footer', { text: 'بيانات حقيقية فقط؛ ما لا تتوفر له بيانات مذكور كذلك. © OpenStreetMap contributors (ODbL). الارتفاعات: Copernicus DEM GLO-90، © DLR e.V. 2010-2014 و© Airbus Defence and Space GmbH 2014-2018، برنامج كوبرنيكوس (الاتحاد الأوروبي وESA).' }));
  document.documentElement.classList.add('twin-printing');
  const done = () => { document.documentElement.classList.remove('twin-printing'); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  window.print();
  setTimeout(done, 1000);
}

// ---------------------------------------------------------------- entry
export async function openTwin(opts = {}) {
  if (!document.head.querySelector('link[data-twin-css]')) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = new URL('../css/twin.css', import.meta.url).href; l.dataset.twinCss = '';
    document.head.append(l);
  }
  try { await load(); } catch (e) {
    console.warn('twin data', e);
    $('#twArea').replaceChildren(el('p', { class: 'error', text: 'تعذّر تحميل بيانات سجل الطرق. تحقّق من الاتصال ثم أعد فتح القسم.' }));
    return;
  }
  const muniSel = $('#twMuni');
  if (!muniSel.options.length) {
    for (const [k, m] of Object.entries(D.index.municipalities)) muniSel.append(el('option', { value: k, text: m.ar }));
    muniSel.value = ui.muni;
    muniSel.addEventListener('change', () => { ui.muni = muniSel.value; ui.asset = null; $('#twAsset').hidden = true; renderArea(); renderList(); });
    document.querySelectorAll('#twType button').forEach((b) => b.addEventListener('click', () => {
      ui.type = b.dataset.type;
      document.querySelectorAll('#twType button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      renderList();
    }));
    let t = 0;
    $('#twSearch').addEventListener('input', (e) => { clearTimeout(t); t = setTimeout(() => { ui.query = e.target.value; renderList(); }, 200); });
    $('#twHere').addEventListener('click', () => {
      const msg = $('#twHereMsg');
      if (!('geolocation' in navigator)) { msg.textContent = 'المتصفح لا يدعم تحديد الموقع.'; return; }
      msg.textContent = 'جارٍ تحديد الموقع…';
      navigator.geolocation.getCurrentPosition((p) => {
        const hit = locatePavement(p.coords.latitude, p.coords.longitude);
        if (!hit) { msg.textContent = 'لا مقطع طريق في سجل الطرق ضمن 40 م من موقعك.'; return; }
        msg.textContent = '';
        ui.muni = hit.muni; muniSel.value = hit.muni; renderArea(); renderList(); openAsset(hit.id);
      }, () => { msg.textContent = 'لم يُسمح بالموقع.'; }, { enableHighAccuracy: true, timeout: 15000 });
    });
  }
  $('#twAsOf').textContent = `بيانات حتى ⁦${D.index.asof}⁩ · إصدار ⁦${D.index.version}⁩`;
  renderArea(); await renderList(); renderRegistry(); renderModel(); renderObserve(); renderSources();
  if (opts.lat != null && opts.lon != null) {
    const hit = locatePavement(opts.lat, opts.lon);
    const msg = $('#twHereMsg');
    if (hit) { ui.muni = hit.muni; muniSel.value = hit.muni; renderArea(); await renderList(); await openAsset(hit.id); msg.textContent = ''; }
    else msg.textContent = 'موقع البلاغ لا يطابق مقطعًا في سجل الطرق ضمن 40 م.';
  }
}
