// Pure logic for the twin layer on the SAHOOD risk map (rased/js/twin-map.js): colours by mode,
// the Arabic legend, which labels show at which zoom, and pixel hit-testing. No DOM, no Leaflet:
// tested in tests/twin-map.test.mjs.

export const NO_DATA_AR = 'لا تتوفر بيانات بعد';

/** Zoom thresholds: neighbourhoods first, then streets, then points of interest. */
export const ZOOM = { cities: [0, 12], hoods: [12, 19], streets: [14, 19], pois: [15, 19], poiNames: [17, 19], sidewalks: [15, 19] };

export function visibleAt(zoom) {
  const on = (k) => zoom >= ZOOM[k][0] && zoom < ZOOM[k][1] + 1;
  return { cities: on('cities'), hoods: on('hoods'), streets: on('streets'), pois: on('pois'), poiNames: on('poiNames'), sidewalks: on('sidewalks') };
}

const GREY = '#6B655C'; // neutral; dark enough to read over the platform's sepia tiles
export const MODES = {
  priority: {
    ar: 'أولوية الصيانة',
    note_ar: 'من بلاغات راصد بموقع حقيقي وأهمية الطريق؛ ما لا بلاغ عليه رمادي.',
    classes: [
      { key: 'p1', ar: 'أولوية أولى', color: '#B3261E' },
      { key: 'p2', ar: 'أولوية ثانية', color: '#C8600F' },
      { key: 'p3', ar: 'أولوية ثالثة', color: '#AD7A05' },
      { key: 'p4', ar: 'متابعة', color: '#5F7F3A' },
    ],
  },
  importance: {
    ar: 'الأهمية',
    note_ar: 'تصنيف الطريق والمعالم القريبة من OpenStreetMap، بأوزان سياسة يعتمدها المهندس.',
    classes: [
      { key: 'i1', ar: 'أقل من 30', color: '#D8C3A0', max: 30 },
      { key: 'i2', ar: '30–44', color: '#C39A62', max: 45 },
      { key: 'i3', ar: '45–59', color: '#A06F35', max: 60 },
      { key: 'i4', ar: '60–79', color: '#774B1D', max: 80 },
      { key: 'i5', ar: '80 فأكثر', color: '#4A2B10', max: Infinity },
    ],
  },
  flags: {
    ar: 'التغيّرات',
    note_ar: 'من بلاغات راصد بموقع حقيقي على هذا الجهاز؛ ما لا بلاغ عليه رمادي.',
    classes: [
      { key: 'recurring_failure', ar: 'انهيار متكرر', color: '#B3261E' },
      { key: 'growth', ar: 'اتساع أو تعمّق', color: '#C8600F' },
      { key: 'new_damage', ar: 'ضرر جديد', color: '#AD7A05' },
    ],
  },
};
export const NONE = { key: 'none', ar: NO_DATA_AR, color: GREY };

/**
 * Colour class of one asset. info: {importance: 0..100|null, priority: 'p1'..'p4'|null, flags: string[]}.
 * Everything without real data is NONE (neutral grey).
 */
export function classFor(mode, info) {
  const m = MODES[mode];
  if (mode === 'importance') {
    if (!Number.isFinite(info.importance)) return NONE;
    return m.classes.find((c) => info.importance < c.max) || m.classes[m.classes.length - 1];
  }
  if (mode === 'priority') return m.classes.find((c) => c.key === info.priority) || NONE;
  if (mode === 'flags') return m.classes.find((c) => (info.flags || []).includes(c.key)) || NONE;
  return NONE;
}

/** Line weight by OSM class index (motorway, trunk, primary, secondary, tertiary, footway). */
export function weightFor(clsIdx, zoom) {
  const base = [4.5, 4.2, 3.6, 3, 2.4, 2][clsIdx] ?? 2.4;
  return zoom >= 15 ? base + 1.5 : zoom <= 11 ? base * 0.7 : base;
}

/** The legend for a mode: its classes, then the neutral «no data» entry. */
export function legend(mode) {
  return [...MODES[mode].classes, NONE];
}

/** Squared distance from point p to segment ab (pixels). */
function d2(p, a, b) {
  const vx = b[0] - a[0], vy = b[1] - a[1], L = vx * vx + vy * vy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / L)) : 0;
  const x = a[0] + t * vx - p[0], y = a[1] + t * vy - p[1];
  return x * x + y * y;
}

/**
 * Nearest line within tol pixels. lines: [[key, [[x, y], ...]], ...] in screen pixels.
 * @returns {{key, px}|null} ties go to the first key in sort order
 */
export function nearestLine(p, lines, tol) {
  let best = null;
  for (const [key, pts] of lines) {
    let m = Infinity;
    if (pts.length === 1) m = (pts[0][0] - p[0]) ** 2 + (pts[0][1] - p[1]) ** 2;
    for (let i = 0; i < pts.length - 1; i++) m = Math.min(m, d2(p, pts[i], pts[i + 1]));
    const px = Math.sqrt(m);
    if (px <= tol && (!best || px < best.px || (px === best.px && String(key) < String(best.key)))) best = { key, px };
  }
  return best;
}

/** Nearest point within tol pixels. pts: [[key, [x, y]], ...]. */
export function nearestPoint(p, pts, tol) {
  let best = null;
  for (const [key, q] of pts) {
    const px = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (px <= tol && (!best || px < best.px)) best = { key, px };
  }
  return best;
}

/** Arabic POI type names (the same four kinds the importance score counts). */
export const POI_AR = { school: 'مدرسة أو كلية', hospital: 'مستشفى أو مركز صحي', market: 'سوق أو مركز تجاري', mosque: 'مسجد' };
