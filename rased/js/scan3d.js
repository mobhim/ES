// Engineering tier: depth, area and volume of a pothole from a 3D scan (Scaniverse PLY / OBJ export, metres), on the device.
// The math was fixed before validation and is checked on RSRD LiDAR patches (ES-rased scripts/bench/rsrd_validate.mjs,
// docs/bench/rsrd.json); nothing is fitted on that dataset. Pure functions: the page and the tests call the same code.
//   plane     least squares on every point, refitted 6 times without points beyond 2.5 robust SD (the pothole drops out);
//             normal turned «up» (gravity +Y in Scaniverse/ARKit exports) or toward the sensor (point clouds in sensor frame);
//   pothole   points deeper than max(10 mm, 3 SD of the road) below the plane, gridded on the plane at 1.5 x the point
//             spacing; the largest 8-connected group of cells; nothing smaller than 100 cm² counts;
//   numbers   max depth = 99th percentile of its points' depths, ± 2 road SD; area = cells; volume = sum of each cell's
//             mean depth x cell area; length and width along the footprint's principal axes.
// Imported scans (owner, 2026-12-02): depth is measured against the LOCAL pavement, not the whole scan. A road is
// cambered and a scan's edges are noisy, so one plane through 2-3 m of road is not the surface the pothole sits in.
//   ring      once the pothole is found on the whole-scan plane, a ring of pavement around it is taken: from
//             max(25 cm, 1.25 x the pothole's half length) to 35 cm further out, measured from its centre; the road plane
//             is refitted on the ring alone (same robust fit) and the pothole is found and measured again against it,
//             inside the ring's outer circle; repeated until the centre settles (at most 3 times). The result says so
//             (`reference: 'local_ring'`, the ring's radii, points and scatter). When the ring is not there (the pothole
//             at the edge of the scan, a small patch), the whole-scan plane stays (`reference: 'whole_scan'`).
//             The largest depression below the whole-scan plane is not always the pothole: the low side of a
//             cambered road and a scan's noisy edge are larger. So when the largest has no ring around it, or is no
//             pothole against its own ring, the next largest (up to 5, each 100 cm² or more) are tried in order.
//   gate      `gate: true` (the page): a depth is reported only when the scan can carry it (owner, 2026-12-02):
//             (a) the residual standard deviation of every point of the measuring ring about the ring's own plane
//             (plain, not the robust scatter the threshold uses) is at most 10 mm, and (b) the pothole's max
//             depth, taken against each of four rings of different sizes (inner 1.1 / 1.25 / 1.4 / 1.55 x its half
//             length, never under 25 cm; 30 / 35 / 40 / 45 cm wide), is there for at least three of them and moves by
//             at most 10 mm between them. Otherwise the result is `rejected` and carries no number at all.
//   picked    the result says WHICH depression was measured, so the inspector can tell a wrong pick: `picked.rank`
//             (1 = the largest in the scan), how many were looked at, how far its centre is from the middle of the
//             scan, and each larger one that was passed over with the reason. `plan: true` (the page) adds a small
//             top-down raster of the scan with the measured depression, the others and the ring marked.
//   up        `up: 'auto'` (the page): the vertical axis is the one the road's normal lies along, +Y for Scaniverse /
//             ARKit exports (metres, gravity up), +Z for Z-up exports. A cloud in a sensor's frame (RSRD: the road's
//             normal along Z, pointing at the sensor) gives its own direction, as before.

export const SCAN_RULES = { trims: 6, k_mad: 2.5, min_tau_m: 0.010, k_tau: 3, cell_factor: 1.5, min_cell_m: 0.005, min_area_m2: 0.01, p_max: 0.99,
  ring_inner_factor: 1.25, ring_inner_min_m: 0.25, ring_width_m: 0.35, ring_min_points: 200, ring_sectors: 12, ring_min_sectors: 9, ring_iters: 3, ring_candidates: 5,
  gate_ring_sd_m: 0.010, gate_depth_spread_m: 0.010, gate_min_rings: 3, gate_rings: [[1.1, 0.30], [1.25, 0.35], [1.4, 0.40], [1.55, 0.45]] };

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

/**
 * Before measuring an imported scan (audit A14): every coordinate must be a finite number, and the scan must be in metres.
 * A phone scan of a pothole and its pavement spans a few metres; a file whose largest side exceeds `input_max_extent_m`
 * is an export in centimetres or millimetres (a 2 m patch reads 200 or 2,000), which the gate would otherwise reject with
 * a misleading reason. Nothing is rescaled: the file is refused with its own reason.
 */
export function scanInputCheck(P, R = SCAN_RULES) {
  let bad = 0; const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i++) {
    const v = P[i];
    if (!Number.isFinite(v)) { bad++; continue; }
    const a = i % 3; if (v < lo[a]) lo[a] = v; if (v > hi[a]) hi[a] = v;
  }
  if (bad) return { ok: false, reason: 'bad_points', values: { bad_values: bad } };
  const extent = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  if (extent > (R.input_max_extent_m ?? 30)) return { ok: false, reason: 'not_metres', values: { extent: +extent.toFixed(1), limit_m: R.input_max_extent_m ?? 30 } };
  return { ok: true, values: { extent_m: +extent.toFixed(2) } };
}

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
  let n = pl.n, upAxis = null;
  let toward = up === 'origin' ? pl.c.map((x) => -x) : up;
  if (up === 'auto') {      // the vertical axis is the one the road's normal lies along; gravity-aligned exports point it up
    const a = n.map(Math.abs), k = a.indexOf(Math.max(...a));
    upAxis = 'xyz'[k]; toward = [0, 0, 0]; toward[k] = 1;
  }
  if (n[0] * toward[0] + n[1] * toward[1] + n[2] * toward[2] < 0) n = n.map((x) => -x);
  const depth = new Float64Array(N), r0 = [];
  for (let i = 0; i < N; i++) depth[i] = -((P[3 * i] - pl.c[0]) * n[0] + (P[3 * i + 1] - pl.c[1]) * n[1] + (P[3 * i + 2] - pl.c[2]) * n[2]);
  for (const i of idx) r0.push(depth[i]);
  const m0 = median(r0);
  sd = 1.4826 * median(r0.map((x) => Math.abs(x - m0))) + 1e-9;
  return { c: pl.c, n, sd, depth, inliers: idx.length, up_axis: upAxis };
}

/** Which axis is «up» in a scan, from the road plane alone: 'x', 'y' or 'z' (Scaniverse / ARKit exports: 'y'). */
export function detectUpAxis(P, R = SCAN_RULES) {
  return roadPlane(P, { up: 'auto', R }).up_axis;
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
  return { u, v, cell, nx, ci, spacing, u0, u1, v0, v1 };
}

/**
 * The 8-connected groups of grid cells whose points lie deeper than the threshold below the given surface (or carry the
 * label), and the numbers of the largest. `inside`: an optional mask of the points that may take part. `alt`: the next
 * largest groups (each min_area_m2 or more, at most ring_candidates - 1), with their numbers.
 */
function segment(g, depth, sd, R, N, labels, inside) {
  const tau = Math.max(R.min_tau_m, R.k_tau * sd);
  const cand = new Map();                       // cell -> [point indices]
  for (let i = 0; i < N; i++) {
    if (inside && !inside[i]) continue;
    const take = labels ? labels[i] === 1 : depth[i] > tau;
    if (!take) continue;
    const k = g.ci[i];
    if (!cand.has(k)) cand.set(k, []);
    cand.get(k).push(i);
  }
  const seen = new Set(), comps = [];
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
    comps.push(comp);
  }
  comps.sort((p, q) => q.length - p.length);    // largest first; equal sizes keep the order they were met in
  const cellA = g.cell * g.cell;
  const describe = (best) => {
    const area = best.length * cellA;
    if (!best.length || area < R.min_area_m2) return { found: false, tau, area };
    const pts = [], du = [], dv = []; let vol = 0;
    for (const c of best) {
      const ids = cand.get(c); let s = 0;
      for (const i of ids) { pts.push(depth[i]); s += Math.max(0, depth[i]); du.push(g.u[i]); dv.push(g.v[i]); }
      vol += (s / ids.length) * cellA;
    }
    // footprint extent along its principal axes (2x2 covariance of the points' plane coordinates)
    const mu = du.reduce((p, q) => p + q, 0) / du.length, mv = dv.reduce((p, q) => p + q, 0) / dv.length;
    let suu = 0, suv = 0, svv = 0;
    for (let i = 0; i < du.length; i++) { const p = du[i] - mu, q = dv[i] - mv; suu += p * p; suv += p * q; svv += q * q; }
    const ang = 0.5 * Math.atan2(2 * suv, suu - svv), ca = Math.cos(ang), sa = Math.sin(ang);
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
    for (let i = 0; i < du.length; i++) {
      const p = (du[i] - mu) * ca + (dv[i] - mv) * sa, q = -(du[i] - mu) * sa + (dv[i] - mv) * ca;
      if (p < p0) p0 = p; if (p > p1) p1 = p; if (q < q0) q0 = q; if (q > q1) q1 = q;
    }
    const length = Math.max(p1 - p0, q1 - q0) + g.cell, width = Math.min(p1 - p0, q1 - q0) + g.cell;
    return { found: true, tau, area, vol, dmax: quantile(pts, R.p_max), length, width, cu: mu, cv: mv, half: length / 2, cells: best, cand, npts: pts.length };
  };
  const first = describe(comps[0] || []);
  first.alt = first.found ? comps.slice(1, R.ring_candidates).filter((c) => c.length * cellA >= R.min_area_m2).map(describe) : [];
  return first;
}

/**
 * The pavement between two radii around a centre on the scan's plane, and the road plane fitted on it alone (same robust
 * fit). `sd`: the robust scatter of the ring's road points about that plane; `rms`: the plain scatter of every ring point.
 * Null when the ring is not there: too few points, or the scan does not surround the centre.
 */
function ringPlane(P, g, cu, cv, rIn, rOut, nUp, R) {
  const N = P.length / 3, idx = [], inside = new Uint8Array(N), sect = new Int32Array(R.ring_sectors);
  for (let i = 0; i < N; i++) {
    const a = g.u[i] - cu, b = g.v[i] - cv, r = Math.hypot(a, b);
    if (r > rOut) continue;
    inside[i] = 1;
    if (r > rIn) { idx.push(i); sect[Math.min(R.ring_sectors - 1, Math.floor(((Math.atan2(b, a) + Math.PI) / (2 * Math.PI)) * R.ring_sectors))]++; }
  }
  const share = idx.length / R.ring_sectors / 4;          // a sector counts when it holds a quarter of its even share
  const sectors = sect.reduce((s, c) => s + (c >= Math.max(3, share)), 0);
  if (idx.length < R.ring_min_points || sectors < R.ring_min_sectors) return null;
  const Q = new Float64Array(idx.length * 3);
  for (let k = 0; k < idx.length; k++) { const i = idx[k]; Q[3 * k] = P[3 * i]; Q[3 * k + 1] = P[3 * i + 1]; Q[3 * k + 2] = P[3 * i + 2]; }
  const rp = roadPlane(Q, { up: nUp, R });
  const depth = planeDepths(P, { c: rp.c, n: rp.n, sd: rp.sd }).depth;
  let s1 = 0, s2 = 0;
  for (const i of idx) { s1 += depth[i]; s2 += depth[i] * depth[i]; }
  const rms = Math.sqrt(Math.max(0, s2 / idx.length - (s1 / idx.length) ** 2));
  return { depth, sd: rp.sd, rms, inside, rIn, rOut, points: idx.length, sectors };
}

/** The measuring ring around a found pothole: from max(ring_inner_min_m, ring_inner_factor x its half length) to ring_width_m further out. */
function pavementRing(P, g, seg, nUp, R) {
  const rIn = Math.max(R.ring_inner_min_m, R.ring_inner_factor * seg.half);
  return ringPlane(P, g, seg.cu, seg.cv, rIn, rIn + R.ring_width_m, nUp, R);
}

/**
 * The quality gate of an imported scan: can this scan carry a depth? (a) the measuring ring's residual standard deviation
 * (every ring point about the ring's plane, plain) is at most gate_ring_sd_m; (b) the pothole's max depth against each ring of gate_rings (those the scan has) is there
 * for at least gate_min_rings of them and moves by at most gate_depth_spread_m between them.
 */
function ringGate(P, g, seg, ringSd, nUp, R) {
  const ids = [];
  for (const c of seg.cells) for (const i of seg.cand.get(c)) ids.push(i);
  const rings = [];
  for (const [f, w] of R.gate_rings) {
    const rIn = Math.max(R.ring_inner_min_m, f * seg.half), rp = ringPlane(P, g, seg.cu, seg.cv, rIn, rIn + w, nUp, R);
    if (!rp) continue;
    rings.push({ inner_cm: +(rIn * 100).toFixed(1), outer_cm: +((rIn + w) * 100).toFixed(1), sd_mm: +(rp.rms * 1000).toFixed(2),
      max_depth_cm: +(quantile(ids.map((i) => rp.depth[i]), R.p_max) * 100).toFixed(2) });
  }
  const d = rings.map((x) => x.max_depth_cm), spread = d.length ? (Math.max(...d) - Math.min(...d)) * 10 : null;
  const reason = ringSd > R.gate_ring_sd_m ? 'ring_noisy' : rings.length < R.gate_min_rings ? 'too_few_rings'
    : spread > R.gate_depth_spread_m * 1000 ? 'depth_unstable' : null;
  // each check of the gate with its measured value (prompt 4): the same numbers and thresholds as the decision above
  const checks = [
    { check: 'ring_sd', pass: ringSd <= R.gate_ring_sd_m, value_mm: +(ringSd * 1000).toFixed(2), limit_mm: R.gate_ring_sd_m * 1000 },
    { check: 'rings', pass: rings.length >= R.gate_min_rings, value: rings.length, limit: R.gate_min_rings, of: R.gate_rings.length },
    { check: 'depth_spread', pass: spread === null ? null : spread <= R.gate_depth_spread_m * 1000,   // null: not evaluated (no ring)
      value_mm: spread === null ? null : +spread.toFixed(1), limit_mm: R.gate_depth_spread_m * 1000 },
  ];
  return { ok: !reason, reason, ring_sd_mm: +(ringSd * 1000).toFixed(2), depth_spread_mm: spread === null ? null : +spread.toFixed(1), rings, checks,
    limits: { ring_sd_mm: R.gate_ring_sd_m * 1000, depth_spread_mm: R.gate_depth_spread_m * 1000, min_rings: R.gate_min_rings } };
}

/**
 * A small top-down raster of the scan (seen from above, at most 72 cells on its longer side) for the page to draw: each
 * cell's mean depth below the whole-scan plane, the cells of the measured depression, the cells of the other depressions
 * that were looked at (by rank), the measured centre and the ring's two radii, all in cells.
 */
function planView(g, depth, inPothole, cands, pick, seg, ring, K = 72) {
  const W = g.u1 - g.u0 || 1e-6, H = g.v1 - g.v0 || 1e-6, s = Math.max(W, H) / K;
  const w = Math.max(1, Math.ceil(W / s)), h = Math.max(1, Math.ceil(H / s)), N = depth.length;
  const n = new Int32Array(w * h), sum = new Float64Array(w * h), hit = new Int32Array(w * h), other = new Uint8Array(w * h);
  const cellOf = (i) => Math.min(h - 1, Math.floor((g.v1 - g.v[i]) / s)) * w + Math.min(w - 1, Math.floor((g.u[i] - g.u0) / s));
  for (let i = 0; i < N; i++) { const c = cellOf(i); n[c]++; sum[c] += depth[i]; if (inPothole[i]) hit[c]++; }
  cands.forEach((cd, k) => { if (k !== pick) for (const c of cd.cells) for (const i of cd.cand.get(c)) { const q = cellOf(i); if (!other[q]) other[q] = k + 1; } });
  const measured = Array.from(n, (c, q) => (c && hit[q] / c >= 0.3 ? 1 : 0));
  return { w, h, cell_cm: +(s * 100).toFixed(2), depth_mm: Array.from(n, (c, q) => (c ? Math.round((sum[q] / c) * 1000) : null)), measured,
    other: Array.from(other, (r, q) => (measured[q] ? 0 : r)), centre: [+((seg.cu - g.u0) / s).toFixed(2), +((g.v1 - seg.cv) / s).toFixed(2)],
    ring: ring ? { inner: +(ring.inner_cm / 100 / s).toFixed(2), outer: +(ring.outer_cm / 100 / s).toFixed(2) } : null };
}

/**
 * The pothole in a scan: max depth, area, volume, length and width; or found = false.
 * `local` (default): the depth is measured against the ring of pavement around the pothole when the scan has one
 * (`reference: 'local_ring'`), else against the whole scan's plane (`reference: 'whole_scan'`). `up`: 'auto' (default),
 * a direction, or 'origin'. `labels` + `plane`: the validation's label-based reference, on the given plane as it is.
 * `gate` (the page's import): the quality gate above. A scan that fails it, or has no ring of pavement around the
 * pothole, comes back `found: false, rejected: true` with `quality` saying why, and no number.
 * A found pothole carries `picked` (which depression it is); `plan: true` adds the top-down raster `plan`.
 */
export function measureScan(P, { up = 'auto', R = SCAN_RULES, labels = null, plane = null, local = true, gate = false, plan = false } = {}) {
  if (gate && !labels && !plane) {
    const inp = scanInputCheck(P, R);
    if (!inp.ok) return { method: 'scan3d', rules: R, points: P.length / 3, found: false, rejected: true,
      quality: { ok: false, reason: inp.reason, ring_sd_mm: null, depth_spread_mm: null, rings: [], checks: [{ check: 'input', pass: false, reason: inp.reason, ...inp.values }] } };
  }
  const pl = plane ? planeDepths(P, plane) : roadPlane(P, { up, R });
  const g = planeGrid(P, pl, R);
  const N = P.length / 3;
  const first = segment(g, pl.depth, pl.sd, R, N, labels, null);
  let seg = first, sd = pl.sd, rms = null, ref = { reference: 'whole_scan' };
  let seen = first.found ? first : null;                 // the last pothole found: what the gate looks at
  // Which depression is measured: the candidates in order of area (rank 1 = the largest), what happened to each tried.
  const cands = first.found ? [first, ...first.alt] : [], tried = [];
  let pick = 0;
  // One depression against the ring of pavement around it; null when there is no such ring.
  const refine = (start) => {
    let cur = start, out = null;
    for (let it = 0; it < R.ring_iters; it++) {
      const ring = pavementRing(P, g, cur, pl.n, R);
      if (!ring) break;
      const next = segment(g, ring.depth, ring.sd, R, N, null, ring.inside);
      out = { seg: next, sd: ring.sd, rms: ring.rms, seen: next.found ? next : (out?.seen || start),
        ref: { reference: 'local_ring', ring: { inner_cm: +(ring.rIn * 100).toFixed(1), outer_cm: +(ring.rOut * 100).toFixed(1), points: ring.points,
          sectors: ring.sectors, sd_mm: +(ring.sd * 1000).toFixed(2), residual_sd_mm: +(ring.rms * 1000).toFixed(2) } } };
      const settled = next.found && Math.hypot(next.cu - cur.cu, next.cv - cur.cv) < g.cell && Math.abs(next.half - cur.half) < 0.05 * cur.half;
      if (!next.found || settled) break;                 // against its own pavement there is no pothole, or the centre has settled
      cur = next;
    }
    return out;
  };
  if (local && !labels && !plane && first.found) {
    // The largest depression first; when it has no ring around it, or is no pothole against its ring, the next largest.
    // With no ring around any of them the whole-scan plane stays, on the largest.
    let ringed = null;
    for (const [k, start] of cands.entries()) {
      const out = refine(start);
      tried.push(!out ? 'no_ring' : out.seg.found ? 'measured' : 'no_pothole');
      if (!out) continue;
      if (out.seg.found) { ringed = out; pick = k; break; }
      if (!ringed) { ringed = out; pick = k; }
    }
    if (ringed) ({ seg, sd, rms, ref, seen } = ringed);
  }
  const base = { method: 'scan3d', rules: R, ...ref, up_axis: pl.up_axis ?? null, plane_sd_mm: +(sd * 1000).toFixed(2), whole_scan_sd_mm: +(pl.sd * 1000).toFixed(2),
    tau_mm: +(seg.tau * 1000).toFixed(1), cell_cm: +(g.cell * 100).toFixed(2), spacing_cm: +(g.spacing * 100).toFixed(2), points: N, road_points: pl.inliers };
  let quality = null;
  if (gate && !labels && !plane) {
    // No pothole seen at all on a surface noisier than the limit: the scan cannot tell. A pothole seen: its ring decides.
    quality = !seen ? (sd > R.gate_ring_sd_m ? { ok: false, reason: 'surface_noisy', surface_sd_mm: +(sd * 1000).toFixed(2), ring_sd_mm: null, depth_spread_mm: null, rings: [],
      checks: [{ check: 'ring_sd', on: 'surface', pass: false, value_mm: +(sd * 1000).toFixed(2), limit_mm: R.gate_ring_sd_m * 1000 }] } : null)
      : ref.reference !== 'local_ring' ? { ok: false, reason: 'no_ring', ring_sd_mm: null, depth_spread_mm: null, rings: [],
        checks: [{ check: 'rings', pass: false, value: 0, limit: R.gate_min_rings, of: R.gate_rings.length }] }
        : ringGate(P, g, seen, rms, pl.n, R);
    if (quality && !quality.ok) return { ...base, found: false, rejected: true, quality };
  }
  if (!seg.found) return { ...base, found: false, area_m2: +seg.area.toFixed(4), ...(quality ? { quality } : {}) };
  const unc = 2 * sd;
  const inPothole = new Uint8Array(N);
  for (const c of seg.cells) for (const i of seg.cand.get(c)) inPothole[i] = 1;
  const uc = (g.u0 + g.u1) / 2, vc = (g.v0 + g.v1) / 2, far = (s) => Math.round(Math.hypot(s.cu - uc, s.cv - vc) * 100);
  const picked = { rank: pick + 1, candidates: Math.max(1, cands.length), distance_cm: far(seg),
    at: [+((seg.cu - g.u0) / (g.u1 - g.u0 || 1)).toFixed(3), +((g.v1 - seg.cv) / (g.v1 - g.v0 || 1)).toFixed(3)],     // across, down (as the plan is drawn)
    larger_skipped: cands.slice(0, pick).map((s, k) => ({ rank: k + 1, area_m2: +s.area.toFixed(4), distance_cm: far(s), why: tried[k] === 'no_ring' ? 'no_ring' : 'no_pothole' })) };
  const view = plan ? planView(g, pl.depth, inPothole, cands, pick, seg, ref.ring) : null;
  return { ...base, found: true, picked, ...(view ? { plan: view } : {}), max_depth_cm: [Math.max(0, seg.dmax - unc) * 100, seg.dmax * 100, (seg.dmax + unc) * 100].map((x) => +x.toFixed(2)),
    area_m2: +seg.area.toFixed(4), volume_l: +(seg.vol * 1000).toFixed(2), length_cm: +(seg.length * 100).toFixed(1),
    width_cm: +(seg.width * 100).toFixed(1), pothole_points: seg.npts, inPothole, ...(quality ? { quality } : {}) };
}
