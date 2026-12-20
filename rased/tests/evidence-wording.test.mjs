// Evidence rebuild (ES-rased docs/evidence/EVIDENCE_REBUILD_2026-12.md, register entry 3; wording approved by the owner
// 2026-12-19). The repeat rate (77%) equals chance for the neighbourhoods' report volume, so it is never shown as a repeat
// or repair-failure figure; the forecast shows its Spearman skill against «the last quarter alone» with the 95% interval.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dashboardHtml, forecastHtml, PARTNERSHIP } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const txt = (rel) => readFileSync(new URL(rel, ES), 'utf8');
const read = (rel) => JSON.parse(txt(rel));
const IND = read('data/real/indicators-940.json'), AL = read('data/real/alerts-940.json'), FC = read('data/real/forecast-940.json');
const IMP = read('data/real/impact-coverage-940.json');
const strip = (h) => h.replace(/<[^>]+>/g, ' ');
const REPEAT77 = /77(\.0)?\s*[%٪]/;
// «77%» as a repeat or repair-failure claim: 77% in the same sentence as a repeat / failure / return word. Other 77% figures
// on the site (alert-rule precision against the baseline) are different tests and stay.
const REPEAT_WORDS = /تكرار|يتكرر|فشل|العودة|عاد البلاغ|repeat|failure/i;
const repeatClaims = (h) => strip(h).split(/[.؛\n]/).filter((x) => REPEAT77.test(x) && REPEAT_WORDS.test(x));

test('no «77%» repeat or failure claim on the dashboard, in the summary or in the partnership path', () => {
  for (const cls of ['roads', 'lighting']) {
    const html = dashboardHtml(AL, IND, FC, cls);
    assert.deepEqual(repeatClaims(html), [], cls);
    assert.ok(!html.includes('تكرار خلال 30 يومًا من الإغلاق'), 'the repeat column is removed (row 1)');
    const head = html.split('id="shInd"')[1].split('</thead>')[0];
    assert.equal((head.match(/<th>/g) || []).length, 6);
    const body = html.split('id="shInd"')[1].split('</table>')[0].split('<tbody>')[1];
    for (const row of body.split('</tr>').filter((r) => r.includes('<td'))) assert.equal((row.match(/<td/g) || []).length, 6, 'six cells per row, no repeat rate');
    assert.ok(!/التكرار خلال 30 يومًا من الإغلاق \d/.test(html), 'the impact baseline does not quote the repeat rate');
  }
  const summary = txt('summary.html');
  assert.deepEqual(repeatClaims(summary), []);
  assert.doesNotMatch(summary, /منع تكراره/);
  assert.doesNotMatch(summary, /صاهود يضيف التكرار/);
  assert.ok(!PARTNERSHIP.some((s) => /^التكرار والأولوية/.test(s[1])));
});

test('the repeat caveat and verdict carry the rebuild: equal to chance, with the interval', () => {
  const v = IND.repeat_vs_chance;
  assert.ok(v.closures > 7000 && v.observed > 0 && v.expected_chance > 0);
  assert.ok(v.excess_ci95[0] < 0 && v.excess_ci95[1] > 0, 'the excess interval includes zero');
  assert.match(IND.repeat_caveat_ar, /لا زيادة فوق الصدفة \([+-]\d+\.\d\d نقطة مئوية، فترة 95%: من [+-]\d+\.\d\d إلى [+-]\d+\.\d\d\)/);
  assert.doesNotMatch(IND.repeat_caveat_ar, REPEAT77);
  const r = IND.recurrence_after_closure.verdict_ar;
  assert.ok(r.includes(`${(100 * v.observed).toFixed(1)}% مقابل ${(100 * v.expected_chance).toFixed(1)}% متوقعة بالصدفة`), r);
  assert.match(r, /لا يدل على جودة الإصلاح/);
  const road = dashboardHtml(AL, IND, FC, 'roads');
  assert.ok(road.includes(`<p class="sh-dim" id="shIndCaveat">${IND.repeat_caveat_ar}</p>`));
});

test('the forecast sentence shows the Spearman skill with its 95% interval, from the rebuild', () => {
  for (const cls of ['road', 'lighting']) {
    const sk = IMP.classes[cls].skill;
    assert.ok(sk && sk.skill_ci95.length === 2 && sk.quarters === 4);
    const html = forecastHtml(FC, () => null, cls, IMP, null);
    const line = html.split('id="shFcVsLast"')[1].split('</p>')[0];
    assert.ok(line.includes(sk.skill_ar), cls);
    assert.match(sk.skill_ar, new RegExp(`المهارة ${sk.skill.toFixed(2)}، فترة 95%: ${sk.skill_ci95[0].toFixed(2)}–${sk.skill_ci95[1].toFixed(2)}`));
    // the decision rule: «does not beat» whenever the interval reaches zero
    assert.equal(sk.beats_last_quarter, sk.skill_ci95[0] > 0);
    assert.match(sk.skill_ar, sk.beats_last_quarter ? /في تطابق الترتيب يتفوق على/ : /في تطابق الترتيب لا يتفوق على/);
    assert.ok(!line.includes('فلا يُقال إن التوقع يتفوق على الربع السابق'));
    // row 8: the Spearman tile beside the last quarter
    assert.ok(html.includes(`<b>${FC.classes?.[cls]?.backtest?.published?.spearman?.toFixed(2) ?? FC.backtest.published.spearman.toFixed(2)}</b>سبيرمان<span class="sh-dim" id="shFcRhoLast">الربع السابق ${sk.rho_last.toFixed(2)}</span>`));
  }
  assert.match(IMP.classes.road.skill.skill_ar, /أما نسبة البلاغات في أعلى 20% من الأحياء فلا يتفوق/);
  assert.match(IMP.classes.lighting.skill.skill_ar, /ولم نحسب لهذا الفرق فترة ثقة/);   // no interval was computed for lighting coverage
});

test('without the coverage file the forecast keeps the old cautious sentence and claims no skill', () => {
  const html = forecastHtml(FC, () => null, 'road', null, null);
  assert.match(html, /فلا يُقال إن التوقع يتفوق على الربع السابق/);
  assert.doesNotMatch(html, /المهارة/);
});
