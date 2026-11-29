// Duplicate merging and case priority, shared rule with the server (ES-rased
// backend/rased/geo.py; tests/test_parity.py runs both). Pure functions.
//
// Reports within `radiusM` metres of a case join it (greedy, in time order, nearest case
// first). A case's severity is the worst of its reports; its priority is
//   10 × severity rank (none 0, low 1, medium 2, high 3) + 4 × log2(number of reports),
// so severity leads and every doubling of repeat reports adds 4 points.

export const SEV_RANK = { none: 0, below: 0, low: 1, medium: 2, high: 3 };
const R = 6371008.8;

export function haversineM(lat1, lon1, lat2, lon2) {
  const t = Math.PI / 180, p1 = lat1 * t, p2 = lat2 * t, dp = p2 - p1, dl = (lon2 - lon1) * t;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

const rank = (s) => SEV_RANK[s] ?? 0;
export function priority(top, count) {
  const v = rank(top) * 10 + 4 * Math.log2(Math.max(1, count));
  return Math.floor(v * 10 + 0.5) / 10;
}
const worse = (a, b) => (rank(a) >= rank(b) ? a : b);

/** reports: [{id, lat, lon, severity, created_at}] → cases sorted by priority. */
export function mergeReports(reports, radiusM = 8) {
  const cases = [];
  const sorted = [...reports].sort((a, b) => ((a.created_at || '') < (b.created_at || '') ? -1 : (a.created_at || '') > (b.created_at || '') ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const rep of sorted) {
    let best = null, bestD = null;
    for (const c of cases) {
      const d = haversineM(rep.lat, rep.lon, c.lat, c.lon);
      if (d <= radiusM && (bestD === null || d < bestD)) { best = c; bestD = d; }
    }
    if (!best) {
      cases.push({ id: rep.id, lat: rep.lat, lon: rep.lon, count: 1, severity: rep.severity ?? null, reports: [rep.id] });
    } else {
      const n = best.count;
      best.lat = (best.lat * n + rep.lat) / (n + 1);
      best.lon = (best.lon * n + rep.lon) / (n + 1);
      best.count = n + 1;
      best.severity = worse(best.severity, rep.severity ?? null);
      best.reports.push(rep.id);
    }
  }
  for (const c of cases) c.priority = priority(c.severity, c.count);
  return cases.sort((a, b) => b.priority - a.priority || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
