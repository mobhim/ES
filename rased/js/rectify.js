// Perspective correction: a bird's-eye view of the road under the pothole (PLAN.md 19, step 2).
// Pure functions (no DOM), run under `node --test`.
//
// Camera at height 1 above a flat road, pitched φ below the horizon, focal f (pixels), principal
// point at the image centre. A pixel offset (du, dv) from the centre is the ray
//   du·right + dv·down_img + f·forward,  forward = (0, −sin φ, cos φ), down_img = (0, −cos φ, −sin φ)
// which meets the road (y = −1) at t = −1 / ray_y. Lengths found this way are in units of the
// camera height h, areas in h²: the metric ranges multiply them by h (js/scale.js metricRanges),
// so the page and the server (rased/scale.py) apply the same factors to the same h range.
// φ comes from the grazing angle θ at the pothole: θ = φ + atan(dy / f) (js/scale.js
// thetaFromPitch), so φ = θ − atan(dy / f).
import { minAreaRect } from './geometry.js';

const D2R = Math.PI / 180;

/** Road-plane point [X, Z] for a pixel offset from the principal point, camera height 1; null above the horizon. */
export function toGround(du, dv, f, phiDeg) {
  const p = phiDeg * D2R, s = Math.sin(p), c = Math.cos(p);
  const ry = -dv * c - f * s;
  if (ry >= -1e-9) return null;
  const t = -1 / ry;
  return [du * t, (-dv * s + f * c) * t];
}

/** Camera pitch (degrees below the horizon) from the grazing angle at a pixel row offset dy. */
export function pitchFromTheta(thetaDeg, dy, f) { return thetaDeg - Math.atan2(dy, f) / D2R; }

/**
 * Bird's-eye factors of a measured pothole for each grazing angle in scale.thetaDeg.
 * r: result of measurePothole (region, mask, rel, box), photo coordinates.
 * Returns {thetaDeg: [lo, mid, hi], rayCos, length, width, area, relArea} (each [lo, mid, hi]
 * by θ, in units of h or h²), or null when there is no angle range or no measurable mask.
 */
export function groundFactors(r, scale, photoW, photoH) {
  const t = scale?.thetaDeg;
  if (!t || !r || r.weakSignal || !r.maskCount) return null;
  const f = scale.focalPx, cx = photoW / 2, cy = photoH / 2;
  const { region, mask, rel } = r;
  const bcx = r.box.x + r.box.w / 2 - cx, bcy = r.box.y + r.box.h / 2 - cy;
  const rayCos = f / Math.hypot(f, bcx, bcy);
  const rw = region.w, rh = region.h;
  // Boundary pixels of the mask (their four corners outline the pothole on the road).
  const edge = [];
  for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
    const i = y * rw + x;
    if (!mask[i]) continue;
    if (x === 0 || y === 0 || x === rw - 1 || y === rh - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - rw] || !mask[i + rw]) edge.push(i);
  }
  const out = { thetaDeg: [t.lo, t.mid, t.hi], rayCos, length: [], width: [], area: [], relArea: [] };
  const S = 1e4; // minAreaRect works in any unit; scale up so its whole-pixel padding is negligible
  for (const th of out.thetaDeg) {
    const phi = pitchFromTheta(th, bcy, f);
    const g = (X, Y) => toGround(X - cx, Y - cy, f, phi);
    let area = 0, relArea = 0, ok = true;
    for (let y = 0; y < rh && ok; y++) for (let x = 0; x < rw; x++) {
      const i = y * rw + x;
      if (!mask[i]) continue;
      const X = region.x + x, Y = region.y + y;
      const a = g(X - 0.5, Y - 0.5), b = g(X + 0.5, Y - 0.5), c = g(X - 0.5, Y + 0.5);
      if (!a || !b || !c) { ok = false; break; }
      const fp = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      area += fp; relArea += Math.max(0, rel[i]) * fp;
    }
    if (!ok) return null; // part of the pothole at or above the horizon for this angle
    const pts = [];
    for (const i of edge) {
      const X = region.x + (i % rw), Y = region.y + Math.floor(i / rw);
      for (const [ox, oy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
        const p = g(X + ox, Y + oy);
        if (p) pts.push([p[0] * S, p[1] * S]);
      }
    }
    const rect = minAreaRect(pts);
    out.length.push(Math.max(0, rect.length - 1) / S);
    out.width.push(Math.max(0, rect.width - 1) / S);
    out.area.push(area);
    out.relArea.push(relArea);
  }
  return out;
}
