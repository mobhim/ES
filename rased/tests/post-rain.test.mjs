// Forecast register v2 on the site (owner decisions, 2026-12-14): «خطر بعد المطر» (target b, the model that passed),
// the approved no-win line for the next-quarter ranking (target a), the approved heat sentence, and the 940 licence
// conditions (B-04). Target (c) stays internal: it is not in the published file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forecastHtml, postRainHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, ES), 'utf8'));
const V2 = read('data/real/forecast-v2-940.json'), FC = read('data/real/forecast-940.json'), CA = read('data/real/causes-940.json');
const NO_WIN = 'لم يتفوق نموذج على خط المقارنة؛ المعروض هو خط المقارنة';

test('published file: (a) no win, (b) rows with range and three reasons, no (c)', () => {
  assert.equal(V2.schema, 'sahood.forecast-v2-940/1');
  assert.equal(V2.a.status, 'no_win'); assert.equal(V2.a.text_ar, NO_WIN);
  assert.ok(!('c' in V2), 'timing model stays internal');
  assert.match(V2.data_snapshot_sha256, /^[0-9a-f]{64}$/);
  const b = V2.b;
  assert.equal(b.title_ar, 'خطر بعد المطر');
  assert.equal(b.rows.length, b.hoods);
  for (const r of b.rows) {
    assert.ok(r.lo <= r.p && r.p <= r.hi && r.lo >= 0 && r.hi <= 1, r.h);
    assert.equal(r.reasons_ar.length, 3, r.h);
  }
  for (let i = 1; i < b.rows.length; i++) assert.ok(b.rows[i - 1].u >= b.rows[i].u, 'ranked by rain uplift');
  for (const r of b.rows) {
    assert.ok(r.u_lo <= r.u && r.u <= r.u_hi, `uplift range ${r.h}`);
    assert.ok(Math.abs(r.p - r.p0 - r.u) < 2e-4, `uplift = p - p(no rain) ${r.h}`);
  }
  assert.ok(b.test.ci[0] > 0 && b.test.brier_model < b.test.brier_best, 'the register pass, as stored');
  assert.equal(b.test.events, 7);
});

test('card: limits visible (7 rain days; worse than the baseline for potholes), range, reasons, licence line', () => {
  const h = postRainHtml(V2);
  assert.match(h, /<h4>خطر بعد المطر: زيادة الخطر بسبب المطر<\/h4>/);
  assert.match(h, /id="shPrDisplay">ترتيب الأحياء حسب الزيادة اختيار عرض، ولم يكن جزءًا من الاختبار المسجّل مسبقًا/);
  assert.match(h, /لا أثر سببي مثبت/);
  const lim = /<ul class="sh-plain sh-dim" id="shPrLimits">(.*?)<\/ul>/s.exec(h)[1];
  assert.match(lim, /7 أيام مطر فقط في الاختبار/);
  assert.match(lim, /على بلاغات الحفر تحديدًا كان النموذج أسوأ من خط المقارنة/);
  assert.match(h, /النطاقات: من 10% إلى 90%/);
  assert.match(h, /أهم ثلاثة أسباب/);
  assert.equal((h.match(/sh-pr-why/g) || []).length, 20, 'top 5 shown + 15 folded, each with its reasons');
  assert.match(h, /id="shPrLicence">مشتق من بلاغات 940 .*منصة بلدي \(وزارة البلديات والإسكان\).*رخصة المشاع الإبداعي \(لم يُحدَّد نوعها\).*لا يعني اعتمادًا.*href="data\/real\/LICENSE-open-data\.txt"/s);
  assert.equal(postRainHtml(null), '');
});

test('next-quarter card carries the approved no-win line (roads only)', () => {
  assert.ok(forecastHtml(FC, (x) => x.k, 'road', null, null, V2).includes(`id="shFcV2">${NO_WIN}.`));
  assert.ok(!forecastHtml(FC, (x) => x.k, 'lighting', null, null, V2).includes('shFcV2'));
  assert.ok(!forecastHtml(FC, (x) => x.k, 'road', null, null, null).includes('shFcV2'));
});

test('heat: the approved sentence, the periods and the method name, no other number', () => {
  const f = CA.climate.findings_ar.find((x) => x.includes('الحر الشديد'));
  assert.ok(f.startsWith('لم يدعم اختبار مسجّل مسبقًا (انحدار بواسون'), f);
  assert.match(f, /بلاغات الطرق من يناير 2025 إلى سبتمبر 2026/); assert.match(f, /بلاغات الحفر من يناير إلى سبتمبر 2026/);
  assert.deepEqual([...new Set(f.replace('ERA5-Land', '').match(/\d+/g))].sort(), ['2025', '2026'], 'only the years of the periods (ERA5 is a name)');
  assert.doesNotMatch(JSON.stringify(CA.climate), /بانتظار بيانات ERA5-Land/);
});
