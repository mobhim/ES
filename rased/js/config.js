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

  // Model files are self-hosted next to this page (see models/*/NOTICE.md).
  // WebGPU uses the q4f16 weights (19 MB) when the GPU has shader-f16; otherwise WASM uses q8.
  MODEL_ID: 'depth-anything-v2-small',
  MODEL_DTYPE: 'q8',
  MODEL_DTYPE_GPU: 'q4f16',
  // Long side of the model input in pixels (multiple of 14). The model's attention cost grows
  // with the square of the pixel count; see TODAY_SUMMARY.md for the timing and quality check.
  DEPTH_INPUT_LONG: 518,

  // Metric depth model folder under models/, or null when none is installed (js/fast-depth.js).
  METRIC_MODEL_DIR: null,
  METRIC_DTYPE: 'q8',
  METRIC_DTYPE_GPU: 'fp16',
  METRIC_INPUT_LONG: 518,

  // Pothole box detector (RF-DETR, trained in ES-rased notebooks/finetune_rfdetr_vpp.ipynb)
  // folder under models/, or null while no trained weights exist. See js/detector.js and
  // ES-rased DETECTOR_GUIDE.md. While null, the user draws the box and nothing is downloaded.
  // v13 (RF-DETR small, 2026-12-03) is wired as a SUGGESTION only (js/suggestion.js): its box rule failed on the held-out
  // test (precision 0.677 at 0.37), its image-level gate fixed before the run passed (precision 0.935, recall 0.919).
  // A box at or above manifest.score_threshold is pre-drawn as «اقتراح آلي: يؤكده المفتش»; nothing counts until confirmed.
  DETECTOR_MODEL_DIR: 'rased-detector',

  // Box proposal from the whole-photo depth map (js/autobox.js). Off: on the 7 test photos
  // (3 CPRID, 4 Al-Ahsa) it found 0 of 7 potholes (IoU ≥ 0.3), because at whole-photo scale
  // the relative depth model does not show these potholes as depressions. ?autobox=1 turns
  // it on for testing. The real path is the fine-tuned RF-DETR-Seg above. Al-Ahsa field test (2026-12-02, 86 photos):
  // it proposed a box on 76 of 86 photos, including 26 of 26 unsorted ones, with no drawn boxes or healthy-road photos to
  // check it against: a proposal rate, never a detection rate. It stays off.
  AUTO_PROPOSE: false,

  // The 3D view exaggerates height so shallow potholes stay readable; the legend says so.
  VERTICAL_EXAGGERATION: 2,
});
