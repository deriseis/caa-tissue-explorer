# Licence for results and derived data

The **code** in this repository (`pipeline/`, and the `.py` and `.ps1` scripts under `analysis/`) is licensed under
the Apache License 2.0; see [`LICENSE`](LICENSE).

The **results and derived data** (the tables, `.npz` arrays, figures, logs and text under `analysis/`, `results/`
and `docs/`, and the `tiles.json` files under `data/`) are shared under the
**Creative Commons Attribution-NonCommercial 4.0 International licence (CC BY-NC 4.0)**:
<https://creativecommons.org/licenses/by-nc/4.0/>.

Copyright 2026 Christopher DeRiseis, for the author's own contributions only.

**Not relicensed:** content that comes from SEA-AD (the donor metadata in `data/sea-ad-spatial-donors-caa.csv`, the
donor columns repeated in the `donors.csv` tables, and the rendered tissue excerpt under `results/previews/`) is
reproduced under the Allen Institute Terms of Use, not under this licence. Cite it as: Seattle Alzheimer's Disease
Brain Cell Atlas (SEA-AD), Allen Institute for Brain Science, https://portal.brain-map.org/explore/seattle-alzheimers-disease
(accessed December 2026), and Gabitto, M. I. et al. Integrated multimodal cell atlas of Alzheimer's disease.
*Nature Neuroscience* 27, 2366-2383 (2024), doi:10.1038/s41593-024-01774-5.

## Why noncommercial

These results are derived from two sources that carry noncommercial terms, and they inherit those terms:

- **Laminar weights (`laminar-b`)**, released by the Laminar authors under CC BY-NC 4.0. The neighbourhood maps and
  every Laminar-based number here were computed with those weights. (Laminar's code is Apache 2.0.)
- **SEA-AD data** from the Allen Institute for Brain Science, used under the
  [Allen Institute Terms of Use](https://alleninstitute.org/legal/terms-of-use/), which allow noncommercial use and require
  citation. The donor table `data/sea-ad-spatial-donors-caa.csv` is SEA-AD's public donor metadata.

If you reuse these results, please credit this repository (see "How to cite" in the README), Laminar (Heidari et
al., arXiv:2612.12003) and SEA-AD (Gabitto et al., *Nature Neuroscience*, 2024), and follow the terms of both
sources. Commercial use needs permission from the rights holders of those sources.

Research use only; not medical advice.
