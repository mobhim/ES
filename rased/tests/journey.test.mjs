// Phase 2 (prompt 3 + 2b): «من التنبؤ إلى صيانة مبنية على الأدلة» in «ماذا يعمل اليوم وماذا بعد», the impact table
// «مؤشر لكل ميزة» with the owner's exact values (every number read from its data file), and «ما الذي يميّز صاهود؟».
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JOURNEY, JOURNEY_STATE, DISTINCT_LEAD_AR, DISTINCT_AR, impactRows, journeyHtml } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const read = (rel) => JSON.parse(readFileSync(new URL(rel, ES), 'utf8'));
const IM = read('data/real/impact-coverage-940.json'), FC = read('rased/data/field-check.json'), CT = read('data/real/closure-time-940.json');

test('five steps in order, each with today\'s status and who decides; the supervisor is never «يعمل الآن»', () => {
  assert.deepEqual(JOURNEY.map((j) => j.t), ['التنبؤ', 'المفتش', 'راصد', 'التقرير', 'المشرف']);
  assert.deepEqual(JOURNEY.map((j) => j.st), [['done'], ['manual'], ['done', 'trial'], ['done'], ['manual', 'next']]);
  assert.deepEqual(Object.values(JOURNEY_STATE).map((x) => x[1]), ['يعمل الآن', 'بقرار بشري', 'نسخة أولى', 'المرحلة القادمة']);
  assert.ok(!JOURNEY[4].st.includes('done'), 'no supervisor screen exists (Phase 0 audit): never «يعمل الآن»');
  assert.match(JOURNEY[2].d, /مسح ثلاثي الأبعاد من الجوال/);
  assert.match(JOURNEY[3].d, /من أدوات القياس فقط، ويعتمدها المفتش/);
  for (const j of JOURNEY) assert.match(j.who, /آلي|بشري/, 'automatic suggestion and human decision are told apart');
  assert.match(JOURNEY[2].who, /اقتراح آلي، والمفتش يؤكد/);
});

test('impact table: the owner\'s exact values, numbers from the data files', () => {
  const rows = impactRows(IM, FC, CT);
  assert.deepEqual(rows.map((r) => r[0]), ['التنبؤ', 'الكاشف', 'القياس', 'التقرير', 'الإغلاق']);
  assert.equal(rows[0][2].split('<span')[0], '58.5% (الربع السابق وحده 58.0%)');
  assert.match(rows[0][2], /بين 54\.1% و62\.6% في الأرباع الأربعة المختبرة/, 'per-quarter range beside the 58.5% (Phase 4)');
  assert.equal(rows[1][2], '23 من 23 / 12 من 18 صورة بلا حفر');
  assert.equal(rows[2][2].split('<span')[0], '3 من 7 / صفر');
  assert.match(rows[2][2], /من المسوح التي لها قراءة متر/);
  assert.equal(rows[3][2], 'ممنوعة بالتصميم ومختبرة آليًا');
  assert.equal(rows[4][2], '5 أيام');
  assert.deepEqual(rows.map((r) => r[3]), ['سجل مجمّد كل ربع', 'عيّنة ميدانية ثابتة', '30 مسحًا مقابل المتر', 'مراجعة كل تقرير معتمد', 'مقارنة ببلدية لا تستخدم صاهود']);
  // a missing file never becomes a number
  for (const r of impactRows(null, null, null).filter((r) => !['التقرير'].includes(r[0]))) assert.equal(r[2], 'لا تتوفر بيانات بعد');
});

test('«ما الذي يميّز صاهود؟»: exactly the owner\'s text', () => {
  assert.equal(DISTINCT_LEAD_AR, 'صاهود لا يكتفي بأن يكشف، بل يُثبت:');
  assert.deepEqual(DISTINCT_AR, ['يرفض القياس إذا لم يجتز المسح بوابة الجودة، بدل أن يعطي رقمًا غير موثوق.',
    'يجمّد توقعاته قبل أن يرى النتائج، ويقارن نفسه علنًا بأبسط بديل.', 'لا رقم في التقرير إلا من أداة قياس، والمفتش يعتمد.']);
  const html = journeyHtml(IM, FC, CT);
  assert.match(html, /من التنبؤ إلى صيانة مبنية على الأدلة/);
  assert.match(html, /From Prediction to Evidence-Based Maintenance/);
  assert.match(html, /id="shDistinct"/);
  assert.match(html, /<caption class="sh-dim">مؤشر لكل ميزة<\/caption>/);
  assert.equal((html.match(/data-state="done"/g) || []).length, 3);
});
