// The simplified page: five pages (نظرة عامة، خريطة المخاطر، راصد الحفر، لماذا تتكرر؟، عن المنظومة). The deleted
// sections are gone (markup, VIEWS, code, tour, links, data files), their old URLs go where their content lives,
// the home screen states real numbers only, each number in one place, and no overclaims remain.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { baselineHtml, govCards, GUIDE, MESSAGE, qualityRows, risingRows, SOURCES, TRACK } from '../js/real-page.js';

const ES = new URL('../../', import.meta.url);
// Line endings as the browser parses them and as the site serves the file (LF), whatever git's checkout wrote locally.
const html = readFileSync(new URL('index.html', ES), 'utf8').replaceAll(String.fromCharCode(13), '');
const navLink = readFileSync(new URL('rased/nav-link.js', ES), 'utf8');
const realPage = readFileSync(new URL('rased/js/real-page.js', ES), 'utf8');
const summary = readFileSync(new URL('summary.html', ES), 'utf8');
const s = readFileSync(new URL('data/model_output.js', ES), 'utf8');
const MODEL = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1));
const GONE = ['contractors', 'materials', 'recs', 'alerts', 'model'];

test('deleted sections are gone from the page and its code', () => {
  const views = html.match(/const VIEWS=(\[.*?\]);/)[1];
  assert.deepEqual(JSON.parse(views.replace(/'/g, '"')).map((v) => v[0]), ['overview', 'map', 'causes', 'about']);
  for (const g of GONE) {
    assert.ok(!html.includes(`id="v-${g}"`), `section ${g}`);
    assert.ok(!html.includes(`href="#${g}"`), `link to ${g}`);
    assert.ok(!new RegExp(`^\\s*${g}:'<path`, 'm').test(html), `icon ${g}`);
  }
  for (const x of ['function contractors(', 'function recs(', 'function materialsView(', 'function curves(', 'function alerts(', 'function modelView(', 'function badge(', 'id="badge"', "$('#upFile')", "$('#volT')", 'ecoCalc', 'const KC=']) assert.ok(!html.includes(x), x);
  assert.match(html, /overview\(\); map\(\); causes\(\); roadsExtras\(\); fourTypes\(\); nav\(\);/);
});

test('order: overview, risk map, Rased, «لماذا تتكرر؟», about (nav and tour)', () => {
  assert.match(navLink, /insertBefore\(a, mapLink\.nextSibling\)/);
  assert.match(navLink, /v\[0\] === 'causes'\) v\[1\] = NAME/);
  assert.match(navLink, /var NAME = 'لماذا تتكرر؟'/);
  const tour = [...html.match(/const TOUR=\[\n([\s\S]*?)\n\];/)[1].matchAll(/^ \['([a-z]+)',/gm)].map((m) => m[1]);
  assert.deepEqual(tour, ['overview', 'map', 'rased', 'causes', 'about', 'about']);
});

test('old URLs go where their content lives now', () => {
  assert.match(navLink, /'#contractors': '#overview', '#materials': '#overview', '#recs': '#overview', '#alerts': '#map', '#model': '#about'/);
  assert.match(navLink, /history\.replaceState\(null, '', to\)/);
});

test('the track message: hero, about, tour, summary, meta description', () => {
  const desc = html.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.equal(desc, `${MESSAGE}.`);
  // one identical tagline everywhere (owner, 2026-12-04)
  assert.equal(MESSAGE, 'صاهود: أولويات صيانة الطرق مبنية على البيانات — من البلاغ إلى الإصلاح الصحيح بخطوات أقل');
  // the hero holds the same words; a no-break space keeps «—» off the start of a line (owner, 2026-12-05, B7)
  assert.ok(html.includes(`<b>صاهود</b>: ${MESSAGE.slice('صاهود: '.length).replace(' — ', '&nbsp;— ')}</p>`), 'hero');
  assert.ok(html.includes('<h2>صاهود: أولويات صيانة الطرق مبنية على البيانات</h2>') && html.includes('<p>من البلاغ إلى الإصلاح الصحيح بخطوات أقل: يرتّب صاهود'), 'about');
  assert.ok(html.includes(`['overview','#hero','الفكرة','${MESSAGE}.']`), 'tour');
  assert.ok(summary.includes(MESSAGE), 'summary.html');
  assert.ok(summary.includes('<h1>صاهود: أولويات صيانة الطرق مبنية على البيانات</h1>'), 'summary title');
  for (const t of [html, summary]) assert.ok(!t.includes('أسرع وأذكى') && !t.includes('مبنية على الدليل'), 'no older tagline');
});

test('no overclaims in the page, the tour or the summary', () => {
  for (const t of [html, summary]) {
    for (const x of ['التنبؤ بأعطال الطرق مقطعاً مقطعاً', 'احتمالية العطل، مدته المتوقعة', 'هل السبب المناخ، جودة المواد، أم أداء المقاول؟', 'الصيانة التنبؤية', 'خريطة مخاطر تنبؤية', 'تنبيهات أسبوعية', 'منع ما سيتعطل', '925,838,717', '925.8']) assert.ok(!t.includes(x), x);
  }
});

test('home: three cards titled by the track, each a real number; a three-step guide to existing pages', () => {
  const cards = govCards(MODEL.open_data);
  assert.deepEqual(cards.map((c) => c.title), ['توجيه الموارد بالبيانات', 'تصنيف آلي، وتوجيه بقرار بشري', 'قرار مبني على الدليل']);
  assert.equal(cards[0].n, '120,947'); assert.match(cards[0].unit, /30,748/);
  assert.equal(cards[1].n, '1'); assert.doesNotMatch(cards[1].t, /دون زيارة فرز|يصنّف راصد نوع الضرر/); assert.match(cards[1].t, /يحدّد المفتّش نوع الضرر/);
  assert.deepEqual(cards.map((c) => c.tag), ['real', 'analysis', 'analysis'], 'one claim tag per card');
  for (const c of cards) assert.doesNotMatch(c.t + c.unit, /(يوفّر|توفير|أسرع بـ)\s*\d|\d+\s*(ساعة|ساعات|دقيقة|يوم)\s*(أقل|أسرع)/, 'no time-saved claim');
  assert.equal(cards[2].n, '1,637');
  assert.match(cards[2].t, /تصريح الحفر/);
  assert.deepEqual(GUIDE.map((g) => g[2]), ['#map', '#rased', '#rased']);
  assert.ok(!/ارتباط لا سببية/.test(cards.map((c) => c.t + c.unit).join(' ')), 'no technical wording on the home cards');
});

test('each number in one place: home figures are not repeated on the other pages', () => {
  const causes = html.slice(html.indexOf('id="v-causes"'), html.indexOf('<!-- ============ ABOUT'));
  const about = html.slice(html.indexOf('id="v-about"'));
  for (const n of ['120,947', '30,748']) { assert.ok(!causes.includes(n), `causes ${n}`); }
  assert.ok(!html.slice(html.indexOf('<!-- ============ ROOT CAUSES')).includes('1,637 بلاغاً'), 'the 1,637 recommendation is only on the home card');
  assert.match(realPage, /drop\(ex\.querySelector\('\.am-pick'\)\)/);
  assert.match(realPage, /drop\(\$\('#probSec'\)\)/, 'the about budget/figures block is removed at load');
  assert.ok(about.includes('925,838,717') === false || /drop\(\$\('#probSec'\)\)/.test(realPage));
  // the match rate is stated once (data quality), not on the map
  const tm = readFileSync(new URL('rased/js/twin-map.js', ES), 'utf8');
  assert.doesNotMatch(tm, /طابقنا \$\{fmt\(HL\.match\.hoods_matched\)\}/);
});

test('rising neighbourhoods are in the risk map panel; data quality and sources are on «عن المنظومة»', () => {
  const r = risingRows(MODEL.open_data);
  assert.equal(r.length, MODEL.open_data.hoods_rising.length);
  for (const x of r) assert.equal(x.up, x.last - x.mean);
  assert.match(realPage, /id="shRising"/);
  const q = qualityRows(MODEL.open_data);
  const m = MODEL.open_data.hood_match;
  assert.match(q.match[0][1], new RegExp(`^${m.hoods_matched} من ${m.hoods_940} حيًا`));
  assert.match(q.match[1][1], /^49% /);
  assert.match(q.match[3][1], /الربع الثالث 2026/);
  assert.equal(q.missing.length, 5);
  for (const row of q.missing) assert.ok(row[1].length > 8, `authority named for ${row[0]}`);
  assert.ok(SOURCES.length >= 6);
});

test('deleted data files and templates; the reports template stays, header only', () => {
  for (const f of ['data/contractors.csv', 'data/templates/contractors.csv', 'data/templates/materials.csv']) assert.ok(!existsSync(new URL(f, ES)), f);
  const tpl = readFileSync(new URL('data/templates/reports.csv', ES), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  assert.equal(tpl.length, 1, 'header only');
});

test('hero previews are real files in the site', () => {
  assert.ok(existsSync(new URL('rased/img/home-map.jpg', ES)));
  // licence fix (owner, 2026-12-09, D3): the hologram was rendered from the removed depth model
  assert.ok(!existsSync(new URL('rased/img/home-holo.jpg', ES)), 'home-holo.jpg removed');
});

test('«عن المنظومة» maps SAHOOD to the four track categories, with no time-saved numbers', () => {
  assert.deepEqual(TRACK.map((r) => r[0]), ['أتمتة الإجراءات', 'التصنيف والتوجيه الآلي للطلبات', 'النماذج التنبؤية لتوزيع الموارد', 'دعم القرار المبني على البيانات']);
  for (const r of TRACK) assert.doesNotMatch(r.join(' '), /(يوفّر|توفير)\s|\d+\s*(ساعة|يوم|دقيقة)\s*(أقل|أسرع)/);
  assert.match(realPage, /id="shTrack"|mk\('shTrack'/);
});

test('closure-time baseline: from the original files, reliable quarters only, shown once with its source', () => {
  const ct = JSON.parse(readFileSync(new URL('data/real/closure-time-940.json', ES), 'utf8'));
  const b = ct.baseline;
  assert.deepEqual(b.quarters, ['2025-q4', '2026-q1', '2026-q2']);
  assert.deepEqual(b.excluded_quarters, { '2025-q1': 'swap', '2025-q2': 'swap', '2025-q3': 'swap', '2026-q3': 'incomplete' });
  for (const q of b.quarters) {
    const f = ct.files[q];
    assert.equal(f.closure_before_creation_fixed_by_swap, 0, q);
    assert.ok(!f.excluded.closure_before_creation && !f.excluded.closure_unparsable, q);
    assert.ok(Object.values(f.creation_in_quarter_share).some((x) => x >= 0.99), `${q}: format detected`);
  }
  for (const q of ['2025-q1', '2025-q2', '2025-q3']) assert.equal(ct.files[q].closure_before_creation_fixed_by_swap, ct.files[q].excluded.closure_before_creation, `${q}: every impossible closure is a day/month swap`);
  assert.ok(b.median <= b.p75 && b.p75 <= b.p90 && b.n > 10000);
  const html = baselineHtml(ct);
  assert.match(html, new RegExp(`زمن إغلاق بلاغ الطرق اليوم: الوسيط ${Math.round(b.median)} `));
  assert.match(html, /المنصة الوطنية للبيانات المفتوحة/);
  assert.match(html, /1,527 تاريخ إغلاق قبل تاريخ الإنشاء/);
  assert.match(html, /لا أرقام لوقت موفَّر/);
  assert.doesNotMatch(html, /(يوفّر|توفير|أسرع بـ)\s*\d/);
  assert.match(realPage, /mk\('shBaseline'/);
  assert.ok(!html.includes('undefined') && !html.includes('NaN'));
});

// Critical-claim fix (owner, 2026-12-04, report v3 and SAHOOD_Report_short.pdf): the about page and the home guide say
// that repair verification is the next phase, that damage inside an earlier patch is flagged for review (no automatic
// contractor attribution), and that the 3D-scan depth is a trial behind the quality gate.
test('claims match report v3: repair verification next phase, no automatic contractor attribution, scan depth a trial', async () => {
  const { PITCH_AR } = await import('../js/real-page.js');
  assert.equal(GUIDE[2][1], 'اعتماد الحالة؛ التحقق من الإصلاح في المرحلة القادمة.');
  // short forms (owner, 2026-12-04, about-page word budget)
  // status label «تجريبي» → «نسخة أولى» (owner, 2026-12-05)
  assert.match(PITCH_AR, /ويقيس العمق بمسح ثلاثي الأبعاد \(نسخة أولى\)، مع سجل تدقيق لخطوات راصد\.$/);
  assert.ok(html.includes('ويقيس العمق بمسح ثلاثي الأبعاد (نسخة أولى)، مع سجل تدقيق لخطوات راصد.</p>'), 'the static pitch says the same');
  assert.ok(html.includes('<b>التحقق من الإصلاح (المرحلة القادمة)</b>'));
  const SHORT = 'ضرر داخل ترقيع سابق يُعلَّم للمراجعة، ولا يحدد النظام مسؤولية المقاول تلقائيًا.';
  assert.ok(html.includes(`<b>${SHORT}</b>`), 'comparison row');
  assert.ok(html.includes(`<td>${SHORT}</td>`), 'goals table');
  assert.ok(!html.includes('ويظل الإسناد') && !html.includes('بشرط اجتياز بوابة الجودة'));
  const all = html + realPage;
  for (const old of ['إغلاق الإصلاح بقياسه', 'يُنسب للمقاول', 'فيُحاسَب المقاول بنتيجة عمله', 'يُوثَّق بصورة قبل وبعد في راصد، ويعتمده المهندس', 'ويقيس العمق بمسح ثلاثي الأبعاد، مع سجل تدقيق لكل خطوة']) {
    assert.ok(!all.includes(old), old);
  }
});

test('«الإسناد والتراخيص» on «عن»: OSM with ODbL, the 940 source under B-04\'s conditions, the notice-bearing libraries (licence fix, owner 2026-12-09; B-04 2026-12-14)', async () => {
  const { CREDITS } = await import('../js/real-page.js');
  const all = [...CREDITS.data, ...CREDITS.code].join(' ');
  assert.match(realPage, /<details class="sh-more" id="shCredits"><summary>الإسناد والتراخيص<\/summary>/, 'folded (word budget)');
  assert.match(all, /مساهمو OpenStreetMap/); assert.match(all, /ODbL 1\.0/);
  const od = CREDITS.data.find((t) => t.startsWith('بلاغات 940'));
  // B-04 resolved with conditions (owner, 2026-12-14): Balady/MOMRAH credited, «المشاع الإبداعي» with its variant stated as
  // unknown (never a guessed CC-BY), the licence notice linked and shipped, and no implied official endorsement.
  assert.ok(od && /أمانة الأحساء/.test(od) && /منصة بلدي \(وزارة البلديات والإسكان\)/.test(od), od);
  assert.match(od, /رخصة المشاع الإبداعي \(لم يُحدَّد نوعها\)/);
  assert.doesNotMatch(od, /CC[ -]?BY|ODbL/, 'no variant is invented');
  assert.match(od, /لا يعني ذلك اعتمادًا رسميًا/);
  assert.match(od, /href="data\/real\/LICENSE-open-data\.txt"/);
  const notice = readFileSync(new URL('data/real/LICENSE-open-data.txt', ES), 'utf8');
  for (const x of ['licensed under the', 'Creative Commons License', 'مرخصة بموجب رخصة المشاع الإبداعي', 'does not name the Creative Commons variant', 'NO ENDORSEMENT']) assert.ok(notice.includes(x), x);
  for (const x of ['ERA5-Land', 'Contains modified Copernicus Climate Change Service information']) assert.ok(all.includes(x), x);
  for (const x of ['Copernicus DEM', 'WorldDEM™-90', 'CHIRPS v3', 'Open-Meteo', 'VPP v5', 'CPRID v4', 'RF-DETR', 'Transformers.js', 'YuNet', 'PP-OCRv3', 'three.js', 'onnxruntime-web', 'Leaflet', 'OFL-1.1', 'ThirdPartyNotices.txt']) assert.ok(all.includes(x), x);
  assert.doesNotMatch(all, /Depth Anything|Esri|RSRD|PothRGBD/);
  assert.ok(existsSync(new URL('rased/vendor/ort/ThirdPartyNotices.txt', ES)));
});

test('C-05 / C-06 (owner, 2026-12-15): the ODbL 1.0 notice for the published OSM-derived files, and the Copernicus DEM credit beside the road register', async () => {
  const { CREDITS } = await import('../js/real-page.js');
  const osm = CREDITS.data.find((t) => t.startsWith('خريطة الأساس'));
  assert.match(osm, /segments\.js وmap-layer\.json وhoods-940\.json/);
  assert.match(osm, /href="data\/LICENSE-ODbL\.txt"/);
  const notice = readFileSync(new URL('data/LICENSE-ODbL.txt', ES), 'utf8');
  for (const x of ['Open Database\nLicense (ODbL) 1.0', 'https://opendatacommons.org/licenses/odbl/1-0/', '© OpenStreetMap contributors', 'data/segments.js',
    'rased/twin/v1/SA-04/alahsa/map-layer.json', 'rased/twin/v1/SA-04/alahsa/hoods-940.json', 'WorldDEM-90 © DLR e.V. 2010-2014']) assert.ok(notice.includes(x), x);
  for (const f of ['data/segments.js', 'rased/twin/v1/SA-04/alahsa/map-layer.json', 'rased/twin/v1/SA-04/alahsa/hoods-940.json']) assert.ok(existsSync(new URL(f, ES)), f);
  const twin = readFileSync(new URL('../js/twin.js', import.meta.url), 'utf8');
  assert.match(twin, /الارتفاعات: Copernicus DEM GLO-90، © DLR e\.V\. 2010-2014 و© Airbus Defence and Space GmbH 2014-2018/);
  const all = CREDITS.data.join(' ');
  for (const x of ['Contains modified Copernicus Climate Change Service information [2026]', 'Copernicus WorldDEM™-90 © DLR e.V. 2010-2014']) assert.ok(all.includes(x), x);
  const causes = JSON.parse(readFileSync(new URL('data/real/causes-940.json', ES), 'utf8'));
  assert.match(causes.climate.source_ar, /Contains modified Copernicus Climate Change Service information \[2026\]/, 'beside the heat test on «لماذا تتكرر؟»');
});
