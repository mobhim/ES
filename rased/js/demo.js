// Example photos. The only examples shown are from the KFU VPP dataset (CC BY 4.0, with its credit on each
// tile); the CPRID frame below is kept for the demo-safe mode (?demo=1) and the ?cprid=1 test only. No
// third-party social-media photo is used (hackathon IP rule). No reference object is used: like a real
// report, the scale comes from the marker-free estimate (js/scale.js).

// Paths are resolved against this module (rased/js/), not the document: Rased runs as a section
// of the SAHOOD page (../index.html#rased), whose base URL is the site root.
export const at = (p) => new URL(`../${p}`, import.meta.url).href;

/**
 * CPRID frame 2 (CC BY 4.0; images provided by DNIT, Brazil, per the dataset page): not a tile. It stays
 * because the public demo-safe mode (?demo=1) replays its recording, and ?cprid=1 shows it as a tile for
 * testing the agent's consent path (the only photo the server may pass to Gemini).
 */
export const DEMOS = [
  { id: 'cprid-2', kind: 'cprid', src: at('demo/cprid-2.jpg'), source: '883254_RS_290_290RS150131_17000', box: { x: 488, y: 145, w: 99, h: 80 } },
];

/**
 * VPP: Saudi Arabia Public Roads Visual Pollution Dataset v5 (AlElaiwi et al., KFU), Mendeley Data,
 * CC BY 4.0, doi:10.17632/bb7b8vtwry.5. Balady citizen photos; the owner picked 15 and corrected
 * their orientation. Each pothole box comes from the dataset's annotation (box_yolo), so the box is
 * set without drawing. No phone tilt was recorded, so the scale uses the marker-free assumptions
 * and the ranges are wider. demo/vpp/manifest.json carries the SHA-256 of every file.
 */
/** The caption above an example photo (owner, 2026-12-05). */
export const EXAMPLE_CAPTION_AR = 'نموذج أولي';

export const VPP_CREDIT = {
  // the tile's accessible name (screen readers); the tiles carry no visible credit label (owner, 2026-12-05)
  aria: 'من مجموعة VPP (AlElaiwi وآخرون، جامعة الملك فيصل)، رخصة CC BY 4.0',
  text: 'المصدر: مجموعة بيانات التلوث البصري في الطرق العامة السعودية (AlElaiwi وآخرون، جامعة الملك فيصل)، Mendeley Data، رخصة CC BY 4.0',
  doi: 'https://doi.org/10.17632/bb7b8vtwry.5',
};

let vppPromise = null;
/** The VPP examples from demo/vpp/manifest.json (fetched once, when the gallery is shown). */
export function loadVppDemos() {
  if (!vppPromise) {
    vppPromise = fetch(at('demo/vpp/manifest.json'), { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null))
      .then((m) => (m?.items || []).filter((it) => /^vpp_\d{2}\.jpg$/.test(it.file) && /^[0-9a-f]{64}$/.test(it.sha256)).map((it, i) => ({
        id: it.id, kind: 'vpp', src: at(`demo/vpp/${it.file}`), thumb: at(`demo/vpp/${it.thumb}`), sha256: it.sha256,
        title: `بلاغ بلدي ${i + 1}`, size: it.size, thumbSize: it.thumb_size, box: it.box, sourceName: it.source_name,
      })))
      .catch(() => []);
  }
  return vppPromise;
}

/** Where a demo photo comes from, for the banner, the card and the report JSON. */
export function demoSource(demo) {
  if (!demo) return null;
  // Short enough for one line on the report card; the full credit is in «المواصفات» and the manifest.
  if (demo.kind === 'vpp') return { id: 'vpp_v5_cc_by_4.0', ar: 'بلاغ بلدي من مجموعة VPP (AlElaiwi وآخرون، KFU)، CC BY 4.0، doi:10.17632/bb7b8vtwry.5' };
  return { id: 'cprid_cc_by_4.0', ar: 'صورة من مجموعة CPRID (صور DNIT، البرازيل، CC BY 4.0).' };
}

export const DEMO_ATTRIBUTION = {
  title: 'Cracks and Potholes in Road Images (CPRID), version 4',
  authors: 'Passos, B. T.; Cassaniga, M. J.; Fernandes, A. M. R.; Medeiros, K. B.; Comunello, E.',
  doi: 'https://doi.org/10.17632/t576ydh9v8.4',
  licence: 'CC BY 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
  source: 'Images provided by DNIT (Brazil) through the Access to Information Law, per the dataset page.',
  changes: 'Top 72 px cropped (removes the DNIT watermark) and re-encoded as JPEG.',
};
