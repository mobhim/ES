// What the page says leaves the device matches what the code sends (security audit 2026-12-03): the analysis bundle
// carries the road segment nearest the location the inspector added (js/twin.js twinLinkFor), and the maps load
// third-party tiles centred on the saved reports. While the code does that, the texts must say it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/device-privacy.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const twin = read('../js/twin.js'), map = read('../js/map.js'), view = read('../view.html');
const notice = P.NOTICE_AR.items.join('\n');

test('the road-segment id from the inspector\'s location is disclosed wherever the agent is described', () => {
  // the behaviour the texts describe: twinLinkFor uses the location fix
  assert.match(twin, /if \(state\.gps && !state\.gps\.demo\)/);
  assert.match(notice, /معرّف مقطع الطريق الأقرب/);
  assert.doesNotMatch(notice, /لا الصورة ولا الموقع،/);
  const box = view.slice(view.indexOf('id="agentBox"'), view.indexOf('id="agentImgRow"'));
  assert.match(box, /معرّف مقطع الطريق الأقرب/);
  const consent = view.slice(view.indexOf('id="consentBody"'), view.indexOf('</div>', view.indexOf('id="consentBody"')));
  assert.doesNotMatch(consent, /لا تُرسَل الصورة ولا الموقع ولا رمز الوصول\./, 'no absolute «no location» promise');
  assert.match(consent, /اسم مقطع الطريق الأقرب/);
});

test('map tiles: the providers, the area around the saved reports and the device IP are disclosed', () => {
  assert.match(map, /tile\.openstreetmap\.org/);
  for (const t of [notice, view.slice(view.indexOf('<h3 class="h3">الخصوصية</h3>'))]) {
    assert.match(t, /OpenStreetMap/);
    assert.match(t, /بوابة الأحساء الجغرافية/);
    assert.doesNotMatch(t, /Esri/, 'keyless Esri tiles removed (licence fix, owner, 2026-12-09)');
    assert.match(t, /بلاغاتك المحفوظة/);
    assert.match(t, /IP/);
  }
  assert.doesNotMatch(view, /اسم الموقع لا أكثر/);
  assert.doesNotMatch(view, /الخطوط تُحمّل من Google Fonts/, 'fonts are self-hosted (tests/vendor.test.mjs)');
});
