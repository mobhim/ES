// Audit trail (js/audit.js): SHA-256 chained steps; any change to an earlier step is detected; only recorded
// steps are sealed. And the PDF model (js/report-pdf.js): only the facts it is given, the depth-honesty rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { seal, append, verify, canonical, rows, STEP_AR } from '../js/audit.js';
import { pdfModel, DEPTH_RULE_AR, SIGN_FIELDS_AR } from '../js/report-pdf.js';
import { fetchRetry } from '../js/twin.js';

const steps = [
  { step: 'capture', at: '2026-12-01T08:00:00.000Z', by: 'أ', detail_ar: 'صورة', data: { photo_sha256: 'ab' } },
  { step: 'edit', at: '2026-12-01T08:01:00.000Z', by: 'أ', detail_ar: 'حدّد المفتّش إطار الحفرة', data: { kind: 'box', times: 1 } },
  { step: 'measure', at: '2026-12-01T08:02:00.000Z', by: 'أ', detail_ar: 'قياس', data: { max_depth_cm: [3, 4, 5] } },
  { step: 'submit', at: '2026-12-01T08:03:00.000Z', by: 'أ', detail_ar: 'حُفظ' },
];

test('each hash is SHA-256 of the canonical step with the previous hash', async () => {
  const c = await seal('case-1', steps);
  assert.equal(c.length, 4);
  assert.equal(c[0].prev, null);
  for (let i = 1; i < c.length; i++) assert.equal(c[i].prev, c[i - 1].hash);
  const { hash, ...body } = c[2];
  assert.equal(hash, createHash('sha256').update(canonical(body)).digest('hex'));
  assert.equal(canonical({ b: 1, a: { d: [1, { f: 2, e: 3 }], c: null } }), '{"a":{"c":null,"d":[1,{"e":3,"f":2}]},"b":1}');
  assert.deepEqual(await verify(c), { ok: true, n: 4, brokenAt: null });
});

test('changing, removing or reordering an earlier step breaks the chain there', async () => {
  const c = await seal('case-1', steps);
  const edited = structuredClone(c); edited[1].detail_ar = 'غير ذلك';
  assert.deepEqual(await verify(edited), { ok: false, n: 4, brokenAt: 2 });
  const byChanged = structuredClone(c); byChanged[0].by = 'ب';
  assert.equal((await verify(byChanged)).brokenAt, 1);
  assert.equal((await verify([c[0], c[2], c[3]])).brokenAt, 2);
  assert.equal((await verify([c[1], c[0], c[2], c[3]])).brokenAt, 1);
});

test('approval and closure append to a sealed chain; unknown steps are refused', async () => {
  let c = await seal('case-1', steps);
  c = await append(c, { step: 'approve', at: '2026-12-02T09:00:00.000Z', by: 'ج', detail_ar: 'اعتمد' });
  c = await append(c, { step: 'close', at: '2026-12-05T09:00:00.000Z', by: 'د', detail_ar: 'أُغلق', data: { actual_max_depth_cm: 4.2, within_range: true } });
  assert.equal((await verify(c)).ok, true);
  assert.deepEqual(rows(c).map((r) => r.step_ar), ['التقاط', 'تعديل', 'قياس', 'تسجيل البلاغ', 'اعتماد', 'إغلاق']);
  await assert.rejects(seal('x', [{ step: 'invented', at: '2026-12-01T00:00:00Z' }]));
  await assert.rejects(seal('x', [{ step: 'capture' }]), 'a step without a time is refused');
  assert.ok(Object.keys(STEP_AR).includes('approve'));
});

test('a missing name stays missing; nothing is filled in', async () => {
  const c = await seal('case-2', [{ step: 'capture', at: '2026-12-01T08:00:00.000Z', detail_ar: 'صورة' }]);
  assert.equal(c[0].by, null);
  assert.equal(rows(c)[0].by, 'الاسم غير مذكور');
});

const texts = {
  title: 'الخطورة متوسطة (تقديري)', sub: 'فئة مؤقتة', damage_ar: 'حفرة', in_patch: true, in_patch_ar: 'داخل ترقيع سابق',
  cells: [['أقصى عمق', '≥ 4.0', 'سم'], ['متوسط العمق', 'غير مقيس', 'سم'], ['الطول', '⁦40–55⁩', 'سم']],
  treatment: 'المعالجة المقترحة: ترقيع سطحي', treatment_detail: 'تنظيف', costLine: '', treatment_source: 'FHWA', severity_source: 'PAVER', photoSource: 'صورة',
};

test('PDF model: honesty rule kept, agent only when present, audit and sign-off included', async () => {
  const chain = await seal('case-3', steps);
  const M = pdfModel({ id: 'case-3', createdAt: '2026-12-01T08:00:00Z', texts, gps: null, agent: null, chain, verdict: await verify(chain), images: { photo: 'blob:p', holo: null }, saved: true });
  assert.deepEqual(M.cells.map((c) => [c.val, c.unit]), [['≥ 4.0', 'سم'], ['غير مقيس', ''], ['⁦40–55⁩', 'سم']]);
  assert.equal(M.depth_rule_ar, DEPTH_RULE_AR);
  assert.equal(M.agent, null);
  assert.equal(M.location_ar, 'لم يُضف موقع لهذا التقرير.');
  assert.equal(M.images.holo, null);
  assert.match(M.treatment.contractor_ar, /المقاول/);
  assert.equal(M.audit.length, 4);
  assert.match(M.audit_verdict_ar, /سليمة/);
  assert.equal(M.status_ar, 'لم يُعتمد بعد. لم يُغلق بعد.');
  assert.deepEqual(M.sign_fields, SIGN_FIELDS_AR);
  const withAgent = pdfModel({ id: 'x', createdAt: '2026-12-01T08:00:00Z', texts, gps: { lat: 25.38, lon: 49.58, accuracy_m: 6 }, chain, verdict: await verify(chain), images: {}, saved: false,
    agent: { decision_ar: 'قبول', narrative_ar: 'نص الوكيل', source_ar: 'صياغة ثابتة من نتائج الأدوات' } });
  assert.deepEqual(withAgent.agent, { decision: 'قبول', text: 'نص الوكيل', source: 'صياغة ثابتة من نتائج الأدوات' });
  assert.match(withAgent.location_ar, /25\.38, 49\.58/);
  assert.match(withAgent.audit_verdict_ar, /لم يُحفظ البلاغ بعد/);
});

test('layer files: a dropped connection is retried up to 3 times, then the error stands', async () => {
  let n = 0;
  const flaky = async () => { n++; if (n < 3) throw new TypeError('net::ERR_CONNECTION_RESET'); return { ok: true, status: 200 }; };
  assert.equal((await fetchRetry('u', {}, 3, flaky)).ok, true); assert.equal(n, 3);
  n = 0;
  const dead = async () => { n++; throw new TypeError('reset'); };
  await assert.rejects(fetchRetry('u', {}, 3, dead)); assert.equal(n, 4, 'first try + 3 retries');
  n = 0;
  const missing = async () => { n++; return { ok: false, status: 404 }; };
  assert.equal((await fetchRetry('u', {}, 3, missing)).status, 404); assert.equal(n, 1, 'a 404 is not retried');
});
