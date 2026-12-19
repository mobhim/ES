// The v14 published figures (data/detector-eval-v14.json, from ES-rased register Entry 2, amendment 5: the single full
// held-out test run): both orientations, the weaknesses stated plainly, the Al-Ahsa slice labelled as indicative, and
// no confirmation-half (validation) figure anywhere public (owner, 2026-12-14).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { detectorEvalHtml, ALAHSA_LABEL_AR } from '../js/detector-eval-view.js';
import { specsSummaryHtml, FIELD_NOT_RERUN_AR } from '../js/specs-summary.js';

const D = JSON.parse(readFileSync(new URL('../data/detector-eval-v14.json', import.meta.url), 'utf8'));
const FC = JSON.parse(readFileSync(new URL('../data/field-check.json', import.meta.url), 'utf8'));
const txt = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

test('the file holds the full-test figures of the register (amendment 5 test result)', () => {
  assert.equal(D.threshold, 0.3);
  assert.equal(D.test.images, 2985);
  assert.equal(D.rule.holds, true);
  const u = D.full.upright, s = D.full.stored;
  assert.deepEqual([u.image_recall, s.image_recall, u.v13.image_recall, s.v13.image_recall], [0.9301, 0.936, 0.8686, 0.9236]);
  assert.equal(s.box_precision, 0.696);
  assert.ok(u.box_precision < 0.7 && s.box_precision < 0.7);
  assert.equal(s.ap50_effect, -0.045);
  assert.ok(s.ap50_effect_ci95[1] < 0, 'the stored-orientation CI excludes zero');
  assert.deepEqual([s.cover_false_alarms, s.v13_cover_false_alarms], [13, 33]);
  assert.deepEqual([D.alahsa_slice.photos, D.alahsa_slice.chance_links_estimate, D.alahsa_slice.label], [46, 0.16, 'indicative']);
});

test('the specifications show recall in both orientations vs v13, box precision below 0.70, the stored AP50 loss, covers, Al-Ahsa', () => {
  const t = txt(detectorEvalHtml(D));
  for (const s of ['1,875 من 2,016 صورة حفر قائمة', '(93.0%)', '1,887 بالاتجاه المحفوظ', '(93.6%)', 'الإصدار السابق (v13): 1,751 و1,862', '0.696', 'أقل من 0.70', 'أقل من v13 بمقدار 0.045', 'من −0.062 إلى −0.030', 'لا يشمل الصفر',
    '13 مقابل 33', ALAHSA_LABEL_AR, 'اقتراح آلي: يؤكده المفتش', 'ميغابايت', 'DINOv2-small', 'CC BY 4.0']) assert.ok(t.includes(s), s);
  assert.equal(ALAHSA_LABEL_AR, 'إرشادية فقط، نحو 16% روابط بالصدفة');
  // never a 9x% claim about where the pothole is
  for (const s of t.split(/[.:؛]/)) if (/9[0-9](\.[0-9]+)?%/.test(s)) assert.doesNotMatch(s, /مربع|مكان|موقع|يرسم|يحدد/, s);
});

test('the summary line: both recalls, v13, box precision below 0.70; v13 field figures are not shown as v14\'s', () => {
  const t = txt(specsSummaryHtml(D, FC));
  for (const s of ['يكتشف وجود حفرة في 1,875 من 2,016 صورة حفر قائمة (93.0%) و1,887 بالاتجاه المحفوظ (93.6%)',
    'وعلى مستوى الحفرة الواحدة يجد 1,497 من 2,423 حفرة (61.8%)', '0.696، أقل من 0.70', FIELD_NOT_RERUN_AR]) assert.ok(t.includes(s), s);
  for (const s of ['93.01%', '93.60%', '93%']) assert.ok(!t.includes(s), `no bare image-level percentage: ${s}`);
  assert.ok(!t.includes(`${FC.no_pothole_false_alarms} من ${FC.no_pothole_photos}`), 'the v13 field check is not under v14');
});

test('no confirmation-half figure (72.6% / 73.9% box precision) anywhere in the published site', () => {
  const root = fileURLToPath(new URL('../../', import.meta.url)), bad = [];
  const walk = (d) => { for (const f of readdirSync(d)) {
    const p = join(d, f); if (/node_modules|vendor|\.git$|tests$/.test(p)) continue;
    const st = statSync(p); if (st.isDirectory()) walk(p);
    else if (/\.(html|js|json|md|css)$/.test(f) && st.size < 5e6) {
      const s = readFileSync(p, 'utf8');
      // percentages anywhere; the bare decimals only in detector files (forecast data has unrelated 0.726 / 0.739)
      if (/72\.6\s*%|73\.9\s*%/.test(s) || (/detector|specs-summary/.test(f) && /0\.726\b|0\.739\b/.test(s))) bad.push(p);
    }
  } };
  walk(root);
  assert.deepEqual(bad, []);
});

test('owner condition 1a: the in-browser detector can differ from the evaluated pipeline, said in the summary and the detail', () => {
  const s = 'قد يختلف الكاشف في المتصفح قليلًا عن التشغيل المقيس: تطابق اقتراحه للصورة في 188 من 192 حالة فُحصت، وعلى بيانات التحقق كانت دقة الصورة في المتصفح أقل بنحو نصف نقطة. والأرقام المنشورة هنا للتشغيل المقيس.';
  assert.equal(D.page_path.ar, s);
  assert.equal(D.page_path.image_call_agrees, 188);
  assert.equal(D.page_path.cases, 192);
  assert.ok(txt(specsSummaryHtml(D, FC)).includes(s));
  assert.ok(txt(detectorEvalHtml(D)).includes(s));
  assert.match(D.page_path.en, /published figures are for the evaluated pipeline/);
  // the validation check (condition 1b) is reported as measured: stored image precision measurably lower
  const v = D.page_path.validation;
  assert.equal(v.photos, 2709);
  assert.ok(v.stored.img_P.ci95[1] < 0 && v.measurably_lower === 'stored image precision only');
  for (const [view, m] of [['stored', 'img_R'], ['upright', 'img_P'], ['upright', 'img_R']]) assert.ok(v[view][m].ci95[1] >= 0, `${view} ${m}`);
});

// Engineering review (owner, 2026-12-19, sections A and B approved): every percentage is shown with the counts it comes
// from; image level and per pothole are kept apart; the Al-Ahsa figure is 29 of 30 pothole photos, never «96.7% of 46».
test('A4: the counts behind the ratios are in the data file and reproduce every published ratio (test set only)', () => {
  const r4 = (c) => Math.round((c.k / c.n) * 1e4) / 1e4;
  for (const part of ['full', 'ticket_clean', 'alahsa_slice']) for (const view of ['stored', 'upright']) {
    const p = D[part][view], c = p.counts;
    assert.equal(r4(c.image_recall), p.image_recall, `${part} ${view} image recall`);
    assert.equal(r4(c.object_recall), p.box_recall, `${part} ${view} box recall`);
    assert.equal(r4(c.object_precision), p.box_precision, `${part} ${view} box precision`);
    assert.deepEqual([c.image_recall.k, c.image_recall.n], [p.tp, p.tp + p.fn]);
    for (const m of ['image_recall', 'image_precision', 'object_recall', 'object_precision']) {
      const [lo, hi] = c[m].wilson95; assert.ok(lo < c[m].k / c[m].n && c[m].k / c[m].n < hi, `${part} ${view} ${m} Wilson`);
    }
  }
  const s = D.full.stored.counts;
  assert.deepEqual([s.object_recall.k, s.object_recall.n, s.object_precision.n, s.object_recall.wilson95], [1497, 2423, 2151, [0.5983, 0.637]]);
  assert.match(D.counts_note.what, /secondary metric from the recorded run/);
  assert.match(D.counts_note.what, /Validation figures are not published here/);
  assert.match(D.counts_note.source_sha256, /^[0-9a-f]{64}$/);
});

test('A2: the detail gives the image-level counts, what counts as a found photo, and the per-pothole line with its interval', () => {
  const t = txt(detectorEvalHtml(D));
  for (const s of ['تُحسب الصورة مكتشَفة إذا اقترح الكاشف مربع حفرة واحدًا على الأقل فوق العتبة.',
    'وعلى مستوى الحفرة: يجد 1,497 من 2,423 حفرة (61.8%، فاصل ثقة 95%: 59.8–63.7%)، و1,497 من 2,151 مربعًا مقترحًا تطابق حفرة (69.6%).'])
    assert.ok(t.includes(s), s);
  assert.ok(detectorEvalHtml(D).includes('id="detectorPerPothole"'));
  for (const s of ['93.01%', '93.60%', '86.86%', '92.36%']) assert.ok(!t.includes(s), `no bare image-level percentage: ${s}`);
});

test('B1/B2: Al-Ahsa is 29 of 30 pothole photos with its interval, 46 photos in all, 4 of 16 without a pothole got one', () => {
  const t = txt(detectorEvalHtml(D));
  assert.ok(t.includes('شريحة الأحساء (إرشادية فقط، نحو 16% روابط بالصدفة، الانتماء بربط زمني لا بموقع مسجّل): 46 صورة، 30 منها فيها حفرة. '
    + 'وجد الكاشف 29 من الـ30 (96.7%، فاصل ثقة 95%: 83–99%) مقابل 27 في v13، واقترح حفرة في 4 من 16 صورة بلا حفرة.'));
  assert.ok(!t.includes('n=46'));
  // 96.7% is 29/30, never k/46
  const a = D.alahsa_slice.stored.counts.image_recall;
  assert.deepEqual([a.k, a.n], [29, 30]);
});

test('A3/B3: the model NOTICE gives the counts beside the percentages', () => {
  const s = readFileSync(new URL('../models/rased-detector-v14/NOTICE.md', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  for (const x of ['(1,875 / 1,887 of 2,016 pothole photos; per pothole 1,484 / 1,497 of 2,423 = 61.3% / 61.8%)',
    "29 of 30 pothole photos (96.7%, Wilson 95% 83.3–99.4%) vs v13's 27 of 30; 46 photos in all, 16 without a pothole (4 got a suggestion)"])
    assert.ok(s.includes(x), x);
  assert.ok(!s.includes('n=46'));
});
