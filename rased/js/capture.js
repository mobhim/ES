// Photo intake on the device: type check by magic bytes, size and pixel limits read from
// the file header before decoding, decode with orientation, redraw into a working canvas
// (which drops all metadata), and capture-quality checks.
import { exifInfo } from './device-privacy.js';
import { CONFIG } from './config.js';

export class CaptureError extends Error {
  constructor(code, messageAr) { super(code); this.code = code; this.messageAr = messageAr; }
}

/** Identify the format from the first bytes. Extension and MIME type are ignored. */
export function sniffType(b) {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  const ascii = (s, e) => String.fromCharCode(...b.slice(s, e));
  if (b.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  if (b.length >= 12 && ascii(4, 8) === 'ftyp' && ['heic', 'heix', 'mif1', 'msf1', 'hevc'].includes(ascii(8, 12))) return 'heic';
  return null;
}

/** Read width and height from the header without decoding pixels. Returns null if unknown. */
export function headerSize(type, b) {
  const u16be = (i) => (b[i] << 8) | b[i + 1];
  const u32be = (i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
  const u16le = (i) => b[i] | (b[i + 1] << 8);
  if (type === 'png' && b.length >= 24) return { w: u32be(16), h: u32be(20) };
  if (type === 'jpeg') {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16be(i + 7), h: u16be(i + 5) };
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      i += 2 + u16be(i + 2);
    }
    return null;
  }
  if (type === 'webp' && b.length >= 30) {
    const chunk = String.fromCharCode(...b.slice(12, 16));
    if (chunk === 'VP8X') return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (chunk === 'VP8 ') return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff };
    if (chunk === 'VP8L') { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
  }
  return null;
}

async function sha256Hex(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

const FULL_LONG_SIDE = 3072; // about 28 MB of pixels at most

/**
 * Validate and load a photo. Returns a working canvas plus facts for the report.
 * @param {Blob} file
 */
export async function loadPhoto(file) {
  if (!file || !file.size) throw new CaptureError('empty', 'الملف فارغ. اختر صورة أخرى.');
  if (file.size > CONFIG.MAX_FILE_MB * 1024 * 1024) {
    throw new CaptureError('too_large', `حجم الصورة أكبر من ${CONFIG.MAX_FILE_MB} ميغابايت. صغّرها أو صوّر بدقة أقل.`);
  }
  const head = new Uint8Array(await file.slice(0, 256 * 1024).arrayBuffer());
  const type = sniffType(head);
  if (!type || !CONFIG.ACCEPTED.includes(type)) {
    throw new CaptureError('bad_type', 'نوع الملف غير مدعوم. استخدم صورة JPEG أو PNG أو WebP.');
  }
  const size = headerSize(type, head);
  if (size && size.w * size.h > CONFIG.MAX_PIXELS) {
    throw new CaptureError('too_many_pixels', 'دقة الصورة أعلى من الحد المسموح. صوّر بدقة أقل.');
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new CaptureError('decode_failed', type === 'heic'
      ? 'هذا المتصفح لا يفتح صور HEIC. غيّر إعداد الكاميرا إلى «الأكثر توافقًا» أو استخدم JPEG.'
      : 'تعذّر فتح الصورة. قد تكون تالفة.');
  }
  if (bitmap.width * bitmap.height > CONFIG.MAX_PIXELS) {
    bitmap.close();
    throw new CaptureError('too_many_pixels', 'دقة الصورة أعلى من الحد المسموح. صوّر بدقة أقل.');
  }
  const k = Math.min(1, CONFIG.WORK_LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * k);
  canvas.height = Math.round(bitmap.height * k);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const original = { width: bitmap.width, height: bitmap.height, type, bytes: file.size };
  // Full-resolution copy for the zoomed re-analysis (js/recalc.js), capped at FULL_LONG_SIDE.
  // Like the working canvas it is pixels only (no EXIF), stays on the device and is never exported.
  let full = null;
  if (k < 1) {
    const kf = Math.min(1, FULL_LONG_SIDE / Math.max(bitmap.width, bitmap.height));
    full = document.createElement('canvas');
    full.width = Math.round(bitmap.width * kf); full.height = Math.round(bitmap.height * kf);
    full.getContext('2d').drawImage(bitmap, 0, 0, full.width, full.height);
  }
  bitmap.close();
  const sha256 = await sha256Hex(await file.arrayBuffer());
  // Only whether the file carried EXIF / GPS (to tell the inspector it was removed); the values are never read or kept.
  const exif = exifInfo(head);
  return { canvas, full, original, sha256, exif, quality: assessQuality(canvas) };
}

/** Capture-quality checks. Each warning names the problem and the retake. */
export function assessQuality(canvas) {
  const s = Math.min(1, 320 / Math.max(canvas.width, canvas.height));
  const w = Math.max(8, Math.round(canvas.width * s)), h = Math.max(8, Math.round(canvas.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(canvas, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h).data;
  const gray = new Float32Array(w * h);
  let sum = 0, clipped = 0;
  for (let i = 0; i < w * h; i++) {
    const v = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    gray[i] = v; sum += v; if (v >= 250) clipped++;
  }
  const mean = sum / (w * h);
  let lapSum = 0, lapSq = 0, n = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const l = 4 * gray[i] - gray[i - 1] - gray[i + 1] - gray[i - w] - gray[i + w];
    lapSum += l; lapSq += l * l; n++;
  }
  const sharpness = n ? lapSq / n - (lapSum / n) ** 2 : 0;
  const Q = CONFIG.QUALITY;
  const checks = [
    { id: 'lighting', ok: mean >= Q.darkMean, value: mean, warn_ar: 'الإضاءة ضعيفة. صوّر في ضوء النهار أو شغّل الفلاش.' },
    { id: 'exposure', ok: clipped / (w * h) <= Q.brightClipShare, value: clipped / (w * h), warn_ar: 'في الصورة لمعان شديد. غيّر زاوية التصوير لتتجنب انعكاس الشمس.' },
    { id: 'sharpness', ok: sharpness >= Q.sharpnessMin, value: sharpness, warn_ar: 'الصورة غير واضحة. ثبّت الجوال وأعد التصوير.' },
  ];
  return { checks, mean, sharpness };
}

export const RETAKE_CLOSER_AR = 'اقترب من الحفرة، ووجّه الجوال للأسفل بزاوية 45° تقريبًا، واجعل الحفرة كاملة في الإطار.';

/** Before analysis: a pothole that fills little of the frame was shot from too far. */
export function framingCheck(box, canvas) {
  const share = box ? (box.w * box.h) / (canvas.width * canvas.height) : 0;
  const ok = !box || share >= CONFIG.QUALITY.minBoxShare;
  return {
    id: 'framing', ok, value: share,
    warn_ar: `الحفرة صغيرة في الصورة، فالتصوير من مسافة بعيدة. ${RETAKE_CLOSER_AR}`,
  };
}

/** After analysis: low viewing angle (dashcam-like shot) estimated from the fitted road surface. */
export function viewAngleCheck(angleDeg) {
  const ok = angleDeg === null || angleDeg >= CONFIG.QUALITY.minViewAngleDeg;
  return {
    id: 'view_angle', ok, value: angleDeg,
    warn_ar: `يبدو أن الصورة ملتقطة من زاوية منخفضة، كصور كاميرا السيارة. ${RETAKE_CLOSER_AR}`,
  };
}

/** After analysis: depth signal too weak to measure. */
export function depthSignalCheck(result) {
  return {
    id: 'depth_signal', ok: !result.weakSignal, value: Math.round(result.snr * 100) / 100,
    warn_ar: `لم يظهر عمق واضح للحفرة في الصورة، فلا تُعرض أرقام للعمق. ${RETAKE_CLOSER_AR}`,
  };
}

/**
 * Water heuristic inside the marked box: bright, colourless pixels well above the
 * surrounding road suggest reflection from standing water. A hint, not a detection.
 */
export function waterHint(canvas, box) {
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const pad = Math.round(0.3 * Math.max(box.w, box.h));
  const x0 = Math.max(0, Math.round(box.x - pad)), y0 = Math.max(0, Math.round(box.y - pad));
  const x1 = Math.min(canvas.width, Math.round(box.x + box.w + pad)), y1 = Math.min(canvas.height, Math.round(box.y + box.h + pad));
  const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data, W = x1 - x0;
  let ringSum = 0, ringN = 0;
  const inBox = (x, y) => x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if (inBox(x, y)) continue;
    const i = ((y - y0) * W + (x - x0)) * 4; ringSum += (d[i] + d[i + 1] + d[i + 2]) / 3; ringN++;
  }
  const ring = ringN ? ringSum / ringN : 128;
  let bright = 0, n = 0;
  for (let y = Math.max(y0, Math.round(box.y)); y < Math.min(y1, Math.round(box.y + box.h)); y++) {
    for (let x = Math.max(x0, Math.round(box.x)); x < Math.min(x1, Math.round(box.x + box.w)); x++) {
      const i = ((y - y0) * W + (x - x0)) * 4, r = d[i], gg = d[i + 1], b = d[i + 2];
      const v = (r + gg + b) / 3, sat = Math.max(r, gg, b) - Math.min(r, gg, b);
      if (v > ring + 45 && sat < 30) bright++;
      n++;
    }
  }
  const share = n ? bright / n : 0;
  return { share, suspect: share > 0.12, warn_ar: 'قد يكون في الحفرة ماء. جفّفها أو صوّر بعد جفافها: الماء يخفي العمق.' };
}
