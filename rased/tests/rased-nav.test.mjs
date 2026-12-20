// Rased sub-tabs and headings (owner, 2026-12-05). The page has one H1 (SAHOOD's #title, «راصد الحفر»); the step and
// view headings of the Rased section are H2 with the same class (look unchanged). The sub-tabs are one row that scrolls
// sideways, each at least 44px high, the current one drawn in the palette's inverted pair; order, labels and links
// unchanged. In real browsers (heights, rows, contrast, one visible H1) this is checked by the live check of 2026-12-05.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const view = readFileSync(new URL('../view.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../css/rased.css', import.meta.url), 'utf8');

test('no H1 in the Rased section: the seven step / view headings are H2 with the same class and ids', () => {
  assert.doesNotMatch(view, /<h1[\s>]/);
  for (const id of ['h-capture', 'h-analyze', 'h-review', 'h-send', 'h-map', 'h-closeout', 'h-twin']) {
    assert.match(view, new RegExp(`<h2 (?:id="${id}" class="h2"|class="h2" id="${id}") tabindex="-1">`), id);
  }
  assert.match(view, /<h2 id="h-capture" class="h2" tabindex="-1">صوّر الحفرة<\/h2>/);
});

test('sub-tabs: same order, labels and links', () => {
  const tabs = [...view.matchAll(/<a class="toplink" href="#rased" data-sub="([a-z0-9]*)"(?: aria-current="page")?>([^<]+)<\/a>/g)].map((m) => [m[1], m[2]]);
  // «التوأم الرقمي» renamed «سجل الطرق» (board review C13, owner 2026-12-11); «ثلاثي الأبعاد» a sub-view of its own (owner, 2026-12-20)
  assert.deepEqual(tabs, [['', 'الفحص'], ['map', 'الخريطة'], ['closeout', 'إغلاق بلاغ'], ['twin', 'سجل الطرق'], ['specs', 'المواصفات'], ['3d', 'ثلاثي الأبعاد']]);
  assert.equal((view.split('</nav>')[0].match(/<a /g) || []).length, 6, 'six tabs, every one a sub-view of the section');
});

test('sub-tabs: one row that scrolls, 44px targets, a distinct current tab', () => {
  assert.match(css, /#v-rased nav\.rsub\{flex-wrap: nowrap; overflow-x: auto;/);
  assert.match(css, /#v-rased nav\.rsub \.toplink\{display: inline-flex; align-items: center; flex: 0 0 auto; min-height: 44px;/);
  assert.match(css, /#v-rased nav\.rsub \.toplink\[aria-current="page"\]\{background: var\(--sh-text\); color: var\(--sh-bg\); font-weight: 600;\}/);
});
