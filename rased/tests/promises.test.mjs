// «وعدنا، نفّذنا، ننتظر بيانات»: the seven commitments of the submission text (ES/PRODUCT.md) against what works today.
// Numbers from the data files; contractor evaluation waits for the Amanah's maintenance records and names nobody.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { promisesRows, promisesHtml } from '../js/real-page.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../../data/real/${f}`, import.meta.url), 'utf8'));
const [db, fc, ca, al, ind] = ['central-db.json', 'forecast-940.json', 'causes-940.json', 'alerts-940.json', 'indicators-940.json'].map(read);

test('seven commitments, each with a state, what works today, and what it waits for and from whom', () => {
  const rows = promisesRows(db, fc, ca, al);
  assert.equal(rows.length, 7);
  for (const r of rows) {
    assert.ok(['done', 'partial', 'waiting'].includes(r.state));
    assert.ok(r.promise.length > 10 && r.today.length > 20 && r.waits.length > 10);
    if (r.state !== 'done') assert.match(r.waits, /أمانة الأحساء|المنصة الوطنية/, r.promise);
  }
  const contractor = rows.find((r) => /^تقييم أداء المقاولين/.test(r.promise));
  assert.equal(contractor.state, 'waiting');
  // the recurrence indicator is no signal (after-closure ≈ the neighbourhood's base rate), so nothing moves; it is stated
  const withInd = promisesRows(db, fc, ca, al, ind).find((r) => /^تقييم أداء المقاولين/.test(r.promise));
  assert.equal(ind.recurrence_after_closure.signal, false);
  assert.equal(withInd.state, 'waiting');
  assert.ok(withInd.today.includes(ind.recurrence_after_closure.verdict_ar));
  assert.match(contractor.waits, /بانتظار سجلات الصيانة من الأمانة/);
  assert.match(contractor.today, /لا أسماء ولا أرقام مقاولين/);
  const alerts = rows.find((r) => /تنبيهات مبكرة/.test(r.promise));
  assert.ok(alerts.today.includes(String(al.total)));
  assert.ok(rows[0].today.includes(db.reports.total.toLocaleString('en-US')));
});

test('the section: the table, the tally, and every state label', () => {
  const h = promisesHtml(db, fc, ca, al);
  assert.equal((h.match(/<tr data-state=/g) || []).length, 7);
  for (const s of ['يعمل الآن', 'منفَّذ جزئيًا', 'بانتظار البيانات', 'وعدنا، نفّذنا، ننتظر بيانات']) assert.ok(h.includes(s), s);
});
