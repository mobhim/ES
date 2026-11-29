// Tests for the upload type sniffing and header-size parsing (no DOM needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sniffType, headerSize } from '../js/capture.js';

const png = (w, h) => {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h);
  return b;
};
const jpeg = (w, h) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);

test('sniffs allowed types by magic bytes only', () => {
  assert.equal(sniffType(png(1, 1)), 'png');
  assert.equal(sniffType(jpeg(1, 1)), 'jpeg');
  assert.equal(sniffType(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'webp');
  assert.equal(sniffType(new TextEncoder().encode('\0\0\0\x18ftypheic')), 'heic');
  assert.equal(sniffType(new TextEncoder().encode('<svg xmlns=')), null);
  assert.equal(sniffType(new TextEncoder().encode('GIF89a')), null);
  assert.equal(sniffType(new Uint8Array([0x25, 0x50, 0x44, 0x46])), null); // PDF
  assert.equal(sniffType(new Uint8Array()), null);
});

test('reads dimensions from PNG and JPEG headers', () => {
  assert.deepEqual(headerSize('png', png(4032, 3024)), { w: 4032, h: 3024 });
  assert.deepEqual(headerSize('jpeg', jpeg(4000, 3000)), { w: 4000, h: 3000 });
  // A decompression-bomb style header is reported honestly so the caller can reject it.
  const big = headerSize('png', png(100000, 100000));
  assert.equal(big.w * big.h, 1e10);
});

test('fuzz: random and truncated input never throws', () => {
  let seed = 12345;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
  const prefixes = [[0xff, 0xd8, 0xff], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [...new TextEncoder().encode('RIFF\0\0\0\0WEBP')], []];
  for (let i = 0; i < 3000; i++) {
    const pre = prefixes[i % prefixes.length];
    const b = new Uint8Array(pre.length + (rnd() % 64));
    b.set(pre);
    for (let k = pre.length; k < b.length; k++) b[k] = rnd() & 255;
    const t = sniffType(b);
    for (const type of ['png', 'jpeg', 'webp', 'heic', t]) {
      const s = headerSize(type, b);
      assert.ok(s === null || (Number.isFinite(s.w) && Number.isFinite(s.h)));
    }
  }
});
