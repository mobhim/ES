// The map view: reports saved on this device with a real GPS location, merged into cases by
// js/cases.js and shown as severity pins and a priority table. Real data only: no synthetic reports.
import { SlippyMap } from './map.js';
import { mergeReports } from './cases.js';
import { myReports } from './device-store.js';
import { SEVERITY_AR } from './rules.js';
import { PENDING_INSPECTOR_AR } from './plausibility.js';
import { fmtRange } from './report.js';

export const RADIUS_M = 8;
const HOFUF = [25.385, 49.585];
let map = null, demoPromise = null;

/** Reports with a real GPS fix (never an example photo's or a demo location). */
export const isRealLocation = (r) => r.location_source === 'gps' && !r.demo_location && !r.demo && Number.isFinite(r.lat) && Number.isFinite(r.lon);

export async function allReports() {
  return myReports().filter(isRealLocation).map((r) => ({ ...r, mine: true }));
}

/** Arabic counted noun: forms = [one, two, few (3–10), many (11+)], e.g. بلاغ/بلاغان/بلاغات/بلاغًا. */
export function countAr(n, [one, two, few, many]) {
  if (n === 1) return one;
  if (n === 2) return two;
  return `${n} ${n % 100 >= 3 && n % 100 <= 10 ? few : many}`;
}
export const REPORTS_AR = ['بلاغ واحد', 'بلاغان', 'بلاغات', 'بلاغًا'];
export const CASES_AR = ['حالة واحدة', 'حالتان', 'حالات', 'حالة'];

export function priorityAr(p) { return p >= 30 ? 'عاجلة' : p >= 20 ? 'مرتفعة' : p >= 10 ? 'متوسطة' : 'منخفضة'; }
// a case's severity is its reports' counted severity (the inspector's choice); none chosen yet = pending
const sevAr = (s) => (s && s !== 'below' ? SEVERITY_AR[s] : PENDING_INSPECTOR_AR);
const dateAr = (iso) => new Date(iso).toLocaleDateString('ar-SA-u-nu-latn-ca-gregory', { day: 'numeric', month: 'short' });

/** Cases with their reports resolved. */
export async function currentCases() {
  const reports = await allReports();
  const byId = new Map(reports.map((r) => [r.id, r]));
  return mergeReports(reports, RADIUS_M).map((c) => {
    const reps = c.reports.map((id) => byId.get(id)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
    return { ...c, reps, title: reps.find((r) => r.title_ar)?.title_ar || 'بلاغ', mine: reps.some((r) => r.mine), latest: reps[0]?.created_at };
  });
}

function detail(c) {
  const box = document.querySelector('#caseDetail');
  box.hidden = false;
  const est = c.reps.find((r) => r.estimate?.max_depth_cm)?.estimate;
  const lines = [
    ['cd-title', `${c.title}${c.mine ? ' · من هذا الجهاز' : ''}`],
    ['', `الخطورة: ${sevAr(c.severity)} · الأولوية ${priorityAr(c.priority)} (${c.priority})`],
    ['', c.count > 1 ? `حالة واحدة مدموجة من ${countAr(c.count, REPORTS_AR)} ضمن ${RADIUS_M} م، فارتفعت أولويتها.` : 'بلاغ واحد.'],
    ['', est ? `آخر تقدير لأقصى عمق: ${fmtRange({ lo: est.max_depth_cm[0], hi: est.max_depth_cm[2] }, 1)} سم (تقديري).` : 'لا تقدير للعمق.'],
    ['muted', `آخر بلاغ: ${dateAr(c.latest)} · محفوظ على هذا الجهاز بموقع GPS حقيقي`],
  ];
  box.replaceChildren(...lines.map(([cls, t]) => { const p = document.createElement('p'); if (cls) p.className = cls; p.textContent = t; return p; }));
}

export async function openMap() {
  const el = document.querySelector('#rmap'); // #map is the SAHOOD risk map's own element
  const cases = await currentCases();
  if (!map) {
    map = new SlippyMap(el, { center: HOFUF, zoom: 13, minZoom: 10, maxZoom: 18, onPin: (p) => detail(p.c) });
    el.querySelectorAll('[data-zoom]').forEach((b) => b.addEventListener('click', () => map.zoomBy(+b.dataset.zoom)));
  }
  map.setPins(cases.map((c) => ({
    lat: c.lat, lon: c.lon, severity: c.severity || 'none', count: c.count, mine: c.mine, c,
    label: `${c.title}: خطورة ${sevAr(c.severity)}، ${c.count} بلاغ، أولوية ${priorityAr(c.priority)}`,
  })));
  map.fit(cases);
  const tb = document.querySelector('#casesTable tbody');
  tb.replaceChildren(...cases.map((c) => {
    const tr = document.createElement('tr'); tr.dataset.sev = c.severity || 'none';
    const cell = (t) => { const td = document.createElement('td'); td.textContent = t; return td; };
    const loc = document.createElement('td'), b = document.createElement('button');
    b.type = 'button'; b.className = 'linklike'; b.textContent = c.title + (c.mine ? ' · جهازي' : '');
    b.addEventListener('click', () => { map.focus(c.lat, c.lon, 17); detail(c); el.scrollIntoView({ block: 'center' }); });
    loc.append(b);
    const pr = cell(`${priorityAr(c.priority)} · ${c.priority}`);
    tr.append(pr, loc, cell(sevAr(c.severity)), cell(String(c.count)), cell(dateAr(c.latest)));
    return tr;
  }));
  const merged = cases.filter((c) => c.count > 1);
  const total = cases.reduce((a, c) => a + c.count, 0);
  document.querySelector('#casesNote').textContent = cases.length
    ? `${countAr(cases.length, CASES_AR)} من ${countAr(total, REPORTS_AR)}؛ المدموجة من بلاغات متكررة: ${merged.length}.`
    : 'لا تتوفر بيانات بعد — يظهر هنا كل بلاغ تحفظه من الفحص بموقع GPS حقيقي.';
}
