// Self-hosted libraries: every file in vendor/leaflet/ matches SHA256SUMS, index.html loads Leaflet
// from there with the right Subresource Integrity, and the Content-Security-Policy allows no CDN for
// scripts or styles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';

const ES = new URL('../../', import.meta.url);
const V = new URL('vendor/leaflet/1.9.4/', ES);
const html = readFileSync(new URL('index.html', ES), 'utf8');
const sha = (u, alg = 'sha256', enc = 'hex') => createHash(alg).update(readFileSync(u)).digest(enc);

test('vendor/leaflet: every file matches SHA256SUMS; licence kept', () => {
  const lines = readFileSync(new URL('SHA256SUMS', V), 'utf8').trim().split('\n');
  const listed = new Map(lines.map((l) => { const [h, f] = l.split(/\s+/); return [f, h]; }));
  for (const [f, h] of listed) assert.equal(sha(new URL(f, V)), h, f);
  const walk = (u, pre = '') => readdirSync(u).flatMap((n) => (statSync(new URL(n, u)).isDirectory() ? walk(new URL(`${n}/`, u), `${pre}${n}/`) : [`${pre}${n}`]));
  const onDisk = walk(V).filter((f) => !['SHA256SUMS', 'README.md'].includes(f)).sort();
  assert.deepEqual(onDisk, [...listed.keys()].sort(), 'nothing unlisted, nothing missing');
  assert.match(readFileSync(new URL('LICENSE', V), 'utf8'), /BSD 2-Clause License[\s\S]*Volodymyr Agafonkin/);
  assert.match(readFileSync(new URL('leaflet.js', V), 'utf8').slice(0, 120), /Leaflet 1\.9\.4/);
  // stored byte for byte: git's line-ending conversion would break the SRI hashes on the live site
  assert.match(readFileSync(new URL('.gitattributes', ES), 'utf8'), /^vendor\/\*\* -text$/m);
});

test('index.html loads Leaflet locally with matching SRI', () => {
  const js = html.match(/<script src="(vendor\/leaflet\/1\.9\.4\/leaflet\.js)" integrity="(sha256-[^"]+)"><\/script>/);
  const css = html.match(/<link rel="stylesheet" href="(vendor\/leaflet\/1\.9\.4\/leaflet\.css)" integrity="(sha256-[^"]+)">/);
  assert.ok(js && css, 'local tags with integrity');
  assert.equal(js[2], `sha256-${sha(new URL(js[1], ES), 'sha256', 'base64')}`);
  assert.equal(css[2], `sha256-${sha(new URL(css[1], ES), 'sha256', 'base64')}`);
  // Leaflet's own published hashes for 1.9.4 (the npm build the page used from unpkg)
  assert.equal(js[2], 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=');
  assert.equal(css[2], 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=');
});

test('CSP: no CDN for scripts or styles; no page loads code from unpkg or another CDN', () => {
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const dir = (n) => (csp.split(';').map((s) => s.trim()).find((s) => s.startsWith(`${n} `)) || '');
  assert.doesNotMatch(dir('script-src'), /https?:/, 'script-src: self and hashes only');
  assert.doesNotMatch(dir('style-src'), /unpkg|jsdelivr|cdnjs/);
  for (const page of ['index.html', 'summary.html', 'rased/view.html']) {
    assert.doesNotMatch(readFileSync(new URL(page, ES), 'utf8'), /<script[^>]+src="https?:|unpkg\.com|cdn\.jsdelivr|cdnjs\./, page);
  }
});

test('fonts: self-hosted under OFL, checksummed, no Google Fonts origin anywhere', () => {
  const F = new URL('vendor/fonts/', ES);
  const lines = readFileSync(new URL('SHA256SUMS', F), 'utf8').trim().split('\n');
  for (const l of lines) { const [h, f] = l.split(/\s+/); assert.equal(sha(new URL(f, F)), h, f); }
  for (const fam of ['ibm-plex-sans-arabic', 'ibm-plex-mono', 'inter', 'noto-naskh-arabic']) {
    assert.match(readFileSync(new URL(`${fam}/OFL.txt`, F), 'utf8'), /SIL Open Font License/i, fam);
    assert.ok(lines.some((l) => l.endsWith('.woff2') && l.includes(`${fam}/`)), fam);
  }
  for (const l of lines.filter((x) => x.endsWith('.woff2'))) assert.equal(readFileSync(new URL(l.split(/\s+/)[1], F)).subarray(0, 4).toString('latin1'), 'wOF2');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /font-src 'self';/);
  assert.doesNotMatch(csp, /fonts\.(googleapis|gstatic)/);
  // index.html: the same @font-face rules inline; every font URL is a checksummed local file
  const urls = [...html.matchAll(/url\((vendor\/fonts\/[^)]+\.woff2)\)/g)].map((m) => m[1]);
  assert.ok(urls.length >= 15);
  for (const u of urls) assert.ok(lines.some((l) => l.endsWith(u.replace('vendor/fonts/', ''))), u);
  // summary.html links fonts.css with SRI
  const summary = readFileSync(new URL('summary.html', ES), 'utf8');
  const m = summary.match(/<link rel="stylesheet" href="vendor\/fonts\/fonts\.css" integrity="(sha256-[^"]+)">/);
  assert.ok(m, 'summary.html: local fonts.css with SRI');
  assert.equal(m[1], `sha256-${sha(new URL('fonts.css', F), 'sha256', 'base64')}`);
  for (const page of ['index.html', 'summary.html']) assert.doesNotMatch(readFileSync(new URL(page, ES), 'utf8'), /fonts\.(googleapis|gstatic)\.com/, page);
});

test('no Thmanyah font anywhere in the site: files, font stacks, CSS; git ignores them', () => {
  const walk = (u, pre = '') => readdirSync(u).flatMap((n) => {
    if (['.git', 'node_modules', 'demo_local', 'models'].includes(n)) return [];
    return statSync(new URL(n, u)).isDirectory() ? walk(new URL(`${n}/`, u), `${pre}${n}/`) : [`${pre}${n}`];
  });
  const files = walk(ES);
  assert.deepEqual(files.filter((f) => /thmanyah|(^|\/)thm[-_]/i.test(f) || (/\.otf$/i.test(f) && !/^brand\/fonts\//.test(f))), [], 'no Thmanyah or .otf file served');
  for (const p of ['brand/sahood-tokens.css', 'brand/sahood-tokens.min.css', 'index.html', 'summary.html', 'rased/css/rased.css', 'rased/css/real-page.css']) {
    const t = readFileSync(new URL(p, ES), 'utf8');
    assert.doesNotMatch(t.replace(/\/\*[\s\S]*?\*\//g, ''), /Thmanyah/i, p);
  }
  const min = readFileSync(new URL('brand/sahood-tokens.min.css', ES), 'utf8');
  assert.match(min, /--sh-font-display:"Noto Naskh Arabic","Inter","IBM Plex Sans Arabic",serif/);
  assert.match(min, /h1,h2,h3,\.am-hero-t,#v-rased \.h1,#v-rased \.h2,#v-rased \.h3\{font-family:var\(--sh-font-display\);?\}/);
  assert.match(html, /font-family: 'Noto Naskh Arabic'/, 'the heading face is declared inline in index.html');
  const gi = readFileSync(new URL('.gitignore', ES), 'utf8');
  for (const r of ['brand/fonts/thm*', '*thmanyah*', '*thmanyah*.otf', 'brand/**/*.otf']) assert.ok(gi.split(/\r?\n/).includes(r), r);
});
