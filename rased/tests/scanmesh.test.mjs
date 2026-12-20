// «ثلاثي الأبعاد» inside Rased (owner, 2026-12-20): the tab shows the owner's 3 accepted scans as their own scanned
// surface, in the section (js/scanmesh.js, js/scanmesh-core.js), geometry only, with depth, tape reading, diameter and
// «الخطورة (PAVER)» beside it. The browser side (inline, no navigation, no image request, phone) is ES-rased
// scripts/hologram/embedprobe.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { decodeMesh, depthRgb, readings, SHAPE_AR, NO_WEBGL_AR, DIAMETER_AR } from '../js/scanmesh-core.js';
import { paverSeverity, rampRgb, SEVERITY_SOURCE_AR } from '../js/hologram3d-core.js';

const R = new URL('../', import.meta.url), ES = new URL('../../', import.meta.url);
const read = (u, base = R) => readFileSync(new URL(u, base), 'utf8');
const DATA = new URL('hologram-demo/hologram-data/', R);
const json = (f) => JSON.parse(readFileSync(new URL(f, DATA), 'utf8'));
const ACCEPTED = ['field_2026-12-02_165151', 'field_2026-12-03_3_4_cm', 'field_2026-12-03_4_5cm'];
const MESH_KEYS = ['axes', 'decimation', 'id', 'idx_b64', 'index_bytes', 'made', 'nt', 'nv', 'pos_b64', 'radius_mm', 'schema', 'unit_mm'];

test('the tab is a sub-view of the section: no link out, routed in app.js, the view in view.html', () => {
  const view = read('view.html'), app = read('js/app.js');
  assert.ok(view.includes('<a class="toplink" href="#rased" data-sub="3d">ثلاثي الأبعاد</a>'));
  assert.doesNotMatch(view, /hologram-demo|target="_blank"/, 'no link to the standalone page, no new tab');
  assert.match(view, /<section class="rview s3" id="scan3dView" aria-labelledby="h-scan3d" hidden>/);
  assert.ok(view.includes('<p class="s3-label" id="s3Label" role="status">قياس حقيقي — مسح ميداني، الأحساء</p>'));
  assert.ok(app.includes("sub = ['map', 'closeout', 'specs', 'twin', '3d'].includes(s) ? s : '';"));
  assert.ok(app.includes("sub === '3d' ? 'scan3dView'"));
  assert.ok(app.includes("$('#scan3dView').hidden = view !== 'scan3dView';"));
  assert.ok(app.includes("import('./scanmesh.js').then((m) => { const p = m.openScans($('#scan3dView'));"));
  // the old URL keeps working (the page and its data are still there), unlinked
  assert.ok(statSync(new URL('hologram-demo/index.html', R)).isFile());
  const sw = read('sw.js', ES);
  for (const m of ["'scanmesh'", "'scanmesh-core'", "R('hologram-demo/index.html')"]) assert.ok(sw.includes(m), m);
});

test('exactly the 3 accepted scans have a mesh, each at most 300 KB, geometry only', () => {
  const index = json('index.json');
  const withMesh = index.measured.filter((e) => e.mesh === true).map((e) => e.key);
  assert.deepEqual(withMesh, ACCEPTED);
  assert.deepEqual(readdirSync(new URL('mesh/', DATA)).sort(), ACCEPTED.map((k) => `${k}.json`));
  for (const k of ACCEPTED) {
    const f = new URL(`mesh/${k}.json`, DATA), doc = json(`mesh/${k}.json`);
    assert.ok(statSync(f).size <= 300_000, `${k}: ${statSync(f).size} bytes`);
    assert.deepEqual(Object.keys(doc).sort(), MESH_KEYS, `${k}: positions and triangles only, no colour, texture, uv or coordinate`);
    assert.equal(doc.schema, 'sahood.scan-mesh/1');
    assert.equal(doc.id, k);
    assert.doesNotMatch(JSON.stringify({ ...doc, pos_b64: '', idx_b64: '' }), /jpe?g|png|texture|photo|image|\buv\b|\blat|\blon|\blng|gps|coord|geo/i);
    assert.ok(doc.decimation.deviation_mm.p95 <= 2, `${k}: the decimated surface stays on the scan`);
  }
});

test('each mesh decodes to the pothole\'s own surface, in its own frame, as deep as its record', () => {
  for (const k of ACCEPTED) {
    const doc = json(`mesh/${k}.json`), pack = json(`measured/${k}.json`), m = decodeMesh(doc);
    assert.equal(m.pos.length, 3 * doc.nv);
    assert.equal(m.idx.length, 3 * doc.nt);
    assert.ok(m.nt >= 15000, `${k}: ${m.nt} triangles: the shape stays recognisable`);
    // centred on the pothole: every vertex within the crop's disc
    let rMax = 0;
    for (let i = 0; i < m.nv; i++) rMax = Math.max(rMax, Math.hypot(m.pos[3 * i], m.pos[3 * i + 2]));
    assert.ok(rMax <= doc.radius_mm + 0.1, `${k}: ${rMax} mm`);
    // the deepest vertex is at least the record's max depth (its 99th percentile), and not far below it
    const deep = pack.measures.max_depth_mm;
    assert.ok(-m.zMin >= deep - 1 && -m.zMin <= deep + 15, `${k}: deepest ${-m.zMin} mm, record ${deep} mm`);
    assert.ok(m.zMax < 60, `${k}: the surroundings stay near the pavement plane`);
  }
  assert.throws(() => decodeMesh({ schema: 'other' }));
});

test('beside the scan: the owner\'s label, max depth, tape reading, mean diameter and «الخطورة (PAVER)» from the site\'s function', () => {
  const want = {
    'field_2026-12-02_165151': { depth: '91 مم', tape: '9 سم', dia: '58 سم', sev: 'عالية', shape: 'triangle' },
    'field_2026-12-03_3_4_cm': { depth: '43 مم', tape: '3–4 سم', dia: '35 سم', sev: 'متوسطة', shape: 'dot' },
    'field_2026-12-03_4_5cm': { depth: '42 مم', tape: '4–5 سم', dia: '49 سم', sev: 'عالية', shape: 'triangle' },
  };
  for (const k of ACCEPTED) {
    const pack = json(`measured/${k}.json`), r = readings(pack), row = Object.fromEntries(r.rows.map((x) => [x.key, x]));
    assert.equal(r.label, 'قياس حقيقي — مسح ميداني، الأحساء');
    assert.deepEqual(r.rows.map((x) => x.key), ['max_depth', 'tape', 'diameter', 'severity', 'date']);
    assert.deepEqual([row.max_depth.label, row.max_depth.value], ['أقصى عمق', want[k].depth], k);
    assert.deepEqual([row.tape.label, row.tape.value], ['قراءة الشريط', want[k].tape], k);
    assert.equal(`${row.tape.num} ${row.tape.unit}`, want[k].tape, 'the number drawn left to right on its own (js/scanmesh.js), the unit after it');
    assert.deepEqual([row.diameter.label, row.diameter.value], [DIAMETER_AR, want[k].dia], k);
    assert.equal(row.diameter.value, `${Math.round((pack.scan.length_cm + pack.scan.width_cm) / 2)} سم`, 'the mean diameter PAVER reads');
    assert.deepEqual([row.severity.label, row.severity.value, row.severity.mark.shape], ['الخطورة (PAVER)', want[k].sev, want[k].shape], k);
    assert.equal(row.severity.value, paverSeverity(pack).text, 'only the site\'s function');
    assert.ok(r.notes.includes('المقياس من مسح LiDAR بالمتر، وعمقه مطابق لقراءة الشريط (± 1 سم)'));
    assert.ok(r.notes.includes(SEVERITY_SOURCE_AR));
    assert.doesNotMatch(JSON.stringify(r), /EXPRO|إكسبرو/);
  }
  // a pack without a diameter says so, and a pack without a confirmed scale shows no number
  const pack = json(`measured/${ACCEPTED[0]}.json`);
  const noDia = readings({ ...pack, scan: { ...pack.scan, length_cm: null, width_cm: null }, measures: { ...pack.measures, length_mm: null, width_mm: null } });
  assert.equal(noDia.rows.find((x) => x.key === 'severity').value, 'الخطورة غير قابلة للحساب');
  assert.equal(noDia.rows.find((x) => x.key === 'diameter'), undefined);
  const unconfirmed = readings({ ...pack, tape: { ...pack.tape, agrees: false } });
  assert.deepEqual(unconfirmed.rows.filter((x) => ['max_depth', 'tape', 'diameter'].includes(x.key)), []);
});

test('depth shading: road tone at the pavement, darker with depth, never the stage\'s own colour', () => {
  assert.deepEqual(depthRgb(0, 90), rampRgb(0));
  assert.deepEqual(depthRgb(5, 90), rampRgb(0), 'above the plane: road tone');
  assert.deepEqual(depthRgb(-90, 90), rampRgb(0.62));
  assert.deepEqual(depthRgb(-200, 90), rampRgb(0.62), 'clamped: the deepest stays Adobe, not the stage\'s Qasr Brown');
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  assert.ok(lum(depthRgb(-10, 90)) > lum(depthRgb(-50, 90)) && lum(depthRgb(-50, 90)) > lum(depthRgb(-90, 90)));
});

test('the viewer: three.js already vendored, no texture or image, a still without WebGL, phone-friendly', () => {
  const js = read('js/scanmesh.js'), core = read('js/scanmesh-core.js');
  assert.match(js, /^import \* as THREE from 'three';$/m);
  assert.match(js, /^import \{ OrbitControls \} from '\.\.\/vendor\/three\/OrbitControls\.js';$/m);
  assert.deepEqual([...(js + core).matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]).sort(),
    ['../vendor/three/OrbitControls.js', './hologram3d-core.js', './scanmesh-core.js', 'three']);
  assert.doesNotMatch(js + core, /TextureLoader|new Image\(|\.jpe?g|\.png|\.obj|\.mtl|OBJLoader|photo_jpeg/i);
  assert.match(js, /new THREE\.WebGLRenderer\(\{ antialias: true, powerPreference: 'low-power' \}\);\s+\/\/ throws without WebGL/);
  assert.ok(js.includes("get('webgl') === 'off'"), 'the still can be forced for the probe');
  assert.ok(js.includes('drawStill(S.still, mesh, deep)'));
  assert.ok(js.includes("if (row.num != null) { const b = el('bdi', null, row.num); b.dir = 'ltr';"), 'a range «3–4» stays «3–4» in a right-to-left line');
  assert.ok(js.includes('enablePan: false'), 'one finger turns, two fingers zoom');
  assert.ok(js.includes("if (this.controls.update()) this.draw();"), 'drawn on demand, no idle loop');
  assert.match(NO_WEBGL_AR, /صورة ثابتة/);
  assert.match(SHAPE_AR({ to_triangles: 24810, from_triangles: 52115 }), /^الشكل هو سطح المسح نفسه \(24,810 مثلثًا بعد التخفيف من 52,115\)، بلا صورة ولا إحداثيات/);
  assert.match(SHAPE_AR({ to_triangles: 18071, from_triangles: 18071 }), /^الشكل هو سطح المسح نفسه \(18,071 مثلثًا، كما في المسح\)،/, 'not decimated: said so');
  const css = read('css/rased.css');
  assert.match(css, /#v-rased \.s3-pick button\{flex: 1; min-height: 44px;\}/);
  assert.match(css, /#v-rased \.s3-canvas\{display: block; width: 100%; height: 100%; touch-action: none;\}/);
  assert.match(css, /#v-rased \.btn\.s3-reset\{[^}]*min-height: 44px;/, 'after .btn.small (40 px), with its specificity');
  assert.ok(css.indexOf('#v-rased .btn.s3-reset{') > css.indexOf('#v-rased .btn.small{'));
});
