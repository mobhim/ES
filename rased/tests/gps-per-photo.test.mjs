// The location belongs to one photo (security audit 2026-12-03, finding 3): state.gps used to survive a new photo and
// «افحص حفرة أخرى», so a second pothole was saved, sealed and queued with the first one's fix. Source checks on js/app.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const view = readFileSync(new URL('../view.html', import.meta.url), 'utf8');
const body = (start, end) => { const i = app.indexOf(start); assert.ok(i > -1, start); return app.slice(i, app.indexOf(end, i + start.length)); };

test('a new photo and «افحص حفرة أخرى» clear the fix and its status line', () => {
  const take = body('async function takePhoto', '\n}\n');
  assert.match(take, /Object\.assign\(state, \{[\s\S]*\.\.\.forgetLocation\(\)/, 'takePhoto resets gps');
  assert.match(body("$('#again').addEventListener", '\n'), /\.\.\.forgetLocation\(\)/, '«افحص حفرة أخرى» resets gps');
  const f = body('function forgetLocation', '\n}\n');
  assert.match(f, /gps: null, gpsFor: null/);
  assert.match(f, /textContent = LOC_IDLE_AR/);
  const idle = app.match(/const LOC_IDLE_AR = '([^']+)'/)[1];
  assert.match(view, new RegExp(`id="locStatus"[^>]*>${idle}<`), 'the reset text is the page\'s own default');
});

test('a fix is kept with the photo it was taken for; a late or earlier fix is never saved', () => {
  const add = body('function addLocation', '\n}\n');
  assert.match(add, /const forPhoto = state\.photo/);
  assert.match(add, /if \(state\.photo !== forPhoto\) return;/, 'a fix arriving after a new photo is dropped');
  assert.match(add, /state\.gpsFor = forPhoto/);
  assert.match(app, /const currentFix = \(\) => \(state\.gps && state\.gpsFor === state\.photo \? state\.gps : null\)/);
  const save = body('async function saveReport', '\n}\n');
  assert.match(save, /const loc = currentFix\(\);/);
  assert.doesNotMatch(save, /const loc = state\.gps;/);
});
