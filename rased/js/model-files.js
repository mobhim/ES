// Model weights the loader downloads itself (js/model-loader.js): size in bytes and SHA-256,
// equal to vendor/CHECKSUMS.txt (tests/model-files.test.mjs keeps the two in step).
// Paths are relative to rased/.
export const MODEL_FILES = Object.freeze({
  'models/yunet-face/onnx/model.onnx': { size: 232589, sha256: '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4' },
  'models/lpd-yunet/onnx/model.onnx': { size: 4146213, sha256: '6d4978a7b6d25514d5e24811b82bfb511d166bdd8ca3b03aa63c1623d4d039c7' },
  'models/rased-detector/onnx/model.onnx': { size: 41356882, sha256: '262804a68892e5fbfb1e2d9df6a2353feb08dac54930326998f87af53ff39c44' },
  'models/rased-detector-v14/onnx/model.onnx': { size: 43246520, sha256: '124e211bd25b5cce48b456a4370656a1cfb88c8e6cf6d26dae46781e85e9d009' },
  'models/rased-dinov2-feat/onnx/model.onnx': { size: 24899605, sha256: '1ec17bb0efe4556bb1a2bf4aff5d6750452fc5a407d8f9f372c3faa2968badd1' },
  'models/text-ppocr/onnx/model.onnx': { size: 2423490, sha256: '03f550c6b406fda8bf54bd8327815f6c7e2edd98cea02348c93d879254366587' },
});
