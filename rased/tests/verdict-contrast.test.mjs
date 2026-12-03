// Colours from the theme tokens, readable in both themes (owner, 2026-12-03). In dark mode the forecast verdict line showed
// rgb(241,232,215) text on rgb(246,241,232): its background pointed at an undefined token (--sh-surface-2) whose light fallback
// stayed under the dark theme's text. The same undefined token marked the highlighted rows of «السبب المحتمل حسب الحي» and of
// the manager's dashboard, and other rules used undefined tokens (--ink-3, --muted, --sh-ink) with light-theme fallbacks.
// Every one now uses a token from brand/sahood-tokens.min.css (:root and [data-theme=dark]); WCAG text contrast >= 4.5:1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ES = new URL('../../', import.meta.url);
const ROOT = fileURLToPath(ES);
const TOKENS = readFileSync(new URL('brand/sahood-tokens.min.css', ES), 'utf8');
const css = (f) => readFileSync(new URL(`rased/css/${f}`, ES), 'utf8');

/** Custom properties of every block whose selector is exactly `sel`, later blocks winning. */
function vars(sel) {
  const out = {};
  for (const m of TOKENS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].replace(/\/\*.*?\*\//g, '').trim() !== sel) continue;
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) out[d[1]] = d[2].trim();
  }
  return out;
}
const LIGHT = vars(':root');
const DARK = { ...LIGHT, ...vars('[data-theme=dark]') };
const THEMES = [['light', LIGHT], ['dark', DARK]];

function rule(file, sel) {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = css(file).match(new RegExp(`(^|\\n|\\})\\s*${esc}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `rule ${sel} in ${file}`);
  return Object.fromEntries([...m[2].matchAll(/([\w-]+)\s*:\s*([^;]+)/g)].map((d) => [d[1], d[2].trim()]));
}
/** A colour value through the theme tokens; a var() with no definition fails (no hidden fallbacks). */
function resolve(v, theme) {
  const m = v.match(/^var\((--[\w-]+)\s*(?:,\s*([^)]+))?\)$/);
  if (!m) return v;
  assert.ok(theme[m[1]], `${m[1]} is a theme token`);
  return resolve(theme[m[1]], theme);
}
function lum(hex) {
  const h = hex.replace('#', '');
  assert.match(h, /^[0-9a-fA-F]{6}$/, `solid colour expected, got ${hex}`);
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const token = (v) => assert.match(v, /^var\(--sh-[\w-]+\)$/, `a theme token with no fallback: ${v}`);

/** Background and text set on the rule itself: contrast in both themes. */
function ownPair(file, sel) {
  const r = rule(file, sel);
  assert.ok(r.background && r.color, `${sel}: background and text colour set on the rule itself`);
  token(r.background); token(r.color);
  for (const [name, theme] of THEMES) {
    const bg = resolve(r.background, theme), fg = resolve(r.color, theme), c = contrast(fg, bg);
    assert.ok(c >= 4.5, `${sel}, ${name}: ${fg} on ${bg} = ${c.toFixed(2)}:1`);
  }
}

test('the verdict line: background and text from the theme tokens, contrast at least 4.5:1 in light and dark', () => {
  ownPair('real-page.css', '.sh-fc .sh-verdict');
  // the reported failure: light page text on the old light fallback
  assert.ok(contrast('#F1E8D7', '#F6F1E8') < 4.5);
});

test('the highlighted rows of the causes table and the dashboard: the same tokens, at least 4.5:1 in both themes', () => {
  ownPair('real-page.css', '#shCauses tr.on td');
  ownPair('real-page.css', '#shDashboard tr.on td');
});

test('muted text that pointed at undefined tokens: the muted text token, at least 4.5:1 on the page backgrounds in both themes', () => {
  const muted = [['real-page.css', '#shAlerts td .sh-ev.sh-untested'], ['real-page.css', '#shAlerts tr[data-passed="false"] td'],
    ['twin-map.css', '.twm-fc-kv span'], ['twin.css', '.pc-src'], ['twin.css', '.pc-need'], ['twin.css', '.pc-note']];
  for (const [file, sel] of muted) {
    const r = rule(file, sel);
    token(r.color);
    for (const [name, theme] of THEMES) {
      for (const ground of ['--sh-bg', '--sh-surface']) {
        const fg = resolve(r.color, theme), bg = resolve(`var(${ground})`, theme), c = contrast(fg, bg);
        assert.ok(c >= 4.5, `${sel}, ${name}, on ${ground}: ${fg} on ${bg} = ${c.toFixed(2)}:1`);
      }
    }
  }
  const dlg = rule('rased.css', '.refdlg');
  token(dlg.color);
  for (const [name, theme] of THEMES) assert.ok(contrast(resolve(dlg.color, theme), resolve('var(--sh-surface)', theme)) >= 4.5, `.refdlg ${name}`);
});

test('no stylesheet, page or script uses a custom property that is defined nowhere', () => {
  // one known exception: a corner radius in index.html (the locked file), drawn at its 6px fallback; not a colour
  const KNOWN = new Set(['index.html --sh-radius-sm']);
  const files = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (['node_modules', 'vendor', '.git', 'tests', 'demo_local'].includes(n)) continue;
      const p = join(d, n), s = statSync(p);
      if (s.isDirectory()) walk(p);
      else if (/\.(css|html|m?js)$/.test(n)) files.push(p);
    }
  };
  walk(ROOT);
  const defined = new Set(), used = [];
  for (const p of files) {
    const t = readFileSync(p, 'utf8');
    for (const m of t.matchAll(/(--[A-Za-z][\w-]*)\s*:/g)) defined.add(m[1]);
    for (const m of t.matchAll(/setProperty\(\s*['"](--[\w-]+)/g)) defined.add(m[1]);
    for (const m of t.matchAll(/var\(\s*(--[A-Za-z][\w-]*)/g)) used.push([relative(ROOT, p).replace(/\\/g, '/'), m[1]]);
  }
  assert.ok(files.length > 40 && defined.has('--sh-text'));
  const undef = [...new Set(used.filter(([, v]) => !defined.has(v)).map(([f, v]) => `${f} ${v}`))].filter((x) => !KNOWN.has(x));
  assert.deepEqual(undef, [], 'every var() names a defined custom property');
});
