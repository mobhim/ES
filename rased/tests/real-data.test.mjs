// Real data only on the SAHOOD page: no simulated values in what the page loads, the 940 report
// layer agrees with the Amanah's published totals, and nothing says «بلا اسم».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { reportsAr } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const js = (rel, key) => { const s = readFileSync(new URL(rel, ES), 'utf8'); assert.ok(s.startsWith(`window.${key}=`)); return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)); };
const MODEL = js('data/model_output.js', 'MODEL');
const SEGS = js('data/segments.js', 'SEGS');
const pub = JSON.parse(readFileSync(new URL('data/real/area_open_data.json', ES), 'utf8'));
const HL = JSON.parse(readFileSync(new URL('rased/twin/v1/SA-04/alahsa/hoods-940.json', ES), 'utf8'));
const html = readFileSync(new URL('index.html', ES), 'utf8');
const sum = (a) => a.reduce((s, x) => s + x, 0);
const QK = (q) => `Q${q.slice(-1)}-${q.slice(2, 4)}`; // 2025-q1 → Q1-25

test('window.MODEL: real figures only; every simulated key the locked code reads is empty', () => {
  assert.equal(MODEL.real_only, true);
  for (const k of ['weeks', 'districts', 'alerts', 'contractors', 'recs', 'hoods', 'importance']) assert.deepEqual(MODEL[k], [], k);
  assert.deepEqual(MODEL.causes, {});
  for (const k of ['metrics', 'materials', 'surv', 'optim', 'sev']) assert.equal(MODEL[k], null, k);
  assert.equal(MODEL.roads, false);
  assert.deepEqual(MODEL.kpi, { pred30: 0, pred_hist: [], last_actual: 0, repeat: 0, repeat_prev: 0, repeat_hist: [], recall5: null });
  assert.equal(MODEL.network.segments, 5383);
  assert.match(MODEL.network.source, /OpenStreetMap/);
});

test('open data in MODEL reproduces the published totals', () => {
  const o = MODEL.open_data;
  o.quarters.forEach((q, i) => {
    assert.equal(o.reports_by_quarter[i], pub.reports_940_total_by_quarter[QK(q)], q);
    assert.equal(o.road_by_quarter[i], pub.road_reports_by_quarter[QK(q)], q);
  });
  for (const [m, arr] of Object.entries(pub.road_reports_by_municipality_quarter)) assert.deepEqual(o.munis[m].road, arr, m);
  const excavationRelated = ['تعديات ومخالفات في تنفيذ الحفريات', 'حفريات خدمات غير مؤمنة', 'هبوط مسار حفرية خدمات', 'تاخر في اغلاق الحفريات'];
  assert.equal(sum(excavationRelated.map((k) => o.road_subtypes_2026[k] || 0)), pub.road_subtypes_2026['مرتبطة بالحفريات']);
  assert.equal(o.road_subtypes_2026['اصلاح الحفر و صيانة المطبات'], pub.road_subtypes_2026['اصلاح الحفر و صيانة المطبات']);
  assert.equal(Math.round(sum(Object.values(o.munis).map((v) => sum(v.exc)))) + o.excavation_unplaced, pub.excavation_total.permits);
  assert.ok(o.excavation_unplaced >= 0 && o.excavation_unplaced < 20, 'only a handful of permits fall outside the published quarters');
  const lf = o.quarters.indexOf(o.last_full_quarter);
  // no quarter is marked incomplete (owner, 2026-12-02): 2026-Q3 covers every day; its lower volume is stated per class
  assert.equal(o.partial, null); assert.equal(lf, o.quarters.length - 1);
  assert.match(o.q3_note_ar, /41% .*44% .*90%/); assert.ok(!o.quarters_ar.some((x) => /ناقص/.test(x)));
  for (let i = 1; i < o.hoods_rising.length; i++) {
    const a = o.hoods_rising[i - 1], b = o.hoods_rising[i];
    assert.ok(a.last - a.mean >= b.last - b.mean, 'rising list is sorted by increase');
    assert.ok(b.mean >= 10);
  }
});

test('elevation: Copernicus DEM GLO-90 for every segment; the map shows it in whole metres; low spots by the published rule', () => {
  assert.equal(MODEL.geo.elev_source, 'Copernicus DEM GLO-90');
  assert.match(MODEL.note_ar, /Copernicus DEM GLO-90/); assert.doesNotMatch(MODEL.note_ar, /Open-Meteo/);
  const ev = readFileSync(new URL('data/elevation.csv', ES), 'utf8').trim().split(/\r?\n/).slice(1).map((l) => Number(l.split(',')[1]));
  assert.equal(ev.length, 5383); assert.equal(MODEL.geo.elev_n, 5383);
  assert.equal(Math.round(Math.min(...ev)), MODEL.geo.elev_min); assert.equal(Math.round(Math.max(...ev)), MODEL.geo.elev_max);
  for (const r of SEGS.rows) assert.ok(Number.isInteger(r[7]) && r[7] >= MODEL.geo.elev_min && r[7] <= MODEL.geo.elev_max);
  assert.ok(MODEL.geo.low_spots > 0 && MODEL.geo.low_spots < 5383);
  assert.doesNotMatch(readFileSync(new URL('ml/fetch_geo.py', ES), 'utf8'), /api\.open-meteo\.com/);
});

test('window.SEGS: geometry and names only; no simulated risk, probability or PCI; no «بدون اسم»', () => {
  assert.equal(SEGS.rows.length, 5383);
  for (const r of SEGS.rows) { assert.equal(r[1], 0); assert.equal(r[2], null); assert.equal(r[3], null); }
  assert.ok(!SEGS.names.some((n) => /بدون اسم|بلا اسم/.test(n)));
  for (const i of SEGS.unnamed) assert.match(SEGS.names[i], /^طريق /);
});

test('index.html: the demo constants are empty; no demo chip text; the real-data module fills the rest', () => {
  for (const re of [/const WEEKS=\[\];/, /const A=\[\];/]) assert.match(html, re);
  for (const re of [/const K=/, /const R=\[/]) assert.doesNotMatch(html, re, 'contractor and recommendation data removed with their sections');
  assert.doesNotMatch(html, /risk:\d/, 'no simulated risk in the district constants');
  assert.doesNotMatch(html, /"risk": ?\d/, 'no simulated risk in window.REAL');
  assert.doesNotMatch(html, /بيانات تجريبية/);
  assert.match(html, /:not\(\.sh-done\)\{visibility:hidden\}/, 'containers stay hidden until real data fills them');
  assert.doesNotMatch(readFileSync(new URL('summary.html', ES), 'utf8'), /محاكاة|الأعلى خطورة في النموذج/);
});

test('940 by neighbourhood: counts add up, nothing spread to streets, the match rate is stated', () => {
  const all = [...HL.hoods, ...HL.unmatched];
  assert.equal(sum(all.map((h) => sum(h.road))), HL.match.road_reports_with_hood);
  assert.equal(sum(HL.hoods.map((h) => sum(h.road))), HL.match.road_reports_matched);
  assert.equal(HL.match.road_reports_total, sum(MODEL.open_data.road_by_quarter));
  assert.ok(HL.match.road_reports_with_hood <= HL.match.road_reports_total);
  assert.equal(HL.match.hoods_matched, HL.hoods.length);
  assert.equal(HL.match.hoods_polygon + HL.match.hoods_point, HL.hoods.length);
  assert.ok(Math.abs(HL.match.rate_reports - HL.match.road_reports_matched / HL.match.road_reports_with_hood) < 0.001);
  for (const [m, v] of Object.entries(MODEL.open_data.munis)) {
    v.road.forEach((n, qi) => assert.ok(sum(all.filter((h) => h.muni === m).map((h) => h.road[qi])) <= n, `${m} ${qi}`));
  }
  for (const h of HL.hoods) {
    assert.ok(h.name && h.muni && /^[nwr]\d+$/.test(h.osm));
    assert.equal(h.road.length, HL.quarters.length);
    if (h.kind === 'polygon') for (const r of h.rings) assert.deepEqual(r[0], r[r.length - 1], `${h.name} ring closed`);
    else assert.equal(h.rings, null);
  }
  assert.equal(HL.no_xy_ar, 'البلاغات على مستوى الحي — البيانات المفتوحة لا تتضمن إحداثيات');
  assert.equal(HL.source_ar, 'المصدر: المنصة الوطنية للبيانات المفتوحة — أمانة الأحساء');
  assert.match(HL.attribution, /OpenStreetMap/);
  assert.ok(!('segments' in HL) && !HL.hoods.some((h) => 'streets' in h), 'reports are never assigned to streets');
  // boundary-less neighbourhoods are drawn only at their municipality's centre: every such municipality has one
  const noCentre = new Set(HL.muni_no_centre.map((x) => x.muni));
  for (const m of new Set(HL.unmatched.map((h) => h.muni)).values()) {
    if (!HL.munis[m]) continue;
    assert.ok((Array.isArray(HL.muni_ll[m]) && HL.muni_ll[m].length === 2) || noCentre.has(m), `${m}: a real centre, or listed without one`);
    if (HL.muni_ll[m]) assert.match(HL.muni_ll_source[m], /^(page|OpenStreetMap n\d+)$/, m);
  }
  assert.ok(HL.unmatched.every((h) => !('pt' in h) && !('rings' in h)), 'no invented location for an unmatched neighbourhood');
});

test('simulated data files are gone; assets.csv keeps only real columns', () => {
  for (const f of ['reports.csv', 'maintenance.csv', 'state_now.csv', 'panel.csv', 'pci_monthly.csv']) {
    assert.ok(!existsSync(new URL(`data/${f}`, ES)), `data/${f} deleted`);
  }
  const head = readFileSync(new URL('data/assets.csv', ES), 'utf8').replace(/^﻿/, '').split(/\r?\n/)[0].split(',');
  for (const c of ['age', 'gw_depth', 'traffic', 'material_test', 'compaction_test', 'installer', 'mix', 'base_mat', 'supplier']) assert.ok(!head.includes(c), c);
  for (const c of ['asset_id', 'way_id', 'osm_name', 'cls', 'district', 'length_m', 'lat', 'lon', 'hood']) assert.ok(head.includes(c), c);
  const gi = readFileSync(new URL('.gitignore', ES), 'utf8');
  for (const f of ['reports.csv', 'maintenance.csv', 'state_now.csv', 'panel.csv', 'pci_monthly.csv']) assert.match(gi, new RegExp(`^data/${f.replace('.', '\\.')}$`, 'm'));
});

test('Arabic count nouns', () => {
  assert.deepEqual([1, 2, 3, 10, 11, 198].map(reportsAr), ['بلاغ', 'بلاغان', 'بلاغات', 'بلاغات', 'بلاغًا', 'بلاغًا']);
});
