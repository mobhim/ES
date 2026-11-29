// "Hologram" view of one pothole: a glowing point cloud with a soft halo (a cheap bloom that
// needs no post-processing), a thin wireframe, 1 cm iso-depth contours, the rim, and a slow
// scan line. SAHOOD sand, gold and amber on a deep brown, not sci-fi blue.
// Edges and cracks are emphasised from two sources: the depth gradient and dark, sharp
// detail in the photo itself, so cracks show even where the depth signal is weak.
import * as THREE from 'three';
import { contourLevel } from './contours.js';

export const HOLO_BG = 0x15100c;

const VERT = /* glsl */`
attribute float aDepth;
attribute float aEdge;
uniform float uScale, uSize, uScanX, uScanW, uScanOn, uHalo;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float ds = (position.x - uScanX) / uScanW;
  float scan = uScanOn * exp(-ds * ds);
  vec3 sand = vec3(0.875, 0.780, 0.635);
  vec3 gold = vec3(0.910, 0.725, 0.192);
  vec3 amber = vec3(0.941, 0.541, 0.235);
  vec3 light = vec3(0.945, 0.910, 0.843);
  vec3 c = aDepth < 0.5 ? mix(sand * 0.55, gold, aDepth * 2.0) : mix(gold, amber, aDepth * 2.0 - 1.0);
  c = mix(c, light, aEdge * 0.55);
  vColor = c * (1.0 + 1.2 * scan);
  float a = 0.2 + 0.3 * aDepth + 0.45 * aEdge + 0.4 * scan;
  vAlpha = uHalo > 0.5 ? a * 0.07 : min(1.0, a);
  float s = uSize * (1.0 + 0.6 * aEdge) * (uHalo > 0.5 ? 2.6 : 1.0);
  gl_PointSize = clamp(s * uScale / -mv.z, 1.0, 48.0);
}`;

const FRAG = /* glsl */`
uniform float uHalo;
varying vec3 vColor;
varying float vAlpha;
void main() {
  float r = length(gl_PointCoord - 0.5) * 2.0;
  if (r > 1.0) discard;
  float f = uHalo > 0.5 ? (1.0 - r) * (1.0 - r) : 1.0 - smoothstep(0.5, 1.0, r);
  gl_FragColor = vec4(vColor, vAlpha * f);
}`;

/** Point budget for the device: mid-range phones get fewer points. */
export function pointBudget() {
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  const coarse = matchMedia('(pointer: coarse)').matches;
  return coarse || mem <= 4 || cores <= 4 ? 22000 : 50000;
}

function percentile(arr, p) {
  const a = Float32Array.from(arr).sort();
  return a.length ? a[Math.min(a.length - 1, Math.round(p * (a.length - 1)))] : 0;
}

/** Crack and edge response from the photo: dark thin detail plus Sobel edges, max-pooled per cell. */
function photoEdges(photoRegion, w, h, step, nx, ny) {
  const d = photoRegion.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data;
  const L = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) L[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  // Local mean (box radius 4) for a high-pass "darker than surroundings" response.
  const r = 4, tmp = new Float32Array(w * h), M = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0, n = 0; for (let x = -r; x < w + r; x++) {
    const add = x + r, sub = x - r - 1;
    if (add >= 0 && add < w) { s += L[y * w + add]; n++; }
    if (sub >= 0 && sub < w) { s -= L[y * w + sub]; n--; }
    if (x >= 0 && x < w) tmp[y * w + x] = s / n;
  } }
  for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let y = -r; y < h + r; y++) {
    const add = y + r, sub = y - r - 1;
    if (add >= 0 && add < h) { s += tmp[add * w + x]; n++; }
    if (sub >= 0 && sub < h) { s -= tmp[sub * w + x]; n--; }
    if (y >= 0 && y < h) M[y * w + x] = s / n;
  } }
  const resp = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let best = 0;
    const x0 = Math.min(w - 2, i * step), y0 = Math.min(h - 2, j * step);
    for (let y = Math.max(1, y0); y < Math.min(h - 1, y0 + step); y++) for (let x = Math.max(1, x0); x < Math.min(w - 1, x0 + step); x++) {
      const k = y * w + x;
      const gx = L[k + 1] - L[k - 1], gy = L[k + w] - L[k - w];
      const v = Math.max(M[k] - L[k], 0.35 * Math.hypot(gx, gy));
      if (v > best) best = v;
    }
    resp[j * nx + i] = best;
  }
  const p = percentile(resp, 0.97) || 1;
  return resp.map((v) => Math.max(0, Math.min(1, (v / p - 0.5) / 0.5)));
}

/**
 * Build the hologram group.
 * @param {object} o
 * @param {Float32Array} o.values display depth over the region (cm when scaled, else relative)
 * @param {{w:number,h:number}} o.region
 * @param {number} o.unit world units per pixel
 * @param {number} o.vscale vertical scale (includes exaggeration)
 * @param {number} o.maxDepth
 * @param {boolean} o.contours draw 1 cm contours (only with a real scale and a clear signal)
 * @param {HTMLCanvasElement} o.photoRegion the photo cropped to the region
 * @param {number[][]} o.rim rim points in region pixels
 * @param {boolean} o.weak weak depth signal
 */
export function buildHologram(o) {
  const { values, region, unit, vscale, maxDepth } = o;
  const group = new THREE.Group();
  group.name = 'hologram';
  const step = Math.max(1, Math.ceil(Math.sqrt((region.w * region.h) / pointBudget())));
  const nx = Math.floor((region.w - 1) / step) + 1, ny = Math.floor((region.h - 1) / step) + 1;
  const cx = region.w / 2, cy = region.h / 2;
  const clampD = (d) => Math.max(-0.15 * maxDepth, Math.min(1.3 * maxDepth, d));
  const grid = new Float32Array(nx * ny);
  const pos = new Float32Array(nx * ny * 3), aDepth = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = Math.min(region.w - 1, i * step), y = Math.min(region.h - 1, j * step), k = j * nx + i;
    const d = values[y * region.w + x];
    grid[k] = d;
    pos[k * 3] = (x - cx) * unit; pos[k * 3 + 1] = -clampD(d) * vscale; pos[k * 3 + 2] = (y - cy) * unit;
    aDepth[k] = o.weak ? 0.15 : Math.max(0, Math.min(1, d / maxDepth));
  }

  // Edge emphasis: depth gradient (skipped for a weak signal) and photo cracks.
  const gD = new Float32Array(nx * ny);
  if (!o.weak) {
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      gD[k] = Math.hypot(grid[k + 1] - grid[k - 1], grid[k + nx] - grid[k - nx]);
    }
    // Only the steepest breaks (rim walls, edges) light up, not every slope of the bowl.
    const p = percentile(gD, 0.97) || 1;
    for (let k = 0; k < gD.length; k++) gD[k] = Math.max(0, Math.min(1, (gD[k] / p - 0.6) / 0.4));
  }
  const gP = photoEdges(o.photoRegion, region.w, region.h, step, nx, ny);
  const aEdge = new Float32Array(nx * ny);
  for (let k = 0; k < aEdge.length; k++) aEdge[k] = Math.max(0.6 * gD[k], 0.7 * gP[k]);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aDepth', new THREE.BufferAttribute(aDepth, 1));
  geo.setAttribute('aEdge', new THREE.BufferAttribute(aEdge, 1));
  const xmin = -cx * unit, xmax = cx * unit;
  const uniforms = {
    uScale: { value: 400 }, uSize: { value: step * unit * 0.6 },
    uScanX: { value: xmin }, uScanW: { value: (xmax - xmin) * 0.025 }, uScanOn: { value: 0 }, uHalo: { value: 0 },
  };
  const mat = (halo) => new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.AdditiveBlending, uniforms: { ...uniforms, uHalo: { value: halo ? 1 : 0 } },
  });
  const halo = new THREE.Points(geo, mat(true));
  const core = new THREE.Points(geo, mat(false));
  halo.name = 'holo_halo'; core.name = 'holo_points';
  group.add(halo, core);

  // Thin wireframe on a coarser grid.
  const kw = Math.max(2, Math.round(Math.max(nx, ny) / 36));
  const wire = [];
  const P = (i, j) => { const k = j * nx + i; return [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]]; };
  for (let j = 0; j < ny; j += kw) for (let i = 0; i + 1 < nx; i++) wire.push(...P(i, j), ...P(i + 1, j));
  for (let i = 0; i < nx; i += kw) for (let j = 0; j + 1 < ny; j++) wire.push(...P(i, j), ...P(i, j + 1));
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  const lineMat = (color, opacity) => new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false });
  const wireLines = new THREE.LineSegments(wireGeo, lineMat(0xe8b931, 0.12));
  wireLines.name = 'holo_wire';
  group.add(wireLines);

  // 1 cm iso-depth contours; every 5 cm brighter.
  let contourCount = 0;
  if (o.contours) {
    const minor = [], major = [];
    const top = Math.min(40, Math.floor(maxDepth));
    for (let L = 1; L <= top; L++) {
      const s = contourLevel(grid, nx, ny, L);
      const y = -L * vscale;
      const dst = L % 5 === 0 ? major : minor;
      for (let k = 0; k < s.length; k += 2) dst.push((s[k] * step - cx) * unit, y, (s[k + 1] * step - cy) * unit);
      if (s.length) contourCount++;
    }
    for (const [arr, color, op, name] of [[minor, 0xe8b931, 0.6, 'holo_contours'], [major, 0xf1e8d7, 0.9, 'holo_contours_5cm']]) {
      if (!arr.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
      const l = new THREE.LineSegments(g, lineMat(color, op)); l.name = name; group.add(l);
    }
  }

  // Rim.
  const rimPos = new Float32Array(o.rim.length * 3);
  o.rim.forEach(([x, y], k) => {
    rimPos[k * 3] = (x - cx) * unit; rimPos[k * 3 + 1] = -clampD(values[y * region.w + x]) * vscale; rimPos[k * 3 + 2] = (y - cy) * unit;
  });
  const rimGeo = new THREE.BufferGeometry();
  rimGeo.setAttribute('position', new THREE.BufferAttribute(rimPos, 3));
  const rim = new THREE.Points(rimGeo, new THREE.PointsMaterial({
    color: o.weak ? 0xb8afa3 : 0xf08a3c, size: o.weak ? 2 : 4, sizeAttenuation: false, transparent: true,
    opacity: o.weak ? 0.5 : 1, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  }));
  rim.name = 'holo_rim';
  group.add(rim);

  // Scan line across the region.
  const zr = cy * unit;
  const scanGeo = new THREE.BufferGeometry();
  scanGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -zr, 0, 0, zr], 3));
  const scanLine = new THREE.LineSegments(scanGeo, lineMat(0xf1e8d7, 0.5));
  scanLine.name = 'holo_scanline';
  scanLine.visible = false;
  group.add(scanLine);

  return {
    group, points: nx * ny, contourLevels: contourCount,
    setPixelScale(s) { core.material.uniforms.uScale.value = s; halo.material.uniforms.uScale.value = s; },
    /** phase in [0, 1); on = false hides the scan entirely (reduced motion). */
    setScan(phase, on) {
      const x = xmin + phase * (xmax - xmin);
      for (const m of [core.material, halo.material]) { m.uniforms.uScanX.value = x; m.uniforms.uScanOn.value = on ? 1 : 0; }
      scanLine.visible = on; scanLine.position.x = x;
    },
    dispose() {
      group.traverse((n) => { n.geometry?.dispose(); n.material?.dispose?.(); });
    },
  };
}
