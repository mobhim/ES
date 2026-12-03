// Every export that can leave the device is built from the blurred copy at the moment of export (security audit
// 2026-12-03, finding 2): going back to the review step repaints the overlay and the 3D view with the working photo,
// and the step bar's «أرسل» used to reopen the send step without redrawing them. Source checks on js/app.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
const body = (start, end) => { const i = app.indexOf(start); assert.ok(i > -1, start); return app.slice(i, app.indexOf(end, i + start.length)); };

test('showPublicCopy redraws the overlay and the 3D view from the blurred public copy', () => {
  const f = body('async function showPublicCopy', '\n}\n');
  assert.match(f, /await publicPhoto\(\)/);
  assert.match(f, /paintOverlay\(pub\)/);
  assert.match(f, /state\.viewer\?\.setPhoto\(pub\)/);
});

test('PNG, GLB and PLY downloads redraw from the blurred copy before they read the overlay or the 3D view', () => {
  for (const [id, read] of [['#dlOverlay', "$('#overlay').toBlob"], ['#dlGlb', 'toGLB()'], ['#dlPly', 'toPLY()']]) {
    const h = body(`$('${id}').addEventListener`, '\n');
    const a = h.indexOf('await showPublicCopy()'), b = h.indexOf(read);
    assert.ok(a > -1 && b > a, `${id}: showPublicCopy runs before ${read}`);
  }
});

test('the PDF photo and its hologram come from the blurred copy', () => {
  const f = body('async function exportPdf', '\n}\n');
  const a = f.indexOf('await showPublicCopy()'), b = f.indexOf('v.snapshot()');
  assert.ok(a > -1 && b > a, 'the viewer shows the blurred copy before the hologram snapshot');
  assert.doesNotMatch(f, /canvasUrl\(await publicPhoto\(\)/);
});

test('«جهّز التقرير» and the step bar\'s «أرسل» take the same path', () => {
  assert.match(body('async function prepareSend', '\n}\n'), /showPublicCopy\(\)/);
  const bar = body("document.querySelectorAll('#steps button')", '}));');
  assert.match(bar, /s === 'send'\) prepareSend\(\)/);
  assert.doesNotMatch(app, /#steps button'\)\.forEach\(\(b\) => b\.addEventListener\('click', \(\) => setStep\(b\.closest/);
});
