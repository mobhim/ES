// Advanced accuracy tier: measuring with a reference object the inspector places in the frame.
//
//   A4 sheet (21.0 × 29.7 cm) flat on the road next to the pothole: its four corners give a homography from image
//     pixels to centimetres ON THE ROAD PLANE, so the pothole's length and width are measured with the perspective
//     corrected. Method «ورقة A4 مع تصحيح المنظور».
//   Ruler of a length the user types, flat next to the pothole: two taps give pixels per centimetre along the ruler.
//     No perspective correction, so it holds only near the ruler and in its direction; the result says so and its
//     confidence is capped. Method «مسطرة بطول معلوم (بلا تصحيح منظور)».
//   Depth, only with a ruler standing vertically in the pothole: two marks on the ruler a known number of centimetres
//     apart give the scale along it, and the taps on the road-surface line and on the bottom give the depth.
//     Method «مسطرة في الصورة». Without such a ruler the depth stays «غير قابل للقياس» — never guessed here.
//
// Every number comes with an error range from the tap uncertainty (each tapped point is moved by ±tapPx in x and y and
// the measurement recomputed; the range is the spread), and a confidence that follows from the relative error and the
// method's cap. The caps are policy settings, not measured accuracy: the field-validation kit measures the accuracy.
// Pure functions (node --test).

export const A4_CM = Object.freeze({ short: 21.0, long: 29.7 });
export const METHOD_AR = Object.freeze({ a4: 'ورقة A4 مع تصحيح المنظور', ruler: 'مسطرة بطول معلوم (بلا تصحيح منظور)', depth_ruler: 'مسطرة في الصورة' });
/** Policy: confidence caps per method and the default tap uncertainty (pixels of the photo as shown). */
export const POLICY = Object.freeze({ kind: 'policy', tap_px: 3, cap: { a4: 0.9, ruler: 0.6, depth_ruler: 0.8 }, min_ref_px: 40, max_reach: 4 });

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (v, d = 1) => Math.round(v * 10 ** d) / 10 ** d;

/** Solve the 8×8 system for the homography that maps four source points to four destination points. */
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < 8; c++) {
    let piv = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[piv][c])) piv = r;
    if (Math.abs(A[piv][c]) < 1e-12) return null;
    [A[c], A[piv]] = [A[piv], A[c]]; [b[c], b[piv]] = [b[piv], b[c]];
    for (let r = c + 1; r < 8; r++) {
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const h = new Array(8);
  for (let r = 7; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < 8; k++) s -= A[r][k] * h[k];
    h[r] = s / A[r][r];
  }
  return [...h, 1];
}
export function applyH(H, p) {
  const w = H[6] * p[0] + H[7] * p[1] + H[8];
  return [(H[0] * p[0] + H[1] * p[1] + H[2]) / w, (H[3] * p[0] + H[4] * p[1] + H[5]) / w];
}

/** Four tapped corners in any order → clockwise from the corner nearest the top-left; null if they are not a convex quad. */
export function orderCorners(pts) {
  if (!pts || pts.length !== 4) return null;
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  const o = [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = o[i], b = o[(i + 1) % 4], c = o[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-6) return null;
    if (sign && Math.sign(z) !== sign) return null;
    sign = Math.sign(z);
  }
  const start = o.reduce((best, p, i) => (p[0] + p[1] < o[best][0] + o[best][1] ? i : best), 0);
  return [0, 1, 2, 3].map((i) => o[(start + i) % 4]);
}

/** Homography from the A4 sheet's corners to the road plane in cm. The longer pair of opposite sides is the 29.7 cm one. */
export function a4Plane(corners) {
  const c = orderCorners(corners);
  if (!c) return null;
  const e01 = (dist(c[0], c[1]) + dist(c[2], c[3])) / 2, e12 = (dist(c[1], c[2]) + dist(c[3], c[0])) / 2;
  if (Math.min(e01, e12) < POLICY.min_ref_px) return null;        // the sheet is too small in the photo to measure from
  const [w, h] = e01 >= e12 ? [A4_CM.long, A4_CM.short] : [A4_CM.short, A4_CM.long];
  const H = homography(c, [[0, 0], [w, 0], [w, h], [0, h]]);
  return H ? { H, corners: c, size_px: Math.min(e01, e12), centre: applyH(H, [(c[0][0] + c[2][0]) / 2, (c[0][1] + c[2][1]) / 2]) } : null;
}

function spread(fn, groups, tapPx) {
  // each tapped point moved by ±tapPx in x and in y, one at a time: the measurement's spread
  const base = fn(groups);
  if (!Number.isFinite(base)) return null;
  let lo = base, hi = base;
  groups.forEach((g, gi) => g.forEach((p, pi) => {
    for (const [dx, dy] of [[tapPx, 0], [-tapPx, 0], [0, tapPx], [0, -tapPx]]) {
      const moved = groups.map((gg, a) => gg.map((q, bb) => (a === gi && bb === pi ? [q[0] + dx, q[1] + dy] : q)));
      const v = fn(moved);
      if (Number.isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    }
  }));
  // independent taps add up: widen the one-at-a-time spread by the root of the number of tapped points
  const n = groups.reduce((s, g) => s + g.length, 0), k = Math.sqrt(n) / 2;
  return { lo: Math.max(0, base - (base - lo) * k), mid: base, hi: base + (hi - base) * k };
}
function field(r, method, digits = 1) {
  if (!r) return null;
  const rel = r.mid > 0 ? (r.hi - r.lo) / 2 / r.mid : 1;
  const conf = Math.max(0.05, Math.min(POLICY.cap[method], POLICY.cap[method] * (1 - Math.min(1, rel * 2))));
  return { value: [round(r.lo, digits), round(r.mid, digits), round(r.hi, digits)], error_cm: round((r.hi - r.lo) / 2, digits), error_pct: round(rel * 100, 0),
    method: METHOD_AR[method], method_key: method, confidence: round(conf, 2), note_ar: null };
}

/**
 * Length and width in cm on the road plane from an A4 sheet.
 * corners: the sheet's four corners; length, width: two image points each (the pothole's extent). tapPx: tap uncertainty.
 * Returns {length_cm, width_cm, warnings_ar} or null when the corners are unusable.
 */
export function measureWithA4(corners, length, width, tapPx = POLICY.tap_px) {
  const plane = a4Plane(corners);
  if (!plane) return null;
  const one = (pair) => spread(([c, p]) => { const pl = a4Plane(c); return pl ? dist(applyH(pl.H, p[0]), applyH(pl.H, p[1])) : NaN; }, [plane.corners, pair], tapPx);
  const L = length ? one(length) : null, Wd = width ? one(width) : null;
  const warnings = [];
  const far = [...(length || []), ...(width || [])].map((p) => dist(applyH(plane.H, p), plane.centre) / A4_CM.long);
  if (far.length && Math.max(...far) > POLICY.max_reach) warnings.push('الحفرة بعيدة عن الورقة: ضع الورقة بجانب الحفرة مباشرة لتقليل الخطأ.');
  if (plane.size_px < POLICY.min_ref_px * 2) warnings.push('الورقة صغيرة في الصورة: اقترب أكثر.');
  return { length_cm: field(L, 'a4', 1), width_cm: field(Wd, 'a4', 1), warnings_ar: warnings, reference: { kind: 'a4', size_cm: [A4_CM.short, A4_CM.long] } };
}

/**
 * Length and width from a ruler of a typed length lying next to the pothole. No perspective correction.
 * ruler: its two ends in the image; lengthCm: its real length.
 */
export function measureWithRuler(ruler, lengthCm, length, width, tapPx = POLICY.tap_px) {
  if (!ruler || ruler.length !== 2 || !(lengthCm >= 1 && lengthCm <= 500) || dist(ruler[0], ruler[1]) < POLICY.min_ref_px) return null;
  const one = (pair) => spread(([r, p]) => dist(p[0], p[1]) / (dist(r[0], r[1]) / lengthCm), [ruler, pair], tapPx);
  return { length_cm: field(length ? one(length) : null, 'ruler', 1), width_cm: field(width ? one(width) : null, 'ruler', 1),
    warnings_ar: ['بلا تصحيح منظور: القياس صالح حين تكون المسطرة بجانب الحفرة، في مستوى الطريق، والتصوير من أعلى قدر الإمكان.'],
    reference: { kind: 'ruler', length_cm: lengthCm } };
}

/**
 * Depth from a ruler standing vertically in the pothole. marks: two points on the ruler `cmBetween` centimetres apart;
 * surface: the point where the road-surface line crosses the ruler; bottom: the ruler's foot on the pothole floor.
 */
export function depthFromRuler(marks, cmBetween, surface, bottom, tapPx = POLICY.tap_px) {
  if (!marks || marks.length !== 2 || !(cmBetween >= 1 && cmBetween <= 200) || !surface || !bottom || dist(marks[0], marks[1]) < POLICY.min_ref_px / 2) return null;
  const r = spread(([m, sb]) => dist(sb[0], sb[1]) / (dist(m[0], m[1]) / cmBetween), [marks, [surface, bottom]], tapPx);
  const f = field(r, 'depth_ruler', 1);
  return f ? { depth_cm: f, reference: { kind: 'vertical_ruler', marks_cm: cmBetween } } : null;
}

/** «33.0 سم (± 1.2)» for the screen. */
export function fieldAr(f, unit = 'سم') {
  return f ? `${f.value[1]} ${unit} (± ${f.error_cm})` : 'غير قابل للقياس';
}
