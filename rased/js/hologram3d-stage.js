// Hologram demo viewer: the hologram itself (three.js). The look of the first Rased hologram (hologram.js: a deep
// brown stage, sand / gold / amber light, a scan line, an orbiting camera at 40 degrees of view), drawn from the
// display model's ONE regular grid as a continuous surface instead of a point cloud:
//   surface   a smooth mesh that carries its light in the shader: a regular dot lattice and grid in plan, fine
//             iso-depth lines, brighter where it is deeper or steeper, a soft edge;
//   colour    neutral sand below 25 mm, the «مراقبة» colour from 25 to 50 mm, the «مرتفع» colour above 50 mm
//             (SAHOOD rules §8); the 25 and 50 mm rings are dashed lines with their value beside them;
//   stage     a thin projected base plate with a tick ring, a soft bloom (three small passes written here: no
//             post-processing library), a build-in of 1.5 s, a slow idle rotation and scan that stop on touch;
//   reading   anchors for the floating callouts, dimension lines at road level, a leader to the deepest point, the
//             section blade at A–A, a morph to the patched surface, and an optional AR session (WebXR).
// It draws only: every number shown beside it is made in hologram3d-core.js from the pack's measures.
// Frames are drawn on change; the loop runs only while something moves and the stage is on screen.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { contourLevel } from './contours.js';
import { HOLO_BG } from './hologram.js';
import { HOLO, BAND_EDGES_MM, buildPhase, chainLoops, windowAround, stepDown } from './hologram3d-core.js';

const RM = matchMedia('(prefers-reduced-motion: reduce)');
const FOV = 40;                                         // the original's field of view
const AZIMUTH = (-32 * Math.PI) / 180, ELEVATION = (33 * Math.PI) / 180;
const IDLE_RAD_PER_MS = ((6 * Math.PI) / 180) / 1000;   // one turn a minute
const SCAN_PERIOD_MS = 4200;                            // the original's scan period
const MORPH_MS = 700, BLADE_MS = 350;
const UP = new THREE.Vector3(0, 1, 0);
const RING_COLOR = { 25: HOLO.medium, 50: HOLO.high };

const SURFACE_VERT = /* glsl */`
attribute float aZ0, aZ1, aPatch, aFade;
attribute vec3 aN1;
uniform float uDy, uRise, uAfter;
varying float vDepth, vFade, vPatch;
varying vec3 vLocal, vNormal, vView;
void main() {
  float d = mix(aZ0, aZ1, uAfter) * uRise;
  vec3 p = vec3(position.x, -uDy * d, position.z);
  vec3 n = normalize(mix(normal, aN1, uAfter));
  n = normalize(vec3(n.x * uRise, n.y, n.z * uRise));
  vec4 w = modelMatrix * vec4(p, 1.0);
  vDepth = d; vFade = aFade; vPatch = aPatch * uAfter; vLocal = p;
  vNormal = normalize(mat3(modelMatrix) * n);
  vView = cameraPosition - w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SURFACE_FRAG = /* glsl */`
uniform vec3 uBg, uLow, uMed, uHigh, uLight;
uniform float uBanded, uMax, uGrid, uDot, uMinor, uScanX, uScanW, uScanOn, uReveal, uOpacity, uAfter;
varying float vDepth, vFade, vPatch;
varying vec3 vLocal, vNormal, vView;
float aaLine(float v) { return 1.0 - clamp(abs(fract(v - 0.5) - 0.5) / max(fwidth(v), 1e-5), 0.0, 1.0); }
void main() {
  if (vLocal.x > uReveal || vFade <= 0.003) discard;
  float d = max(vDepth, 0.0), deep = clamp(d / uMax, 0.0, 1.0);
  vec3 tone = uLow;
  if (uBanded > 0.5) { tone = mix(uLow, uMed, smoothstep(24.0, 26.0, d)); tone = mix(tone, uHigh, smoothstep(49.0, 51.0, d)); }
  vec3 n = normalize(vNormal);
  float fres = pow(1.0 - abs(dot(n, normalize(vView))), 2.0), slope = clamp(1.0 - n.y, 0.0, 1.0);
  // light in plan: a regular dot lattice (it fades where the dots would be closer than a few pixels) and a grid
  vec2 q = vLocal.xz / uDot;
  float px = 1.0 / max(max(fwidth(q.x), fwidth(q.y)), 1e-5);
  float dots = (1.0 - smoothstep(0.15, 0.15 + 1.4 / px, length(fract(q) - 0.5))) * clamp((px - 2.5) / 3.0, 0.0, 1.0);
  vec2 gq = vLocal.xz / uGrid;
  float grid = max(aaLine(gq.x), aaLine(gq.y));
  // fine iso-depth lines, from the first level down (never on the road itself)
  float minor = 0.0;
  if (uMinor > 0.0) {
    float near = abs(fract(d / uMinor - 0.5) - 0.5) * uMinor;
    minor = (1.0 - smoothstep(0.0, 1.3, near / max(fwidth(d), 1e-5))) * smoothstep(0.45 * uMinor, 0.55 * uMinor, d) * (1.0 - smoothstep(0.12 * uMinor, 0.25 * uMinor, near));
  }
  // a fixed soft light gives the relief; the body itself stays just above the stage's brown
  float light = 0.45 + 0.55 * clamp(dot(n, normalize(vec3(-0.45, 0.8, 0.4))), 0.0, 1.0);
  float glow = 0.24 + 0.76 * deep;
  float sd = (vLocal.x - uScanX) / uScanW, scan = uScanOn * exp(-sd * sd);
  // the lattice is drawn in plan, so it belongs to level ground; a steep wall is a lit face with iso-lines instead
  float level = smoothstep(0.45, 0.8, n.y);
  vec3 col = uBg * 1.2 + tone * (0.015 + 0.06 * deep + 0.26 * (1.0 - level) * light * glow);
  col += tone * glow * light * level * (0.9 * dots + 0.42 * grid);
  col += mix(tone, uLight, 0.5) * 0.85 * minor * (1.0 - uAfter);
  col += mix(tone, uLight, 0.4) * 0.14 * fres;
  col += (tone * 0.25 + uLight * (0.35 * dots + 0.25 * grid)) * scan;
  if (vPatch > 0.0) {                                   // «بعد»: a level plate in light sand, cross-hatched
    vec2 h = vec2(vLocal.x + vLocal.z, vLocal.x - vLocal.z) / (uGrid * 0.35);
    col = mix(col, uBg * 1.2 + uLight * (0.07 + 0.32 * max(aaLine(h.x), aaLine(h.y))), smoothstep(0.3, 0.7, vPatch));
  }
  gl_FragColor = vec4(col, vFade * uOpacity);
  #include <colorspace_fragment>
}`;

const QUAD_VERT = /* glsl */`varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DOWN_FRAG = /* glsl */`uniform sampler2D tMap; uniform float uKnee; varying vec2 vUv;
void main() { gl_FragColor = vec4(max(texture2D(tMap, vUv).rgb - uKnee, 0.0), 1.0); }`;
const BLUR_FRAG = /* glsl */`uniform sampler2D tMap; uniform vec2 uStep; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tMap, vUv).rgb * 0.227027;
  c += (texture2D(tMap, vUv + uStep * 1.384615).rgb + texture2D(tMap, vUv - uStep * 1.384615).rgb) * 0.316216;
  c += (texture2D(tMap, vUv + uStep * 3.230769).rgb + texture2D(tMap, vUv - uStep * 3.230769).rgb) * 0.070270;
  gl_FragColor = vec4(c, 1.0);
}`;
const MIX_FRAG = /* glsl */`uniform sampler2D tMap; uniform float uStrength; varying vec2 vUv;
void main() { gl_FragColor = vec4(texture2D(tMap, vUv).rgb * uStrength, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * A soft bloom without a library: the scene is drawn once more into a half-size target, thresholded into a
 * quarter-size one, blurred twice (separable Gaussian) and added over the picture. 8-bit sRGB targets, always
 * renderable in WebGL 2. Nothing in it changes with time, so a still scene blooms without flicker.
 */
class Bloom {
  constructor() {
    const rt = (samples) => new THREE.WebGLRenderTarget(2, 2, { samples, depthBuffer: samples > 0, colorSpace: THREE.SRGBColorSpace });
    this.a = rt(4); this.b = rt(0); this.c = rt(0);
    const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: QUAD_VERT, fragmentShader, uniforms: { tMap: { value: null }, ...uniforms }, depthTest: false, depthWrite: false, ...extra });
    this.down = pass(DOWN_FRAG, { uKnee: { value: 0.14 } });
    this.blur = pass(BLUR_FRAG, { uStep: { value: new THREE.Vector2() } });
    this.mix = pass(MIX_FRAG, { uStrength: { value: 0.42 } }, { blending: THREE.AdditiveBlending, transparent: true });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.down);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(w, h) {
    this.a.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    for (const t of [this.b, this.c]) t.setSize(Math.max(2, w >> 2), Math.max(2, h >> 2));
  }

  _pass(r, material, src, dst) {
    material.uniforms.tMap.value = src;
    this.quad.material = material;
    r.setRenderTarget(dst);
    r.render(this.scene, this.camera);
  }

  /** Adds the glow of `scene` over what the canvas already holds. */
  render(r, scene, camera) {
    r.setRenderTarget(this.a);
    r.setClearColor(0x000000, 1);
    r.render(scene, camera);
    this._pass(r, this.down, this.a.texture, this.b);
    for (const k of [1, 2]) {
      this.blur.uniforms.uStep.value.set(k / this.b.width, 0); this._pass(r, this.blur, this.b.texture, this.c);
      this.blur.uniforms.uStep.value.set(0, k / this.b.height); this._pass(r, this.blur, this.c.texture, this.b);
    }
    r.autoClear = false;
    this._pass(r, this.mix, this.b.texture, null);
    r.autoClear = true;
  }
}

export class HoloStage {
  /** @param {HTMLElement} host  @param {{ cells, bloom, pixelRatio }} quality core.qualityFor() */
  constructor(host, quality) {
    this.host = host;
    this.quality = { ...quality };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(HOLO_BG, 1);
    host.prepend(this.renderer.domElement);
    this.renderer.domElement.setAttribute('role', 'img');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 5000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;                   // as in the original
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;     // never from under the plate
    this.controls.addEventListener('start', () => { this.idle = false; this._touched = true; this._scan(0, false); });
    this.controls.addEventListener('change', () => this.requestRender());
    this.root = new THREE.Group();
    this.scene.add(this.root);
    this.bloom = new Bloom();
    this.perf = { fps: null, steps: [] };
    this.lockQuality = false;
    this.frames = 0; this.built = false; this.buildMs = null; this.idle = false; this.onScreen = true;
    this._raf = 0; this._last = 0; this.anchors = {}; this.onFrame = null;
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(host);
    this._io = new IntersectionObserver((es) => { this.onScreen = es.some((e) => e.isIntersecting); if (this.onScreen) this.requestRender(); });
    this._io.observe(host);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.requestRender(); });
    RM.addEventListener?.('change', () => { if (RM.matches) { this.idle = false; this._scan(0, false); } this.requestRender(); });
  }

  // ---------------------------------------------------------------- building the scene
  _line(parent, name, arr, color, opacity, { loop = false, dash = null, order = 2 } = {}) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    const base = { color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false };
    const mat = dash ? new THREE.LineDashedMaterial({ ...base, dashSize: dash[0], gapSize: dash[1] }) : new THREE.LineBasicMaterial(base);
    const obj = dash ? new THREE.Line(geo, mat) : loop ? new THREE.LineLoop(geo, mat) : new THREE.LineSegments(geo, mat);
    if (dash) obj.computeLineDistances();
    obj.name = name; obj.renderOrder = order; obj.userData.opacity = opacity;
    parent.add(obj);
    return obj;
  }

  /**
   * @param {object} m core.displayModel()
   * @param {{ after?: boolean, cutJ?: number, dims?: boolean, exag?: number, animate?: boolean }} o
   *   dims: draw the dimension lines and the depth leader (only when the callouts have numbers to carry).
   */
  show(m, o = {}) {
    this.clear();
    this.model = m; this._dimsWanted = !!o.dims;
    // the drawn piece of road: a disc around the outline's box, centred on it (the grid's border may cut it)
    const box = windowAround(m, 0), ci = (box.i0 + box.i1) / 2, cj = (box.j0 + box.j1) / 2;
    const rs = 0.56 * Math.hypot(box.i1 - box.i0 + 1, box.j1 - box.j0 + 1) + 2;
    const win = { i0: Math.max(0, Math.floor(ci - rs)), i1: Math.min(m.gw - 1, Math.ceil(ci + rs)), j0: Math.max(0, Math.floor(cj - rs)), j1: Math.min(m.gh - 1, Math.ceil(cj + rs)) };
    const nx = win.i1 - win.i0 + 1, ny = win.j1 - win.j0 + 1, cu = m.cellCm ?? 1, Rs = rs * cu, size = 2 * Rs;
    this.exag = m.measured ? (o.exag ?? m.exag3d) : null;
    const dy = m.measured ? this.exag / 10 : m.relDepth * cu;          // world units per depth unit
    const lift = size * 0.002, top = m.measured ? Math.max(m.maxShown, 1) : 1;
    const cell = (i, j) => (j + win.j0) * m.gw + i + win.i0;
    const wx = (fi) => (fi + win.i0 - ci) * cu, wz = (fj) => (fj + win.j0 - cj) * cu;
    const z0 = (i, j) => m.z[cell(i, j)], z1 = (i, j) => m.z[cell(i, j)] * (1 - m.patch[cell(i, j)]);
    Object.assign(this, { win, _n: { nx, ny }, _wx: wx, _wz: wz, _z0: z0, _z1: z1, _dy: dy, _lift: lift, size, unitM: m.measured ? 0.01 : null });

    // the surface: one indexed grid; both shapes (before, after) and their smooth normals ride on it
    const pos = new Float32Array(nx * ny * 3), aZ0 = new Float32Array(nx * ny), aZ1 = new Float32Array(nx * ny), aPatch = new Float32Array(nx * ny), aFade = new Float32Array(nx * ny);
    const posAfter = new Float32Array(nx * ny * 3), soft = Math.max(2, 0.05 * Math.max(nx, ny));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, e = Math.min(1, Math.min(i, nx - 1 - i, j, ny - 1 - j) / soft);
      const rr = Math.min(1, Math.max(0, (1 - Math.hypot(wx(i), wz(j)) / Rs) / 0.14));          // soft round edge
      aZ0[k] = z0(i, j); aZ1[k] = z1(i, j); aPatch[k] = m.patch[cell(i, j)];
      aFade[k] = e * e * (3 - 2 * e) * rr * rr * (3 - 2 * rr);
      pos[k * 3] = posAfter[k * 3] = wx(i); pos[k * 3 + 2] = posAfter[k * 3 + 2] = wz(j);
      pos[k * 3 + 1] = -dy * aZ0[k]; posAfter[k * 3 + 1] = -dy * aZ1[k];
    }
    const idx = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1; idx.push(a, d, b, b, d, e); }
    const normalsOf = (p) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setIndex(idx); g.computeVertexNormals(); const n = g.attributes.normal.array.slice(); g.dispose(); return n; };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normalsOf(pos), 3));
    geo.setAttribute('aN1', new THREE.BufferAttribute(normalsOf(posAfter), 3));
    for (const [name, a] of [['aZ0', aZ0], ['aZ1', aZ1], ['aPatch', aPatch], ['aFade', aFade]]) geo.setAttribute(name, new THREE.BufferAttribute(a, 1));
    geo.setIndex(idx);
    const col = (h) => ({ value: new THREE.Color(h) });
    this.uniforms = {
      uDy: { value: dy }, uRise: { value: 1 }, uAfter: { value: o.after ? 1 : 0 }, uReveal: { value: 1e9 }, uOpacity: { value: 1 },
      uBanded: { value: m.measured ? 1 : 0 }, uMax: { value: top },
      uGrid: { value: m.measured ? m.gridCm : size / 8 }, uDot: { value: size / (this.quality.cells > 100 ? 54 : 40) },
      uMinor: { value: m.measured ? (top > 30 ? 10 : 5) : 0.2 },
      uScanX: { value: 0 }, uScanW: { value: size * 0.03 }, uScanOn: { value: 0 },
      uBg: col(HOLO_BG), uLow: col(HOLO.sand), uMed: col(HOLO.medium), uHigh: col(HOLO.high), uLight: col(HOLO.light),
    };
    this.lift = new THREE.Group(); this.follow = new THREE.Group(); this.plate = new THREE.Group();
    this.surface = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: SURFACE_VERT, fragmentShader: SURFACE_FRAG, uniforms: this.uniforms, transparent: true, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2,       // the lines drawn on it are never broken by it
    }));
    this.surface.name = 'surface'; this.surface.renderOrder = 1; this.surface.frustumCulled = false;
    this.lift.add(this.surface, this.follow);
    this.root.add(this.plate, this.lift);

    // the base plate: a disc of faint light under the surface, a double ring with ticks, a faint grid inside
    const yBase = -(dy * top + size * 0.05), R = Rs * 1.1;
    Object.assign(this, { _yBase: yBase, _R: R });
    this.plate.position.y = yBase;
    const ring = (r, n = 96) => { const a = []; for (let k = 0; k < n; k++) { const t0 = (k / n) * Math.PI * 2, t1 = ((k + 1) / n) * Math.PI * 2; a.push(Math.cos(t0) * r, 0, Math.sin(t0) * r, Math.cos(t1) * r, 0, Math.sin(t1) * r); } return a; };
    const ticks = [];
    for (let k = 0; k < 72; k++) { const t = (k / 72) * Math.PI * 2, r0 = k % 6 === 0 ? 0.9 * R : 0.955 * R; ticks.push(Math.cos(t) * r0, 0, Math.sin(t) * r0, Math.cos(t) * R, 0, Math.sin(t) * R); }
    const pg = [], gs = plateStep(R, this.uniforms.uGrid.value);
    for (let x = Math.ceil(-R / gs) * gs; x <= R; x += gs) { const h = Math.sqrt(Math.max(0, 0.81 * R * R - x * x)); if (h > 0) pg.push(x, 0, -h, x, 0, h, -h, 0, x, h, 0, x); }
    this._line(this.plate, 'plate_ring', [...ring(R), ...ring(0.9 * R)], HOLO.sand, 0.5, { order: 0 });
    this._line(this.plate, 'plate_ticks', ticks, HOLO.sand, 0.45, { order: 0 });
    this._line(this.plate, 'plate_grid', pg, HOLO.sand, 0.07, { order: 0 });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 64), new THREE.MeshBasicMaterial({ color: HOLO.sand, transparent: true, opacity: 0.035, blending: THREE.AdditiveBlending, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2; disc.name = 'plate_disc'; disc.renderOrder = 0;
    this.plate.add(disc);

    // one closed rim at road level
    const rim = [];
    for (const [x, y] of m.loop) rim.push(wx(x - win.i0), lift, wz(y - win.j0));
    if (rim.length >= 9) this._line(this.lift, 'rim', rim, HOLO.light, 0.95, { loop: true });

    // EXPRO rings: the 25 and 50 mm levels inside the bowl, dashed, in the colour of the band they open
    this.rings = {};
    if (m.measured) {
      const zw = new Float32Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) zw[j * nx + i] = z0(i, j);
      for (const mm of BAND_EDGES_MM) {
        if (!(mm < m.maxShown)) continue;
        const loops = chainLoops(contourLevel(zw, nx, ny, mm)).filter((l) => l.pts.length >= 6);
        if (!loops.length) continue;
        const group = new THREE.Group();
        group.name = `ring_${mm}`;
        for (const l of loops) {
          const a = [];
          for (const [x, y] of (l.closed ? [...l.pts, l.pts[0]] : l.pts)) a.push(wx(x), -dy * mm + lift, wz(y));
          this._line(group, `ring_${mm}_line`, a, RING_COLOR[mm], 1, { dash: mm === 25 ? [size * 0.022, size * 0.011] : [size * 0.008, size * 0.008] });
        }
        this.follow.add(group);
        this.rings[mm] = group;
        // where the ring's value may be written: its four ends in plan; the page takes the first that covers no callout
        const ends = [(p, q) => q[0] > p[0], (p, q) => q[0] < p[0], (p, q) => q[1] > p[1], (p, q) => q[1] < p[1]];
        ends.forEach((further, k) => {
          const e = loops[0].pts.reduce((p, q) => (further(p, q) ? q : p));
          this.anchors[`ring${mm}${k ? `_${k}` : ''}`] = { parent: this.follow, p: new THREE.Vector3(wx(e[0]), -dy * mm, wz(e[1])) };
        });
      }
    }

    // dimension lines at road level and the leader to the deepest point: only where the callouts carry numbers
    this.dims = new THREE.Group(); this.dims.name = 'dims';
    this.lift.add(this.dims);
    const dir = new THREE.Vector3(Math.cos(ELEVATION) * Math.sin(AZIMUTH), Math.sin(ELEVATION), Math.cos(ELEVATION) * Math.cos(AZIMUTH));
    const di = m.deepest.i - win.i0, dj = m.deepest.j - win.j0, leaderTop = size * 0.17;
    if (o.dims && m.dims) {
      const d = m.dims, P = (a, b) => [wx(d.c[0] + d.u[0] * a + d.v[0] * b - win.i0), lift, wz(d.c[1] + d.u[1] * a + d.v[1] * b - win.j0)];
      const gap = 0.07 * Math.max(d.lengthCells, d.widthCells) + 2;
      // each line sits on the side of the outline that faces the viewer in the home view
      const sv = d.v[0] * dir.x + d.v[1] * dir.z >= 0 ? 1 : -1, su = d.u[0] * dir.x + d.u[1] * dir.z >= 0 ? 1 : -1;
      // a(g), b(g): the line's two ends, g = 1 on the line and 0.2 near the outline (the short extension lines)
      const one = (name, a, b, key) => {
        const p0 = a(1), p1 = b(1);
        this._line(this.dims, name, [...p0, ...p1, ...p0, ...a(0.2), ...p1, ...b(0.2)], HOLO.light, 0.8);
        this.anchors[key] = { parent: this.lift, p: new THREE.Vector3((p0[0] + p1[0]) / 2, lift, (p0[2] + p1[2]) / 2) };
      };
      const vEdge = sv > 0 ? d.lv[1] : d.lv[0], uEdge = su > 0 ? d.lu[1] : d.lu[0];
      one('dim_length', (g) => P(d.lu[0], vEdge + sv * gap * g), (g) => P(d.lu[1], vEdge + sv * gap * g), 'length');
      one('dim_width', (g) => P(uEdge + su * gap * g, d.lv[0]), (g) => P(uEdge + su * gap * g, d.lv[1]), 'width');
      const x = wx(di), z = wz(dj), y = -dy * m.maxShown, r = size * 0.012, mark = [];
      for (let k = 0; k < 16; k++) { const t0 = (k / 16) * Math.PI * 2, t1 = ((k + 1) / 16) * Math.PI * 2; mark.push(x + Math.cos(t0) * r, y + lift, z + Math.sin(t0) * r, x + Math.cos(t1) * r, y + lift, z + Math.sin(t1) * r); }
      this.leader = this._line(this.follow, 'depth_leader', [x, y, z, x, leaderTop, z, ...mark], HOLO.light, 0.9, { order: 3 });
      this.leader.material.depthTest = false;              // the leader is read through the bowl's wall
      this.anchors.depth = { parent: this.follow, p: new THREE.Vector3(x, leaderTop, z) };
    }

    // the section blade at A–A: a thin sheet of light across the hologram and the bright cut line on the surface
    this.blade = new THREE.Group(); this.blade.name = 'blade'; this.blade.visible = false;
    const bt = size * 0.16, bb = yBase * 0.55;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.Float32BufferAttribute([wx(0), bt, 0, wx(nx - 1), bt, 0, wx(nx - 1), bb, 0, wx(0), bb, 0], 3));
    bg.setIndex([0, 1, 2, 0, 2, 3]);
    const sheet = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: HOLO.light, transparent: true, opacity: 0.09, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    sheet.name = 'blade_sheet'; sheet.renderOrder = 4;
    this.blade.add(sheet);
    this._line(this.blade, 'blade_edge', [wx(0), bb, 0, wx(0), bt, 0, wx(0), bt, 0, wx(nx - 1), bt, 0, wx(nx - 1), bt, 0, wx(nx - 1), bb, 0], HOLO.light, 0.7, { order: 4 });
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nx * 3), 3));
    this.cutLine = new THREE.Line(cg, new THREE.LineBasicMaterial({ color: HOLO.light, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.cutLine.name = 'cut_line'; this.cutLine.renderOrder = 4; this.cutLine.frustumCulled = false;
    this.blade.add(this.cutLine);
    this.lift.add(this.blade);
    this.anchors.blade = { parent: this.blade, p: new THREE.Vector3(wx(nx - 1), bt, 0) };

    // the scan: a sheet of light for the build-in, a thin line for the idle scan (as in the original)
    const zs = Rs * 1.06, beamTop = size * 0.2;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([0, yBase, -zs, 0, yBase, zs, 0, beamTop, zs, 0, beamTop, -zs], 3));
    sg.setIndex([0, 1, 2, 0, 2, 3]);
    this.beam = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ color: HOLO.light, transparent: true, opacity: 0, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.beam.name = 'beam'; this.beam.renderOrder = 5; this.beam.visible = false;
    this._line(this.beam, 'beam_foot', [0, yBase, -zs, 0, yBase, zs, 0, 0, -zs, 0, 0, zs], HOLO.light, 0.9, { order: 5 });
    this.root.add(this.beam);
    this.scanLine = this._line(this.lift, 'scan_line', [0, lift, -Rs, 0, lift, Rs], HOLO.light, 0.22, { order: 3 });
    this.scanLine.visible = false;

    // camera: the original's three-quarter orbit, as close as keeps the plate, the leader and room for its label in frame
    const target = new THREE.Vector3(0, yBase * 0.4, 0);
    this.camera.near = size / 200; this.camera.far = size * 40;
    this._fitPoints = [...Array.from({ length: 24 }, (_, k) => [Math.cos((k / 24) * Math.PI * 2) * R, yBase, Math.sin((k / 24) * Math.PI * 2) * R]), [wx(di), leaderTop * 1.75, wz(dj)]];
    this.home = { dir, target };
    this._after = { v: o.after ? 1 : 0 };
    this.setCut(o.cutJ ?? m.deepest.j, false);
    this.resize();
    this.resetView(true);
    this.startBuild(o.animate !== false);
    return { vertices: nx * ny, triangles: idx.length / 3 };
  }

  // ---------------------------------------------------------------- camera
  resize() {
    const w = this.host.clientWidth || 300, h = this.host.clientHeight || 300, pr = this.renderer.getPixelRatio();
    if (this.arSession) return;
    this.renderer.setSize(w, h, false);
    this.bloom.setSize(Math.round(w * pr), Math.round(h * pr));
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.home) {
      this.home.dist = this._fitDistance();
      if (this.idle || !this._touched) this.resetView(this.idle);
    }
    this.requestRender();
  }

  /** The nearest distance along the home direction at which every fit point is inside the frame's safe area. */
  _fitDistance() {
    const { dir, target } = this.home, cam = this.camera.clone(), v = new THREE.Vector3();
    const base = this._R / Math.sin((FOV * Math.PI) / 360);
    for (let k = 0.5; k <= 3; k += 0.02) {
      cam.position.copy(target).addScaledVector(dir, base * k);
      cam.lookAt(target); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      if (this._fitPoints.every((p) => { v.set(p[0], p[1], p[2]).project(cam); return Math.abs(v.x) <= 0.93 && v.y >= -0.9 && v.y <= 0.84; })) return base * k;
    }
    return base * 3;
  }

  resetView(idle = true) {
    if (!this.home) return;
    this._touched = false;
    this.camera.position.copy(this.home.target).addScaledVector(this.home.dir, this.home.dist ?? this._fitDistance());
    this.controls.target.copy(this.home.target);
    this.controls.update();
    this.idle = idle && !RM.matches;
    this.requestRender();
  }

  viewState() {
    return [...this.camera.position.toArray(), ...this.controls.target.toArray()].map((v) => Math.round(v * 1e4) / 1e4);
  }

  // ---------------------------------------------------------------- motion
  /** The build-in: 1.5 s, or the finished picture at once (reduced motion, animate = false). */
  startBuild(animate = true) {
    this.built = false; this.buildMs = null;
    if (!animate || RM.matches) { this._applyBuild(buildPhase(Infinity)); this.built = true; this.buildMs = 0; this._build = null; } else { this._build = { t0: 0 }; this._applyBuild(buildPhase(0)); }
    this.perf.fps = null; this._meter = null;
    this.requestRender();
  }

  /** The build-in held still at `ms` (browser checks and stills). */
  holdBuild(ms) {
    this._build = null; this.idle = false;
    this._scan(0, false);
    this._applyBuild(buildPhase(ms));
    this.built = !!this.phase.done;
    this.requestRender();
  }

  _applyBuild(ph) {
    const x0 = -this.size / 2, span = this.size, bx = x0 - span * 0.04 + ph.beam * span * 1.08;
    const u = this.uniforms, after = this._after.v;
    u.uReveal.value = ph.done ? 1e9 : bx;
    u.uRise.value = ph.rise;
    this.lift.position.y = this._yBase * (1 - ph.rise);       // the surface lifts off the plate as it takes its shape
    this.follow.scale.y = Math.max(1e-4, ph.rise);
    this.beam.visible = !ph.done && ph.beam < 1;
    this.beam.position.x = bx;
    this.beam.material.opacity = 0.16 * (1 - ph.beam ** 6);
    for (const o of this.beam.children) o.material.opacity = o.userData.opacity * (1 - ph.beam ** 6);
    for (const mm of BAND_EDGES_MM) if (this.rings[mm]) for (const l of this.rings[mm].children) l.material.opacity = (mm === 25 ? ph.ring25 : ph.ring50) * (1 - after);
    for (const o of [...this.dims.children, this.leader].filter(Boolean)) o.material.opacity = o.userData.opacity * ph.callouts * (1 - after);
    const rim = this.lift.getObjectByName('rim');
    if (rim) rim.material.opacity = rim.userData.opacity * ph.beam;
    this.phase = ph;
  }

  /** «قبل / بعد»: morph between the damaged surface and the level patched one. */
  setAfter(after, animate = true) {
    const to = after ? 1 : 0;
    if (!this.uniforms) return;
    if (!animate || RM.matches || !this.built) { this._after.v = to; this._morph = null; this._applyAfter(); } else this._morph = { from: this._after.v, to, t0: 0 };
    this.requestRender();
  }

  _applyAfter() {
    this.uniforms.uAfter.value = this._after.v;
    if (this.phase) this._applyBuild(this.phase);
    this._cutLine();
  }

  /** The section blade on or off; it slides in from the plan's top edge to its place. */
  setBlade(on, animate = true) {
    if (!this.blade) return;
    this.bladeOn = !!on;
    this.blade.visible = this.bladeOn;
    if (this.bladeOn && animate && !RM.matches && this.built) this._slide = { t0: 0, from: 0, to: this.cutJ - this.win.j0 };
    else this._slide = null;
    this._cutLine();
    this.requestRender();
  }

  /** Move the blade to a display row j (kept inside the drawn window). */
  setCut(j, render = true) {
    this.cutJ = j;
    if (this.blade) { this._slide = null; this._cutLine(); if (render) this.requestRender(); }
  }

  _cutLine(fjOverride = null) {
    if (!this.cutLine) return;
    const { nx, ny } = this._n, fj = Math.max(0, Math.min(ny - 1, fjOverride ?? (this.cutJ - this.win.j0)));
    const j0 = Math.min(ny - 2, Math.floor(fj)), f = fj - j0, a = this._after.v, dst = this.cutLine.geometry.attributes.position;
    const zAt = (i, j) => this._z0(i, j) * (1 - a) + this._z1(i, j) * a;
    for (let i = 0; i < nx; i++) dst.setXYZ(i, this._wx(i), -this._dy * (zAt(i, j0) * (1 - f) + zAt(i, j0 + 1) * f) * this.uniforms.uRise.value + this._lift * 2, 0);
    dst.needsUpdate = true;
    this.blade.position.z = this._wz(fj);
  }

  _scan(phase, on) {
    if (!this.uniforms) return;
    const x = (phase - 0.5) * this.size;
    this.uniforms.uScanX.value = x; this.uniforms.uScanOn.value = on ? 1 : 0;
    this.scanLine.visible = on; this.scanLine.position.x = x;
    this.scanLine.scale.z = Math.sqrt(Math.max(0, 1 - (2 * x / this.size) ** 2));   // the chord of the road disc
  }

  // ---------------------------------------------------------------- frames
  requestRender() {
    // inside a frame nothing is scheduled: the frame itself decides whether another one follows
    if (this._raf || this._inTick || this.arSession) return;
    this._raf = requestAnimationFrame((t) => this._tick(t));
  }

  _tick(now) {
    this._raf = 0;
    if (!this.uniforms) return;
    this._inTick = true;
    const dt = this._last ? Math.min(64, now - this._last) : 0;
    let busy = false;
    if (this._build) {
      if (!this._build.t0) this._build.t0 = now;
      const ph = buildPhase(now - this._build.t0);
      this._applyBuild(ph);
      if (ph.done) { this.buildMs = Math.round(now - this._build.t0); this._build = null; this.built = true; this.onBuilt?.(); } else busy = true;
    }
    if (this._morph) {
      if (!this._morph.t0) this._morph.t0 = now;
      const t = Math.min(1, (now - this._morph.t0) / MORPH_MS), e = t * t * (3 - 2 * t);
      this._after.v = this._morph.from + (this._morph.to - this._morph.from) * e;
      this._applyAfter();
      if (t >= 1) this._morph = null; else busy = true;
    }
    if (this._slide) {
      if (!this._slide.t0) this._slide.t0 = now;
      const t = Math.min(1, (now - this._slide.t0) / BLADE_MS), e = 1 - (1 - t) ** 3;
      this._cutLine(this._slide.from + (this._slide.to - this._slide.from) * e);
      if (t >= 1) this._slide = null; else busy = true;
    }
    if (this.idle && this.built && !RM.matches) {
      this.camera.position.sub(this.controls.target).applyAxisAngle(UP, IDLE_RAD_PER_MS * dt).add(this.controls.target);
      if (!this._scan0) this._scan0 = now;
      this._scan(((now - this._scan0) % SCAN_PERIOD_MS) / SCAN_PERIOD_MS, true);
      busy = true;
    } else this._scan0 = 0;
    if (this.controls.update()) busy = true;                // damping still moving
    this.render();
    this._measure(now, busy);
    this._inTick = false;
    if (busy && this.onScreen && !document.hidden) { this._last = now; this._raf = requestAnimationFrame((t) => this._tick(t)); } else this._last = 0;
  }

  /** Frame rate over 1.5 s of the idle loop, after the build-in; low rates step the quality down once or twice. */
  _measure(now, busy) {
    if (!busy || !this.built || !this.idle) { this._meter = null; return; }
    if (this.perf.fps != null && !this._remeasure) return;
    if (!this._meter) { this._meter = { t0: now + 250, n: 0, first: 0 }; return; }
    if (now < this._meter.t0) return;
    if (!this._meter.first) { this._meter.first = now; return; }
    this._meter.n++;
    if (now - this._meter.first < 1500) return;
    const fps = Math.round((this._meter.n * 1000) / (now - this._meter.first) * 10) / 10;
    this.perf.fps = fps; this._meter = null; this._remeasure = false;
    this.perf.steps.push({ fps, bloom: this.quality.bloom, pixelRatio: this.quality.pixelRatio });
    const q = this.lockQuality ? null : stepDown(this.quality, fps);
    if (q && this.perf.steps.length < 3) { this.setQuality(q); this._remeasure = true; }
    this.onPerf?.(this.perf);
  }

  setQuality(q) {
    const pr = q.pixelRatio !== this.quality.pixelRatio;
    this.quality = { ...q };
    if (pr) { this.renderer.setPixelRatio(q.pixelRatio); this.resize(); }
    this.requestRender();
  }

  render() {
    this.frames++;
    const r = this.renderer;
    r.setRenderTarget(null);
    r.setClearColor(HOLO_BG, 1);
    r.render(this.scene, this.camera);
    if (this.quality.bloom) { this.bloom.render(r, this.scene, this.camera); r.setRenderTarget(null); r.setClearColor(HOLO_BG, 1); }
    this.onFrame?.(this.screenAnchors());
  }

  /** Where each callout anchor is on screen now: { name: { x, y, shown } } in CSS pixels of the host. */
  screenAnchors() {
    const w = this.host.clientWidth || 300, h = this.host.clientHeight || 300, v = new THREE.Vector3(), out = {};
    for (const [name, a] of Object.entries(this.anchors)) {
      a.parent.updateWorldMatrix(true, false);
      v.copy(a.p).applyMatrix4(a.parent.matrixWorld).project(this.camera);
      out[name] = { x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h, shown: v.z < 1 && Math.abs(v.x) <= 1.05 && Math.abs(v.y) <= 1.05 };
    }
    return out;
  }

  snapshot() { this.render(); return this.renderer.domElement; }

  /** State for the browser checks. */
  stats() {
    const names = [];
    this.root.traverse((o) => { if (o.name) names.push(o.name); });
    return {
      built: this.built, buildMs: this.buildMs, frames: this.frames, looping: !!this._raf, idle: this.idle, bladeOn: !!this.bladeOn,
      after: this._after?.v ?? 0, bloom: this.quality.bloom, pixelRatio: this.quality.pixelRatio, fps: this.perf.fps, steps: this.perf.steps,
      names, exag: this.exag, triangles: this.surface ? this.surface.geometry.index.count / 3 : 0, ar: !!this.arSession,
    };
  }

  // ---------------------------------------------------------------- AR (WebXR, Android Chrome): real size on the floor
  static async arSupported() {
    try { return !!(navigator.xr && await navigator.xr.isSessionSupported('immersive-ar')); } catch { return false; }
  }

  /**
   * Starts an AR session: a reticle follows the floor, a tap places the hologram there at real size (1 unit = 1 cm
   * of the measured surface, no vertical exaggeration, no plate, no bloom). Throws when the session cannot start.
   * Not yet run on a real device (the demo is served on localhost; WebXR needs HTTPS on the phone).
   */
  async startAR(model, overlay, onEnd) {
    if (!this.unitM) throw new Error('AR needs a measured surface');
    const session = await navigator.xr.requestSession('immersive-ar', { requiredFeatures: ['hit-test'], optionalFeatures: ['dom-overlay'], ...(overlay ? { domOverlay: { root: overlay } } : {}) });
    const r = this.renderer, after = this._after.v > 0.5, cutJ = this.cutJ, dims = this._dimsWanted, view = { p: this.camera.position.clone(), t: this.controls.target.clone() };
    cancelAnimationFrame(this._raf); this._raf = 0;
    this.arSession = session;                              // from here on the XR loop draws, not ours
    this.show(model, { after, cutJ, exag: 1, animate: false, dims: false });
    this.idle = false;
    r.xr.enabled = true; r.xr.setReferenceSpaceType('local');
    await r.xr.setSession(session);
    const viewer = await session.requestReferenceSpace('viewer'), hits = await session.requestHitTestSource({ space: viewer });
    this.plate.visible = false; this.uniforms.uOpacity.value = 0.85;
    this.root.scale.setScalar(this.unitM); this.root.visible = false;
    const reticle = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.07, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: HOLO.light }));
    reticle.matrixAutoUpdate = false; reticle.visible = false;
    this.scene.add(reticle);
    r.setClearColor(0x000000, 0);
    session.addEventListener('select', () => { if (reticle.visible) { this.root.position.setFromMatrixPosition(reticle.matrix); this.root.visible = true; } });
    session.addEventListener('end', () => {
      hits.cancel?.(); r.setAnimationLoop(null); r.xr.enabled = false;
      this.scene.remove(reticle); reticle.geometry.dispose(); reticle.material.dispose();
      this.arSession = null;
      this.root.scale.setScalar(1); this.root.position.set(0, 0, 0); this.root.visible = true;
      r.setClearColor(HOLO_BG, 1);
      this.show(model, { after, cutJ, animate: false, dims });
      this.camera.position.copy(view.p); this.controls.target.copy(view.t); this.controls.update();
      this.resize();
      onEnd?.();
    });
    r.setAnimationLoop((t, frame) => {
      if (frame) {
        const res = frame.getHitTestResults(hits), pose = res.length ? res[0].getPose(r.xr.getReferenceSpace()) : null;
        reticle.visible = !!pose;
        if (pose) reticle.matrix.fromArray(pose.transform.matrix);
      }
      r.render(this.scene, this.camera);
    });
  }

  clear() {
    for (const o of [...this.root.children]) {
      this.root.remove(o);
      o.traverse((n) => { n.geometry?.dispose(); n.material?.dispose?.(); });
    }
    this.anchors = {}; this.rings = {}; this.uniforms = null; this.surface = null; this.blade = null; this.cutLine = null; this.leader = null;
    this._build = null; this._morph = null; this._slide = null; this.phase = null;
  }
}

/** The plate's grid step: the surface's own, doubled until the plate carries at most about 12 lines. */
function plateStep(R, step) {
  let s = step;
  while ((2 * R) / s > 12) s *= 2;
  return s;
}
