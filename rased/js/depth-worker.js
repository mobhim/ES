// Module worker for the depth model, so inference never blocks the page.
// It is started from a blob: URL that only imports this file (see fast-depth.js): a blob:
// worker inherits the page's Content-Security-Policy, so connect-src 'self' binds here too.
import { loadModel, infer, runRaw, onDownload } from './depth-core.js';

// Byte progress of every model download (js/model-loader.js), for the page's progress display.
onDownload((e) => self.postMessage({ type: 'download', ...e }));

self.onmessage = async (ev) => {
  const { type, reqId, ...args } = ev.data || {};
  const reply = (msg, transfer = []) => self.postMessage({ reqId, ...msg }, transfer);
  try {
    if (type === 'load') {
      const { backend, dtype } = await loadModel({ ...args, onProgress: (loaded, total) => reply({ type: 'progress', loaded, total }) });
      reply({ type: 'done', backend, dtype, threads: self.crossOriginIsolated });
    } else if (type === 'infer') {
      const r = await infer({ ...args, rgba: new Uint8ClampedArray(args.rgba) });
      reply({ type: 'done', ...r }, [r.depth.buffer]);
    } else if (type === 'raw') {
      const r = await runRaw(args);
      // Copy into plain typed arrays so they can be transferred.
      const outputs = {};
      for (const [k, v] of Object.entries(r.outputs)) outputs[k] = { data: Float32Array.from(v.data), dims: [...v.dims] };
      reply({ type: 'done', outputs, ms: r.ms }, Object.values(outputs).map((o) => o.data.buffer));
    }
  } catch (e) {
    reply({ type: 'error', message: String(e?.message || e) });
  }
};
