// Hologram demo viewer (rased/hologram-demo/index.html; a demo route, not linked from the site).
// It reuses the page's own 3D view (viewer3d.js: PotholeViewer, with hologram.js inside it), the contour code and
// the void cue (surface.js), and adds what this demo needs: three labelled modes, EXPRO band colours, a
// cross-section slider, a before/after switch, and a 2D view when WebGL 2 is not available.
// Data: ./hologram-data/ next to the page. It is never part of the site; without it the page says «لا تتوفر بيانات بعد».
import * as THREE from 'three';
import { PotholeViewer } from './viewer3d.js';
import { contourLevel } from './contours.js';
import { voidCue } from './surface.js';
import { CONFIG } from './config.js';
import {
  MODES, BANDS, BAND_EDGES_MM, ROAD_COLOR, PATCH_COLOR, NEUTRAL_TOP, NEUTRAL_DEEP, EMPTY_AR, LOCKED_AR, NO_3D_AR,
  depthColor, modeAllowed, firstMode, decodePack, photoBytes, toResult, profileAt, shownMeasures, attribution,
} from './hologram3d-core.js';

const DATA = new URL('../hologram-demo/hologram-data/', import.meta.url);
const $ = (q) => document.querySelector(q);
const el = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'text') e.textContent = v; else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v); }
  e.append(...kids);
  return e;
};
const num = (v, d = 0) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const ltr = (s) => el('bdi', { dir: 'ltr', text: s });

const state = { index: null, mode: null, i: 0, pack: null, field: null, photo: null, after: false, view: 'holo', cut: 0.5, viewer: null, no3d: false, extras: [], seq: 0 };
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

/** The pack's photo on a canvas of the field's size (the viewer samples it per cell); neutral when there is none. */
async function photoCanvas(pack, field) {
  const full = document.createElement('canvas');
  const b = photoBytes(pack);
  if (b) {
    const bmp = await createImageBitmap(new Blob([b], { type: 'image/jpeg' }));
    full.width = bmp.width; full.height = bmp.height;
    full.getContext('2d', { willReadFrequently: true }).drawImage(bmp, 0, 0);
    bmp.close?.();
  } else {
    full.width = field.w; full.height = field.h;
    const g = full.getContext('2d'); g.fillStyle = ROAD_COLOR; g.fillRect(0, 0, field.w, field.h);
  }
  const c = document.createElement('canvas');
  c.width = field.w; c.height = field.h;
  c.getContext('2d', { willReadFrequently: true }).drawImage(full, 0, 0, field.w, field.h);
  return { cell: c, full };
}

// ---------------------------------------------------------------- 3D
/** Grid sampling PotholeViewer.show() uses, so a vertex can be traced back to its cell. */
function sampling(field) {
  const step = Math.max(1, Math.ceil(Math.max(field.w, field.h) / 150));
  return { step, nx: Math.floor((field.w - 1) / step) + 1, ny: Math.floor((field.h - 1) / step) + 1 };
}

function clearExtras() {
  for (const o of state.extras) { o.parent?.remove(o); if (o.userData.ownGeometry) o.geometry.dispose(); o.material.dispose(); }
  state.extras = [];
}

/** Band colours on the viewer's own surface, band-coloured hologram points, the 25 and 50 mm lines, the cut line. */
function decorate() {
  const v = state.viewer, f = state.field, mode = MODES[state.mode];
  clearExtras();
  if (!v?.mesh) return;
  const { step, nx, ny } = sampling(f);
  const pos = v.mesh.geometry.attributes.position, col = v.mesh.geometry.attributes.color, c = new THREE.Color();
  {
    // Every mode is recoloured: band colours only where a band is known (measured, or the estimated band). The
    // illustrative shape gets a neutral sand-to-brown ramp, so nothing in it can be read as a severity.
    const est = f.bandPred ? BANDS.find((b) => b.key === f.bandPred).color : null, deep = new THREE.Color(NEUTRAL_DEEP);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const cell = Math.min(f.h - 1, j * step) * f.w + Math.min(f.w - 1, i * step), inside = !!f.mask[cell];
      if (state.after) c.set(inside ? PATCH_COLOR : ROAD_COLOR);
      else if (f.unitCm) c.set(Number.isFinite(f.depthMm[cell]) ? depthColor(f.depthMm[cell]) : ROAD_COLOR);
      else if (est) c.set(inside ? est : ROAD_COLOR);
      else c.set(NEUTRAL_TOP).lerp(deep, inside ? 0.25 + 0.75 * f.rel[cell] : 0);
      col.setXYZ(j * nx + i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
    state.colouring = state.after ? 'after' : f.unitCm ? 'bands' : est ? 'estimated-band' : 'neutral';
    // the outline itself is drawn in light sand in every mode (the page's own red rim would read as «high»)
    for (const o of [v.meshGroup.getObjectByName('rim'), v.holo?.group.getObjectByName('holo_rim')]) o?.material.color.set(NEUTRAL_TOP);
    // the hologram in the same colours: the brand-coloured points give way to band-coloured ones
    for (const name of ['holo_points', 'holo_halo']) { const o = v.holo?.group.getObjectByName(name); if (o) o.visible = false; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', pos); g.setAttribute('color', col);
    const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    pts.name = 'band_points';
    v.holo?.group.add(pts);
    state.extras.push(pts);
  }
  if (f.unitCm && !state.after) {
    const grid = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const d = f.depthMm[Math.min(f.h - 1, j * step) * f.w + Math.min(f.w - 1, i * step)]; grid[j * nx + i] = Number.isFinite(d) ? d : 0; }
    BAND_EDGES_MM.forEach((mm, b) => {
      const s = contourLevel(grid, nx, ny, mm), arr = [];
      const y = -(mm / 10) * CONFIG.VERTICAL_EXAGGERATION;
      for (let k = 0; k < s.length; k += 2) arr.push((s[k] * step - f.w / 2) * f.unitCm, y, (s[k + 1] * step - f.h / 2) * f.unitCm);
      if (!arr.length) return;
      const lg = new THREE.BufferGeometry();
      lg.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const line = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: BANDS[b + 1].color, transparent: true, opacity: 0.95, depthTest: false }));
      line.name = `band_edge_${mm}`; line.userData.ownGeometry = true; line.renderOrder = 5;
      v.scene.add(line);
      state.extras.push(line);
    });
  }
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nx * 3), 3));
  const cut = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: 0xf1e8d7, depthTest: false }));
  cut.name = 'cut_line'; cut.userData.ownGeometry = true; cut.renderOrder = 6;
  v.scene.add(cut);
  state.extras.push(cut);
  placeCut();
}

function placeCut() {
  const v = state.viewer, cut = state.extras.find((o) => o.name === 'cut_line');
  if (!v?.mesh || !cut) return;
  const { step, nx, ny } = sampling(state.field);
  const j = Math.min(ny - 1, Math.round(profileAt(state.field, state.cut).row / step));
  const src = v.mesh.geometry.attributes.position, dst = cut.geometry.attributes.position;
  for (let i = 0; i < nx; i++) dst.setXYZ(i, src.getX(j * nx + i), src.getY(j * nx + i), src.getZ(j * nx + i));
  dst.needsUpdate = true;
  v.requestRender();
}

function show3d(keepView) {
  const v = state.viewer;
  const cam = keepView ? { p: v.camera.position.clone(), t: v.controls.target.clone() } : null;
  v.show(toResult(state.field, { after: state.after }), state.photo.cell);
  decorate();
  v.setMode(state.view, { user: true });
  if (cam) { v.camera.position.copy(cam.p); v.controls.target.copy(cam.t); v.controls.update(); }
  v.renderer.domElement.setAttribute('aria-label', `${MODES[state.mode].label}. اسحب للتدوير وقرّب بإصبعين.`);
  v.requestRender();
}

// ---------------------------------------------------------------- 2D (no WebGL 2)
function showFlat() {
  const f = state.field, cv = $('#h3Flat'), k = Math.max(1, Math.floor(640 / Math.max(f.w, f.h)));
  cv.width = f.w * k; cv.height = f.h * k;
  const g = cv.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.drawImage(state.photo.full, 0, 0, cv.width, cv.height);
  const over = document.createElement('canvas');
  over.width = f.w; over.height = f.h;
  const og = over.getContext('2d'), img = og.createImageData(f.w, f.h), c = new THREE.Color();
  const est = f.bandPred ? BANDS.find((b) => b.key === f.bandPred).color : null;
  for (let i = 0; i < f.w * f.h; i++) {
    let hex = null;
    if (state.after) hex = f.mask[i] ? PATCH_COLOR : null;
    else if (f.unitCm) hex = Number.isFinite(f.depthMm[i]) && f.depthMm[i] >= 2 ? depthColor(f.depthMm[i]) : null;
    else if (est && f.mask[i]) hex = est;
    if (!hex) continue;
    c.set(hex);
    img.data.set([Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255), state.after ? 235 : 170], i * 4);
  }
  og.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = false;
  g.drawImage(over, 0, 0, cv.width, cv.height);
  g.fillStyle = '#F1E8D7';
  for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
    const i = y * f.w + x;
    if (f.mask[i] && (!f.mask[i - 1] || !f.mask[i + 1] || !f.mask[i - f.w] || !f.mask[i + f.w])) g.fillRect(x * k, y * k, k, k);
  }
  const row = profileAt(f, state.cut).row;
  g.fillRect(0, row * k, cv.width, Math.max(1, Math.round(k / 2)));
}

// ---------------------------------------------------------------- cross-section
function drawProfile() {
  const f = state.field, cv = $('#h3Profile'), p = profileAt(f, state.cut);
  const dpr = Math.min(2, window.devicePixelRatio || 1), W = cv.clientWidth || 320, H = 150;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const padL = 44, padR = 8, top = 14, bottom = H - 10, n = p.points.length;
  const X = (i) => padL + ((W - padL - padR) * i) / Math.max(1, n - 1);
  const measured = p.unit === 'mm';
  const all = measured ? state.pack.measures.max_depth_mm : 1;
  const vmax = measured ? Math.max(60, all * 1.15) : 1.15;
  const vmin = measured ? -0.12 * vmax : 0;
  const Y = (v) => top + ((bottom - top) * (v - vmin)) / (vmax - vmin);
  g.font = '12px "IBM Plex Sans Arabic", sans-serif';
  g.textBaseline = 'middle';
  if (measured && !state.after) {
    const lim = [0, ...BAND_EDGES_MM, vmax];
    BANDS.forEach((b, k) => { g.globalAlpha = 0.16; g.fillStyle = b.color; g.fillRect(padL, Y(lim[k]), W - padL - padR, Y(lim[k + 1]) - Y(lim[k])); });
    g.globalAlpha = 1;
    g.fillStyle = '#5B5141'; g.textAlign = 'right'; g.direction = 'ltr';
    for (const mm of [0, ...BAND_EDGES_MM]) g.fillText(`${mm} mm`, padL - 6, Y(mm));
  }
  g.strokeStyle = '#5B5141'; g.lineWidth = 1; g.setLineDash([4, 3]);
  g.beginPath(); g.moveTo(padL, Y(0)); g.lineTo(W - padR, Y(0)); g.stroke();
  g.setLineDash([]);
  for (const inside of [false, true]) {
    g.strokeStyle = inside ? '#2A1F17' : '#8B8070'; g.lineWidth = inside ? 2.5 : 1.5;
    g.beginPath();
    let pen = false;
    p.points.forEach((q, i) => {
      const v = state.after && q.inside ? 0 : q.v;
      if (v === null || q.inside !== inside) { pen = false; return; }
      const x = X(i), y = Y(Math.max(vmin, Math.min(vmax, v)));
      if (pen) g.lineTo(x, y); else { g.moveTo(x, y); pen = true; }
    });
    g.stroke();
  }
  const note = $('#h3CutNote');
  if (state.after) note.textContent = 'بعد الترقيع: سطح مستوٍ مع الطريق (تصوّر).';
  else if (!measured) note.textContent = 'شكل توضيحي بلا مقياس ولا عمق.';
  else if (p.max === null) note.textContent = 'هذا المقطع خارج حدود الحفرة.';
  else note.replaceChildren('أعمق نقطة في هذا المقطع: ', ltr(`${num(Math.max(0, p.max))} mm`));
}

// ---------------------------------------------------------------- panels
function shape(b) {
  const s = el('span', { class: `h3-shape h3-${b.shape}`, 'aria-hidden': 'true' });
  s.style.setProperty('--c', b.color);
  return s;
}

function renderPanels() {
  const { pack, mode } = state, M = MODES[mode];
  $('#h3Label').textContent = M.label;
  $('#h3Label').dataset.mode = mode;
  $('#h3Legend').hidden = !M.bands;
  const nums = $('#h3Nums'), m = shownMeasures(pack);
  nums.replaceChildren();
  nums.hidden = !m;
  if (m) {
    const item = (k, v, unit) => el('div', {}, el('dt', { text: k }), el('dd', {}, ltr(v), unit ? ` ${unit}` : ''));
    nums.append(item('أقصى عمق', num(m.maxDepthMm), 'مم'));
    if (m.areaCm2 != null) nums.append(item('المساحة', num(m.areaCm2), 'سم²'));
    if (m.volumeL != null) nums.append(item('الحجم', num(m.volumeL, 2), 'لتر'));
    nums.append(el('div', {}, el('dt', { text: 'فئة العمق' }), el('dd', { class: 'h3-band' }, shape(m.band), m.band.ar)));
  }
  const hint = $('#h3Hint');
  hint.replaceChildren();
  if (m?.nearEdge) hint.append(el('p', { text: 'العمق على الحد بين فئتين: يُتحقق بالمسطرة.' }));
  if (state.field.bandPred) { const b = BANDS.find((x) => x.key === state.field.bandPred); hint.append(el('p', { class: 'h3-band' }, 'الفئة المقدّرة: ', shape(b), b.ar)); }
  if (state.field.noData > 0.01) hint.append(el('p', {}, 'خلايا بلا قراءة تُرسم بمستوى الطريق: ', ltr(`${num(state.field.noData * 100)}%`)));
  if (state.voidSuspect) hint.append(el('p', { text: 'اشتباه تجويف تحت السطح: يحتاج فحصًا ميدانيًا.' }));
  hint.hidden = !hint.childElementCount;
  const a = attribution(pack), info = $('#h3Info');
  info.replaceChildren(
    el('p', {}, 'البيانات: ', el('span', { dir: 'auto', text: a.credit }), '.'),
    el('p', {}, 'الترخيص: ', el('a', { href: a.licenceUrl, rel: 'noopener noreferrer', target: '_blank', text: a.licence }),
      a.sourceUrl ? ' · ' : '', a.sourceUrl ? el('a', { href: a.sourceUrl, rel: 'noopener noreferrer', target: '_blank', text: 'المصدر' }) : ''),
    el('p', { text: `التعديلات: ${a.changes}` }),
    el('p', { text: 'ليست طرقًا سعودية إلا صور VPP. الأدوات: SAM 2.1 وOpen3D وthree.js (تراخيص Apache-2.0 وMIT).' }),
  );
  const list = state.index[mode];
  $('#h3Count').replaceChildren(ltr(`${state.i + 1} / ${list.length}`));
  $('#h3Prev').disabled = $('#h3Next').disabled = list.length < 2;
  for (const b of document.querySelectorAll('#h3Views button')) b.setAttribute('aria-pressed', String(b.dataset.view === state.view));
  for (const b of document.querySelectorAll('#h3When button')) b.setAttribute('aria-pressed', String((b.dataset.when === 'after') === state.after));
}

function render(keepView = false) {
  if (state.viewer && !state.no3d) {
    try { show3d(keepView); } catch (e) { console.warn('3D view left out:', e.message); state.no3d = true; state.viewer = null; }
  }
  const flat = state.no3d;
  $('#h3Viewer').hidden = flat; $('#h3Views').hidden = flat; $('#h3Reset').hidden = flat;
  $('#h3Flat').hidden = !flat; $('#h3No3d').hidden = !flat;
  if (flat) { $('#h3No3d').textContent = NO_3D_AR; showFlat(); }
  renderPanels();
  drawProfile();
}

// ---------------------------------------------------------------- loading
async function openItem() {
  const seq = ++state.seq, entry = state.index[state.mode][state.i];
  const pack = await getJson(`${state.mode}/${encodeURIComponent(entry.key)}.json`);
  if (pack.mode !== state.mode) throw new Error('pack of another mode');
  const field = decodePack(pack);
  const photo = await photoCanvas(pack, field);
  if (seq !== state.seq) return;
  let suspect = false;
  if (!field.unitCm && Array.isArray(pack.box) && photoBytes(pack)) {
    const [x0, y0, x1, y1] = pack.box, g = photo.full.getContext('2d', { willReadFrequently: true });
    try { suspect = !!voidCue(g.getImageData(0, 0, photo.full.width, photo.full.height), { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }).suspect; } catch { suspect = false; }
  }
  Object.assign(state, { pack, field, photo, voidSuspect: suspect, after: false });
  render(false);
}

function fail(e) {
  console.warn('hologram demo:', e.message);
  $('#h3Stage').hidden = true;
  $('#h3Label').hidden = true;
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
  const legend = $('#h3Legend');
  for (const b of BANDS) legend.append(el('li', {}, shape(b), b.ar));
  state.no3d = !webgl2Available();
  try { state.index = await getJson('index.json'); } catch (e) { buildModes(); return fail(e); }
  buildModes();
  const first = firstMode(state.index);
  if (!first) return fail(new Error('index without data'));
  $('#h3Stage').hidden = false;
  if (!state.no3d) {
    try {
      state.viewer = new PotholeViewer($('#h3Viewer'));
      state.viewer.onFallback = () => { state.view = 'depth'; renderPanels(); };
    } catch (e) { console.warn('3D view left out:', e.message); state.viewer = null; state.no3d = true; }
  }
  $('#h3Prev').addEventListener('click', () => { const n = state.index[state.mode].length; state.i = (state.i - 1 + n) % n; openItem().catch(fail); });
  $('#h3Next').addEventListener('click', () => { const n = state.index[state.mode].length; state.i = (state.i + 1) % n; openItem().catch(fail); });
  for (const b of document.querySelectorAll('#h3Views button')) b.addEventListener('click', () => { state.view = b.dataset.view; state.viewer?.setMode(state.view, { user: true }); renderPanels(); });
  for (const b of document.querySelectorAll('#h3When button')) b.addEventListener('click', () => { state.after = b.dataset.when === 'after'; render(true); });
  $('#h3Reset').addEventListener('click', () => state.viewer?.resetView());
  $('#h3Cut').addEventListener('input', (e) => { state.cut = e.target.value / 100; if (state.no3d) showFlat(); else placeCut(); drawProfile(); });
  window.addEventListener('resize', () => { if (state.field) drawProfile(); });
  setMode(first);
}

init().then(() => { document.documentElement.dataset.ready = '1'; });
