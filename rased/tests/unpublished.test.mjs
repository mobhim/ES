// Developer copies that would run third-party script on the shared GitHub Pages origin are not published
// (security audit 2026-12-03): brand/index.before.html loads Leaflet from unpkg without SRI or a CSP, and it is a
// byte-exact reference that must not be edited, so it stays local and git-ignored instead.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('brand/index.before.html is git-ignored (kept locally, never pushed to Pages)', () => {
  const gi = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8').split(/\r?\n/);
  assert.ok(gi.includes('brand/index.before.html'));
});
