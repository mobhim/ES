// The central database summary the page shows (data/real/central-db.json, built by ES-rased scripts/central/build_db.py)
// and the forecasts for the three asset classes: real counts that add up to the published files, the tables that wait
// for the Amanah's records shown empty, and each class published with the verdict its own test supports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forecastHtml, centralHtml, FC_CLASSES } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, ES), 'utf8'));
const DB = read('data/real/central-db.json'), FC = read('data/real/forecast-940.json'), pub = read('data/real/area_open_data.json');
const T = Object.fromEntries(DB.tables.map((t) => [t.table, t]));
const sum = (a) => a.reduce((s, x) => s + x, 0);

test('central database: every 940 report of every category, equal to the published totals', () => {
  const total = sum(Object.values(pub.reports_940_total_by_quarter));
  assert.equal(T.report_940.rows, total);
  assert.equal(DB.reports.total, total);
  const q = DB.reports.by_class_quarter;
  assert.deepEqual(q.roads, Object.values(pub.road_reports_by_quarter));
  assert.equal(sum(q.roads) + sum(q.lighting) + sum(q.other), total);          // primary classes are exclusive
  assert.deepEqual(q.sidewalks.slice(0, 4), [0, 0, 0, 0], 'no sidewalk category before 2026');
  assert.equal(T.permit.rows, pub.excavation_total.permits);
  assert.equal(DB.reports.with_neighbourhood + sum(Object.values(DB.reports.exclusions)), total, 'every row is linked or carries its reason');
});

test('central database: tables that wait for the Amanah are present and empty, with what fills them', () => {
  for (const k of ['maintenance_record', 'contractor', 'rased_case', 'rased_audit_step']) {
    assert.equal(T[k].rows, 0, k);
    assert.ok(T[k].empty_why_ar && T[k].empty_why_ar.length > 10, k);
  }
  for (const k of ['report_940', 'category', 'permit', 'hood', 'osm_segment', 'climate_day', 'municipality', 'asset_class']) assert.ok(T[k].rows > 0, k);
});

test('central database: climate has a named public source and covers the report period', () => {
  const c = DB.sources.find((s) => s.source_id === 'climate');
  assert.match(c.publisher, /CHIRPS v3/); assert.match(c.url, /chc\.ucsb\.edu/); assert.doesNotMatch(c.publisher, /Open-Meteo/);
  assert.ok(DB.climate.from <= '2025-01-01' && DB.climate.to >= '2026-09-30');
  assert.equal(DB.climate.months_2025_2026.length, 21);
  for (const m of DB.climate.months_2025_2026) assert.ok(m.rain_mm >= 0 && (m.tmax_mean_c === null || (m.tmax_mean_c > 10 && m.tmax_mean_c < 55)));   // null until ERA5-Land
});

test('central database on the page: tables, empty state, class rules, climate source', () => {
  const h = centralHtml(DB);
  assert.match(h, /قاعدة البيانات المركزية/);
  assert.ok(h.includes(T.report_940.rows.toLocaleString('en-US')));
  assert.equal((h.match(/class="sh-empty"/g) || []).length, 4);
  assert.match(h, /لا تُنشأ أسماء مقاولين/);
  assert.match(h, /CHIRPS v3/); assert.match(h, /chc\.ucsb\.edu/);
  for (const c of DB.asset_classes.filter((x) => x.class_id !== 'other')) assert.ok(h.includes(c.rule_ar.replace(/&/g, '&amp;')), c.class_id);
});

test('forecast: three asset classes, each with the verdict its own test supports', () => {
  assert.deepEqual(FC.class_order, ['road', 'lighting', 'sidewalk']);
  assert.deepEqual(FC_CLASSES.map(([k]) => k), FC.class_order);
  const L = FC.classes.lighting, S = FC.classes.sidewalk;
  assert.equal(L.class, 'lighting'); assert.equal(L.target, FC.target);
  assert.deepEqual(L.backtest.quarters, FC.backtest.quarters);
  for (const k of ['mae', 'spearman', 'precision_at_k', 'recall_at_k', 'pr_auc']) assert.equal(L.backtest.published[k], L.backtest.models[L.method][k], k);
  if (!L.model_beats_baseline) assert.ok(['last', 'avg_all', 'avg_2'].includes(L.method));
  assert.ok(L.backtest.prob.brier < L.backtest.prob.brier_climatology);
  assert.equal(L.hoods_list.length, L.hoods);
  assert.ok(L.hoods_list.every((h) => h.factors.every((f) => !/تصريح حفر/.test(f.ar))), 'no excavation signal on a lighting forecast');
  // sidewalks: not trainable, two baseline tests (Jan-Sep 2026), low confidence, no interval and no tier
  assert.equal(S.trainable, false); assert.equal(S.months_available, 9);
  assert.deepEqual(S.backtest.quarters, ['2026-q2', '2026-q3']);
  assert.match(S.verdict_ar, /لا تكفي/);
  assert.ok(S.hoods_list.length > 0 && S.hoods_list.every((h) => h.conf === 'low' && h.tier === undefined && h.lo === undefined && h.q.length === 3));
  assert.ok(S.backtest.published.spearman < 0.5, 'a weak result is published as weak');
});

test('forecast on the page: class chips; lighting numbers; sidewalks say plainly that the data is not enough', () => {
  const road = forecastHtml(FC, (h) => h.k, 'road'), light = forecastHtml(FC, (h) => h.k, 'lighting'), side = forecastHtml(FC, (h) => h.k, 'sidewalk');
  for (const h of [road, light, side]) assert.equal((h.match(/data-fc-class="/g) || []).length, 3);
  assert.match(road, /data-class="road"/); assert.match(road, /aria-pressed="true" data-fc-class="road"/);
  assert.match(light, /ترتيب أولوية الأحياء: بلاغات الإنارة/); assert.ok(light.includes(FC.classes.lighting.backtest.published.spearman.toFixed(2)));
  assert.ok(light.includes(FC.classes.lighting.backtest.wape_note_ar));
  assert.match(light, /ليست قياسًا لحالة الأعمدة/); assert.ok(!/PCI/.test(light));
  assert.match(side, /لا تكفي لتنبؤ يُعتمد عليه/); assert.match(side, /هذه الأرقام ضعيفة/);
  assert.ok(side.includes(FC.classes.sidewalk.backtest.published.spearman.toFixed(2)));
  assert.ok(!/sh-tier/.test(side), 'no risk tiers for sidewalks');
});
