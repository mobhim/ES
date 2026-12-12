# Rased pothole detector v13 (RF-DETR small)

- **Model:** RF-DETR small (Roboflow), rfdetr 1.12.1; 16 epochs completed on 24,553 training images (2026-12-03).
- **Trained on:** Saudi Arabia Public Roads Visual Pollution Dataset v5 (VPP), Mendeley Data, doi 10.17632/bb7b8vtwry.5,
  licence CC BY 4.0; AlElaiwi et al., Mathematics 2023, 11, 186, doi 10.3390/math11010186.
- **Held-out test (2,985 VPP images, never used in training or to choose anything; threshold 0.37 chosen on valid):**
  - does the photo contain a pothole (image level): precision 93.5%, recall 91.9%;
  - where the pothole is (box level, IoU 0.5): precision 67.7%, recall 70.3%, below the box rule (precision 70%).
  - not fully independent of training: 390 of the 2,985 test images share a report ticket with training images
    (ES-rased docs/detector/v14_test_ticket_clean.json). The figures were measured on the images in the dataset's stored
    orientation, many of them turned on their side; on validation, upright phone-style photos scored lower (image recall
    92.5% as stored, 86.4% upright; ES-rased docs/detector/V14_PLAN.md §7-§8).
- **Use in Rased:** shipped as a **suggestion only**. js/detector.js proposes a pothole box at or above the threshold; the page
  labels it «اقتراح آلي: يؤكده المفتش» and nothing is analysed or recorded until the inspector confirms, moves, redraws or
  deletes it. The figures above are on published VPP images, not Al-Ahsa field photos, and the detector was not tested with
  inspectors.
- **Licences:** RF-DETR architecture and training code: Apache-2.0 (see LICENSE). Training data: CC BY 4.0 (attribution above).
- **Files:** onnx/model.onnx SHA-256 262804a68892e5fbfb1e2d9df6a2353feb08dac54930326998f87af53ff39c44; full evaluation in
  ES-rased docs/detector/eval.json.
