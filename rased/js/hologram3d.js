// Hologram demo viewer (rased/hologram-demo/index.html; a demo route, not linked from the site).
// One report sheet: plan view, section A–A and a 3D drawing, linked (dragging A–A on the plan redraws the section
// and moves the cutting plane), a data table and a title block. Same controls as the Rased hologram: «مجسّم / سطح /
// صورة», «قبل / بعد», «إعادة الزاوية», and an optional «هولوقرام» accent. Without WebGL 2 the sheet keeps the plan,
// the section and the table. Reused from the page: contours.js (iso lines), surface.js (void cue), hologram.js
// (its deep-brown ground), the vendored three.js and OrbitControls. viewer3d.js itself is not changed.
// Data: ./hologram-data/ next to the page. It is never part of the site; without it the page says «لا تتوفر بيانات بعد».
import { contourLevel } from './contours.js';
import { voidCue } from './surface.js';
import { SheetView3D, SHADE_TOP_NO_SCALE } from './hologram3d-view.js';
import { drawPlan, drawSection, drawDepthScale, drawPhoto, drawSheet } from './hologram3d-draw.js';
import {
  MODES, EMPTY_AR, LOCKED_AR, NO_3D_AR, NOT_MEASURED_AR, modeAllowed, firstMode, decodePack, photoBytes,
  displayModel, sectionAt, tableRows, shownMeasures, attribution,
} from './hologram3d-core.js';

const DATA = new URL('../hologram-demo/hologram-data/', import.meta.url);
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

const state = { index: null, mode: null, i: 0, pack: null, field: null, model: null, sec: null, photo: null, after: false, view: 'solid', accent: false, cut: 0.5, view3d: null, no3d: false, seq: 0, plan: null };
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

// ---------------------------------------------------------------- the three drawings
function planOptions() {
  const m = shownMeasures(state.pack);
  return { after: state.after, cutJ: state.sec.j, lengthCm: m?.lengthCm ?? null, widthCm: m?.widthCm ?? null, northDeg: state.pack.north_deg };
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
  const out = drawSection(g, r, state.model, state.sec, { after: state.after });
  $('#h3SecNote').textContent = out.note;
}

/** The outline in the photo's own pixels: the pack's polygon as it is, or the measured outline scaled to the photo. */
function photoLoop() {
  if (Array.isArray(state.pack.polygon)) return state.pack.polygon;
  const k = state.photo.width / state.field.w;
  return state.model.loop.map(([x, y]) => [(x * state.model.step + 0.5) * k, (y * state.model.step + 0.5) * k]);
}

/** The depth scale belongs to the shaded drawing only: line drawings and the patched road carry no gradient. */
const scaleShown = () => state.view === 'solid' && !state.accent && !state.after && !state.no3d;
function renderScale() {
  $('#h3Scale').hidden = !scaleShown();
  if (!scaleShown()) return;
  const { g, r } = pen($('#h3Scale'));
  drawDepthScale(g, r, state.model, { shadeTop: state.model.measured ? 1 : SHADE_TOP_NO_SCALE });
}

function renderThird(keepView) {
  const photo = state.view === 'photo', m = state.model;
  $('#h3Viewer').hidden = photo || state.no3d;
  $('#h3Photo').hidden = !photo;
  renderScale();
  $('#h3ThreeTitle').textContent = VIEW_TITLE[state.view];
  $('#h3ThreeNote').textContent = photo ? 'الحدود مرسومة آليًا فوق الصورة.' : state.after ? 'بعد الترقيع: تصوّر، ليس قياسًا.' : m.measured ? `مقياس رأسي ×${m.exag3d}` : 'شكل توضيحي بلا مقياس ولا عمق.';
  if (photo) {
    const { g, r } = pen($('#h3Photo'));
    drawPhoto(g, r, state.photo, photoLoop());
    return;
  }
  if (state.no3d || !state.view3d) return;
  try {
    state.shown = state.view3d.show(m, { after: state.after, style: state.view, accent: state.accent, keepView });
    state.view3d.setCut(state.sec.j);
    state.view3d.renderer.domElement.setAttribute('aria-label', `${MODES[state.mode].label}. اسحب للتدوير وقرّب بإصبعين.`);
  } catch (e) { console.warn('3D view left out:', e.message); state.no3d = true; state.view3d = null; layoutNo3d(); }
}

function layoutNo3d() {
  const flat = state.no3d;
  $('#h3Sheet').classList.toggle('h3-flat', flat);       // without the 3D drawing the sheet is as tall as its content
  $('#h3Three').hidden = flat;
  $('#h3Views').hidden = flat; $('#h3Reset').hidden = flat; $('#h3Accent').hidden = flat;
  $('#h3No3d').hidden = !flat;
  if (flat) $('#h3No3d').textContent = NO_3D_AR;
}

// ---------------------------------------------------------------- table and title block
function shape(b) {
  const s = el('span', { class: `h3-shape h3-${b.shape}`, 'aria-hidden': 'true' });
  s.style.setProperty('--c', b.color);
  return s;
}

function tableNote() {
  const f = state.field, out = [];
  if (state.pack.mode === 'measured') out.push('الرسم مُنعَّم للعرض؛ الأرقام من القراءات غير المنعّمة. أقصى عمق: المئين 99 للقراءات داخل الحدود.');
  else out.push(`القيم «${NOT_MEASURED_AR}»: الحدود من صورة بلا عمق ولا مقياس.`);
  if (f.noData > 0.01) out.push(`خلايا بلا قراءة: ${Math.round(f.noData * 100)}%، رُسمت من جوارها.`);
  if (state.voidSuspect) out.push('اشتباه تجويف تحت السطح: يحتاج فحصًا ميدانيًا.');
  return out.join(' ');
}

function renderPanels() {
  const { pack, mode } = state, M = MODES[mode];
  $('#h3Label').textContent = M.label;
  $('#h3Label').dataset.mode = mode;
  const dl = $('#h3Table');
  dl.replaceChildren();
  for (const row of tableRows(pack)) {
    const dd = el('dd', { class: row.kind === 'meta' ? 'h3-meta' : null });
    if (row.value == null) { dd.textContent = NOT_MEASURED_AR; dd.classList.add('h3-none'); }
    else if (row.band) dd.append(shape(row.band), row.value);
    else if (row.unit) dd.append(ltr(row.value), ` ${row.unit}`);
    else if (row.mono) dd.append(el('bdi', { dir: 'ltr', class: 'h3-mono', text: row.value }));
    else dd.append(el('span', { dir: 'auto', text: row.value }));
    if (row.note) dd.append(el('small', { text: row.note }));
    dl.append(el('div', { 'data-row': row.key }, el('dt', { text: row.label }), dd));
  }
  $('#h3TableNote').textContent = tableNote();
  $('#h3Id').textContent = pack.id;
  $('#h3BlockMode').textContent = M.label;
  const a = attribution(pack);
  $('#h3Info').replaceChildren(
    el('p', {}, 'البيانات: ', el('span', { dir: 'auto', text: a.credit }), '.'),
    el('p', {}, 'الترخيص: ', el('a', { href: a.licenceUrl, rel: 'noopener noreferrer', target: '_blank', text: a.licence }),
      a.sourceUrl ? ' · ' : '', a.sourceUrl ? el('a', { href: a.sourceUrl, rel: 'noopener noreferrer', target: '_blank', text: 'المصدر' }) : ''),
    el('p', { text: `التعديلات: ${a.changes}` }),
  );
  const list = state.index[mode];
  $('#h3Count').replaceChildren(ltr(`${state.i + 1} / ${list.length}`));
  $('#h3Prev').disabled = $('#h3Next').disabled = list.length < 2;
  for (const b of document.querySelectorAll('#h3Views button')) { b.setAttribute('aria-pressed', String(b.dataset.view === state.view)); if (b.dataset.view === 'photo') b.disabled = !state.photo; }
  for (const b of document.querySelectorAll('#h3When button')) b.setAttribute('aria-pressed', String((b.dataset.when === 'after') === state.after));
  $('#h3Accent').setAttribute('aria-pressed', String(state.accent));
  $('#h3Accent').disabled = state.view === 'photo';
}

function render(keepView = false) {
  state.sec = sectionAt(state.field, state.model, state.cut);
  layoutNo3d();
  renderPanels();
  renderPlan();
  renderSection();
  renderThird(keepView);
}

// ---------------------------------------------------------------- the section line A–A
let cutFrame = 0;
function setCut(t) {
  state.cut = Math.max(0, Math.min(1, t));
  if (cutFrame) return;
  cutFrame = requestAnimationFrame(() => {
    cutFrame = 0;
    if (!state.model) return;
    state.sec = sectionAt(state.field, state.model, state.cut);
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

// ---------------------------------------------------------------- export
/** Paper gets a still of the 3D drawing as it stands (same angle, same accent), taken before the print layout. */
function prepareStill() {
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
    model: m, sec: state.sec, plan: planOptions(), after: state.after, rows: tableRows(state.pack), modeLabel: MODES[state.mode].label,
    id: state.pack.id, attr: attribution(state.pack), view, viewTitle: VIEW_TITLE[state.view], viewNote: $('#h3ThreeNote').textContent,
    viewMissing: NO_3D_AR, scale: scaleShown() && !!view, shadeTop: m.measured ? 1 : SHADE_TOP_NO_SCALE,
    tableNote: tableNote(), logo,
  });
  return cv;
}
state.sheetCanvas = sheetCanvas;

function downloadPng() {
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
  const model = displayModel(field, { cells: PHONE.matches ? 72 : 128, contour: contourLevel, coarse: PHONE.matches });
  let suspect = false;
  if (!field.unitCm && Array.isArray(pack.box) && photo) {
    const [x0, y0, x1, y1] = pack.box, g = photo.getContext('2d', { willReadFrequently: true });
    try { suspect = !!voidCue(g.getImageData(0, 0, photo.width, photo.height), { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }).suspect; } catch { suspect = false; }
  }
  if (!photo && state.view === 'photo') state.view = 'solid';
  Object.assign(state, { pack, field, model, photo, voidSuspect: suspect, after: false, cut: model.deepest.j / (model.gh - 1) });
  if (state.view3d) state.view3d.cutJ = null;
  render(false);
}

function fail(e) {
  console.warn('hologram demo:', e.message);
  $('#h3Stage').hidden = true;
  $('#h3Empty').hidden = false;
  $('#h3Empty').textContent = EMPTY_AR;
}

function setMode(mode) {
  if (!modeAllowed(mode, state.index)) return;
  Object.assign(state, { mode, i: 0 });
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
  try { state.index = await getJson('index.json'); } catch (e) { buildModes(); return fail(e); }
  buildModes();
  const first = firstMode(state.index);
  if (!first) return fail(new Error('index without data'));
  // canvas text uses the page's fonts: have them ready before the first drawing
  await Promise.all(['400 12px Inter', '600 12px Inter', '400 12px "IBM Plex Sans Arabic"', '500 12px "IBM Plex Sans Arabic"', '600 12px "IBM Plex Sans Arabic"', '400 12px "IBM Plex Mono"']
    .map((f) => document.fonts.load(f, 'أعمق 25 A').catch(() => null)));
  await loadLogo();
  $('#h3Stage').hidden = false;
  if (!state.no3d) {
    try { state.view3d = new SheetView3D($('#h3Viewer')); } catch (e) { console.warn('3D view left out:', e.message); state.view3d = null; state.no3d = true; }
  }
  const step = (d) => () => { const n = state.index[state.mode].length; state.i = (state.i + d + n) % n; openItem().catch(fail); };
  $('#h3Prev').addEventListener('click', step(-1));
  $('#h3Next').addEventListener('click', step(1));
  for (const b of document.querySelectorAll('#h3Views button')) b.addEventListener('click', () => { state.view = b.dataset.view; renderPanels(); renderThird(true); });
  for (const b of document.querySelectorAll('#h3When button')) b.addEventListener('click', () => { state.after = b.dataset.when === 'after'; render(true); });
  $('#h3Accent').addEventListener('click', () => { state.accent = !state.accent; renderPanels(); renderThird(true); });
  $('#h3Reset').addEventListener('click', () => state.view3d?.resetView());
  $('#h3Png').addEventListener('click', downloadPng);
  $('#h3Print').addEventListener('click', () => { prepareStill(); window.print(); });
  bindGrip();
  let resize = 0;
  const redraw = () => { cancelAnimationFrame(resize); resize = requestAnimationFrame(() => { if (!state.model) return; renderPlan(); renderSection(); if (state.view === 'photo') renderThird(true); else renderScale(); }); };
  new ResizeObserver(redraw).observe($('#h3Sheet'));
  window.addEventListener('beforeprint', prepareStill);
  setMode(first);
}

init().then(() => { document.documentElement.dataset.ready = '1'; });
