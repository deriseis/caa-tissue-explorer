# Vessel-niche analysis

Script: `pipeline\vessel_niche.py` (written 2026-12-22; **review 7 (2026-12-22): no critical, high or medium issues; final for real tiles**). Labels come from the shared loader `pipeline\labels.py`. It runs **after** the overnight Laminar tile run (`pipeline\run-tiles.ps1`). Results are leads, not findings. Rules are frozen as pre-specified below.

```
cd <project root>
<laminar-python> -I pipeline\vessel_niche.py          # every finished tile -> analysis\vessel-niche\results\
<laminar-python> -I pipeline\vessel_niche.py --test   # the 400 um test crop + statistics self-test -> analysis\vessel-niche\test\
```
`<laminar-python>` = the Python of the environment where `laminar-bio` is installed.

Options: `--edge 50` (µm dropped inside each tile edge), `--maxd 0.08` (sensitivity pass), `--perms 9999` (donor-label permutations, shared by every test; a full run refuses fewer than 4,999), `--allow-partial` (run although tiles are missing; the primary is then PROVISIONAL), `--out <folder>`. Processor only, 2 threads. A full run takes minutes.

## Pre-specified primary test (written 2026-12-22, before any full run)

Written before the analysis has seen real tile results: on 2026-12-22 no tile had finished (`results\tiles` did not exist yet). This test is decided now and will not be changed after the run.

- **Question:** does the tissue around vessels (the *niche*, 16–64 µm from the nearest labelled vessel cell) differ from far tissue (≥ 64 µm) more, or differently, in CAA donors than in controls?
- **Unit:** 16 µm bins (`bins`), all finished tiles, vessel positions from the SEA-AD labels.
- **Feature per donor and depth:** niche-minus-far = u_niche − u_far, where u is the unit vector of the summed Laminar states of the band (16–32 + 32–64 µm summed; far = 64–128 + > 128 µm).
- **Statistic:** for each depth (UPPER, DEEP), the squared Euclidean distance between the CAA mean and the control mean of that feature; the two depths are **added into one number**. A donor with only one depth (H21.33.012 has deep tiles only) contributes to that depth only.
- **Null:** the same donor-label permutation applied to both depths (a donor keeps one label across depths), 9,999 random permutations, p = (k + 1) / (9,999 + 1).
- **Groups:** CAA = Overall CAA Score Mild/Moderate/Severe (10 donors), control = Not identified (8).
- **Threshold:** p < 0.05. It becomes a **lead** only if it also holds (p < 0.05) under each Freedman–Lane covariate pass (ADNC, APOE4, retention, log molecules per tile) **and** with the label-free vessel map. Every other test is secondary.

**Secondary tests** (same permutations): every other combination of unit (bins, cells) × depth (upper, deep, both) × feature (niche−far, vessel−far, niche, vessel, far, niche excess, vessel excess) in the main pass. They share one family-wise p (min-p method, Westfall–Young, below). A secondary result is a lead only under the same conditions as the primary. The leave-pair-out probe AUC is **descriptive only**: it has no p-value.

**Amendment, 2026-12-22 (review 5, M-2; written before any real tile exists; the text above is unchanged).** The run that spends the primary test is pinned to: **all 69 tiles in the `tiles.json` files** (or, if some tiles fail for good, a dated list of those failed tiles written here *before* the run), `--edge 50`, permutation seed 0 (fixed in the code), `--perms 9999`. The script enforces this. With tiles missing it refuses to run unless `--allow-partial` is given. Any run with missing tiles, another edge, other permutations, or a primary with fewer than 2 depth blocks labels the primary `primary-PROVISIONAL` (also in `primary.txt`) and computes no `lead`. Such a run does not spend the primary test. In the code: `PINNED` (edge, perms), `EXPECTED_TILES = 69` (a different count in `tiles.json` makes the run provisional), and `DECLARED_FAILED = ()` (tile names declared failed for good; the run is provisional only if the missing tiles differ from this list, and it refuses without `--allow-partial` if a missing tile is not on it). Declared failed tiles (none so far):
- *(none, 2026-12-22)*

**Amendment 2, 2026-12-22 (review 6, M-1; written before any real tile exists; the text above is unchanged).** A lead (primary or secondary) also needs p < 0.05 under an **exact stratified permutation within ADNC levels** (`p_strat_ADNC`) and **within APOE4 status** (`p_strat_APOE4`): donor labels are only shuffled among donors with the same level, with the same statistic as the unadjusted test. Unlike Freedman–Lane it assumes nothing about linearity. This only makes the lead rule stricter. The permutations come from a separate random stream (seed 1), so the primary's own permutations and p-value are unchanged.

## The method in plain words

1. **Find the vessels, two ways.** (a) SEA-AD has labelled most cells in these sections. We take the cells it calls endothelial (vessel lining), pericyte, smooth muscle and VLMC, across the **whole section**, so a vessel just outside a tile still counts. (b) A label-free map, used as a required check: any 8 µm square with at least 3 molecules of the vessel genes EBF1, NOSTRIN or DCN counts as a vessel point. A result has to hold with both maps.
2. **Cut the tissue into small squares.** Each tile is the inner 500 × 500 µm square. The 100 µm halo is dropped, and so is a further 50 µm band along each edge, where Laminar has less context. What remains (400 × 400 µm, 0.16 mm²) is cut into 16 µm squares ("bins"), about the size of one cell.
3. **Measure how far each square is from a vessel.** Each square goes in one of five bands: 0–16, 16–32, 32–64, 64–128 or more than 128 µm. These are grouped three ways:
   - **vessel (0–16 µm):** mostly the vessel cell itself. Reported, but labelled as "vessel cell", not as neighbourhood.
   - **niche (16–64 µm):** the tissue around the vessel. This is the main question.
   - **far (≥ 64 µm):** the comparison tissue.
4. **Describe each group per donor.** Laminar gives every square a 1024-number "state". States add up, so all the squares in a group can be summed into a single fingerprint. This is done per donor, separately for UPPER and DEEP cortex, with that donor's tiles pooled.
5. **How different is near-vessel tissue from far tissue, within a donor?** Cosine distance between fingerprints. Small groups look different by chance, so the same distance is also computed after moving the "vessels" to random places in the same tile (same number of points, 50 times). That keeps the tissue's patchiness, which a simple shuffle of squares would destroy. What counts is the distance **above** that floor ("excess").
6. **Do CAA brains differ from controls?** One pre-specified main test (above), then secondary tests with a correction for how many were run.
7. **Could something else explain it?** Each test is repeated four times, each time removing the effect of one other difference between the groups: Alzheimer's stage (ADNC), APOE4, how many cells SEA-AD kept ("retention"), and how many molecules a tile has. A result counts only if it survives all four, and the label-free vessel map.
8. **Which genes?** For each gene, how much more common it is near vessels than far away, compared between CAA and controls. Only genes with enough molecules are tested.
9. **Sensitivity passes:** tiles with a weaker depth match removed (d > 0.08); the three lowest-quality donors removed (H21.33.025, H21.33.028, H21.33.013); and donors whose labels match their cells poorly removed, for both bins and cells (H21.33.012 is expected to be the only one). This last pass matters for bins too, because H21.33.012's low retention gives it high leverage in the retention covariate pass.
10. **Second unit: whole cells.** The same analysis on labelled **non-vessel** cells, each placed by its distance to the nearest vessel point.

## What the test showed (`test\`, 2026-12-22, after the review-4 changes)
One 400 µm crop of a control donor (H20.33.001), offsets-8 field, no halo. Analysed box 300 × 300 µm (0.09 mm²). **A pipeline check, not a result.**
- **Labels:** 154 cells matched by Cell ID, median 1.16 µm between label position and Laminar's molecule centroid. Retention: 78 of 88 cells with ≥ 20 molecules are labelled (89%).
- **Vessel maps:** 5 labelled vessel cells and 10 label-free marker squares inside the box; 64% of marker squares sit within 16 µm of a labelled vessel cell. Vessel-gene molecules: 1,200 per mm², 21.6 per labelled vessel cell.
- **Bands (bins, labels map):** the vessel band (0–16 µm) sits at cosine distance 0.24 from far tissue; the niche bands 0.023 and 0.015. With the label-free map the vessel band is at 0.43.
- **Floors (pseudo-vessel re-centring):** vessel band floor 0.099, so the excess is +0.14; niche floor 0.021, against an observed 0.014 (excess −0.007). In this crop the niche looks no more different from far tissue than tissue around random points does.
- **Genes in the vessel band:** DCN, EBF1, LAMA4, NOSTRIN, DLC1, CDH6 enriched, as expected for fibroblast, endothelial and basement-membrane genes.
- **Cells:** the 0–16 µm band holds 1 non-vessel cell. It will be thin in real data too, so a donor with an empty 0–16 µm cell band is dropped from the vessel-band tests only (it is still used for the niche tests).
- **Statistics self-test (synthetic donors, one donor missing at one depth; after review 5):** no effect: primary p = 0.62 (Freedman–Lane 0.72); planted effect: p = 0.001 (Freedman–Lane 0.036, with a covariate that partly tracks the group); an effect carried entirely by a covariate: unadjusted p = 0.001 but Freedman–Lane p = 0.996, as it should be. Family-wise p was never below raw p.
- **Calibration (after review 5; synthetic cohorts of 10 CAA + 8 controls with one donor missing at one depth, 300 cohorts × 1,999 permutations each; script kept outside the project).** The target is 5% everywhere:
  - *No effect at all:* the primary gave p < 0.05 in 2.3% of cohorts, and at least one secondary family-wise p in 4.7%. Freedman–Lane on the primary came out at 4.7% (ADNC), 3.7% (APOE4), 5.3% (retention) and 5.0% (log molecules), and 5.4% across the 21 bins tests the harness runs (1 primary + 20 secondaries; the real family has 41 secondaries over bins and cells). Without correction, at least one secondary raw p fell below 0.05 in 38%. (These runs used a continuous ADNC; the review-6 run below uses 3 levels.)
  - *A covariate that tracks CAA and drives the features linearly:* Freedman–Lane on that covariate gave 5.2% across the 21 bins tests (3.7% on the primary alone, a single test), so it removes a linear confound as intended. Unadjusted, at least one secondary family-wise p fell below 0.05 in 56%, which is why a lead must survive the covariate passes.
  - *The same covariate, but acting before the unit-vector normalisation (so non-linearly):* Freedman–Lane on the primary gave 17% (12% across the 21 bins tests). That run used a continuous ADNC that tracked CAA strongly; review 6 judged it unrealistic for this cohort (real ADNC has 3 levels and barely differs between the groups).
- **Calibration after review 6 (same harness, 300 cohorts × 1,999 permutations; ADNC now 3 levels, APOE4 binary and more common in CAA, as in the cohort; never driving the features unless stated):**
  - *No effect at all:* primary 2.7%; at least one secondary family-wise p 2.3%; Freedman–Lane on the primary 5.0–6.0% for the four covariates (4.8% across the 21 bins tests); **stratified permutation** on the primary 3.7% (ADNC) and 3.0% (APOE4), and 3.6% / 3.8% across the bins tests. The stratified tests are slightly conservative, as expected with few, coarse strata.
  - *ADNC (3 levels) tracks CAA and drives the features before normalisation:* unadjusted, the primary gave 25% and some secondary family-wise p 59%. Freedman–Lane on ADNC 5.7% (primary) and 5.7% (bins tests); stratified on ADNC 2.0% (primary) and 2.9% (bins tests). Both gates hold the line here. Stratifying on APOE4 does not remove an ADNC confound (20%), which is why a lead needs every gate.
  - *Same, acting linearly:* Freedman–Lane on ADNC 5.0% (primary), 5.2% (bins tests); stratified on ADNC 4.0% and 3.3%.
- **Full-run code path:** checked on fake donors (bins and cells bootstrapped from the test crop, with the real cohort's tiles, labels and covariates; output kept outside the project), with 9,999 permutations. Every pass, table and figure ran; no lead on this noise; primary p = 0.47. Guards checked: `--perms 999` is refused; a missing tile is refused without `--allow-partial`; with it, the primary is `primary-PROVISIONAL` and no lead is computed.
- **Real label matching per tile** (cellpose centroids in each tile box, outside Laminar): every section matched with median offset 0.7–1.7 µm. H21.33.006 and H21.33.012 matched by position. Share of cells with ≥ 20 molecules that carry a label: 71–96% per tile, except H21.33.012 at 49–50% (flagged; deep-2 has only 38 such cells).

## Technical spec

**Inputs**
- For each tile: `results\tiles\<section>-<tile>\{field.npz, DONE}`. A tile is used only if both exist.
- `data\sea-ad-mtg-*\tiles\tiles.json`: tile box (`x_um`, `y_um`, 500 µm) and covariates (molecules, MOG/CD74 shares, `profile_distance`).
- Labels via `pipeline\labels.py` from `data\sea-ad-reference\SEAAD_MTG_MERFISH.2024-12-11.h5ad`:
  - **Duplicates (C1):** sections 1296199271/76/81, 1296199298/308 and 1296510469/477 list every Cell ID twice. The copy with whole-number "Genes detected" is kept, and one row per (section, Cell ID) is asserted.
  - **Renumbered sections (C2):** when fewer than 50% of the labelled cells inside the tile find their Cell ID among the Laminar cells, cells are matched by mutual nearest neighbour within 5 µm (label position ↔ Laminar molecule centroid). This applies to 1175046718 (H21.33.006) and 1174511265 (H21.33.012).
  - **Frame check (M4):** every match warns if the median label-to-centroid distance is ≥ 2 µm.
  - Matched cells, method and offset are printed per tile and written to `tile-qc.csv`.
- **Missing tiles:** the expected list is every tile in every `tiles.json` (69). Every unfinished tile is printed with its reason and written to `tiles-status.csv`. With 0 finished tiles the script prints the list and stops.

**Units, vessel maps and bands**
- Bins: `Field.query(bins=16)`; kept if the whole 16 µm square lies inside `[x+edge, x+500-edge] × [y+edge, y+500-edge]`.
- Cells: `Field.query(by="cell_id")`, labelled, not vessel, molecule centroid inside the box.
- Vessel map "labels": supertypes Endo_1/2/3, Pericyte_1, Pericyte_2-SEAAD, SMC-SEAAD, VLMC_1, whole section. Vessel map "markers" (label-free): 8 µm lattice squares (`Field.query(bins=8)`) with ≥ 3 EBF1 + NOSTRIN + DCN molecules, from the tile field (tile + 100 µm halo; the analysed box is ≥ 150 µm from the field edge, so a band ≤ 128 µm is never cut short).
- Distance: unit centroid to the nearest vessel point (cKDTree). Bands: 0–16, 16–32, 32–64, 64–128, > 128 µm. vessel = 0–16, niche = 16–32 + 32–64, far = 64–128 + > 128.

**Aggregation**
- Per tile and band: summed `obsm["sum"]` (S, 1024-d), `n_transcripts`, unit count, gene counts.
- **Pseudo-vessel floor (M2):** 50 times per tile, the vessel points are replaced by the same number of random occupied 16 µm bins of the field, distances and bands are recomputed, and the vessel/niche/far sums are kept. The seed is the tile's index in the `tiles.json` order. Per donor-depth, the floor is the median cosine distance over the 50 re-centrings (sums pooled across tiles per repetition).
- Per (donor, depth target) all sums are added. Embedding = S / ‖S‖.

**Per-donor table** (`donors.csv`): covariates; `n_tiles`; `log_molecules_per_tile`; **`retention`** (labelled cells ÷ cells with ≥ 20 molecules in the box); **`vessel_marker_molecules_per_mm2`** (EBF1 + NOSTRIN + DCN molecules in the box ÷ box area); **`marker_molecules_per_labelled_vessel_cell`**; labelled vessel cells and label-free vessel points per mm² (box area = 0.16 mm² per tile); `cosdist_<band>_far`; `cosdist_{vessel,niche}_far`, `_floor` and `excess`; units and molecules per band.

**Donor mask (M3).** One donor set per pass × unit × depth, used by every test and the gene tables: known group, and molecules in the niche and far bands. Tests built on the 0–16 µm band also need molecules there (only the cells unit ever lacks them). Every dropped donor is printed with its reason, and `stats.csv` lists `donors_used` and `donors_dropped` (with reasons) for each test.

**Group statistics** (`stats.csv`, one table for the whole run)
- **Statistic:** the sum over the test's depths of ‖mean_CAA − mean_control‖² (vector features), or of the squared difference in mean ranks (the scalars `niche excess`, `vessel excess`; a Mann-Whitney-type test).
- **Permutations:** 9,999 random donor-label permutations, drawn once and shared by every test. Exact enumeration is not used: with 10 vs 8 donors there are C(18, 10) = 43,758 labellings, more than the permutations (the old exact branch never ran, so it was removed).
- **Family-wise p (`p_FWER`)** for the secondary tests of the main pass: min-p method (Westfall–Young) on the shared permutations. Each statistic is first turned into its permutation p-value among all 10,000 rows (observed included), because a 1-d rank statistic and a 1024-d distance have very differently shaped nulls. The family-wise p is the share of rows whose smallest p is at least as small.
- **Freedman–Lane (`p_FL_<covariate>`)**, one covariate at a time (ADNC as 0–3, of which this cohort has levels 1–3; APOE4 0/1; retention; log molecules per tile), main pass only. Per depth: residualise the features (r) and the group labels (g) on [1, covariate]. Permute g with the shared donor permutation, re-residualise it on [1, covariate] (W), and take ‖W r‖² / (‖W‖² ‖g‖²). The statistic is the sum over depths; row 0 (no permutation) is the observed value. When a depth lacks a donor, the permutation is followed along its cycle past the missing donor ("splice"), so the donors present at both depths keep the same pairing at both depths. (The first version restricted the permutation's order to each depth and did not re-residualise; review 5 measured 9–13% false positives at a nominal 5% with it.)
- **Sensitivity passes** (raw p): `sensitivity-d0.08`, `label-free-vessels`, `drop-worst-quality`, `without-low-match` (bins and cells; donors with any tile labelling < 70% of its cells with ≥ 20 molecules). A depth left out of a test (a missing scalar such as an empty floor, or < 2 donors per group) is named in that row's `note`.
- **Stratified permutation (`p_strat_ADNC`, `p_strat_APOE4`)**, main pass only: the unadjusted statistic, with donor labels permuted only within ADNC levels (or APOE4 status); donors with a missing level share one "nan" stratum (their Freedman–Lane p is then missing, so no lead is possible). 9,999 permutations from a separate stream (seed 1). A test whose Freedman–Lane p cannot be computed (covariate missing, or it explains the group fully) says so in `note` and cannot be a lead.
- **`lead`** (main pass): p (primary) or p_FWER (secondary) < 0.05, **and** all four p_FL < 0.05, **and** both p_strat < 0.05, **and** p in the label-free pass < 0.05.
- **Linearity diagnostic (label-blind):** per depth, the median pairwise cosine distance between donors' niche unit vectors and between their far unit vectors (`spread_*` in `donors.csv`, and in `primary.txt` for the main bins pass). Small spreads mean the unit-vector normalisation is close to linear across the cohort, so Freedman–Lane's linear adjustment is adequate. Not computed in a PROVISIONAL run (see the amendment).
- **Frame flag:** a tile whose labels sit a median ≥ 2 µm from the Laminar cells gets `offset_flag` in `tile-qc.csv` and a printed FLAG line.
- **Probe AUC** (`probe_AUC_descriptive`, single-depth vector tests): leave-pair-out difference-of-centroids classifier. Descriptive only. Per-donor scores are in `probe-scores.csv`.

**Genes** (`genes.csv`, per pass and unit): measures `log2 niche/far`, `log2 vessel/far` and `niche share`, CAA vs control by Mann-Whitney, with BH within depth × measure. Only genes with ≥ 10 band + far molecules in ≥ 80% of the mask's donors are tested; Blank probes are left out. Pseudo-count per gene = 0.5 × number of genes × the gene's cohort share (band + far), so a gene seen in neither band can no longer show a fake 5× enrichment.

**Outputs** (`analysis\vessel-niche\results\`): `tiles-status.csv`, `tile-qc.csv`, `stats.csv`, `primary.txt`, and per `<pass>\<unit>\`: `donors.csv`, `band-sums.npz`, `genes.csv`, `probe-scores.csv`, `summary.png`. The test writes `test\test-bands.csv`, `test-genes-near-far.csv`, `test-summary.txt` and `test-bins.png`.

## Design decisions and why
- **Donor = unit.** Tiles from one donor are not independent (review 1, H3), so every test runs on donor rows.
- **Summed states, not averaged bin vectors.** Laminar states add up exactly (S(A∪B) = S(A) + S(B)), so a band embedding *is* Laminar's embedding of that region.
- **0–16 µm is the vessel cell (review 4, H1).** It is kept as its own "vessel" result, and the neighbourhood question uses 16–64 µm.
- **One primary test, written down first (H2).** With 40+ tests on 18 donors, only a pre-specified test or a family-wise-corrected one can be read.
- **Pseudo-vessel floor, not a bin shuffle (M2).** Shuffling bins ignores that neighbouring bins are alike, so it understated the floor.
- **Freedman–Lane per covariate (H3).** The CAA donors differ in ADNC, APOE4 and data quality. With 18 donors only one covariate can be removed at a time, so a lead has to survive each.
- **Label-free vessel map (H4).** Retention differs between donors. A vessel map that does not depend on SEA-AD's labels checks that the result is not a labelling artefact.
- **Leave-pair-out probe, descriptive.** Leave-one-out AUC is biased low on small samples. The probe has no p-value now, so it cannot become a second primary test.

## Uncertain / known limits
- **Labels cover most, not all, cells.** In the tile boxes, among cells with ≥ 20 molecules, 76–91% carry a SEA-AD label per donor (review 4); CAA 86.3% vs control 86.7% (p = 0.46). Per tile it is 71–96%, except H21.33.012 (49–50%), which is flagged and has a cells pass without it. Unlabelled vessel cells make some distances too long. The label-free vessel map and the retention covariate address this.
- **Arteries vs capillaries are not separated.** CAA affects arterioles and leptomeningeal arteries, while capillary endothelium makes up most vessel cells. A split by vessel type is the next step.
- **The pial surface and leptomeningeal vessels are excluded** by the tile rules (review 1, H1), and that is where CAA is strongest.
- **There is little power.** 9–10 vs 8 donors per depth: only large effects can reach p < 0.05.
- **Confounds** are removed one at a time, never all together (too few donors), and only **linearly**. The features are unit vectors, so a covariate acting on the raw tissue can act non-linearly on them. In a strong, continuous version of such a confound the Freedman–Lane gate leaked 17% instead of 5%. For ADNC and APOE4 the lead rule therefore also needs an exact within-level permutation, which makes no linearity assumption (amendment 2); with a 3-level ADNC both gates held near 5% or below. Retention and molecule count are continuous and are still adjusted only linearly. The `spread_*` diagnostic shows how far from linear the normalisation is across the real donors.
- **The pseudo-vessel floor ignores vessel clustering.** The random points are spread uniformly over occupied bins, while real vessel cells cluster along vessels. The floor is therefore a rough size of chance, not an exact null; the group tests do not depend on it except through the `excess` scalars.
- **The label-free pass is not fully label-free for cells.** It moves the vessel *positions* to the marker map, but the cells unit still uses SEA-AD labels to choose which cells are non-vessel cells.
- **The label-free map is noisier.** In the test crop 64% of marker squares were within 16 µm of a labelled vessel cell. Some marker squares are fibroblasts or other DCN/EBF1-expressing cells, and small vessels without a 3-molecule square are missed.
- The Laminar embedding is the model's own representation. Directions in it have no built-in biological meaning; the gene tables are the readable part.
