// Early alerts (data/real/alerts-940.json, built by ES-rased scripts/forecast/build_alerts.py): every alert follows from
// a documented threshold on the tested forecast or the recurring pattern, names a preventive action whose first step is
// a Rased inspection, and is worded as a signal. Each rule is backtested on its own; only LIVE rules that beat their
// baseline raise alerts (owner, 2026-12-02: probability for roads and lighting, chronic for roads only; surge tested and
// rejected; no watch list). The dispatch task links the field report back to its alert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { alertsHtml } from '../js/real-page.js';
import * as D from '../js/dispatch.js';
import { newCase } from '../js/case-record.js';

const ES = new URL('../../', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, ES), 'utf8'));
const AL = read('data/real/alerts-940.json'), FC = read('data/real/forecast-940.json'), CA = read('data/real/causes-940.json');
const docs = { road: FC, lighting: FC.classes.lighting };
const fcOf = (a) => docs[a.class].hoods_list.find((h) => h.m === a.m && h.h === a.h);
const cardOf = (a) => CA.hoods_list.find((h) => h.m === a.m && h.h === a.h);
const RULE_OF = { hotspot: 'probability', surge: 'surge', chronic: 'chronic' };
const passed = (cls, trig) => docs[cls].backtest.alert_rules[RULE_OF[trig]].passed && AL.rules_live[cls].includes(RULE_OF[trig]);

test('every alert follows from a documented threshold, recomputed here from the forecast and the patterns', () => {
  const R = AL.rules;
  assert.equal(R.kind, 'policy');
  assert.equal(AL.alerts.length, AL.total);
  assert.ok(AL.total > 20);
  assert.equal(new Set(AL.alerts.map((a) => a.id)).size, AL.total);
  for (const a of AL.alerts) {
    const f = fcOf(a), card = cardOf(a);
    assert.ok(f, `${a.id}: the neighbourhood has a forecast`);
    assert.ok(['road', 'lighting'].includes(a.class), 'no alerts for sidewalks');
    const want = [];
    if (f.tier === 'high' && f.p_hot >= R.hotspot.min_probability) want.push('hotspot');
    const pat = card?.pattern?.[a.class], cause = a.class === 'road' ? card?.causes?.[0] : card?.lighting?.causes?.[0];
    if (passed(a.class, 'chronic') && pat && pat.quarters_in_top20 >= R.chronic.min_quarters) want.push('chronic');
    assert.deepEqual(a.triggers.map((t) => t.key), want, a.id);
    const good = want.filter((k) => passed(a.class, k));
    assert.ok(good.length, `${a.id}: raised by at least one rule that passed its test`);
    for (const t of a.triggers) assert.equal(t.tested, true, `${a.id} ${t.key}: only live, passed rules raise alerts`);
    assert.ok(!a.triggers.some((t) => t.key === 'surge'), `${a.id}: surge raises nothing`);
    if (a.class === 'lighting') assert.ok(!a.triggers.some((t) => t.key === 'chronic'), `${a.id}: chronic is not a lighting signal`);
    const high = good.length >= R.high.min_triggers || (good.includes('hotspot') && f.p_hot >= R.high.min_probability);
    assert.equal(a.level, high ? 'high' : 'medium', a.id);
    assert.equal(a.forecast.pred, f.pred);
    assert.ok(a.action.ar.length > 15 && /راصد/.test(a.action.first_step_ar), `${a.id}: an action whose first step is a Rased inspection`);
    assert.equal(a.cause.key, cause ? cause.key : 'unknown');
  }
  // no neighbourhood that crosses a threshold is left out
  for (const [cls, d] of Object.entries(docs)) for (const f of d.hoods_list) {
    if (f.tier === 'high' && f.p_hot >= R.hotspot.min_probability) assert.ok(AL.alerts.some((a) => a.class === cls && a.m === f.m && a.h === f.h), `${cls} ${f.h}`);
  }
});

test('each alert rule is tested on its own on quarters outside training, against a baseline, and published', () => {
  for (const cls of ['road', 'lighting']) {
    const r = docs[cls].backtest.alert_rule;
    assert.equal(r.min_probability, AL.rules.hotspot.min_probability);
    assert.ok(r.precision > 0.5 && r.precision <= 1 && r.recall > 0 && r.recall < 1 && r.per_quarter.length === docs[cls].backtest.quarters.length);
    // a stricter threshold gives fewer, surer alerts
    assert.ok(r.by_threshold['0.8'].precision >= r.by_threshold['0.5'].precision && r.by_threshold['0.8'].recall <= r.by_threshold['0.5'].recall);
    const rb = AL.rule_backtest[cls];
    for (const n of Object.keys(rb)) {
      const { live, status_ar: st, ...x } = rb[n];
      assert.deepEqual(x, docs[cls].backtest.alert_rules[n], `${cls} ${n}: the same test as the forecast file`);
      assert.equal(live, x.passed && AL.rules_live[cls].includes(n));
      assert.ok(st.length > 5);
    }
    assert.equal(rb.probability.precision, r.precision, 'the probability rule here is the same test as the threshold table');
    for (const n of ['probability', 'surge', 'chronic']) {
      const x = rb[n];
      assert.ok(x.precision > 0 && x.recall > 0 && x.baseline_precision > 0 && x.base_rate > 0, `${cls} ${n}`);
      assert.equal(x.passed, x.quarters_with_alerts >= 2 && x.precision > x.baseline_precision, `${cls} ${n}: verdict follows the rule`);
    }
  }
  // the owner's decisions (2026-12-02): surge is not live anywhere, chronic is live for roads only, no watch list
  assert.deepEqual(AL.rules_live, { road: ['probability', 'chronic'], lighting: ['probability'] });
  assert.equal(AL.watch, undefined); assert.equal(AL.watch_total, undefined);
  for (const cls of ['road', 'lighting']) assert.equal(AL.rule_backtest[cls].surge.live, false);
  assert.equal(AL.rule_backtest.lighting.chronic.live, false);
  // surge: rejected after two backtests, both documented with their numbers, each below its baseline
  const sj = AL.rejected.surge;
  for (const b of [sj.first_backtest, sj.second_backtest]) for (const cls of ['road', 'lighting']) assert.ok(b[cls].precision < b[cls].baseline_precision, `${cls}`);
  assert.equal(sj.second_backtest.road.precision, FC.backtest.alert_rules.surge.precision);
  assert.match(sj.ar, /اختُبرت .*مرتين/);
  const lc = AL.not_validated.lighting.chronic;
  assert.ok(lc.last_quarter_precision < lc.last_quarter_baseline_precision, 'lighting chronic lost in the latest quarter');
  assert.equal(AL.counts.lighting.chronic, 0);
  // every alert is in the allocation
  assert.equal(AL.allocation.rows.reduce((s, t) => s + t.high + t.medium, 0), AL.total);
  assert.match(AL.disclaimer_ar, /وليس تأكيدًا لوجود ضرر/);
  assert.equal(AL.issued, FC.issued); assert.equal(AL.data_cutoff, FC.data_cutoff); assert.equal(AL.target, FC.target);
  assert.match(AL.no_alerts_ar.sidewalk, /لا تنبيهات للأرصفة/);
});

test('overview: counts, a class filter, the reasons, the action, the tested rule', () => {
  const all = alertsHtml(AL, 'all', (a) => a.k), light = alertsHtml(AL, 'lighting', (a) => a.k);
  assert.match(all, /التنبيهات المبكرة/);
  assert.ok(all.includes(`<b>${AL.total}</b>`));
  assert.equal((all.split('<details')[0].match(/<tr data-level=/g) || []).length, 5, 'top five visible; the rest in the fold');
  assert.equal((all.match(/<tr data-level=/g) || []).length, AL.total);
  assert.equal((light.match(/<tr data-level=/g) || []).length, AL.alerts.filter((a) => a.class === 'lighting').length);
  assert.ok(!/data-level="[a-z]+" data-class="road"/.test(light) && !/<tr data-class="road"/.test(light));
  assert.match(all, /أرسل مراقبًا براصد/); assert.match(all, /وليس تأكيدًا لوجود ضرر/);
  // one precision per rule, never one figure for all alerts
  const tbl = all.split('id="shRuleTable"')[1].split('</table>')[0];
  assert.equal((tbl.match(/<tr data-rule=/g) || []).length, 6);
  for (const cls of ['road', 'lighting']) for (const [n, x] of Object.entries(AL.rule_backtest[cls])) {
    assert.ok(tbl.includes(`data-rule="${n}" data-class="${cls}" data-passed="${x.passed}" data-live="${x.live}"`));
  }
  assert.match(all, /لا تنطبق نسبة واحدة على كل التنبيهات/);
  assert.match(all, /مرفوضة بعد اختبارين: لا تُصدر تنبيهًا/);
  assert.match(all, /غير مثبتة للإنارة: لا تُصدر تنبيهًا/);
  assert.ok(!/id="shWatch"/.test(all) && !/للمراقبة/.test(all), 'no watch list');
  assert.ok(all.includes(AL.rejected.surge.ar) && all.includes(AL.not_validated.lighting.chronic.ar));
  assert.doesNotMatch(all.split('id="shAlertRule"')[1], /ضعف المتوسط/, 'the live-rule thresholds do not list surge');
  assert.match(all, /إعداد سياسة يعتمده المهندس/);
  assert.ok(all.includes(AL.issue_ar), 'the alerts say when they were issued, up to which date, and which quarter');
});

test('dispatch: the task links a saved report, and its case record, to the alert that sent the inspector', () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  assert.equal(D.currentTask(), null); assert.equal(D.taskLink(), null);
  const a = AL.alerts[0];
  sessionStorage.setItem('sahood.dispatch.v1', JSON.stringify({ id: a.id, class: a.class, class_ar: a.class_ar, m: a.m, h: a.h, k: a.k, level_ar: a.level_ar, action_ar: a.action.ar, cause_ar: a.cause.ar, at: '2026-12-01T09:00:00.000Z' }));
  const link = D.taskLink();
  assert.deepEqual(link, { alert_id: a.id, class: a.class, hood: a.h, muni: a.m, dispatched_at: '2026-12-01T09:00:00.000Z' });
  assert.ok(D.taskTextAr(D.currentTask()).includes(a.h));
  const rec = newCase({ id: 'aaaaaaaa-0001', created_at: 't', lat: 25.3, lon: 49.5, dispatch: link });
  assert.equal(rec.dispatch.alert_id, a.id);
  assert.equal(newCase({ id: 'aaaaaaaa-0002', created_at: 't', lat: 25.3, lon: 49.5 }).dispatch, null);
  D.clearTask(); assert.equal(D.currentTask(), null);
  delete globalThis.sessionStorage;
});
