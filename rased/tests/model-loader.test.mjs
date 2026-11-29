import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { download, managed } from '../js/model-loader.js';

const bytes = Uint8Array.from({ length: 100_000 }, (_, i) => (i * 31 + 7) % 251);
const sha = createHash('sha256').update(bytes).digest('hex');
const file = { rel: 'models/x/onnx/m.onnx', url: 'https://example.test/rased/models/x/onnx/m.onnx', size: bytes.length, sha256: sha };

// A fake server: `plan` lists what each request does: {drop: n} sends n bytes then fails.
function server(plan, { honourRange = true } = {}) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const range = init.headers?.Range;
    const start = range && honourRange ? +/bytes=(\d+)-/.exec(range)[1] : 0;
    const step = plan[calls.length] || {};
    calls.push({ range: range || null });
    if (step.status) return { status: step.status, headers: new Map(), body: null };
    const body = bytes.subarray(start);
    const limit = step.drop ?? body.length;
    let sent = 0;
    return {
      status: start ? 206 : 200,
      headers: { get: (k) => (k === 'content-range' && start ? `bytes ${start}-${bytes.length - 1}/${bytes.length}` : null) },
      body: {
        getReader: () => ({
          async read() {
            if (sent >= limit) { if (limit < body.length) throw new Error('reset'); return { done: true }; }
            const n = Math.min(7000, limit - sent);
            const v = body.slice(sent, sent + n); sent += n;
            return { done: false, value: v };
          },
        }),
      },
    };
  };
  return { fetch, calls };
}
const noSleep = async () => {};

test('whole file in one go', async () => {
  const s = server([{}]);
  const out = await download(file, { fetch: s.fetch, sleep: noSleep });
  assert.deepEqual(out, bytes);
  assert.equal(s.calls.length, 1);
});

test('resumes after drops with a Range from the bytes received', async () => {
  const s = server([{ drop: 30000 }, { drop: 20000 }, {}]);
  const out = await download(file, { fetch: s.fetch, sleep: noSleep });
  assert.deepEqual(out, bytes);
  assert.deepEqual(s.calls.map((c) => c.range), [null, 'bytes=30000-', 'bytes=50000-']);
});

test('a server that ignores Range restarts cleanly', async () => {
  const s = server([{ drop: 30000 }, {}], { honourRange: false });
  const out = await download(file, { fetch: s.fetch, sleep: noSleep });
  assert.deepEqual(out, bytes);
});

test('HTTP errors are retried, then give up', async () => {
  const ok = server([{ status: 503 }, {}]);
  assert.deepEqual(await download(file, { fetch: ok.fetch, sleep: noSleep }), bytes);
  const bad = server(Array(20).fill({ status: 500 }));
  await assert.rejects(download(file, { fetch: bad.fetch, sleep: noSleep, maxTries: 3 }), /download_failed/);
});

test('a checksum mismatch is fatal and never retried', async () => {
  const s = server([{}, {}]);
  await assert.rejects(download({ ...file, sha256: '0'.repeat(64) }, { fetch: s.fetch, sleep: noSleep }), /checksum_mismatch/);
  assert.equal(s.calls.length, 1);
});

test('only the listed model files are managed, by any key form', () => {
  const root = new URL('https://mobhim.github.io/ES/rased/');
  const files = { 'models/a/onnx/m.onnx': { size: 1, sha256: 'x' } };
  assert.equal(managed('https://mobhim.github.io/ES/rased/models/a/onnx/m.onnx', root, files).rel, 'models/a/onnx/m.onnx');
  assert.equal(managed({ url: 'https://mobhim.github.io/ES/rased/models/a/onnx/m.onnx' }, root, files).size, 1);
  assert.equal(managed('https://mobhim.github.io/ES/rased/models/a/config.json', root, files), null);
  assert.equal(managed('https://evil.example/ES/rased/models/a/onnx/m.onnx', root, files), null);
});
