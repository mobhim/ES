// The agent access code lives for one browser tab only (THREAT_MODEL F7, security audit 2026-12-03): never in
// localStorage, which every page of the shared GitHub Pages origin can read and which outlives the tab.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/device-privacy.js';

const client = readFileSync(new URL('../js/agent-client.js', import.meta.url), 'utf8');
const view = readFileSync(new URL('../view.html', import.meta.url), 'utf8');

test('the code is kept in sessionStorage; an old localStorage copy is removed on load and never written', () => {
  const store = client.slice(client.indexOf('const store = {'), client.indexOf('};', client.indexOf('const store = {')));
  assert.match(store, /sessionStorage\.getItem\(CODE_KEY\)/);
  assert.match(store, /sessionStorage\.setItem\(CODE_KEY, v\)/);
  assert.doesNotMatch(store, /localStorage/);
  assert.match(client, /try \{ localStorage\.removeItem\(CODE_KEY\); \}/, 'a copy left by an older version is removed');
  assert.doesNotMatch(client, /localStorage\.(setItem|getItem)\(CODE_KEY/);
});

test('«احذف بياناتي» removes the code from the tab and any old copy from the device', () => {
  assert.ok(P.SESSION_KEYS.includes('rased.agentCode') && P.DATA_KEYS.includes('rased.agentCode'));
  const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const local = mem(), session = mem();
  local.setItem('rased.agentCode', 'old-copy'); session.setItem('rased.agentCode', 'tab-copy');
  P.deleteAll(local, session);
  assert.equal(local.getItem('rased.agentCode'), null);
  assert.equal(session.getItem('rased.agentCode'), null);
});

test('the page says the code stays in this window, not on the device', () => {
  assert.doesNotMatch(view, /رمز الوصول محفوظ على هذا الجهاز/);
  assert.doesNotMatch(view, /ويُحفظ على هذا الجهاز وحده/);
  assert.match(view, /id="agentSession"[^>]*>رمز الوصول محفوظ في هذه النافذة حتى تُغلق/);
});
