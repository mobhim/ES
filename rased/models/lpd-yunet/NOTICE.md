# LPD-YuNet licence-plate detector (privacy blur)

- Source: https://huggingface.co/opencv/license_plate_detection_yunet, commit `962e8d8849878106cb84039dab61cf97bb683b31`
- File: `license_plate_detection_lpd_yunet_2023mar.onnx` (4,146,213 bytes, fp32), stored here as `onnx/model.onnx`, unmodified.
- SHA-256: `6d4978a7b6d25514d5e24811b82bfb511d166bdd8ca3b03aa63c1623d4d039c7` (equal to Hugging Face's LFS record).
- Licence: Apache License 2.0, see `LICENSE`. The model card says "All files in this directory are licensed under Apache 2.0 License."
- Known limit (model card): "the model is trained with Chinese license plates, so the detection results of other license plates with this model may be limited." Recall on Saudi plates is not measured yet (TODO: verify).
- Use in Rased: runs in the browser (`js/privacy.js`) to blur plates before a photo copy leaves the device or is exported. `config.json` is ours, only so the loader can open the file.
