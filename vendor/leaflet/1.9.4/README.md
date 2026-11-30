# Leaflet 1.9.4 (self-hosted)

The SAHOOD page (`index.html`) loads Leaflet from here instead of a CDN, with Subresource Integrity.

| File | Source | Check |
|---|---|---|
| `leaflet.js` | npm package `leaflet@1.9.4`, `dist/leaflet.js` (via the jsDelivr npm mirror; the same bytes unpkg served) | SHA-256 equals Leaflet's published SRI `sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=` |
| `leaflet.css` | same package, `dist/leaflet.css`; identical in the GitHub release zip | SRI `sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=` |
| `images/*.png` | GitHub release `v1.9.4/leaflet.zip`, `dist/images/` (identical to the npm copies compared) | `SHA256SUMS` |
| `LICENSE` | `github.com/Leaflet/Leaflet` at tag `v1.9.4` | BSD-2-Clause |

`SHA256SUMS` lists every file. `rased/tests/vendor.test.mjs` checks the files, the `integrity`
attributes in `index.html`, and that the Content-Security-Policy no longer allows the CDN.

The GitHub release zip's `leaflet.js` is a different build (11 bytes longer); the npm build is the one
the page used from unpkg, so it is the one kept.

Leaflet © 2010–2023 Volodymyr Agafonkin, © 2010–2011 CloudMade. BSD 2-Clause License (see `LICENSE`).
