// Fairness of the priority (audit F-20): the ranking by expected reports beside reports per km of OSM road and per km
// of main road (data/real/fairness-940.json, ES-rased scripts/forecast/build_fairness.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fairnessHtml } from '../js/real-page.js';

const F = JSON.parse(readFileSync(new URL('../../data/real/fairness-940.json', import.meta.url), 'utf8'));
const FC = JSON.parse(readFileSync(new URL('../../data/real/forecast-940.json', import.meta.url), 'utf8'));

test('both normalised rankings, recomputed here from the published numbers', () => {
  assert.equal(F.target, FC.target);
  for (const b of ['all', 'main']) {
    const o = F[b];
    assert.ok(o.hoods >= 30 && o.k === Math.ceil(0.2 * o.hoods), b);
    assert.ok(o.spearman_count_vs_per_km > -1 && o.spearman_count_vs_per_km < 1);
    for (const x of o.top_by_per_km) {
      assert.ok(x[`km_${b}`] >= o.min_km);
      assert.ok(Math.abs(x.per_km - x.pred / x[`km_${b}`]) < 0.01, x.h);
      const f = FC.hoods_list.find((h) => h.m === x.m && h.h === x.h);
      assert.equal(x.pred, f.pred, 'the forecast is the published one');
    }
    // per-km order is really by per-km, count order by count
    assert.ok(o.top_by_per_km.every((x, i, a) => i === 0 || a[i - 1].per_km >= x.per_km));
    assert.ok(o.top_by_count.every((x, i, a) => i === 0 || a[i - 1].pred >= x.pred));
    assert.equal(o.top20_kept + o.top20_new.length, o.k);
  }
});

test('the section shows both rankings, how they differ, and says per km is a second view', () => {
  const h = fairnessHtml(F);
  for (const s of ['الأعلى بالعدد', 'الأعلى لكل كم', String(F.all.spearman_count_vs_per_km), String(F.main.spearman_count_vs_per_km), 'ولا تحلّ محله', 'إعداد سياسة']) assert.ok(h.includes(s), s);
  assert.equal((h.match(/data-basis="/g) || []).length, 2);
});
