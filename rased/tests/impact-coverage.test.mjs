// Coverage (owner, 2026-12-03): one descriptive sentence in the existing forecast box, from data/real/impact-coverage-940.json
// (ES-rased scripts/forecast/impact_coverage.py, the same backtest folds as forecast-940.json). No new section, no cost,
// no days saved, no cause; the forecast is set beside «the last quarter alone» and says so when it does not beat it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forecastHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const FC = JSON.parse(readFileSync(new URL('data/real/forecast-940.json', ES), 'utf8'));
const IM = JSON.parse(readFileSync(new URL('data/real/impact-coverage-940.json', ES), 'utf8'));
const pc = (x) => `${(100 * x).toFixed(1)}%`;

test('the file: roads and lighting, a sentence built from its own numbers', () => {
  assert.equal(IM.schema, 'sahood.impact-coverage-940/1');
  assert.deepEqual(Object.keys(IM.classes).sort(), ['lighting', 'road']);
  for (const [cls, c] of Object.entries(IM.classes)) {
    const s = c.headline_ar, f = c.top20.forecast, l = c.top20.last;
    for (const x of [f.mean, f.min, f.max, l.mean, l.min, l.max]) assert.ok(s.includes(pc(x)), `${cls}: ${pc(x)}`);
    assert.ok(s.includes('الأحياء العشرون بالمئة الأعلى في توقعنا') && s.includes('لو اعتمدنا الربع السابق وحده'), cls);
    assert.ok(s.includes(`${c.hoods_in_top20.min} إلى ${c.hoods_in_top20.max} حيًا`), cls);
    // honest about the comparison: «does not beat» when it does not, «small difference» when it lost some quarters
    if (f.mean <= l.mean) assert.match(s, /لا يتفوق/);
    assert.doesNotMatch(s, /ريال|كلفة|تكلفة|توفير|وفّر|يوم(ًا)? موفَّر|بسبب|أدى إلى|خفّض/, 'descriptive only');
  }
  // the 20% figure for the forecast is the backtest's own share of reports in the top k (forecast-940.json, roads)
  assert.equal(Math.round(IM.classes.road.top20.forecast.mean * 1000), Math.round(FC.backtest.published.share_of_reports_in_top_k * 1000));
});

test('the forecast box shows that one sentence for its class, and nothing when the file is missing', () => {
  const road = forecastHtml(FC, (h) => h.k, 'road', IM), light = forecastHtml(FC, (h) => h.k, 'lighting', IM);
  const side = forecastHtml(FC, (h) => h.k, 'sidewalk', IM);
  assert.ok(road.includes(`<p class="sh-dim" id="shFcCoverage">${IM.classes.road.headline_ar}</p>`));
  assert.ok(light.includes(IM.classes.lighting.headline_ar) && !light.includes(IM.classes.road.headline_ar));
  assert.ok(!side.includes('shFcCoverage'), 'no coverage sentence for sidewalks (no backtest folds)');
  assert.equal((road.match(/id="shFcCoverage"/g) || []).length, 1, 'one sentence, no new section');
  // inside the existing «ما دقة الترتيب؟» box, right after the verdict
  assert.ok(road.indexOf('id="shFcQuality"') < road.indexOf('shFcCoverage') && road.indexOf('sh-verdict') < road.indexOf('shFcCoverage'));
  assert.ok(!forecastHtml(FC, (h) => h.k, 'road', null).includes('shFcCoverage'));
});
