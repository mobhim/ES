// Interactive 3D model of one pothole (Three.js). Three views:
//   holo  (default) glowing point cloud, wireframe, 1 cm contours, scan line;
//   depth surface coloured beige to red, rim as red points, cross-section line;
//   photo the same surface with the photo as texture.
// The hologram falls back to the plain mesh when the device renders under 30 fps, and holds
// still under prefers-reduced-motion. PLY and GLB export the measured surface only.
import * as THREE from 'three';
import { OrbitControls } from '../vendor/three/OrbitControls.js';
import { GLTFExporter } from '../vendor/three/GLTFExporter.js';
import { CONFIG } from './config.js';
import { buildHologram, HOLO_BG } from './hologram.js';

const C = {
  bg: 0x2a1f17, beige: new THREE.Color(0xdfc7a2), red: new THREE.Color(0xe5484d),
  sand: 0xf1e8d7, rim: 0xe5484d,
};
const RM = matchMedia('(prefers-reduced-motion: reduce)');
// Test hook: ?holo=force keeps the hologram even on slow renderers (headless checks).
const FORCE_HOLO = new URLSearchParams(location.search).get('holo') === 'force';
const SCAN_PERIOD_MS = 4200;

export class PotholeViewer {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setClearColor(HOLO_BG, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.setAttribute('aria-label', 'عرض ثلاثي الأبعاد للحفرة: شكل توضيحي من الصورة وليس قياسًا، والقياس من مسح ثلاثي الأبعاد فقط. اسحب للتدوير وقرّب بإصبعين.');
    this.renderer.domElement.setAttribute('role', 'img');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 5000);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.addEventListener('change', () => this.requestRender());
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x2a1f17, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-0.6, 1, 0.4);
    this.scene.add(sun);
    this.meshGroup = new THREE.Group();
    this.scene.add(this.meshGroup);
    this.holo = null;
    this.mode = 'holo';
    this.onFallback = null;
    this._frame = 0;
    this._loop = 0;
    this.visible = true;
    this._ro = new ResizeObserver(() => this.resize());
    this._ro.observe(host);
    this._io = new IntersectionObserver((es) => { this.visible = es.some((e) => e.isIntersecting); this._syncLoop(); });
    this._io.observe(host);
    document.addEventListener('visibilitychange', () => this._syncLoop());
    RM.addEventListener?.('change', () => { this._syncLoop(); this.requestRender(); });
    this.resize();
  }

  resize() {
    const w = this.host.clientWidth || 300, h = this.host.clientHeight || 300;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.holo?.setPixelScale(this._pixelScale());
    this.requestRender();
  }

  _pixelScale() {
    return this.renderer.domElement.height / 2 / Math.tan((this.camera.fov * Math.PI) / 360);
  }

  requestRender() {
    if (this._frame || this._loop) return;
    this._frame = requestAnimationFrame(() => {
      this._frame = 0;
      if (this.controls.update()) this.requestRender();
      this.renderer.render(this.scene, this.camera);
    });
  }

  /** Continuous loop only for the animated hologram, only while on screen. */
  _syncLoop() {
    const run = this.mode === 'holo' && this.holo && !RM.matches && this.visible && !document.hidden;
    if (run && !this._loop) {
      const t0 = performance.now();
      let frames = 0;
      const tick = (now) => {
        this._loop = requestAnimationFrame(tick);
        this.controls.update();
        this.holo.setScan(((now - t0) % SCAN_PERIOD_MS) / SCAN_PERIOD_MS, true);
        this.renderer.render(this.scene, this.camera);
        // Frame-rate check once per show: 0.5 s warm-up, then 2 s window.
        if (this._fpsCheck) {
          const dt = now - t0;
          if (dt > 500) frames++;
          if (dt > 2500) {
            const fps = frames / 2;
            this._fpsCheck = false;
            this.lastFps = fps;
            if (fps < 30 && !FORCE_HOLO) { this.setMode('depth'); this.onFallback?.(fps); }
          }
        }
      };
      this._loop = requestAnimationFrame(tick);
    } else if (!run && this._loop) {
      cancelAnimationFrame(this._loop);
      this._loop = 0;
      if (this.holo) this.holo.setScan(0, false);
      this.requestRender();
    }
  }

  /**
   * @param {object} r result of measurePothole
   * @param {HTMLCanvasElement} photo working canvas
   */
  show(r, photo) {
    const t0 = performance.now();
    this.clear();
    this.lastResult = r;
    const { region, mask } = r;
    // Real units only when depth was measurable; a weak signal is shown as relative shape.
    const hasScale = !!r.depthCm && Number.isFinite(r.measurements.max_depth_cm) && r.measurements.max_depth_cm > 0;
    // Horizontal unit: cm when scaled; otherwise pixels shown at an arbitrary scale.
    const unit = hasScale ? r.cmPerPx : 1;
    // Display only: a light box blur removes per-pixel model noise. Measurements are not affected.
    const values = boxBlur(hasScale ? r.depthCm : r.rel, region.w, region.h, 2);
    // A weak signal is drawn nearly flat, so noise is not mistaken for shape.
    const noiseFloor = (r.weakSignal ? 15 : 3) * (r.noise || 1e-6);
    const maxDepth = Math.max(hasScale ? 1e-6 : noiseFloor, hasScale ? r.measurements.max_depth_cm : percentile95(values, mask));
    // Without a scale, depth is shown relative: the deepest point at 15 % of the region size.
    const vscale = (hasScale ? 1 : (0.15 * Math.max(region.w, region.h)) / maxDepth) * CONFIG.VERTICAL_EXAGGERATION;
    const step = Math.max(1, Math.ceil(Math.max(region.w, region.h) / 150));
    const nx = Math.floor((region.w - 1) / step) + 1, ny = Math.floor((region.h - 1) / step) + 1;
    const pos = new Float32Array(nx * ny * 3), col = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
    const cx = region.w / 2, cy = region.h / 2, tmp = new THREE.Color();
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = Math.min(region.w - 1, i * step), y = Math.min(region.h - 1, j * step), k = j * nx + i;
      const d = values[y * region.w + x];
      const dShown = Math.max(-0.15 * maxDepth, Math.min(1.3 * maxDepth, d));
      pos[k * 3] = (x - cx) * unit;
      pos[k * 3 + 1] = -dShown * vscale;
      pos[k * 3 + 2] = (y - cy) * unit;
      tmp.copy(C.beige).lerp(C.red, Math.max(0, Math.min(1, d / maxDepth)));
      col[k * 3] = tmp.r; col[k * 3 + 1] = tmp.g; col[k * 3 + 2] = tmp.b;
      uv[k * 2] = x / (region.w - 1); uv[k * 2 + 1] = 1 - y / (region.h - 1);
    }
    const idx = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const tex = document.createElement('canvas');
    tex.width = region.w; tex.height = region.h;
    tex.getContext('2d').drawImage(photo, region.x, region.y, region.w, region.h, 0, 0, region.w, region.h);
    this.texture = new THREE.CanvasTexture(tex);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.matDepth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    this.matPhoto = new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.95, metalness: 0, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, this.mode === 'photo' ? this.matPhoto : this.matDepth);
    this.mesh.name = 'pothole_surface';
    this.meshGroup.add(this.mesh);

    // Rim as points, lifted slightly so they sit on the surface.
    const rimPos = new Float32Array(r.rim.length * 3);
    r.rim.forEach(([x, y], k) => {
      const d = values[y * region.w + x];
      rimPos[k * 3] = (x - cx) * unit; rimPos[k * 3 + 1] = -d * vscale + 0.02 * maxDepth * vscale; rimPos[k * 3 + 2] = (y - cy) * unit;
    });
    const rimGeo = new THREE.BufferGeometry();
    rimGeo.setAttribute('position', new THREE.BufferAttribute(rimPos, 3));
    // A weak signal has no detected rim, only the marked area: drawn in neutral stone, not red.
    const rim = new THREE.Points(rimGeo, new THREE.PointsMaterial({ color: r.weakSignal ? 0xb8afa3 : C.rim, size: r.weakSignal ? 3 : 5, sizeAttenuation: false }));
    rim.name = 'rim';
    this.meshGroup.add(rim);

    // Cross-section along the long axis through the deepest point.
    const [ax, ay] = r.axis;
    const sec = [];
    for (const p of r.profile) {
      const x = r.deepest.x + ax * p.t, y = r.deepest.y + ay * p.t;
      const v = hasScale ? p.v : p.rel;
      sec.push(new THREE.Vector3((x - cx) * unit, -Math.max(-0.15 * maxDepth, Math.min(1.3 * maxDepth, v)) * vscale + 0.01 * maxDepth * vscale, (y - cy) * unit));
    }
    if (sec.length > 1) {
      const section = new THREE.Line(new THREE.BufferGeometry().setFromPoints(sec), new THREE.LineBasicMaterial({ color: C.sand }));
      section.name = 'cross_section';
      this.meshGroup.add(section);
    }

    // Hologram over the same data.
    const t1 = performance.now();
    const contours = hasScale && !r.weakSignal;
    this.holo = buildHologram({ values, region, unit, vscale, maxDepth, contours, photoRegion: tex, rim: r.rim, weak: r.weakSignal });
    this.holo.setPixelScale(this._pixelScale());
    this.scene.add(this.holo.group);
    const t2 = performance.now();

    const size = Math.max(region.w, region.h) * unit;
    this.camera.near = size / 500; this.camera.far = size * 20; this.camera.updateProjectionMatrix();
    this.home = { pos: new THREE.Vector3(size * 0.15, size * 0.75, size * 0.85), target: new THREE.Vector3(0, -0.3 * maxDepth * vscale, 0) };
    this._fpsCheck = true;
    this.setMode(this.mode === 'holo' || !this._userChoseMesh ? 'holo' : this.mode);
    this.resetView();
    // First frame, synchronously, so its cost (shader compile, upload) is measured here.
    this.renderer.render(this.scene, this.camera);
    const t3 = performance.now();
    this.timings = { mesh_build: t1 - t0, hologram_build: t2 - t1, first_render: t3 - t2 };
    this.legend = { maxDepth, hasScale, exaggeration: CONFIG.VERTICAL_EXAGGERATION, contours, points: this.holo.points };
    return this.legend;
  }

  /**
   * Rebuild with another photo (the blurred copy, before any export), keeping the user's view.
   * The texture and the hologram's photo colours both come from it.
   */
  setPhoto(photo) {
    if (!this.lastResult || !photo) return;
    const pos = this.camera.position.clone(), target = this.controls.target.clone(), mode = this.mode;
    this.show(this.lastResult, photo);
    this.setMode(mode);
    this.camera.position.copy(pos);
    this.controls.target.copy(target);
    this.controls.update();
    this.requestRender();
  }

  resetView() {
    if (!this.home) return;
    this.camera.position.copy(this.home.pos);
    this.controls.target.copy(this.home.target);
    this.controls.update();
    this.requestRender();
  }

  /** @param {'holo'|'depth'|'photo'} mode */
  setMode(mode, { user = false } = {}) {
    this.mode = mode;
    if (user) { this._userChoseMesh = mode !== 'holo'; this._fpsCheck = false; }
    const holo = mode === 'holo';
    this.meshGroup.visible = !holo;
    if (this.holo) this.holo.group.visible = holo;
    if (this.mesh) this.mesh.material = mode === 'photo' ? this.matPhoto : this.matDepth;
    this.renderer.setClearColor(holo ? HOLO_BG : C.bg, 1);
    if (holo && RM.matches) this.holo?.setScan(0, false);
    this._syncLoop();
    this.requestRender();
  }

  snapshot() {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement;
  }

  /** ASCII PLY of the surface: vertices with depth colours, triangle faces. Units as shown (cm when scaled). */
  toPLY() {
    if (!this.mesh) return null;
    const g = this.mesh.geometry, p = g.attributes.position.array, c = g.attributes.color.array, ix = g.index.array;
    const n = p.length / 3, f = ix.length / 3, v = CONFIG.VERTICAL_EXAGGERATION;
    const lines = ['ply', 'format ascii 1.0', 'comment Rased fast mode (estimated, «تقديري»); y is height, divided back by the display exaggeration',
      `element vertex ${n}`, 'property float x', 'property float y', 'property float z',
      'property uchar red', 'property uchar green', 'property uchar blue', `element face ${f}`, 'property list uchar int vertex_indices', 'end_header'];
    for (let i = 0; i < n; i++) {
      lines.push(`${p[i * 3].toFixed(3)} ${(p[i * 3 + 1] / v).toFixed(3)} ${p[i * 3 + 2].toFixed(3)} ${Math.round(c[i * 3] * 255)} ${Math.round(c[i * 3 + 1] * 255)} ${Math.round(c[i * 3 + 2] * 255)}`);
    }
    for (let i = 0; i < f; i++) lines.push(`3 ${ix[i * 3]} ${ix[i * 3 + 1]} ${ix[i * 3 + 2]}`);
    return new Blob([lines.join('\n') + '\n'], { type: 'application/octet-stream' });
  }

  /** GLB of the measured surface, rim and cross-section (not the hologram effects). */
  async toGLB() {
    if (!this.mesh) return null;
    const exporter = new GLTFExporter();
    const buf = await exporter.parseAsync(this.meshGroup, { binary: true, onlyVisible: false });
    return new Blob([buf], { type: 'model/gltf-binary' });
  }

  clear() {
    for (const o of [...this.meshGroup.children]) {
      this.meshGroup.remove(o);
      o.geometry?.dispose();
      o.material?.dispose?.();
    }
    this.matDepth?.dispose(); this.matPhoto?.dispose();
    this.texture?.dispose();
    if (this.holo) { this.scene.remove(this.holo.group); this.holo.dispose(); this.holo = null; }
    this.mesh = null;
    this._syncLoop();
    this.requestRender();
  }
}

function boxBlur(src, w, h, rad) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -rad; k <= rad; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += src[y * w + xx]; n++; } }
    tmp[y * w + x] = s / n;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let k = -rad; k <= rad; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; n++; } }
    out[y * w + x] = s / n;
  }
  return out;
}

function percentile95(values, mask) {
  const a = [];
  for (let i = 0; i < values.length; i++) if (mask[i]) a.push(values[i]);
  a.sort((x, y) => x - y);
  return a.length ? a[Math.round(0.95 * (a.length - 1))] : 1;
}
