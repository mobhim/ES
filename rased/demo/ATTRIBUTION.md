# Demo images

Only openly licensed images are used. No photo from social media (X or elsewhere) is published here
(hackathon IP rule, 2026-12-01): the photos taken from X posts were removed from the site.

## VPP (the examples on the capture screen)

`vpp/vpp_*.jpg` (15 photos) and `vpp/thumbs/`: AlElaiwi et al., *Saudi Arabia Public Roads Visual
Pollution Dataset (VPP)*, version 5, King Faisal University, Mendeley Data,
<https://doi.org/10.17632/bb7b8vtwry.5>. Licence: Creative Commons Attribution 4.0 International
(CC BY 4.0), <https://creativecommons.org/licenses/by/4.0/>. Changes: a selection of 15 photos,
orientation corrected, re-saved smaller; the pothole boxes come from the dataset's annotations.
`vpp/manifest.json` lists the SHA-256 of every file. The credit is shown on each tile.

## CPRID (demo-safe mode only)

`cprid-2.jpg` is not a tile; the public demo-safe mode (`?demo=1`) replays its recording
(`golden/cprid-2.*`) and `?cprid=1` shows it for testing. It is derived from:

> Passos, B. T.; Cassaniga, M. J.; Fernandes, A. M. R.; Medeiros, K. B.; Comunello, E.
> *Cracks and Potholes in Road Images* (CPRID), version 4. Mendeley Data, 2020.
> <https://doi.org/10.17632/t576ydh9v8.4>

Licence: Creative Commons Attribution 4.0 International (CC BY 4.0), as shown on the dataset page
(<https://data.mendeley.com/datasets/t576ydh9v8/4>, checked 2026-12-01). The dataset page states the
images were provided by DNIT (National Department of Transport Infrastructure, Brazil) through the
Access to Information Law. No endorsement by the authors, DNIT or the data provider is implied.

Changes made: the top 72 px of the frame were cropped off (they carry the DNIT watermark) and the
image was re-encoded as JPEG, which removes all metadata. Archive SHA-256 as published by Mendeley:
`e59bb8d771e18f059ab78d88e640e83869fc8c8fd808697a0c2c48e16eec4f76`.

| File | Source frame |
|---|---|
| `cprid-2.jpg` | `883254_RS_290_290RS150131_17000` |

The pothole box comes from the dataset's own pothole mask. This is a dashcam frame of a Brazilian
highway, not an Al-Ahsa road.
