// Hologram demo viewer: the report sheet's 3D drawing (three.js). One continuous triangle mesh with smooth
// normals on the display grid, soft light without specular, the depth gradient in brand neutrals (darker = deeper),
// thin 25 and 50 mm contour lines, a faint road grid draped on the surface, one closed rim line at road level and
// a thin cutting plane at the section A–A. Axonometric (orthographic) camera: three-quarter view at 35 degrees
// with the pothole filling about 60% of the frame; «إعادة الزاوية» returns to exactly that view.
// Frames are drawn on demand; only the optional hologram accent animates (slowly, and not under reduced motion).
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { contourLevel } from './contours.js';
import { HOLO_BG } from './hologram.js';
import { INK, INK_2, PAPER, GROUND, PATCH_COLOR, BAND_EDGES_MM, rampRgb, windowAround } from './hologram3d-core.js';

const RM = matchMedia('(prefers-reduced-motion: reduce)');
const AZIMUTH = (-38 * Math.PI) / 180, ELEVATION = (35 * Math.PI) / 180, FILL = 0.6;
const SCAN_PERIOD_MS = 7000;
export const SHADE_TOP_NO_SCALE = 0.62;     // the unitless bowl uses the gradient's lighter part only

const GLOW_VERT = /* glsl */`
uniform float uScanX, uScanW, uScanOn;
varying float vGlow;
void main() {
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  float d = (position.x - uScanX) / uScanW;
  vGlow = uScanOn * exp(-d * d);
}`;
const GLOW_FRAG = /* glsl */`
uniform vec3 uColor;
uniform float uOpacity;
varying float vGlow;
void main() { gl_FragColor = vec4(uColor * (1.0 + 1.4 * vGlow), uOpacity * (0.6 + 0.4 * vGlow)); }`;

export class SheetView3D {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('role', 'img');
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;                    // every frame is final: reset returns the exact view
    this.controls.maxPolarAngle = Math.PI / 2 - 0.06;       // never from under the road
    this.controls.minZoom = 0.6; this.controls.maxZoom = 8;
    this.controls.addEventListener('change', () => this.requestRender());
    // soft light: sky/ground fill and one gentle sun; Lambert shading has no specular
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xe9ddc5, 2.3));
    const sun = new THREE.DirectionalLight(0xffffff, 0.85);
    sun.position.set(-0.7, 1, 0.5);
    this.scene.add(sun);
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.glow = [];
    this._frame = 0; this._loop = 0; this.visible = true; this.frames = 0;
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(host);
    this._io = new IntersectionObserver((es) => { this.visible = es.some((e) => e.isIntersecting); this._syncLoop(); });
    this._io.observe(host);
    document.addEventListener('visibilitychange', () => this._syncLoop());
    RM.addEventListener?.('change', () => this._syncLoop());
  }

  resize() {
    const w = this.host.clientWidth || 300, h = this.host.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this._frustum();
    this.requestRender();
  }

  /**
   * Orthographic frame: the outline's projected box takes FILL of the frame's tighter side, unless the road block
   * would then leave the frame; the whole block always stays in view.
   */
  _frustum() {
    if (!this.fit) return;
    const w = this.host.clientWidth || 300, h = this.host.clientHeight || 300, aspect = w / h, f = this.fit;
    const hh = Math.max(f.up / FILL, f.right / (FILL * aspect), f.blockUp / 0.96, f.blockRight / (0.96 * aspect)) / 2;
    this.fill = Math.max(f.up / (2 * hh), f.right / (2 * hh * aspect));
    Object.assign(this.camera, { left: -hh * aspect, right: hh * aspect, top: hh, bottom: -hh });
    this.camera.updateProjectionMatrix();
  }

  requestRender() {
    if (this._frame || this._loop) return;
    this._frame = requestAnimationFrame(() => { this._frame = 0; this.render(); });
  }

  render() { this.frames++; this.renderer.render(this.scene, this.camera); }

  _syncLoop() {
    const run = !!this.accent && this.glow.length > 0 && !RM.matches && this.visible && !document.hidden;
    if (run && !this._loop) {
      const t0 = performance.now();
      const tick = (now) => {
        this._loop = requestAnimationFrame(tick);
        this._scan(((now - t0) % SCAN_PERIOD_MS) / SCAN_PERIOD_MS, true);
        this.render();
      };
      this._loop = requestAnimationFrame(tick);
    } else if (!run && this._loop) {
      cancelAnimationFrame(this._loop); this._loop = 0;
      this._scan(0, false);
      this.requestRender();
    }
  }

  _scan(phase, on) {
    if (!this.span) return;
    const x = -this.span.w * 0.6 + phase * this.span.w * 1.2;
    for (const mat of this.glow) { mat.uniforms.uScanX.value = x; mat.uniforms.uScanOn.value = on ? 1 : 0; }
  }

  _lines(name, arr, color, opacity, loop = false) {
    if (!arr.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    let mat;
    if (this.accent) {
      mat = new THREE.ShaderMaterial({
        vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uScanX: { value: 0 }, uScanW: { value: this.span.w * 0.07 }, uScanOn: { value: 0 } },
      });
      this.glow.push(mat);
    } else mat = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity });
    const obj = loop ? new THREE.LineLoop(geo, mat) : new THREE.LineSegments(geo, mat);
    obj.name = name;
    this.group.add(obj);
    return obj;
  }

  /**
   * @param {object} m core.displayModel()
   * @param {{ after?: boolean, style?: 'solid'|'lines', accent?: boolean, keepView?: boolean }} o
   */
  show(m, o = {}) {
    const keep = o.keepView && this.home ? { p: this.camera.position.clone(), t: this.controls.target.clone(), z: this.camera.zoom } : null;
    this.clear();
    this.accent = !!o.accent; this.style = o.style === 'lines' ? 'lines' : 'solid'; this.after = !!o.after; this.model = m;
    const win = windowAround(m, 0.12), nx = win.i1 - win.i0 + 1, ny = win.j1 - win.j0 + 1;
    const cu = m.cellCm ?? 1, W = (nx - 1) * cu, D = (ny - 1) * cu;
    // depth of a display cell in world units (cm when measured; otherwise a share of the outline's width)
    const dy = m.measured ? m.exag3d / 10 : m.relDepth * cu;
    const lift = Math.max(W, D) * 0.0015;
    // «بعد»: the patch brings its cells up to road level (feathered at its edge)
    const zAt = (i, j) => { const k = (j + win.j0) * m.gw + i + win.i0; return this.after ? m.z[k] * (1 - m.patch[k]) : m.z[k]; };
    const hAt = (fi, fj) => {                              // bilinear height at a fractional window cell
      const i0 = Math.max(0, Math.min(nx - 2, Math.floor(fi))), j0 = Math.max(0, Math.min(ny - 2, Math.floor(fj))), fx = fi - i0, fy = fj - j0;
      return -dy * ((zAt(i0, j0) * (1 - fx) + zAt(i0 + 1, j0) * fx) * (1 - fy) + (zAt(i0, j0 + 1) * (1 - fx) + zAt(i0 + 1, j0 + 1) * fx) * fy);
    };
    const wx = (fi) => fi * cu - W / 2, wz = (fj) => fj * cu - D / 2;
    Object.assign(this, { win, span: { w: W, d: D }, _hAt: hAt, _wx: wx, _wz: wz, _lift: lift, _dy: dy, _n: { nx, ny } });

    // the surface: one indexed grid, smooth normals
    const pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3), c = new THREE.Color();
    const dark = this.accent, patch = new THREE.Color(PATCH_COLOR), road = new THREE.Color(GROUND), shadeTop = m.measured ? 1 : SHADE_TOP_NO_SCALE;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, cell = (j + win.j0) * m.gw + i + win.i0, z = zAt(i, j);
      pos[k * 3] = wx(i); pos[k * 3 + 1] = -dy * z; pos[k * 3 + 2] = wz(j);
      if (dark) c.set(0x241913);
      else if (this.after) c.copy(road).lerp(patch, THREE.MathUtils.smoothstep(m.patch[cell], 0.3, 0.7));
      else { const rgb = rampRgb(m.measured ? z / m.zTop : m.inside[cell] ? 0.1 + (shadeTop - 0.1) * z : 0); c.setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace); }
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1; idx.push(a, d, b, b, d, e); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // pushed back a little in depth, so the lines drawn on the surface are never broken by it
    const base = { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 };
    const paper = dark ? HOLO_BG : PAPER;
    this.mesh = new THREE.Mesh(geo, this.style === 'lines'
      ? new THREE.MeshBasicMaterial({ ...base, color: paper })                 // hidden-line drawing: the surface only hides
      : new THREE.MeshLambertMaterial({ ...base, vertexColors: true }));
    this.mesh.name = 'surface';
    this.group.add(this.mesh);
    this.scene.background = new THREE.Color(paper);
    // the road as a block: side walls from the surface's edge down to a level base
    const size = Math.max(W, D), depthMax = dy * (m.measured ? Math.max(m.maxShown, 10) : 1), yBase = -(depthMax + size * 0.05);
    const edgeCells = [];
    for (let i = 0; i < nx; i++) edgeCells.push([i, ny - 1]);
    for (let j = ny - 2; j >= 0; j--) edgeCells.push([nx - 1, j]);
    for (let i = nx - 2; i >= 0; i--) edgeCells.push([i, 0]);
    for (let j = 1; j < ny - 1; j++) edgeCells.push([0, j]);
    const wall = [], topEdge = [];
    edgeCells.forEach(([i, j], k) => {
      const [i2, j2] = edgeCells[(k + 1) % edgeCells.length];
      const a = [wx(i), -dy * zAt(i, j), wz(j)], b = [wx(i2), -dy * zAt(i2, j2), wz(j2)];
      wall.push(...a, a[0], yBase, a[2], ...b, ...b, a[0], yBase, a[2], b[0], yBase, b[2]);
      topEdge.push(...a, ...b);
    });
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
    wg.computeVertexNormals();
    const skirt = new THREE.Mesh(wg, this.style === 'lines' ? new THREE.MeshBasicMaterial({ ...base, color: paper }) : new THREE.MeshLambertMaterial({ ...base, color: dark ? 0x1d140f : 0xdccbad }));
    skirt.name = 'block_walls';
    this.group.add(skirt);
    Object.assign(this, { _yBase: yBase });

    const lineInk = dark ? 0xdfc7a2 : new THREE.Color(INK).getHex(), lineSoft = dark ? 0xe8b931 : new THREE.Color(INK_2).getHex();
    // road grid draped on the surface: for scale when measured, as plain wires in the «سطح» drawing
    const lines = this.style === 'lines';
    let stepCells = 0;
    if (m.measured) stepCells = (m.gridCm / (lines ? 2 : 1)) / m.cellCm;
    else if (lines) stepCells = Math.max(2, Math.round(Math.max(nx, ny) / 16));
    if (stepCells > 0) {
      const arr = [];
      // lines keep the plan grid's phase, so the 3D grid is the plan's grid
      for (let gi = Math.ceil(win.i0 / stepCells) * stepCells - win.i0; gi <= nx - 1; gi += stepCells) for (let j = 0; j < ny - 1; j++) arr.push(wx(gi), hAt(gi, j) + lift, wz(j), wx(gi), hAt(gi, j + 1) + lift, wz(j + 1));
      for (let gj = Math.ceil(win.j0 / stepCells) * stepCells - win.j0; gj <= ny - 1; gj += stepCells) for (let i = 0; i < nx - 1; i++) arr.push(wx(i), hAt(i, gj) + lift, wz(gj), wx(i + 1), hAt(i + 1, gj) + lift, wz(gj));
      this._lines('road_grid', arr, lineSoft, lines ? 0.5 : 0.22);
    }
    // contour lines
    if (!this.after) {
      const zw = new Float32Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) zw[j * nx + i] = zAt(i, j);
      const level = (name, v, color, opacity) => {
        const s = contourLevel(zw, nx, ny, v), arr = [];
        for (let k = 0; k < s.length; k += 4) arr.push(wx(s[k]), -dy * v + lift, wz(s[k + 1]), wx(s[k + 2]), -dy * v + lift, wz(s[k + 3]));
        this._lines(name, arr, color, opacity);
      };
      if (m.measured) {
        if (lines) for (let v = 10; v < m.zTop; v += 10) if (!BAND_EDGES_MM.includes(v)) level(`contour_${v}`, v, lineSoft, 0.55);
        for (const v of BAND_EDGES_MM) level(`band_edge_${v}`, v, lineInk, 1);
      } else if (lines) for (const v of [0.2, 0.4, 0.6, 0.8]) level(`shape_${v * 10}`, v, lineSoft, 0.6);
    }
    // one closed rim line at road level
    const rim = [];
    for (const [x, y] of m.loop) rim.push(wx(x - win.i0), lift, wz(y - win.j0));
    this._lines('rim', rim, lineInk, 1, true);
    // the block's edges: the surface's border, the four corners and the base
    const corners = [[0, 0], [nx - 1, 0], [nx - 1, ny - 1], [0, ny - 1]], blockEdges = [...topEdge];
    corners.forEach(([i, j], k) => {
      const [i2, j2] = corners[(k + 1) % 4];
      blockEdges.push(wx(i), -dy * zAt(i, j), wz(j), wx(i), yBase, wz(j), wx(i), yBase, wz(j), wx(i2), yBase, wz(j2));
    });
    this._lines('block_edges', blockEdges, lineInk, dark ? 0.7 : 0.8);

    // cutting plane at A–A: a thin sheet and the cut line on the surface
    const top = size * 0.03, bottom = yBase;
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute([wx(0), top, 0, wx(nx - 1), top, 0, wx(nx - 1), bottom, 0, wx(0), bottom, 0], 3));
    pg.setIndex([0, 1, 2, 0, 2, 3]);
    this.cutPlane = new THREE.Mesh(pg, new THREE.MeshBasicMaterial({ color: dark ? 0xdfc7a2 : new THREE.Color(INK).getHex(), transparent: true, opacity: dark ? 0.12 : 0.09, side: THREE.DoubleSide, depthWrite: false }));
    this.cutPlane.name = 'cut_plane';
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.Float32BufferAttribute([wx(0), bottom, 0, wx(0), top, 0, wx(nx - 1), top, 0, wx(nx - 1), bottom, 0], 3));
    const edge = new THREE.Line(eg, new THREE.LineBasicMaterial({ color: lineInk, transparent: true, opacity: 0.6 }));
    edge.name = 'cut_plane_edge';
    this.cutPlane.add(edge);
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nx * 3), 3));
    this.cutLine = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: lineInk }));
    this.cutLine.name = 'cut_line';
    this.group.add(this.cutPlane, this.cutLine);
    this.setCut(this.cutJ ?? m.deepest.j);

    // home view: three-quarter at 35 degrees, the pothole at FILL of the frame
    const dir = new THREE.Vector3(Math.cos(ELEVATION) * Math.sin(AZIMUTH), Math.sin(ELEVATION), Math.cos(ELEVATION) * Math.cos(AZIMUTH));
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize(), up = new THREE.Vector3().crossVectors(dir, right).normalize();
    const p = new THREE.Vector3();
    const box = (pts) => {
      let r0 = Infinity, r1 = -Infinity, u0 = Infinity, u1 = -Infinity;
      for (const q of pts) { p.set(q[0], q[1], q[2]); const a = p.dot(right), b = p.dot(up); if (a < r0) r0 = a; if (a > r1) r1 = a; if (b < u0) u0 = b; if (b > u1) u1 = b; }
      return { r0, r1, u0, u1 };
    };
    // the pothole as seen: its rim at road level and its deepest point
    const rimPts = (m.loop.length ? m.loop : [[win.i0, win.j0], [win.i1, win.j1]]).map(([x, y]) => [wx(x - win.i0), 0, wz(y - win.j0)]);
    if (!this.after) rimPts.push([wx(m.deepest.i - win.i0), -dy * m.maxShown, wz(m.deepest.j - win.j0)]);
    const pb = box(rimPts), bb = box(corners.flatMap(([i, j]) => [[wx(i), top, wz(j)], [wx(i), yBase, wz(j)]]));
    const target = right.clone().multiplyScalar((bb.r0 + bb.r1) / 2).add(up.clone().multiplyScalar((bb.u0 + bb.u1) / 2));
    this.fit = { right: Math.max(pb.r1 - pb.r0, 1e-6), up: Math.max(pb.u1 - pb.u0, 1e-6), blockRight: bb.r1 - bb.r0, blockUp: bb.u1 - bb.u0 };
    this.home = { pos: target.clone().add(dir.clone().multiplyScalar(size * 4)), target };
    this.camera.near = size * 0.05; this.camera.far = size * 12;
    this._frustum();
    if (keep) { this.camera.position.copy(keep.p); this.controls.target.copy(keep.t); this.camera.zoom = keep.z; this.camera.updateProjectionMatrix(); this.controls.update(); }
    else this.resetView();
    this._scan(0, false);
    this._syncLoop();
    this.render();
    return { vertices: nx * ny, triangles: idx.length / 3 };
  }

  /** Move the cutting plane to a display row j (it hides when the row is outside the drawn window). */
  setCut(j) {
    this.cutJ = j;
    if (!this.cutLine) return;
    const { nx, ny } = this._n, fj = j - this.win.j0, on = fj >= 0 && fj <= ny - 1;
    this.cutPlane.visible = this.cutLine.visible = on;
    if (on) {
      const dst = this.cutLine.geometry.attributes.position;
      for (let i = 0; i < nx; i++) dst.setXYZ(i, this._wx(i), this._hAt(i, Math.min(fj, ny - 1.001)) + this._lift * 2, this._wz(fj));
      dst.needsUpdate = true;
      this.cutPlane.position.z = this._wz(fj);
    }
    this.requestRender();
  }

  resetView() {
    if (!this.home) return;
    this.camera.position.copy(this.home.pos);
    this.controls.target.copy(this.home.target);
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.requestRender();
  }

  /** The current view as numbers (for «إعادة الزاوية» checks). */
  viewState() {
    return [...this.camera.position.toArray(), ...this.controls.target.toArray(), this.camera.zoom].map((v) => Math.round(v * 1e4) / 1e4);
  }

  snapshot() { this.render(); return this.renderer.domElement; }

  clear() {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      o.traverse((n) => { n.geometry?.dispose(); n.material?.dispose?.(); });
    }
    this.glow = []; this.mesh = null; this.cutLine = null; this.cutPlane = null;
  }
}
