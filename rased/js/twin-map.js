// The digital twin on SAHOOD's own «خريطة المخاطر» (the platform's Leaflet map `LM`, made by
// index.html's locked map code; nothing there is edited). rased/nav-link.js imports this module
// the first time the risk map is shown, so the other sections load exactly as before.
//
// Real data only. In its own panes below the Rased pins:
//  - the 5,383 OSM road segments and 144 sidewalks, coloured by importance (default), maintenance
//    priority or change flags, with a dark casing and a width by class and importance; no real data
//    = neutral grey «لا تتوفر بيانات بعد»;
//  - the Amanah's real 940 road reports by neighbourhood (open data, no coordinates), on the OSM
//    neighbourhood boundaries they were matched to, per quarter;
//  - Arabic OSM labels by zoom (cities and neighbourhoods, main streets, schools, hospitals, markets,
//    mosques), with a halo and collision culling;
//  - a layer control (colour-by, quarter, basemap, labels, POI types) with an Arabic legend, and the
//    OSM (ODbL) attribution;
//  - a drawer (bottom sheet on a phone) for a segment, sidewalk, neighbourhood or POI.
// Lines use a canvas renderer with Leaflet's per-zoom simplification; taps are hit-tested.
import * as T from './twin.js';
import * as C from './twin-map-core.js';
import * as audit from './audit.js';
import * as CA from './causes.js';

const ROOT = new URL('../', import.meta.url); // …/rased/
const BASE_KEY = 'sahood.twin.basemap.v2'; // v2: satellite is the default (a remembered choice is kept)
let M = null, D = null, LY = null, HL = null, FC = null, FCALL = null, ALERTS = null, WHY = null, TV = null;
const hoody = () => S.mode === 'hoods' || S.mode === 'forecast' || S.mode === 'timing';
const S = { on: true, labels: true, mode: C.DEFAULT_MODE, quarter: 5, base: 'imagery', fill: true, circles: true,
  pois: { school: true, hospital: true, market: true, mosque: true } };
const lines = [], casings = [], swLines = new Map(), info = [];
const groups = {};
let grid = null, drawer = null, hi = null, zoomBucket = null, ui = null, lightBase = null, declutterT = 0;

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
// A dropped connection (reset) on a layer file is retried up to 3 times before the layer gives up.
const RETRIES = 3;
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const css = (href, key, tries = RETRIES) => {
  if (document.head.querySelector(`link[data-${key}]`)) return Promise.resolve();
  return new Promise((ok) => {
    const l = el('link', { rel: 'stylesheet', href, [`data-${key}`]: '' });
    l.onload = ok;
    l.onerror = () => { l.remove(); if (tries > 0) wait(300 * (RETRIES - tries + 1)).then(() => css(href, key, tries - 1)).then(ok); else ok(); };
    document.head.append(l);
  });
};
const NF = new Intl.NumberFormat('en-US');
const fmt = (v) => (v == null ? '—' : NF.format(Math.round(v)));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

// ---------------------------------------------------------------- icons (drawn, one stroke style)
const SVG = {
  school: '<path d="M3 9l9-5 9 5-9 5z"/><path d="M7 11v4c0 1.5 2.5 3 5 3s5-1.5 5-3v-4"/>',
  hospital: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
  market: '<path d="M4 9h16l-1.5 10h-13z"/><path d="M9 9V7a3 3 0 0 1 6 0v2"/>',
  mosque: '<path d="M6 20v-6a6 6 0 0 1 12 0v6z"/><path d="M12 8V5M4 20h16"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  layers: '<path d="m12 4 9 5-9 5-9-5z"/><path d="m3 14 9 5 9-5"/>',
};
const icon = (k, cls = '') => `<svg class="twm-ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${SVG[k]}</svg>`;

// ---------------------------------------------------------------- names
const segName = (i) => {
  const s = LY.segments[i];
  return C.segmentName(s[1], LY.cls[s[2]], LY.places?.[s[3]], D.cfg.importance.class_label_ar);
};
const segPlace = (i) => LY.places?.[LY.segments[i][3]] || null;
const clsLabel = (i) => (D.cfg.importance.class_label_ar || {})[LY.cls[LY.segments[i][2]]] || 'طريق';

// ---------------------------------------------------------------- mount
export async function mount(LM) {
  if (M) return api;
  M = LM;
  await Promise.all([css(new URL('css/twin.css', ROOT).href, 'twin-css'), css(new URL('css/twin-map.css', ROOT).href, 'twin-map-css')]);
  D = await T.load();
  const get = async (f) => { const r = await T.fetchRetry(new URL(`twin/v1/${D.base}${f}`, ROOT), { cache: 'no-cache' }); if (!r.ok) throw new Error(`${f} ${r.status}`); return r.json(); };
  [LY, HL] = await Promise.all([get('map-layer.json'), get('hoods-940.json')]);
  // next-quarter forecast per neighbourhood (ES-rased scripts/forecast/build_forecast.py, real 940 data); optional
  try { const r = await T.fetchRetry(new URL('../data/real/forecast-940.json', ROOT), { cache: 'no-cache' }); FC = r.ok ? await r.json() : null; } catch { FC = null; }
  try { const r = await T.fetchRetry(new URL('../data/real/alerts-940.json', ROOT), { cache: 'no-cache' }); ALERTS = r.ok ? await r.json() : null; } catch { ALERTS = null; }
  try { const r = await T.fetchRetry(new URL('../data/real/forecast-why-940.json', ROOT), { cache: 'no-cache' }); WHY = r.ok ? await r.json() : null; } catch { WHY = null; }
  // FCALL is the whole file (roads at the top level, lighting and sidewalks under `classes`); FC is the class the map colours by
  FCALL = FC;
  for (const d of FCALL ? [FCALL, ...Object.values(FCALL.classes || {})] : []) d.byK = new Map(d.hoods_list.filter((x) => x.k != null).map((x) => [x.k, x]));
  S.quarter = HL.quarters.indexOf(HL.partial) > 0 ? HL.quarters.indexOf(HL.partial) - 1 : HL.quarters.length - 1;
  S.base = store.get(BASE_KEY) === 'light' ? 'light' : 'imagery';

  for (const [name, z] of [['twinHoods', 393], ['twinLines', 395], ['twinLabels', 396]]) {
    if (!M.getPane(name)) { const p = M.createPane(name); p.style.zIndex = z; p.style.pointerEvents = 'none'; }
  }
  // the report circles take taps; above the lines, below the Rased pins (markerPane 600)
  if (!M.getPane('twinCircles')) M.createPane('twinCircles').style.zIndex = 450;
  const renderer = L.canvas({ pane: 'twinLines', padding: 0.5 });
  const rows = window.SEGS?.rows || [];
  LY.segments.forEach((s, i) => { info[i] = { importance: s[0], priority: null, flags: [] }; });
  groups.casing = L.layerGroup(); groups.lines = L.layerGroup();
  rows.forEach((row, i) => {
    const opt = { renderer, pane: 'twinLines', interactive: false, smoothFactor: 1.5, lineCap: 'round', lineJoin: 'round' };
    casings[i] = L.polyline(row[0], { ...opt, color: C.CASING, opacity: 0.8 }).addTo(groups.casing);
    lines[i] = L.polyline(row[0], { ...opt, opacity: 1 }).addTo(groups.lines);
  });
  groups.sidewalks = L.layerGroup();
  for (const [id, imp, geom] of LY.sidewalks) {
    info[id] = { importance: imp, priority: null, flags: [] };
    swLines.set(id, L.polyline(geom, { renderer, pane: 'twinLines', interactive: false, smoothFactor: 1.5, dashArray: '3 4', weight: 2.2 }).addTo(groups.sidewalks));
  }
  groups.hi = L.layerGroup();
  hi = groups.hi;
  buildHoods();
  buildCircles();
  buildLabels();
  buildGrid(rows);
  await refreshEvidence();
  ui = control();
  ui.addTo(M);
  M.on('zoomend', onZoom);
  M.on('moveend', () => { clearTimeout(declutterT); declutterT = setTimeout(declutter, 60); });
  M.on('click', onClick);
  addEventListener('storage', (e) => { if (e.key === 'rased.reports.v1') refreshEvidence().then(restyle); });
  setBase(S.base);
  setOn(S.on);
  onZoom();
  window.__twinMap = api;
  dispatchEvent(new CustomEvent('twinmap:ready'));
  return api;
}

// ---------------------------------------------------------------- neighbourhoods (real 940 reports)
function buildHoods() {
  const r = L.canvas({ pane: 'twinHoods', padding: 0.3 });
  groups.hoodShapes = L.layerGroup();
  groups.hoodLabels = L.layerGroup();
  HL.hoods.forEach((h, k) => {
    h.layer = h.kind === 'polygon'
      ? L.polygon(h.rings, { renderer: r, pane: 'twinHoods', interactive: false, color: C.CASING, weight: 1.2, opacity: 0.85, fillOpacity: 0.55, smoothFactor: 1 })
      : L.circleMarker(h.pt, { renderer: r, pane: 'twinHoods', interactive: false, radius: 9, color: C.CASING, weight: 1.5, opacity: 0.9, fillOpacity: 0.85 });
    h.layer.addTo(groups.hoodShapes);
    h.label = L.marker(h.pt, { pane: 'twinLabels', interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'twm-label twm-hoodn', html: '<span></span>', iconSize: null }) }).addTo(groups.hoodLabels);
    h.k = k;
  });
}

/** Neighbourhood fill by real road reports: strong in «بلاغات 940 حسب الحي», a subtle translucent wash
    over the imagery otherwise (it must not hide the satellite view). */
function styleHoods() {
  const q = S.quarter, strong = hoody(), fc = S.mode === 'forecast' && FC;
  if (S.mode === 'timing' && TV) return styleTiming();
  for (const h of HL.hoods) {
    const f = fc ? FC.byK.get(h.k) : null;
    const n = fc ? (f ? f.pred : null) : h.road[q], c = fc ? C.forecastClass(f?.tier) : C.hoodClass(n);
    const zero = fc ? !f : n === 0;
    if (h.kind === 'point' && !strong) { h.layer.setStyle({ opacity: 0, fillOpacity: 0 }); continue; } // the circle shows it
    h.layer.setStyle({ fillColor: zero ? '#FFFFFF' : c.color, fillOpacity: zero ? (strong ? 0.08 : 0) : strong ? (h.kind === 'polygon' ? 0.62 : 0.9) : 0.2,
      color: strong ? C.CASING : '#FFFFFF', weight: strong ? 1.2 : 0.8, opacity: strong ? 0.85 : 0.45, dashArray: zero ? '4 4' : null });
    const span = h.label.getElement()?.querySelector('span');
    const html = `${esc(h.name)} <b class="num">${fc && !f ? '—' : fmt(n)}</b>`;
    if (span) span.innerHTML = html; else h.label.setIcon(L.divIcon({ className: 'twm-label twm-hoodn', html: `<span>${html}</span>`, iconSize: null }));
  }
}

/** «توقيت الصيانة»: neighbourhoods by window state (lazy data, rased/js/timing-view.js); insufficient data = grey, dashed. */
function styleTiming() {
  for (const h of HL.hoods) {
    const key = TV.classOfHL(h.k), c = C.timingClass(key), ins = key === 'insufficient', none = !key;
    h.layer.setStyle({ fillColor: none ? '#FFFFFF' : c.color, fillOpacity: none ? 0.05 : ins ? 0.25 : h.kind === 'polygon' ? 0.62 : 0.9,
      color: C.CASING, weight: 1.2, opacity: 0.85, dashArray: ins || none ? '4 4' : null });
    const span = h.label.getElement()?.querySelector('span');
    const html = esc(h.name);
    if (span) span.innerHTML = html; else h.label.setIcon(L.divIcon({ className: 'twm-label twm-hoodn', html: `<span>${html}</span>`, iconSize: null }));
  }
}
async function loadTiming() {
  if (TV) return TV;
  const m = await import('./timing-view.js');
  await m.load();
  TV = m;
  return TV;
}

// ---------------------------------------------------------------- report circles (real 940 road reports)
// One circle per matched neighbourhood (zoom 12+), one per municipality when zoomed out; the
// neighbourhoods without an OSM boundary are summed in a circle at their municipality's centre (the
// page's own municipality table), never at an invented location. Number = road reports in the quarter.
function circleIcon(n, color, size, name, kind) {
  const ink = color === 'transparent' ? '#1B1410' : C.inkOn(color);
  const bg = color === 'transparent' ? 'rgba(255,255,255,.85)' : color;
  return L.divIcon({ className: `twm-cnt-wrap k-${kind}`, iconSize: null,
    html: `<span class="twm-cnt" style="--d:${size}px;--bg:${bg};--ink:${ink}"><b class="num">${fmt(n)}</b></span><span class="twm-cnt-l" style="--off:${Math.round(size / 2)}px">${esc(name)} · بلاغات طرق</span>` });
}
function buildCircles() {
  groups.hoodCircles = L.layerGroup();
  groups.muniCircles = L.layerGroup();
  groups.unmCircles = L.layerGroup();
  const mk = (ll, title, onTap) => L.marker(ll, { pane: 'twinCircles', keyboard: true, title, alt: title, riseOnHover: true }).on('click', onTap);
  HL.hoods.forEach((h) => { h.circle = mk(h.pt, `${h.name}: بلاغات الطرق`, () => openHood(h.k)).addTo(groups.hoodCircles); });
  HL.muniList = Object.keys(HL.muni_ll || {}).filter((m) => HL.munis[m]);
  HL.muniCircle = {}; HL.unmCircle = {};
  for (const m of HL.muniList) {
    HL.muniCircle[m] = mk(HL.muni_ll[m], `بلدية ${m}: بلاغات الطرق`, () => openMuni(m)).addTo(groups.muniCircles);
    if (HL.unmatched.some((h) => h.muni === m)) HL.unmCircle[m] = mk(HL.muni_ll[m], `أحياء ${m} بلا حدود في OpenStreetMap`, () => openMuni(m, true)).addTo(groups.unmCircles);
  }
}
function styleCircles() {
  const q = S.quarter;
  for (const h of HL.hoods) {
    const n = h.road[q], c = C.hoodClass(n);
    h.circle.setIcon(circleIcon(n, c.color, C.circleSize(n), h.name, 'hood'));
    h.circle.prio = 3 + Math.min(4, n / 60);
  }
  for (const m of HL.muniList) {
    const n = HL.munis[m].road[q], c = C.muniClass(n);
    HL.muniCircle[m].setIcon(circleIcon(n, c.color, C.circleSize(n, 'muni'), m, 'muni'));
    HL.muniCircle[m].prio = 9;
    if (HL.unmCircle[m]) {
      const u = HL.unmatched.filter((h) => h.muni === m).reduce((s, h) => s + h.road[q], 0), cu = C.hoodClass(u);
      HL.unmCircle[m].setIcon(circleIcon(u, cu.color, C.circleSize(u), `${m}: أحياء بلا حدود`, 'unm'));
      HL.unmCircle[m].prio = 8;
    }
  }
}

/** A municipality: its real 940 road reports and permits by quarter; with `unmatched`, the list of
    its neighbourhoods that have no OSM boundary (their counts, never a location). */
export function openMuni(m, unmatched = false) {
  const v = HL.munis[m]; if (!v) return;
  hi.clearLayers();
  const Q = HL.quarters, q = S.quarter, mx = Math.max(1, ...v.road);
  const unm = HL.unmatched.filter((h) => h.muni === m).sort((a, b) => b.road[q] - a.road[q]);
  const mat = HL.hoods.filter((h) => h.muni === m);
  const bars = el('div', { class: 'twm-qbars', role: 'img', 'aria-label': `بلاغات الطرق في بلدية ${m} حسب الربع` },
    Q.map((x, i) => el('div', { class: `twm-qbar${i === q ? ' on' : ''}${x === HL.partial ? ' partial' : ''}`, title: `${HL.quarters_ar[i]}: ${fmt(v.road[i])}` },
      el('b', { class: 'num', text: fmt(v.road[i]) }), el('i', { style: `--h:${Math.max(3, (v.road[i] / mx) * 100)}%` }),
      el('span', { text: x.replace(/^20(\d\d)-q(\d)$/, 'ر$2 $1') }))));
  const tbl = el('div', { class: 'table-wrap twm-hood-t' }, el('table', { class: 'cases' },
    el('caption', { class: 'muted small', text: 'الأرقام كما نشرتها الأمانة لكل ربع' }),
    el('thead', {}, el('tr', {}, ['الربع', 'بلاغات الطرق', 'كل البلاغات', 'تصاريح الحفر'].map((t) => el('th', { scope: 'col', text: t })))),
    el('tbody', {}, Q.map((x, i) => { const xi = HL.exc_quarters.indexOf(x); return el('tr', {}, el('td', { text: HL.quarters_ar[i] }),
      el('td', { class: 'num', text: fmt(v.road[i]) }), el('td', { class: 'num', text: fmt(v.all[i]) }), el('td', { class: 'num', text: xi >= 0 ? fmt(v.exc[xi]) : 'غير منشور' })); }))));
  const list = unm.length ? el('section', { class: 'tw-sec' },
    el('h3', { class: 'h3', text: `أحياء بلا حدود في OpenStreetMap: ${fmt(unm.length)}` }),
    el('p', { class: 'muted small', text: `مجموعها في ${HL.quarters_ar[q]}: ${fmt(unm.reduce((s, h) => s + h.road[q], 0))} بلاغ طرق. تُعرض في دائرة عند مركز البلدية، لا في موقع مُقدَّر.` }),
    el('ul', { class: 'twm-list' }, unm.slice(0, 40).map((h) => el('li', {}, el('span', { text: h.name940 }), el('span', { class: 'muted small', text: ` · ${fmt(h.road[q])}` }))))) : null;
  const d = openDrawer(`بلدية · ${HL.quarters_ar[q]}`, unmatched ? `${m}: أحياء بلا حدود` : `بلدية ${m}`,
    el('p', { class: 'twm-scope', role: 'note', text: HL.no_xy_ar }),
    el('p', { class: 'tw-summary', text: `في ${HL.quarters_ar[q]} ${fmt(v.road[q])} بلاغ طرق وأرصفة في بلدية ${m}، و${fmt(v.exc[HL.exc_quarters.indexOf(Q[q])] ?? 0)} تصريح حفريات. ${fmt(mat.length)} حيًا منها على الخريطة بحدود أو موقع من OpenStreetMap.` }),
    unmatched ? list : null,
    el('section', { class: 'tw-sec' }, el('h3', { class: 'h3', text: 'بلاغات الطرق حسب الربع' }), bars, tbl),
    unmatched ? null : list,
    el('p', { class: 'muted small', text: `${HL.source_ar}. موقع الدائرة: ${(HL.muni_ll_source || {})[m] === 'page' ? 'مركز البلدية في جدول المنصة' : `نقطة البلدة في ${(HL.muni_ll_source || {})[m]} (ODbL)`}، وحدود الأحياء من OpenStreetMap (ODbL).` }));
  d.dataset.kind = 'muni';
  keepInView(HL.muni_ll[m]);
}

// ---------------------------------------------------------------- labels
function buildLabels() {
  const lab = (html, cls, ll, prio, title) => {
    const m = L.marker(ll, { pane: 'twinLabels', interactive: false, keyboard: false,
      icon: L.divIcon({ className: `twm-label ${cls}`, html, iconSize: null }), title });
    m.prio = prio;
    return m;
  };
  groups.cities = L.layerGroup(); groups.hoods = L.layerGroup(); groups.streets = L.layerGroup();
  for (const [name, la, lo, place] of LY.hoods) {
    const big = place === 'city' || place === 'town';
    lab(`<span>${esc(name)}</span>`, big ? 'twm-city' : 'twm-hood', [la, lo], big ? 10 : 6).addTo(big ? groups.cities : groups.hoods);
    if (big) lab(`<span>${esc(name)}</span>`, 'twm-hood twm-hood-city', [la, lo], 9).addTo(groups.hoods);
  }
  for (const [name, la, lo, ang, clsIdx] of LY.streets) {
    lab(`<span style="transform:translate(-50%,-50%) rotate(${ang}deg)">${esc(name)}</span>`, 'twm-street', [la, lo], 5 - clsIdx * 0.5).addTo(groups.streets);
  }
  groups.pois = {};
  for (const k of Object.keys(C.POI_AR)) groups.pois[k] = L.layerGroup();
  LY.pois.forEach(([k, name, la, lo]) => {
    const html = `<span class="twm-poi k-${k}">${icon(k)}</span>${name ? `<span class="twm-poi-name">${esc(name)}</span>` : ''}`;
    lab(html, 'twm-poi-wrap', [la, lo], 7, name || C.POI_AR[k]).addTo(groups.pois[k]);
  });
  HL.hoods.forEach((h) => { h.label.prio = 8; });
}

/** Hide labels that would overlap a more important one (cities, then neighbourhoods, POIs, streets). */
function declutter() {
  if (!M || !S.on) return;
  const items = [], els = new Map();
  const add = (g) => g && M.hasLayer(g) && g.eachLayer((m) => {
    const e = m.getElement?.(); if (!e) return;
    e.classList.remove('twm-cull');
    const span = e.querySelector('span'); if (!span) return;
    const r = (e.classList.contains('twm-poi-wrap') ? e.querySelector('.twm-poi') : span).getBoundingClientRect();
    if (!r.width) return;
    const key = items.length;
    items.push({ key, prio: m.prio ?? 1, box: [r.left, r.top, r.right, r.bottom] });
    els.set(key, e);
  });
  // report circles: the bubble always shows and keeps other names off it; its caption may be culled
  const addCircles = (g) => g && M.hasLayer(g) && g.eachLayer((m) => {
    const e = m.getElement?.(); if (!e) return;
    const b = e.querySelector('.twm-cnt'), cap = e.querySelector('.twm-cnt-l');
    cap?.classList.remove('twm-cull');
    const rb = b?.getBoundingClientRect(); if (!rb?.width) return;
    items.push({ key: items.length, prio: 100, box: [rb.left, rb.top, rb.right, rb.bottom] });
    const rc = cap?.getBoundingClientRect(); if (!rc?.width) return;
    const key = items.length;
    items.push({ key, prio: 50 + (m.prio ?? 0), box: [rc.left, rc.top, rc.right, rc.bottom] });
    els.set(key, cap);
  });
  [groups.muniCircles, groups.unmCircles, groups.hoodCircles].forEach(addCircles);
  [groups.cities, groups.hoods, groups.hoodLabels, groups.streets, ...Object.values(groups.pois || {})].forEach(add);
  const show = C.cullLabels(items, 4);
  for (const [k, e] of els) if (!show.has(k)) e.classList.add('twm-cull');
}

// ---------------------------------------------------------------- real evidence (device reports with a real location)
async function refreshEvidence() {
  for (const k of Object.keys(info)) { info[k].priority = null; info[k].flags = []; }
  const reps = T.deviceReports();
  const seen = new Set();
  for (const rep of reps) {
    const hit = T.locatePavementAt ? T.locatePavementAt(rep.lat, rep.lon) : null;
    if (!hit || seen.has(hit.id)) continue;
    seen.add(hit.id);
    const a = await T.findAsset(hit.id);
    if (!a) continue;
    const st = T.assetStateFor(a);
    info[a.i] = { ...info[a.i], priority: st.priority.available ? st.priority.level : null, flags: st.asset_flags };
  }
}

// ---------------------------------------------------------------- style and visibility
function restyle() {
  const z = M.getZoom(), hoodMode = hoody();
  lines.forEach((pl, i) => {
    const s = LY.segments[i];
    if (hoodMode) {
      pl.setStyle({ color: '#F6F1E8', weight: Math.max(1, C.weightFor(s[2], z) * 0.45), opacity: 0.7 });
      casings[i].setStyle({ opacity: 0 });
      return;
    }
    const c = C.classFor(S.mode, info[i]), none = c === C.NONE, w = C.weightFor(s[2], z, s[0]) * (none ? 0.8 : 1);
    pl.setStyle({ color: c.color, weight: w, opacity: none ? 0.85 : 1 });
    casings[i].setStyle({ weight: w + (z >= 15 ? 3 : 2.2), opacity: none ? 0.5 : 0.8 });
  });
  for (const [id, pl] of swLines) {
    const c = hoodMode ? { color: '#F6F1E8' } : C.classFor(S.mode, info[id]);
    pl.setStyle({ color: c.color, opacity: hoodMode ? 0.5 : c === C.NONE ? 0.8 : 1 });
  }
  styleHoods();
  styleCircles();
  if (ui) ui.sync();
}

function onZoom() {
  const z = M.getZoom(), v = C.visibleAt(z), hoodMode = hoody();
  const bucket = z >= 16 ? 3 : z >= 15 ? 2 : z <= 11 ? 0 : z <= 12 ? 4 : 1;
  if (bucket !== zoomBucket) { zoomBucket = bucket; restyle(); }
  const show = (g, on) => (on ? (M.hasLayer(g) || g.addTo(M)) : M.removeLayer(g));
  show(groups.sidewalks, S.on && v.sidewalks);
  show(groups.hoodShapes, S.on && (hoodMode || S.fill));
  show(groups.hoodLabels, S.on && hoodMode && S.labels && z >= 12);
  // report circles: municipalities when zoomed out; neighbourhoods (and each municipality's
  // neighbourhoods without a boundary) from zoom 12; in «بلاغات 940 حسب الحي» the fill carries the counts
  show(groups.muniCircles, S.on && S.circles && !hoodMode && z < 12);
  show(groups.hoodCircles, S.on && S.circles && !hoodMode && z >= 12);
  show(groups.unmCircles, S.on && S.circles && !hoodMode && z >= 12);
  show(groups.cities, S.on && S.labels && v.cities);
  show(groups.hoods, S.on && S.labels && v.hoods && !v.cities && !hoodMode);
  show(groups.streets, S.on && S.labels && v.streets);
  for (const [k, g] of Object.entries(groups.pois)) show(g, S.on && S.pois[k] && v.pois);
  M.getPane('twinLabels').classList.toggle('twm-names', v.poiNames);
  clearTimeout(declutterT); declutterT = setTimeout(declutter, 60);
}

function setOn(on) {
  S.on = on;
  if (on) { groups.casing.addTo(M); groups.lines.addTo(M); hi.addTo(M); M.attributionControl.addAttribution(LY_ATTR); }
  else { for (const g of [groups.casing, groups.lines, hi]) M.removeLayer(g); M.attributionControl.removeAttribution(LY_ATTR); closeDrawer(); }
  onZoom();
}
const LY_ATTR = 'التوأم الرقمي وحدود الأحياء: © <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">مساهمو OpenStreetMap</a>، رخصة ODbL';

function setMode(m) {
  if (!C.MODES[m]) return;
  if (m === 'timing' && !TV) {   // lazy: the timing file loads only when this colouring is chosen
    loadTiming().then(() => setMode('timing')).catch(() => { if (ui) ui.sync(); });
    return;
  }
  S.mode = m;
  if (m !== 'hoods' && drawer && !drawer.hidden && drawer.dataset.kind === 'hood') closeDrawer();
  restyle(); onZoom();
}
/** Which asset class the forecast colouring shows: 'road' or 'lighting' (sidewalks have no tiers: too little data). */
function setForecastClass(cls) {
  const d = !FCALL ? null : cls === 'road' ? FCALL : cls === 'lighting' ? FCALL.classes?.lighting : null;
  if (!d) return false;
  FC = d;
  if (S.mode === 'forecast') { restyle(); onZoom(); }
  return true;
}
function setQuarter(q) { S.quarter = Math.max(0, Math.min(HL.quarters.length - 1, q)); restyle(); clearTimeout(declutterT); declutterT = setTimeout(declutter, 60); }

/** Basemap: a light street map (Esri World Light Gray Canvas) or the platform's satellite imagery with
    the Amanah's boundaries and street centrelines (the platform adds those; they are kept, not rebuilt). */
function setBase(b) {
  S.base = b === 'imagery' ? 'imagery' : 'light';
  store.set(BASE_KEY, S.base);
  const platform = [];
  M.eachLayer((l) => { if (l instanceof L.TileLayer && l !== lightBase && /World_Imagery|alhasa\.gov\.sa/.test(l._url || '')) platform.push(l); });
  groups.platformBase = groups.platformBase || platform;
  // The Amanah's district layer keeps its boundaries; its raster names are switched off, so every name
  // on the map is drawn here (with a halo and collision culling) and none overlap.
  for (const l of groups.platformBase) {
    if (/Administrative/.test(l._url || '') && /%22showLabels%22%3Atrue/.test(l._url)) l.setUrl(l._url.replace(/%22showLabels%22%3Atrue/g, '%22showLabels%22%3Afalse'));
  }
  if (S.base === 'light') {
    if (!lightBase) lightBase = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, maxNativeZoom: 16, attribution: 'خريطة الأساس: Esri، HERE، Garmin، © مساهمو OpenStreetMap' });
    lightBase.addTo(M); lightBase.bringToBack();
    for (const l of groups.platformBase) M.removeLayer(l);
  } else {
    if (lightBase) M.removeLayer(lightBase);
    for (const l of groups.platformBase) if (!M.hasLayer(l)) l.addTo(M);
  }
  M.getContainer().classList.toggle('twm-light', S.base === 'light');
  M.getContainer().classList.toggle('twm-sat', S.base === 'imagery');
  if (ui) ui.sync();
}

// ---------------------------------------------------------------- control (colour-by, quarter, basemap, legend, layers)
function control() {
  const Ctl = L.Control.extend({
    options: { position: 'topright' },
    onAdd(map) {
      const box = el('div', { class: 'twm-ctl leaflet-bar', dir: 'rtl' });
      const toggle = el('button', { type: 'button', class: 'twm-ctl-btn', 'aria-expanded': 'false', 'aria-controls': 'twmPanel', title: 'طبقات التوأم الرقمي' });
      toggle.innerHTML = `${icon('layers')}<span>التوأم الرقمي</span>`;
      const panel = el('div', { class: 'twm-panel', id: 'twmPanel', hidden: true });
      const chk = (label, checked, on) => { const i = el('input', { type: 'checkbox' }); i.checked = checked; i.addEventListener('change', () => on(i.checked)); return el('label', { class: 'twm-chk' }, i, el('span', { text: label })); };
      const sel = el('select', { id: 'twmMode', 'aria-label': 'تلوين الخريطة حسب' }, ['importance', 'hoods', ...(FC ? ['forecast'] : []), 'timing', 'priority', 'flags'].map((k) => el('option', { value: k, text: C.MODES[k].ar })));
      sel.addEventListener('change', () => setMode(sel.value));
      const qsel = el('select', { id: 'twmQuarter', 'aria-label': 'الربع' }, HL.quarters_ar.map((t, i) => el('option', { value: String(i), text: t })));
      qsel.addEventListener('change', () => setQuarter(Number(qsel.value)));
      const qField = el('label', { class: 'twm-field', id: 'twmQField' }, el('span', { text: 'الربع' }), qsel);
      const bsel = el('select', { id: 'twmBase', 'aria-label': 'خريطة الأساس' }, el('option', { value: 'light', text: 'خريطة شوارع فاتحة' }), el('option', { value: 'imagery', text: 'صور فضائية وخريطة الأمانة' }));
      bsel.addEventListener('change', () => setBase(bsel.value));
      const leg = el('ul', { class: 'twm-legend', 'aria-label': 'مفتاح الألوان' });
      const thr = el('input', { id: 'twmThr', type: 'number', min: '5', max: '95', step: '5', value: '50', 'aria-label': 'عتبة النافذة %' });
      thr.addEventListener('change', () => { if (TV) { TV.setSettings({ threshold: Math.min(95, Math.max(5, Number(thr.value) || 50)) / 100 }); restyle(); } });
      const thrField = el('label', { class: 'twm-field', id: 'twmThrField', hidden: true }, el('span', { text: 'عتبة النافذة % (سياسة)' }), thr);
      const note = el('p', { class: 'twm-note' });
      const src = el('p', { class: 'twm-note twm-src' });
      const cleg = el('div', { class: 'twm-cleg' });
      panel.append(
        chk('طبقة التوأم', S.on, setOn),
        el('label', { class: 'twm-field' }, el('span', { text: 'تلوين الطرق حسب' }), sel), thrField, leg, note,
        el('fieldset', { class: 'twm-fs' }, el('legend', { text: 'بلاغات 940 الحقيقية' }), qField,
          chk('دوائر البلاغات', S.circles, (v) => { S.circles = v; onZoom(); }),
          chk('تعبئة خفيفة للأحياء', S.fill, (v) => { S.fill = v; restyle(); onZoom(); }), cleg, src),
        el('label', { class: 'twm-field' }, el('span', { text: 'خريطة الأساس' }), bsel),
        el('fieldset', { class: 'twm-fs' }, el('legend', { text: 'الأسماء والمعالم' }),
          chk('الأسماء', S.labels, (v) => { S.labels = v; onZoom(); }),
          Object.entries(C.POI_AR).map(([k, ar]) => { const c = chk(ar, S.pois[k], (v) => { S.pois[k] = v; onZoom(); }); c.insertAdjacentHTML('afterbegin', `<span class="twm-poi k-${k} sm">${icon(k)}</span>`); return c; })),
        el('p', { class: 'twm-note', text: 'بيانات حقيقية فقط. اضغط مقطعًا أو حيًا أو معلمًا لفتح بطاقته.' }));
      toggle.addEventListener('click', () => { const open = panel.hidden; panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); });
      // open at first only where it leaves most of the map visible (the platform's map is ~530 px wide on a laptop)
      if (map.getSize().x >= 760) { panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); }
      box.append(toggle, panel);
      L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
      this.sync = () => {
        sel.value = S.mode; qsel.value = String(S.quarter); bsel.value = S.base;
        const hoodMode = hoody(), fcMode = S.mode === 'forecast', tmMode = S.mode === 'timing';
        qField.hidden = fcMode || tmMode;
        thrField.hidden = !tmMode;
        cleg.replaceChildren(el('p', { class: 'twm-note', text: `الرقم في الدائرة = بلاغات الطرق الحقيقية في ${HL.quarters_ar[S.quarter]}؛ حجمها ولونها حسب العدد. ليس مؤشر خطورة. الأحياء بلا حدود في OpenStreetMap مجموعة في دائرة عند مركز بلديتها.${(HL.muni_no_centre || []).length ? ` بلا موقع معروف (لا دائرة): ${HL.muni_no_centre.map((x) => `${x.muni} ${fmt(x.road[S.quarter])}`).join('، ')}.` : ''}` }),
          el('ul', { class: 'twm-legend' }, C.MODES.hoods.classes.slice(1).map((c) => el('li', {}, el('span', { class: 'twm-dot', style: `--c:${c.color}` }), el('span', { text: `${c.ar} (حي)` })))));
        leg.replaceChildren(...C.legend(S.mode).filter((c) => !(hoodMode && c === C.NONE)).map((c) => el('li', {},
          el('span', { class: `twm-sw${c === C.NONE ? ' none' : ''}${c.key === 'h0' ? ' zero' : ''}`, style: `--c:${c.color}` }), el('span', { text: c.ar }))));
        note.textContent = fcMode ? `${FC.class === 'road' ? C.MODES.forecast.note_ar : `ترتيب الأحياء حسب بلاغات ${FC.class_ar} المتوقعة في الربع التالي، من بيانات 940 الحقيقية. البلاغ ليس عطلًا مؤكدًا.`} الفئة: ${FC.class_ar}. المتوقَّع: ${FC.target_ar}، ${FC.origin_ar}. الطريقة: ${FC.method_ar}.`
          : tmMode && TV ? `${C.MODES.timing.note_ar} حتى ${TV.doc().as_of}.${TV.doc().model.rule.fired ? ` ${TV.doc().model.rule.label_ar}.` : ''}`
          : C.MODES[S.mode].note_ar + (hoodMode && HL.quarters[S.quarter] === HL.partial ? ' هذا الربع منشور ناقصًا.' : '');
        // One source line on the map; the match rate is stated once, in «جودة البيانات» on «عن المنظومة».
        src.textContent = `${HL.source_ar}. نسبة مطابقة الأحياء في «جودة البيانات» على صفحة «عن المنظومة».`;
        src.hidden = false;
      };
      this.sync();
      return box;
    },
  });
  return new Ctl();
}

// ---------------------------------------------------------------- hit-testing
function buildGrid(rows) {
  grid = new Map();
  rows.forEach((row, i) => {
    const cells = new Set(row[0].map((p) => `${Math.floor(p[0] / 0.01)},${Math.floor(p[1] / 0.01)}`));
    for (const c of cells) { if (!grid.has(c)) grid.set(c, []); grid.get(c).push(i); }
  });
}

function candidates(ll, tolPx) {
  const mpp = 40075016 * Math.cos(ll.lat * Math.PI / 180) / 2 ** (M.getZoom() + 8);
  const r = Math.max(1, Math.ceil((tolPx * mpp) / 1100));
  const cy = Math.floor(ll.lat / 0.01), cx = Math.floor(ll.lng / 0.01), out = new Set();
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) for (const i of grid.get(`${cy + dy},${cx + dx}`) || []) out.add(i);
  return [...out];
}

const px = (ll) => { const p = M.latLngToContainerPoint(ll); return [p.x, p.y]; };

function hoodAt(ll, p) {
  const pts = HL.hoods.filter((h) => h.kind === 'point').map((h) => [h.k, px(h.pt)]);
  const hp = C.nearestPoint(p, pts, 14);
  if (hp) return hp.key;
  const h = HL.hoods.find((x) => x.kind === 'polygon' && C.inRings(ll.lat, ll.lng, x.rings));
  return h ? h.k : null;
}

function onClick(e) {
  if (!S.on) return;
  const t = e.originalEvent?.target;
  if (t && t.closest && t.closest('.leaflet-interactive, .leaflet-marker-icon:not(.twm-label), .twm-ctl, .twm-drawer')) return; // a Rased pin or popup got it
  const p = px(e.latlng), z = M.getZoom(), v = C.visibleAt(z);
  if (v.pois) {
    const pts = LY.pois.map((q, k) => [k, q]).filter(([, q]) => S.pois[q[0]]).map(([k, q]) => [k, px([q[2], q[3]])]);
    const hit = C.nearestPoint(p, pts, 14);
    if (hit) { openPoi(hit.key); return; }
  }
  if (hoody()) {
    const k = hoodAt(e.latlng, p);
    if (k != null) { openHood(k); return; }
  }
  const segs = candidates(e.latlng, 10).map((i) => [i, window.SEGS.rows[i][0].map(px)]);
  if (v.sidewalks) for (const [id, pl] of swLines) segs.push([id, pl.getLatLngs().map(px)]);
  const hit = C.nearestLine(p, segs, 10);
  if (hit) openAsset(hit.key);
}

// ---------------------------------------------------------------- drawer
function ensureDrawer() {
  if (drawer) return drawer;
  const host = document.getElementById('map')?.closest('section') || document.body;
  drawer = el('aside', { class: 'twm-drawer', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'twmTitle', hidden: true, dir: 'rtl' });
  const close = el('button', { type: 'button', class: 'twm-close', 'aria-label': 'إغلاق البطاقة', onclick: closeDrawer });
  close.innerHTML = icon('close');
  drawer.append(el('div', { class: 'twm-head' }, el('div', { class: 'twm-titles' }, el('h2', { class: 'twm-title', id: 'twmTitle', tabindex: '-1' }), el('p', { class: 'twm-kind', id: 'twmKind' })), close),
    el('div', { class: 'twm-body twin', id: 'twmBody' }), el('div', { class: 'tw-print', 'aria-hidden': 'true' }));
  host.append(drawer);
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !drawer.hidden) closeDrawer(); });
  addEventListener('hashchange', closeDrawer);
  return drawer;
}

function openDrawer(kind, title, ...content) {
  const d = ensureDrawer();
  d.querySelector('#twmKind').textContent = kind;
  d.querySelector('#twmTitle').textContent = title;
  d.querySelector('#twmBody').replaceChildren(...content.filter(Boolean));
  d.hidden = false;
  d.querySelector('#twmBody').scrollTop = 0;
  d.querySelector('#twmTitle').focus({ preventScroll: true });
  return d;
}

/** Phone: the sheet covers the lower part of the screen, so bring the map up under the platform's
    sticky header and pan the tapped feature into the strip left above the sheet. */
function keepInView(ll) {
  if (!ll || !drawer || drawer.hidden || !matchMedia('(max-width: 720px)').matches) return;
  const head = document.querySelector('.top');
  const off = head && getComputedStyle(head).position === 'sticky' ? head.getBoundingClientRect().height : 0;
  const top = M.getContainer().getBoundingClientRect().top;
  if (Math.abs(top - off - 8) > 4) scrollBy({ top: top - off - 8, behavior: 'instant' });
  const mr = M.getContainer().getBoundingClientRect();
  const visH = Math.max(80, Math.min(drawer.getBoundingClientRect().top, mr.bottom) - Math.max(mr.top, off));
  const p = M.latLngToContainerPoint(ll);
  M.panBy([p.x - mr.width / 2, p.y - (Math.max(mr.top, off) - mr.top) - visH / 2], { animate: false });
}

function closeDrawer() {
  if (drawer) { drawer.hidden = true; delete drawer.dataset.kind; }
  hi?.clearLayers();
}

function highlight(latlngs, focus = false) {
  hi.clearLayers();
  for (const ll of latlngs) L.polyline(ll, { renderer: lines[0]?.options.renderer, pane: 'twinLines', interactive: false, color: '#0E7FC0', weight: 9, opacity: 0.6, lineCap: 'round' }).addTo(hi);
  if (focus && latlngs.length) {
    const b = L.latLngBounds(latlngs.flat());
    if (!M.getBounds().contains(b)) M.fitBounds(b, { padding: [40, 40], maxZoom: Math.max(M.getZoom(), 15), animate: false });
  }
}

/** A list of segments: named ones on their own line, unnamed ones grouped under their place. */
function segmentList(idx, limit = 40) {
  const items = idx.slice(0, limit).map((i) => ({ i, name: LY.segments[i][1], place: segPlace(i), imp: LY.segments[i][0] }));
  const { named, groups: g } = C.groupByPlace(items);
  const item = (it, text) => el('li', {}, el('button', { type: 'button', class: 'linkish', text, onclick: () => openAsset(it.i) }),
    el('span', { class: 'muted small', text: ` · الأهمية ${it.imp}` }));
  return el('div', { class: 'twm-segs' },
    named.length ? el('ul', { class: 'twm-list' }, named.map((it) => item(it, it.name))) : null,
    g.map(({ place, list }) => el('div', { class: 'twm-group' },
      el('p', { class: 'twm-group-h', text: `${place} · ${list.length === 1 ? 'مقطع واحد' : list.length === 2 ? 'مقطعان' : `${list.length} ${list.length <= 10 ? 'مقاطع' : 'مقطعًا'}`}` }),
      el('ul', { class: 'twm-list' }, list.map((it) => item(it, clsLabel(it.i)))))));
}

/** A pavement segment (SEGS row index) or a sidewalk id. */
export async function openAsset(key) {
  const id = typeof key === 'number' ? D.ids[key][0] : key;
  const a = await T.findAsset(id);
  if (!a) return;
  const line = a.geom || window.SEGS.rows[a.i][0];
  highlight([line]);
  const card = el('div', { class: 'twm-card' });
  const toPanel = el('a', { href: '#rased', class: 'btn ghost small', text: 'افتح في لوحة التوأم في راصد' });
  toPanel.addEventListener('click', (e) => { e.preventDefault(); window.__rasedOpenTwin?.(a.mid[0], a.mid[1]); });
  // The budget allocator (T.renderBudgetInto) stays in the code but is not shown (owner, 2026-12-01).
  const d = openDrawer(a.type === 'sidewalk' ? 'رصيف' : 'مقطع طريق', T.displayName(a), card, el('div', { class: 'row' }, toPanel));
  d.dataset.kind = 'asset';
  T.renderAssetCard(card, a, { prefix: 'twm', withMap: false, printBox: d.querySelector('.tw-print') });
  card.querySelector('.tw-asset-head h2')?.remove(); // the drawer title already names it
  keepInView(line[Math.floor(line.length / 2)]);
}

/** The neighbourhood's probable-cause card from the open data (rules, evidence, confidence, data to confirm). */
function causeSection(h) {
  const sec = el('section', { class: 'tw-sec twm-pc' }, el('h3', { class: 'h3', text: 'السبب المحتمل' }), el('p', { class: 'muted small', text: 'جارٍ التحميل…' }));
  CA.loadCauses().then((doc) => {
    const card = doc.hoods_list.find((x) => x.k === h.k) || null;
    const d = el('div', { class: 'pc-card' }); d.innerHTML = CA.cardHtml(CA.probableCause(null, card), doc.period_ar);
    const kids = [sec.firstChild, d];
    if (card?.pattern) {   // recurring pattern (18 months) and the lighting card, from the same file
      const TR = { rising: 'صاعد', falling: 'هابط', steady: 'مستقر', new: 'جديد', none: 'غير محدد' };
      // «نمط مزمن» is a validated signal for roads only; for lighting the same count is a description (owner, 2026-12-02)
      const tag = (s, p) => (!p.chronic ? '' : s === 'road' ? ' (نمط مزمن)' : ' (نمط متكرر وصفي، غير مثبت إشارةً)');
      const line = (s, ar) => { const p = card.pattern[s]; return `${ar}: ضمن أعلى 20% في ${p.quarters_in_top20} من 6 أرباع${tag(s, p)}، بلاغات في ${p.months_with_reports} من 18 شهرًا، الاتجاه ${TR[p.trend]}.`; };
      kids.push(el('div', { class: 'twm-pattern' }, el('h4', { class: 'twm-fc-h', text: 'النمط المتكرر' }), el('p', { class: 'small', text: line('road', 'الطرق') }), el('p', { class: 'small', text: line('lighting', 'الإنارة') }),
        card.pattern.road.repeated_subs?.length ? el('p', { class: 'muted small', text: `أنواع تكررت في ربعي 2026: ${card.pattern.road.repeated_subs.map((x) => `${x.sub} (${x.q1} ثم ${x.q2})`).join('، ')}.` }) : null));
      if (card.lighting?.causes?.length) {
        const l = el('div', { class: 'pc-card twm-pc-light' });
        l.innerHTML = `<h4 class="twm-fc-h">الإنارة: السبب المحتمل</h4>${CA.cardHtml({ ...CA.probableCause(null, { ...card, causes: card.lighting.causes }), needs_records: [] }, '')}`;
        kids.push(l);
      }
    }
    sec.replaceChildren(...kids);
  }).catch(() => sec.replaceChildren(sec.firstChild, el('p', { class: 'muted', text: `${C.NO_DATA_AR}: تعذّر تحميل بطاقات الأسباب المحتملة.` })));
  return sec;
}

const TIER_AR = { high: 'مرتفع', medium: 'متوسط', low: 'منخفض' }, CONF_AR = { high: 'عالية', medium: 'متوسطة', low: 'منخفضة' };
/** One asset class's priority for a neighbourhood: score and rank first (a ranking tool), then the expected count that
    sets the order with its interval (named by its measured coverage), tier, hotspot probability, confidence, the observed signals, and missing data. */
function fcBlock(doc, h) {
  const f = doc.byK.get(h.k), title = `${doc.class_ar}: أولوية ${doc.target_ar}`;
  if (!f) return el('div', { class: 'twm-fc-c', 'data-class': doc.class }, el('h4', { class: 'twm-fc-h', text: title }), el('p', { class: 'muted small', text: `${C.NO_DATA_AR}: لا بلاغات ${doc.noun_ar} سابقة لهذا الحي يُبنى عليها توقع.` }));
  const b = doc.backtest.published;
  return el('div', { class: 'twm-fc-c', 'data-class': doc.class, 'data-tier': f.tier },
    el('h4', { class: 'twm-fc-h', text: title }),
    el('div', { class: 'twm-fc-kv' },
      el('div', {}, el('b', { class: 'num', text: String(f.score) }), el('span', { text: doc.class === 'road' ? 'درجة أولوية الطريق' : 'درجة الأولوية' })),
      el('div', {}, el('b', { class: 'num', text: fmt(f.pred) }), el('span', { text: `بلاغ ${doc.noun_ar} متوقَّع (يحدد الترتيب)` })),
      el('div', {}, el('b', { class: 'num', text: C.intervalAr(f) }), el('span', { text: doc.interval?.short_ar || 'نطاق تقديري' }))),
    el('p', { class: 'twm-fc-line' }, el('span', { class: `twm-tier t-${f.tier}`, text: `الفئة: ${TIER_AR[f.tier]}` }),
      ` الترتيب ${fmt(f.rank)} من ${fmt(doc.hoods)} حيًا · احتمال أن يكون ضمن أعلى 20%: ${Math.round(f.p_hot * 100)}% · الثقة: ${CONF_AR[f.conf]}${f.conf_why.length ? ` (${f.conf_why.join('، ')})` : ''}.`),
    whyHereBlock(doc, f),
    el('p', { class: 'twm-fc-sub', text: 'مؤشرات مرصودة' }),
    el('ul', { class: 'twm-fc-list' }, f.factors.map((x) => el('li', { 'data-dir': x.dir, text: x.ar }))),
    el('p', { class: 'muted small', text: `${doc.factors_note_ar} الطريقة: ${doc.method_ar}؛ أداة ترتيب: في الاختبار على ${doc.backtest.quarters.length} أرباع لم ترها، تطابق الترتيب ${b.spearman.toFixed(2)} ودقة أعلى 20% ${Math.round(b.precision_at_k * 100)}%، وخطأ العدد ${Math.round(b.wape * 100)}%. ${doc.score_ar}` }),
    el('p', { class: 'muted small', text: `بيانات غير متوفرة للتوقع: ${doc.missing_ar.slice(0, 4).join('، ')}${doc.class === 'road' && f.no_osm ? '، أطوال طرق الحي (لا حدود له في OpenStreetMap)' : ''}.` }));
}
/** «لماذا هنا؟»: the numbers behind the rank (twin-map-core whyHereLines), the fixed scope line and the neutral use. */
function whyHereBlock(doc, f) {
  const w = C.whyHereLines(f, WHY, doc.class, doc.class_ar, doc.hoods);
  if (!w) return null;
  return el('div', { class: 'twm-why', 'data-why': doc.class },
    el('p', { class: 'twm-fc-sub', text: 'لماذا هنا؟' }),
    el('ul', { class: 'twm-fc-list' }, w.lines.map((t) => el('li', { text: t }))),
    el('p', { class: 'muted small', text: `${w.scope_ar}. ${w.use_ar}، ولا يعني أن البلاغات ستقع حتمًا.${w.prev_ar ? ` ${w.prev_ar}` : ''}` }));
}
/** Sidewalks: nine months of data only, so what was observed and its average, with the honest verdict; not a tier. */
function sidewalkBlock(doc, h) {
  const f = doc.byK.get(h.k);
  return el('div', { class: 'twm-fc-c', 'data-class': 'sidewalk' }, el('h4', { class: 'twm-fc-h', text: `${doc.class_ar}: ما رُصد في 2026` }),
    el('p', { class: 'twm-fc-line', text: f ? `${f.q.map((x, i) => `${fmt(x)} في ${doc.quarters_ar[i]}`).join('، ')}؛ متوسطها ${f.pred} — ثقة منخفضة، بلا نطاق.` : 'لا بلاغات أرصفة مسجّلة لهذا الحي في 2026.' }),
    el('p', { class: 'muted small', text: doc.verdict_ar }));
}
/** Early alerts raised for this neighbourhood (data/real/alerts-940.json): why, and the suggested preventive action. */
function alertBlock(h) {
  const mine = (ALERTS?.alerts || []).filter((a) => a.k === h.k);
  if (!mine.length) return null;
  return el('div', { class: 'twm-alerts' }, mine.map((a) => el('div', { class: `twm-alert l-${a.level}`, 'data-class': a.class },
    el('p', {}, el('b', { text: `تنبيه مبكر (${a.level_ar}) — ${a.class_ar}` })),
    el('ul', { class: 'small' }, a.triggers.map((t) => el('li', { text: t.tested ? `${t.ar} (قاعدة دقتها ${Math.round(t.precision * 100)}% في الاختبار)` : `${t.ar} (نمط غير مثبت: لم يتفوق في الاختبار)` }))),
    el('p', { class: 'small', text: `الإجراء الوقائي المقترح: ${a.action.ar}` }))),
    el('p', { class: 'muted small', text: ALERTS.disclaimer_ar }));
}
/** The neighbourhood's next-quarter forecast for the three asset classes. */
function forecastSection(h) {
  if (!FCALL) return null;
  return el('section', { class: 'tw-sec twm-fc' }, el('h3', { class: 'h3', text: `توقع ${FCALL.target_ar}` }), alertBlock(h),
    fcBlock(FCALL, h), FCALL.classes?.lighting ? fcBlock(FCALL.classes.lighting, h) : null, FCALL.classes?.sidewalk ? sidewalkBlock(FCALL.classes.sidewalk, h) : null);
}

/** A neighbourhood: its real 940 road reports by quarter and its excavation permits (open data). */
export function openHood(k) {
  const h = typeof k === 'number' ? HL.hoods[k] : HL.hoods.find((x) => x.name === k || x.name940 === k);
  if (!h) return;
  if (!hoody()) setMode('hoods');
  hi.clearLayers();
  if (h.kind === 'polygon') {
    L.polygon(h.rings, { renderer: lines[0]?.options.renderer, pane: 'twinLines', interactive: false, color: '#0E7FC0', weight: 4, opacity: 0.9, fill: false }).addTo(hi);
    const b = L.latLngBounds(h.rings.flat());
    if (!M.getBounds().contains(b)) M.fitBounds(b, { padding: [40, 40], maxZoom: Math.max(M.getZoom(), 14), animate: false });
  } else {
    L.circleMarker(h.pt, { renderer: lines[0]?.options.renderer, pane: 'twinLines', interactive: false, radius: 14, color: '#0E7FC0', weight: 4, fill: false }).addTo(hi);
  }
  const Q = HL.quarters, q = S.quarter, n = h.road[q];
  const full = Q.map((x, i) => i).filter((i) => Q[i] !== HL.partial);
  const prev = full.filter((i) => i < q), avg = prev.length ? prev.reduce((s, i) => s + h.road[i], 0) / prev.length : null;
  const cmp = avg == null ? '' : n > avg * 1.15 ? `أعلى من متوسط أرباعه السابقة (${fmt(avg)})` : n < avg * 0.85 ? `أقل من متوسط أرباعه السابقة (${fmt(avg)})` : `قريب من متوسط أرباعه السابقة (${fmt(avg)})`;
  const excTot = h.exc.reduce((s, x) => s + x, 0), excKm = h.exc_m.reduce((s, x) => s + x, 0) / 1000;
  const mx = Math.max(1, ...h.road);
  const bars = el('div', { class: 'twm-qbars', role: 'img', 'aria-label': `بلاغات الطرق في ${h.name} حسب الربع` },
    Q.map((x, i) => el('div', { class: `twm-qbar${i === q ? ' on' : ''}${x === HL.partial ? ' partial' : ''}`, title: `${HL.quarters_ar[i]}: ${fmt(h.road[i])}` },
      el('b', { class: 'num', text: fmt(h.road[i]) }), el('i', { style: `--h:${Math.max(3, (h.road[i] / mx) * 100)}%` }),
      el('span', { text: x.replace(/^20(\d\d)-q(\d)$/, 'ر$2 $1') }))));
  const tbl = el('div', { class: 'table-wrap twm-hood-t' }, el('table', { class: 'cases' },
    el('caption', { class: 'muted small', text: 'الأرقام كما نشرتها الأمانة لكل ربع' }),
    el('thead', {}, el('tr', {}, ['الربع', 'بلاغات الطرق', 'كل البلاغات', 'تصاريح الحفر'].map((t) => el('th', { scope: 'col', text: t })))),
    el('tbody', {}, Q.map((x, i) => { const xi = HL.exc_quarters.indexOf(x); return el('tr', {}, el('td', { text: HL.quarters_ar[i] }),
      el('td', { class: 'num', text: fmt(h.road[i]) }), el('td', { class: 'num', text: fmt(h.all[i]) }), el('td', { class: 'num', text: xi >= 0 ? fmt(h.exc[xi]) : 'غير منشور' })); }))));
  const top = h.kind === 'polygon'
    ? LY.segments.map((s, i) => i).filter((i) => { const r = window.SEGS.rows[i][0]; const m = r[Math.floor(r.length / 2)]; return C.inRings(m[0], m[1], h.rings); }).sort((a, b) => LY.segments[b][0] - LY.segments[a][0])
    : [];
  const tm = S.mode === 'timing' && TV ? TV.hoodSection(h.k, (key, th) => TV.dispatchTask(key, th)) : null;
  const d = openDrawer(`${tm ? 'المستوى: حي' : 'حي'} · بلدية ${h.muni}`, h.name,
    el('p', { class: 'twm-scope', role: 'note', text: HL.no_xy_ar }),
    tm,
    el('p', { class: 'tw-summary', text: `في ${HL.quarters_ar[q]} ${fmt(n)} ${n === 1 ? 'بلاغ' : n === 2 ? 'بلاغان' : n >= 3 && n <= 10 ? 'بلاغات' : 'بلاغًا'} طرق وأرصفة في هذا الحي${cmp ? `، ${cmp}` : ''}. ومنذ 2025 صدر فيه ${fmt(excTot)} تصريح حفريات بطول ${excKm.toFixed(1)} كم.` }),
    forecastSection(h),
    causeSection(h),
    el('section', { class: 'tw-sec' }, el('h3', { class: 'h3', text: 'بلاغات الطرق حسب الربع' }), bars, tbl),
    top.length ? el('section', { class: 'tw-sec' }, el('h3', { class: 'h3', text: 'أهم مقاطع الطرق داخل الحي' }),
      el('p', { class: 'muted small', text: 'مرتّبة بالأهمية (سياسة). البلاغات لا تُوزّع على المقاطع لأن البيانات بلا إحداثيات.' }), segmentList(top, 12)) : null,
    el('p', { class: 'muted small', text: `${HL.source_ar}. الاسم في البلاغات: «${h.name940}». ${h.kind === 'polygon' ? 'الحدود' : 'الموقع (نقطة؛ لا حدود للحي في OpenStreetMap)'}: OpenStreetMap ${h.osm} (ODbL). ${HL.norm_rule_ar}` }));
  d.dataset.kind = 'hood';
  keepInView(h.pt);
}

/** A point of interest: which segments it raises (the importance score's 300 m rule). */
export function openPoi(k) {
  const [kind, name, la, lo, osm, segs, sws] = LY.pois[k];
  const lls = [...segs.map((i) => window.SEGS.rows[i][0]), ...sws.map((id) => swLines.get(id)?.getLatLngs()).filter(Boolean)];
  highlight(lls, true);
  const w = D.cfg.importance.poi[kind];
  const sorted = [...segs].sort((a, b) => LY.segments[b][0] - LY.segments[a][0]);
  const d = openDrawer(name ? C.POI_AR[kind] : 'لا اسم له في OpenStreetMap', name || C.POI_AR[kind],
    el('p', { text: `يرفع أهمية ${segs.length} مقطع طريق${sws.length ? ` و${sws.length} رصيفًا` : ''} ضمن ${LY.radius_m} م (+${Math.round(w.each * 100)} لكل ${C.POI_AR[kind]}، بحد أقصى +${Math.round(w.cap * 100)}).` }),
    segs.length ? segmentList(sorted, 40) : el('p', { class: 'muted', text: 'لا مقاطع ضمن النطاق.' }),
    segs.length > 40 ? el('p', { class: 'muted small', text: `والقائمة تعرض أهم 40 من ${segs.length}.` }) : null,
    el('p', { class: 'muted small', text: `المصدر: OpenStreetMap ${osm} (ODbL). أوزان الأهمية سياسة يعتمدها المهندس.` }));
  d.dataset.kind = 'poi';
  keepInView([la, lo]);
}

/** A Rased report pin: its saved card, and its segment when the location is real. */
export function openReport(rep, cardUrl) {
  const real = rep.location_source === 'gps' && !rep.demo_location;
  const seg = real && T.locatePavementAt ? T.locatePavementAt(rep.lat, rep.lon) : null;
  const go = seg ? el('button', { type: 'button', class: 'btn small', text: 'افتح المقطع في التوأم', onclick: () => openAsset(D.ids.findIndex((x) => x[0] === seg.id)) }) : null;
  const toRased = el('a', { href: '#rased', class: 'btn ghost small', text: 'افتح التقرير في راصد' });
  toRased.addEventListener('click', (e) => { e.preventDefault(); window.__rasedOpenCard?.(rep.id); });
  // The case's audit trail on this device (js/audit.js), checked hash by hash.
  const chain = audit.load(rep.id), trail = el('div', { class: 'twm-audit' });
  if (chain.length) audit.verify(chain).then((v) => trail.replaceChildren(audit.timelineEl(chain, v)));
  else trail.append(el('p', { class: 'muted small', text: 'لا سجل تدقيق لهذا البلاغ على هذا الجهاز.' }));
  const d = openDrawer('بلاغ من راصد', rep.title_ar || 'بلاغ',
    cardUrl ? el('img', { class: 'twm-cardimg', src: cardUrl, alt: 'بطاقة تقرير الحفرة' }) : el('p', { class: 'muted', text: 'لا بطاقة محفوظة لهذا البلاغ على هذا الجهاز.' }),
    el('p', { class: 'muted small', text: real ? (seg ? 'الموقع حقيقي (GPS) ويقع على مقطع في التوأم.' : 'الموقع حقيقي لكنه لا يطابق مقطعًا في التوأم ضمن 40 م.') : 'الموقع تجريبي، فلا يُربط بمقطع في التوأم.' }),
    trail,
    el('div', { class: 'row' }, go, toRased));
  d.dataset.kind = 'report';
  if (Number.isFinite(rep.lat) && Number.isFinite(rep.lon)) keepInView([rep.lat, rep.lon]);
}

/** Open the segment at a real location (from a Rased pin). */
export function openSegmentAt(lat, lon) {
  const hit = T.locatePavementAt ? T.locatePavementAt(lat, lon) : null;
  if (hit) openAsset(D.ids.findIndex((x) => x[0] === hit.id));
}

/** Matched neighbourhoods of one municipality (for the panel beside the map), most reports first. */
export function hoodsOf(muniAr) {
  return HL ? HL.hoods.filter((h) => h.muni === muniAr) : [];
}

const api = { mount, openAsset, openHood, openMuni, openPoi, openReport, openSegmentAt, hoodsOf, setOn, setMode, setQuarter, setBase,
  state: () => ({ ...S, segments: lines.length, sidewalks: swLines.size, hoods: HL?.hoods.length ?? 0, match: HL?.match ?? null }),
  layer: () => HL, forecast: () => FCALL, forecastClass: () => FC?.class ?? null, setForecastClass };
export default api;
