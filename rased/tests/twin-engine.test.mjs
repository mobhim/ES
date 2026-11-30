// Parity: js/twin-engine.js must give the same answers as the agent's engine (ES-rased
// backend/rased/twin/engine.py). The fixture is written by backend/tests/test_twin.py from the real
// built twin; its few report records are test inputs only (never product data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as E from '../js/twin-engine.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/twin-parity.json', import.meta.url), 'utf8'));
const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]]));
// JSON from Python keeps -0 and ints the same way JS does after a round trip.
const norm = (v) => JSON.parse(JSON.stringify(v));

test('asset state, window, scenarios and contractor evidence match the backend', () => {
  assert.ok(fx.cases.length >= 8);
  for (const c of fx.cases) {
    const asset = fx.assets[c.asset], cfg = fx.cfgs[c.cfg], reps = c.n_reports ? fx.reports : [];
    const st = E.assetState(asset, reps, fx.repairs, fx.ctx, cfg);
    const label = `${c.asset} ${c.cfg} ${c.n_reports}`;
    assert.deepEqual(norm(pick(st, Object.keys(c.state))), c.state, `state ${label}`);
    assert.deepEqual(norm(E.repairWindow(asset, reps, fx.ctx, cfg)), c.window, `window ${label}`);
    const sc = [[0, 'none', null, false], [3, 'surface_patch', true, true], [6, 'full_depth_repair', false, false], [12, 'none', null, false]]
      .map(([d, rp, rn, pm]) => E.scenario(asset, reps, fx.ctx, cfg, { delay_months: d, repair: rp, rainy: rn, permit: pm }));
    assert.deepEqual(norm(sc), c.scenario, `scenario ${label}`);
    assert.deepEqual(norm(E.contractorEvidence(st)), c.contractor, `contractor ${label}`);
  }
});

test('locate and budget allocation match', () => {
  const [la, lo] = fx.locate.point;
  assert.deepEqual(E.locate(la, lo, fx.locate.candidates, 40), fx.locate.result);
  const cfg = fx.cfgs.real;
  assert.deepEqual(norm(E.allocate(fx.allocate.items, fx.allocate.budget, cfg, true)), fx.allocate.fair);
  assert.deepEqual(norm(E.allocate(fx.allocate.items, fx.allocate.budget, cfg, false)), fx.allocate.plain);
});

test('real data only: demo locations never count, missing data says so', () => {
  assert.equal(E.isRealReport({ location_source: 'demo', lat: 25, lon: 49 }), false);
  assert.equal(E.isRealReport({ location_source: 'gps', demo_location: true, lat: 25, lon: 49 }), false);
  assert.equal(E.isRealReport({ location_source: 'gps', lat: 25, lon: 49 }), true);
  const asset = Object.values(fx.assets)[0];
  const c = E.condition(asset, fx.reports, [], fx.ctx, fx.cfgs.real);
  assert.equal(c.available, false);
  assert.equal(c.status_ar, 'لا تتوفر بيانات بعد');
  assert.equal(E.budgetItems([], fx.ctx, fx.cfgs.real).available, false);
});
