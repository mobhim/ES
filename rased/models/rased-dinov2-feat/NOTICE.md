# DINOv2-small feature model (for the v14 pothole detector's post-processing)

- **Source:** DINOv2 ViT-S/14 (Meta AI; Oquab et al., "DINOv2: Learning Robust Visual Features without Supervision",
  arXiv 2304.07193), Hugging Face `facebook/dinov2-small`, licence **Apache-2.0** (LICENSE).
  Local weights `model.safetensors` SHA-256 `ae1e99fcefd534ed978cdeb8326f08030c96e28b7a81ffcbc98a857c84d14be1`.
- **Changes:** exported to ONNX with a feature output only (`crop` [N,3,H,W] → `feat` [N,768] = L2(CLS) ‖ L2(mean patch)),
  then dynamically quantised to INT8 (QUInt8, MatMul/Gemm). `onnx/model.onnx`, 24,899,605 bytes, SHA-256
  `1ec17bb0efe4556bb1a2bf4aff5d6750452fc5a407d8f9f372c3faa2968badd1`. No fine-tuning; the two logistic heads that read
  these features are in `models/rased-detector-v14/post/`.
- **Use:** inside the browser only, on crops and on the whole photo, as part of `js/detector-post.js`. Nothing is sent.
