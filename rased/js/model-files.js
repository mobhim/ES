// Model weights the loader downloads itself (js/model-loader.js): size in bytes and SHA-256,
// equal to vendor/CHECKSUMS.txt (tests/model-files.test.mjs keeps the two in step).
// Paths are relative to rased/.
export const MODEL_FILES = Object.freeze({
  'models/depth-anything-v2-small/onnx/model_q4f16.onnx': { size: 19126267, sha256: 'eca72971aea64216d767c70c534160de53b5435b588d362bac6dbd5a73f9bf1e' },
  'models/depth-anything-v2-small/onnx/model_quantized.onnx': { size: 27258801, sha256: 'fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d' },
  'models/yunet-face/onnx/model.onnx': { size: 232589, sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4' },
  'models/lpd-yunet/onnx/model.onnx': { size: 4146213, sha256: '6d4978a7b6d25514d5e24811b82bfb511d166bdd8ca3b03aa63c1623d4d039c7' },
  'models/rased-detector/onnx/model.onnx': { size: 41356882, sha256: '262804a68892e5fbfb1e2d9df6a2353feb08dac54930326998f87af53ff39c44' },
  'models/text-ppocr/onnx/model.onnx': { size: 2423490, sha256: '03f550c6b406fda8bf54bd8327815f6c7e2edd98cea02348c93d879254366587' },
});
