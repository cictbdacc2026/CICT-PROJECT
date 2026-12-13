# Third-party assets in the 3D scene

These are not shown on the site. Several licences below (CC BY, CC BY-NC)
ask for attribution wherever the work is used, so keep this record and
consider linking it from a page if the site is published.

| Asset | Source | Licence | Changes |
|---|---|---|---|
| Gopuram (Uthirakosamangai temple) | Archéomatique, Sketchfab | CC BY-NC 4.0 | Tower and carved stone wall cropped, levelled and recompressed, set on a reconstructed plinth; the 4096 texture on its own (`gopuram_4k.webp`), loaded on large screens and capable phones and tablets; a copy with half-size textures for data-saver mode (`_s`). The gopuram shown; its measurements were also used for the gopuram modelled in code, kept as a backup |
| "Coconut Palm" | evolveduk, Sketchfab | CC BY 4.0 | Recompressed; a half-size-texture copy (`_s`) |
| "Realistic HD Frangipani tree (1/50)" | PlantCatalog, Sketchfab | CC BY 4.0 | Recompressed; a half-size-texture copy (`_s`) |
| "Patan Dhoka Lion - Nepal Heritage" | Dystopia, Sketchfab | CC BY-NC 4.0 | Recompressed; a half-size-texture copy (`_s`) |
| Hindu Temple Pillar | Zenodo record 10272130 | CC BY 4.0 | Recompressed, re-materialled |
| Sky "Kloofendal 48d Partly Cloudy (Pure Sky)" | Greg Zaal, Poly Haven | CC0 | Colour-graded darker blue |
| Tree, stone, plaster, paving, wood and earth textures; island_tree_02 | Poly Haven | CC0 | — |

The gateway tower is the Uthirakosamangai scan above. Two towers modelled
in code are kept as alternatives: one painted, to the scan's measure
(paintedTower.js, `?gopuram=painted`), and one in the Chola style (cholaTower.js,
`?gopuram=chola`). The
palm-leaf manuscript, its stand, the doors, garlands and lamps are modelled
and painted in code too (src/components/temple3d).

## Fonts

Served from this site (public/fonts, declared in src/theme/fonts.css), as
downloaded from Google Fonts: the latin, latin-ext and tamil subsets of the
variable fonts. All are under the SIL Open Font License 1.1, which allows
self-hosting and requires the licence to travel with the font files if they
are passed on separately.

| Font | Designer | Licence |
|---|---|---|
| Noto Sans, Noto Serif, Noto Sans Tamil, Noto Serif Tamil | The Noto Project Authors (Google) | SIL OFL 1.1 |
| Cormorant Garamond | Christian Thalmann (Catharsis Fonts) | SIL OFL 1.1 |

'Tamil Display' (src/theme/tokens.css) is the same Noto Serif Tamil file,
scaled to sit beside Cormorant Garamond.
