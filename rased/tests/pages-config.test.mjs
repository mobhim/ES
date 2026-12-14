// GitHub Pages must not serve rased/tests/ (owner, 2026-12-15): the guard tests spell out banned dataset names.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Pages excludes rased/tests/ and keeps Jekyll\'s default excludes', () => {
  const cfg = readFileSync(new URL('../../_config.yml', import.meta.url), 'utf8');
  const ex = [...cfg.split(/^exclude:\s*$/m)[1].matchAll(/^\s+-\s+(\S+)\s*$/gm)].map((m) => m[1]);
  assert.ok(ex.includes('rased/tests/'), ex.join(', '));
  for (const d of ['Gemfile', 'Gemfile.lock', 'node_modules', 'vendor/bundle/', 'vendor/cache/', 'vendor/gems/', 'vendor/ruby/']) assert.ok(ex.includes(d), d);
});
