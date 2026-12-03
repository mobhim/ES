// Minimum privacy before a field day (audit F-21): local retention, a delete button that removes every key Rased writes,
// and the EXIF the photo carried is reported as removed. The stores and byte arrays here are test inputs only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as P from '../js/device-privacy.js';

const mem = (init = {}) => {
  const m = new Map(Object.entries(init).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};
const NOW = Date.parse('2026-12-01T09:00:00Z');
const daysAgo = (d) => new Date(NOW - d * 86400000).toISOString();

test('retention: a case older than the limit goes with everything linked to it; newer cases stay', () => {
  const s = mem({
    'rased.reports.v1': [{ id: 'old', created_at: daysAgo(120) }, { id: 'new', created_at: daysAgo(3) }],
    'rased.caserecords.v1': { old: { case_id: 'old', created_at: daysAgo(120) }, new: { case_id: 'new', created_at: daysAgo(3) } },
    'rased.audit.v1': { old: [{ at: daysAgo(120) }], new: [{ at: daysAgo(3) }] },
    'rased.cards.v1': { old: { t: NOW - 120 * 86400000, u: 'x' }, new: { t: NOW - 3 * 86400000, u: 'y' } },
    'rased.closeouts.v1': [{ report_id: 'old', created_at: daysAgo(100) }, { report_id: 'new', created_at: daysAgo(1) }],
  });
  assert.equal(P.purgeOld(s, NOW), 1);
  const j = (k) => JSON.parse(s.getItem(k));
  assert.deepEqual(j('rased.reports.v1').map((r) => r.id), ['new']);
  assert.deepEqual(Object.keys(j('rased.caserecords.v1')), ['new']);
  assert.deepEqual(Object.keys(j('rased.audit.v1')), ['new']);
  assert.deepEqual(Object.keys(j('rased.cards.v1')), ['new']);
  assert.deepEqual(j('rased.closeouts.v1').map((c) => c.report_id), ['new']);
  assert.equal(P.purgeOld(s, NOW), 0, 'idempotent');
  const fresh = mem();
  assert.equal(P.purgeOld(fresh, NOW), 0, 'empty device');
  assert.equal(fresh.m.size, 0, 'a fresh device gets no keys from the purge');
  const recent = mem({ 'rased.caserecords.v1': { a: { created_at: daysAgo(1) } } }), before = recent.getItem('rased.caserecords.v1');
  P.purgeOld(recent, NOW);
  assert.equal(recent.getItem('rased.caserecords.v1'), before, 'nothing deleted: the key is not rewritten');
});

test('delete button: removes every key Rased writes, local and session', () => {
  const s = mem(Object.fromEntries(P.DATA_KEYS.map((k) => [k, '1']))), ss = mem({ 'sahood.dispatch.v1': '{}', 'other.app': 'keep' });
  s.setItem('sahood.twin.basemap.v2', 'sat'); // a display preference, not personal data
  const out = P.deleteAll(s, ss);
  assert.equal(out.length, P.DATA_KEYS.length + 1);
  for (const k of P.DATA_KEYS) assert.equal(s.getItem(k), null, k);
  assert.equal(ss.getItem('sahood.dispatch.v1'), null);
  assert.equal(ss.getItem('other.app'), 'keep');
  assert.equal(s.getItem('sahood.twin.basemap.v2'), 'sat');
});

test('every storage key the page code writes is either deleted by the button or is a display preference', () => {
  const dir = new URL('../js/', import.meta.url), src = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n')
    + readFileSync(new URL('../nav-link.js', import.meta.url), 'utf8');
  const keys = new Set(src.match(/['"](?:rased|sahood)\.[A-Za-z0-9_.-]+['"]/g).map((x) => x.slice(1, -1)));
  const PREFS = new Set(['sahood.twin.basemap.v2']);
  for (const k of keys) if (!PREFS.has(k)) assert.ok(P.DATA_KEYS.includes(k) || P.SESSION_KEYS.includes(k), `${k} is not covered by «احذف بياناتي»`);
});

test('outbox: a queued copy goes when its report is deleted or purged, or after the retention limit (audit 2026-12-03)', () => {
  const s = mem({ 'rased.reports.v1': [{ id: 'kept', created_at: daysAgo(3) }] });
  const ids = P.savedReportIds(s);
  assert.deepEqual([...ids], ['kept']);
  const items = [
    { key: 'report:kept', kind: 'report', body: { id: 'kept', lat: 25.3, lon: 49.6 }, queued_at: daysAgo(3) },
    { key: 'report:deleted', kind: 'report', body: { id: 'deleted', lat: 25.3, lon: 49.6 }, queued_at: daysAgo(1) },
    { key: 'report:kept-old', kind: 'report', body: { id: 'kept' }, queued_at: daysAgo(P.RETENTION_DAYS + 1) },
    { key: 'closeout:x', kind: 'closeout', body: { report_id: 'kept' }, queued_at: daysAgo(2) },
    { key: 'report:undated', kind: 'report', body: { id: 'kept' } },
  ];
  assert.deepEqual(P.staleOutboxKeys(items, ids, NOW), ['report:deleted', 'report:kept-old', 'report:undated']);
  // after «احذف بياناتي» nothing is saved, so every queued copy goes
  P.deleteAll(s, mem());
  assert.deepEqual(P.staleOutboxKeys(items, P.savedReportIds(s), NOW), items.map((i) => i.key));
  assert.deepEqual(P.staleOutboxKeys([], new Set(), NOW), []);
});

test('delete button and start-up also empty the outbox and drop the in-memory code; flush never sends a deleted case', () => {
  const app = readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const ob = readFileSync(new URL('../js/outbox.js', import.meta.url), 'utf8');
  const del = app.slice(app.indexOf("$('#deleteMyData')"), app.indexOf("$('#deleteMyDataMsg')"));
  assert.match(del, /deleteAll\(localStorage, sessionStorage\)/);
  assert.match(del, /agentApi\.clearCode\(\)/, 'the code held in memory is dropped');
  assert.match(del, /ob\.forget\(\)/, 'the outbox is emptied');
  const mount = app.slice(app.indexOf('function mountPrivacy'), app.indexOf("$('#deleteMyData')"));
  assert.match(mount, /purgeOld\(localStorage\)[\s\S]*ob\.prune\(\)/, 'the retention purge reaches the outbox');
  const flush = ob.slice(ob.indexOf('export async function flush'));
  assert.ok(flush.indexOf('await prune()') > -1 && flush.indexOf('await prune()') < flush.indexOf('SEND['), 'flush prunes before sending');
});

test('EXIF: a JPEG with an Exif segment and a GPS pointer is reported; other files are not', () => {
  // smallest JPEG head with APP1 Exif, little-endian TIFF, IFD0 with one entry: tag 0x8825 (GPS IFD pointer)
  const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x25, 0x88, 4, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 0, 0];
  const app1 = [0xff, 0xe1, 0, exif.length + 2, ...exif];
  const withGps = new Uint8Array([0xff, 0xd8, ...app1, 0xff, 0xda, 0, 2]);
  assert.deepEqual(P.exifInfo(withGps), { exif: true, gps: true });
  const noGps = withGps.slice(); noGps[2 + 4 + 16] = 0x0f; noGps[2 + 4 + 17] = 0x01; // tag 0x010f (camera make) instead
  assert.deepEqual(P.exifInfo(noGps), { exif: true, gps: false });
  assert.deepEqual(P.exifInfo(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2])), { exif: false, gps: false });
  assert.deepEqual(P.exifInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), { exif: false, gps: false });
});

test('notice: what is collected, where it stays, EXIF, retention, the delete button, written consent', () => {
  const h = P.noticeHtml();
  for (const re of [/ما يُجمع/, /في متصفح هذا الجهاز فقط/, /EXIF/, new RegExp(`${P.RETENTION_DAYS} يومًا`), /إعداد سياسة/, /موافقة مكتوبة/, /id="deleteMyData"/]) assert.match(h, re);
  assert.doesNotMatch(h, /تُطمس الوجوه ولوحات السيارات قبل أن تغادر الصورة الجهاز\./);
});
