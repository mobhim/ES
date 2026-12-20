# Rased pothole detector v14 (RF-DETR medium "E4" + E5 post-processing)

- **Model:** RF-DETR medium (Roboflow, Apache-2.0), rfdetr 1.12.1, input 512, four classes (pothole, excavation barrier,
  dilapidated sidewalk, utility cover), trained 2026-12-12/13 (ES-rased register Entry 2, amendment 4); INT8 ONNX
  `onnx/model.onnx`, 43,246,520 bytes, SHA-256 `124e211bd25b5cce48b456a4370656a1cfb88c8e6cf6d26dae46781e85e9d009`.
- **Post-processing (part of the detector, not optional):** `js/detector-post.js`, with the DINOv2-small feature model
  in `models/rased-dinov2-feat` (Apache-2.0) and two logistic heads in `post/` (trained on VPP training photos, register
  Entry 2, amendment 5). Per photo: the two highest pothole candidates are checked crop by crop; utility-cover boxes veto
  overlapping candidates; one whole-photo check raises or lowers the top candidate; the others are halved. Threshold
  0.300. E4 alone is **not** the scored detector.
- **Trained on:** Saudi Arabia Public Roads Visual Pollution Dataset v5 (VPP), Mendeley Data, doi 10.17632/bb7b8vtwry.5,
  licence CC BY 4.0; AlElaiwi et al., Mathematics 2023, 11, 186, doi 10.3390/math11010186. Training labels were partly
  corrected by the owner (utility covers, patches); the test labels only by the blind cover review of amendment 3.
- **Held-out test: one scoring, 2026-12-14** (2,985 VPP test images, cover-corrected labels, vs v13 at 0.37; the rule
  written before the run held on the full set and on the 2,595-image ticket-clean subset):
  - does the photo contain a pothole: recall 93.01% upright / 93.60% as stored (1,875 / 1,887 of 2,016 pothole photos;
    per pothole 1,484 / 1,497 of 2,423 = 61.3% / 61.8%) (v13: 86.86% / 92.36%); precision 91.2% / 91.1% (v13: 92.5% /
    92.2%). A photo counts as found when at least one pothole box is suggested at or above the threshold;
  - pothole boxes (IoU 0.5): precision 0.695 upright / 0.696 as stored, **below 0.70**; box recall 61.3% / 61.8%
    (v13: 57.0% / 69.8%: lower than v13 as stored);
  - pothole AP50: upright +0.118 over v13 (95% CI +0.097 to +0.137); **as stored −0.045 vs v13 (95% CI −0.062 to
    −0.030, excludes zero): worse than v13 on photos in their stored orientation**;
  - pothole false alarms on utility covers (stored): 13 vs v13's 33;
  - not fully independent of training: 390 of the 2,985 test images share a report ticket with training images.
- **Al-Ahsa candidates in the test set:** indicative only, about 16% chance links (membership by a time join, not a
  recorded location). 29 of 30 pothole photos (96.7%, Wilson 95% 83.3–99.4%) vs v13's 27 of 30; 46 photos in all, 16
  without a pothole (4 got a suggestion).
- **Use in Rased:** **suggestion only** («اقتراح آلي: يؤكده المفتش»); nothing is analysed or recorded until the inspector
  confirms the box. Not tested with inspectors.
- **Size and time:** 68.1 MB of models on first use (v13: 41.4 MB). Per photo, desktop (Apple M5, 1 WASM thread) 1.83 s
  vs v13's 1.11 s; with the CPU slowed 4x by emulation 7.9 s vs 4.6 s. **Not measured on a phone.**
- **In the browser:** the detector in the browser can differ slightly from the evaluated pipeline, and **the published
  figures are for the evaluated pipeline**. The post-processing matches the Python reference exactly, but the browser
  runtime (onnxruntime-web) does not reproduce the scored detector outputs exactly: the suggestion (photo-level call) agreed
  on 188 of 192 parity cases (97.9%). On 2,709 validation photos (not the test set) the page's image precision as stored was
  91.5% vs 92.0% (-0.42 pp, 95% CI -0.81 to -0.03: measurably lower); upright precision and recall in both views were not
  measurably lower. ES-rased docs/detector/E5_PARITY.md.
