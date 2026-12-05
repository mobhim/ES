// Reader path (owner, 2026-12-05): the core stays visible, supporting detail folds under native <details>; nothing is
// removed. These tests pin the pure parts: the strip, the story path, and that each folded builder keeps every piece.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STRIPS, NEXT, stripHtml, dashboardHtml, baselineHtml, fairnessHtml, patternsHtml, causesHtml, journeyHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, ES), 'utf8'));
const IND = read('data/real/indicators-940.json'), AL = read('data/real/alerts-940.json'), FC = read('data/real/forecast-940.json');
const CT = read('data/real/closure-time-940.json'), FAIR = read('data/real/fairness-940.json'), CA = read('data/real/causes-940.json');
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const opened = (h) => (h.match(/<details/g) || []).length === (h.match(/<\/details>/g) || []).length;

test('strip: three pages, 1–3 words per link, links go through the router (#view) with the section id', () => {
  assert.deepEqual(Object.keys(STRIPS), ['overview', 'causes', 'about']);
  for (const [v, list] of Object.entries(STRIPS)) {
    const h = stripHtml(v);
    assert.match(h, /^<span class="sh-strip-h">في هذه الصفحة<\/span>/);
    for (const [id, ar] of list) {
      assert.ok(ar.split(/\s+/).length >= 1 && ar.split(/\s+/).length <= 3, ar);
      assert.ok(h.includes(`<a href="#${v}" data-sh-sec="${id}">${ar}</a>`), id);
    }
  }
});

test('story path: overview → map → rased → causes → about, and back to the overview', () => {
  assert.deepEqual(NEXT, { overview: ['#map', 'التالي: خريطة المخاطر'], map: ['#rased', 'التالي: راصد الحفر'], causes: ['#about', 'التالي: عن المنظومة'], about: ['#overview', 'العودة إلى النظرة العامة'] });
  const view = readFileSync(new URL('rased/view.html', ES), 'utf8');
  assert.match(view, /<a class="btn primary sh-nextpage" href="#causes">التالي: لماذا تتكرر؟<\/a>/);
  assert.match(view, /<details class="rv-fold" id="beforeFold"><summary><h2 class="h3">قبل التصوير<\/h2><\/summary>/);
  assert.match(view, /<details class="rv-fold" id="demoFold" open><summary><h2 class="h3">جرّب بلا تصوير<\/h2><\/summary>/);
});

test('manager board: the ranking-accuracy line visible, all else in one fold with the owner\'s title, four tiles kept', () => {
  const h = dashboardHtml(AL, IND, FC, 'roads');
  const [vis, rest] = h.split('<details class="sh-more sh-fold" id="shDashFold"><summary>لوحة المسؤول: التوصيات وجولات الفحص والمؤشرات</summary>');
  assert.ok(rest, 'the fold');
  assert.equal((vis.match(/<div><b>/g) || []).length, 1, 'one tile visible');
  assert.match(vis, /من الأحياء التي رتّبها صاهود ضمن أعلى 20% كانت فعلًا الأعلى بلاغات/);
  assert.equal((rest.match(/<div><b>/g) || []).length, 3, 'three tiles folded');
  for (const id of ['shRecs', 'shDashMore', 'shAlloc', 'shInd', 'shImpact']) assert.ok(rest.includes(`id="${id}"`), id);
  assert.ok(opened(h));
});

test('«الأدلة» folds: H2 visible; summaries follow the owner\'s rule (existing key line, or H2 + «— التفاصيل والأرقام»)', () => {
  const b = baselineHtml(CT, null);
  const h2 = /<h2>([^<]+)<\/h2>/.exec(b)[1];
  assert.ok(b.includes(`<summary>${h2} — التفاصيل والأرقام</summary>`));
  assert.ok(b.indexOf('<h2>') < b.indexOf('<details'), 'H2 outside the fold');
  assert.ok(opened(b));
  const f = fairnessHtml(FAIR);
  assert.match(f, /^<h2>العدالة في الأولوية: العدد ولكل كيلومتر<\/h2>\s*<details class="sh-more sh-fold" id="shFairFold"><summary id="shFairLead">لكل كيلومتر من كل الطرق العامة: تطابق الترتيبين \(سبيرمان\) /);
  assert.equal((f.match(/id="shFairLead"/g) || []).length, 1, 'the key line moved, not copied');
  assert.ok(opened(f));
});

test('causes cards and the journey keep every table inside their folds', () => {
  const p = patternsHtml(CA, () => null, 'x');
  assert.ok(p.indexOf('<div class="sh-tally">') < p.indexOf('id="shPatternFold"'), 'the key figure stays visible');
  assert.ok(p.indexOf('id="shPatternFold"') < p.indexOf('<table'), 'tables folded');
  assert.ok(opened(p));
  const c = causesHtml(CA, () => null);
  assert.ok(c.indexOf('<div class="sh-tally">') < c.indexOf('id="shCauseFold"') && c.indexOf('id="shCauseFold"') < c.indexOf('<table'));
  assert.ok(opened(c));
  const j = journeyHtml(null, null, CT);
  assert.ok(j.indexOf('id="shDistinct"') < j.indexOf('id="shImpactFold"') && j.indexOf('id="shImpactFold"') < j.indexOf('id="shImpactTable"'));
  assert.match(text(j), /مؤشر لكل ميزة — التفاصيل والأرقام/);
  assert.ok(opened(j));
});
