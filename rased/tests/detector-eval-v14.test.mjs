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
  for (const s of ['93.01%', '93.60%', '86.86%', '92.36%', '0.696', 'أقل من 0.70', 'أقل من v13 بمقدار 0.045', 'من −0.062 إلى −0.030', 'لا يشمل الصفر',
    '13 مقابل 33', ALAHSA_LABEL_AR, 'اقتراح آلي: يؤكده المفتش', 'ميغابايت', 'DINOv2-small', 'CC BY 4.0']) assert.ok(t.includes(s), s);
  assert.match(ALAHSA_LABEL_AR, /إرشادية فقط، n=46، نحو 16% روابط بالصدفة/);
  // never a 9x% claim about where the pothole is
  for (const s of t.split(/[.:؛]/)) if (/9[0-9](\.[0-9]+)?%/.test(s)) assert.doesNotMatch(s, /مربع|مكان|موقع|يرسم|يحدد/, s);
});

test('the summary line: both recalls, v13, box precision below 0.70; v13 field figures are not shown as v14\'s', () => {
  const t = txt(specsSummaryHtml(D, FC));
  for (const s of ['93.01%', '93.60%', '86.86%', '92.36%', '0.696، أقل من 0.70', FIELD_NOT_RERUN_AR]) assert.ok(t.includes(s), s);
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
