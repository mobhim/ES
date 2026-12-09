// «توقيت الصيانة»: js/timing-core.js gives the same window states and cost results as the backend
// (fixtures/timing-parity.json, written by ES-rased backend/tests/test_timing.py), and the published file keeps the
// owner's rules: level «حي», four states, insufficient messages with real counts, non-decreasing risk, no default price
// or effectiveness, the disabled list when the falsification rule fired.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as TC from '../js/timing-core.js';

const ES = new URL('../../', import.meta.url);
const FX = JSON.parse(readFileSync(new URL('fixtures/timing-parity.json', import.meta.url), 'utf8'));
const DOC = JSON.parse(readFileSync(new URL('data/real/pothole-timing.json', ES), 'utf8'));

test('parity: window states equal the backend', () => {
  assert.ok(FX.window.length >= 8);
  for (const c of FX.window) assert.deepEqual(TC.windowState(c.w, c.as_of, c.threshold, c.horizon, c.enough), c.out);
});

test('parity: cost and break-even equal the backend', () => {
  assert.ok(FX.cost.length >= 6);
  for (const c of FX.cost) assert.deepEqual(TC.cost(...c.args, c.kw.e_user ?? null), c.out);
});

test('no riyal without a policy and every price; E never defaulted; E* always with a riyal result', () => {
  assert.equal(TC.cost(null, 1, 1, 1, 0.5, [0.4, 0.6]).riyal, null);
  assert.equal(TC.cost(2, null, 1, 1, 0.5, [0.4, 0.6]).riyal, null);
  const r = TC.cost(2, 1000, 100, 50, 0.5, [0.4, 0.6]);
  assert.equal(r.e_star_ar, TC.BREAKEVEN_AR);
  assert.ok(!('e_user' in r) && !('b_preventive' in r));
  assert.throws(() => TC.cost(1, 1000, 10, 50, 0.5, [0.4, 0.6]));
  const src = readFileSync(new URL('../js/timing-view.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /id: 'tm(Cr|Cp|Ci|E)'[^)]*value:/, 'price and E inputs have no default value');
});

test('published file: level, definitions, insufficient counts, monotone risk', () => {
  assert.equal(DOC.level, 'حي');
  assert.equal(DOC.definitions_ar.proxy, 'إغلاق بلاغ (بديل عن الإصلاح)');
  for (const h of Object.values(DOC.hoods)) {
    const st = TC.windowState(h.window, DOC.as_of, 0.5, 90, h.enough);
    assert.ok(['starts', 'open_now', 'none_in_h', 'insufficient'].includes(st.state));
    if (!h.enough.enough) {
      assert.equal(st.text_ar, `بيانات غير كافية لتحديد النافذة (حلقات: ${h.enough.episodes}، أحداث: ${h.enough.events}، متابعة: ${h.enough.followup_days} يوم)`);
      continue;
    }
    for (const a of ['risk', 'lo', 'hi']) for (let i = 1; i < h.window[a].length; i++) assert.ok(h.window[a][i] >= h.window[a][i - 1] - 1e-12);
  }
});

test('the preventive list follows the falsification rule', () => {
  const pl = DOC.admin.preventive_list;
  assert.equal(pl.disabled, DOC.model.rule.fired);
  if (pl.disabled) { assert.deepEqual(pl.items, []); assert.equal(pl.reason_ar, 'لم يتفوق على خط المقارنة — عرض استكشافي فقط'); }
});

test('sensitivity names each parameter and never prices without inputs', () => {
  const [k, h] = Object.entries(DOC.hoods).find(([, x]) => x.window);
  const rows = TC.sensitivity(h.window, DOC.as_of, h.enough, { policy: null, cr: null, cp: null, ci: null, h: 60, e: null });
  assert.deepEqual(rows.map((r) => r.param), ['threshold', 'threshold', 'threshold'], k);
  const full = TC.sensitivity(h.window, DOC.as_of, h.enough, { policy: 2, cr: 1000, cp: 100, ci: 50, h: 60, e: null });
  assert.deepEqual([...new Set(full.map((r) => r.param))], ['threshold', 'E', 'prices', 'H']);
  assert.ok(full.filter((r) => r.param === 'E').every((r) => r.label_ar.includes(TC.SENS_E_AR)));
  assert.ok(full.find((r) => r.param === 'H' && r.value === 180).cap_ar);
});

test('view: no DOM append receives a possible null (DOM append prints «null»)', () => {
  const src = readFileSync(new URL('../js/timing-view.js', import.meta.url), 'utf8');
  // a direct .append( call (not the el() helper, which drops nulls) must not carry a «? … : null» branch or exploratory()
  const calls = [...src.matchAll(/\b(?:sec|out|box)\.append\(([\s\S]*?)\);\r?\n/g)].map((m) => m[1]);
  assert.ok(calls.length >= 5);
  for (const c of calls) {
    assert.ok(!/^\s*exploratory\(\)/.test(c) && !/,\s*exploratory\(\)/.test(c), 'exploratory() can be null: ' + c.slice(0, 80));
    assert.ok(!/:\s*null\s*[,)]?\s*$/.test(c.split('\n')[0]) || /el\(/.test(c.split('\n')[0]), 'conditional null in append: ' + c.slice(0, 80));
  }
  assert.match(src, /const add = \(\.\.\.xs\) => sec\.append\(\.\.\.xs\.filter/);
});

test('card explains: every qualifying neighbourhood open at this level; the category mixes speed bumps', () => {
  const d = DOC.definitions_ar, enough = Object.values(DOC.hoods).filter((h) => h.enough.enough);
  assert.match(d.category, /المطبات/);
  assert.ok(DOC.caveats_ar.includes(d.category));
  if (enough.length && enough.every((h) => h.state_default === 'open_now')) {
    assert.match(d.all_open, /النافذة مفتوحة الآن/); assert.match(d.all_open, /إحداثيات من الأمانة/);
    assert.ok(d.all_open.includes(String(enough.length)) && DOC.caveats_ar.includes(d.all_open));
  } else assert.equal(d.all_open, null);
  const src = readFileSync(new URL('../js/timing-view.js', import.meta.url), 'utf8');
  assert.match(src, /d\.all_open/); assert.match(src, /d\.category/);
});
