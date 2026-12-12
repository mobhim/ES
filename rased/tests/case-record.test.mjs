// The closed repair-verification loop (js/case-record.js, js/verify.js): the same hashes, suggestions and contractor
// indicators as the server (fixtures/caseloop-parity.json, written by ES-rased backend/tests/test_caseloop.py),
// map matching with a threshold and an accuracy flag, the engineer's decision rules, and an honest patch cue.
// Every record here is a test input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as CR from '../js/case-record.js';
import { seal, verify, STEP_AR } from '../js/audit.js';
import { patchCue } from '../js/verify.js';

const FX = JSON.parse(readFileSync(new URL('fixtures/caseloop-parity.json', import.meta.url), 'utf8'));

test('parity: audit hashes, Rased suggestions and contractor indicators equal the server', async () => {
  const chain = await seal(FX.case_id, FX.steps);
  assert.deepEqual(chain.map((c) => c.hash), FX.hashes);
  assert.equal((await verify(chain)).ok, true);
  for (const s of FX.signals) assert.deepEqual(CR.suggest(s.in), s.out);
  assert.deepEqual(CR.contractorIndicators(FX.indicator_cases), FX.indicators);
  assert.deepEqual(CR.CAVEATS_AR, FX.caveats_ar);
  assert.deepEqual({ ...CR.POLICY }, FX.policy);
  for (const k of ['work_order', 'after_photo', 'verify', 'decide']) assert.ok(STEP_AR[k], k);
});

const rep = { id: 'aaaaaaaa-1111', created_at: '2026-12-01T08:00:00.000Z', lat: 25.38, lon: 49.587, accuracy_m: 6, location_source: 'gps',
  damage_class: 'pothole', severity: 'medium', failed_repair: false, photo_sha256: 'ab'.repeat(32), inspector: 'م',
  treatment: { code: 'hot_mix_patch', ar: 'ترقيع بالخلطة الساخنة' },
  measure: { length_cm: CR.measureField({ lo: 40, mid: 52, hi: 66 }, false, 'ميل الجوال', 0.42, 0), width_cm: CR.measureField({ lo: 30, mid: 41, hi: 50 }, false, 'ميل الجوال', 0.42, 0),
    depth_cm: CR.measureField({ lo: 3, mid: 4, hi: 6 }, true, 'ميل الجوال', 0.42) } };

test('case record: every number carries its method and confidence; a hidden depth stays «غير قابل للقياس»', () => {
  const c = CR.newCase(rep, null);
  assert.equal(c.schema, 'rased.case/1');
  assert.equal(c.status, 'open');
  assert.deepEqual(c.measure.length_cm, { value: [40, 52, 66], method: 'ميل الجوال', confidence: 0.42, note_ar: null });
  assert.deepEqual(c.measure.depth_cm, { value: null, method: null, confidence: null, note_ar: CR.NOT_MEASURABLE_AR });
  assert.equal(c.work_order, null); assert.equal(c.contractor, null); assert.equal(c.decision, null);
  assert.equal(CR.newCase({ id: 'x', created_at: 'y', lat: 1, lon: 2 }).measure.depth_cm.value, null);
});

test('map matching: nearest OSM centreline, distance threshold, accuracy flag, no forced assignment', () => {
  const lat = 25.38, lon = 49.587, dLon = (m) => m / (Math.cos(lat * Math.PI / 180) * 111320);
  const street = (id, osm, off) => ({ id, osm, name: id, line: [[lat - 0.001, lon + dLon(off)], [lat + 0.001, lon + dLon(off)]] });
  const near = CR.matchSegment(lat, lon, 5, [street('S1-1', 'w1', 6), street('S2-1', 'w2', 60)]);
  assert.equal(near.matched, true); assert.equal(near.segment_id, 'S1-1'); assert.equal(near.osm_way, 'w1');
  assert.ok(Math.abs(near.distance_m - 6) < 0.3); assert.equal(near.flag, 'ok'); assert.equal(near.threshold_m, 25);
  assert.equal(CR.matchSegment(lat, lon, 30, [street('S1-1', 'w1', 6)]).flag, 'low_accuracy');           // poor GPS
  assert.equal(CR.matchSegment(lat, lon, 12, [street('S1-1', 'w1', 6), street('S2-1', 'w2', 14)]).flag, 'low_accuracy'); // two streets inside the error circle
  assert.equal(CR.matchSegment(lat, lon, 12, [street('S1-1', 'w1', 6), street('S1-2', 'w1', 14)]).flag, 'ok');           // same way: no ambiguity
  const far = CR.matchSegment(lat, lon, 5, [street('S1-1', 'w1', 40)]);
  assert.equal(far.matched, false); assert.equal(far.segment_id, null); assert.equal(far.flag, 'unmatched');
  assert.equal(CR.matchSegment(lat, lon, 5, []).matched, false);
});

test('duplicates: an open case within 8 m is the same damage', () => {
  const a = CR.newCase(rep), b = CR.newCase({ ...rep, id: 'bbbbbbbb-2222', lat: rep.lat + 5 / 110540 }), c = CR.newCase({ ...rep, id: 'cccccccc-3333', lat: rep.lat + 30 / 110540 });
  const d = CR.duplicatesOf(a, [a, b, c]);
  assert.deepEqual(d.map((x) => x.case_id), ['bbbbbbbb-2222']);
  assert.ok(Math.abs(d[0].distance_m - 5) < 0.3);
  assert.deepEqual(CR.duplicatesOf(a, [a, { ...b, status: 'approved' }]), []);
});

test('the loop: work order → after photo → suggestion → engineer decision with a reason', () => {
  let c = CR.newCase(rep);
  // contractor: a pseudonymous code only (board review C13/C26, maintenance_import_spec.md); a name is refused, never stored
  assert.throws(() => CR.setWorkOrder(c, { ref: 'WO-7', contractor: 'مقاول', by: 'م', at: 't1' }), /pseudonymous code/);
  assert.throws(() => CR.setWorkOrder(c, { ref: 'WO-7', contractor: 'Acme Paving Co', by: 'م', at: 't1' }), /pseudonymous code/);
  assert.equal(CR.contractorCode(' C-0123 '), 'C-0123'); assert.equal(CR.contractorCode('مقاول الاختبار'), null);
  c = CR.setWorkOrder(c, { ref: ' WO-7 ', text: 'ترقيع', contractor: ' C-0123 ', warrantyDays: '365', repairDate: '2026-12-09', by: 'م', at: 't1' });
  assert.equal(c.status, 'work_ordered'); assert.equal(c.work_order.ref, 'WO-7');
  assert.deepEqual(c.contractor, { code: 'C-0123', name: 'C-0123', kind: 'pseudonymous_code', entered_by: 'م', source_ar: 'رمز مستعار أدخله المستخدم' });
  assert.deepEqual(c.warranty, { days: 365, starts: '2026-12-09', ends: '2027-12-09', source_ar: 'أدخله المستخدم من العقد' });
  assert.throws(() => CR.decide(c, { status: 'approved', by: 'م', at: 't' }), /after photo/);
  const good = { quality_ok: true, depression: { found: false, score: 0 }, void_suspect: false, patch: { found: true, contrast: 0.3 } };
  const v = CR.setAfterPhoto(c, { sha256: 'cd'.repeat(32), at: 't2', signals: good });
  assert.equal(v.status, 'verified'); assert.equal(v.verification.suggestion, 'accept');
  assert.equal(CR.decide(v, { status: 'approved', by: 'م. قرار', at: 't3' }).status, 'approved');
  assert.throws(() => CR.decide(v, { status: 'rejected', by: 'م', at: 't3' }), /reason/);
  assert.throws(() => CR.decide(v, { status: 'approved', by: ' ', at: 't3' }), /name/);
  const bad = CR.setAfterPhoto(c, { sha256: null, at: 't2', signals: { ...good, depression: { found: true, score: 0.5 } } });
  assert.equal(bad.verification.suggestion, 'review'); assert.equal(bad.verification.damage_present, true);
  assert.throws(() => CR.decide(bad, { status: 'approved', by: 'م', at: 't3' }), /reason/);   // against the suggestion
  const forced = CR.decide(bad, { status: 'approved', reason: 'فُحص ميدانيًا', by: 'م', at: 't3' });
  assert.equal(forced.decision.against_suggestion, true);
  assert.equal(CR.setWorkOrder(CR.newCase(rep), { ref: 'x', warrantyDays: '', by: 'م', at: 't' }).warranty, null);
});

test('contractor indicators: nothing without recorded repairs', () => {
  assert.deepEqual(CR.contractorIndicators([]), []);
  assert.deepEqual(CR.contractorIndicators([CR.newCase(rep)]), []);
});

test('patch cue: a compact darker, smoother region is a patch; plain road and a thin streak are not', () => {
  const W = 160, H = 120;
  const road = () => { const g = new Float32Array(W * H); for (let i = 0; i < W * H; i++) g[i] = 120 + ((i * 37) % 23) - 11; return g; };
  assert.equal(patchCue(road(), W, H).found, false);
  const patched = road();
  for (let y = 40; y < 90; y++) for (let x = 50; x < 115; x++) patched[y * W + x] = 70 + ((x + y) % 3);
  const p = patchCue(patched, W, H);
  assert.equal(p.found, true); assert.ok(p.contrast > 0.3 && p.contrast < 0.5); assert.ok(p.fill > 0.8);
  const streak = road();
  for (let k = 0; k < 110; k++) for (let t = 0; t < 9; t++) streak[(5 + k) * W + 10 + k + t] = 60;
  assert.equal(patchCue(streak, W, H).found, false);
  assert.equal(patchCue(new Float32Array(16), 4, 4).found, false);
});

// ---- the segment's digital repair history (js/segment-history.js)
import * as SH from '../js/segment-history.js';

test('segment history: cases matched to the segment in time order, recurrence, duplicate, data confidence', () => {
  const seg = (id, flag = 'ok') => ({ matched: true, segment_id: id, osm_way: 'w1', name: 'طريق', distance_m: 3, flag });
  const mk = (id, created, dLat = 0, extra = {}) => ({ ...CR.newCase({ ...rep, id, created_at: created, lat: rep.lat + dLat / 110540 }, seg('S1-1')), ...extra });
  const first = mk('aaaaaaaa-0001', '2026-01-05T08:00:00.000Z', 0, { work_order: { ref: 'WO-1', at: '2026-01-06T08:00:00.000Z' }, contractor: { name: 'م' }, repair_date: '2026-01-10',
    after_photo: { sha256: null, at: '2026-01-10T09:00:00.000Z' }, verification: { suggestion: 'accept', suggestion_ar: 'اقتراح راصد: قبول', at: '2026-01-10T09:01:00.000Z' },
    decision: { status: 'approved', by: 'م. قرار', reason: null, at: '2026-01-11T08:00:00.000Z' } });
  const again = mk('aaaaaaaa-0002', '2026-03-01T08:00:00.000Z', 4);              // 4 m away, after the repair date: a recurrence
  const dup = mk('aaaaaaaa-0003', '2026-03-02T08:00:00.000Z', 6);                // 2 m from the open case above: a duplicate
  const elsewhere = { ...CR.newCase({ ...rep, id: 'aaaaaaaa-0004', created_at: '2026-02-01T08:00:00.000Z' }, seg('S2-1')) };
  const unmatched = { ...CR.newCase({ ...rep, id: 'aaaaaaaa-0005', created_at: '2026-02-02T08:00:00.000Z' }, { matched: false, segment_id: null, flag: 'unmatched' }) };
  const all = [dup, elsewhere, again, unmatched, first];
  const tl = SH.segmentTimeline('S1-1', all);
  assert.deepEqual(tl.map((e) => e.kind), ['case', 'work_order', 'repair', 'verification', 'decision', 'recurrence', 'duplicate']);
  assert.equal(tl[5].of, 'aaaaaaaa-0001'); assert.equal(tl[6].of, 'aaaaaaaa-0002');
  assert.equal(SH.casesOn('S1-1', all).length, 3);
  const dc = SH.dataConfidence('S1-1', all);
  assert.deepEqual([dc.level, dc.cases, dc.repairs, dc.decided, dc.recurrences], ['high', 3, 1, 1, 1]);
  assert.equal(SH.dataConfidence('S1-1', [first]).level, 'low');                 // a single case
  assert.equal(SH.dataConfidence('S1-1', [first, { ...again, segment: seg('S1-1', 'low_accuracy') }]).level, 'low');
  assert.equal(SH.dataConfidence('S9-9', all).level, 'none');
  assert.deepEqual(SH.segmentsWithHistory(all).map((s) => [s.segment_id, s.cases]), [['S1-1', 3], ['S2-1', 1]]);
  assert.ok(SH.NOT_ON_SEGMENT_AR[0].includes('بلاغات 940') && SH.NOT_ON_SEGMENT_AR[1].includes('تصاريح الحفريات'), '940 reports and permits stay at neighbourhood level');
});
