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
  assert.deepEqual(b.quarters, ['2025-q4', '2026-q1', '2026-q2']);
  assert.equal(FC.target, '2026-q3');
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
  if (!FC.model_beats_baseline) assert.match(h, /لم يتفوق تعلّم الآلة/);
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
