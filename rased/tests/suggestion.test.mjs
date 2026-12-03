// The detector's box is a suggestion the inspector confirms (owner, 2026-12-03): js/suggestion.js. With no box at or above
// the manifest threshold the page is exactly today's; an unconfirmed suggestion is never analysed or recorded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { suggest, afterEdit, confirm, dismiss, isPending, canAnalyse, SUGGESTION_AR, SOURCE_AR, PENDING } from '../js/suggestion.js';

const FOUND = [{ box: { x: 10, y: 20, w: 100, h: 80 }, score: 0.62, label: 'pothole' }, { box: { x: 300, y: 20, w: 50, h: 50 }, score: 0.4, label: 'pothole' }];
const empty = () => ({ box: null, boxSource: null, boxScore: null, boxAdjusted: false, busy: false });

test('the label is the one the owner asked for', () => {
  assert.equal(SUGGESTION_AR, 'اقتراح آلي: يؤكده المفتش');
  assert.equal(PENDING, 'detector_suggested');
  for (const k of ['detector_suggested', 'detector_confirmed', 'detector_adjusted']) assert.ok(SOURCE_AR[k]);
});

test('a box at or above the threshold is pre-drawn as a pending suggestion; nothing above it changes nothing', () => {
  const s = { ...empty(), ...suggest(empty(), FOUND, 0.37) };
  assert.deepEqual(s.box, FOUND[0].box);
  assert.notEqual(s.box, FOUND[0].box, 'a copy, the detector output is not shared');
  assert.ok(isPending(s));
  assert.equal(s.boxScore, 0.62);
  assert.equal(suggest(empty(), [], 0.37), null);
  assert.equal(suggest(empty(), null, 0.37), null);
  assert.equal(suggest(empty(), [{ ...FOUND[0], score: 0.36 }], 0.37), null);
  assert.ok(suggest(empty(), [{ ...FOUND[0], score: 0.37 }], 0.37));
  assert.equal(suggest(empty(), [{ ...FOUND[0], score: NaN }], 0.37), null);
  assert.equal(suggest({ ...empty(), box: { x: 0, y: 0, w: 50, h: 50 }, boxSource: 'user' }, FOUND, 0.37), null, 'a box drawn first wins');
});

test('an unconfirmed suggestion cannot be analysed; confirming makes it the inspector\'s box', () => {
  const s = { ...empty(), ...suggest(empty(), FOUND, 0.37) };
  assert.equal(canAnalyse(s), false);
  Object.assign(s, confirm(s));
  assert.equal(s.boxSource, 'detector_confirmed');
  assert.ok(!isPending(s) && canAnalyse(s));
  assert.deepEqual(confirm(s), {}, 'confirming twice changes nothing');
  assert.equal(canAnalyse({ ...s, busy: true }), false);
});

test('moving or resizing keeps it a suggestion (recorded as adjusted once confirmed); a new box is the inspector\'s own', () => {
  const s = { ...empty(), ...suggest(empty(), FOUND, 0.37) };
  Object.assign(s, afterEdit(s, 'move'));
  assert.ok(isPending(s) && s.boxAdjusted && !canAnalyse(s));
  Object.assign(s, afterEdit(s, 'resize'), confirm(s));
  assert.equal(s.boxSource, 'detector_adjusted');
  const t = { ...empty(), ...suggest(empty(), FOUND, 0.37) };
  Object.assign(t, afterEdit(t, 'new'));
  assert.deepEqual([t.boxSource, t.boxScore, isPending(t), canAnalyse(t)], ['user', null, false, true]);
  assert.deepEqual(afterEdit({ ...empty(), boxSource: 'user' }, 'new'), {}, 'edits of other boxes follow the old rules');
});

test('deleting the suggestion returns to today\'s empty photo', () => {
  const s = { ...empty(), ...suggest(empty(), FOUND, 0.37) };
  Object.assign(s, dismiss());
  assert.deepEqual([s.box, s.boxSource, s.boxScore, s.boxAdjusted, canAnalyse(s)], [null, null, null, false, false]);
});

test('the page wires it: analysis gated by canAnalyse, the agent never receives a pending box, the shell caches the module', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /\$\('#runBtn'\)\.disabled = !canAnalyse\(state\)/);
  assert.match(app, /async function runAnalysis\(\) \{\s+if \(!canAnalyse\(state\)\) return;/);
  assert.match(app, /const thr = await detectorThreshold\(\);[\s\S]{0,300}suggest\(state, found, thr\)/);
  assert.doesNotMatch(app, /boxSource: 'detector'/, 'the detector box is never recorded without confirmation');
  const agent = readFileSync(new URL('../js/agent-client.js', import.meta.url), 'utf8');
  assert.match(agent, /detection: s\.box && !isPending\(s\)/);
  const sw = readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
  assert.match(sw, /'suggestion'\]/);
});
