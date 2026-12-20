// «ثلاثي الأبعاد» inside Rased (owner, 2026-12-20): the Rased sub-tab shows the pothole itself, as the owner's real LiDAR
// scan, in the page (no navigation, no new tab; the URL keeps #rased). Only the 3 scans the shipped quality gate passed
// (165151, «3-4 cm», «4-5cm»; ES-rased docs/field/scan_check_*.json) are listed in hologram-data/index.json with a mesh.
// Each one's own surface, decimated from its OBJ (ES-rased scripts/hologram/field_mesh.py, at most 300 KB): positions in
// the pothole's own frame (x, y along the pavement plane from the pothole's centre, z up from it) and triangles. Geometry
// only: no photo, texture or coordinate exists in these files, and nothing else is fetched. Depth-shaded, true scale.
// The numbers beside it are its pack's (the record's), through the same functions as the standalone page
// (hologram3d-core.js tableRows, scaleNote; severity only from plausibility.js scanSeverity, PAVER / ASTM D6433).
// Phone first: drawn only when something changes (no idle loop), one WebGL context for the 3 scans, touch and mouse
// (OrbitControls: one finger or the mouse turns it, two fingers or the wheel zoom). Without WebGL (or ?webgl=off) a
// still: the same surface from above, depth-shaded, drawn on a 2D canvas.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { DATA, HINT_AR, NO_WEBGL_AR, SHAPE_AR, STAGE_BG, decodeMesh, depthRgb, readings } from './scanmesh-core.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const getJson = async (rel) => { const r = await fetch(new URL(rel, DATA)); if (!r.ok) throw new Error(`${rel}: ${r.status}`); return r.json(); };

// ---------------------------------------------------------------- the 3D stage (one for the three scans)
class Stage {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });   // throws without WebGL
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(STAGE_BG, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    const cv = this.renderer.domElement;
    cv.className = 's3-canvas';
    cv.setAttribute('role', 'img');
    host.prepend(cv);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 1, 20000);
    this.controls = new OrbitControls(this.camera, cv);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.1, enablePan: false, rotateSpeed: 0.8, maxPolarAngle: Math.PI * 0.47 });
    this.controls.addEventListener('change', () => this.draw());
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x2a1f17, 1.25));
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(-0.5, 1, 0.35);
    this.scene.add(sun);
    this.mesh = null;
    this.frames = 0;
    this._raf = 0;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.onLost?.(); });
    new ResizeObserver(() => this.resize()).observe(host);
    this.resize();
  }

  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;                       // the tab is hidden: nothing to draw
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  draw() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => {
      this._raf = 0;
      if (this.controls.update()) this.draw();  // damping: a few more frames after the finger lifts, then nothing
      this.renderer.render(this.scene, this.camera);
      this.frames++;
    });
  }

  show(m, deepMm) {
    if (this.mesh) { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
    g.setIndex(new THREE.BufferAttribute(m.idx, 1));
    const col = new Float32Array(m.nv * 3), c = new THREE.Color();
    for (let i = 0; i < m.nv; i++) {
      const [r, gg, b] = depthRgb(m.pos[3 * i + 1], deepMm);
      c.setRGB(r / 255, gg / 255, b / 255, THREE.SRGBColorSpace);
      col[3 * i] = c.r; col[3 * i + 1] = c.g; col[3 * i + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    this.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    this.scene.add(this.mesh);
    this.radius = m.radius;
    this.target = new THREE.Vector3(0, -deepMm * 0.4, 0);
    this.reset();
  }

  reset() {
    const r = this.radius || 400, d = (r * 1.15) / Math.tan((this.camera.fov * Math.PI) / 360) * Math.max(1, 1 / this.camera.aspect) * 0.9;
    // from the south-east, 50° above the road: the pothole's rim and floor both in view
    this.camera.position.set(this.target.x + d * 0.45, this.target.y + d * 0.77, this.target.z + d * 0.45);
    this.controls.target.copy(this.target);
    this.controls.minDistance = r * 0.35;
    this.controls.maxDistance = d * 2.5;
    this.controls.update();
    this.draw();
  }
}

/** The fallback without WebGL: the surface from above, each triangle in its depth colour, lit from the north-west. */
export function drawStill(canvas, m, deepMm) {
  const w = canvas.clientWidth || 320, h = canvas.clientHeight || 240, dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1D150F'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  const s = (Math.min(canvas.width, canvas.height) * 0.46) / m.radius, cx = canvas.width / 2, cy = canvas.height / 2, P = m.pos;
  const L = [-0.45, 0.8, -0.4], ln = Math.hypot(...L);
  for (let t = 0; t < m.idx.length; t += 3) {
    const a = 3 * m.idx[t], b = 3 * m.idx[t + 1], c = 3 * m.idx[t + 2];
    const u = [P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], v = [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], nl = Math.hypot(...n) || 1;
    const lit = 0.55 + 0.45 * Math.abs((n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) / nl / ln);
    const [r, g, bl] = depthRgb((P[a + 1] + P[b + 1] + P[c + 1]) / 3, deepMm);
    ctx.fillStyle = `rgb(${Math.round(r * lit)},${Math.round(g * lit)},${Math.round(bl * lit)})`;
    ctx.beginPath();
    ctx.moveTo(cx + P[a] * s, cy + P[a + 2] * s); ctx.lineTo(cx + P[b] * s, cy + P[b + 2] * s); ctx.lineTo(cx + P[c] * s, cy + P[c + 2] * s);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 0.6; ctx.stroke();       // no seams between neighbours
  }
}

// ---------------------------------------------------------------- the tab
let ui = null;

/** Open the tab (rased/js/app.js route()): built once, then only shown again. */
export async function openScans(root) {
  if (!ui) ui = build(root);
  ui.stageNow?.resize();
  return ui.ready;
}

function build(root) {
  const $ = (s) => root.querySelector(s);
  const S = { root, stage: null, still: null, cache: new Map(), list: [], cur: -1 };
  const box = $('#s3Box'), status = $('#s3Status');
  const forceStill = new URLSearchParams(location.search).get('webgl') === 'off';
  try { if (!forceStill) S.stage = new Stage(box); } catch { S.stage = null; }
  const goStill = () => {
    S.stage = null;
    box.querySelector('.s3-canvas')?.remove();
    S.still = el('canvas', 's3-canvas s3-still');
    S.still.setAttribute('role', 'img');
    box.prepend(S.still);
    $('#s3NoGl').textContent = NO_WEBGL_AR; $('#s3NoGl').hidden = false;
    $('#s3Hint').hidden = true; $('#s3Reset').hidden = true;
    root.dataset.render = 'still';
    if (S.cur >= 0) select(S.cur);
  };
  if (S.stage) { S.stage.onLost = goStill; root.dataset.render = 'webgl'; } else goStill();
  $('#s3Hint').textContent = HINT_AR;
  $('#s3Reset').addEventListener('click', () => S.stage?.reset());

  async function load(entry) {
    if (!S.cache.has(entry.key)) {
      S.cache.set(entry.key, Promise.all([getJson(`measured/${entry.key}.json`), getJson(`mesh/${entry.key}.json`)])
        .then(([pack, mesh]) => ({ pack, mesh: decodeMesh(mesh), shape: mesh.decimation })));
    }
    return S.cache.get(entry.key);
  }

  async function select(i) {
    S.cur = i;
    const entry = S.list[i];
    $('#s3Pick').querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-pressed', String(k === i)));
    root.dataset.state = 'loading';
    status.textContent = 'يُحمَّل المسح…';
    const { pack, mesh, shape } = await load(entry);
    if (S.cur !== i) return;
    const r = readings(pack), deep = pack.measures.max_depth_mm;
    $('#s3Label').textContent = r.label;
    const dl = $('#s3Read');
    dl.replaceChildren(...r.rows.map((row) => {
      const d = el('div', 's3-row'), dd = el('dd', row.mono ? 's3-mono' : null);
      d.dataset.key = row.key;
      if (row.mark) { const k = el('span', `s3-mark s3-${row.mark.shape}`); k.style.color = row.mark.color; k.setAttribute('aria-hidden', 'true'); dd.append(k); }
      const v = el('span', 's3-v');
      if (row.num != null) { const b = el('bdi', null, row.num); b.dir = 'ltr'; v.append(b, ` ${row.unit}`); }
      else if (row.mono) { const b = el('bdi', null, row.value); b.dir = 'ltr'; v.append(b); }
      else v.append(el('bdi', null, row.value));
      dd.append(v);
      if (row.sub) dd.append(el('small', null, row.sub));
      d.append(el('dt', null, row.label), dd);
      return d;
    }));
    $('#s3Notes').replaceChildren(...[...r.notes, SHAPE_AR(shape)].map((t) => el('p', null, t)));
    const desc = `سطح الحفرة كما مسحه LiDAR (مسح ${i + 1} من ${S.list.length}): ${r.rows.filter((x) => x.key !== 'date').map((x) => `${x.label} ${x.value}`).join('، ')}.`;
    $('#s3Legend').querySelector('[data-deep]').textContent = `${Math.round(deep)} مم`;
    if (S.stage) {
      S.stage.show(mesh, deep);
      S.stage.renderer.domElement.setAttribute('aria-label', `${desc} ${HINT_AR}`);
    } else if (S.still) {
      drawStill(S.still, mesh, deep);
      S.still.setAttribute('aria-label', desc);
    }
    root.dataset.scan = entry.key;
    root.dataset.state = 'ready';
    status.textContent = '';
  }

  const ready = getJson('index.json').then((index) => {
    S.list = (index.measured || []).filter((e) => e.dataset === 'field' && e.mesh === true);
    const pick = $('#s3Pick');
    if (!S.list.length) { status.textContent = 'لا يتوفر مسح بعد.'; root.dataset.state = 'empty'; return; }
    pick.replaceChildren(...S.list.map((e, i) => {
      const b = el('button', null, `مسح ${i + 1}`);
      b.type = 'button';
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => select(i));
      return b;
    }));
    return select(0);
  }).catch((e) => {
    console.warn('3D scans', e);
    root.dataset.state = 'error';
    status.textContent = 'تعذّر تحميل المسوح. تحقّق من الاتصال ثم أعد فتح التبويب.';
  });
  // a test hook for the probe (scripts/hologram/embedprobe.mjs): what is drawn, never data
  window.__scan3d = { get render() { return root.dataset.render; }, get frames() { return S.stage?.frames ?? 0; },
    get triangles() { return S.stage?.mesh ? S.stage.mesh.geometry.index.count / 3 : 0; }, select: (i) => select(i), reset: () => S.stage?.reset(),
    view: () => (S.stage ? { distance: S.stage.camera.position.distanceTo(S.stage.controls.target), position: S.stage.camera.position.toArray(),
      textures: S.stage.renderer.info.memory.textures, frames: S.stage.frames } : null),
    sample: () => sample(S.stage ? (S.stage.renderer.render(S.stage.scene, S.stage.camera), S.stage.renderer.domElement) : S.still) };
  return { ready, get stageNow() { return S.stage; } };
}

/** Share of the stage's pixels that are not its background, and how many shades they have (probe only). */
function sample(cv) {
  if (!cv) return null;
  const w = 160, h = Math.max(1, Math.round((160 * cv.height) / cv.width)), c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(cv, 0, 0, w, h);                  // right after the render: the WebGL buffer is still there
  const d = x.getImageData(0, 0, w, h).data, shades = new Set();
  let drawn = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (Math.abs(d[i] - 0x1d) + Math.abs(d[i + 1] - 0x15) + Math.abs(d[i + 2] - 0x0f) > 24) { drawn++; shades.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3); }
  }
  return { drawn: drawn / (w * h), shades: shades.size };
}
