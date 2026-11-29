# YuNet face detector (privacy blur)

- Source: https://huggingface.co/opencv/face_detection_yunet, commit `3cc26e7f1014a5ee5d74a42acee58bafc9d0a310`
- File: `face_detection_yunet_2023mar.onnx` (232,589 bytes, fp32), stored here as `onnx/model.onnx`, unmodified.
- SHA-256: `8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4` (equal to Hugging Face's LFS record).
- Licence: MIT, see `LICENSE` (Copyright (c) 2020 Shiqi Yu). The model card says "All files in this directory are licensed under MIT License."
- Upstream: OpenCV Zoo; training code https://github.com/ShiqiYu/libfacedetection.train
- Use in Rased: runs in the browser (`js/privacy.js`) to blur faces before a photo copy leaves the device or is exported. `config.json` is ours, only so the loader can open the file.
