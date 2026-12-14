// Public configuration for the Rased frontend. This file ships to every visitor:
// it must never contain secrets. The backend URL is a public address only.

export const CONFIG = Object.freeze({
  // Accurate mode (server). Empty in Phase 1: everything runs on the device.
  API_BASE_URL: '',

  // Hosted agent (Azure App Service, ES-rased AZURE_SUMMARY.md), used on GitHub Pages only.
  // A public address, no secret: the agent itself requires an access code. The same origin must
  // be in index.html's CSP connect-src. Empty = no agent on GitHub Pages.
  AGENT_API: 'https://rased-agent-ahsa.azurewebsites.net/api/',

  // Upload limits checked on the device before anything is decoded.
  MAX_FILE_MB: 25,
  MAX_PIXELS: 40_000_000,
  ACCEPTED: ['jpeg', 'png', 'webp', 'heic'],

  // Working copy: the photo is redrawn at this long side before analysis.
  WORK_LONG_SIDE: 1024,

  // Capture-quality thresholds on a 320 px grayscale copy.
  // minBoxShare: the marked pothole box must cover at least this share of the frame.
  // minViewAngleDeg: estimated viewing angle below the horizon; dashcam shots sit far below it.
  QUALITY: { darkMean: 55, brightClipShare: 0.08, sharpnessMin: 40, minBoxShare: 0.04, minViewAngleDeg: 30 },

  // Model files are self-hosted next to this page (see models/*/NOTICE.md). There is no depth model:
  // Rased does not estimate depth from a photo (licence fix F1, 2026-12-09).

  // Pothole box detector (RF-DETR, trained in ES-rased notebooks/finetune_rfdetr_vpp.ipynb)
  // folder under models/, or null while no trained weights exist. See js/detector.js and
  // ES-rased DETECTOR_GUIDE.md. While null, the user draws the box and nothing is downloaded.
  // v13 (RF-DETR small, 2026-12-03) is wired as a SUGGESTION only (js/suggestion.js): its box rule failed on the held-out
  // test (precision 0.677 at 0.37), its image-level gate fixed before the run passed (precision 0.935, recall 0.919).
  // A box at or above manifest.score_threshold is pre-drawn as «اقتراح آلي: يؤكده المفتش»; nothing counts until confirmed.
  // v14 (2026-12-14): RF-DETR medium (E4) + the E5 post-processing (js/detector-post.js) at 0.300, scored once on the
  // held-out test (ES-rased register Entry 2, amendment 5: rule held). Still a SUGGESTION only. Fallback to v13: set
  // this line back to 'rased-detector' (its files stay in models/rased-detector; the published figures follow).
  DETECTOR_MODEL_DIR: 'rased-detector-v14',

  // The 3D view exaggerates height so shallow potholes stay readable; the legend says so.
  VERTICAL_EXAGGERATION: 2,
});
