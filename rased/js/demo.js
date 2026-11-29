// Demo samples. Al-Ahsa first: public photos from X under the hashtag #الراصد_المعتمد
// (launched by Amanat Al-Ahsa), published here by the owner's decision with a credit under each
// and removal on request. Then CPRID frames (CC BY 4.0), cropped and re-encoded; their pothole
// boxes come from the dataset's own masks. No reference object is used: like a real report, the
// scale comes from the marker-free estimate (js/scale.js).

/** Credit shown under every Al-Ahsa example and in «المواصفات». */
export const ALAHSA_CREDIT = {
  text: 'المصدر: منصة X، وسم #الراصد_المعتمد (أطلقته أمانة الأحساء)',
  hashtagUrl: 'https://x.com/hashtag/الراصد_المعتمد',
};

// Granada, Al-Hofuf: one public post. Boxes are in original pixels (`size`), scaled on load.
const GRANADA_POST = 'https://x.com/i/status/2048472980045336983';
export const ALAHSA_DEMOS = [
  { id: 'granada-04', kind: 'alahsa', src: 'demo/granada_04_pothole_alligator.jpg', title: 'حفرة مع تشقق تمساحي', size: { w: 1320, h: 1760 }, box: { x: 420, y: 860, w: 600, h: 560 }, post: GRANADA_POST },
  { id: 'granada-03', kind: 'alahsa', src: 'demo/granada_03_manhole_pothole.jpg', title: 'حفرة بجانب غطاء', size: { w: 1320, h: 1760 }, box: { x: 600, y: 890, w: 360, h: 190 }, post: GRANADA_POST },
  { id: 'granada-01', kind: 'alahsa', src: 'demo/granada_01_manhole_crack.jpg', title: 'تشقق حول غطاء', size: { w: 1320, h: 1760 }, box: { x: 480, y: 800, w: 540, h: 340 }, post: GRANADA_POST },
  { id: 'granada-02', kind: 'alahsa', src: 'demo/granada_02_street.jpg', title: 'شارع بعدة حفر', size: { w: 1320, h: 1760 }, box: { x: 600, y: 960, w: 400, h: 250 }, post: GRANADA_POST },
];

export const DEMOS = [
  { id: 'cprid-1', kind: 'cprid', src: 'demo/cprid-1.jpg', source: '883075_RS_290_290RS150131_16105', box: { x: 293, y: 316, w: 163, h: 251 } },
  { id: 'cprid-2', kind: 'cprid', src: 'demo/cprid-2.jpg', source: '883254_RS_290_290RS150131_17000', box: { x: 488, y: 145, w: 99, h: 80 } },
  { id: 'cprid-3', kind: 'cprid', src: 'demo/cprid-3.jpg', source: '883241_RS_290_290RS150131_16935', box: { x: 265, y: 408, w: 199, h: 105 } },
];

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
  try { res = await fetch('demo_local/manifest.json', { cache: 'no-store' }); } catch { return []; }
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
    src: `demo_local/${it.src}`,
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
