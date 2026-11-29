# PP-OCRv3 text detector (privacy blur of text and plates)

- Source: https://huggingface.co/opencv/text_detection_ppocr, commit `c299e81aedeaf5d4f741fccccea491fb32db005f`
- File: `text_detection_en_ppocrv3_2023may.onnx` (2,423,490 bytes, fp32), stored here as `onnx/model.onnx`, unmodified.
- SHA-256: `03f550c6b406fda8bf54bd8327815f6c7e2edd98cea02348c93d879254366587` (equal to Hugging Face's LFS record).
- Licence: Apache-2.0, see `LICENSE` (Copyright (c) 2016 PaddlePaddle Authors). The model card says "All files in this directory are licensed under Apache 2.0 License."
- Upstream: OpenCV Zoo; model from PaddleOCR (https://github.com/PaddlePaddle/PaddleOCR).
- Use in Rased: runs in the browser (`js/privacy.js`) on the crop around the pothole only, to blur any text (Saudi plates included, which the plate model misses) before a copy leaves the device or is exported. `config.json` is ours, only so the loader can open the file.