// Satisfaction against closure time (owner, 2026-12-03): one sentence in the existing closure-time box on «عن المنظومة», from
// data/real/satisfaction-closure.json (ES-rased scripts/complaints/satisfaction_closure.py, national Balady complaint files).
// An association, never a cause; the rated share and the source are in the sentence; no new section.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baselineHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const CT = JSON.parse(readFileSync(new URL('data/real/closure-time-940.json', ES), 'utf8'));
const SAT = JSON.parse(readFileSync(new URL('data/real/satisfaction-closure.json', ES), 'utf8'));

test('the sentence: association not cause, the rated share, the source', () => {
  assert.equal(SAT.schema, 'sahood.satisfaction-closure-site/1');
  assert.match(SAT.headline_ar, /ارتباط لا سببية/);
  assert.match(SAT.headline_ar, /لم يُقيَّم إلا \d+% من بلاغات الطرق/);
  assert.match(SAT.headline_ar, /كان الراضون \d+% حين أُغلق البلاغ في يوم إنشائه، مقابل \d+% حين تجاوز إغلاقه 30 يومًا/);
  assert.match(SAT.source_short_ar, /بلاغات بلدي/); assert.match(SAT.source_short_ar, /وزارة البلديات والإسكان/);
  assert.doesNotMatch(SAT.headline_ar, /يرفع|يؤدي|بسبب|توفير|ريال/, 'no causal or saving wording');
});

test('the closure-time box shows that one sentence, and stays as it was without the file', () => {
  const html = baselineHtml(CT, SAT), bare = baselineHtml(CT);
  assert.ok(html.includes(`<p class="sh-dim" id="shSatClosure">${SAT.headline_ar} (${SAT.source_short_ar})</p>`));
  assert.equal((html.match(/id="shSatClosure"/g) || []).length, 1);
  assert.ok(!bare.includes('shSatClosure'));
  assert.equal(html.replace(/\s*<p class="sh-dim" id="shSatClosure">[^<]*<\/p>/, ''), bare.replace(/\n\s*\n/, '\n'), 'nothing else in the box changes');
});
