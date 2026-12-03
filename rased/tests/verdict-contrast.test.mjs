// The forecast verdict line (#shFcQuality .sh-verdict) must be readable in both themes (owner, 2026-12-03: in dark mode it showed
// rgb(241,232,215) text on rgb(246,241,232), because its background pointed at an undefined token with a light fallback).
// Its colours come from the theme tokens (brand/sahood-tokens.min.css :root and [data-theme=dark]); WCAG text contrast >= 4.5:1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const ES = new URL('../../', import.meta.url);
const TOKENS = readFileSync(new URL('brand/sahood-tokens.min.css', ES), 'utf8');
const CSS = readFileSync(new URL('rased/css/real-page.css', ES), 'utf8');

/** Custom properties of every block whose selector is exactly `sel`, later blocks winning. */
function vars(sel) {
  const out = {};
  for (const m of TOKENS.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].trim().replace(/\/\*.*?\*\//g, '').trim() !== sel) continue;
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) out[d[1]] = d[2].trim();
  }
  return out;
}
const LIGHT = vars(':root');
const DARK = { ...LIGHT, ...vars('[data-theme=dark]') };

function rule(sel) {
  const m = CSS.match(new RegExp(`(^|\\n)${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`));
  assert.ok(m, `rule ${sel}`);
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

test('the verdict line: background and text from the theme tokens, contrast at least 4.5:1 in light and dark', () => {
  const r = rule('.sh-fc .sh-verdict');
  assert.ok(r.background && r.color, 'both the background and the text colour are set on the verdict itself');
  for (const v of [r.background, r.color]) assert.match(v, /^var\(--sh-[\w-]+\)$/, `a theme token with no fallback: ${v}`);
  for (const [name, theme] of [['light', LIGHT], ['dark', DARK]]) {
    const bg = resolve(r.background, theme), fg = resolve(r.color, theme);
    const c = contrast(fg, bg);
    assert.ok(c >= 4.5, `${name}: ${fg} on ${bg} = ${c.toFixed(2)}:1`);
  }
  // the reported failure: light page text on the old light fallback
  assert.ok(contrast('#F1E8D7', '#F6F1E8') < 4.5);
});
