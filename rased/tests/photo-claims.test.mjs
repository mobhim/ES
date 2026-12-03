// A photo never shows depth or size (owner, 2026-12-02); the page must not promise it either (owner, 2026-12-03). The capture
// intro once said «صورة واحدة من جوالك تكفي لمعاينة أولى: عمق تقديري، وأبعاد، ومجسّم ثلاثي الأبعاد». This scans every page, the
// install manifest and every Rased script, sentence by sentence, for wording that ties a photo to depth, size, a 3D model or
// «Rased measures it», unless the same sentence says it is not so (لا / ليس / غير / بلا / إلا من مسح / يحتاج مسح / never / not).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PHOTO = String.raw`(?:صورة|الصورة|صور|بالجوال|جوالك|جوال|photo|picture)`;
const PROMISE = [
  new RegExp(`${PHOTO}[^.؛!؟\n]{0,90}(?:عمق تقديري|عمق وأبعاد|أبعاد تقديرية|مجس[ّ]?م ثلاثي|يقيسها|تقيسها|تُقاس|يُقاس|نقيس)`),
  new RegExp(`(?:عمق تقديري|أبعاد تقديرية|مجس[ّ]?م ثلاثي الأبعاد|يقيسها راصد)[^.؛!؟\n]{0,90}${PHOTO}`),
  /(?:يقيسها|تقيسها) راصد|قياس الحالات بالجوال|حالات تُقاس بالجوال/,
  /(?:depth|size|dimensions|3D model)[^.\n]{0,40}from (?:a|one|the|your) (?:single )?(?:phone )?photo/i,
];
// Measurement tied to a 3D scan in the same clause («تُقاس بمسح…», «يقيسها راصد من مسح…») is the honest claim (owner, 2026-12-03).
const SCAN_TIED = /(?:يُقاس|تُقاس|يقيسها|تقيسها|نقيس|قياس|القياس)[^.؛،!؟\n]{0,25}مسح/;
const NEGATION = /(?:^|[\s«(،])(?:لا|ليس|ليست|غير|بلا|ولا)(?=[\s»)،.]|$)|إلا من مسح|يحتاج مسح|\bnever\b|\bnot\b|\bno\b/i;
// No exceptions: the three index.html sentences were fixed with the owner's authorisation (2026-12-03).
const KNOWN = [];

function files() {
  const out = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (['node_modules', 'vendor', '.git', 'tests', 'demo_local', 'models', 'data'].includes(n)) continue;
      const p = join(d, n), s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (/\.(html|m?js|webmanifest)$/.test(n)) out.push(p);
    }
  };
  walk(ROOT);
  return out;
}

export function promises(text) {
  return text.split(/[.؛!؟\n]|(?<=['"`])\s*[,)]/).map((s) => s.trim()).filter((s) => PROMISE.some((r) => r.test(s)) && !NEGATION.test(s) && !SCAN_TIED.test(s));
}

test('the rule catches the old intro and similar wording, and lets the honest sentences through', () => {
  for (const bad of ['صورة واحدة من جوالك تكفي لمعاينة أولى: عمق تقديري، وأبعاد، ومجسّم ثلاثي الأبعاد',
    'فحص الحفر من صورة جوال: عمق وأبعاد تقديرية ومجسّم ثلاثي الأبعاد على الجهاز',
    'صوّر الحفرة بالجوال، يقيسها راصد ويكتب التقرير', 'Get the depth and size from a single photo',
    'صوّر الحفرة بالجوال: يقيسها راصد بنطاق صادق ويكتب التقرير', 'أولويات من بلاغات حقيقية، وحالات تُقاس بالجوال',
    'أولويات الحي، وقياس الحالات بالجوال']) assert.equal(promises(bad).length, 1, bad);
  for (const ok of ['صورة من جوالك توثّق الحالة ويقترح لها الكاشف مربع الحفرة ليؤكده المفتش، أما العمق والمقاسات فلا تُؤخذ إلا من مسح ثلاثي الأبعاد',
    'لا يُقاس العمق من صورة — يحتاج مسح ثلاثي الأبعاد للقياس', 'A photo never shows depth or size',
    // the owner's wording in index.html (2026-12-03): measured from a phone's 3D scan, never from the photo
    'أولويات من بلاغات حقيقية، وحالات تُقاس بمسح ثلاثي الأبعاد من الجوال',
    'صوّر الحفرة بالجوال: يقيسها راصد من مسح ثلاثي الأبعاد بالجوال ويكتب التقرير',
    'أولويات الحي، وقياس الحالات بمسح الجوال ثلاثي الأبعاد']) assert.deepEqual(promises(ok), [], ok);
});

test('no page, manifest or script promises depth, size or a 3D model from a photo', () => {
  const fs = files();
  assert.ok(fs.length > 40 && fs.some((f) => f.endsWith('view.html')) && fs.some((f) => f.endsWith('manifest.webmanifest')));
  const found = [], known = new Set();
  for (const f of fs) {
    const rel = relative(ROOT, f).split(sep).join('/');
    for (const s of promises(readFileSync(f, 'utf8'))) {
      const k = KNOWN.findIndex(([kf, x]) => kf === rel && s.includes(x));
      if (k >= 0) known.add(k); else found.push(`${rel}: ${s.slice(0, 160)}`);
    }
  }
  assert.deepEqual(found, []);
  // once index.html is fixed, its exception must go too
  assert.deepEqual([...known].sort(), KNOWN.map((_, i) => i), 'every listed exception is still there');
});

test('the capture intro says what works: a documented case, a suggested box, depth only from a 3D scan', () => {
  const lede = readFileSync(join(ROOT, 'rased', 'view.html'), 'utf8').match(/<p class="lede">([^<]+)<\/p>/)[1];
  assert.match(lede, /توثّق الحالة/);
  assert.match(lede, /يقترح لها الكاشف مربع الحفرة ليؤكده المفتش/);
  assert.match(lede, /لا تُؤخذ إلا من مسح ثلاثي الأبعاد/);
  const man = JSON.parse(readFileSync(join(ROOT, 'rased', 'manifest.webmanifest'), 'utf8'));
  assert.match(man.description, /من مسح ثلاثي الأبعاد فقط/);
});
