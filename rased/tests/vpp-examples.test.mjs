// The 15 VPP example photos: every file matches the SHA-256 in demo/vpp/manifest.json, every box
// lies inside its photo, the credit is complete, and nothing excluded or stray was copied.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../demo/vpp/', import.meta.url);
const m = JSON.parse(readFileSync(new URL('manifest.json', dir), 'utf8'));
const sha = (u) => createHash('sha256').update(readFileSync(u)).digest('hex');

test('15 photos, each matching its SHA-256, small files', () => {
  assert.equal(m.items.length, 15);
  let total = 0;
  for (const it of m.items) {
    assert.match(it.file, /^vpp_\d{2}\.jpg$/);
    assert.equal(sha(new URL(it.file, dir)), it.sha256, it.file);
    assert.equal(sha(new URL(it.thumb, dir)), it.thumb_sha256, it.thumb);
    total += it.bytes + it.thumb_bytes;
    assert.ok(it.bytes < 120_000, `${it.file} is ${it.bytes} B`);
  }
  assert.ok(total < 1_600_000, `total ${total} B`);
});

test('boxes come from box_yolo and lie inside the photo', () => {
  for (const it of m.items) {
    const { w: W, h: H } = it.size, [cx, cy, bw, bh] = it.box_yolo, b = it.box;
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= W && b.y + b.h <= H && b.w >= 8 && b.h >= 8, it.file);
    assert.ok(Math.abs(b.x + b.w / 2 - cx * W) <= 1.5 && Math.abs(b.y + b.h / 2 - cy * H) <= 1.5, `${it.file} centre`);
    assert.ok(Math.abs(b.w - bw * W) <= 1.5 && Math.abs(b.h - bh * H) <= 1.5, `${it.file} size`);
  }
});

test('credit is complete and nothing excluded or stray was copied', () => {
  assert.match(m.credit.en, /AlElaiwi/);
  assert.match(m.credit.en, /CC BY 4\.0/);
  assert.equal(m.credit.doi, 'https://doi.org/10.17632/bb7b8vtwry.5');
  const files = new Set(m.items.map((x) => x.file));
  for (const ex of m.excluded) assert.ok(!files.has(ex.file), ex.file);
  const onDisk = readdirSync(dir).filter((f) => f.endsWith('.jpg'));
  assert.deepEqual(onDisk.sort(), [...files].sort(), 'only the listed photos are present');
  assert.ok(!onDisk.some((f) => f.startsWith('_')));
});
