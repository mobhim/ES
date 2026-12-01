// Engineering tier: depth, area and volume of a pothole from a 3D scan (Scaniverse PLY / OBJ export, metres), on the device.
// The math was fixed before validation and is checked on RSRD LiDAR patches (ES-rased scripts/bench/rsrd_validate.mjs,
// docs/bench/rsrd.json); nothing is fitted on that dataset. Pure functions: the page and the tests call the same code.
//   plane     least squares on every point, refitted 6 times without points beyond 2.5 robust SD (the pothole drops out);
//             normal turned «up» (gravity +Y in Scaniverse/ARKit exports) or toward the sensor (point clouds in sensor frame);
//   pothole   points deeper than max(10 mm, 3 SD of the road) below the plane, gridded on the plane at 1.5 x the point
//             spacing; the largest 8-connected group of cells; nothing smaller than 100 cm² counts;
//   numbers   max depth = 99th percentile of its points' depths, ± 2 road SD; area = cells; volume = sum of each cell's
//             mean depth x cell area; length and width along the footprint's principal axes.

export const SCAN_RULES = { trims: 6, k_mad: 2.5, min_tau_m: 0.010, k_tau: 3, cell_factor: 1.5, min_cell_m: 0.005, min_area_m2: 0.01, p_max: 0.99 };

/** Parse a PLY (ascii or binary_little_endian / big_endian) or OBJ file into a flat Float64Array [x0,y0,z0,x1,...] (vertices only). */
export function parseScan(buf, name = '') {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (/\.obj$/i.test(name) || (!head.startsWith('ply') && /^\s*v\s/m.test(head))) return parseObj(new TextDecoder().decode(bytes));
  if (!head.startsWith('ply')) throw new Error('not_ply_or_obj');
  return parsePly(bytes);
}

function parseObj(text) {
  const out = [];
  for (const line of text.split('\n')) {
    if (line.charCodeAt(0) !== 118 || line.charCodeAt(1) !== 32) continue;   // «v »
    const v = line.trim().split(/\s+/);
    const x = +v[1], y = +v[2], z = +v[3];
    if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) out.push(x, y, z);
  }
  if (out.length < 30) throw new Error('too_few_points');
  return Float64Array.from(out);
}

const PLY_TYPES = { char: 1, int8: 1, uchar: 1, uint8: 1, short: 2, int16: 2, ushort: 2, uint16: 2, int: 4, int32: 4, uint: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
function parsePly(bytes) {
  let end = -1;
  for (let i = 0; i < Math.min(bytes.length, 65536) - 10; i++) {
    if (bytes[i] === 101 && new TextDecoder().decode(bytes.subarray(i, i + 10)) === 'end_header') { end = i + 10; break; }
  }
  if (end < 0) throw new Error('bad_ply_header');
  while (bytes[end] === 13 || bytes[end] === 10) end++;
  const lines = new TextDecoder().decode(bytes.subarray(0, end)).split(/\r?\n/);
  const fmt = (lines.find((l) => l.startsWith('format')) || '').split(/\s+/)[1];
  const elems = []; let cur = null;
  for (const l of lines) {
    const t = l.trim().split(/\s+/);
    if (t[0] === 'element') { cur = { name: t[1], n: +t[2], props: [] }; elems.push(cur); }
    else if (t[0] === 'property' && cur) cur.props.push(t[1] === 'list' ? { list: true, ct: t[2], it: t[3], name: t[4] } : { type: t[2] === undefined ? t[1] : t[1], name: t[2] });
  }
  const vert = elems.find((e) => e.name === 'vertex');
  if (!vert) throw new Error('no_vertices');
  const ix = ['x', 'y', 'z'].map((k) => vert.props.findIndex((p) => p.name === k));
  if (ix.some((i) => i < 0)) throw new Error('no_xyz');
  const out = new Float64Array(vert.n * 3);
  if (fmt === 'ascii') {
    const body = new TextDecoder().decode(bytes.subarray(end)).split(/\r?\n/);
    let row = 0;
    for (const e of elems) {
      for (let k = 0; k < e.n; k++, row++) {
        if (e !== vert) continue;
        const v = body[row].trim().split(/\s+/);
        for (let a = 0; a < 3; a++) out[k * 3 + a] = +v[ix[a]];
      }
    }
    return out;
  }
  const le = fmt === 'binary_little_endian';
  if (!le && fmt !== 'binary_big_endian') throw new Error('bad_ply_format');
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rd = (type, o) => {
    switch (type) {
      case 'char': case 'int8': return dv.getInt8(o); case 'uchar': case 'uint8': return dv.getUint8(o);
      case 'short': case 'int16': return dv.getInt16(o, le); case 'ushort': case 'uint16': return dv.getUint16(o, le);
      case 'int': case 'int32': return dv.getInt32(o, le); case 'uint': case 'uint32': return dv.getUint32(o, le);
      case 'float': case 'float32': return dv.getFloat32(o, le); default: return dv.getFloat64(o, le);
    }
  };
  let o = end;
  for (const e of elems) {
    if (e === vert) {
      if (e.props.some((p) => p.list)) throw new Error('list_in_vertex');
      const offs = []; let s = 0;
      for (const p of e.props) { offs.push(s); s += PLY_TYPES[p.type]; }
      for (let k = 0; k < e.n; k++, o += s) for (let a = 0; a < 3; a++) out[k * 3 + a] = rd(e.props[ix[a]].type, o + offs[ix[a]]);
    } else {
      for (let k = 0; k < e.n; k++) for (const p of e.props) {
        if (p.list) { const c = rd(p.ct, o); o += PLY_TYPES[p.ct] + c * PLY_TYPES[p.it]; } else o += PLY_TYPES[p.type];
      }
    }
  }
  return out;
}

function fitPlane(P, idx) {
  let cx = 0, cy = 0, cz = 0;
  for (const i of idx) { cx += P[3 * i]; cy += P[3 * i + 1]; cz += P[3 * i + 2]; }
  const n = idx.length; cx /= n; cy /= n; cz /= n;
  let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0;                 // covariance (xx, xy, xz, yy, yz, zz)
  for (const i of idx) {
    const x = P[3 * i] - cx, y = P[3 * i + 1] - cy, z = P[3 * i + 2] - cz;
    a += x * x; b += x * y; c += x * z; d += y * y; e += y * z; f += z * z;
  }
  return { c: [cx, cy, cz], n: smallestEigvec([[a, b, c], [b, d, e], [c, e, f]]) };
}

/** Eigenvector of the smallest eigenvalue of a symmetric 3x3 matrix (Jacobi rotations; deterministic). */
export function smallestEigvec(A) {
  const m = A.map((r) => r.slice()), V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) off += m[p][q] * m[p][q];
    if (off < 1e-30) break;
    for (let p = 0; p < 3; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(m[p][q]) < 1e-300) continue;
      const th = (m[q][q] - m[p][p]) / (2 * m[p][q]);
      const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1)), cs = 1 / Math.sqrt(t * t + 1), sn = t * cs;
      for (let k = 0; k < 3; k++) { const mkp = m[k][p], mkq = m[k][q]; m[k][p] = cs * mkp - sn * mkq; m[k][q] = sn * mkp + cs * mkq; }
      for (let k = 0; k < 3; k++) { const mpk = m[p][k], mqk = m[q][k]; m[p][k] = cs * mpk - sn * mqk; m[q][k] = sn * mpk + cs * mqk; }
      for (let k = 0; k < 3; k++) { const vkp = V[k][p], vkq = V[k][q]; V[k][p] = cs * vkp - sn * vkq; V[k][q] = sn * vkp + cs * vkq; }
    }
  }
  const j = [0, 1, 2].reduce((best, k) => (m[k][k] < m[best][best] ? k : best), 0);
  const v = [V[0][j], V[1][j], V[2][j]], L = Math.hypot(...v);
  return v.map((x) => x / L);
}

const median = (a) => { const s = Float64Array.from(a).sort(); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
const quantile = (a, q) => { const s = Float64Array.from(a).sort(); if (!s.length) return 0; const k = (s.length - 1) * q, i = Math.floor(k); return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (k - i); };

/** The road plane and each point's depth below it (metres; positive = below the road). */
export function roadPlane(P, { up = [0, 1, 0], R = SCAN_RULES } = {}) {
  const N = P.length / 3;
  let idx = Array.from({ length: N }, (_, i) => i), pl = null, sd = 0;
  for (let t = 0; t <= R.trims; t++) {
    pl = fitPlane(P, idx);
    const r = new Float64Array(N);
    for (let i = 0; i < N; i++) r[i] = (P[3 * i] - pl.c[0]) * pl.n[0] + (P[3 * i + 1] - pl.c[1]) * pl.n[1] + (P[3 * i + 2] - pl.c[2]) * pl.n[2];
    const ri = idx.map((i) => r[i]), med = median(ri);
    sd = 1.4826 * median(ri.map((x) => Math.abs(x - med))) + 1e-9;
    const keep = [];
    for (let i = 0; i < N; i++) if (Math.abs(r[i] - med) <= R.k_mad * sd) keep.push(i);
    if (keep.length < 10 || keep.length === idx.length) { idx = keep.length >= 10 ? keep : idx; if (t > 0) break; }
    idx = keep.length >= 10 ? keep : idx;
  }
  pl = fitPlane(P, idx);
  let n = pl.n;
  const toward = up === 'origin' ? pl.c.map((x) => -x) : up;
  if (n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0) n = n.map((x) => -x);
  const depth = new Float64Array(N), r0 = [];
  for (let i = 0; i < N; i++) depth[i] = -((P[3 * i] - pl.c[0]) * n[0] + (P[3 * i + 1] - pl.c[1]) * n[1] + (P[3 * i + 2] - pl.c[2]) * n[2]);
  for (const i of idx) r0.push(depth[i]);
  const m0 = median(r0);
  sd = 1.4826 * median(r0.map((x) => Math.abs(x - m0))) + 1e-9;
  return { c: pl.c, n, sd, depth, inliers: idx.length };
}

/** Depths below a given plane {c, n, sd} (used by the validation's label-based reference). */
export function planeDepths(P, plane) {
  const N = P.length / 3, depth = new Float64Array(N), { c, n } = plane;
  for (let i = 0; i < N; i++) depth[i] = -((P[3 * i] - c[0]) * n[0] + (P[3 * i + 1] - c[1]) * n[1] + (P[3 * i + 2] - c[2]) * n[2]);
  return { ...plane, depth, inliers: plane.inliers ?? N };
}

/** Grid on the plane: cell index of each point, and the cell size from the point spacing. */
function planeGrid(P, pl, R) {
  const n = pl.n, a = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  let e1 = [a[1] * n[2] - a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1] - a[1] * n[0]];
  const l1 = Math.hypot(...e1); e1 = e1.map((x) => x / l1);
  const e2 = [n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]];
  const N = P.length / 3, u = new Float64Array(N), v = new Float64Array(N);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (let i = 0; i < N; i++) {
    const x = P[3 * i] - pl.c[0], y = P[3 * i + 1] - pl.c[1], z = P[3 * i + 2] - pl.c[2];
    u[i] = x * e1[0] + y * e1[1] + z * e1[2]; v[i] = x * e2[0] + y * e2[1] + z * e2[2];
    if (u[i] < u0) u0 = u[i]; if (u[i] > u1) u1 = u[i]; if (v[i] < v0) v0 = v[i]; if (v[i] > v1) v1 = v[i];
  }
  // point spacing from the occupied area: cells of a fine trial grid that hold points
  const trial = Math.max(1e-3, Math.sqrt(((u1 - u0) * (v1 - v0)) / N));
  const occ = new Set();
  for (let i = 0; i < N; i++) occ.add(`${Math.floor((u[i] - u0) / trial)},${Math.floor((v[i] - v0) / trial)}`);
  const spacing = Math.sqrt((occ.size * trial * trial) / N);
  const cell = Math.max(R.min_cell_m, R.cell_factor * spacing);
  const nx = Math.floor((u1 - u0) / cell) + 1;
  const ci = new Int32Array(N);
  for (let i = 0; i < N; i++) ci[i] = Math.floor((v[i] - v0) / cell) * nx + Math.floor((u[i] - u0) / cell);
  return { u, v, cell, nx, ci, spacing };
}

/** The pothole in a scan: max depth, area, volume, length and width; or found = false. */
export function measureScan(P, { up = [0, 1, 0], R = SCAN_RULES, labels = null, plane = null } = {}) {
  const pl = plane ? planeDepths(P, plane) : roadPlane(P, { up, R });
  const g = planeGrid(P, pl, R);
  const N = P.length / 3;
  const tau = Math.max(R.min_tau_m, R.k_tau * pl.sd);
  const cand = new Map();                       // cell -> [point indices]
  for (let i = 0; i < N; i++) {
    const take = labels ? labels[i] === 1 : pl.depth[i] > tau;
    if (!take) continue;
    const k = g.ci[i];
    if (!cand.has(k)) cand.set(k, []);
    cand.get(k).push(i);
  }
  // largest 8-connected group of candidate cells
  const seen = new Set(); let best = [];
  for (const k of cand.keys()) {
    if (seen.has(k)) continue;
    const comp = [], st = [k]; seen.add(k);
    while (st.length) {
      const c = st.pop(); comp.push(c);
      const cx = c % g.nx, cy = Math.floor(c / g.nx);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = cx + dx, y = cy + dy; if (x < 0 || x >= g.nx || y < 0) continue;
        const q = y * g.nx + x;
        if (cand.has(q) && !seen.has(q)) { seen.add(q); st.push(q); }
      }
    }
    if (comp.length > best.length) best = comp;
  }
  const cellA = g.cell * g.cell, area = best.length * cellA;
  const base = { method: 'scan3d', rules: R, plane_sd_mm: +(pl.sd * 1000).toFixed(2), tau_mm: +(tau * 1000).toFixed(1), cell_cm: +(g.cell * 100).toFixed(2),
    spacing_cm: +(g.spacing * 100).toFixed(2), points: N, road_points: pl.inliers };
  if (!best.length || area < R.min_area_m2) return { ...base, found: false, area_m2: +area.toFixed(4) };
  const pts = [], du = [], dv = []; let vol = 0;
  for (const c of best) {
    const ids = cand.get(c); let s = 0;
    for (const i of ids) { pts.push(pl.depth[i]); s += Math.max(0, pl.depth[i]); du.push(g.u[i]); dv.push(g.v[i]); }
    vol += (s / ids.length) * cellA;
  }
  // footprint extent along its principal axes (2x2 covariance of the points' plane coordinates)
  const mu = du.reduce((a, b) => a + b, 0) / du.length, mv = dv.reduce((a, b) => a + b, 0) / dv.length;
  let suu = 0, suv = 0, svv = 0;
  for (let i = 0; i < du.length; i++) { const a = du[i] - mu, b = dv[i] - mv; suu += a * a; suv += a * b; svv += b * b; }
  const ang = 0.5 * Math.atan2(2 * suv, suu - svv), ca = Math.cos(ang), sa = Math.sin(ang);
  let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
  for (let i = 0; i < du.length; i++) {
    const a = (du[i] - mu) * ca + (dv[i] - mv) * sa, b = -(du[i] - mu) * sa + (dv[i] - mv) * ca;
    if (a < p0) p0 = a; if (a > p1) p1 = a; if (b < q0) q0 = b; if (b > q1) q1 = b;
  }
  const dmax = quantile(pts, R.p_max), unc = 2 * pl.sd;
  const inPothole = new Uint8Array(N);
  for (const c of best) for (const i of cand.get(c)) inPothole[i] = 1;
  return { ...base, found: true, max_depth_cm: [Math.max(0, dmax - unc) * 100, dmax * 100, (dmax + unc) * 100].map((x) => +x.toFixed(2)),
    area_m2: +area.toFixed(4), volume_l: +(vol * 1000).toFixed(2), length_cm: +(Math.max(p1 - p0, q1 - q0) * 100 + g.cell * 100).toFixed(1),
    width_cm: +(Math.min(p1 - p0, q1 - q0) * 100 + g.cell * 100).toFixed(1), pothole_points: pts.length, inPothole };
}
