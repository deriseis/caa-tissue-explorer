# Review 11 scripts

Scripts and outputs of review 11 (`docs/reviews/2026-12-22-review-11.md`), a separate check of the primary result
with its own code. It recomputed the primary statistic and p value (also by full enumeration of all 43,758
labellings: p = 0.740) and all 210 unadjusted p values in `results/stats.csv`, measured power with planted effects,
and checked the positive controls. It did **not** rebuild the four Freedman–Lane covariate-adjusted p values.

Run every script from inside this folder (`cd analysis\vessel-niche\review-11`): they write their outputs into the
current folder, and `compare.py` and `posctl.py` read `tile_sums.npz` from it. Use the Laminar environment's Python
(`laminar-python -I <script>`); `recompute.py` uses the Laminar package to read the stored fields, and none of them
runs the Laminar model.

| Order | Script | Needs | Writes | Shipped output |
|---|---|---|---|---|
| 1 | `recompute.py` | All 69 Laminar fields (`results\tiles\`), the tile picks and the SEA-AD h5ad | `tile_sums.npz` (not shipped, gitignored), `tiles_recomputed.csv`, `donor_meta_from_h5ad.csv` | `recompute.log`, the two CSVs |
| 2 | `compare.py` | `tile_sums.npz`, `tiles_recomputed.csv`, shipped results | printed comparison with the saved band sums | – |
| 2 | `posctl.py` | `tile_sums.npz`, shipped results | `posctl_own.csv` | `posctl_own.csv` |
| – | `repro.py` | Shipped results and `data\sea-ad-spatial-donors-caa.csv` only | `repro_out.npz` (gitignored) | – |
| – | `depthctl.py` | Shipped results only | printed upper-vs-deep control (ring-minus-far p = 0.875, far tissue p = 0.0001) | – |
| – | `power.py [simulations]` | Shipped results only (default 1,000 simulations per size) | `power_out.json` | `power.log`, `power_out.json` |
| – | `allrows.py` | Shipped results only | `allrows_compare.csv` | `allrows_compare.csv` |

Scripts marked "–" in the first column run from the shipped files alone, without the raw data or Laminar.
`patch.py` is a one-off edit that was already applied to `power.py` during the review; do not run it.

The scripts find the repository root by themselves (three folders up); set `CAA_ROOT` to use another folder.
