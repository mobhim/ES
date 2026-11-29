import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { estimateCost } from '../js/cost.js';

const cfg = JSON.parse(readFileSync(new URL('../config/costs.json', import.meta.url), 'utf8'));

test('every price is marked as an estimate', () => {
  assert.equal(cfg.status, 'تقديري – TODO: verify');
  for (const m of Object.values(cfg.mix)) assert.match(m.status, /TODO: verify/);
  for (const t of Object.values(cfg.treatment)) assert.match(t.status, /TODO: verify/);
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
