// Demo-safe mode (?demo=1): one known photo with its depth map and agent run recorded in
// advance, so the whole flow works with no model download, no server and no network.
// Geometry, scale, severity and cost still run live on the recorded depth.
//
// Recording (schema rased.golden/1): <name>.json (metadata + recorded agent response) and
// <name>.bin (crop depth, uint16 little-endian, value = lo + (hi − lo)·q/65535, row-major W×H).
//   demo/golden/cprid-2.*   the published CPRID sample (CC BY 4.0), shipped with the page. It is the
//                           only recording: no third-party social-media photo is used anywhere.
import { DEMOS, at } from './demo.js';

async function fetchPair(base) {
  const m = await fetch(`${base}.json`, { cache: 'no-cache' });
  if (!m.ok) return null;
  const meta = await m.json();
  if (meta.schema !== 'rased.golden/1') return null;
  const b = await fetch(`${base}.bin`, { cache: 'no-cache' });
  if (!b.ok) return null;
  const q = new Uint16Array(await b.arrayBuffer());
  if (q.length !== meta.W * meta.H) return null;
  const depth = new Float32Array(q.length), k = (meta.hi - meta.lo) / 65535;
  for (let i = 0; i < q.length; i++) depth[i] = meta.lo + q[i] * k;
  return { meta, depth };
}

/** The golden recording and its demo entry, or null. */
export async function loadGolden() {
  const g = await fetchPair(at('demo/golden/cprid-2')).catch(() => null);
  if (!g) return null;
  const d = DEMOS.find((x) => x.id === g.meta.demo_id);
  return d ? { ...g, demo: { ...d, golden: true } } : null;
}
