// Hackathon IP rule: no third-party social-media photo anywhere in the site. The examples are the KFU VPP
// photos (CC BY 4.0); the CPRID frame (CC BY 4.0) stays for the demo-safe mode only. Credits are kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import * as demo from '../js/demo.js';

const ES = new URL('../../', import.meta.url);
const walk = (u, pre = '') => readdirSync(u).flatMap((n) => {
  if (['.git', 'node_modules', 'models', 'vendor'].includes(n)) return [];
  return statSync(new URL(n, u)).isDirectory() ? walk(new URL(`${n}/`, u), `${pre}${n}/`) : [`${pre}${n}`];
});

test('rased/demo holds only the VPP set, the CPRID frame and its recording', () => {
  const files = walk(new URL('rased/demo/', ES));
  const bad = files.filter((f) => !(/^vpp\/(vpp_\d\d\.jpg|thumbs\/vpp_\d\d\.jpg|manifest\.json)$/.test(f) || ['ATTRIBUTION.md', 'cprid-2.jpg', 'golden/cprid-2.json', 'golden/cprid-2.bin'].includes(f)));
  assert.deepEqual(bad, []);
  assert.equal(files.filter((f) => /^vpp\/vpp_\d\d\.jpg$/.test(f)).length, 15);
  assert.ok(!existsSync(new URL('rased/demo_local/manifest.json', ES)), 'no local social-media manifest');
});

test('no X post, hashtag credit or removed photo is referenced by the site', () => {
  const site = walk(ES).filter((f) => /\.(html|js|mjs|css|json|md|webmanifest)$/.test(f) && !f.startsWith('rased/tests/') && !f.startsWith('data/') && !f.startsWith('rased/twin/') && !f.startsWith('brand/'));
  for (const f of site) {
    const t = readFileSync(new URL(f, ES), 'utf8');
    assert.doesNotMatch(t, /x\.com\/|twitter\.com\/|الراصد_المعتمد|alahsekaer|granada_0\d|alahsa_x_0\d|golden-granada/i, f);
  }
  assert.ok(!('ALAHSA_DEMOS' in demo) && !('ALAHSA_CREDIT' in demo) && !('loadLocalDemos' in demo));
});

test('credits kept: VPP on every tile (accessible name) and in «المواصفات»; CPRID with DNIT provenance', () => {
  assert.match(demo.VPP_CREDIT.doi, /10\.17632\/bb7b8vtwry\.5/);
  assert.match(demo.DEMO_ATTRIBUTION.licence, /CC BY 4\.0/);
  assert.match(demo.DEMO_ATTRIBUTION.source, /DNIT/);
  const view = readFileSync(new URL('rased/view.html', ES), 'utf8');
  assert.match(view, /doi:10\.17632\/bb7b8vtwry\.5/);
  assert.match(view, /doi:10\.17632\/t576ydh9v8\.4[\s\S]*DNIT/);
  assert.equal(demo.demoSource({ kind: 'vpp' }).id, 'vpp_v5_cc_by_4.0');
  assert.match(demo.demoSource({ kind: 'cprid' }).ar, /DNIT/);
});
test("example caption is «نموذج أولي»; no visible VPP label on a tile; the licence line in both «المصادر» (owner, 2026-12-05)", async () => {
  assert.equal(demo.EXAMPLE_CAPTION_AR, "نموذج أولي");
  assert.ok(!("short" in demo.VPP_CREDIT), "no tile label text");
  assert.match(demo.VPP_CREDIT.aria, /VPP[\s\S]*CC BY 4\.0/);
  const app = readFileSync(new URL("rased/js/app.js", ES), "utf8");
  assert.doesNotMatch(app, /className = .credit./, "no credit link built under a tile");
  assert.match(app, /EXAMPLE_CAPTION_AR/);
  const view = readFileSync(new URL("rased/view.html", ES), "utf8");
  assert.match(view, /<li>صور الأمثلة في راصد من [^<]*AlElaiwi[\s\S]*?doi:10\.17632\/bb7b8vtwry\.5[\s\S]*?CC BY 4\.0/);
  const { VPP_SOURCE_HTML } = await import("../js/real-page.js");
  const plain = VPP_SOURCE_HTML.replace(/<[^>]+>/g, "");
  assert.equal(plain, "صور الأمثلة في راصد من مجموعة VPP (AlElaiwi وآخرون، جامعة الملك فيصل)، doi:10.17632/bb7b8vtwry.5، رخصة CC BY 4.0");
  assert.match(VPP_SOURCE_HTML, /href="https:\/\/doi\.org\/10\.17632\/bb7b8vtwry\.5"/);
});
