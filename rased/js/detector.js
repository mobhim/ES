// Pothole detector hook (RF-DETR-Seg, Apache-2.0), inactive until fine-tuned weights exist.
//
// The pretrained RF-DETR checkpoints have no pothole class. notebooks/finetune_rfdetr_vpp.ipynb
// (ES-rased) fine-tunes one on the VPP dataset and exports ONNX. To enable it:
//   1. put in models/<dir>/ :
//        manifest.json  {"model":"model.onnx","input":[H,W],"classes":["pothole",...],
//                        "score_threshold":0.5,"licence":"Apache-2.0","revision":"..."}
//        model.onnx, LICENSE, NOTICE.md
//   2. record the files' SHA-256 in vendor/CHECKSUMS.txt;
//   3. set CONFIG.DETECTOR_MODEL_DIR = '<dir>' in config.js.
// Until then detectPotholes() returns [] without any request, and the user draws the box.
import { CONFIG } from './config.js';

let manifestPromise = null;

async function manifest() {
  if (!CONFIG.DETECTOR_MODEL_DIR) return null;
  if (!manifestPromise) {
    const url = new URL(`../models/${CONFIG.DETECTOR_MODEL_DIR}/manifest.json`, import.meta.url);
    manifestPromise = fetch(url, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }
  return manifestPromise;
}

/** True when detector weights are installed and enabled. */
export async function hasDetector() {
  const m = await manifest();
  return !!(m && typeof m.model === 'string' && /^[\w.-]+\.onnx$/.test(m.model));
}

/**
 * Find potholes in a working canvas.
 * @returns {Promise<Array<{box:{x,y,w,h}, score:number, label:string, mask?:Uint8Array}>>}
 *   sorted by score; [] when no detector is installed.
 */
export async function detectPotholes(canvas) {
  if (!(await hasDetector())) return [];
  // Inference arrives with the weights: same worker and runtime as fast-depth.js, input
  // letterboxed to manifest.input, boxes and masks mapped back to canvas pixels, filtered by
  // score_threshold. Excavation-works and sidewalk classes are reported separately and are
  // never counted as potholes.
  const api = await import('./fast-depth.js');
  if (typeof api.detect !== 'function') return [];
  return api.detect(canvas, await manifest());
}
