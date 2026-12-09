// «دقة كاشف الأضرار» in Rased's specifications: before a training run is brought back it shows the reserved test split
// and no number; with a result it shows mAP, per-class precision and recall, the model hash and the wire-in decision.
// The evaluated object below is a test input only (never product data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectorEvalHtml, DETECTOR_CREDIT_AR, DETECTOR_DUP_NOTE_AR } from '../js/detector-eval-view.js';

const D = JSON.parse(readFileSync(new URL('../data/detector-eval.json', import.meta.url), 'utf8'));

test('before a result: the held-out split and its hash, no accuracy number', () => {
  const pre = { ...D, status: 'not_trained', status_ar: 'لا تتوفر بيانات بعد: لم يُدرَّب الكاشف بعد.' };
  assert.ok(D.split.test > 1000 && D.split.train > 10000);
  assert.match(D.test_set_sha256, /^[0-9a-f]{64}$/);
  const h = detectorEvalHtml(pre);
  assert.match(h, /لا تتوفر بيانات بعد/);
  assert.ok(h.includes(D.test_set_sha256.slice(0, 16)));
  assert.doesNotMatch(h, /mAP|AP@0\.5/);
});

test('published v13 file: the image-level claim, the failed box rule, suggestion only, attribution (CLAIMS.md)', () => {
  assert.equal(D.status, 'evaluated');
  assert.equal(D.decision.mode, 'suggestion');
  const h = detectorEvalHtml(D);
  const txt = h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  // allowed: «detects whether a photo contains a pothole: precision 93.5%, recall 91.9% on 2,985 held-out VPP test images»
  assert.match(txt, /يكتشف الكاشف وجود حفرة في الصورة بدقة 93\.5% واسترجاع 91\.9% على 2,985 صورة اختبار محجوزة من VPP/);
  assert.match(txt, /دقة المربعات 67\.7% واسترجاعها 70\.3%/);
  assert.ok(h.includes('اقتراح آلي: يؤكده المفتش') && h.includes(D.onnx_sha256) && h.includes(DETECTOR_CREDIT_AR));
  assert.match(DETECTOR_CREDIT_AR, /CC BY 4\.0/);
  assert.match(DETECTOR_CREDIT_AR, /10\.17632\/bb7b8vtwry\.5/);
  assert.match(txt, /ولم يُختبر مع مفتشين/);
  // split-integrity disclosure next to the image-level figures (licence audit, owner 2026-12-09); figures unchanged
  assert.ok(h.includes(DETECTOR_DUP_NOTE_AR) && /13 صورة شبه مكرّرة/.test(DETECTOR_DUP_NOTE_AR) && /0\.61 نقطة مئوية على الأكثر/.test(DETECTOR_DUP_NOTE_AR));
  // forbidden: a 93% claim about where the pothole is, «90%+ accuracy», «tested with inspectors»
  for (const s of txt.split(/[.:؛]/)) if (/9[0-9](\.[0-9])?%/.test(s)) assert.doesNotMatch(s, /مربع|مكان|موقع|يرسم|يحدد/, s);
  assert.doesNotMatch(txt, /90\s*%\s*\+|أكثر من 90%|\+90%/);
});

test('evaluated result: mAP, per-class precision and recall, model hash, decision', () => {
  const ev = { ...D, status: 'evaluated', eval_note_ar: null, model: 'RF-DETR nano', map50: 0.5, map50_95: 0.3, threshold: 0.4, onnx_sha256: 'a'.repeat(64),
    per_class: { pothole: { ap50: 0.6, precision: 0.75, recall: 0.55, gt_boxes: 10 }, excavation_barrier: { ap50: 0.4, precision: 0.5, recall: 0.3, gt_boxes: 5 } },
    decision: { wire: true, suggest_classes: ['pothole'], why_ar: 'x' } };
  const h = detectorEvalHtml(ev);
  for (const s of ['mAP@0.5 50%', '75%', '55%', 'a'.repeat(64), 'حفرة', 'ويبقى تأكيد النوع للمفتّش']) assert.ok(h.includes(s), s);
  assert.match(detectorEvalHtml({ ...ev, decision: { wire: false, suggest_classes: [], why_ar: 'دون الحد' } }), /لا يُوصل بالراصد: دون الحد/);
  assert.ok(!h.includes('detectorEvalNote'), 'no note on the exact test list');
  // a partial test list (at most 1% missing, every missing file named): the count is stated next to the metrics
  const note = 'تقييم على 2,985 من 2,992 صورة اختبار (7 صور اختلف محتواها في نسخة المصدر)';
  const hp = detectorEvalHtml({ ...ev, split_status: 'frozen_partial_2985_of_2992', eval_note_ar: note });
  assert.ok(hp.includes(note) && hp.indexOf(note) < hp.indexOf('<table'), 'the note sits with the metrics');
});
