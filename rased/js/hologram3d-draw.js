// Hologram demo viewer: the report sheet's 2D drawings on a canvas (plan, section A–A, depth scale, photo) and the
// whole sheet as one A4 picture for export. Technical-drawing style: thin lines of three weights, brand neutrals,
// Arabic labels, numbers with units. Nothing here measures: numbers come in already made (core.js), and without a
// scale the drawings say «غير مقاس» / «بلا مقياس» where a number would be.
import { contourLevel } from './contours.js';
import {
  INK, INK_2, PAPER, GROUND, STONE, HATCH, HOLO, BAND_EDGES_MM, NOT_MEASURED_AR, NO_SCALE_AR, NOT_RECORDED_AR, AT_LEAST_AR,
  rampRgb, chainLoops, cmText,
} from './hologram3d-core.js';

const THIN = 0.75, LINE = 1, STRONG = 1.6;
const font = (size, weight = 400) => `${weight} ${size}px Inter, "IBM Plex Sans Arabic", sans-serif`;
const mono = (size) => `400 ${size}px "IBM Plex Mono", Inter, monospace`;
export const DASH = Object.freeze({ 25: [6, 3], 50: [2, 3], cut: [12, 3, 2, 3] });
const num = (v, d = 0) => Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

function label(g, s, x, y, { size = 11, weight = 400, color = INK_2, align = 'right', base = 'alphabetic', face = null } = {}) {
  g.save();
  g.font = face || font(size, weight); g.fillStyle = color; g.direction = 'rtl'; g.textAlign = align; g.textBaseline = base;
  g.fillText(s, x, y);
  g.restore();
}

function arrowHead(g, x, y, dx, dy, size = 6) {
  const n = Math.hypot(dx, dy) || 1, ux = dx / n, uy = dy / n;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x - ux * size - uy * size * 0.36, y - uy * size + ux * size * 0.36);
  g.lineTo(x - ux * size + uy * size * 0.36, y - uy * size - ux * size * 0.36);
  g.closePath(); g.fill();
}

/** Parallel lines clipped to a path (light hatching); cross = both diagonals. */
function hatch(g, path, box, { gap = 7, color = HATCH, width = 0.6, cross = false } = {}) {
  g.save();
  path(); g.clip();
  g.strokeStyle = color; g.lineWidth = width; g.setLineDash([]);
  g.beginPath();
  const span = box.w + box.h;
  for (let d = -box.h; d < span; d += gap) {
    g.moveTo(box.x + d, box.y + box.h); g.lineTo(box.x + d + box.h, box.y);
    if (cross) { g.moveTo(box.x + d, box.y); g.lineTo(box.x + d + box.h, box.y + box.h); }
  }
  g.stroke();
  g.restore();
}

/** The largest round length (cm) not above `share` of the span: the scale bar's length. */
function barCm(spanCm, share = 0.3) {
  return [100, 50, 20, 10, 5, 2, 1, 0.5].find((x) => x <= share * spanCm) || 0.5;
}

function scaleBar(g, xRight, y, pxPerCm, spanCm, ink = INK) {
  const cm = barCm(spanCm), len = cm * pxPerCm, x0 = xRight - len;
  g.save();
  g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = LINE; g.setLineDash([]);
  g.fillRect(x0, y - 3, len / 2, 3);
  g.strokeRect(x0, y - 3, len, 3);
  g.restore();
  label(g, `${num(cm, cm < 1 ? 1 : 0)} سم`, x0 - 6, y, { color: ink });
}

/** The section drawn light on the hologram's dark panel (the same drawing, other inks). */
export const DARK_INKS = Object.freeze({ ink: HOLO.light, ink2: HOLO.text2, paper: HOLO.panel, hatch: HOLO.line });

function tracePath(g, pts, X, Y, close = true) {
  g.beginPath();
  pts.forEach(([x, y], k) => (k ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y))));
  if (close) g.closePath();
}

/** One dimension line with arrows, extension lines and its text, from a to b, pushed out along the normal n. */
function dimension(g, a, b, n, text) {
  const off = 13, ax = a[0] + n[0] * off, ay = a[1] + n[1] * off, bx = b[0] + n[0] * off, by = b[1] + n[1] * off;
  g.save();
  g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = THIN; g.setLineDash([]);
  g.beginPath();
  for (const p of [a, b]) { g.moveTo(p[0] + n[0] * 3, p[1] + n[1] * 3); g.lineTo(p[0] + n[0] * (off + 4), p[1] + n[1] * (off + 4)); }
  g.moveTo(ax, ay); g.lineTo(bx, by);
  g.stroke();
  arrowHead(g, ax, ay, ax - bx, ay - by);
  arrowHead(g, bx, by, bx - ax, by - ay);
  let ang = Math.atan2(by - ay, bx - ax);
  if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;             // keep the text upright
  // the text sits on the outer side of the line
  const side = (Math.cos(ang + Math.PI / 2) * n[0] + Math.sin(ang + Math.PI / 2) * n[1]) > 0 ? 1 : -1;
  g.translate((ax + bx) / 2, (ay + by) / 2); g.rotate(ang);
  g.font = font(11);
  const tw = g.measureText(text).width + 8;
  g.fillStyle = GROUND; g.fillRect(-tw / 2, side > 0 ? 3 : -18, tw, 15);          // lines under the text are broken
  label(g, text, 0, side > 0 ? 6 : -6, { color: INK, align: 'center', base: side > 0 ? 'top' : 'bottom' });
  g.restore();
}

/**
 * Plan view. r = { x, y, w, h } in CSS px. o: { after, cutJ, phone }.
 * Returns the frame { left, top, right, bottom, s } so the page can place the draggable A–A grip.
 */
export function drawPlan(g, r, m, o = {}) {
  const padX = 30, padT = 20, padB = 46;
  const s = Math.min((r.w - 2 * padX) / (m.gw - 1), (r.h - padT - padB) / (m.gh - 1));
  const pw = s * (m.gw - 1), ph = s * (m.gh - 1);
  const ox = Math.round(r.x + padX + (r.w - 2 * padX - pw) / 2) + 0.5, oy = Math.round(r.y + padT + (r.h - padT - padB - ph) / 2) + 0.5;
  const X = (i) => ox + i * s, Y = (j) => oy + j * s;
  g.save();
  g.lineJoin = 'round'; g.lineCap = 'butt';
  g.fillStyle = GROUND; g.fillRect(ox, oy, pw, ph);
  if (m.measured) {                                        // the grid, at its stated step
    const gs = (m.gridCm / m.cellCm) * s;
    g.strokeStyle = STONE; g.lineWidth = THIN; g.beginPath();
    for (let x = ox + gs; x < ox + pw - 1; x += gs) { g.moveTo(x, oy); g.lineTo(x, oy + ph); }
    for (let y = oy + gs; y < oy + ph - 1; y += gs) { g.moveTo(ox, y); g.lineTo(ox + pw, y); }
    g.stroke();
  }
  const outline = () => tracePath(g, m.loop, X, Y);
  if (m.loop.length >= 3) {
    if (o.after) hatch(g, outline, { x: ox, y: oy, w: pw, h: ph }, { gap: 6, color: INK_2, cross: true });
    else {
      g.save(); outline(); g.fillStyle = 'rgba(111, 78, 51, 0.10)'; g.fill(); g.restore();
      if (m.measured) {
        g.save(); outline(); g.clip();
        g.strokeStyle = INK_2; g.lineWidth = THIN;
        for (const mm of BAND_EDGES_MM) {
          g.setLineDash(DASH[mm]);
          for (const l of chainLoops(contourLevel(m.z, m.gw, m.gh, mm))) { tracePath(g, l.pts, X, Y, l.closed); g.stroke(); }
        }
        g.restore();
      }
    }
    g.setLineDash([]); g.strokeStyle = INK; g.lineWidth = STRONG; outline(); g.stroke();
  }
  g.strokeStyle = INK_2; g.lineWidth = THIN; g.setLineDash([]); g.strokeRect(ox, oy, pw, ph);
  // section line A–A: a chain line across the plan, with its letters and the viewing direction
  if (o.cutJ != null) {
    const y = Math.round(Y(o.cutJ)) + 0.5, xa = ox - 12, xb = ox + pw + 12;
    g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = LINE; g.setLineDash(DASH.cut);
    g.beginPath(); g.moveTo(xa, y); g.lineTo(xb, y); g.stroke();
    g.setLineDash([]); g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(xa, y); g.lineTo(xa + 9, y); g.moveTo(xb - 9, y); g.lineTo(xb, y); g.stroke();
    g.lineWidth = LINE;
    for (const x of [xa + 1, xb - 1]) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 9); g.stroke(); arrowHead(g, x, y - 12, 0, -1, 5); }
    label(g, 'A', xa - 3, y + 4, { size: 12, weight: 600, color: INK, align: 'right' });
    label(g, 'A', xb + 3, y + 4, { size: 12, weight: 600, color: INK, align: 'left' });
  }
  // length and width: arrows across the outline's own axes; numbers only when measured
  const d = m.dims;
  if (d) {
    const P = (a, b) => [X(d.c[0] + d.u[0] * a + d.v[0] * b), Y(d.c[1] + d.u[1] * a + d.v[1] * b)];
    const sv = d.v[0] * 0.3 + d.v[1] > 0 ? 1 : -1, su = d.u[0] + d.u[1] * 0.3 > 0 ? 1 : -1;
    const txt = (cm) => (cm != null ? `${cmText(cm)} سم${o.atLeast ? ` ${AT_LEAST_AR}` : ''}` : (o.none || NOT_MEASURED_AR));
    const vEdge = sv > 0 ? d.lv[1] : d.lv[0], uEdge = su > 0 ? d.lu[1] : d.lu[0];
    dimension(g, P(d.lu[0], vEdge), P(d.lu[1], vEdge), [d.v[0] * sv, d.v[1] * sv], txt(o.lengthCm));
    dimension(g, P(uEdge, d.lv[0]), P(uEdge, d.lv[1]), [d.u[0] * su, d.u[1] * su], txt(o.widthCm));
  }
  // under the frame: grid step and north on the left, the scale bar and the contour key on the right
  const y1 = oy + ph + 16, y2 = y1 + 16;
  const half = Math.max(pw / 2, Math.min(140, r.w / 2 - 4)), lx = ox + pw / 2 - half, rx = ox + pw / 2 + half;
  const north = Number.isFinite(o.northDeg);
  if (north) {                                                   // «ش» arrow, only when the heading was recorded
    const cx = ox + 14, cy = oy + 18, a = (o.northDeg * Math.PI) / 180, dx = Math.sin(a), dy = -Math.cos(a);
    g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = LINE;
    g.beginPath(); g.moveTo(cx - dx * 9, cy - dy * 9); g.lineTo(cx + dx * 9, cy + dy * 9); g.stroke();
    arrowHead(g, cx + dx * 12, cy + dy * 12, dx, dy, 6);
    label(g, 'ش', cx + dx * 20, cy + dy * 20 + 4, { color: INK, align: 'center', weight: 600 });
  }
  if (m.measured) label(g, `شبكة ${num(m.gridCm)} سم`, lx, y1, { align: 'left' });
  if (!north) label(g, `الشمال ${NOT_RECORDED_AR}`, lx, m.measured ? y2 : y1, { align: 'left' });
  if (m.measured) {
    scaleBar(g, rx, y1, s / m.cellCm, (m.gw - 1) * m.cellCm);
    if (!o.after) {
      let x = rx;
      for (const mm of BAND_EDGES_MM.filter((v) => v < m.maxShown)) {       // a key for the contours that are drawn
        g.save(); g.strokeStyle = INK_2; g.lineWidth = THIN; g.setLineDash(DASH[mm]);
        g.beginPath(); g.moveTo(x - 22, y2 - 4); g.lineTo(x, y2 - 4); g.stroke(); g.restore();
        label(g, `${mm} مم`, x - 27, y2);
        x -= 78;
      }
    }
  } else label(g, NO_SCALE_AR, rx, y1);
  g.restore();
  return { left: ox, top: oy, right: ox + pw, bottom: oy + ph, s };
}

/**
 * Section A–A. sec = core.sectionAt(). The ground under the surface is hatched; the surface is the strong line; the
 * road level is a thin datum; 25 and 50 mm are dashed and labelled; the deepest reading of the cut has a leader.
 */
export function drawSection(g, r, m, sec, o = {}) {
  const T = { ink: INK, ink2: INK_2, paper: PAPER, hatch: HATCH, ...o.inks };
  const padL = 48, padR = 20, padT = 46, padB = 30;
  const aw = r.w - padL - padR, ah = r.h - padT - padB;
  let sx, dpx, range;                                   // px per display cell; px per depth unit; drawn depth range
  if (m.measured) {
    const spanCm = (m.gw - 1) * m.cellCm, pxPerCm = Math.min(aw / spanCm, ah / ((m.zTop / 10) * m.exagSection * 1.1));
    sx = pxPerCm * m.cellCm; dpx = (pxPerCm * m.exagSection) / 10; range = m.zTop * 1.1;
  } else {
    sx = Math.min(aw / (m.gw - 1), ah / (m.relDepth * 1.3)); dpx = sx * m.relDepth; range = 1.3;
  }
  const pw = sx * (m.gw - 1), x0 = Math.round(r.x + padL + (aw - pw) / 2) + 0.5;
  const yRoad = Math.round(r.y + padT + Math.max(0, (ah - range * dpx) * (m.measured ? 0.35 : 0.45))) + 0.5, yBot = yRoad + range * dpx;
  const X = (i) => x0 + i * sx, Y = (z) => yRoad + z * dpx;
  const shown = (p) => Math.max(-0.04 * range, o.after ? p.z * (1 - p.patch) : p.z);
  const surface = () => sec.pts.forEach((p, k) => (k ? g.lineTo(X(p.i), Y(shown(p))) : g.moveTo(X(p.i), Y(shown(p)))));
  g.save();
  g.lineJoin = 'round';
  hatch(g, () => { g.beginPath(); surface(); g.lineTo(x0 + pw, yBot); g.lineTo(x0, yBot); g.closePath(); }, { x: x0, y: yRoad - 8, w: pw, h: yBot - yRoad + 8 }, { color: T.hatch });
  const ins = sec.pts.filter((p) => p.inside), pat = sec.pts.filter((p) => p.patch > 0.5);
  if (o.after && pat.length > 1) {                       // the patch: the old void, cross-hatched, under a level surface
    const trace = () => pat.forEach((p, k) => (k ? g.lineTo(X(p.i), Y(Math.max(0, p.z))) : g.moveTo(X(p.i), Y(Math.max(0, p.z)))));
    const old = () => { g.beginPath(); trace(); g.lineTo(X(pat[pat.length - 1].i), yRoad); g.lineTo(X(pat[0].i), yRoad); g.closePath(); };
    g.save(); old(); g.fillStyle = T.paper; g.fill(); g.restore();
    hatch(g, old, { x: x0, y: yRoad, w: pw, h: yBot - yRoad }, { gap: 5, color: T.ink2, cross: true });
    g.strokeStyle = T.ink2; g.lineWidth = THIN; g.setLineDash([3, 3]);
    g.beginPath(); trace(); g.stroke();
  }
  if (m.measured) {                                      // the 25 and 50 mm depth levels (PAVER's depth rows)
    g.strokeStyle = T.ink2; g.lineWidth = THIN;
    for (const mm of BAND_EDGES_MM) {
      const y = Math.round(Y(mm)) + 0.5;
      g.setLineDash(DASH[mm]); g.beginPath(); g.moveTo(x0, y); g.lineTo(x0 + pw, y); g.stroke();
      label(g, `${mm} مم`, x0 - 6, y, { base: 'middle', color: T.ink });
    }
    label(g, '0', x0 - 6, yRoad, { base: 'middle', color: T.ink2 });
  }
  g.setLineDash([]); g.strokeStyle = T.ink2; g.lineWidth = THIN;                    // road level, the datum
  g.beginPath(); g.moveTo(x0, yRoad); g.lineTo(x0 + pw, yRoad); g.stroke();
  g.strokeStyle = T.ink; g.lineWidth = STRONG; g.beginPath(); surface(); g.stroke();   // the cut surface
  label(g, 'A', x0 - 10, yRoad - 7, { size: 12, weight: 600, color: T.ink, align: 'center' });
  label(g, 'A', x0 + pw + 10, yRoad - 7, { size: 12, weight: 600, color: T.ink, align: 'center' });
  // the deepest point of this cut, with a leader up to clear space above the road
  let note;
  if (o.after) note = 'بعد الترقيع: تصوّر، ليس قياسًا';
  else if (!sec.crosses) note = 'المقطع خارج حدود الحفرة';
  else {
    let i, text;
    if (sec.deepest) { i = sec.deepest.i; text = `أعمق نقطة في المقطع: ${num(Math.max(0, sec.deepest.mm))} مم${o.atLeast ? ` ${AT_LEAST_AR}` : ''}`; }
    else { const p = ins.reduce((a, b) => (b.z > a.z ? b : a), ins[0]); i = p.i; text = `أعمق نقطة: ${o.none || NOT_MEASURED_AR}`; }
    const k = Math.max(0, Math.min(m.gw - 2, Math.floor(i))), f = i - k;
    const z = sec.pts[k].z * (1 - f) + sec.pts[k + 1].z * f, px = X(i), py = Y(Math.max(0, z));
    const dir = px < x0 + pw / 2 ? 1 : -1, ey = yRoad - 28;
    g.fillStyle = T.ink; g.beginPath(); g.arc(px, py, 2.6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = T.ink; g.lineWidth = THIN; g.beginPath(); g.moveTo(px, py); g.lineTo(px, ey); g.lineTo(px + dir * 8, ey); g.stroke();
    // the text keeps inside the drawing, whichever side of the leader it starts on
    g.font = font(11, 500);
    const tw = g.measureText(text).width, tx = Math.max(r.x + 4, Math.min(r.x + r.w - 4 - tw, dir > 0 ? px + 12 : px - 12 - tw));
    label(g, text, tx, ey, { color: T.ink, weight: 500, base: 'middle', align: 'left' });
    note = text;
  }
  if (o.after || !sec.crosses) label(g, note, x0 + pw / 2, yRoad - 28, { color: T.ink, weight: 500, base: 'middle', align: 'center' });
  label(g, 'مستوى الطريق', x0 + pw - 4, yRoad - 12, { align: 'right', size: 10, color: T.ink2 });     // clear of small bumps above the road
  if (m.measured) {
    label(g, `مقياس رأسي ×${m.exagSection}`, x0, yBot + 16, { align: 'left', color: T.ink });
    scaleBar(g, x0 + pw, yBot + 16, sx / m.cellCm, (m.gw - 1) * m.cellCm, T.ink);
  } else label(g, NO_SCALE_AR, x0, yBot + 16, { align: 'left', color: T.ink });
  g.restore();
  return { note, yRoad, x0, pw };
}

/**
 * The 3D drawing's depth scale, a horizontal strip: the gradient (darker = deeper) from 0 on the right, with 25,
 * 50 and its end in mm; without a scale «بلا مقياس», from «الطريق» to «أعمق».
 */
export function drawDepthScale(g, r, m, o = {}) {
  const cap = m.measured ? 'العمق (مم)' : NO_SCALE_AR;
  g.save();
  g.font = font(11);
  const capW = g.measureText(cap).width + 10, bh = 8, bx = r.x + 8, bw = r.w - capW - 16, by = r.y + 5;
  label(g, cap, r.x + r.w, by + bh, { color: INK });
  const top = o.shadeTop ?? 1, grad = g.createLinearGradient(bx + bw, 0, bx, 0);
  for (let k = 0; k <= 8; k++) { const c = rampRgb((k / 8) * top); grad.addColorStop(k / 8, `rgb(${c[0]}, ${c[1]}, ${c[2]})`); }
  g.fillStyle = grad; g.fillRect(bx, by, bw, bh);
  g.strokeStyle = INK_2; g.lineWidth = THIN; g.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
  if (m.measured) {
    for (const mm of [...new Set([0, ...BAND_EDGES_MM, m.zTop])]) {
      const x = bx + bw - (mm / m.zTop) * bw;
      g.beginPath(); g.moveTo(x, by + bh); g.lineTo(x, by + bh + 4); g.stroke();
      label(g, num(mm), x, by + bh + 15, { align: mm === 0 ? 'right' : mm === m.zTop ? 'left' : 'center', color: INK });
    }
  } else {
    label(g, 'الطريق', bx + bw, by + bh + 15, { align: 'right' });
    label(g, 'أعمق', bx, by + bh + 15, { align: 'left' });
  }
  g.restore();
}

/** The photo with the outline over it (a light line with a dark casing, so it shows on any surface). */
export function drawPhoto(g, r, photo, loopPx) {
  const k = Math.min(r.w / photo.width, r.h / photo.height), w = photo.width * k, h = photo.height * k;
  const x = r.x + (r.w - w) / 2, y = r.y + (r.h - h) / 2;
  g.save();
  g.imageSmoothingQuality = 'high';
  g.drawImage(photo, x, y, w, h);
  if (loopPx.length >= 3) {
    g.lineJoin = 'round';
    for (const [color, width] of [[INK, 3.4], [PAPER, 1.6]]) {
      g.strokeStyle = color; g.lineWidth = width;
      tracePath(g, loopPx, (px) => x + px * k, (py) => y + py * k); g.stroke();
    }
  }
  g.restore();
}

function wrap(g, s, maxWidth) {
  const out = [];
  let line = '';
  for (const word of String(s).split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (line && g.measureText(next).width > maxWidth) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function bandShape(g, band, x, y) {
  g.save();
  g.fillStyle = band.color; g.strokeStyle = band.color; g.lineWidth = 2;
  g.beginPath();
  if (band.shape === 'ring') { g.arc(x, y, 4.5, 0, Math.PI * 2); g.stroke(); }
  else if (band.shape === 'dot') { g.arc(x, y, 5.5, 0, Math.PI * 2); g.fill(); }
  else { g.moveTo(x, y - 6); g.lineTo(x + 6, y + 5); g.lineTo(x - 6, y + 5); g.closePath(); g.fill(); }
  g.restore();
}

/**
 * The whole sheet on one canvas (A4 portrait proportions), for the PNG export.
 * d: { model, sec, plan: {...drawPlan options}, after, rows, modeLabel, id, attr, view (canvas of the third
 *      drawing, or null), viewTitle, viewNote, logo (image or null), shadeTop,
 *      testInput: '' or the stamp of a synthetic test input, written across the sheet and in its title block }
 */
export function drawSheet(g, W, H, d) {
  const M = Math.round(W * 0.045), cw = W - 2 * M, u = W / 880;      // u: the screen sheet's px at this size
  g.save();
  g.fillStyle = PAPER; g.fillRect(0, 0, W, H);
  g.strokeStyle = INK; g.lineWidth = 1.2 * u; g.strokeRect(M / 2, M / 2, W - M, H - M);
  const scaled = (fn, r) => { g.save(); g.translate(r.x, r.y); g.scale(u, u); fn({ x: 0, y: 0, w: r.w / u, h: r.h / u }); g.restore(); };
  const title = (s, x, y) => label(g, s, x, y, { size: 13 * u, weight: 600, color: INK });
  const rule = (y) => { g.strokeStyle = STONE; g.lineWidth = u; g.beginPath(); g.moveTo(M, y); g.lineTo(W - M, y); g.stroke(); };
  let y = M + 26 * u;
  label(g, 'ورقة تقرير حفرة', W - M, y, { size: 20 * u, weight: 600, color: INK });
  g.font = font(12.5 * u, 600);
  const lw = g.measureText(d.modeLabel).width + 24 * u;
  g.strokeStyle = INK; g.lineWidth = u; g.strokeRect(M, y - 19 * u, lw, 27 * u);
  g.fillStyle = INK; g.fillRect(M + lw - 5 * u, y - 19 * u, 5 * u, 27 * u);
  label(g, d.modeLabel, M + lw - 14 * u, y - 1 * u, { size: 12.5 * u, weight: 600, color: INK });
  y += 16 * u; rule(y);
  // row 1: plan (right, first in reading order) and section A–A (left)
  const half = (cw - 20 * u) / 2, rh = half * 0.78;
  y += 22 * u;
  title('مسقط أفقي', W - M, y); title('مقطع A–A', M + half, y);
  y += 8 * u;
  scaled((r) => drawPlan(g, r, d.model, d.plan), { x: W - M - half, y, w: half, h: rh });
  scaled((r) => drawSection(g, r, d.model, d.sec, { after: d.after, atLeast: d.plan?.atLeast, none: d.plan?.none }), { x: M, y, w: half, h: rh });
  y += rh + 10 * u; rule(y);
  // table and title block heights first, so the third drawing takes what is left
  g.font = font(10.5 * u);
  const noteLines = d.tableNote ? wrap(g, d.tableNote, cw).slice(0, 4) : [];
  // heights below: the third drawing 22 + 8 + viewH + 10, the table 22 + 10 + rows + 2 + its note lines + 8
  const rowH = 25 * u, tableH = Math.ceil(d.rows.length / 2) * rowH + (42 + 14 * noteLines.length) * u, blockH = 118 * u;
  const viewH = d.view ? H - M - blockH - tableH - y - 40 * u : 26 * u;
  y += 22 * u;
  title(d.viewTitle, W - M, y);
  if (d.viewNote) label(g, d.viewNote, M, y, { size: 11 * u, align: 'left' });
  y += 8 * u;
  if (d.view) {
    const k = Math.min(cw / d.view.width, viewH / d.view.height), vw = d.view.width * k, vh = d.view.height * k;
    g.imageSmoothingQuality = 'high';
    g.drawImage(d.view, M + (cw - vw) / 2, y + (viewH - vh) / 2, vw, vh);
    if (d.scale) scaled((r) => drawDepthScale(g, r, d.model, { shadeTop: d.shadeTop }), { x: M, y: y + 4 * u, w: 230 * u, h: 34 * u });
  } else label(g, d.viewMissing || '', W - M, y + viewH / 2, { size: 11 * u });
  y += viewH + 10 * u; rule(y);
  // data table: two columns of rows, read right to left
  y += 22 * u; title('البيانات', W - M, y); y += 10 * u;
  const colW = (cw - 28 * u) / 2, per = Math.ceil(d.rows.length / 2);
  d.rows.forEach((row, k) => {
    const col = Math.floor(k / per), xr = W - M - col * (colW + 28 * u), yy = y + (k % per) * rowH;
    g.strokeStyle = STONE; g.lineWidth = u; g.beginPath(); g.moveTo(xr - colW, yy + rowH); g.lineTo(xr, yy + rowH); g.stroke();
    label(g, row.label, xr, yy + 17 * u, { size: 11.5 * u });
    const vx = xr - 118 * u;
    if (row.value == null) label(g, row.none || NOT_MEASURED_AR, vx, yy + 17 * u, { size: 11.5 * u });
    else {
      const text = row.unit ? `${row.value} ${row.unit}${row.atLeast ? ` ${AT_LEAST_AR}` : ''}` : row.value;
      g.font = font(12 * u, row.kind === 'meta' ? 400 : 600);
      const max = colW - 124 * u - (row.band ? 18 * u : 0);
      if (row.band) bandShape(g, row.band, vx - 7 * u, yy + 12 * u);
      if (g.measureText(text).width <= max) label(g, text, vx - (row.band ? 18 * u : 0), yy + 17 * u, { size: 12 * u, weight: row.kind === 'meta' ? 400 : 600, color: INK, face: row.mono ? mono(12 * u) : null });
      else {                                                // a long value: two smaller lines, never cut
        g.font = font(10 * u);
        const two = wrap(g, text, max).slice(0, 2);
        two.forEach((s, n) => label(g, s, vx, yy + ((two.length > 1 ? 10.5 : 16) + 11 * n) * u, { size: 10 * u, color: INK }));
      }
    }
  });
  y += per * rowH + 2 * u;
  noteLines.forEach((s, k) => label(g, s, W - M, y + (14 + 14 * k) * u, { size: 10.5 * u }));
  // title block
  const by = H - M - blockH + 6 * u;
  g.strokeStyle = INK; g.lineWidth = 1.2 * u; g.beginPath(); g.moveTo(M, by); g.lineTo(W - M, by); g.stroke();
  let lx = W - M;
  if (d.logo) {
    const lh = 62 * u, lwid = (d.logo.width / d.logo.height) * lh;
    g.drawImage(d.logo, W - M - lwid, by + 18 * u, lwid, lh);
    lx = W - M - lwid - 22 * u;
  }
  g.strokeStyle = STONE; g.lineWidth = u; g.beginPath(); g.moveTo(lx + 10 * u, by + 10 * u); g.lineTo(lx + 10 * u, H - M - 6 * u); g.stroke();
  label(g, 'المعرّف', lx, by + 24 * u, { size: 10.5 * u });
  label(g, d.id, lx, by + 42 * u, { size: 12 * u, color: INK, face: mono(12 * u) });
  label(g, 'نوع العرض', lx, by + 64 * u, { size: 10.5 * u });
  label(g, d.modeLabel, lx, by + 82 * u, { size: 12 * u, weight: 600, color: INK });
  label(g, d.testInput || 'عرض تجريبي', lx, by + 102 * u, { size: 10.5 * u, weight: d.testInput ? 600 : 400, color: d.testInput ? INK : INK_2 });
  const ax = lx - 250 * u;
  g.beginPath(); g.moveTo(ax + 10 * u, by + 10 * u); g.lineTo(ax + 10 * u, H - M - 6 * u); g.stroke();
  g.font = font(10.5 * u);
  const lines = [`البيانات: ${d.attr.credit}`, `الترخيص: ${d.attr.licence}${d.attr.sourceUrl ? ` · ${d.attr.sourceUrl}` : ''}`, `التعديلات: ${d.attr.changes}`]
    .flatMap((s) => wrap(g, s, ax - M - 6 * u))
    .map((s) => (/[A-Za-z0-9)][,;.:]$/.test(s) ? `${s}\u200E` : s));      // a Latin line keeps its last mark at its end
  lines.slice(0, 7).forEach((s, k) => label(g, s, ax, by + (22 + k * 14.5) * u, { size: 10.5 * u }));
  if (d.testInput) {                                      // a synthetic test input: said across the whole sheet
    g.save();
    g.translate(W / 2, H / 2); g.rotate(-Math.PI / 5);
    g.globalAlpha = 0.2;
    label(g, d.testInput, 0, 0, { size: 54 * u, weight: 600, color: INK, align: 'center', base: 'middle' });
    g.restore();
  }
  g.restore();
}
