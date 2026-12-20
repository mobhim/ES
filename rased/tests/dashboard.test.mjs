// The manager's dashboard on the overview: performance indicators at municipality level from the real closure data
// (data/real/indicators-940.json, ES-rased scripts/central/build_indicators.py), proactive recommendations and the
// suggested split of inspection rounds (from the alerts), and the before/after baseline. What waits for the Amanah's
// records is shown as waiting; no contractor name or number exists anywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dashboardHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, ES), 'utf8'));
const IND = read('data/real/indicators-940.json'), AL = read('data/real/alerts-940.json'), FC = read('data/real/forecast-940.json'), CT = read('data/real/closure-time-940.json');

test('indicators: four definitions, municipality level today, reliable quarters only', () => {
  assert.deepEqual(Object.keys(IND.definitions_ar), ['time_to_close', 'repeat_after_closure', 'time_to_return', 'verification_pass_rate']);
  assert.deepEqual(IND.period.closure_quarters, ['2025-q4', '2026-q1', '2026-q2']);
  assert.deepEqual(IND.period.repeat_quarters, ['2026-q1', '2026-q2']);
  assert.match(IND.level_ar, /على مستوى البلدية اليوم/);
  for (const cls of ['roads', 'lighting']) {
    const c = IND.classes[cls];
    assert.ok(c.closure.n > 1000 && c.closure.median_days > 0 && c.closure.median_days <= c.closure.p75_days && c.closure.p75_days <= c.closure.p90_days);
    assert.ok(c.repeat.n > 1000 && c.repeat.repeat_within_30_days > 0 && c.repeat.repeat_within_30_days <= 1 && c.repeat.median_days_to_next >= 0);
    assert.equal(Object.keys(c.by_municipality).length, 6);
    // the rate grows with neighbourhood size: the reason it is not called a repair-failure rate
    const b = c.repeat_by_neighbourhood_size.map((x) => x.repeat_within_30_days);
    assert.ok(b[0] < b[1] && b[1] < b[2], cls);
  }
  assert.match(IND.repeat_caveat_ar, /بالصدفة وحدها/); assert.match(IND.repeat_caveat_ar, /لا زيادة فوق الصدفة/);   // evidence rebuild 2026-12
});

test('indicators agree with the closure-time baseline published on the about page', () => {
  const r = IND.classes.roads.closure;
  assert.equal(r.median_days, CT.baseline.median); assert.equal(r.p75_days, CT.baseline.p75); assert.equal(r.p90_days, CT.baseline.p90);
  // the roads class also holds the 5 «الطرق والشوارع» reports of 2025-Q4; the closure-time baseline counts «الطرق والأرصفة» only
  assert.equal(r.n - CT.baseline.n, 5);
});

test('what waits for records says so: verification pass rate and every contractor-level indicator', () => {
  assert.equal(IND.verification.cases, 0); assert.equal(IND.verification.pass_rate, null);
  assert.match(IND.verification.status_ar, /لا تتوفر بيانات بعد/);
  assert.equal(IND.contractor_level.contractors, 0);
  assert.match(IND.contractor_level.status_ar, /تحتاج سجلات الصيانة/);
  assert.match(IND.contractor_level.status_ar, /لا تُنشأ أسماء أو أرقام مقاولين/);
});

test('recommendations and the split of inspection rounds follow from the alerts', () => {
  assert.equal(AL.recommendations.reduce((s, r) => s + r.alerts, 0) <= AL.total, true);
  for (const r of AL.recommendations) {
    const mine = AL.alerts.filter((a) => a.m === r.m && a.class === r.class && a.action.ar === r.action);
    assert.equal(r.alerts, mine.length); assert.equal(r.high, mine.filter((a) => a.level === 'high').length);
    assert.ok(r.hoods.length >= 1 && r.hoods.length <= 4 && r.hoods_more === mine.length - r.hoods.length);
  }
  const rows = AL.allocation.rows;
  assert.equal(rows.reduce((s, r) => s + r.high + r.medium, 0), AL.total);
  assert.ok(Math.abs(rows.reduce((s, r) => s + r.share, 0) - 1) < 0.01);
  for (const r of rows) assert.equal(r.weight, 2 * r.high + r.medium);
  assert.match(AL.allocation.rule_ar, /قاعدة سياسة/);
});

test('dashboard: forecasts, recommendations, allocation, indicators with a class switch, baseline and method', () => {
  const road = dashboardHtml(AL, IND, FC, 'roads'), light = dashboardHtml(AL, IND, FC, 'lighting');
  assert.match(road, /لوحة المسؤول/); assert.match(road, /التوصيات الاستباقية/); assert.match(road, /توزيع جولات الفحص المقترح/); assert.match(road, /مؤشرات الأداء/);
  // a priority-ranking tool (owner, 2026-12-02): the KPIs are the ranking's tested quality, not a sum of expected reports
  const pct = (x) => `${Math.round(x * 100)}%`;
  // P1 wording (owner, 2026-12-04)
  assert.ok(road.includes(`<b>${pct(FC.backtest.published.precision_at_k)}</b>من الأحياء التي رتّبها صاهود ضمن أعلى 20% كانت فعلًا الأعلى بلاغات`));
  assert.ok(road.includes(`<b>${pct(FC.classes.lighting.backtest.published.precision_at_k)}</b>دقة ترتيب أولوية الإنارة`));
  assert.ok(road.includes(`يرتّب الأحياء، ولا يتوقع عدد البلاغات بدقة (خطأ العدد نحو ${pct(FC.backtest.published.wape)} للطرق و${pct(FC.classes.lighting.backtest.published.wape)} للإنارة)`));
  assert.doesNotMatch(road, /أداة ترتيب لا تقدير عدد/);
  const total = Math.round(FC.hoods_list.reduce((s, h) => s + h.pred, 0)).toLocaleString('en-US');
  assert.ok(!road.includes(`<b>${total}</b>`), 'no total of expected reports as a headline figure');
  assert.equal((road.split('id="shRecs"')[1].split('</table>')[0].match(/<tr><td>/g) || []).length, Math.min(8, AL.recommendations.length));
  assert.equal((road.split('id="shInd"')[1].split('</table>')[0].match(/<tr/g) || []).length, 1 + 6 + 1);
  assert.match(road, /aria-pressed="true" data-ind-class="roads"/); assert.match(light, /aria-pressed="true" data-ind-class="lighting"/);
  assert.ok(light.includes(`<td class="sh-n">${IND.classes.lighting.closure.median_days.toLocaleString('en-US')}</td>`));
  assert.ok(road.includes(IND.repeat_caveat_ar)); assert.match(road, /تحتاج سجلات الصيانة/); assert.match(road, /لا تتوفر بيانات بعد/);
  assert.match(road, /قياس الأثر قبل وبعد/); assert.match(road, /فرق الفروق/); assert.match(road, /لا يُدَّعى تحسّن/);
  assert.ok(!/الذكاء الاصطناعي/.test(road));
  // «مؤشر تكرار البلاغ بعد الإغلاق»: after-closure share beside each neighbourhood's base rate, never repair verification
  const rc = IND.recurrence_after_closure;
  assert.ok(road.includes(rc.name_ar) && road.includes(rc.verdict_ar) && road.includes(rc.limit_ar));
  assert.equal((road.split('id="shRecur"')[1].split('</table>')[0].match(/<tr><td>/g) || []).length, 4);   // 2 classes x 30 / 60 days
  assert.match(rc.limit_ar, /ليس تحققًا من الإصلاح/);
  for (const c of Object.values(rc.classes)) for (const x of Object.values(c.windows)) {
    assert.ok(x.closures > 1000 && x.after_closure > 0 && x.base_rate > 0);
    assert.equal(x.signal, x.ratio >= rc.policy.min_ratio && x.z >= rc.policy.min_z);
  }
  // city-level treatment works beside the 940 reports: descriptive, December 2025 excluded, gaps stated
  const tr = IND.treatment_city;
  assert.ok(road.includes('id="shTreatment"') && road.includes(tr.limit_ar) && road.includes(tr.gaps_ar));
  assert.ok(!('2025-12' in tr.months) && Object.keys(tr.months).length === 11);
  assert.equal(tr.months['2025-10'].pothole_repair.value, 10758);
  assert.equal(tr.months['2025-01'].sidewalk_repair.reports, null, 'no sidewalk reports before 2026');
});
