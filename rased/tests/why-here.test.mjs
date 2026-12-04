// Phase 4 (prompt 5 + master): «لماذا هنا؟» — each neighbourhood's rank with the numbers behind it, from the files the
// forecast uses; the trend rule (±10% = ثابت); the move against the previous frozen ranking (ledger record 1 → 2);
// the forecast period and frozen date; the neutral use; never a certainty, never a factor the model does not use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trendAr, rankMoveAr, whyHereLines, TREND_BAND } from '../js/twin-map-core.js';
import { forecastHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, ES), 'utf8'));
const FC = read('data/real/forecast-940.json'), WHY = read('data/real/forecast-why-940.json');

test('trend rule: last quarter against the average of the previous quarters, ±10% = ثابت', () => {
  assert.equal(TREND_BAND, 0.10);
  assert.equal(trendAr(110, 100), 'ثابت'); assert.equal(trendAr(90, 100), 'ثابت');
  assert.equal(trendAr(111, 100), 'صاعد'); assert.equal(trendAr(89, 100), 'نازل');
  assert.equal(rankMoveAr(3, 5), 'تقدّم 2'); assert.equal(rankMoveAr(5, 3), 'تراجع 2');
  assert.equal(rankMoveAr(4, 4), 'بالترتيب نفسه'); assert.equal(rankMoveAr(4, null), 'جديد في الترتيب');
});

test('the move file: current = ledger record 2, previous = record 1, every previous neighbourhood joined', () => {
  assert.equal(WHY.current.ledger_id, '2026-q4@2026-12-02~cutoff-2026-09-30');
  assert.equal(WHY.previous.ledger_id, '2026-q4@2026-12-02');
  assert.equal(WHY.classes.road.matched, WHY.classes.road.prev_hoods);
  assert.equal(Object.keys(WHY.classes.road.rows).length, FC.hoods_list.length);
  assert.equal(WHY.quarters_ar.length, FC.hoods_list[0].q.length);
});

test('«لماذا هنا؟» lines for the top neighbourhood: average = the published forecast, last quarter, trend, rank among all', () => {
  const f = FC.hoods_list[0];
  const w = whyHereLines(f, WHY, 'road', FC.class_ar, FC.hoods);
  const avg = f.q.reduce((a, b) => a + b, 0) / f.q.length;
  assert.equal(Math.round(avg), Math.round(f.pred), 'the published method is the average of all previous quarters');
  assert.equal(w.lines[0], `متوسط بلاغات الطرق في الأرباع السابقة: ${Math.round(avg)} (الربع الأول 2025 – الربع الثالث 2026، 7 أرباع)`);
  assert.equal(w.lines[1], `آخر ربع (الربع الثالث 2026): ${f.q[6]}، والاتجاه: ${trendAr(f.q[6], avg)}`);
  assert.match(w.lines[2], new RegExp(`ترتيبه ${f.rank} بين ${FC.hoods} حيًّا`));
  assert.equal(w.scope_ar, 'الترتيب مبني على البلاغات المفتوحة على مستوى الحي فقط');
  assert.equal(w.use_ar, 'يساعد على ترتيب جولات التفتيش');
  for (const t of [...w.lines, w.scope_ar, w.use_ar]) assert.doesNotMatch(t, /سبب|بسبب|سيقع|ستقع|مؤكد/, 'descriptive, not causal, never certain');
});

test('map panel: period and frozen date, neutral use, and the move against the previous ranking in the table', () => {
  const html = forecastHtml(FC, (h) => h.k, 'road', null, WHY);
  assert.match(html, /id="shFcPeriod">مجمَّد في 2 ديسمبر 2026 من بيانات حتى 30 سبتمبر 2026\. يساعد على ترتيب جولات التفتيش/);
  assert.match(html, /<th>مقابل الترتيب السابق<\/th>/);
  assert.ok(/(تقدّم|تراجع) \d+|بالترتيب نفسه|جديد في الترتيب/.test(html));
  assert.doesNotMatch(forecastHtml(FC, (h) => h.k, 'road', null, null), /مقابل الترتيب السابق/, 'no file, no column');
});
