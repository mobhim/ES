// Demo samples: public Al-Ahsa photos from X under the hashtag #الراصد_المعتمد (launched by
// Amanat Al-Ahsa), published here by the owner's decision with a credit under each and removal
// on request. Tiles show small thumbnails (demo/thumbs/); the full photo loads on tap.
// No reference object is used: like a real report, the scale comes from the marker-free
// estimate (js/scale.js).

/** Credit shown under every Al-Ahsa example and in «المواصفات». */
export const ALAHSA_CREDIT = {
  text: 'المصدر: منصة X، وسم #الراصد_المعتمد (أطلقته أمانة الأحساء)',
  hashtagUrl: 'https://x.com/hashtag/الراصد_المعتمد',
};

// Granada, Al-Hofuf: one public post. Boxes are in original pixels (`size`), scaled on load.
const GRANADA_POST = 'https://x.com/i/status/2048472980045336983';
// Paths are resolved against this module (rased/js/), not the document: Rased runs as a section
// of the SAHOOD page (../index.html#rased), whose base URL is the site root.
export const at = (p) => new URL(`../${p}`, import.meta.url).href;
const thumb = (src) => src.replace('demo/', 'demo/thumbs/');
export const ALAHSA_DEMOS = [
  { id: 'granada-04', src: 'demo/granada_04_pothole_alligator.jpg', title: 'حفرة مع تشقق تمساحي', size: { w: 1320, h: 1760 }, box: { x: 420, y: 860, w: 600, h: 560 }, post: GRANADA_POST },
  { id: 'granada-03', src: 'demo/granada_03_manhole_pothole.jpg', title: 'حفرة بجانب غطاء', size: { w: 1320, h: 1760 }, box: { x: 600, y: 890, w: 360, h: 190 }, post: GRANADA_POST },
  { id: 'granada-01', src: 'demo/granada_01_manhole_crack.jpg', title: 'تشقق حول غطاء', size: { w: 1320, h: 1760 }, box: { x: 480, y: 800, w: 540, h: 340 }, post: GRANADA_POST },
  { id: 'granada-02', src: 'demo/granada_02_street.jpg', title: 'شارع بعدة حفر', size: { w: 1320, h: 1760 }, box: { x: 600, y: 960, w: 400, h: 250 }, post: GRANADA_POST },
  { id: 'alahsa-x-02', src: 'demo/alahsa_x_02_void.jpg', title: 'تجويف تحت الأسفلت بعد معالجة خاطئة', size: { w: 918, h: 1223 }, box: { x: 290, y: 440, w: 220, h: 330 }, post: ALAHSA_CREDIT.hashtagUrl },
  { id: 'alahsa-x-03', src: 'demo/alahsa_x_03_failed_patch.jpg', title: 'ترقيع هبط وامتلأ بالتراب: معالجة خاطئة', size: { w: 899, h: 1219 }, box: { x: 295, y: 395, w: 265, h: 290 }, post: ALAHSA_CREDIT.hashtagUrl },
  { id: 'alahsa-x-01', src: 'demo/alahsa_x_01_alligator.jpg', title: 'تشقق شبكي وحفرة بجانب ترقيع قديم', size: { w: 1065, h: 940 }, box: { x: 655, y: 555, w: 335, h: 240 }, post: ALAHSA_CREDIT.hashtagUrl },
].map((d) => ({ ...d, kind: 'alahsa', src: at(d.src), thumb: at(thumb(d.src)),
  // The Granada post names its neighbourhood: real, neighbourhood-level only (no street, no GPS).
  ...(d.post === GRANADA_POST ? { place: { muni: 'hofuf', hood: 'حي غرناطة', source: GRANADA_POST } }
    // The hashtag posts name only the Amanah that launched it: Amanah level, no neighbourhood.
    : { place: { level: 'amanah', source: ALAHSA_CREDIT.hashtagUrl } }) }));

/**
 * CPRID frame 2 (CC BY 4.0): no longer a tile («جرّب بلا تصوير» shows Al-Ahsa only). It stays
 * because the public demo-safe mode (?demo=1) replays its recording, and ?cprid=1 shows it as a
 * tile for testing the agent's consent path (the only photo the server may pass to Gemini).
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
export const VPP_CREDIT = {
  short: 'VPP · CC BY 4.0',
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
  if (demo.kind === 'alahsa') return { id: 'alahsa_x_hashtag', ar: `بلاغ عام من الأحساء. ${ALAHSA_CREDIT.text}. حقوق الصورة لصاحبها.` };
  // Short enough for one line on the report card; the full credit is in «المواصفات» and the manifest.
  if (demo.kind === 'vpp') return { id: 'vpp_v5_cc_by_4.0', ar: 'بلاغ بلدي من مجموعة VPP (AlElaiwi وآخرون، KFU)، CC BY 4.0، doi:10.17632/bb7b8vtwry.5' };
  if (demo.kind === 'local') return { id: 'local_real_report_x_post', ar: `${demo.label}. حقوق الصورة لصاحبها.` };
  return { id: 'cprid_cc_by_4.0', ar: 'صورة من مجموعة CPRID (البرازيل، CC BY 4.0).' };
}

/**
 * Extra photos kept in demo_local/ on the presenter's machine only (git-ignored, never pushed).
 * On GitHub Pages the manifest is absent and nothing extra shows. Boxes in the manifest are in
 * original image pixels.
 * @returns {Promise<Array>} local demo entries, or [] when the folder is not there
 */
export async function loadLocalDemos() {
  // Only the presenter's own machine can have the folder: skip the request (and its 404)
  // on GitHub Pages and through a tunnel.
  if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return [];
  let res;
  try { res = await fetch(at('demo_local/manifest.json'), { cache: 'no-store' }); } catch { return []; }
  if (!res.ok) return [];
  let m;
  try { m = await res.json(); } catch { return []; }
  const label = typeof m.label === 'string' ? m.label.slice(0, 120) : 'بلاغ حقيقي';
  const credit = typeof m.credit === 'string' ? m.credit.slice(0, 200) : '';
  const okNum = (v) => Number.isFinite(v) && v >= 0 && v < 20000;
  return (Array.isArray(m.items) ? m.items : []).filter((it) =>
    typeof it?.src === 'string' && /^[\w.-]+\.(jpe?g|png|webp)$/i.test(it.src)
    && Array.isArray(it.box) && it.box.length === 4 && it.box.every(okNum)
    && Array.isArray(it.size) && it.size.length === 2 && it.size.every((v) => okNum(v) && v > 0),
  ).slice(0, 8).map((it, i) => ({
    id: String(it.id || `local-${i + 1}`).replace(/[^\w-]/g, '').slice(0, 40),
    src: at(`demo_local/${it.src}`),
    kind: 'local',
    title: typeof it.title === 'string' ? it.title.slice(0, 60) : `بلاغ ${i + 1}`,
    label, credit,
    size: { w: it.size[0], h: it.size[1] },
    box: { x: it.box[0], y: it.box[1], w: it.box[2], h: it.box[3] },
  }));
}

export const DEMO_ATTRIBUTION = {
  title: 'Cracks and Potholes in Road Images (CPRID), version 4',
  authors: 'Passos, B. T.; Cassaniga, M. J.; Fernandes, A. M. R.; Medeiros, K. B.; Comunello, E.',
  doi: 'https://doi.org/10.17632/t576ydh9v8.4',
  licence: 'CC BY 4.0',
  licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
  changes: 'Top 72 px cropped (removes an agency watermark) and re-encoded as JPEG.',
};
