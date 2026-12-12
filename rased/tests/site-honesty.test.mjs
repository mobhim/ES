// Board review C13 / C14 (ES-rased docs/strategy/BOARD_REVIEW.md §1.3, owner 2026-12-11): what the site must no longer
// show. No invented fallback figures; the held-out caveat sits with the detector figures; the map says it counts reports;
// the falsified Cox timing model creates no inspector task and prices nothing; contractors are pseudonymous codes and
// never ranked; «التوأم الرقمي» is not a heading.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectorEvalHtml, DETECTOR_TICKET_NOTE_AR, DETECTOR_ORIENT_NOTE_AR } from '../js/detector-eval-view.js';
import { specsSummaryHtml, HELD_OUT_SHORT_AR } from '../js/specs-summary.js';
import * as CR from '../js/case-record.js';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const ES = new URL('../../', import.meta.url);

test('C14: index.html has no hard-coded fallback KPIs; missing data says so', () => {
  const html = readFileSync(new URL('index.html', ES), 'utf8');
  const figs = html.slice(html.indexOf('function figs(){'), html.indexOf('function arcade('));
  for (const s of ['pred30:86', 'last_actual:77', 'repeat:27', 'repeat_prev:34', '19 يوماً', '[9,11,10,13,12,14,13']) assert.ok(!figs.includes(s), s);
  assert.match(figs, /البيانات غير متاحة الآن/);
});

test('C14: the detector figures carry the ticket-overlap and orientation caveat, figures unchanged', () => {
  const D = JSON.parse(read('../data/detector-eval.json'));
  const txt = detectorEvalHtml(D).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(txt, /بدقة 93\.5% واسترجاع 91\.9% على 2,985 صورة اختبار محجوزة/);
  assert.ok(txt.includes(DETECTOR_TICKET_NOTE_AR) && txt.includes(DETECTOR_ORIENT_NOTE_AR));
  assert.match(DETECTOR_TICKET_NOTE_AR, /390 من 2,985/);
  assert.match(DETECTOR_ORIENT_NOTE_AR, /من 92\.5% إلى 86\.4%/);   // ES-rased docs/detector/V14_PLAN.md §8, verbatim
  const sum = specsSummaryHtml(D, null);
  assert.ok(sum.includes('93.5%') && sum.includes(HELD_OUT_SHORT_AR) && sum.indexOf('93.5%') < sum.indexOf(HELD_OUT_SHORT_AR));
  assert.match(read('../models/rased-detector/NOTICE.md'), /390 of the 2,985 test images share a report ticket/);
});

test('C14: the risk map is labelled as reported requests, not road condition', () => {
  const src = read('../js/real-page.js');
  assert.match(src, /export const REPORTED_AR = 'بلاغات مُبلَّغة، لا حالة الطريق ولا عطل مؤكد: لكل حي، بلا إحداثيات تُوزّعها على الشوارع\.'/);
  assert.match(src, /<p class="sh-scope" id="shReported" role="note">\$\{REPORTED_AR\}<\/p>/);
});

test('C13: the Cox timing model creates no inspector task', async () => {
  const store = new Map();
  globalThis.sessionStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const D = await import('../js/dispatch.js');
  store.set('sahood.dispatch.v1', JSON.stringify({ id: 'timing-x', source: 'timing', h: 'حي', m: 'بلدية', action_ar: 'فحص' }));
  assert.equal(D.currentTask(), null, 'a stored timing task is dropped');
  assert.equal(store.has('sahood.dispatch.v1'), false);
  store.set('sahood.dispatch.v1', JSON.stringify({ id: 'A-1', h: 'حي', m: 'بلدية', level_ar: 'مرتفع', class_ar: 'الطرق', cause_ar: 'س', action_ar: 'فحص' }));
  assert.equal(D.currentTask().id, 'A-1', 'early-alert tasks still work');
  assert.doesNotMatch(read('../js/dispatch.js'), /توقيت الصيانة/);
  const tv = read('../js/timing-view.js');
  assert.doesNotMatch(tv, /dispatchTask|'data-timing-dispatch'|sessionStorage\.setItem|onDispatch/);
  assert.doesNotMatch(read('../js/twin-map.js'), /dispatchTask/);
});

test('C13: the money screen has no riyal, price input or P from the timing model', () => {
  const tv = read('../js/timing-view.js');
  assert.doesNotMatch(tv, /TC\.cost\(|TC\.sensitivity\(|TC\.riskAt\(w, H\)|id: 'tm(Cr|Cp|Ci|E)'|ريال`/);
  assert.match(tv, /function breakevenTemplate\(\)/);
  assert.match(tv, /قالب عتبة التعادل \(فارغ\)/);
  assert.match(tv, /استكشافي: لا مبلغ بالريال ولا احتمال عودة من نموذج التوقيت/);
});

test('C13: contractors are pseudonymous codes and are not ranked on the page', () => {
  for (const ok of ['C-0123', 'C0123', 'AB-12x']) assert.equal(CR.contractorCode(ok), ok);
  for (const bad of ['مقاول الاختبار', 'Acme Paving Co', 'C-1', '', null]) assert.equal(CR.contractorCode(bad), null);
  const vv = read('../js/verify-view.js');
  assert.doesNotMatch(vv, /contractorIndicators|نسبة الاعتماد|مؤشر جودة الإصلاح حسب المقاول/);
  assert.match(vv, /CR\.contractorCode\(wo\.contractor\.value\)/);
  assert.match(read('../js/twin.js'), /contractor: contractorCode\(who\.value\)/);
});

test('C13: «التوأم الرقمي» is not a tab, heading or panel label', () => {
  const view = read('../view.html');
  assert.doesNotMatch(view, /التوأم الرقمي/);
  assert.match(view, /data-sub="twin">سجل الطرق<\/a>/);
  assert.match(view, />سجل طرق الأحساء<\/h2>/);
  assert.doesNotMatch(read('../nav-link.js'), /التوأم الرقمي/);
  // the map layer: its credit and its checkbox (renamed with ES-rased twinmapprobe, owner 2026-12-12)
  const tm = read('../js/twin-map.js');
  assert.match(tm, /const LY_ATTR = 'سجل الطرق وحدود الأحياء: /);
  assert.match(tm, /chk\('سجل الطرق', S\.on, setOn\)/);
  assert.doesNotMatch(tm.replace(/^\s*\/\/.*$/gm, ''), /التوأم/);
  // the visible «خطوات الإضافة» on the twin card (owner, 2026-12-12)
  const tc = read('../twin/v1/config.json');
  assert.match(tc, /أعد بناء سجل الطرق: /); assert.doesNotMatch(tc, /أعد بناء التوأم/);
});

test('index.html: every inline script is allowed by a CSP hash (an edit to the inline script must update its hash)', async () => {
  const { createHash } = await import('node:crypto');
  const html = readFileSync(new URL('index.html', ES), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(inline.length >= 1);
  for (const s of inline) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`), s.slice(0, 60));
});
