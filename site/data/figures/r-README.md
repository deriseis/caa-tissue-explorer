# Data behind the R figures

One CSV per figure, header row first. All values are copied from the study's saved outputs; nothing is simulated.

| File | Figure | Source |
|---|---|---|
| r1-null-hist.csv | R1 shuffle test | The 9,999 shuffled gaps, re-drawn at full precision from `analysis/vessel-niche/results/all-tiles/bins/band-sums.npz` with the pipeline's statistic and seed 0 (reproduces gap 0.006416, shuffled median 0.008227, p = 0.7378 exactly). 50 bins of 0.0005; the last three rows are the real gap, the shuffled median and p. |
| r1-gates.csv | R1 "every way we re-ran it" | The study's gate results: primary p, four Freedman-Lane adjustments, two stratified permutations, label-free vessel map, family-wise p of the 41 secondary tests. |
| r2-falloff.csv | R2 distance fall-off | `donors.csv` in the same results folder: cosine distance of each band to far tissue (≥ 64 µm) and the random pseudo-vessel floors, one row per donor and depth (35 rows). |
| r2b-floor.csv | R2b signal above random spots | Same 35 rows: band-to-far distance, its random floor, and their ratio. |
| r3-donors.csv | R3 the 18 donors | SEA-AD donor metadata as used by the study (CAA score, ADNC, Braak, APOE4, age, sex) plus squares analysed per depth. |
| r4-bands.csv | R4 rings to scale | Molecules of the explorer's 256 µm region (donor H20.33.001, upper square 1) counted by distance to the nearest SEA-AD vessel cell of the section, per molecule. |
