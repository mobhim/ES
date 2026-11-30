# Fonts (self-hosted)

IBM Plex Sans Arabic (400, 500, 600), IBM Plex Mono (400) and Inter (400, 600): the woff2 files as
served by Google Fonts for the `arabic`, `latin` and `latin-ext` subsets, downloaded on 2026-12-01.
Noto Naskh Arabic (500, 600, 700), the heading face, `arabic` subset only (Latin and numerals fall
through to Inter), downloaded on 2026-12-01; it replaces the Thmanyah font, whose licence forbids
hosting or redistributing its files.

- Licence: SIL Open Font License 1.1, kept next to each family (`<family>/OFL.txt`, from
  `github.com/google/fonts`). IBM Plex © IBM Corp.; Inter © The Inter Project Authors; Noto Naskh Arabic © The Noto Project Authors.
- `fonts.css` is the `@font-face` set with local URLs. `summary.html` links it with SRI; `index.html`
  carries the same rules inline (its locked motion signature allows no new stylesheet link).
- `SHA256SUMS` lists every file; `rased/tests/vendor.test.mjs` checks them, the SRI and the CSP
  (`font-src 'self'`, no Google Fonts origin).
- `.gitattributes` stores `vendor/**` byte for byte.
