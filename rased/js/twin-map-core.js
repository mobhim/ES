// Pure logic for the twin layer on the SAHOOD risk map (rased/js/twin-map.js): colours by mode,
// the Arabic legend, line widths, which labels show at which zoom, label collision, neighbourhood
// classes for the real 940 reports, display names and pixel hit-testing. No DOM, no Leaflet:
// tested in tests/twin-map.test.mjs.

export const NO_DATA_AR = 'لا تتوفر بيانات بعد';

/** Zoom thresholds: neighbourhoods first, then streets, then points of interest. */
export const ZOOM = { cities: [0, 12], hoods: [12, 19], streets: [14, 19], pois: [15, 19], poiNames: [17, 19], sidewalks: [15, 19] };

export function visibleAt(zoom) {
  const on = (k) => zoom >= ZOOM[k][0] && zoom < ZOOM[k][1] + 1;
  return { cities: on('cities'), hoods: on('hoods'), streets: on('streets'), pois: on('pois'), poiNames: on('poiNames'), sidewalks: on('sidewalks') };
}

/** One vivid warm sequential ramp (pale yellow → orange → red → crimson) for importance and report
    counts, made to pop on the satellite imagery. Checked for adjacent-step separation under
    deutan/protan/tritan simulation (ΔE ≥ 8.7) and normal vision (≥ 15); every line also gets a dark
    casing, a glow and a width by class and importance, so colour is never the only cue. */
export const RAMP = ['#FFFBB8', '#FFC20E', '#FF7A00', '#E51E43', '#93104A'];
export const CASING = '#1B1410';
const GREY = '#8A8378'; // neutral: no real data

export const MODES = {
  importance: {
    ar: 'الأهمية',
    note_ar: 'تصنيف الطريق والمعالم القريبة من OpenStreetMap، بأوزان سياسة يعتمدها المهندس. السماكة تتبع التصنيف أيضًا.',
    classes: [
      { key: 'i1', ar: 'أقل من 30', color: RAMP[0], max: 30 },
      { key: 'i2', ar: '30–44', color: RAMP[1], max: 45 },
      { key: 'i3', ar: '45–59', color: RAMP[2], max: 60 },
      { key: 'i4', ar: '60–79', color: RAMP[3], max: 80 },
      { key: 'i5', ar: '80 فأكثر', color: RAMP[4], max: Infinity },
    ],
  },
  hoods: {
    ar: 'بلاغات 940 حسب الحي',
    note_ar: 'بلاغات الطرق والأرصفة الحقيقية لكل حي في الربع المختار. البلاغات على مستوى الحي — البيانات المفتوحة لا تتضمن إحداثيات.',
    classes: [
      { key: 'h0', ar: 'صفر بلاغات', color: 'transparent', max: 1 },
      { key: 'h1', ar: '1–9', color: RAMP[0], max: 10 },
      { key: 'h2', ar: '10–24', color: RAMP[1], max: 25 },
      { key: 'h3', ar: '25–49', color: RAMP[2], max: 50 },
      { key: 'h4', ar: '50–99', color: RAMP[3], max: 100 },
      { key: 'h5', ar: '100 فأكثر', color: RAMP[4], max: Infinity },
    ],
  },
  forecast: {
    ar: 'توقع الربع التالي حسب الحي',
    note_ar: 'درجة أولوية الطريق: ترتيب الأحياء حسب بلاغات الطرق المتوقعة في الربع التالي، من بيانات 940 الحقيقية. ليست مؤشر حالة الرصف (PCI)، والبلاغ ليس عيبًا مؤكدًا.',
    classes: [
      { key: 'high', ar: 'مرتفع: أعلى 20% توقعًا', color: RAMP[3] },
      { key: 'medium', ar: 'متوسط: بقية النصف الأعلى', color: RAMP[1] },
      { key: 'low', ar: 'منخفض: النصف الأدنى', color: RAMP[0] },
    ],
  },
  timing: {
    ar: 'توقيت الصيانة',
    note_ar: 'المستوى: حي. حالة نافذة الصيانة الوقائية بعد آخر إغلاق بلاغ حفر (إغلاق بلاغ بديل عن الإصلاح)، حتى آخر بيانات منشورة. إشارة توقيت، لا قرار.',
    classes: [
      { key: 'soon', ar: 'مفتوحة الآن أو خلال 4 أسابيع', color: RAMP[3] },
      { key: 'later', ar: 'تبدأ لاحقًا', color: RAMP[1] },
      { key: 'none', ar: 'لا نافذة خلال الأفق', color: '#7FB069' },
      { key: 'insufficient', ar: 'بيانات غير كافية (رمادي فاتح متقطع)', color: '#C9C2B6' },
    ],
  },
  priority: {
    ar: 'أولوية الصيانة',
    note_ar: 'من بلاغات راصد بموقع حقيقي وأهمية الطريق؛ ما لا بلاغ عليه رمادي.',
    classes: [
      { key: 'p1', ar: 'أولوية أولى', color: '#D62F45' },
      { key: 'p2', ar: 'أولوية ثانية', color: '#F7732A' },
      { key: 'p3', ar: 'أولوية ثالثة', color: '#FFB52E' },
      { key: 'p4', ar: 'متابعة', color: '#7FB069' },
    ],
  },
  flags: {
    ar: 'التغيّرات',
    note_ar: 'من بلاغات راصد بموقع حقيقي على هذا الجهاز؛ ما لا بلاغ عليه رمادي.',
    classes: [
      { key: 'recurring_failure', ar: 'انهيار متكرر', color: '#D62F45' },
      { key: 'growth', ar: 'اتساع أو تعمّق', color: '#F7732A' },
      { key: 'new_damage', ar: 'ضرر جديد', color: '#FFB52E' },
    ],
  },
};
export const DEFAULT_MODE = 'importance';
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

/** Class of a neighbourhood's timing state ('soon' | 'later' | 'none' | 'insufficient'); no pothole reports → NONE. */
export function timingClass(key) {
  return MODES.timing.classes.find((c) => c.key === key) || NONE;
}

/** Class of a neighbourhood's forecast tier ('high' | 'medium' | 'low'); anything else has no forecast. */
export function forecastClass(tier) {
  return MODES.forecast.classes.find((c) => c.key === tier) || NONE;
}

/** Arabic text of a forecast interval (its name and measured coverage come from the forecast file), or the honest absence of one. */
/**
 * «لماذا هنا؟» (Phase 4, prompt 5): a neighbourhood's rank explained with the numbers behind it, all from the files the
 * forecast uses: the average of its road (or lighting) reports over the previous quarters (the published method), the last
 * quarter and its direction, its rank among the neighbourhoods ranked, and how it moved against the previous frozen ranking
 * (data/real/forecast-why-940.json, ledger records 1 → 2). Trend rule (stated in docs/CLAIMS.md as well): the last quarter
 * against that average; within ±10% «ثابت», above «صاعد», below «نازل». Descriptive: no factor the model does not use,
 * and never a certainty that reports will happen.
 */
export const TREND_BAND = 0.10;
export function trendAr(last, avg) {
  if (!(avg > 0)) return last > 0 ? 'صاعد' : 'ثابت';
  const r = last / avg;
  return r > 1 + TREND_BAND ? 'صاعد' : r < 1 - TREND_BAND ? 'نازل' : 'ثابت';
}
export function rankMoveAr(rank, prev) {
  if (prev == null) return 'جديد في الترتيب';
  if (prev === rank) return 'بالترتيب نفسه';
  return prev > rank ? `تقدّم ${prev - rank}` : `تراجع ${rank - prev}`;
}
export function whyHereLines(f, why, cls, nounAr, hoods) {
  if (!f || !Array.isArray(f.q) || !f.q.length) return null;
  const q = f.q, n = q.length, avg = q.reduce((a, b) => a + b, 0) / n, last = q[n - 1];
  const qa = why?.quarters_ar?.length === n ? why.quarters_ar : null;
  const row = why?.classes?.[cls]?.rows?.[`${f.m}|${f.h}`];
  const fmt0 = (x) => Math.round(x).toLocaleString('en-US');
  const lines = [
    `متوسط بلاغات ${nounAr} في الأرباع السابقة: ${fmt0(avg)}${qa ? ` (${qa[0]} – ${qa[n - 1]}، ${n} أرباع)` : ` (${n} أرباع)`}`,
    `آخر ربع${qa ? ` (${qa[n - 1]})` : ''}: ${fmt0(last)}، والاتجاه: ${trendAr(last, avg)}`,
    `ترتيبه ${fmt0(f.rank)} بين ${fmt0(hoods)} حيًّا${row ? `؛ ${rankMoveAr(row.rank, row.prev_rank)}${row.prev_rank != null ? ` عن الترتيب السابق (${fmt0(row.prev_rank)})` : ''}` : ''}`,
  ];
  return { lines, scope_ar: why?.scope_ar || 'الترتيب مبني على البلاغات المفتوحة على مستوى الحي فقط', use_ar: why?.use_ar || 'يساعد على ترتيب جولات التفتيش',
    prev_ar: why?.previous ? `الترتيب السابق: مجمَّد في ${why.previous.frozen_ar} من بيانات حتى ${why.previous.cutoff_ar}.` : null };
}

export function intervalAr(f) {
  return f && f.lo != null && f.hi != null ? `⁦${f.lo}–${f.hi}⁩` : 'لا نطاق: أعداد غير كافية';
}

/** Class of a neighbourhood's real road-report count (null = no real data, never a guess). */
export function hoodClass(count) {
  if (!Number.isFinite(count)) return NONE;
  const cl = MODES.hoods.classes;
  return cl.find((c) => count < c.max) || cl[cl.length - 1];
}

/** Line width: by OSM class (motorway … tertiary, footway), widened by importance, scaled by zoom.
    Main roads draw thick, local roads thin. */
export function weightFor(clsIdx, zoom, importance = null) {
  const base = [5, 4.6, 3.8, 3, 2.2, 1.8][clsIdx] ?? 2.2;
  const imp = Number.isFinite(importance) ? 0.7 + 0.7 * Math.min(1, Math.max(0, importance / 100)) : 0.85;
  const z = zoom >= 16 ? 1.45 : zoom >= 15 ? 1.25 : zoom <= 11 ? 0.7 : zoom <= 12 ? 0.85 : 1;
  return Math.round(base * imp * z * 10) / 10;
}

/** Municipality totals per quarter (hundreds to thousands): their own breaks on the same ramp. */
export const MUNI_CLASSES = [
  { key: 'm1', ar: '1–249', color: RAMP[0], max: 250 },
  { key: 'm2', ar: '250–499', color: RAMP[1], max: 500 },
  { key: 'm3', ar: '500–999', color: RAMP[2], max: 1000 },
  { key: 'm4', ar: '1,000–1,999', color: RAMP[3], max: 2000 },
  { key: 'm5', ar: '2,000 فأكثر', color: RAMP[4], max: Infinity },
];
export function muniClass(count) {
  if (!Number.isFinite(count)) return NONE;
  if (count < 1) return MODES.hoods.classes[0];
  return MUNI_CLASSES.find((c) => count < c.max) || MUNI_CLASSES[MUNI_CLASSES.length - 1];
}

/** Circle diameter in pixels: area grows with the count (square root), within readable bounds. */
export function circleSize(count, kind = 'hood') {
  const n = Math.max(0, Number(count) || 0);
  return kind === 'muni' ? Math.round(Math.min(78, 34 + Math.sqrt(n) * 0.75)) : Math.round(Math.min(56, 24 + Math.sqrt(n) * 2.2));
}
/** Text on a dark or light circle: dark text on the pale steps, white on the dark ones. */
export const inkOn = (color) => ([RAMP[0], RAMP[1], RAMP[2]].includes(color) ? '#1B1410' : '#FFFFFF');

/** The legend for a mode: its classes, then the neutral «no data» entry. */
export function legend(mode) {
  return [...MODES[mode].classes, NONE];
}

/** «طريق محلي رئيسي · حي النعاثل» for an unnamed segment; never «بلا اسم». */
export function segmentName(name, clsKey, place, classLabels) {
  if (name) return name;
  return `${(classLabels && classLabels[clsKey]) || 'طريق'} · ${place || 'الأحساء'}`;
}

/** Group unnamed list items under their place; named ones keep their own line. items: [{name, place, ...}]. */
export function groupByPlace(items) {
  const named = [], groups = new Map();
  for (const it of items) {
    if (it.name) { named.push(it); continue; }
    const k = it.place || 'الأحساء';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(it);
  }
  return { named, groups: [...groups.entries()].map(([place, list]) => ({ place, list })) };
}

/**
 * Label collision: keep the highest-priority labels whose boxes do not overlap any kept box.
 * items: [{key, prio (higher first), box: [x1, y1, x2, y2]}] in screen pixels; pad grows each box.
 * Returns the set of keys to show. Stable: equal priorities keep their input order.
 */
export function cullLabels(items, pad = 3) {
  const kept = [], show = new Set();
  const order = items.map((it, i) => [it, i]).sort((a, b) => (b[0].prio - a[0].prio) || (a[1] - b[1]));
  for (const [it] of order) {
    const [x1, y1, x2, y2] = it.box;
    const a = [x1 - pad, y1 - pad, x2 + pad, y2 + pad];
    if (kept.some((k) => a[0] < k[2] && a[2] > k[0] && a[1] < k[3] && a[3] > k[1])) continue;
    kept.push(a);
    show.add(it.key);
  }
  return show;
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

/** Point in polygon (rings of [lat, lon]; the first ring is the outer one, holes are not used). */
export function inRings(lat, lon, rings) {
  let inside = false;
  for (const ring of rings || []) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [yi, xi] = ring[i], [yj, xj] = ring[j];
      if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi || 1e-15) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Arabic POI type names (the same four kinds the importance score counts). */
export const POI_AR = { school: 'مدرسة أو كلية', hospital: 'مستشفى أو مركز صحي', market: 'سوق أو مركز تجاري', mosque: 'مسجد' };
