// The digital twin on SAHOOD's own «خريطة المخاطر» (the platform's Leaflet map `LM`, made by
// index.html's locked map code; nothing there is edited). rased/nav-link.js imports this module
// the first time the risk map exists, so the other sections load exactly as before.
//
// Adds, in its own panes below the platform's pins (alerts, districts, Rased pins stay on top):
//  - the 5,383 OSM road segments and 144 sidewalks, coloured by maintenance priority, importance
//    or change flags; no real data = neutral grey «لا تتوفر بيانات بعد»;
//  - Arabic labels from OSM by zoom: cities and neighbourhoods, then main streets, then schools,
//    hospitals, markets and mosques (the same POIs the importance score counts);
//  - a layer control with an Arabic legend, and the OSM (ODbL) attribution;
//  - a drawer (bottom sheet on a phone) with the twin card when a segment, sidewalk or POI is
//    tapped, without leaving the map.
// Lines use a canvas renderer with Leaflet's per-zoom simplification (smoothFactor); taps are
// found by hit-testing the click, so they work under the platform's panes.
import * as T from './twin.js';
import * as C from './twin-map-core.js';

const ROOT = new URL('../', import.meta.url); // …/rased/
let M = null, D = null, LY = null;
const S = { on: true, labels: true, mode: 'priority', pois: { school: true, hospital: true, market: true, mosque: true } };
const lines = [], swLines = new Map(), info = [];
const groups = {};
let grid = null, drawer = null, hi = null, zoomBucket = null, ui = null;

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
const css = (href, key) => {
  if (document.head.querySelector(`link[data-${key}]`)) return Promise.resolve();
  return new Promise((ok) => { const l = el('link', { rel: 'stylesheet', href, [`data-${key}`]: '' }); l.onload = l.onerror = ok; document.head.append(l); });
};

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

// ---------------------------------------------------------------- mount
export async function mount(LM) {
  if (M) return api;
  M = LM;
  await Promise.all([css(new URL('css/twin.css', ROOT).href, 'twin-css'), css(new URL('css/twin-map.css', ROOT).href, 'twin-map-css')]);
  D = await T.load();
  const r = await fetch(new URL(`twin/v1/${D.base}map-layer.json`, ROOT), { cache: 'no-cache' });
  if (!r.ok) throw new Error(`map-layer ${r.status}`);
  LY = await r.json();

  for (const [name, z] of [['twinLines', 395], ['twinLabels', 396]]) {
    if (!M.getPane(name)) { const p = M.createPane(name); p.style.zIndex = z; p.style.pointerEvents = 'none'; }
  }
  const renderer = L.canvas({ pane: 'twinLines', padding: 0.5 });
  const rows = window.SEGS?.rows || [];
  LY.segments.forEach((s, i) => { info[i] = { importance: s[0], priority: null, flags: [] }; });
  groups.lines = L.layerGroup();
  rows.forEach((row, i) => {
    const pl = L.polyline(row[0], { renderer, pane: 'twinLines', interactive: false, smoothFactor: 1.5, lineCap: 'round', opacity: 0.95 });
    lines[i] = pl; pl.addTo(groups.lines);
  });
  groups.sidewalks = L.layerGroup();
  for (const [id, imp, geom] of LY.sidewalks) {
    info[id] = { importance: imp, priority: null, flags: [] };
    const pl = L.polyline(geom, { renderer, pane: 'twinLines', interactive: false, smoothFactor: 1.5, dashArray: '3 4', weight: 2.2 });
    swLines.set(id, pl); pl.addTo(groups.sidewalks);
  }
  groups.hi = L.layerGroup();
  hi = groups.hi;
  buildLabels();
  buildGrid(rows);
  await refreshEvidence();
  ui = control();
  ui.addTo(M);
  M.on('zoomend', onZoom);
  M.on('click', onClick);
  addEventListener('storage', (e) => { if (e.key === 'rased.reports.v1') refreshEvidence().then(restyle); });
  setOn(S.on);
  onZoom();
  window.__twinMap = api;
  return api;
}

// ---------------------------------------------------------------- labels
function buildLabels() {
  const lab = (html, cls, ll, title) => L.marker(ll, { pane: 'twinLabels', interactive: false, keyboard: false,
    icon: L.divIcon({ className: `twm-label ${cls}`, html, iconSize: null }), title });
  groups.cities = L.layerGroup(); groups.hoods = L.layerGroup(); groups.streets = L.layerGroup();
  for (const [name, la, lo, place] of LY.hoods) {
    const big = place === 'city' || place === 'town';
    lab(`<span>${esc(name)}</span>`, big ? 'twm-city' : 'twm-hood', [la, lo]).addTo(big ? groups.cities : groups.hoods);
    if (big) lab(`<span>${esc(name)}</span>`, 'twm-hood twm-hood-city', [la, lo]).addTo(groups.hoods);
  }
  for (const [name, la, lo, ang] of LY.streets) {
    lab(`<span style="transform:translate(-50%,-50%) rotate(${ang}deg)">${esc(name)}</span>`, 'twm-street', [la, lo]).addTo(groups.streets);
  }
  groups.pois = {};
  for (const k of Object.keys(C.POI_AR)) groups.pois[k] = L.layerGroup();
  LY.pois.forEach(([k, name, la, lo]) => {
    const html = `<span class="twm-poi k-${k}">${icon(k)}</span>${name ? `<span class="twm-poi-name">${esc(name)}</span>` : ''}`;
    lab(html, 'twm-poi-wrap', [la, lo], name || C.POI_AR[k]).addTo(groups.pois[k]);
  });
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
  const z = M.getZoom();
  lines.forEach((pl, i) => {
    const c = C.classFor(S.mode, info[i]);
    const none = c === C.NONE;
    pl.setStyle({ color: c.color, weight: C.weightFor(LY.segments[i][2], z) * (none ? 0.8 : 1), opacity: none ? 0.8 : 0.95 });
  });
  for (const [id, pl] of swLines) { const c = C.classFor(S.mode, info[id]); pl.setStyle({ color: c.color, opacity: c === C.NONE ? 0.8 : 0.95 }); }
  if (ui) ui.legend();
}

function onZoom() {
  const z = M.getZoom(), v = C.visibleAt(z);
  const bucket = z >= 15 ? 2 : z <= 11 ? 0 : 1;
  if (bucket !== zoomBucket) { zoomBucket = bucket; restyle(); }
  const show = (g, on) => (on ? (M.hasLayer(g) || g.addTo(M)) : M.removeLayer(g));
  show(groups.sidewalks, S.on && v.sidewalks);
  show(groups.cities, S.on && S.labels && v.cities);
  show(groups.hoods, S.on && S.labels && v.hoods && !v.cities);
  show(groups.streets, S.on && S.labels && v.streets);
  for (const [k, g] of Object.entries(groups.pois)) show(g, S.on && S.pois[k] && v.pois);
  M.getPane('twinLabels').classList.toggle('twm-names', v.poiNames);
}

/** SAHOOD's own segment lines are simulated risk: hidden while the real-data twin layer is on. */
function platformLines(visible) {
  M.getPane('overlayPane').querySelectorAll('canvas').forEach((c) => { c.style.visibility = visible ? '' : 'hidden'; });
}

function setOn(on) {
  S.on = on;
  if (on) { groups.lines.addTo(M); hi.addTo(M); M.attributionControl.addAttribution(LY_ATTR); }
  else { M.removeLayer(groups.lines); M.removeLayer(hi); M.attributionControl.removeAttribution(LY_ATTR); closeDrawer(); }
  platformLines(!on);
  onZoom();
}
const LY_ATTR = 'التوأم الرقمي: © <a href="https://www.openstreetmap.org/copyright" rel="noopener noreferrer">مساهمو OpenStreetMap</a>، رخصة ODbL';

// ---------------------------------------------------------------- control (layers, colour-by, legend)
function control() {
  const Ctl = L.Control.extend({
    options: { position: 'topright' },
    onAdd(map) {
      const box = el('div', { class: 'twm-ctl leaflet-bar', dir: 'rtl' });
      const toggle = el('button', { type: 'button', class: 'twm-ctl-btn', 'aria-expanded': 'false', 'aria-controls': 'twmPanel', title: 'طبقات التوأم الرقمي' });
      toggle.innerHTML = `${icon('layers')}<span>التوأم الرقمي</span>`;
      const panel = el('div', { class: 'twm-panel', id: 'twmPanel', hidden: true });
      const chk = (label, checked, on) => { const i = el('input', { type: 'checkbox' }); i.checked = checked; i.addEventListener('change', () => on(i.checked)); return el('label', { class: 'twm-chk' }, i, el('span', { text: label })); };
      const sel = el('select', { id: 'twmMode', 'aria-label': 'تلوين المقاطع حسب' }, Object.entries(C.MODES).map(([k, m]) => el('option', { value: k, text: m.ar })));
      sel.value = S.mode;
      sel.addEventListener('change', () => { S.mode = sel.value; restyle(); });
      const leg = el('ul', { class: 'twm-legend', 'aria-label': 'مفتاح الألوان' });
      const note = el('p', { class: 'twm-note' });
      panel.append(
        chk('طبقة التوأم', S.on, setOn), chk('الأسماء', S.labels, (v) => { S.labels = v; onZoom(); }),
        el('fieldset', { class: 'twm-fs' }, el('legend', { text: 'المعالم' }),
          Object.entries(C.POI_AR).map(([k, ar]) => { const c = chk(ar, S.pois[k], (v) => { S.pois[k] = v; onZoom(); }); c.insertAdjacentHTML('afterbegin', `<span class="twm-poi k-${k} sm">${icon(k)}</span>`); return c; })),
        el('label', { class: 'twm-field' }, el('span', { text: 'التلوين حسب' }), sel), leg, note,
        el('p', { class: 'twm-note', text: 'بيانات حقيقية فقط. خطوط الخطورة المحاكاة في صاهود مخفية ما دامت طبقة التوأم ظاهرة. اضغط مقطعًا أو معلمًا لفتح بطاقته.' }));
      toggle.addEventListener('click', () => { const open = panel.hidden; panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); });
      // open at first only where it leaves most of the map visible (the platform's map is ~530 px wide on a laptop)
      if (map.getSize().x >= 760) { panel.hidden = false; toggle.setAttribute('aria-expanded', 'true'); }
      box.append(toggle, panel);
      L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
      this.legend = () => {
        leg.replaceChildren(...C.legend(S.mode).map((c) => el('li', {}, el('span', { class: `twm-sw${c === C.NONE ? ' none' : ''}`, style: `--c:${c.color}` }), el('span', { text: c.ar }))));
        note.textContent = C.MODES[S.mode].note_ar;
      };
      this.legend();
      return box;
    },
  });
  const c = new Ctl();
  return c;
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

function onClick(e) {
  if (!S.on) return;
  const t = e.originalEvent?.target;
  if (t && t.closest && t.closest('.leaflet-interactive, .leaflet-marker-icon, .twm-ctl, .twm-drawer')) return; // a platform pin or popup got it
  const p = px(e.latlng), z = M.getZoom(), v = C.visibleAt(z);
  if (v.pois) {
    const pts = LY.pois.map((q, k) => [k, q]).filter(([, q]) => S.pois[q[0]]).map(([k, q]) => [k, px([q[2], q[3]])]);
    const hit = C.nearestPoint(p, pts, 14);
    if (hit) { openPoi(hit.key); return; }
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
  if (drawer) drawer.hidden = true;
  hi?.clearLayers();
}

function highlight(latlngs, focus = false) {
  hi.clearLayers();
  for (const ll of latlngs) L.polyline(ll, { renderer: lines[0]?.options.renderer, pane: 'twinLines', interactive: false, color: '#0E4C75', weight: 8, opacity: 0.55, lineCap: 'round' }).addTo(hi);
  if (focus && latlngs.length) {
    const b = L.latLngBounds(latlngs.flat());
    if (!M.getBounds().contains(b)) M.fitBounds(b, { padding: [40, 40], maxZoom: Math.max(M.getZoom(), 15), animate: false });
  }
}

/** A pavement segment (SEGS row index) or a sidewalk id. */
export async function openAsset(key) {
  const id = typeof key === 'number' ? D.ids[key][0] : key;
  const a = await T.findAsset(id);
  if (!a) return;
  const line = a.geom || window.SEGS.rows[a.i][0];
  highlight([line]);
  const card = el('div', { class: 'twm-card' });
  const budget = el('div', { class: 'tw-sec' });
  const toPanel = el('a', { href: '#rased', class: 'btn ghost small', text: 'افتح في لوحة التوأم في راصد' });
  toPanel.addEventListener('click', (e) => { e.preventDefault(); window.__rasedOpenTwin?.(a.mid[0], a.mid[1]); });
  const d = openDrawer(a.type === 'sidewalk' ? 'رصيف' : 'مقطع طريق', a.name || `${D.cfg.importance.class_ar[a.cls] || a.cls} بلا اسم`, card, budget, el('div', { class: 'row' }, toPanel));
  T.renderAssetCard(card, a, { prefix: 'twm', withMap: false, printBox: d.querySelector('.tw-print') });
  card.querySelector('.tw-asset-head h2')?.remove(); // the drawer title already names it
  T.renderBudgetInto(budget, a.muni, 'twm');
  keepInView(line[Math.floor(line.length / 2)]);
}

/** A point of interest: which segments it raises (the importance score's 300 m rule). */
export function openPoi(k) {
  const [kind, name, la, lo, osm, segs, sws] = LY.pois[k];
  const lls = [...segs.map((i) => window.SEGS.rows[i][0]), ...sws.map((id) => swLines.get(id)?.getLatLngs()).filter(Boolean)];
  highlight(lls, true);
  const list = el('ul', { class: 'twm-list' }, segs.slice(0, 40).map((i) => {
    const [imp, nm, cls] = LY.segments[i];
    return el('li', {}, el('button', { type: 'button', class: 'linkish', text: nm || `${D.cfg.importance.class_ar[LY.cls[cls]] || LY.cls[cls]} بلا اسم`, onclick: () => openAsset(i) }),
      el('span', { class: 'muted small', text: ` · الأهمية ${imp}` }));
  }));
  const w = D.cfg.importance.poi[kind];
  openDrawer(name ? C.POI_AR[kind] : 'بلا اسم في OpenStreetMap', name || C.POI_AR[kind],
    el('p', { text: `يرفع أهمية ${segs.length} مقطع طريق${sws.length ? ` و${sws.length} رصيفًا` : ''} ضمن ${LY.radius_m} م (+${Math.round(w.each * 100)} لكل ${C.POI_AR[kind]}، بحد أقصى +${Math.round(w.cap * 100)}).` }),
    segs.length ? list : el('p', { class: 'muted', text: 'لا مقاطع ضمن النطاق.' }),
    segs.length > 40 ? el('p', { class: 'muted small', text: `والقائمة تعرض أول 40 من ${segs.length}.` }) : null,
    el('p', { class: 'muted small', text: `المصدر: OpenStreetMap ${osm} (ODbL). أوزان الأهمية سياسة يعتمدها المهندس.` }));
  keepInView([la, lo]);
}

/** A Rased report pin: its saved card, and its segment when the location is real. */
export function openReport(rep, cardUrl) {
  const real = rep.location_source === 'gps' && !rep.demo_location;
  const seg = real && T.locatePavementAt ? T.locatePavementAt(rep.lat, rep.lon) : null;
  const go = seg ? el('button', { type: 'button', class: 'btn small', text: 'افتح المقطع في التوأم', onclick: () => openAsset(D.ids.findIndex((x) => x[0] === seg.id)) }) : null;
  const toRased = el('a', { href: '#rased', class: 'btn ghost small', text: 'افتح التقرير في راصد' });
  toRased.addEventListener('click', (e) => { e.preventDefault(); window.__rasedOpenCard?.(rep.id); });
  openDrawer('بلاغ من راصد', rep.title_ar || 'بلاغ',
    cardUrl ? el('img', { class: 'twm-cardimg', src: cardUrl, alt: 'بطاقة تقرير الحفرة' }) : el('p', { class: 'muted', text: 'لا بطاقة محفوظة لهذا البلاغ على هذا الجهاز.' }),
    el('p', { class: 'muted small', text: real ? (seg ? 'الموقع حقيقي (GPS) ويقع على مقطع في التوأم.' : 'الموقع حقيقي لكنه لا يطابق مقطعًا في التوأم ضمن 40 م.') : 'الموقع تجريبي، فلا يُربط بمقطع في التوأم.' }),
    el('div', { class: 'row' }, go, toRased));
  if (Number.isFinite(rep.lat) && Number.isFinite(rep.lon)) keepInView([rep.lat, rep.lon]);
}

/** Open the segment at a real location (from a Rased pin). */
export function openSegmentAt(lat, lon) {
  const hit = T.locatePavementAt ? T.locatePavementAt(lat, lon) : null;
  if (hit) openAsset(D.ids.findIndex((x) => x[0] === hit.id));
}

const api = { mount, openAsset, openPoi, openReport, openSegmentAt, state: () => ({ ...S, segments: lines.length, sidewalks: swLines.size }), setOn, setMode: (m) => { S.mode = m; restyle(); } };
export default api;
