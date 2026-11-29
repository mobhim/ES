# Demo images

## Al-Ahsa (shown first)

| File | Source |
|---|---|
| `granada_01_manhole_crack.jpg` | <https://x.com/i/status/2048472980045336983> |
| `granada_02_street.jpg` | same post |
| `granada_03_manhole_pothole.jpg` | same post |
| `granada_04_pothole_alligator.jpg` | same post |
| `alahsa_x_01_alligator.jpg` | X, #الراصد_المعتمد (caption «تشقق شبكي وحفرة بجانب ترقيع قديم») |
| `alahsa_x_02_void.jpg` | X, #الراصد_المعتمد (caption «تجويف تحت الأسفلت بعد معالجة خاطئة») |
| `alahsa_x_03_failed_patch.jpg` | X, #الراصد_المعتمد (caption «ترقيع هبط وامتلأ بالتراب: معالجة خاطئة») |
| `thumbs/*.jpg` | 360 px tiles made from the files above (no metadata) |

Credit shown under each photo and in «المواصفات»:
«المصدر: منصة X، وسم #الراصد_المعتمد (أطلقته أمانة الأحساء)»
(<https://x.com/hashtag/الراصد_المعتمد>). Public posts under the hashtag launched by Amanat
Al-Ahsa; copyright stays with each poster. Published here by the project owner's decision
(2026-11-29). **Any photo is removed at once at its owner's request**
(«تُحذف أي صورة فورًا عند طلب صاحبها»).

Changes: none to the pixels; files carry no EXIF or other metadata (checked 2026-11-29). No
faces; the parked cars' plates are not readable at the published resolution (checked by eye
at 3–4× crops). The three `alahsa_x_*` photos were supplied by the owner with EXIF stripped and
a plate blurred (x_01); no metadata segments remain (checked 2026-11-30).

## CPRID (demo-safe mode only)

`cprid-2.jpg` is no longer a tile; the public demo-safe mode (`?demo=1`) replays its recording
(`golden/cprid-2.*`). Frames 1 and 3 were removed on 2026-11-30. It is derived from:

> Passos, B. T.; Cassaniga, M. J.; Fernandes, A. M. R.; Medeiros, K. B.; Comunello, E.
> *Cracks and Potholes in Road Images* (CPRID), version 4. Mendeley Data, 2020.
> <https://doi.org/10.17632/t576ydh9v8.4>

Licence: Creative Commons Attribution 4.0 International (CC BY 4.0),
<https://creativecommons.org/licenses/by/4.0/>. No endorsement by the authors or by the
data provider is implied.

Changes made: the top 72 px of each frame were cropped off (they carry the watermark of a
Brazilian government agency) and the images were re-encoded as JPEG, which removes all
metadata. Archive SHA-256 as published by Mendeley:
`e59bb8d771e18f059ab78d88e640e83869fc8c8fd808697a0c2c48e16eec4f76`.

| File | Source frame |
|---|---|
| `cprid-2.jpg` | `883254_RS_290_290RS150131_17000` |

The pothole boxes used by the demo come from the dataset's own pothole masks. The reference
line spans the traffic lane between the inner edges of the markings, found by colour; its
length (3.5 m) is an assumption, not a measurement.

These are dashcam frames of Brazilian highways, not Al-Ahsa roads; they are listed after the
Al-Ahsa photos.
