# Review 19 check: the CALB1 gene-table row

`calb1_check.py` recomputes, from the released results files only (`analysis/vessel-niche/results/`:
`*/bins|cells/band-sums.npz`, `genes.csv`, `donors.csv`, `tile-qc.csv`), every number about the CALB1 row that the
paper, the site note and the KB use. `calb1_check.txt` is its output (2026-12-23). Everything here is post hoc:
the gene tables were first opened on 2026-12-23, after the primary result was published. None of it is part of the
pre-specified plan, and nothing here changes the primary result (p = 0.7378) or the lead rule.

Run (about one minute on a desktop CPU):

```
python -I analysis\vessel-niche\review-19\calb1_check.py > analysis\vessel-niche\review-19\calb1_check.txt
```

What it does, in order:

0. Rebuilds all ten `genes.csv` files from `band-sums.npz` with the pipeline's own gene filter, measures and BH
   (copied from `pipeline/vessel_niche.py`) and checks they match exactly (they do: max |p|, |q| difference 0).
1. CALB1 share by region in deep cortex (vessel band, ring, far, whole box), per-donor ring molecule counts.
2. Fragility: leave one donor out (filter and BH redone), Poisson redraw of ring counts (5,000 draws, seed 0), and a
   family-wise max-statistic (min-p) donor-label permutation over all 790 bins rows and over all 1,526 rows of both
   units, with one label per donor at both depths. Done by exact enumeration of all 43,758 labellings and, for
   comparison with review 19, with 5,000 random labellings (seed 0). The vectorised Mann-Whitney used for this is
   checked against scipy on the observed labels (max difference 0).
3. Post hoc confound checks: APOE4 non-carriers, ADNC strata, a depth-marker ratio.
4. SATB2 share of the whole box at both depths.
5. Label retention, analysed-box molecule and vessel-cell counts, depth profiles (paper Methods).
6. Group tests for the cohort table.

## Comparison with review 19

| Number | Review 19 | This re-run | Used |
|---|---|---|---|
| Max-statistic p, 790 bins rows | ≈ 0.10 (5,000 permutations) | 0.113 exact (0.113 with 5,000, seed 0) | re-run, "p = 0.11" |
| Max-statistic p, 1,526 rows | ≈ 0.17 | 0.191 exact (0.188 with 5,000) | re-run, "p = 0.19" |
| Poisson redraw, share of draws at BH-pass level | 10% | 10.9% (median p 0.0062) | re-run |
| All other CALB1, SATB2, APOE4, ADNC, depth-marker, retention and count values | as in review 19 | identical at the precision reported | either |

Not re-run here (taken from review 19 and labelled so): Spearman of the CALB1 ring share with molecule count,
retention and tile depth distance (0.26, −0.08, 0.08; all p > 0.29).
