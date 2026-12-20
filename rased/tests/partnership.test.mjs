// Partnership path and wording review: the nine-step path inside the Amanah's own report flow, the plain statements
// (works with the Amanah's records, runs on open data today, needs a regular export), claim tags of four kinds for
// every section, and the printable summary built from the published data files with the same tags.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PARTNERSHIP, PARTNER_STATE_AR, PARTNERSHIP_NOTES, partnershipHtml, CLAIMS, CLAIM_AR, claimsLegendHtml, VERDICT_AR, MESSAGE } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, ES), 'utf8'));
const summary = readFileSync(new URL('summary.html', ES), 'utf8');
const page = readFileSync(new URL('rased/js/real-page.js', ES), 'utf8');

test('partnership path: Baladi first, the Amanah registers, SAHOOD adds, …, the maintenance record returns and SAHOOD learns', () => {
  assert.equal(PARTNERSHIP.length, 9);
  assert.deepEqual(PARTNERSHIP.map((s) => s[0]), ['بلدي', 'الأمانة تسجّل البلاغ', 'صاهود يضيف', 'البلدية', 'المقاول', 'الإصلاح', 'الإغلاق', 'سجل الصيانة يعود لصاهود', 'صاهود يعيد الحساب مع كل ربع']);
  assert.match(PARTNERSHIP[1][1], /نسخة في صاهود/);
  assert.match(PARTNERSHIP[2][1], /^الأولوية والسبب المحتمل لكل بلاغ وحي؛ والتكرار حين تصل البلاغات بإحداثياتها\.$/);   // evidence rebuild row 5
  // the two steps that need the Amanah's export say so; nothing the Amanah already does is claimed by SAHOOD
  assert.deepEqual(PARTNERSHIP.filter((s) => s[2] === 'export').map((s) => s[0]), ['الأمانة تسجّل البلاغ', 'سجل الصيانة يعود لصاهود']);
  for (const s of PARTNERSHIP) assert.ok(s[2] in PARTNER_STATE_AR, s[0]);
  const h = partnershipHtml();
  assert.equal((h.match(/<li data-state=/g) || []).length, 9);
  // step 6, owner 2026-12-04 (report v3): a trial demo, not operational; no «يعمل اليوم» chip on it
  assert.deepEqual(PARTNERSHIP[5], ['الإصلاح', 'توثيق قبل وبعد ضمن عرض تجريبي غير معتمد تشغيليًا؛ والتحقق المعتمد من جودة الإصلاح في المرحلة القادمة.', 'trial']);
  assert.ok(h.includes(`<li data-state="trial"><span class="sh-i">6</span><b>الإصلاح</b><span>${PARTNERSHIP[5][1]}</span></li>`), 'step 6 without a state chip');
  assert.doesNotMatch(h, /يُوثَّق بصورة قبل وبعد في راصد، ويعتمده المهندس/);
  assert.match(h, /شراكة داخل المسار القائم، لا نظامًا منفصلًا/);
});

test('plain statements: with the Amanah\'s records, not instead of Baladi; open data today; a regular export (files, then API)', () => {
  const t = PARTNERSHIP_NOTES.join(' ');
  assert.match(t, /يعمل مع سجلات الأمانة القائمة، ولا يستبدل بلدي ولا أنظمة الأمانة/);
  assert.match(t, /اليوم تعمل المنصة على البيانات المفتوحة المنشورة فقط/);
  assert.match(t, /تصديرًا دوريًا للبلاغات وسجلات الصيانة: ملفات يومية أو أسبوعية أولًا، ثم ربطًا آليًا \(API\) لاحقًا/);
  for (const n of PARTNERSHIP_NOTES) assert.ok(partnershipHtml().includes(n));
});

test('claim tags: four kinds, every rule uses one of them, the legend explains each', () => {
  assert.deepEqual(Object.keys(CLAIM_AR), ['real', 'analysis', 'demo', 'planned']);
  assert.deepEqual(Object.values(CLAIM_AR), ['بيانات حقيقية', 'تحليل', 'عرض توضيحي', 'مخطط له']);
  assert.ok(CLAIMS.length >= 30);
  for (const [sel, tag] of CLAIMS) assert.ok(CLAIM_AR[tag] && sel.length > 2, sel);
  const of = (id) => CLAIMS.find(([sel]) => sel === id)?.[1];
  assert.equal(of('#shForecast'), 'analysis'); assert.equal(of('#shAlerts'), 'analysis'); assert.equal(of('#shDashboard'), 'analysis');
  assert.equal(of('#shCentral'), 'real'); assert.equal(of('#shPartnership'), 'planned'); assert.equal(of('#v-rased #s-capture'), 'demo');
  const L = claimsLegendHtml();
  for (const ar of Object.values(CLAIM_AR)) assert.ok(L.includes(ar));
  assert.equal((L.match(/<tr>/g) || []).length, 4);
});

test('wording: the agreed forecast sentence; nothing says that AI forecasts', () => {
  assert.equal(VERDICT_AR, 'اختبرنا نماذج تعلّم آلة متعددة على أرباع لم تدخل التدريب، ونُشر الأدق، وهو المتوسط التاريخي. النماذج الأعقد تحتاج سجلات صيانة أكثر لتتفوق.');
  for (const t of [page, summary]) assert.ok(!/الذكاء الاصطناعي (يتنبأ|يتوقع)|يتنبأ الذكاء الاصطناعي|تنبؤ بالذكاء الاصطناعي/.test(t));
  assert.ok(summary.includes(VERDICT_AR));
});

test('printable summary: built from the data files, tagged, with the partnership path', () => {
  const db = read('data/real/central-db.json'), fc = read('data/real/forecast-940.json'), al = read('data/real/alerts-940.json'), ind = read('data/real/indicators-940.json');
  const n = (v) => Math.round(v).toLocaleString('en-US'), pc = (v) => `${Math.round(v * 100)}%`;
  assert.ok(summary.includes(MESSAGE));
  // a priority ranking (owner, 2026-12-02): rank agreement and precision@k, with the count error's own note and reason
  assert.match(summary, /أداة ترتيب تُقاس بتطابق الترتيب ودقة أعلى 20%، لا تقدير لعدد البلاغات/);
  assert.ok(summary.includes(al.rejected.surge.ar) && summary.includes(al.not_validated.lighting.chronic.ar));
  for (const v of [n(db.reports.total), n(db.permits.total), n(al.total), fc.backtest.published.spearman.toFixed(2), fc.backtest.wape_note_ar, pc(fc.backtest.published.precision_at_k),
    fc.classes.lighting.backtest.published.spearman.toFixed(2), pc(al.rule_backtest.road.probability.precision), pc(al.rule_backtest.road.surge.precision), pc(al.rule_backtest.lighting.chronic.precision), n(ind.classes.roads.closure.p90_days)]) assert.ok(summary.includes(v), v);
  for (const tag of ['بيانات حقيقية', 'تحليل', 'مخطط له']) assert.ok(summary.includes(`<span class="tag">${tag}</span>`), tag);
  assert.ok(!/من تنبيهات الطرق كانت صحيحة/.test(summary), 'no single precision applied to all alerts');
  assert.match(summary, /بلدي ← الأمانة تسجّل البلاغ ونسخة منه في صاهود ← صاهود يضيف الأولوية والسبب المحتمل؛ والتكرار حين تصل البلاغات بإحداثياتها ← البلدية ← المقاول ← الإصلاح ← الإغلاق ← سجل الصيانة يعود لصاهود ← صاهود يعيد الحساب مع كل ربع/);
  assert.match(summary, /لا يستبدل بلدي ولا أنظمة الأمانة/); assert.match(summary, /ملفات يومية أو أسبوعية أولًا، ثم ربطًا آليًا \(API\) لاحقًا/);
  assert.match(summary, /لا يُدَّعى تحسّن قبل قياسه/); assert.match(summary, /لا تُنشأ أسماء مقاولين/);
  assert.ok(!/244 حياً|يتفوق قليلاً/.test(summary), 'the old model sentence is gone');
});
