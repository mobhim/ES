// Iso-depth contour lines by marching squares on a regular grid. Pure, no DOM.

// Corner order per cell: a = (i, j), b = (i+1, j), c = (i+1, j+1), d = (i, j+1).
// Edges: T = a-b, R = b-c, B = d-c, L = a-d. Case index = a<<3 | b<<2 | c<<1 | d.
const CASES = [
  [], [['L', 'B']], [['B', 'R']], [['L', 'R']], [['T', 'R']], [['T', 'L'], ['B', 'R']], [['T', 'B']], [['T', 'L']],
  [['T', 'L']], [['T', 'B']], [['T', 'R'], ['L', 'B']], [['T', 'R']], [['L', 'R']], [['B', 'R']], [['L', 'B']], [],
];

/**
 * @param {Float32Array|number[]} v grid values, row-major, size nx*ny
 * @param {number} nx
 * @param {number} ny
 * @param {number} level iso value
 * @returns {number[]} flat list of segment endpoints [i0, j0, i1, j1, ...] in grid units
 */
export function contourLevel(v, nx, ny, level) {
  const out = [];
  const t = (p, q) => {
    const d = q - p;
    return Math.abs(d) < 1e-12 ? 0.5 : Math.min(1, Math.max(0, (level - p) / d));
  };
  for (let j = 0; j < ny - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = v[j * nx + i], b = v[j * nx + i + 1], c = v[(j + 1) * nx + i + 1], d = v[(j + 1) * nx + i];
      const idx = ((a > level) << 3) | ((b > level) << 2) | ((c > level) << 1) | (d > level);
      const segs = CASES[idx];
      if (!segs.length) continue;
      const P = {
        T: () => [i + t(a, b), j],
        R: () => [i + 1, j + t(b, c)],
        B: () => [i + t(d, c), j + 1],
        L: () => [i, j + t(a, d)],
      };
      for (const [e0, e1] of segs) out.push(...P[e0](), ...P[e1]());
    }
  }
  return out;
}
