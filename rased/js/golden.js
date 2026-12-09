// Demo-safe mode (?demo=1): one known photo with its box recorded in advance, so the flow works with no model
// download, no server and no network. There is no recorded depth and no recorded agent run: both were removed with
// the depth model (licence fix, owner decision D2, 2026-12-09); the depth steps show «غير متاح».
//
// Recording (schema rased.golden/2): <name>.json (photo size and box).
//   demo/golden/cprid-2.json   for the published CPRID sample (CC BY 4.0), shipped with the page. It is the
//                              only recording: no third-party social-media photo is used anywhere.
import { DEMOS, at } from './demo.js';

async function fetchMeta(base) {
  const m = await fetch(`${base}.json`, { cache: 'no-cache' });
  if (!m.ok) return null;
  const meta = await m.json();
  return meta.schema === 'rased.golden/2' ? { meta } : null;
}

/** The golden recording and its demo entry, or null. */
export async function loadGolden() {
  const g = await fetchMeta(at('demo/golden/cprid-2')).catch(() => null);
  if (!g) return null;
  const d = DEMOS.find((x) => x.id === g.meta.demo_id);
  return d ? { ...g, demo: { ...d, golden: true } } : null;
}
