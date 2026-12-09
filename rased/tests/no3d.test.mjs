// A browser without WebGL (seen on Firefox, owner 2026-12-05) must still finish the analysis: three.js threw
// "Error creating WebGL context" inside «بناء المجسّم», and runAnalysis's catch ended the whole flow with
// «تعذّر إكمال التحليل…». The 3D view is a display only; leaving it out changes no value. The behaviour in real
// browsers (WebGL refused, and three.js failing after the check) is ES-rased scripts/rased_in_sahood/no3dprobe.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const view = readFileSync(new URL('../view.html', import.meta.url), 'utf8');
const body = (name, end) => app.slice(app.indexOf(name), app.indexOf(end, app.indexOf(name)));

test('the review step checks for WebGL 2 before building the 3D view, and a failure there does not end the analysis', () => {
  const r = body('async function renderReview()', 'const tPanel = now();');
  assert.match(r, /if \(!state\.viewer && !state\.no3d && !webgl2Available\(\)\) state\.no3d = true;/);
  assert.match(r, /try \{[\s\S]*new PotholeViewer\(\$\('#viewer'\)\)[\s\S]*state\.viewer\.show\(vm, shown\)[\s\S]*\} catch \(e\) \{[\s\S]*state\.viewer = null; state\.no3d = true;/);
  assert.match(r, /show3d\(!!legend\);/);
  assert.match(r, /\$\('#viewerNote'\)\.textContent = r\.noDepth \? NO_PHOTO_3D_AR : NO_3D_AR;/);
  // the 2D cross-section still has its view model when there is no 3D view
  assert.ok(r.indexOf('const vm = viewModel(r, s);') < r.indexOf('try {'));
  assert.match(app, /const NO_3D_AR = 'العرض ثلاثي الأبعاد غير متاح في هذا المتصفح، وبقية الفحص كما هي\.';/);
});

test('the WebGL check releases its test context, and show3d hides only elements that exist', () => {
  assert.match(body('function webgl2Available()', '\n}\n'), /getContext\('webgl2'\)[\s\S]*WEBGL_lose_context'\)\?\.loseContext\(\)/);
  for (const id of ['id="viewer"', 'id="dlPly"', 'id="dlGlb"', 'class="viewer-bar"', 'class="legend"']) assert.ok(view.includes(id), id);
});

test('the report card no longer needs the 3D view (photo half only without it)', () => {
  const s = body('async function prepareSend()', 'const card = await renderCard');
  assert.match(s, /if \(!state\.result\) return;/);
  assert.doesNotMatch(s, /!state\.viewer\) return/);
  assert.match(s, /const snap = state\.viewer\?\.snapshot\(\);/);
});
