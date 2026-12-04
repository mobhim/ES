// Two damage classes beyond the pothole (owner's decision, 2026-11-30):
//
//   «تجويف تحت السطح» (subsurface void): a small, dark opening with no visible floor. The depth is
//     hidden under the asphalt, so no depth, volume or cost is reported; severity is at least high
//     and the action is an urgent field check.
//   «ضرر داخل ترقيع سابق» (damage inside an earlier patch): a note and a flag for the contractor
//     scorecard (failed repair).
//
// The void has an automatic cue (voidCue, below) that the inspector confirms or clears; the patch
// has no reliable automatic cue from one photo (inside a large patch the box's surroundings are all
// patch, so a tone contrast around the box does not show it), so it is the inspector's tick.
// The server applies the same rules (ES-rased backend/rased/tools.py).

export const VOID = Object.freeze({
  code: 'subsurface_void',
  ar: 'تجويف تحت السطح — خطر، يحتاج فحص ميداني عاجل',
  treatment: {
    code: 'urgent_field_inspection',
    ar: 'فحص ميداني عاجل',
    detail_ar: 'ضع تحذيرًا حول الموقع، ثم يُكشف التجويف تحت الأسفلت (اتساعه وعمقه وسببه، كتسرب ماء أو هبوط ردم) قبل أي ترقيع. لا يُقدَّر عمقه من صورة.',
  },
});
export const IN_PATCH = Object.freeze({
  code: 'failed_repair',
  ar: 'ضرر داخل ترقيع سابق — مؤشر على معالجة غير سليمة',
  // owner, 2026-12-04 (report v3): flagged for review; no automatic contractor attribution
  scorecard_ar: 'يُعلَّم للمراجعة، ولا يحدد النظام مسؤولية المقاول تلقائيًا؛ ويظل الإسناد خاضعًا لمراجعة الجهة المختصة وأدلة أمر العمل.',
});

// Metric fields that depend on the hidden depth: never shown for a void.
export const VOID_HIDDEN = ['max_depth_cm', 'avg_depth_cm', 'area_m2', 'volume_l'];

/** Thresholds for the void cue, on luma 0–255 (see voidCue). */
export const VOID_CUE = { darkRel: 0.45, darkAbs: 70, minShare: 0.04, maxShare: 0.5, maxMean: 45, maxStd: 24, minEnclosed: 0.9 };

const luma = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];

/**
 * Void cue on the pixels around a box. img: {data (RGBA), width, height} covering at least the box
 * plus a margin; box in img coordinates. Returns the numbers and `suspect`.
 * - road tone: median luma of a ring around the box (half the box size wide);
 * - dark: luma below min(darkRel × road, darkAbs);
 * - the largest 4-connected dark component inside the box must be a real share of it, very dark,
 *   uniform (no visible floor detail) and enclosed (almost none of it on the box edge: a shadow
 *   falling into a pothole usually reaches the edge).
 */
export function voidCue(img, box, opts = VOID_CUE) {
  const { data, width: W, height: H } = img;
  const step = Math.max(1, Math.floor(Math.max(box.w, box.h) / 160));
  const bx0 = Math.max(0, Math.floor(box.x)), by0 = Math.max(0, Math.floor(box.y));
  const bx1 = Math.min(W, Math.ceil(box.x + box.w)), by1 = Math.min(H, Math.ceil(box.y + box.h));
  const mx = Math.round(box.w / 2), my = Math.round(box.h / 2);
  const rx0 = Math.max(0, bx0 - mx), ry0 = Math.max(0, by0 - my), rx1 = Math.min(W, bx1 + mx), ry1 = Math.min(H, by1 + my);
  const ring = [];
  for (let y = ry0; y < ry1; y += step) for (let x = rx0; x < rx1; x += step) {
    if (x >= bx0 && x < bx1 && y >= by0 && y < by1) continue;
    ring.push(luma(data, (y * W + x) * 4));
  }
  ring.sort((a, b) => a - b);
  const road = ring.length ? ring[ring.length >> 1] : 128;
  const thr = Math.min(opts.darkRel * road, opts.darkAbs);
  const gw = Math.ceil((bx1 - bx0) / step), gh = Math.ceil((by1 - by0) / step);
  const L = new Float32Array(gw * gh), dark = new Uint8Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    const v = luma(data, ((by0 + j * step) * W + (bx0 + i * step)) * 4);
    L[j * gw + i] = v; dark[j * gw + i] = v < thr ? 1 : 0;
  }
  // Largest 4-connected dark component.
  const seen = new Uint8Array(gw * gh);
  let best = null;
  for (let s = 0; s < gw * gh; s++) {
    if (!dark[s] || seen[s]) continue;
    const stack = [s]; seen[s] = 1;
    let n = 0, sum = 0, sum2 = 0, edge = 0;
    while (stack.length) {
      const k = stack.pop(), i = k % gw, j = (k / gw) | 0;
      n++; sum += L[k]; sum2 += L[k] * L[k];
      if (i === 0 || j === 0 || i === gw - 1 || j === gh - 1) edge++;
      for (const q of [i > 0 ? k - 1 : -1, i < gw - 1 ? k + 1 : -1, j > 0 ? k - gw : -1, j < gh - 1 ? k + gw : -1]) {
        if (q >= 0 && dark[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    if (!best || n > best.n) best = { n, sum, sum2, edge };
  }
  if (!best) return { suspect: false, road: Math.round(road), share: 0, mean: null, std: null, enclosed: null };
  const share = best.n / (gw * gh), mean = best.sum / best.n;
  const std = Math.sqrt(Math.max(0, best.sum2 / best.n - mean * mean));
  const enclosed = 1 - best.edge / best.n;
  const suspect = share >= opts.minShare && share <= opts.maxShare && mean <= opts.maxMean && std <= opts.maxStd && enclosed >= opts.minEnclosed;
  const r2 = (v) => Math.round(v * 100) / 100;
  return { suspect, road: Math.round(road), share: r2(share), mean: Math.round(mean), std: Math.round(std), enclosed: r2(enclosed) };
}

/**
 * Severity and metrics after the surface classes. surface: {void: bool, inPatch: bool}.
 * Returns {severity, metrics, cls, notes_ar, flags}.
 */
export function applySurface(severity, metrics, surface) {
  const notes = [], flags = [];
  let sev = severity, m = metrics, cls = null;
  if (surface?.void) {
    cls = VOID.code;
    sev = { band: { from: 'high', to: 'high', single: true }, severity: 'high', top: 'high', reason: 'subsurface_void' };
    if (m) { m = { ...m }; for (const k of VOID_HIDDEN) delete m[k]; }
    notes.push(VOID.ar);
    flags.push('urgent_field_inspection');
  }
  if (surface?.inPatch) {
    notes.push(IN_PATCH.ar);
    flags.push(IN_PATCH.code);
  }
  return { severity: sev, metrics: m, cls, notes_ar: notes, flags };
}
