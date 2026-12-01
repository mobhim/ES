// Rased's reading of the AFTER photo of a repair: is damage still visible, and is a patch visible?
// It feeds js/case-record.js suggest(), which only SUGGESTS «قبول» or «مراجعة ميدانية»; the engineer decides.
//
//   depression  the same whole-photo depth map and proposal the capture step uses (js/fast-depth.js, js/autobox.js):
//               a region the detector would propose as a pothole means the surface is still depressed;
//   void cue    js/surface.js voidCue on that region (a dark opening with no visible floor);
//   patch cue   patchCue() below: a compact region clearly darker and smoother than the road around it, which is how
//               fresh asphalt looks in one photo. It is a visual indicator whose accuracy has not been measured in
//               the field yet; the card says so.
// The photo is analysed on the device and is not uploaded.

const lumaAt = (d, i) => 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
const median = (a) => { const s = Float32Array.from(a).sort(); return s.length ? s[s.length >> 1] : 0; };

/**
 * Patch cue on a grey image (0..255, W×H): cells of an 8-px grid that are darker than 0.85 × the road's median
 * tone and smoother than the road's median roughness; the largest 4-connected group must cover 3–60% of the
 * frame and fill at least 45% of its bounding box (a compact shape, not a shadow streak).
 * Returns {found, contrast (0..1, how much darker than the road), share, fill, box}.
 */
export function patchCue(gray, W, H, cell = 8) {
  const gw = Math.floor(W / cell), gh = Math.floor(H / cell);
  if (gw < 6 || gh < 6) return { found: false, contrast: 0, share: 0, fill: 0, box: null };
  const mean = new Float32Array(gw * gh), rough = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    let s = 0, s2 = 0, n = 0;
    for (let y = gy * cell; y < (gy + 1) * cell; y++) for (let x = gx * cell; x < (gx + 1) * cell; x++) { const v = gray[y * W + x]; s += v; s2 += v * v; n++; }
    const m = s / n;
    mean[gy * gw + gx] = m; rough[gy * gw + gx] = Math.sqrt(Math.max(0, s2 / n - m * m));
  }
  const road = median(mean), roadRough = median(rough);
  if (road < 25) return { found: false, contrast: 0, share: 0, fill: 0, box: null };
  const bin = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) if (mean[i] < 0.85 * road && rough[i] <= Math.max(roadRough, 4)) bin[i] = 1;
  const seen = new Uint8Array(gw * gh);
  let best = null;
  for (let p = 0; p < gw * gh; p++) {
    if (!bin[p] || seen[p]) continue;
    const st = [p]; seen[p] = 1;
    const c = { n: 0, sum: 0, x0: gw, y0: gh, x1: 0, y1: 0 };
    while (st.length) {
      const q = st.pop(), x = q % gw, y = (q - x) / gw;
      c.n++; c.sum += mean[q];
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        const k = ny * gw + nx;
        if (bin[k] && !seen[k]) { seen[k] = 1; st.push(k); }
      }
    }
    if (!best || c.n > best.n) best = c;
  }
  if (!best) return { found: false, contrast: 0, share: 0, fill: 0, box: null };
  const share = best.n / (gw * gh), fill = best.n / ((best.x1 - best.x0 + 1) * (best.y1 - best.y0 + 1));
  const contrast = Math.max(0, (road - best.sum / best.n) / road);
  const found = share >= 0.03 && share <= 0.6 && fill >= 0.45;
  return { found, contrast: found ? contrast : 0, share, fill,
    box: { x: best.x0 * cell, y: best.y0 * cell, w: (best.x1 - best.x0 + 1) * cell, h: (best.y1 - best.y0 + 1) * cell } };
}

/**
 * Analyse an after photo (a File from the camera or the gallery) in the browser.
 * Returns {sha256, signals: {quality_ok, quality_warnings, depression, void_suspect, patch}, thumb (small JPEG data URL)}.
 */
export async function analyseAfterPhoto(file) {
  const [{ loadPhoto }, depthApi, { proposeBox }, { voidCue }] = await Promise.all([
    import('./capture.js'), import('./fast-depth.js'), import('./autobox.js'), import('./surface.js')]);
  const photo = await loadPhoto(file);
  const [w, h] = depthApi.inputSize(photo.canvas.width, photo.canvas.height);
  const small = document.createElement('canvas'); small.width = w; small.height = h;
  const g = small.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(photo.canvas, 0, 0, w, h);
  const img = g.getImageData(0, 0, w, h), gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = lumaAt(img.data, i * 4);
  const d = await depthApi.estimateDepth(small);
  const p = proposeBox({ depth: d.depth, W: d.W, H: d.H, gray });
  const depression = p ? { found: true, score: p.score, box: p.box } : { found: false, score: 0, box: null };
  const cue = p ? voidCue(img, p.box) : null;
  const patch = patchCue(gray, w, h);
  const warnings = photo.quality.checks.filter((c) => !c.ok).map((c) => c.warn_ar);
  const k = Math.min(1, 420 / photo.canvas.width), t = document.createElement('canvas');
  t.width = Math.round(photo.canvas.width * k); t.height = Math.round(photo.canvas.height * k);
  t.getContext('2d').drawImage(photo.canvas, 0, 0, t.width, t.height);
  return { sha256: photo.sha256, thumb: t.toDataURL('image/jpeg', 0.75),
    signals: { quality_ok: warnings.length === 0, quality_warnings: warnings, depression, void_suspect: !!cue?.suspect, patch } };
}
