import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimateCost } from '../js/cost.js';

const cfg = JSON.parse(readFileSync(new URL('../config/costs.json', import.meta.url), 'utf8'));

test('no citable public price: the cost is labelled as a display assumption, from one config file', () => {
  assert.equal(cfg.status, 'افتراض للعرض، يُستبدل بأسعار عقود الأمانة');
  assert.match(cfg.status_en, /No citable public source/);
  assert.match(cfg.shown_only_when, /depth is measured/);
  for (const m of Object.values(cfg.mix)) assert.match(m.status, /TODO: verify/);
  for (const t of Object.values(cfg.treatment)) assert.match(t.status, /TODO: verify/);
  assert.equal(estimateCost({ lo: 10, mid: 20, hi: 40 }, 'hot_mix_patch', cfg).status, cfg.status, 'the label travels with every estimate');
});

test('the report shows a cost only with a measured depth, with the label', async () => {
  const { reportTexts } = await import('../js/report.js');
  const cost = estimateCost({ lo: 1, mid: 2, hi: 5 }, 'hot_mix_patch', cfg);
  const base = { severity: { top: 'medium', band: { to: 'medium' }, reason: 'matrix' }, bandAr: 'متوسطة', result: { weakSignal: false },
    metrics: { max_depth_cm: { lo: 4.8, mid: 8, hi: 13.3 } }, gate: { depth: { shown: true }, lateral: { shown: true }, hidden: [] }, cost, surface: {} };
  assert.match(reportTexts(base).costLine, /الكلفة .* ريال — افتراض للعرض، يُستبدل بأسعار عقود الأمانة$/);
  const hidden = { ...base, gate: { depth: { shown: false }, lateral: { shown: true }, hidden: ['max_depth_cm'] } };
  assert.equal(reportTexts(hidden).costLine, 'لا كلفة ولا كمية خلطة دون عمق مقيس.');
  const lower = { ...base, metrics: { max_depth_cm: { lo: 6, mid: 6, hi: 6, lowerBound: true } } };
  assert.equal(reportTexts(lower).costLine, 'لا كلفة ولا كمية خلطة دون عمق مقيس.');
  const weak = { ...base, result: { weakSignal: true } };
  assert.doesNotMatch(reportTexts(weak).costLine, /ريال/);
});

test('hot mix: mass and cost follow volume × density × compaction × waste', () => {
  const c = estimateCost({ lo: 10, mid: 20, hi: 40 }, 'hot_mix_patch', cfg);
  const k = 2.35 * 1.2 * 1.1; // t per m3
  assert.equal(c.mass_kg.lo, Math.round(10 / 1000 * k * 1000 * 10) / 10);
  assert.equal(c.mix, 'hot_mix');
  assert.ok(c.total_sar.lo < c.total_sar.mid && c.total_sar.mid < c.total_sar.hi);
  assert.equal(c.labour_sar.lo, 300);
  assert.equal(c.bags, null);
});

test('cold mix is counted in whole 25 kg bags', () => {
  const c = estimateCost({ lo: 1, mid: 5, hi: 12 }, 'surface_patch', cfg);
  assert.equal(c.bags.lo, 1);
  assert.equal(c.bags.hi, Math.ceil((12 / 1000) * 2.0 * 1.2 * 1.1 * 1000 / 25));
  assert.equal(c.material_sar.lo, c.bags.lo * 60);
});

test('no estimate without a volume or a treatment', () => {
  assert.equal(estimateCost(null, 'hot_mix_patch', cfg), null);
  assert.equal(estimateCost({ lo: 0, mid: 0, hi: 0 }, 'hot_mix_patch', cfg), null);
  assert.equal(estimateCost({ lo: 1, mid: 2, hi: 3 }, 'nonsense', cfg), null);
  assert.equal(estimateCost({ lo: 1, mid: 2, hi: 3 }, 'hot_mix_patch', null), null);
});
