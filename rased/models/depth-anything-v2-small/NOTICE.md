# Depth Anything V2 Small (ONNX, quantized)

Used by Rased's on-device fast mode. The files here are unmodified copies.

- Model: Depth Anything V2 Small, by Lihe Yang, Bingyi Kang, Zilong Huang, Zhen Zhao, Xiaogang Xu, Jiashi Feng and Hengshuang Zhao. <https://github.com/DepthAnything/Depth-Anything-V2>
- Original weights: <https://huggingface.co/depth-anything/Depth-Anything-V2-Small>
- ONNX conversion: `onnx-community/depth-anything-v2-small` on Hugging Face, pinned to revision `4472b7362082ad9968fee890ca0f1e5aca36b93d`.
- Licence: Apache License 2.0 (full text in `LICENSE` next to this file). The model card declares `license: apache-2.0`. Only the Small size is Apache-2.0; the Base and Large sizes are not, and are not used.

Files and SHA-256 (the ONNX hash matches the LFS hash Hugging Face publishes for that revision):

| File | Source path at the pinned revision | SHA-256 |
|---|---|---|
| `onnx/model_quantized.onnx` (q8, CPU/WASM) | `onnx/model_quantized.onnx` | `fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d` |
| `onnx/model_q4f16.onnx` (4-bit weights, fp16, WebGPU) | `onnx/model_q4f16.onnx` | `eca72971aea64216d767c70c534160de53b5435b588d362bac6dbd5a73f9bf1e` |
| `config.json` | `config.json` | see `../../vendor/CHECKSUMS.txt` |
| `preprocessor_config.json` | `preprocessor_config.json` | see `../../vendor/CHECKSUMS.txt` |

Citation:

> Yang, L., Kang, B., Huang, Z., Zhao, Z., Xu, X., Feng, J., Zhao, H. *Depth Anything V2.* arXiv:2406.09414, 2024.
