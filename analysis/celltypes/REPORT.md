# Vessel cells and immune cells in CAA vs no-CAA brains: what SEA-AD's cell labels show (2026-12-22)

Script: `pipeline\celltypes_analysis.py` (about 1 minute on 2 processor cores, no graphics card, no Laminar). Status: **leads, not findings. Not separately reviewed (unlike the main analysis; see docs\reviews\).**

## In plain language

**What we asked.** The Allen Institute's SEA-AD project has labelled every cell in 69 brain slices from 27 people. The labels say what kind of cell it is, and where it sits. Ten of the 27 people had CAA (4 mild, 6 moderate; nobody severe) and 17 did not. We asked three questions from the reading list:
1. Do immune cells (microglia and macrophages) gather around blood vessels more in CAA?
2. Do vessels in CAA have fewer wall cells (pericytes and smooth muscle)?
3. Are any differences stronger in the upper cortex, near the brain surface, where CAA is usually worst?

**What we saw.**
- **Immune cells around vessels (question 1): no difference.** In both groups, microglia are about **2 times** more common right next to a vessel cell (within 20 micrometres) than further away. That is normal biology, and the CAA brains look the same as the others (p = 0.41).
- **Wall cells (question 2): not what we expected.** CAA brains did *not* have fewer pericytes or smooth muscle cells per vessel. Smooth muscle per endothelial cell came out about **1.3 times higher** in CAA (p = 0.04). That is mostly because CAA brains had slightly **fewer endothelial cells** (the cells that line vessels): 4.1% of all cells vs 4.8% (p = 0.06). Neither difference holds once we account for the number of tests we ran.
- **Upper vs deep cortex (question 3): a faint hint.** In CAA brains, microglia sat a little closer to vessels in the upper cortex than in the deep cortex. In the no-CAA brains they did not (p = 0.04). It points the way hypothesis 3 predicts, but it is small and does not hold up after correcting for the number of tests.

**How confident are we?** Not very. We ran 63 tests. After correcting for that, **no result is convincing on its own**. The best one has a corrected score (q) of 0.08, and that one depends on how the statistics are set up. With 27 people, only fairly large differences can be detected reliably. Treat everything here as a pointer for the next step, not a result.

**A quality problem we found, and checked.** SEA-AD did not keep every cell its software detected. In our 18 downloaded slices it kept and labelled between **18% and 78%** of detected cells. For example, it kept 45% in the moderate-CAA slice from H21.33.028 but 64% in the control slice from H20.33.001. If one group had lost more cells, or more vessel cells, that alone could create a fake difference. We checked:
- **Both groups lost cells at the same rate**: a median of about 50% kept in each group (p = 0.46).
- **Vessel-lining cells were kept *more* often than other cells, not less**, and this was the same in both groups. Our rough estimate is that under 1% of the dropped cells were endothelial, against about 4% of the kept ones. Microglia were dropped at about their normal rate in both groups.
- **Every measure here is a ratio within the kept cells**, such as a share of cells or "times more likely near a vessel". None is a count per square millimetre, so how many cells were kept does not directly change it.
- Slices that kept fewer cells did show a slightly higher share of pericytes. So retention adds noise to the "share of cells" numbers. Because retention is the same in both groups, it is **unlikely to explain the group differences**. It does make those numbers less precise.

**Two data problems in the SEA-AD label file, which also matter for the rest of the project:**
- **Duplicated cells.** Seven slices list every cell twice, from 3 donors: H20.33.015, H21.33.031 and H21.33.040. In about a third of these pairs the two copies are given **different cell types**. We kept one copy of each, which removed 234,737 duplicate rows. Our downloaded slices for H20.33.015, H21.33.031 and H21.33.040 are among the affected ones.
- **Renumbered cells.** In two of our downloaded slices, from H21.33.006 and H21.33.012, the cell numbers in the label file do not match the numbers in our transcript files at all. We matched those cells by position instead: 99.5% and 93% of labelled cells matched. Any other part of the project that joins labels by cell number gets **no labels** for these two donors.

**What this cannot tell us.**
- **CAA is mixed up with other things.** 5 of the 10 CAA donors carry APOE4, against 1 of 17 controls. CAA donors also have somewhat more Alzheimer's change, and their cells have fewer genes detected (median 96 vs 130). We adjusted for these where we could, but with 27 people the adjustment is shaky.
- **The CAA score covers the whole brain, not these slices.** We don't know whether the vessels in these exact slices carry amyloid.
- **We only see cell bodies.** These are cell labels and positions in a thin slice. We cannot see vessel walls, amyloid, or whether a vessel is damaged.
- **Large surface vessels are probably missed.** The vessels most affected by CAA sit on the brain surface, and they are probably under-sampled here.
- **Immune cells are only partly covered.** T cells are not in the gene panel, so the "cytotoxic T cells around CAA vessels" idea cannot be tested.

**What would make this stronger:** more donors (SEA-AD's other brain region, or another spatial dataset), a direct amyloid stain on the same slices, and the Laminar neighbourhood analysis (hypothesis 4) to look at more than cell counts.

## Figures
| File | What |
|---|---|
| `fig1_vessel_composition.png` | vessel cell types as % of all cells, and wall cells per endothelial cell, per donor (hypothesis 2) |
| `fig2_immune_near_vessels.png` | microglia / monocyte enrichment within 20 and 50 um of vessel cells, and distance curves (hypothesis 1) |
| `fig3_depth_upper_vs_deep.png` | upper vs deep cortex per donor, with two depth definitions (hypothesis 3) |
| `fig4_confounds.png` | ADNC, Braak, APOE4, cells per donor, vessel label confidence, depth-proxy check |
| `fig5_qc_label_retention.png` | label retention per section and by group, which cell types were dropped, and whether measures follow retention |

## Technical details

**Data.** `data\sea-ad-reference\SEAAD_MTG_MERFISH.2024-12-11.h5ad`, opened backed. There are 1,887,729 rows and 27 donors (17 "Not identified", 4 Mild, 6 Moderate; no Severe in this file), across 69 sections. `obsm["spatial"]` equals `X_spatial_raw` and is in micrometres. We checked it against transcript `global_x`/`global_y` for 926 cells in section 1194111462: the median distance from the labelled position to the cell's median transcript position was 1.2 um.

**De-duplication.** Sections 1296199271/76/81 (H20.33.015), 1296199298/308 (H21.33.040) and 1296510469/477 (H21.33.031) each hold two rows per Cell ID, at identical positions. One row has whole-number "Genes detected" and the other has fractional values. The two rows disagree on Supertype in 28–34% of pairs and on Subclass in 8–12%. Layer and depth annotation sit only on the whole-number copy, which is the one we kept. After this, 1,652,992 cells remain. Details are in `duplicates.csv`. Before de-duplication, the vessel/microglia label pairs at the same position produced fake "0 um from a vessel" microglia.

**Cell groups.** Vessel cells are Supertypes Endo_1/2/3 (endothelial), Pericyte_1 and Pericyte_2-SEAAD (pericyte), SMC-SEAAD (smooth muscle) and VLMC_1. Immune cells are the Subclass "Microglia-PVM", as specified. This subclass contains a large "Monocyte" supertype (40,602 rows before de-duplication), so we also report results without monocytes (`mg_*`) and for monocytes alone (`mono_*`).

**Measures** are computed per donor, pooling that donor's sections, and are all ratios within labelled cells:
- `frac_*`: % of all labelled cells.
- `peri_per_endo` and `smc_per_endo`: counts +0.5 / counts +0.5.
- `*_enrich_R`: P(type | non-vessel cell within R um of the nearest vessel-cell centroid) / P(type | non-vessel cell further away). This uses cKDTree per section, with R = 20 and 50.
- `mg_dist_ratio`: the median nearest-vessel distance of microglia divided by that of the other non-vessel cells.

Ratios are analysed on the log2 scale. The `median_caa` and `median_ctrl` columns in `results.csv` are on that same scale for ratio measures (see the `scale` column).

**Depth.**
- *Annotated layers.* SEA-AD's "Layer annotation" and "Depth from pia" exist for only about 16% of cells: a hand-drawn column in each section. We used upper = L1 + L2/3 and deep = L5 + L6.
- *Neighbour proxy for all cells.* For each cell, we took the share of L2/3 IT neurons among L2/3 IT + deep excitatory neurons (L5 IT, L5 ET, L5/6 NP, L6 IT, L6 IT Car3, L6 CT, L6b) within 200 um. Cells need at least 10 such neurons. The proxy is upper if this share is 0.25 or more.
- *Proxy check.* On 267,037 annotated cells, the proxy's Spearman correlation with depth is −0.79, and it separates L1–3 from L5–6 with essentially 100% balanced accuracy. Layer-4 cells, which were not part of the calibration, get split between the two bins.
- *Test.* Per donor, delta = log2(upper / deep), compared between groups.

**Statistics.** The donor is the unit of analysis: n = 27, with 10 CAA and 17 without. For each of the 21 measures we ran three tests, for 63 tests in total:
- Mann-Whitney U, CAA (mild + moderate) vs none. The effect size is the rank-biserial correlation, positive meaning higher in CAA.
- Spearman correlation with CAA as an ordered score (0/1/2), with a bootstrap 95% confidence interval over donors (2,000 resamples).
- Ordinary least squares: y ~ CAA_any + ADNC (0–3) + age ("90+" counted as 90) + male + APOE4, reporting the CAA coefficient with its t-based 95% CI. With 21 residual degrees of freedom and CAA–APOE4 Spearman ρ = 0.51, this model is fragile.

The mean difference (CAA − none) also comes with a bootstrap CI, resampling donors within groups. Benjamini-Hochberg correction is applied across all 63 p-values. Robustness columns (`sens_*`) are not part of that correction family:
- the model without APOE4;
- Mann-Whitney without the 3 donors that had duplicated sections;
- the worst Mann-Whitney p when any one donor is left out;
- Spearman correlation with median genes per cell.

**Key numbers** (`results.csv`):

| Measure | CAA | none | effect (95% CI) | p (MW) | q | adjusted p | notes |
|---|---|---|---|---|---|---|---|
| endothelial % | 4.08 | 4.77 | −0.72 pp (−1.49, +0.14) | 0.06 | 0.47 | 0.12 | p from leaving one donor out goes up to 0.11 |
| smooth muscle per endothelial | 0.056 | 0.042 | ×1.27 (×0.95, ×1.64) | 0.04 | 0.44 | 0.40 | ρ with median genes −0.65: tied to data quality |
| pericytes per endothelial | 0.66 | 0.61 | ×1.12 (×0.98, ×1.28) | 0.18 | 0.66 | 0.17 | opposite direction to hypothesis 2 |
| microglia within 20 um (×) | 1.99 | 1.98 | log2 −0.06 (−0.33, +0.23) | 0.41 | 0.75 | 0.71 | ~2× enrichment in both groups |
| microglia within 50 um, upper − deep | +0.11 | +0.03 | log2 +0.11 (+0.02, +0.20) | 0.04 | 0.44 | 0.03 | without the duplicated-section donors p = 0.01; p from leaving one donor out goes up to 0.09 |
| pericytes per endothelial, upper − deep (annotated) | −0.15 | +0.11 | log2 −0.24 (−0.49, +0.01) | 0.09 | 0.51 | 0.001 (q 0.08) | depends on the model; p from leaving one donor out goes up to 0.18 |

**Confounds** (`confounds_*.csv`, fig4):
- ADNC median 2 vs 1 (p = 0.08).
- APOE4 in 5/10 vs 1/17.
- Braak, age, sex and dementia are similar.
- Sections per donor: 3 vs 2.
- Cells per donor: similar, with a median of 59k vs 54k.
- Median genes per cell: 96 vs 130 (p = 0.15).
- Supertype confidence of vessel cells: endothelial 0.37 vs 0.37 (p = 0.90); mural 0.51 vs 0.51 (p = 0.35); VLMC 0.44 vs 0.42 (p = 0.09); Microglia-PVM 0.46 vs 0.42 (p = 0.05).
- All 10 CAA donors are among our 18 downloaded donors. 9 of the 17 controls are not.

**Label-retention QC** (`qc_*.csv`, fig5).
- *Retention.* Retention = labelled cells / cellpose cells with cell_id ≠ −1 in our 18 transcript CSVs. We extracted per-cell counts and centroids once, cached in `cellpose_counts\*.npz`, 35 MB. Labelled cells were matched by Cell ID. For sections 1175046718 and 1174511265, whose IDs do not overlap, we matched mutual nearest centroids within 5 um: 49 and 1,056 labelled cells were left unmatched.
- *Retention by group.* Median retention was 0.50 in both groups (Mann-Whitney p = 0.46), with a range of 0.18 to 0.78. Labelled cells per section across all 69 sections are similar too (median 20.7k vs 20.9k).
- *Which cell types were dropped.* For each type we built a marker rule from the 2 most type-specific panel genes, with the threshold set by Youden's index on labelled cells:
  - endothelial: PALMD+NOSTRIN ≥ 2 (sensitivity 0.89, false-positive rate 0.08);
  - mural: DCN+EBF1 ≥ 2 (0.94, 0.06);
  - VLMC: SNTB1+DCN ≥ 3 (0.90, 0.08);
  - Microglia-PVM: CTSS+CD74 ≥ 6 (0.86, 0.13).

  The rules were calibrated within transcript-count bins (0–15, 15–30, 30–60, 60–120, 120+). The share in unlabelled cells was estimated as π = (observed − fp) / (sens − fp), clipped to 0–1. Applied back to labelled cells, the estimator is off by a median of 1.3 percentage points for endothelial cells and 2.1 for microglia, so the estimates are rough.

  The estimated shares among dropped cells:
  - endothelial: 0.8% (vs 4.2% among kept cells);
  - mural: 8% (vs 2.9%);
  - VLMC: 4.6% (vs 0.6%). The mural and VLMC rules share DCN, so their dropped-cell figures are the least reliable.
  - microglia: 6.8% (vs 8.9%).

  The dropped-minus-kept difference does not differ by group for any type (p = 0.15 to 0.76).
- *Section-level check* (18 sections, one per donor, `qc_section_sensitivity.csv`). Pericyte % among kept cells falls as retention rises (ρ = −0.58, p = 0.01). Endothelial % does the same, more weakly (ρ = −0.34). The microglia enrichment measures do not follow retention (ρ = 0.11 and 0.31). Adding retention to a model y ~ CAA + retention changes no conclusion. Endothelial share with the dropped cells added back: CAA vs none p = 0.24.
- *Conclusion.* QC loss is uneven between sections, but similar between groups, and not tilted against vessel or immune cells in CAA. It adds noise to the composition shares. It is unlikely to create the group differences above, and it cannot be ruled out as a contributor to the small endothelial-share difference.

**Not done / open.**
- No senior review of this side analysis.
- The depth proxy uses neurons, so white matter is excluded from the depth split.
- Leptomeningeal vessels are probably under-sampled.
- The marker-based estimate for dropped cells is rough.
- statsmodels is not installed, so OLS is done by hand with numpy.
