// Recalculation for far or low-angle shots (PLAN.md 19): zoom, perspective correction, ensemble,
// lower bound, and a retake only when nothing measurable remains. This file holds the pure
// decision rules (tested under `node --test`); js/app.js runs the depth model and geometry.

// Tuned on 2026-11-30 against the synthetic set (RECALC_SUMMARY.md): a tighter zoom margin left
// too little road for the surface fit and inflated depth; zoom without extra real pixels added
// nothing; the bird's-eye projection amplifies angle errors, so it needs a measured angle.
export const RECALC = Object.freeze({
  zoomBoxShare: 0.35,  // zoom when the box's long side is at most this share of the photo's
  zoomMargin: 0.6,     // same margin as the first pass: the road ring must stay large enough
  zoomMinGain: 1.25,   // zoom only if the full-resolution crop has this many times more pixels per side
  zoomMaxLong: 1036,   // long side of the full-resolution crop handed to the model (it resizes to 518)
  shallowDeg: 35,      // below this grazing angle the near rim can hide the floor
  farShare: 1 / 3,     // deepest point within the far third of the depression → floor hidden
  snrCap: 12,          // depth-signal strength counts up to this SNR
  agreeRatio: 1.5,     // candidates whose depth middle is within ×1.5 of the winner's agree
});

export const STRATEGY_AR = Object.freeze({
  base_curved: 'الصورة كاملة، طريق منحني',
  base_flat: 'الصورة كاملة، طريق مستوٍ',
  zoom_curved: 'تكبير، طريق منحني',
  zoom_flat: 'تكبير، طريق مستوٍ',
});

/**
 * Zoom when the pothole is small in the frame or the first pass found no clear depression, and
 * only when the full-resolution copy really holds more pixels (gain = full width / working width).
 */
export function needsZoom(box, photo, firstWeak, gain = 1) {
  if (!(gain >= RECALC.zoomMinGain)) return false;
  return firstWeak || Math.max(box.w, box.h) <= RECALC.zoomBoxShare * Math.max(photo.width, photo.height);
}

/** Angle sources measured well enough for the bird's-eye projection (it amplifies angle errors). */
export const RECTIFY_SOURCES = ['sensor', 'metric_plane'];
export function canRectify(scale) {
  return scale?.method === 'fused' && (scale.thetaDeg?.sources || []).some((s) => RECTIFY_SOURCES.includes(s));
}

/** The zoomed crop in working-photo pixels (box plus a tighter margin, clamped to the photo). */
export function zoomRect(box, photo, margin = RECALC.zoomMargin) {
  const m = Math.round(margin * Math.max(box.w, box.h));
  const x = Math.max(0, Math.floor(box.x - m)), y = Math.max(0, Math.floor(box.y - m));
  const x1 = Math.min(photo.width, Math.ceil(box.x + box.w + m)), y1 = Math.min(photo.height, Math.ceil(box.y + box.h + m));
  return { x, y, w: x1 - x, h: y1 - y };
}

/** Bilinear resize of a w×h float map to W×H (half-pixel centres). */
export function resizeMap(src, w, h, W, H) {
  if (w === W && h === H) return src;
  const out = new Float32Array(W * H), sx = w / W, sy = h / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(h - 1, (y + 0.5) * sy - 0.5)), y0 = Math.floor(fy), y1 = Math.min(h - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < W; x++) {
      const fx = Math.max(0, Math.min(w - 1, (x + 0.5) * sx - 0.5)), x0 = Math.floor(fx), x1 = Math.min(w - 1, x0 + 1), tx = fx - x0;
      out[y * W + x] = (src[y0 * w + x0] * (1 - tx) + src[y0 * w + x1] * tx) * (1 - ty) + (src[y1 * w + x0] * (1 - tx) + src[y1 * w + x1] * tx) * ty;
    }
  }
  return out;
}

const measurable = (c) => c.r && !c.r.weakSignal && c.metrics?.max_depth_cm;

/**
 * Pick the most consistent candidate. cands: [{id, r, metrics}].
 * score = min(SNR, cap)/cap × road-fit inlier share ÷ (1 + |ln(depth middle / median middle)|).
 * Returns {winner (candidate or null), scores: {id: score|null}, agree: n, of: n}.
 */
export function pickWinner(cands) {
  const ok = cands.filter(measurable);
  const scores = Object.fromEntries(cands.map((c) => [c.id, null]));
  if (!ok.length) return { winner: null, scores, agree: 0, of: 0 };
  const mids = ok.map((c) => c.metrics.max_depth_cm.mid).sort((a, b) => a - b);
  const med = mids[mids.length >> 1];
  let best = null;
  for (const c of ok) {
    const snr = Math.min(c.r.snr || 0, RECALC.snrCap) / RECALC.snrCap;
    const fit = c.r.plane?.total ? c.r.plane.inliers / c.r.plane.total : 0;
    const dis = Math.abs(Math.log(Math.max(1e-9, c.metrics.max_depth_cm.mid) / Math.max(1e-9, med)));
    const s = (snr * fit) / (1 + dis);
    scores[c.id] = Math.round(s * 1000) / 1000;
    if (!best || s > scores[best.id] + 1e-12) best = c;
  }
  const w = best.metrics.max_depth_cm.mid;
  const agree = ok.filter((c) => { const m = c.metrics.max_depth_cm.mid; return m <= w * RECALC.agreeRatio && m >= w / RECALC.agreeRatio; }).length;
  return { winner: best, scores, agree, of: ok.length };
}

/**
 * Is the floor hidden? Two conditions, both needed:
 *  - geometry: a line of sight grazing the near rim at θ only reaches depth D after a horizontal
 *    distance D / tan θ, so the floor's centre is out of sight when tan θ < D / R (R = radius);
 *  - evidence: the deepest point sits in the far third of the depression (image top = far side).
 * The far-side test alone fired on fully visible synthetic potholes at 31–33°, so the geometric
 * test (middle values) guards it. Then the measured depth is only the visible far wall: a lower bound.
 */
export function floorHidden(r, scale, metrics) {
  const th = scale?.thetaDeg?.mid;
  if (!r || r.weakSignal || !Number.isFinite(th) || th >= RECALC.shallowDeg || !metrics?.max_depth_cm) return { hidden: false };
  const D = metrics.max_depth_cm.mid, R = (metrics.length_cm.mid + metrics.width_cm.mid) / 4;
  const occludes = R > 0 && Math.tan(th * Math.PI / 180) < D / R;
  const { mask, region } = r;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { const y = Math.floor(i / region.w); if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (!(maxY > minY)) return { hidden: false };
  const share = (r.deepest.y - minY) / (maxY - minY);
  return { hidden: occludes && share <= RECALC.farShare, share: Math.round(share * 100) / 100, thetaDeg: Math.round(th), depthOverRadius: Math.round((D / R) * 100) / 100 };
}

/**
 * Metrics with the depth as a lower bound: max depth = the low end of the range (marked
 * lowerBound), mean depth and volume removed (they need the floor); length, width, area stay.
 */
export function lowerBoundMetrics(m) {
  if (!m?.max_depth_cm) return m;
  const out = { ...m, max_depth_cm: { lo: m.max_depth_cm.lo, mid: m.max_depth_cm.lo, hi: m.max_depth_cm.lo, lowerBound: true } };
  delete out.avg_depth_cm;
  delete out.volume_l;
  return out;
}

/** Why a closer shot is needed when every candidate is weak. */
export function retakeReasonAr({ thetaMid, boxShare }) {
  if ((Number.isFinite(thetaMid) && thetaMid < RECALC.shallowDeg) || boxShare <= RECALC.zoomBoxShare) {
    return 'قاع الحفرة غير ظاهر من هذه المسافة: لم يظهر منخفض واضح حتى بعد التكبير وتصحيح المنظور. اقترب ووجّه الجوال للأسفل نحو 45°.';
  }
  return 'لم يظهر منخفض واضح حتى بعد التكبير وتصحيح المنظور. صوّر الحفرة من الأعلى وهي كاملة في الإطار.';
}
