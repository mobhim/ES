// The twin layer on SAHOOD's risk map: the pure logic in js/twin-map-core.js, and the built
// twin/v1/.../map-layer.json agreeing with the platform's segments, the twin assets and the
// importance engine (js/twin-engine.js). Real data only: the layer carries no priority or condition.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as C from '../js/twin-map-core.js';
import * as E from '../js/twin-engine.js';

const base = new URL('../twin/v1/', import.meta.url);
const index = JSON.parse(readFileSync(new URL('index.json', base), 'utf8'));
const cfg = JSON.parse(readFileSync(new URL('config.json', base), 'utf8'));
const dir = new URL('SA-04/alahsa/', base);
const LY = JSON.parse(readFileSync(new URL('map-layer.json', dir), 'utf8'));
const segsJs = readFileSync(new URL('../../data/segments.js', import.meta.url), 'utf8');
const SEGS = JSON.parse(segsJs.slice(segsJs.indexOf('{'), segsJs.lastIndexOf('}') + 1));
const load = (kind) => readdirSync(dir).filter((f) => f.startsWith(`${kind}-`) && f !== 'pavement-index.json')
  .flatMap((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')).assets);

test('zoom: cities, then neighbourhoods, then streets, then points of interest', () => {
  assert.deepEqual(C.visibleAt(10), { cities: true, hoods: false, streets: false, pois: false, poiNames: false, sidewalks: false });
  assert.equal(C.visibleAt(12).hoods, true);
  assert.equal(C.visibleAt(13).streets, false);
  assert.equal(C.visibleAt(14).streets, true);
  assert.equal(C.visibleAt(14).pois, false);
  assert.deepEqual(C.visibleAt(15), { cities: false, hoods: true, streets: true, pois: true, poiNames: false, sidewalks: true });
  assert.equal(C.visibleAt(17).poiNames, true);
});

test('colour classes: no real data is always the neutral «لا تتوفر بيانات بعد»', () => {
  for (const mode of Object.keys(C.MODES)) {
    assert.equal(C.classFor(mode, { importance: null, priority: null, flags: [] }), C.NONE, mode);
    const leg = C.legend(mode);
    assert.equal(leg.at(-1), C.NONE);
    assert.equal(leg.at(-1).ar, 'لا تتوفر بيانات بعد');
    assert.equal(new Set(leg.map((c) => c.color)).size, leg.length, `${mode}: distinct colours`);
  }
  assert.equal(C.classFor('priority', { priority: 'p1' }).key, 'p1');
  assert.equal(C.classFor('priority', { priority: 'p9' }), C.NONE);
  assert.equal(C.classFor('importance', { importance: 29 }).key, 'i1');
  assert.equal(C.classFor('importance', { importance: 30 }).key, 'i2');
  assert.equal(C.classFor('importance', { importance: 100 }).key, 'i5');
  assert.equal(C.classFor('flags', { flags: ['growth'] }).key, 'growth');
  assert.equal(C.classFor('flags', { flags: ['unknown'] }), C.NONE);
});

test('hit-testing in pixels', () => {
  const lines = [['a', [[0, 0], [100, 0]]], ['b', [[0, 20], [100, 20]]]];
  assert.equal(C.nearestLine([50, 4], lines, 10).key, 'a');
  assert.equal(C.nearestLine([50, 16], lines, 10).key, 'b');
  assert.equal(C.nearestLine([50, 10], lines, 10).key, 'a', 'a tie goes to the first key');
  assert.equal(C.nearestLine([50, 50], lines, 10), null);
  assert.equal(C.nearestLine([130, 0], lines, 10), null, 'past the end of the line');
  assert.equal(C.nearestPoint([3, 4], [['p', [0, 0]], ['q', [40, 40]]], 14).key, 'p');
  assert.equal(C.nearestPoint([25, 25], [['p', [0, 0]], ['q', [40, 40]]], 14), null);
  assert.ok(C.weightFor(0, 13) > C.weightFor(4, 13), 'motorways draw wider than tertiary roads');
  assert.ok(C.weightFor(2, 16) > C.weightFor(2, 13) && C.weightFor(2, 10) < C.weightFor(2, 13));
  assert.ok(C.weightFor(3, 14, 90) > C.weightFor(3, 14, 20), 'more important roads draw wider');
  assert.ok(C.inRings(0.5, 0.5, [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]) && !C.inRings(1.5, 0.5, [[[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]]]));
});

test('default colour-by is importance; the ramp gets darker step by step', () => {
  assert.equal(C.DEFAULT_MODE, 'importance');
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  for (let i = 1; i < C.RAMP.length; i++) assert.ok(lum(C.RAMP[i]) < lum(C.RAMP[i - 1]), C.RAMP[i]);
  assert.deepEqual(C.MODES.importance.classes.map((c) => c.color), C.RAMP);
});

test('neighbourhood classes: zero is its own class, no data is never a guess', () => {
  assert.equal(C.hoodClass(0).key, 'h0');
  assert.equal(C.hoodClass(9).key, 'h1');
  assert.equal(C.hoodClass(10).key, 'h2');
  assert.equal(C.hoodClass(99).key, 'h4');
  assert.equal(C.hoodClass(228).key, 'h5');
  assert.equal(C.hoodClass(null), C.NONE);
  assert.equal(C.hoodClass(undefined), C.NONE);
});

test('names: class and place, never «بلا اسم»; unnamed items grouped under their place', () => {
  const labels = { tertiary: 'طريق محلي رئيسي' };
  assert.equal(C.segmentName(null, 'tertiary', 'حي النعاثل', labels), 'طريق محلي رئيسي · حي النعاثل');
  assert.equal(C.segmentName('شارع الظهران', 'tertiary', 'حي النعاثل', labels), 'شارع الظهران');
  assert.equal(C.segmentName(null, 'x', null, labels), 'طريق · الأحساء');
  const g = C.groupByPlace([{ name: 'أ', place: 'حي ب' }, { name: null, place: 'حي ب' }, { name: null, place: 'حي ب' }, { name: null, place: null }]);
  assert.equal(g.named.length, 1);
  assert.deepEqual(g.groups.map((x) => [x.place, x.list.length]), [['حي ب', 2], ['الأحساء', 1]]);
});

test('report circles: municipality classes, size grows with the count, readable text', () => {
  assert.equal(C.muniClass(3059).key, 'm5');
  assert.equal(C.muniClass(275).key, 'm2');
  assert.equal(C.muniClass(0).key, 'h0');
  assert.equal(C.muniClass(null), C.NONE);
  assert.ok(C.circleSize(200) > C.circleSize(10) && C.circleSize(10) > C.circleSize(0));
  assert.ok(C.circleSize(3000, 'muni') > C.circleSize(300, 'muni') && C.circleSize(1e6, 'muni') <= 78);
  assert.equal(C.inkOn(C.RAMP[0]), '#1B1410');
  assert.equal(C.inkOn(C.RAMP[4]), '#FFFFFF');
  assert.ok(C.MUNI_CLASSES.every((c) => C.RAMP.includes(c.color)));
});

test('label collision keeps the more important label', () => {
  const show = C.cullLabels([{ key: 'street', prio: 3, box: [0, 0, 50, 10] }, { key: 'city', prio: 10, box: [20, 0, 80, 12] }, { key: 'far', prio: 1, box: [200, 200, 240, 210] }]);
  assert.deepEqual([...show].sort(), ['city', 'far']);
});

test('map layer: one row per platform segment, importance and class equal the twin engine', () => {
  assert.equal(LY.schema, 'rased.twin-map/1');
  assert.equal(LY.segments.length, SEGS.rows.length);
  assert.equal(LY.segments.length, 5383);
  for (const s of LY.segments) assert.ok(s[3] === -1 || typeof LY.places[s[3]] === 'string', 'place index');
  assert.ok(!LY.places.some((p) => /بلا اسم|بدون اسم/.test(p)));
  assert.ok(LY.places.some((p) => p.startsWith('حي ')) && LY.places.some((p) => p.startsWith('بلدة ')));
  const pav = load('pavement');
  assert.equal(pav.length, LY.segments.length);
  for (const a of pav) {
    const [imp, name, clsIdx] = LY.segments[a.i];
    assert.equal(imp, E.importance(a, cfg).score, a.id);
    assert.equal(LY.cls[clsIdx], a.cls, a.id);
    if (a.name) assert.equal(name, a.name, a.id);
  }
  assert.equal(LY.radius_m, cfg.importance.radius_m);
  const sw = load('sidewalk');
  assert.equal(LY.sidewalks.length, sw.length);
  assert.equal(LY.sidewalks.length, 144);
  const swImp = new Map(LY.sidewalks.map(([id, imp]) => [id, imp]));
  for (const a of sw) assert.equal(swImp.get(a.id), E.importance(a, cfg).score, a.id);
});

test('map layer: each POI\'s «raises» list matches the POI counts the importance score used', () => {
  const pav = load('pavement'), sw = load('sidewalk');
  const kinds = Object.keys(C.POI_AR);
  const seg = pav.map(() => Object.fromEntries(kinds.map((k) => [k, 0])));
  const side = new Map(sw.map((a) => [a.id, Object.fromEntries(kinds.map((k) => [k, 0]))]));
  for (const [k, , la, lo, osm, segs, sws] of LY.pois) {
    assert.ok(kinds.includes(k) && Number.isFinite(la) && Number.isFinite(lo) && /^[nwr]\d+$/.test(osm), osm);
    for (const i of segs) seg[i][k]++;
    for (const id of sws) side.get(id)[k]++;
  }
  for (const a of pav) for (const k of kinds) assert.equal(seg[a.i][k], a.poi[k] || 0, `${a.id} ${k}`);
  for (const a of sw) for (const k of kinds) assert.equal(side.get(a.id)[k], a.poi[k] || 0, `${a.id} ${k}`);
});

test('map layer: real data only, credited, small', () => {
  const raw = readFileSync(new URL('map-layer.json', dir), 'utf8');
  assert.ok(raw.length < 260_000, `${raw.length} B`);
  assert.match(JSON.stringify(LY.attribution ?? LY.source ?? ''), /OpenStreetMap/);
  assert.match(JSON.stringify(LY.attribution ?? LY.source ?? ''), /ODbL/);
  for (const k of ['priority', 'condition', 'pci', 'flags', 'reports']) assert.ok(!(k in LY), `no ${k} in the static layer`);
  for (const [name, la, lo] of LY.hoods) assert.ok(name && Number.isFinite(la) && Number.isFinite(lo));
  for (const [name, la, lo, ang, clsIdx, i] of LY.streets) {
    assert.ok(name && Number.isFinite(la) && Number.isFinite(lo) && Math.abs(ang) <= 90, name);
    assert.ok(clsIdx <= 3 && LY.segments[i], name);
  }
  assert.ok(index.version);
});
