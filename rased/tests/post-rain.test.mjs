// Forecast register v2 on the site (owner decisions, 2026-12-14): «خطر بعد المطر» (target b, the model that passed),
// the approved no-win line for the next-quarter ranking (target a), the approved heat sentence, and the 940 licence
// conditions (B-04). Target (c) stays internal: it is not in the published file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { forecastHtml, postRainHtml, overlapRuns, overlapNoteAr } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (p) => JSON.parse(readFileSync(new URL(p, ES), 'utf8'));
const V2 = read('data/real/forecast-v2-940.json'), FC = read('data/real/forecast-940.json'), CA = read('data/real/causes-940.json');
const NO_WIN = 'لم يتفوق نموذج على خط المقارنة؛ المعروض هو خط المقارنة';

test('published file: (a) no win, (b) rows with range, three reasons and one plain uplift reason, no (c)', () => {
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
  for (const r of b.rows) assert.ok(Math.abs(r.p_full - r.p0_full - r.u_full) < 2e-4, `full-data uplift = p - p(no rain) ${r.h}`);
  assert.ok(b.test.ci[0] > 0 && b.test.brier_model < b.test.brier_best, 'the register pass, as stored');
  assert.equal(b.test.events, 7);
});

// word budget (owner, 2026-12-14): only one summary line stays visible; the card and the (a) line sit behind one toggle
test('collapsed: one visible summary line read from the file, everything else behind one toggle', () => {
  const h = postRainHtml(V2), r = V2.b.rows[0];
  const [outside, inside] = h.split('<details class="sh-more" id="shPrToggle"><summary>الأحياء الخمسة الأولى والحدود</summary>');
  assert.ok(inside, 'one toggle');
  const line = /<p id="shPrSummary">(.*?)<\/p>/s.exec(outside)[1];
  const pt = (x) => `+${(x * 100).toFixed(1)}`;
  assert.equal(line.replace(/<[^>]+>/g, ''), `أعلى زيادة مقدَّرة للخطر بعد المطر: ${r.h} · ${r.m} (${pt(r.u)} نقطة، من ${pt(r.u_lo)} إلى ${pt(r.u_hi)})`);
  assert.ok(line.replace(/<[^>]+>/g, '').replace(' · ', ' ').split(/\s+/).length <= 14, '≤ 14 words');
  // nothing else outside the toggle: no list, no limits line, no (a) line, no heading
  assert.equal(outside.replace(/<p id="shPrSummary">.*?<\/p>/s, '').replace(/<[^>]+>/g, '').trim(), '');
  for (const id of ['shPrLead', 'shPrLimit', 'shFcV2', 'shPrOverlap', 'shPrDetails']) assert.ok(inside.includes(`id="${id}"`), id);
  assert.equal((h.match(/<details /g) || []).length, 2, 'the toggle and «التفاصيل والحدود» inside it');
  // never hard-coded: a different top row changes the line
  const alt = structuredClone(V2); alt.b.rows[0] = { ...r, h: 'حي تجريبي', u: 0.123, u_lo: 0.05, u_hi: 0.2 };
  assert.match(postRainHtml(alt), /حي تجريبي<span class="sh-dim"> · [^<]+<\/span> \(<bdi dir="ltr">\+12\.3<\/bdi> نقطة، من <bdi dir="ltr">\+5\.0<\/bdi> إلى <bdi dir="ltr">\+20\.0<\/bdi>\)/);
});

test('card: simplified; one limits line visible, the rest under «التفاصيل والحدود»', () => {
  const h = postRainHtml(V2).split('<summary>الأحياء الخمسة الأولى والحدود</summary>')[1];
  const [vis, det] = h.split('<details class="sh-more" id="shPrDetails"><summary>التفاصيل والحدود</summary>');
  assert.ok(det, 'details block present');
  assert.match(vis, /<h4>خطر بعد المطر<\/h4>/);
  assert.match(vis, /id="shPrLead">أي الأحياء يرفع المطر خطر البلاغات فيها أكثر من غيرها/);
  assert.match(vis, /id="shPrLimit">تقدير أولي: اختُبر على 7 أيام مطر فقط، ولا يُستعمل للحفر تحديدًا\.<\/p>/);
  assert.equal((vis.match(/<li /g) || []).length, 5, 'top 5 visible');
  assert.equal((vis.match(/sh-pr-why/g) || []).length, 5, 'one plain reason each');
  for (const r of V2.b.rows.slice(0, 5)) assert.ok(vis.includes(`السبب الأبرز: ${r.why_ar}`), r.h);
  // nothing technical in the visible part
  for (const w of ['براير', 'شابلي', 'تعزيز', 'إعادة تدريب', 'رخصة', 'اختيار عرض', 'يخفض التوقع', 'ترفع التوقع']) assert.ok(!vis.includes(w), w);
  // the details still carry everything
  assert.match(det, /id="shPrDisplay">ترتيب الأحياء حسب الزيادة اختيار عرض، ولم يكن جزءًا من الاختبار المسجّل مسبقًا/);
  assert.match(det, /لا أثر سببي مثبت/);
  const lim = /<ul class="sh-plain sh-dim" id="shPrLimits">(.*?)<\/ul>/s.exec(det)[1];
  assert.match(lim, /7 أيام مطر فقط في الاختبار/);
  assert.match(lim, /على بلاغات الحفر تحديدًا كان النموذج أسوأ من خط المقارنة/);
  assert.match(det, /مقياس براير 0\.138 مقابل 0\.152/);
  assert.match(det, /الأرقام والنطاقات من 100 إعادة تدريب على أحياء مسحوبة بالإرجاع: الرقم وسيطها، والنطاق من 10% إلى 90% منها/);
  assert.match(det, /أهم ثلاثة أسباب/);
  assert.match(det, /شابلي الدقيقة على الزيادة/);
  assert.match(det, /id="shPrCeiling">لماذا يتكرر «بلاغاتها السابقة أقل»: في \d+ حيًا احتمال البلاغ فيها بلا مطر 95% فأكثر/);
  assert.match(det, /ولا يعني أن الأحياء الأعلى بلاغات أقل حاجة للفحص/);
  assert.equal((det.match(/sh-pr-reasons/g) || []).length, 20, 'top 20 with their three reasons');
  assert.match(det, /id="shPrLicence">مشتق من بلاغات 940 .*منصة بلدي \(وزارة البلديات والإسكان\).*رخصة المشاع الإبداعي \(لم يُحدَّد نوعها\).*لا يعني اعتمادًا.*href="data\/real\/LICENSE-open-data\.txt"/s);
  assert.equal(postRainHtml(null), '');
});

test('plain reason: the largest positive uplift Shapley group, stated as a level against the other neighbourhoods', () => {
  for (const r of V2.b.rows.slice(0, 20)) {
    assert.ok(r.why_ar && r.why_pts > 0, r.h);
    // owner's wording (2026-12-14): «بلاغاتها السابقة أقل من X% من الأحياء», «شوارعها أقصر من X% من الأحياء»
    assert.match(r.why_ar, /^(بلاغاتها السابقة|شوارعها|أرضها|مطرها \(يوم المطر وما قبله\)|بلاغات جوارها \(28 يومًا\)) (أكثر|أقل|أطول|أقصر|أعلى|أخفض) من \d{1,3}% من الأحياء$|^موقعها في بلدية /, r.why_ar);
  }
});

// fix 2026-12-14: the point used to be the full-data fit and the range the refits' percentiles widened to reach it, so the
// point sat ON a bound (all of the top 5). Now point and range come from the same refits; no point may touch a bound.
test('every shown point lies strictly inside its range, as stored and as displayed', () => {
  const pt = (x) => (x * 100).toFixed(1);                                 // the card's rounding (ptR / pcR one decimal)
  for (const r of V2.b.rows) {
    assert.ok(r.u_lo < r.u && r.u < r.u_hi, `uplift ${r.h}: ${r.u_lo} < ${r.u} < ${r.u_hi}`);
    assert.ok(r.lo < r.p && r.p < r.hi, `probability ${r.h}: ${r.lo} < ${r.p} < ${r.hi}`);
  }
  const h = postRainHtml(V2);
  const vis = h.split('<details class="sh-more" id="shPrDetails">')[0].split('id="shPrToggle"')[1];
  const shown = [...vis.matchAll(/<b><bdi dir="ltr">([^<]+)<\/bdi> نقطة<\/b> <span class="sh-dim">\(النطاق من <bdi dir="ltr">([^<]+)<\/bdi> إلى <bdi dir="ltr">([^<]+)<\/bdi>\)/g)];
  assert.equal(shown.length, 5);
  for (const [, u, lo, hi] of shown) assert.ok(u !== lo && u !== hi, `displayed ${u} touches its range ${lo} … ${hi}`);
  for (const r of V2.b.rows.slice(0, 20)) assert.ok(pt(r.u) !== pt(r.u_lo) && pt(r.u) !== pt(r.u_hi), `displayed uplift ${r.h}`);
});

// the approved no-win line moved from the next-quarter card into the post-rain toggle (owner, 2026-12-14, word budget)
test('the approved no-win line (target a) sits behind the post-rain toggle, not on the next-quarter card', () => {
  const inside = postRainHtml(V2).split('id="shPrToggle"')[1];
  assert.ok(inside.includes(`id="shFcV2">${NO_WIN}.`));
  assert.ok(!inside.split('id="shFcV2"')[0].includes('id="shPrDetails"'), 'above «التفاصيل والحدود», not inside it');
  for (const c of ['road', 'lighting']) assert.ok(!forecastHtml(FC, (x) => x.k, c, null, null).includes('shFcV2'), c);
  const noA = structuredClone(V2); delete noA.a;
  assert.ok(!postRainHtml(noA).includes('shFcV2'));
});

// ranks 3–5 had near-equal medians with overlapping ranges (owner, 2026-12-14): the order among overlapping ranks is
// stated as not meaningful, from an overlap check on the data, never a fixed sentence
test('overlap note: generated from the ranges of the shown rows', () => {
  const R = (lo, hi) => ({ u_lo: lo, u: (lo + hi) / 2, u_hi: hi });
  assert.deepEqual(overlapRuns([R(0.5, 0.6), R(0.3, 0.4), R(0.1, 0.2)]), []);
  assert.equal(overlapNoteAr([R(0.5, 0.6), R(0.3, 0.4), R(0.1, 0.2)]), '');
  assert.deepEqual(overlapRuns([R(0.5, 0.6), R(0.3, 0.4), R(0.25, 0.35), R(0.2, 0.3), R(0.0, 0.1)]), [[2, 4]]);
  assert.match(overlapNoteAr([R(0.5, 0.6), R(0.3, 0.4), R(0.25, 0.35), R(0.2, 0.3), R(0.0, 0.1)]), /^تتداخل نطاقات المراتب من 2 إلى 4 /);
  assert.deepEqual(overlapRuns([R(0.5, 0.6), R(0.55, 0.7), R(0.1, 0.2), R(0.15, 0.3)]), [[1, 2], [3, 4]]);
  assert.match(overlapNoteAr([R(0.5, 0.6), R(0.55, 0.7), R(0.1, 0.2), R(0.15, 0.3)]), /المرتبتين 1 و2، والمرتبتين 3 و4/);
  // the published top 5: recompute the overlaps independently and compare with the line on the card
  const top = V2.b.rows.slice(0, 5), runs = [];
  for (let i = 0, s = 0; i < top.length; i++) {
    const last = i === top.length - 1 || !(top[i + 1].u_lo <= top[i].u_hi && top[i].u_lo <= top[i + 1].u_hi);
    if (last) { if (i > s) runs.push([s + 1, i + 1]); s = i + 1; }
  }
  assert.deepEqual(overlapRuns(top), runs);
  const h = postRainHtml(V2), note = /id="shPrOverlap">([^<]*)</.exec(h);
  if (!runs.length) assert.equal(note, null);
  else {
    assert.equal(note[1], overlapNoteAr(top));
    for (const [a, b] of runs) assert.ok(note[1].includes(`${a}`) && note[1].includes(`${b}`));
    assert.ok(h.indexOf('id="shPrOverlap"') > h.indexOf('class="sh-pr-list"') && h.indexOf('id="shPrOverlap"') < h.indexOf('id="shPrDetails"'), 'right under the top 5, in the expanded card');
  }
});

test('heat: the approved sentence, the periods and the method name, no other number', () => {
  const f = CA.climate.findings_ar.find((x) => x.includes('الحر الشديد'));
  assert.ok(f.startsWith('لم يدعم اختبار مسجّل مسبقًا (انحدار بواسون'), f);
  assert.match(f, /بلاغات الطرق من يناير 2025 إلى سبتمبر 2026/); assert.match(f, /بلاغات الحفر من يناير إلى سبتمبر 2026/);
  assert.deepEqual([...new Set(f.replace('ERA5-Land', '').match(/\d+/g))].sort(), ['2025', '2026'], 'only the years of the periods (ERA5 is a name)');
  assert.doesNotMatch(JSON.stringify(CA.climate), /بانتظار بيانات ERA5-Land/);
});
