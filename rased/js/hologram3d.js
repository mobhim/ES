// The standalone 3D page (rased/hologram-demo/index.html; public since 2026-12-15). Since 2026-12-20 Rased's «ثلاثي الأبعاد»
// tab shows the owner's real scans inside the section (js/scanmesh.js) and no longer links here; this URL keeps working.
// Two linked views of one pothole, on the same pack, the same section A–A and the same values:
//   «ثلاثي الأبعاد» (opens first) the hologram on its dark stage (hologram3d-stage.js): build-in, idle rotation, floating
//                             callouts, the section blade with its live profile, the morph to the patched surface;
//   «ورقة تقرير»              the report sheet: plan view, section A–A, a 3D drawing, a data table and a title block,
//                             with PNG and PDF export.
// Values float and print only for a measured pack whose scale check is confirmed; otherwise «غير مقاس» or
// «بانتظار التحقق من المقياس». Without WebGL 2 the page opens the sheet with the plan, the section and the table.
// Reused from the page: contours.js (iso lines), surface.js (void cue), hologram.js (its deep-brown ground), the
// vendored three.js and OrbitControls. viewer3d.js itself is not changed.
// Data: ./hologram-data/ next to the page, shipped with the site (export_site.py); without it «لا تتوفر بيانات بعد».
import { contourLevel } from './contours.js';
import { voidCue } from './surface.js';
import { SheetView3D, SHADE_TOP_NO_SCALE } from './hologram3d-view.js';
import { HoloStage } from './hologram3d-stage.js';
import { drawPlan, drawSection, drawDepthScale, drawPhoto, drawSheet, DARK_INKS } from './hologram3d-draw.js';
import {
  MODES, EMPTY_AR, LOCKED_AR, NO_3D_AR, AT_LEAST_AR, modeAllowed, firstMode, decodePack, photoBytes, modeLabel, noneText,
  displayModel, sectionAt, tableRows, shownMeasures, calloutModel, coverageNote, qualityFor, arAllowed, attribution,
  scaleNote, isTestInput, exportAllowed, TEST_INPUT_AR, NO_EXPORT_TEST_AR, acceptanceNote, SEVERITY_SOURCE_AR,
} from './hologram3d-core.js';

const DATA = new URL('../hologram-demo/hologram-data/', import.meta.url);
const QS = new URLSearchParams(location.search);
const $ = (q) => document.querySelector(q);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'text') e.textContent = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids);
  return e;
};
const ltr = (s) => el('bdi', { dir: 'ltr', text: s });
const PHONE = matchMedia('(max-width: 719px), (pointer: coarse)');
const VIEW_TITLE = { solid: 'منظور ثلاثي الأبعاد', lines: 'منظور ثلاثي الأبعاد: خطوط السطح', photo: 'الصورة الأصلية والحدود' };
const AFTER_AR = 'بعد الترقيع: تصوّر، ليس قياسًا.';

const state = {
  index: null, mode: null, i: 0, pack: null, field: null, model: null, sec: null, photo: null, after: false, view: 'solid', cut: 0.5,
  screen: 'holo', blade: false, view3d: null, stage: null, stageKey: null, no3d: false, xr: false, seq: 0, plan: null, quality: null,
};
window.__holo3d = state;   // for the browser checks

function webgl2Available() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch { return false; }
}

async function getJson(rel) {
  const r = await fetch(new URL(rel, DATA), { cache: 'no-store' });
  if (!r.ok) throw new Error(`${rel}: ${r.status}`);
  return r.json();
}

async function photoCanvas(pack) {
  const b = photoBytes(pack);
  if (!b) return null;
  const bmp = await createImageBitmap(new Blob([b], { type: 'image/jpeg' }));
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  c.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
  bmp.close?.();
  return c;
}

/** A canvas sized to its CSS box at the device's pixel ratio, cleared, with CSS-pixel coordinates. */
function pen(cv) {
  const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth || 300, h = cv.clientHeight || 200;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, r: { x: 0, y: 0, w, h } };
}

function shape(b) {
  const s = el('span', { class: `h3-shape h3-${b.shape}`, 'aria-hidden': 'true' });
  s.style.setProperty('--c', b.color);
  return s;
}

/** A value with its unit as the page writes it: the number left to right, then the unit, then «على الأقل». */
const valueNodes = (row) => [ltr(row.value), ` ${row.unit}${row.atLeast ? ` ${AT_LEAST_AR}` : ''}`];

// ---------------------------------------------------------------- the sheet's three drawings
/** What the 2D drawings may write: the measured sizes, a lower-bound mark, or the words that stand for a value. */
function drawOptions() {
  const m = shownMeasures(state.pack);
  return { after: state.after, atLeast: !!m?.partial, none: noneText(state.pack) };
}

function planOptions() {
  const m = shownMeasures(state.pack);
  return { ...drawOptions(), cutJ: state.sec.j, lengthCm: m?.lengthCm ?? null, widthCm: m?.widthCm ?? null, northDeg: state.pack.north_deg };
}

function renderPlan() {
  const { g, r } = pen($('#h3Plan'));
  const f = drawPlan(g, r, state.model, planOptions());
  state.plan = f;
  const grip = $('#h3Grip'), y = f.top + state.sec.t * (f.bottom - f.top);
  grip.style.top = `${y - 22}px`;
  grip.setAttribute('aria-valuenow', String(Math.round(state.sec.t * 100)));
}

function renderSection() {
  const { g, r } = pen($('#h3Section'));
  const out = drawSection(g, r, state.model, state.sec, drawOptions());
  $('#h3SecNote').textContent = out.note;
}

/** The outline in the photo's own pixels: the pack's polygon as it is, or the measured outline scaled to the photo. */
function photoLoop() {
  if (Array.isArray(state.pack.polygon)) return state.pack.polygon;
  const k = state.photo.width / state.field.w;
  return state.model.loop.map(([x, y]) => [(x * state.model.step + 0.5) * k, (y * state.model.step + 0.5) * k]);
}

/** The depth scale belongs to the shaded drawing only: line drawings and the patched road carry no gradient. */
const scaleShown = () => state.view === 'solid' && !state.after && !state.no3d;
function renderScale() {
  $('#h3Scale').hidden = !scaleShown();
  if (!scaleShown()) return;
  const { g, r } = pen($('#h3Scale'));
  drawDepthScale(g, r, state.model, { shadeTop: state.model.measured ? 1 : SHADE_TOP_NO_SCALE });
}

/** One line under a 3D picture: what its vertical scale is, or why it has none. */
function shapeNote(exag) {
  if (state.after) return AFTER_AR;
  if (state.model.measured) return `مقياس رأسي ×${exag}`;
  return state.field.pending ? `الشكل بلا مقياس: ${noneText(state.pack)}.` : 'شكل توضيحي بلا مقياس ولا عمق.';
}

function renderThird(keepView) {
  const photo = state.view === 'photo', m = state.model;
  $('#h3Viewer').hidden = photo || state.no3d;
  $('#h3Photo').hidden = !photo;
  renderScale();
  $('#h3ThreeTitle').textContent = VIEW_TITLE[state.view];
  $('#h3ThreeNote').textContent = photo ? 'الحدود مرسومة آليًا فوق الصورة.' : shapeNote(m.exag3d);
  if (photo) {
    const { g, r } = pen($('#h3Photo'));
    drawPhoto(g, r, state.photo, photoLoop());
    return;
  }
  if (state.no3d || !state.view3d) return;
  try {
    state.shown = state.view3d.show(m, { after: state.after, style: state.view, keepView });
    state.view3d.setCut(state.sec.j);
    state.view3d.renderer.domElement.setAttribute('aria-label', `${modeLabel(state.pack)}. اسحب للتدوير وقرّب بإصبعين.`);
  } catch (e) { console.warn('3D view left out:', e.message); state.no3d = true; state.view3d = null; layout(); }
}

// ---------------------------------------------------------------- table and title block
function tableNote() {
  const f = state.field, out = [];
  if (shownMeasures(state.pack)) out.push(`${scaleNote(state.pack)}.`, 'الرسم مُنعَّم للعرض؛ الأرقام من القراءات غير المنعّمة. أقصى عمق: المئين 99 للقراءات داخل الحدود.', SEVERITY_SOURCE_AR);
  else if (state.pack.mode === 'measured') out.push(`القيم «${noneText(state.pack)}»: لا يظهر رقم قبل تأكيد مقياس هذا المصدر.`);
  else out.push(`القيم «${noneText(state.pack)}»: الحدود من صورة بلا عمق ولا مقياس.`);
  const cover = coverageNote(state.pack), accepted = shownMeasures(state.pack) ? acceptanceNote(state.pack) : '';
  if (accepted) out.push(accepted);
  if (cover) out.push(cover);
  if (f.noData > 0.01) out.push(`خلايا بلا قراءة: ${Math.round(f.noData * 100)}%، رُسمت من جوارها.`);
  if (state.voidSuspect) out.push('اشتباه تجويف تحت السطح: يحتاج فحصًا ميدانيًا.');
  return out.join(' ');
}

function valueCell(row) {
  const dd = el('dd', { class: row.kind === 'meta' ? 'h3-meta' : null });
  if (row.value == null) { dd.textContent = row.none; dd.classList.add('h3-none'); }
  else if (row.band) dd.append(shape(row.band), row.value);
  else if (row.unit) dd.append(...valueNodes(row));
  else if (row.mono) dd.append(el('bdi', { dir: 'ltr', class: 'h3-mono', text: row.value }));
  else dd.append(el('span', { dir: 'auto', text: row.value }));
  if (row.note) dd.append(el('small', { text: row.note }));
  return dd;
}

function attributionNodes(a) {
  return [
    el('p', {}, 'البيانات: ', el('span', { dir: 'auto', text: a.credit }), '.'),
    el('p', {}, 'الترخيص: ', a.licenceUrl ? el('a', { href: a.licenceUrl, rel: 'noopener noreferrer', target: '_blank', text: a.licence }) : el('span', { text: a.licence }),
      a.sourceUrl ? ' · ' : '', a.sourceUrl ? el('a', { href: a.sourceUrl, rel: 'noopener noreferrer', target: '_blank', text: 'المصدر' }) : ''),
    el('p', { text: `التعديلات: ${a.changes}` }),
  ];
}

function renderSheetPanels() {
  const { pack } = state, label = modeLabel(pack);
  $('#h3Label').textContent = label;
  $('#h3Label').dataset.mode = state.mode;
  const dl = $('#h3Table');
  dl.replaceChildren();
  for (const row of tableRows(pack)) dl.append(el('div', { 'data-row': row.key }, el('dt', { text: row.label }), valueCell(row)));
  $('#h3TableNote').textContent = tableNote();
  $('#h3Id').textContent = pack.id;
  $('#h3BlockMode').textContent = label;
  $('#h3Info').replaceChildren(...attributionNodes(attribution(pack)));
  for (const b of document.querySelectorAll('#h3Views button')) { b.setAttribute('aria-pressed', String(b.dataset.view === state.view)); if (b.dataset.view === 'photo') b.disabled = !state.photo; }
}

/** Controls both views share: the pack picker, «قبل / بعد», the view switch. */
function renderShared() {
  const list = state.index[state.mode];
  $('#h3Count').replaceChildren(ltr(`${state.i + 1} / ${list.length}`));
  $('#h3Prev').disabled = $('#h3Next').disabled = list.length < 2;
  for (const b of document.querySelectorAll('#h3When button')) b.setAttribute('aria-pressed', String((b.dataset.when === 'after') === state.after));
  for (const b of document.querySelectorAll('#h3Screens button')) { b.setAttribute('aria-pressed', String(b.dataset.screen === state.screen)); if (b.dataset.screen === 'holo') b.disabled = !state.stage; }
  $('#h3Blade').setAttribute('aria-pressed', String(state.blade));
  stampTestInput(state.pack);
}

/** Which parts are on screen: one of the two views, its own controls, and the sheet without its 3D drawing. */
function layout() {
  const holo = state.screen === 'holo', flat = state.no3d;
  $('#h3Holo').hidden = !holo;
  $('#h3Sheet').hidden = holo;
  $('#h3Views').hidden = holo || flat;
  document.querySelector('.h3-out').hidden = holo;
  $('#h3Blade').hidden = !holo;
  $('#h3Reset').hidden = holo ? false : flat;
  $('#h3Ar').hidden = !(holo && arAllowed(state.pack, state.xr));
  $('#h3HoloSide').hidden = !state.blade;
  $('#h3Sheet').classList.toggle('h3-flat', flat);       // without the 3D drawing the sheet is as tall as its content
  $('#h3Three').hidden = flat;
  $('#h3No3d').hidden = !flat;
  if (flat) $('#h3No3d').textContent = NO_3D_AR;
}

// ---------------------------------------------------------------- the hologram
function chip(name, ...kids) {
  const c = el('div', { class: 'h3-chip', 'data-co': name }, ...kids);
  c.style.opacity = '0';
  $('#h3Callouts').append(c);
  return c;
}

/** The floating callouts: numbers for a measured pack with a confirmed scale, and nothing at all otherwise. */
function buildCallouts() {
  $('#h3Callouts').replaceChildren();
  const c = calloutModel(state.pack);
  state.callouts = c;
  if (!c) return;
  const value = (v) => el('b', {}, ...valueNodes(v));
  chip('depth', el('small', { text: c.depth.label }), value(c.depth), ...(c.tape ? [el('small', { class: 'h3-tape' }, `${c.tape.label} `, ...valueNodes(c.tape))] : []),
    el('span', { class: 'h3-band' }, ...(c.band.band ? [shape(c.band.band)] : []), c.band.text));
  if (c.length) chip('length', el('small', { text: c.length.label }), value(c.length));
  if (c.width) chip('width', el('small', { text: c.width.label }), value(c.width));
  for (const mm of [25, 50]) if (state.stage.anchors[`ring${mm}`]) chip(`ring${mm}`, ltr(String(mm)), ' مم').classList.add('h3-tag');
}

/**
 * Called by the stage after each frame: every chip follows its anchor and hides with the «بعد» picture. A ring tag
 * sits on one of its ring's four ends: it keeps its place while that covers no callout, else moves to the next free
 * end, and is put away for the moment when none is free.
 */
function placeCallouts(anchors) {
  const st = state.stage, fade = (st.phase?.callouts ?? 1) * (1 - (st._after?.v ?? 0)), taken = [];
  const box = (c, a) => {                                  // the chip's box from its anchor (offsets as in .h3-chip)
    const w = c._w || (c._w = c.offsetWidth), h = c._h || (c._h = c.offsetHeight);
    return c.dataset.co === 'depth' ? [a.x - w / 2, a.y - h - 4, w, h] : [a.x - w / 2, a.y - h / 2, w, h];
  };
  const free = (r) => !taken.some((b) => r[0] < b[0] + b[2] + 3 && b[0] < r[0] + r[2] + 3 && r[1] < b[1] + b[3] + 3 && b[1] < r[1] + r[3] + 3);
  for (const c of $('#h3Callouts').children) {             // the callouts come first in the document, then the ring tags
    const name = c.dataset.co, ring = c.classList.contains('h3-tag');
    const k = (ring ? st.phase?.[name] ?? 1 : 1) * fade;
    let a = anchors[name];
    if (ring && k > 0.02) {
      const ends = [c._end || name, name, `${name}_1`, `${name}_2`, `${name}_3`].filter((n) => anchors[n]?.shown);
      c._end = ends.find((n) => free(box(c, anchors[n])));
      a = c._end ? anchors[c._end] : null;
    }
    const on = !!a && a.shown && k > 0.02;
    c.style.opacity = on ? String(Math.min(1, k)) : '0';
    if (!on) continue;
    taken.push(box(c, a));
    c.style.transform = `translate(${a.x.toFixed(1)}px, ${a.y.toFixed(1)}px)`;
  }
}

function renderProfile() {
  if (!state.blade || state.screen !== 'holo') return;
  const { g, r } = pen($('#h3HoloProfile'));
  const out = drawSection(g, r, state.model, state.sec, { ...drawOptions(), inks: DARK_INKS });
  $('#h3HoloProfileNote').textContent = out.note;
  $('#h3BladeAt').value = String(Math.round(state.sec.t * 100));
}

/** A test input says so on both views, and its sheet is neither exported nor printed from the buttons. */
function stampTestInput(pack) {
  const test = isTestInput(pack);
  for (const id of ['#h3HoloTest', '#h3SheetTest']) { $(id).hidden = !test; $(id).textContent = test ? TEST_INPUT_AR : ''; }
  for (const id of ['#h3Png', '#h3Print']) { $(id).disabled = test; $(id).title = test ? NO_EXPORT_TEST_AR : ''; }
}

function renderHoloPanels() {
  const { pack, model: m } = state, label = modeLabel(pack);
  $('#h3HoloLabel').textContent = label;
  $('#h3HoloId').textContent = pack.id;
  $('#h3HoloFoot').textContent = m.measured && !state.after ? `${shapeNote(state.stage.exag)} · الشبكة ${m.gridCm} سم` : shapeNote(state.stage.exag);
  // the same values as the sheet's table, as text under the stage (and for a screen reader)
  const rows = tableRows(pack).filter((r) => ['max_depth', 'tape', 'length', 'width', 'band'].includes(r.key));
  $('#h3HoloRead').replaceChildren(...rows.map((r) => el('div', { 'data-row': r.key }, el('dt', { text: r.label }), valueCell(r))));
  $('#h3HoloNote').textContent = [scaleNote(pack) && `${scaleNote(pack)}.`, scaleNote(pack) && acceptanceNote(pack), coverageNote(pack), state.voidSuspect ? 'اشتباه تجويف تحت السطح: يحتاج فحصًا ميدانيًا.' : '', state.arNote || ''].filter(Boolean).join(' ');
  const a = attribution(pack);
  $('#h3HoloInfo').replaceChildren('البيانات: ', el('span', { dir: 'auto', text: a.credit }), ' · ',
    a.licenceUrl ? el('a', { href: a.licenceUrl, rel: 'noopener noreferrer', target: '_blank', text: a.licence }) : el('span', { text: a.licence }),
    ...(a.sourceUrl ? [' · ', el('a', { href: a.sourceUrl, rel: 'noopener noreferrer', target: '_blank', text: 'المصدر' })] : []));
  state.stage.renderer.domElement.setAttribute('aria-label', `${label}. اسحب للتدوير وقرّب بإصبعين.`);
}

function renderHolo() {
  const st = state.stage, key = `${state.mode}/${state.pack.id}/${st.quality.cells}`;
  if (state.stageKey !== key) {
    state.stageKey = key;
    state.holoShown = st.show(state.model, { after: state.after, cutJ: state.sec.j, dims: !!calloutModel(state.pack) });
    buildCallouts();
    st.setBlade(state.blade, false);
  } else { st.setAfter(state.after); st.setCut(state.sec.j); }
  renderHoloPanels();
  renderProfile();
}

// ---------------------------------------------------------------- one render for whichever view is on screen
function render(keepView = false) {
  state.sec = sectionAt(state.field, state.model, state.cut);
  layout();
  renderShared();
  if (state.screen === 'holo') { renderHolo(); return; }
  renderSheetPanels();
  renderPlan();
  renderSection();
  renderThird(keepView);
}

function setScreen(screen) {
  if (screen === 'holo' && !state.stage) return;
  state.screen = screen;
  if (state.model) render(true);
  else layout();
}

// ---------------------------------------------------------------- the section line A–A (one position for both views)
let cutFrame = 0;
function setCut(t) {
  state.cut = Math.max(0, Math.min(1, t));
  if (cutFrame) return;
  cutFrame = requestAnimationFrame(() => {
    cutFrame = 0;
    if (!state.model) return;
    state.sec = sectionAt(state.field, state.model, state.cut);
    if (state.screen === 'holo') { state.stage.setCut(state.sec.j); renderProfile(); return; }
    renderPlan(); renderSection();
    state.view3d?.setCut(state.sec.j);
  });
}

function bindGrip() {
  const grip = $('#h3Grip');
  let drag = false;
  const move = (e) => {
    const f = state.plan, box = $('#h3Plan').getBoundingClientRect();
    if (f) setCut((e.clientY - box.top - f.top) / (f.bottom - f.top));
  };
  grip.addEventListener('pointerdown', (e) => { drag = true; grip.setPointerCapture?.(e.pointerId); e.preventDefault(); });
  grip.addEventListener('pointermove', (e) => { if (drag) move(e); });
  for (const type of ['pointerup', 'pointercancel']) grip.addEventListener(type, () => { drag = false; });
  grip.addEventListener('keydown', (e) => {
    const d = { ArrowUp: -0.01, ArrowDown: 0.01, PageUp: -0.1, PageDown: 0.1 }[e.key];
    if (d) setCut(state.cut + d); else if (e.key === 'Home') setCut(0); else if (e.key === 'End') setCut(1); else return;
    e.preventDefault();
  });
}

// ---------------------------------------------------------------- AR (hidden where the browser has none)
async function startAr() {
  state.arNote = '';
  try {
    $('#h3ArOverlay').hidden = false;
    await state.stage.startAR(state.model, $('#h3ArOverlay'), () => { $('#h3ArOverlay').hidden = true; buildCallouts(); render(true); });
  } catch (e) {
    console.warn('AR not started:', e.message);
    $('#h3ArOverlay').hidden = true;
    state.arNote = 'تعذّر بدء الواقع المعزّز على هذا الجهاز.';
  }
  renderHoloPanels();
}

// ---------------------------------------------------------------- export (the sheet)
/** Paper gets a still of the 3D drawing as it stands, taken before the print layout. */
function prepareStill() {
  if (state.screen !== 'sheet' && state.model) { setScreen('sheet'); state.view3d?.resize(); }   // paper is always the sheet
  const still = $('#h3Still'), src = state.view !== 'photo' && state.view3d && !state.no3d ? state.view3d.snapshot() : null;
  still.hidden = !src;
  if (!src) return;
  still.width = src.width; still.height = src.height;
  still.getContext('2d').drawImage(src, 0, 0);
}

let logo = null;
function loadLogo() {
  const img = $('#h3Logo');
  return img.decode().then(() => { logo = img; }).catch(() => { logo = null; });
}

/** The sheet as one A4 picture (1240 x 1754, 150 dpi). */
function sheetCanvas() {
  const W = 1240, H = 1754, cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const m = state.model;
  let view = null;
  if (state.view === 'photo') {
    view = document.createElement('canvas');
    view.width = 1100; view.height = 620;
    const g = view.getContext('2d');
    g.fillStyle = '#F1E8D7'; g.fillRect(0, 0, 1100, 620);
    drawPhoto(g, { x: 0, y: 0, w: 1100, h: 620 }, state.photo, photoLoop());
  } else if (state.view3d && !state.no3d) view = state.view3d.snapshot();
  drawSheet(cv.getContext('2d'), W, H, {
    model: m, sec: state.sec, plan: planOptions(), after: state.after, rows: tableRows(state.pack), modeLabel: modeLabel(state.pack),
    id: state.pack.id, attr: attribution(state.pack), view, viewTitle: VIEW_TITLE[state.view], viewNote: $('#h3ThreeNote').textContent,
    viewMissing: NO_3D_AR, scale: scaleShown() && !!view, shadeTop: m.measured ? 1 : SHADE_TOP_NO_SCALE,
    tableNote: tableNote(), logo, testInput: isTestInput(state.pack) ? TEST_INPUT_AR : '',
  });
  return cv;
}
state.sheetCanvas = sheetCanvas;

function downloadPng() {
  if (!exportAllowed(state.pack)) return;                  // a test input is never exported
  sheetCanvas().toBlob((blob) => {
    if (!blob) return;
    const a = el('a', { href: URL.createObjectURL(blob), download: `sahood-pothole-${state.pack.id}-${state.mode}.png` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }, 'image/png');
}

// ---------------------------------------------------------------- loading
async function openItem() {
  const seq = ++state.seq, entry = state.index[state.mode][state.i];
  const pack = await getJson(`${state.mode}/${encodeURIComponent(entry.key)}.json`);
  if (pack.mode !== state.mode) throw new Error('pack of another mode');
  const field = decodePack(pack);
  attribution(pack);                                   // a pack without a credit or a licence is not shown
  const photo = await photoCanvas(pack);
  if (seq !== state.seq) return;
  const model = displayModel(field, { cells: state.quality.cells, contour: contourLevel, coarse: PHONE.matches });
  let suspect = false;
  if (!field.unitCm && !field.pending && Array.isArray(pack.box) && photo) {
    const [x0, y0, x1, y1] = pack.box, g = photo.getContext('2d', { willReadFrequently: true });
    try { suspect = !!voidCue(g.getImageData(0, 0, photo.width, photo.height), { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }).suspect; } catch { suspect = false; }
  }
  if (!photo && state.view === 'photo') state.view = 'solid';
  Object.assign(state, { pack, field, model, photo, voidSuspect: suspect, after: false, arNote: '', cut: model.deepest.j / (model.gh - 1) });
  if (state.view3d) state.view3d.cutJ = null;
  render(false);
}

function fail(e) {
  console.warn('hologram demo:', e.message);
  $('#h3Stage').hidden = true;
  $('#h3Empty').hidden = false;
  $('#h3Empty').textContent = EMPTY_AR;
}

function setMode(mode, key = null) {
  if (!modeAllowed(mode, state.index)) return;
  Object.assign(state, { mode, i: Math.max(0, state.index[mode].findIndex((e) => e.key === key)) });
  for (const b of document.querySelectorAll('#h3Modes button')) b.setAttribute('aria-current', b.dataset.mode === mode ? 'true' : 'false');
  openItem().catch(fail);
}

function buildModes() {
  const nav = $('#h3Modes');
  nav.replaceChildren();
  for (const [key, M] of Object.entries(MODES)) {
    const ok = modeAllowed(key, state.index);
    const b = el('button', { type: 'button', 'data-mode': key, disabled: !ok, text: M.ar });
    b.addEventListener('click', () => setMode(key));
    nav.append(b);
  }
  const locked = state.index && state.index.register?.passed !== true;
  $('#h3Locked').hidden = !locked;
  $('#h3Locked').textContent = locked ? `«${MODES.estimated.ar}» ${LOCKED_AR}` : '';
}

async function init() {
  state.no3d = !webgl2Available();
  state.quality = qualityFor({ coarse: PHONE.matches, memory: navigator.deviceMemory || 4, cores: navigator.hardwareConcurrency || 4, dpr: window.devicePixelRatio || 1 });
  // test hooks, like the original's ?holo=force: ?bloom=on|off fixes the bloom whatever the frame rate
  const forced = QS.get('bloom');
  if (forced === 'on' || forced === 'off') state.quality.bloom = forced === 'on';
  try { state.index = await getJson('index.json'); } catch (e) { buildModes(); return fail(e); }
  buildModes();
  // ?mode=measured&id=<key> opens one pack directly (a link to one pothole; also used by the browser checks)
  const first = modeAllowed(QS.get('mode'), state.index) ? QS.get('mode') : firstMode(state.index);
  if (!first) return fail(new Error('index without data'));
  // canvas text uses the page's fonts: have them ready before the first drawing
  await Promise.all(['400 12px Inter', '600 12px Inter', '400 12px "IBM Plex Sans Arabic"', '500 12px "IBM Plex Sans Arabic"', '600 12px "IBM Plex Sans Arabic"', '400 12px "IBM Plex Mono"']
    .map((f) => document.fonts.load(f, 'أعمق 25 A').catch(() => null)));
  await loadLogo();
  $('#h3Stage').hidden = false;
  if (!state.no3d) {
    try {
      state.stage = new HoloStage($('#h3HoloBox'), state.quality);
      state.stage.lockQuality = forced === 'on' || forced === 'off';
      state.stage.onFrame = placeCallouts;
      state.view3d = new SheetView3D($('#h3Viewer'));
    } catch (e) { console.warn('3D left out:', e.message); state.stage = null; state.view3d = null; state.no3d = true; }
  }
  state.screen = state.stage && QS.get('view') !== 'sheet' ? 'holo' : 'sheet';
  state.xr = !!state.stage && await HoloStage.arSupported();
  const step = (d) => () => { const n = state.index[state.mode].length; state.i = (state.i + d + n) % n; openItem().catch(fail); };
  $('#h3Prev').addEventListener('click', step(-1));
  $('#h3Next').addEventListener('click', step(1));
  for (const b of document.querySelectorAll('#h3Screens button')) b.addEventListener('click', () => setScreen(b.dataset.screen));
  for (const b of document.querySelectorAll('#h3Views button')) b.addEventListener('click', () => { state.view = b.dataset.view; renderSheetPanels(); renderThird(true); });
  for (const b of document.querySelectorAll('#h3When button')) b.addEventListener('click', () => { state.after = b.dataset.when === 'after'; render(true); });
  $('#h3Blade').addEventListener('click', () => { state.blade = !state.blade; layout(); renderShared(); state.stage.setBlade(state.blade); renderProfile(); });
  $('#h3BladeAt').addEventListener('input', (e) => setCut(Number(e.target.value) / 100));
  $('#h3Reset').addEventListener('click', () => (state.screen === 'holo' ? state.stage.resetView() : state.view3d?.resetView()));
  $('#h3Ar').addEventListener('click', startAr);
  $('#h3ArEnd').addEventListener('click', () => state.stage?.arSession?.end());
  $('#h3Png').addEventListener('click', downloadPng);
  $('#h3Print').addEventListener('click', () => { if (!exportAllowed(state.pack)) return; prepareStill(); window.print(); });
  bindGrip();
  let resize = 0;
  const redraw = () => { cancelAnimationFrame(resize); resize = requestAnimationFrame(() => { if (!state.model || state.screen !== 'sheet') return; renderPlan(); renderSection(); if (state.view === 'photo') renderThird(true); else renderScale(); }); };
  new ResizeObserver(redraw).observe($('#h3Sheet'));
  new ResizeObserver(() => renderProfile()).observe($('#h3HoloSide'));
  window.addEventListener('beforeprint', prepareStill);
  setMode(first, QS.get('id'));
}

init().then(() => { document.documentElement.dataset.ready = '1'; });
