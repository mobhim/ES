# Rased (راصد الحفر) — fast mode frontend

A module of SAHOOD. Served at `/ES/rased/`. Everything here runs in the visitor's browser:
the photo is analysed on the device and never uploaded. The page's Content-Security-Policy
(`connect-src 'self'`) blocks requests to any other host; only fonts load from Google Fonts.

Rased does not estimate depth from a photo: the depth model (Depth Anything V2 Small) was removed
in the licence fix (2026-12-09), and every depth, size, severity or cost step on a photo reads «غير متاح».
Numbers come only from an imported 3D scan or the field. Severity follows the ASTM D6433 pothole matrix (maximum depth × mean diameter; values from the PAVER manual), provisional pending the Saudi Highway Code. EXPRO's table (after LTPP) uses depth alone; Rased applies the D6433 depth × diameter matrix. Severity is computed only from a measured depth (3D scan or inspector) and a diameter, never from a photo.

## Run locally

Use the server in the private ES-rased repository. It serves the whole `ES` folder (the page
uses `../brand/assets/`) with correct types for `.mjs`, `.wasm` and `.onnx`. Python's own
`http.server` on Windows sends `.mjs` as `text/plain`, and the model then fails to load.

```
cd C:\Projects\ES-rased
py -3.11 scripts/serve.py            # http://127.0.0.1:8000/rased/
py -3.11 scripts/serve.py --coi      # + COOP/COEP: multi-threaded WASM on CPU-only devices
py -3.11 scripts/serve.py --public   # phone test through a tunnel: rased/ only, no demo_local/
py -3.11 scripts/serve.py --api http://127.0.0.1:8787   # + the agent backend on the same origin
```

## How the analysis runs

- The models that still run on the device (the pothole detector and the privacy detectors) run
  through `js/model-runtime.js` in a module worker (`js/model-worker.js`, `js/runtime-core.js`).
  The worker starts from a `blob:` URL, so it inherits the page's Content-Security-Policy.
- `js/scale.js` still estimates the camera distance and view angle (camera-height prior, phone tilt)
  for the bundle; no depth, size or severity is derived from it on a photo.

## Agent, map, close-out, offline (day 3 afternoon)

- **Agent (opt-in).** With the ES-rased backend running and `serve.py --api`, the review step
  shows «اطلب رأي الوكيل». It asks for the demo access code once (memory only; a `#code=…`
  link fragment also works and is removed from the address bar) and sends the observation
  bundle (`js/agent-client.js`, relative units only; a blurred 768 px copy only if ticked). The
  timeline «فحص الصورة ← كشف ← قياس ← تقرير» shows the on-device steps, or the agent's tool calls.
  On GitHub Pages there is no `api/`, nothing is probed, and the page stays on-device.
- **Cost.** `config/costs.json` holds every unit price (all «تقديري – TODO: verify»);
  `js/cost.js` turns the volume range into mix kg and a SAR range. The server uses the same file.
- **Privacy by design.** Only the crop around the pothole (box + 0.6 × its size) ever leaves the
  device: everything outside it is blanked with a solid fill in every export (card, overlay PNG,
  PLY/GLB, share) and the agent's thumbnail is cut to it. Inside the crop `js/privacy.js` runs
  YuNet (faces), LPD-YuNet (plates) and the PP-OCRv3 text detector (any text, so Saudi plates
  too) on the CPU backend and pixelates them, plus any area marked with «تمويه يدوي». The
  detectors (6.8 MB) load only when something can leave the device: «جهّز التقرير» (card,
  overlay PNG, PLY/GLB, share) or the agent's optional thumbnail. The overlay and the 3D texture
  are redrawn with the blurred copy at that point. The analysis itself always uses the original
  pixels, on the device.
- **Damage classes** (`js/surface.js`, owner decision 2026-11-30). «تجويف تحت السطح — خطر، يحتاج
  فحص ميداني عاجل»: a small dark opening with no visible floor; an automatic cue (dark, uniform,
  enclosed component inside the box) proposes it and the inspector confirms. Severity is high, no
  depth, area, volume or cost is shown, and the action is an urgent field check. «ضرر داخل ترقيع
  سابق — مؤشر على معالجة غير سليمة»: the inspector's tick; adds the note and a `failed_repair`
  flag counted in the contractor scorecard (close-out view). The server applies the same rules.
- **Model download** (`js/model-loader.js`). The detector weights download with progress in MB. Each model
  file is downloaded once, resumed with a byte range after a dropped connection, checked against
  its SHA-256 (`js/model-files.js` = `vendor/CHECKSUMS.txt`, kept equal by a test) and stored in
  Cache Storage (`rased-models-v1`). A load that fails on the network is retried in a fresh worker
  and never falls back to the other weights.
- **Map** (`#map`): reports saved on this device with a real GPS fix (no synthetic reports; an
  example photo is never saved as a report), merged within 8 m by `js/cases.js` (same rule as the server). OpenStreetMap tiles are
  requested only while the map is open, centred on the saved reports, so the tile host sees that area and the device IP; the CSP allows `img-src https://tile.openstreetmap.org`.
- **Close-out** (`#closeout`): the contractor enters the actual depth and mix; `js/closeout.js`
  compares and logs. For a report already sent, the server compares against its stored estimate.
- **PWA.** `manifest.webmanifest` and `sw.js`: installable; the page, styles, scripts and the
  pinned `vendor/` runtimes are cached; model files stay in the loader's verified cache. Saved
  reports queue in IndexedDB (`js/outbox.js`) and go out when the device and server are back.
- **Demo-safe mode** (`?demo=1`): one photo with its recorded box (`demo/golden/cprid-2.json`),
  no model download, no server, no network; the depth steps read «غير متاح» and there is no agent
  replay (both were recorded on the removed depth model; owner decision D2, 2026-12-09). Labelled «عرض تجريبي».

## Test hooks (query string)

| Hook | Effect |
|---|---|
| `?demo=1` | Demo-safe golden path (see above). |
| `?agent=1` / `?agent=0` | Probe for the agent server on any host / never probe. |
| `?scenario=<name>` | Dev only: which recorded LLM replay the fake provider uses (`default`, `misbehaving`, `stops_early`). |
| `?sw=0` | Do not register the service worker. |
| `?calib=1` | Hidden calibration mode: a tape-measured reference line and measured depth, for validation. |
| `?debug=1` | Per-stage timings under the measurements. |
| `?backend=wasm` | Force the CPU path. |
| `?worker=0` | Run the detectors on the main thread. |
| `?holo=force` | Keep the hologram view even under 30 fps (headless checks). |
| `?cprid=1` | Show the CPRID frame 2 tile (the only photo the server may pass to Gemini, with consent). |

## Example photos

The only examples are 15 photos from the KFU VPP dataset (CC BY 4.0), with the credit on each tile;
see `demo/ATTRIBUTION.md`. No social-media photo is used (hackathon IP rule). `demo_local/` stays
git-ignored and the pre-push check fails if anything in it is tracked; the page no longer reads it.
Photos are redrawn into a canvas on load, so EXIF never reaches any output.

## 3D views

Only for an imported 3D scan: a photo gets no 3D view (no depth from a photo).

- **مضيء (default):** glowing point cloud with a soft halo, thin wireframe, iso-depth contours
  every 1 cm (only with a real scale and a clear depth signal), and a slow scan line. Edges and
  cracks are emphasised from the depth gradient and from dark, sharp detail in the photo.
- **لون العمق / الصورة:** the plain mesh.

The point count is capped for mid-range phones (22k, or 50k on desktops). If the hologram
renders under 30 fps it falls back to the plain mesh and says so. Under
`prefers-reduced-motion` it is drawn still. `?holo=force` disables the fallback; it is a test
hook for headless checks.

## Tests

```
cd C:\Projects\ES\rased
node --test tests/
```

## Third-party files

Pinned and unmodified; SHA-256 in `vendor/CHECKSUMS.txt`.

| Path | Version | Licence |
|---|---|---|
| `vendor/three/` | three 0.187.0 | MIT |
| `vendor/transformers/` | @huggingface/transformers 4.3.2 | Apache-2.0 |
| `vendor/ort/` | onnxruntime-web 1.31.0-dev.20260914-8d85527a0 (CPU build, and the `asyncify` build for WebGPU) | MIT; third-party notices in `ThirdPartyNotices.txt` (microsoft/onnxruntime @ `8d85527a0`, SHA-256 in `CHECKSUMS.txt`) |
| `models/yunet-face/` | opencv/face_detection_yunet @ `3cc26e7` (2023mar, fp32, 0.23 MB) | MIT, see `NOTICE.md` |
| `models/lpd-yunet/` | opencv/license_plate_detection_yunet @ `962e8d8` (2023mar, fp32, 4.1 MB) | Apache-2.0, see `NOTICE.md` |
| `models/text-ppocr/` | opencv/text_detection_ppocr @ `c299e81` (PP-OCRv3 en 2023may, fp32, 2.4 MB) | Apache-2.0, see `NOTICE.md` |
| map tiles (not shipped) | tile.openstreetmap.org, loaded only while `#map` is open | © OpenStreetMap contributors (ODbL), attribution on the map |
| `demo/vpp/` | VPP v5 (AlElaiwi et al., KFU), 15 photos, re-saved smaller | CC BY 4.0, see `ATTRIBUTION.md` |
| `demo/cprid-2.jpg`, `demo/golden/` | CPRID v4 frame (images from DNIT, Brazil), cropped and re-encoded (demo-safe mode) | CC BY 4.0, see `ATTRIBUTION.md` |

Logos are referenced from `../brand/assets/` and used as-is.
