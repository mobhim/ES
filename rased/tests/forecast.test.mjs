// The next-quarter forecast the risk map shows (data/real/forecast-940.json, built by ES-rased
// scripts/forecast/build_forecast.py from the original 940 files): internally consistent, tied to the
// neighbourhood layer, honest about which method is published, and never called a PCI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../js/twin-map-core.js';
import { forecastHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const FC = JSON.parse(readFileSync(new URL('data/real/forecast-940.json', ES), 'utf8'));
const HL = JSON.parse(readFileSync(new URL('rased/twin/v1/SA-04/alahsa/hoods-940.json', ES), 'utf8'));
const BASELINES = ['last', 'avg_all', 'avg_2'];

test('forecast: one row per neighbourhood, ranked by the forecast, tiers and scores follow the rank', () => {
  const L = FC.hoods_list;
  assert.equal(L.length, FC.hoods);
  assert.deepEqual(L.map((h) => h.rank), L.map((_, i) => i + 1));
  for (let i = 1; i < L.length; i++) assert.ok(L[i - 1].pred >= L[i].pred, `rank ${i}`);
  assert.equal(L.filter((h) => h.tier === 'high').length, FC.k);
  assert.equal(FC.k, Math.ceil(FC.top_share * FC.hoods));
  assert.equal(L[0].score, 100);
  assert.equal(L.at(-1).score, 0);
  for (const h of L) {
    assert.ok(['high', 'medium', 'low'].includes(h.tier) && ['high', 'medium', 'low'].includes(h.conf));
    assert.ok(h.pred >= 0 && h.p_hot >= 0 && h.p_hot <= 1 && h.score >= 0 && h.score <= 100);
    if (h.lo != null) assert.ok(h.lo <= h.pred + 0.5 && h.pred - 0.5 <= h.hi, `${h.h}: ${h.lo} ≤ ${h.pred} ≤ ${h.hi}`);
    assert.equal(h.q.length, 6);
    assert.ok(h.q.reduce((s, x) => s + x, 0) > 0, `${h.h}: a forecast needs past road reports`);
    assert.ok(h.factors.length >= 1 && h.factors.every((f) => f.ar && ['base', 'up', 'down'].includes(f.dir)));
    if (h.conf === 'low') assert.ok(h.conf_why.length >= 1, `${h.h}: low confidence states why`);
  }
});

test('forecast: neighbourhoods on the map are the same ones as in the 940 layer, with the same counts', () => {
  const onMap = FC.hoods_list.filter((h) => h.k != null);
  assert.ok(onMap.length >= 90);
  for (const h of onMap) {
    const m = HL.hoods[h.k];
    assert.equal(m.osm, h.osm);
    assert.equal(m.muni, h.m);
    assert.deepEqual(m.road.slice(0, 6), h.q, h.h);
  }
  assert.equal(new Set(onMap.map((h) => h.k)).size, onMap.length);
});

test('forecast: the published method is the one the backtest supports, stated honestly', () => {
  const b = FC.backtest;
  // 2026-Q3 is published incomplete: the target is 2026-Q4, one unseen quarter after the cutoff, tested with that gap
  assert.deepEqual(b.quarters, ['2026-q1', '2026-q2']);
  assert.equal(FC.target, '2026-q4');
  assert.equal(FC.data_cutoff, '2026-06-30'); assert.match(FC.issued, /^2026-\d\d-\d\d$/); assert.equal(FC.gap_months, 3);
  for (const d of [FC, FC.classes.lighting, FC.classes.sidewalk]) {
    assert.equal(d.target, FC.target); assert.equal(d.issue_ar, FC.issue_ar);
  }
  assert.match(FC.issue_ar, /صدر في/); assert.match(FC.issue_ar, /بيانات حتى/); assert.match(FC.issue_ar, /الربع الرابع 2026/);
  assert.match(FC.q3_status_ar, /ناقص/);
  const pub = b.models[FC.method];
  for (const k of ['mae', 'spearman', 'precision_at_k']) assert.equal(b.published[k], pub[k], k);
  if (!FC.model_beats_baseline) {
    assert.ok(BASELINES.includes(FC.method), 'no winner: a baseline is published');
    // no learned model is better on error, rank and precision together
    for (const k of ['poisson', 'negbin', 'gbm']) {
      const m = b.models[k], bb = BASELINES.map((x) => b.models[x]);
      const wins = m.mae < Math.min(...bb.map((x) => x.mae)) && m.spearman > Math.max(...bb.map((x) => x.spearman)) && m.precision_at_k >= Math.max(...bb.map((x) => x.precision_at_k));
      assert.equal(wins, false, k);
    }
  } else assert.ok(!BASELINES.includes(FC.method));
  for (const m of Object.values(b.models)) for (const k of ['spearman', 'precision_at_k', 'recall_at_k', 'pr_auc']) assert.ok(m[k] > 0 && m[k] <= 1);
  assert.ok(b.prob.brier < b.prob.brier_climatology, 'the probability beats a constant base rate');
  for (const c of b.interval_coverage) assert.ok(c.coverage > 0.6 && c.coverage <= 1);
  assert.ok(FC.limits_ar.some((x) => /ليس عيبًا مؤكدًا/.test(x)) && FC.limits_ar.some((x) => /الحي لا المقطع/.test(x)));
  assert.ok(FC.missing_ar.length >= 4);
});

test('map: the forecast colouring has three tiers and a neutral class for no forecast', () => {
  assert.equal(C.forecastClass('high').key, 'high');
  assert.equal(C.forecastClass(undefined), C.NONE);
  assert.match(C.MODES.forecast.note_ar, /ليست مؤشر حالة الرصف \(PCI\)/);
  assert.ok(C.intervalAr({ lo: 3, hi: 9 }).includes('3–9'));
  assert.match(C.intervalAr({ lo: null, hi: null }), /لا نطاق/);
});

test('side panel: real backtest numbers, the verdict as tested, and an honest empty state', () => {
  const h = forecastHtml(FC, (x) => x.k);
  assert.match(h, /ما دقة التوقع؟/);
  assert.ok(h.includes(FC.backtest.published.mae.toFixed(1)));
  assert.ok(h.includes(`${Math.round(FC.backtest.published.precision_at_k * 100)}%`));
  if (!FC.model_beats_baseline) assert.ok(h.includes('اختبرنا نماذج تعلّم آلة متعددة على أرباع لم تدخل التدريب، ونُشر الأدق، وهو المتوسط التاريخي. النماذج الأعقد تحتاج سجلات صيانة أكثر لتتفوق.'));
  assert.ok(!/الذكاء الاصطناعي (يتنبأ|يتوقع)|يتنبأ الذكاء/.test(h), 'the page never says AI does the forecasting');
  // the three checks: error against volume (WAPE, mean reports), the simplest baseline, the creation dates
  const p = FC.backtest.published, v = FC.backtest.vs_last, d = FC.date_check;
  assert.ok(Math.abs(p.wape - p.mae / p.mean_actual) < 0.05 && p.wape > 0 && p.wape < 1);
  assert.ok(h.includes(`${Math.round(p.wape * 100)}%`) && h.includes(p.mean_actual.toFixed(1)));
  assert.deepEqual(v.last.mae, FC.backtest.models.last.mae);
  assert.ok(Math.abs(v.mae_cut_pct - 100 * (1 - p.mae / v.last.mae)) < 0.11 && v.mae_cut_pct > 0);
  assert.match(h, /الربع السابق فقط/); assert.ok(h.includes(v.last.mae.toFixed(2)));
  assert.equal(d.all_ok, true); assert.equal(d.files_checked, 7);
  assert.ok(Math.abs(d.ambiguous_share_2025_q1_q3 - d.expected_ambiguous_share) < 0.02, 'ambiguous dates are as frequent as the calendar makes them');
  assert.ok(h.includes(d.ambiguous_2025_q1_q3.toLocaleString('en-US')));
  assert.match(h, /درجة أولوية الطريق/);
  assert.equal((h.match(/<tr><td><i class="sh-tier/g) || []).length, 10);
  assert.match(forecastHtml(null), /لا تتوفر بيانات بعد/);
});

test('wording: nothing on the page calls a score a PCI', () => {
  const twin = readFileSync(new URL('rased/js/twin.js', ES), 'utf8');
  assert.ok(!/حالة الأصل \(PCI\)/.test(twin));
  const real = readFileSync(new URL('rased/js/real-page.js', ES), 'utf8');
  // the only PCI mentions left: the Amanah's own (empty) field in the missing-data table, and the disclaimer
  for (const m of real.matchAll(/.{0,40}PCI.{0,10}/g)) assert.match(m[0], /حالة الرصف \(PCI\)/);
});
