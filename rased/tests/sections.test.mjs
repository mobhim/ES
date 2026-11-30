// The simplified page: the sections without real data are deleted (markup, VIEWS, code, tour, links,
// data files and templates), the order is overview → risk map → Rased → the rest → about, the old URLs
// go home, and the home screen states real numbers only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { proofCards } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
const html = readFileSync(new URL('index.html', ES), 'utf8');
const navLink = readFileSync(new URL('rased/nav-link.js', ES), 'utf8');
const GONE = ['contractors', 'materials', 'recs'];

test('deleted sections are gone from the page and its code', () => {
  const views = html.match(/const VIEWS=(\[.*?\]);/)[1];
  assert.deepEqual(JSON.parse(views.replace(/'/g, '"')).map((v) => v[0]), ['overview', 'map', 'alerts', 'causes', 'model', 'about']);
  for (const g of GONE) {
    assert.ok(!html.includes(`id="v-${g}"`), `section ${g}`);
    assert.ok(!html.includes(`href="#${g}"`), `link to ${g}`);
    assert.ok(!new RegExp(`^\\s*${g}:'<path`, 'm').test(html), `icon ${g}`);
  }
  for (const s of ['function contractors(', 'function recs(', 'function materialsView(', 'function curves(', 'ecoCalc', "$('#kCsv')", "$('#bud')", 'const KC=']) assert.ok(!html.includes(s), s);
  assert.match(html, /overview\(\); map\(\); alerts\(\); causes\(\); modelView\(\); roadsExtras\(\); fourTypes\(\); nav\(\);/);
});

test('order: overview, risk map, Rased, then the rest, about last (nav and tour)', () => {
  assert.match(navLink, /a\[data-v="map"\]/);
  assert.match(navLink, /insertBefore\(a, mapLink\.nextSibling\)/);
  const tour = [...html.match(/const TOUR=\[\n([\s\S]*?)\n\];/)[1].matchAll(/^ \['([a-z]+)',/gm)].map((m) => m[1]);
  assert.deepEqual(tour, ['overview', 'map', 'rased', 'alerts', 'causes', 'model', 'model', 'about']);
});

test('old URLs of the deleted sections go to the home screen', () => {
  assert.match(navLink, /var GONE = \['#contractors', '#materials', '#recs'\];/);
  assert.match(navLink, /history\.replaceState\(null, '', '#overview'\)/);
});

test('deleted data files and templates; the reports template has no example row', () => {
  for (const f of ['data/contractors.csv', 'data/templates/contractors.csv', 'data/templates/materials.csv']) assert.ok(!existsSync(new URL(f, ES)), f);
  const tpl = readFileSync(new URL('data/templates/reports.csv', ES), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  assert.equal(tpl.length, 1, 'header only');
  assert.match(tpl[0], /^report_id,date,street_name,district,latitude,longitude/);
});

test('home: three proof cards, each a real number with a source', () => {
  const s = readFileSync(new URL('data/model_output.js', ES), 'utf8');
  const MODEL = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
  const cards = proofCards(MODEL.open_data);
  assert.equal(cards.length, 3);
  assert.equal(cards[0].n, '120,947');
  assert.match(cards[0].t, /30,748/);
  assert.equal(cards[1].n, '3.2×');
  assert.match(cards[1].t, /245/);
  assert.match(cards[1].t, /76/);
  assert.equal(cards[2].n, '1');
  assert.match(cards[2].t, /Azure/);
  for (const c of cards) assert.ok(c.src && c.src.length > 10, 'source named');
});
