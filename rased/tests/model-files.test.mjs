import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MODEL_FILES } from '../js/model-files.js';

const ROOT = new URL('../', import.meta.url);

test('model-files.js matches vendor/CHECKSUMS.txt and the files on disk', () => {
  const sums = new Map(readFileSync(new URL('vendor/CHECKSUMS.txt', ROOT), 'utf8').split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith('#')).map((l) => { const [h, p] = l.trim().split(/\s+/); return [p, h]; }));
  for (const [rel, f] of Object.entries(MODEL_FILES)) {
    assert.equal(sums.get(rel), f.sha256, `checksum of ${rel}`);
    assert.equal(statSync(fileURLToPath(new URL(rel, ROOT))).size, f.size, `size of ${rel}`);
  }
  for (const p of sums.keys()) if (p.endsWith('.onnx')) assert.ok(MODEL_FILES[p], `${p} is listed for the loader`);
});
