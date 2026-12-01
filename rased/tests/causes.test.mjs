// Probable-cause card: js/causes.js gives the same card as the backend (fixtures/causes-parity.json, written by
// ES-rased backend/tests/test_causes.py), the neighbourhood cards in data/real/causes-940.json are well formed,
// and the page never states a cause as certain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as CA from '../js/causes.js';
import { causesHtml, patternsHtml, climateHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const DOC = JSON.parse(readFileSync(new URL('data/real/causes-940.json', ES), 'utf8'));
const FX = JSON.parse(readFileSync(new URL('fixtures/causes-parity.json', import.meta.url), 'utf8'));
const HL = JSON.parse(readFileSync(new URL('rased/twin/v1/SA-04/alahsa/hoods-940.json', ES), 'utf8'));
const KEYS = ['excavation_reinstatement', 'recurrence_after_repair', 'water_drainage', 'heavy_traffic', 'unknown'];

test('parity: the page computes the same card as the backend', () => {
  assert.ok(FX.cases.length >= 10);
  for (const c of FX.cases) assert.deepEqual(CA.probableCause(c.root_causes, c.hood_card), c.out, c.name);
});

test('rules: never certain; water only with 940 support; unknown without evidence', () => {
  assert.equal(CA.probableCause([], null).probable, 'unknown');
  const low = { key: 'water', ar: 'موضع منخفض', evidence: [{ source: 'DEM', ar: 'أخفض من محيطه' }] };
  assert.ok(!CA.probableCause([low], null).causes.some((c) => c.key === 'water_drainage'));
  for (const c of FX.cases) for (const x of c.out.causes) assert.ok(['low', 'medium'].includes(x.conf));
});

test('neighbourhood cards: evidence, confidence and the data needed, for every neighbourhood', () => {
  assert.equal(DOC.hoods_list.length, DOC.hoods);
  for (const h of DOC.hoods_list) {
    assert.ok(h.causes.length >= 1 && h.road_h1_2026 > 0);
    for (const c of h.causes) {
      assert.ok(KEYS.includes(c.key) && ['low', 'medium'].includes(c.conf), `${h.h} ${c.key}`);
      assert.ok(c.evidence.length && c.needs.length);
      if (c.key === 'water_drainage') assert.match(c.evidence.map((e) => e.ar).join(' '), /مغمورة بالمياه|ضعف مستوى الأشهر المجاورة/);
    }
    if (h.k != null) assert.equal(HL.hoods[h.k].osm, h.osm);
  }
  assert.equal(Object.values(DOC.first_cause_tally).reduce((s, v) => s + v.low + v.medium, 0), DOC.hoods);
  assert.match(DOC.disclaimer_ar, /وليس تشخيصًا/);
  assert.equal(DOC.rules.kind, 'policy');
});

test('card HTML: probable cause, confidence, evidence with its level, data to confirm, disclaimer', () => {
  const h = DOC.hoods_list.find((x) => x.causes[0].conf === 'medium');
  const html = CA.cardHtml(CA.probableCause(null, h), DOC.period_ar);
  assert.match(html, /ثقة متوسطة/);
  assert.match(html, /على مستوى الحي/);
  assert.match(html, /يلزم للتأكيد/);
  assert.match(html, /وليس تشخيصًا/);
  assert.ok(!/السبب المؤكد|ثقة عالية/.test(html));
  assert.match(CA.cardHtml(CA.probableCause(null, null)), /غير مطابق في بلاغات 940/);
  assert.equal(CA.hoodCardOf(DOC, 'nowhere', 'x'), null);
  const [key, i] = Object.entries(DOC.twin_hoods)[0];
  assert.equal(CA.hoodCardOf(DOC, ...key.split('|')), DOC.hoods_list[i]);
});

test('recurring patterns: chronic neighbourhoods per class, from the file', () => {
  const h = patternsHtml(DOC, (x) => x.k);
  for (const s of ['road', 'lighting']) assert.ok(h.includes(`<b>${DOC.patterns[s].chronic}</b>`), s);
  assert.match(h, /الأنماط المتكررة/); assert.match(h, /لا إثبات أن الضرر نفسه عاد/);
  assert.equal((h.match(/<tr><td>/g) || []).length, DOC.patterns.road.top.length + DOC.patterns.lighting.top.length);
  for (const x of DOC.hoods_list) for (const s of ['road', 'lighting']) assert.equal(x.pattern[s].chronic, x.pattern[s].quarters_in_top20 >= 4);
});

test('climate: a named source, the findings as measured (also where there is no relation), eighteen months', () => {
  const c = DOC.climate, h = climateHtml(DOC);
  assert.match(c.source_ar, /Open-Meteo/); assert.equal(c.months.length, 18);
  assert.ok(c.relation.flood.spearman_rain > 0.5 && Math.abs(c.relation.road.spearman_rain) < 0.3);
  assert.match(h, /لا ترتبط بالمطر شهريًا/); assert.match(h, /وليست سببًا مثبتًا لحي بعينه/);
  assert.equal((h.match(/<tr[^>]*><td>/g) || []).length, 18);
  assert.equal((h.match(/<tr class="on">/g) || []).length, c.wet_months.length);
});

test('needs-records causes are never stated as a cause; the card lists them as waiting', () => {
  const pc = CA.probableCause(null, DOC.hoods_list[0]);
  assert.deepEqual(pc.needs_records.map((x) => x.key), ['material_quality', 'contractor_performance']);
  const html = CA.cardHtml(pc, DOC.period_ar);
  assert.equal((html.match(/تحتاج سجلات الصيانة/g) || []).length, 2);
  assert.ok(!pc.causes.some((c) => ['material_quality', 'contractor_performance'].includes(c.key)));
});

test('«لماذا تتكرر؟»: the tally and the top neighbourhoods, as probable causes', () => {
  const html = causesHtml(DOC, (h) => h.k);
  assert.match(html, /السبب المحتمل حسب الحي/);
  assert.equal((html.split('id="shNeedsRecords"')[0].match(/<tr><td>/g) || []).length, 12);
  assert.equal((html.match(/تحتاج سجلات الصيانة/g) || []).length, 2, 'material quality and contractor performance wait for maintenance records');
  assert.match(html, /لا تُنشأ أسماء مقاولين/);
  assert.match(html, /وليس تشخيصًا/);
  const t = DOC.first_cause_tally.excavation_reinstatement;
  assert.ok(html.includes(`<b>${t.low + t.medium}</b>`));
});
