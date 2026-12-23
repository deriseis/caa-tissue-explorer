# Findings so far (living document)

Plain summary first, evidence after. Status as of 2026-12-22, after the primary run and review 11.
"Finding" here means something we checked and can reproduce. The pre-specified
CAA comparison has run on all 69 tiles (section 8): no difference detected.

## 1. Laminar: the single-placement setting leaves a grid pattern; 8 placements remove it

**In plain words:** Laminar processes tissue through a hidden grid. With one placement of that grid (the fastest setting,
and the paper's protocol according to Laminar's release notes), the grid shows up in the maps like a screen door over a photo. Averaging 8 shifted
placements (Laminar's own default) removes it. All our real tiles use 8 placements.

**Evidence:**
- Test crop (400 um, control donor H20.33.001): share of fine-scale (8 um bin) embedding variance explained by
  position within the grid period, offsets 1 vs offsets 8 vs shuffled null: 0.756 / 0.164 / 0.148 (128 um period);
  0.308 / 0.044 / 0.038 (64 um). Confirmed by a separate review (review 2). Mechanism: quadtree tile grid (16-128 um levels
  inside the 1024 um window).
- Real tiles (offsets 8), check `pipeline\check_grid_artifact.py`, 128 um period:

  | Tile | Observed | Shuffled null |
  |---|---|---|
  | H20.33.001 upper-1 | 0.053 | 0.053 |
  | H20.33.004 upper-1 | 0.052 | 0.051 |
  | H20.33.012 upper-1 | 0.074 | 0.075 |
  | H21.33.006 upper-1 | 0.096 | 0.092 |

  **All 69 tiles** (2026-12-22 13:40, `results\offsets-check\grid-check-all-69-2026-12-22.txt`): grid position explains at
  most 0.011 more variance than the shuffled null at 64 um (worst H21.33.025 deep-1, 0.061 vs 0.050) and at most 0.019 at
  128 um (worst H21.33.025 upper-2, 0.319 vs 0.300); some tiles fall below their null. For scale, the test crop gave 0.756
  with 1 placement (0.164 with 8; null 0.148). No grid artifact in the study's tiles.

- Laminar's release notes give `offsets=1, passes=1` as the protocol of the paper, and its config.py notes
  `OFFSETS = 8 ... (1: as the paper, Appendix C.10)`. Laminar's own default (8) avoids the pattern.

## 2. Laminar on a home PC: memory and speed

- Every tile needs about 8-10 GB of RAM on the processor, whatever its size (the 1024 um window is fixed).
- Precision: on a CPU, Laminar 1.0.1 computes in float32 whatever `--precision` says (its bfloat16 setting is
  autocast on a CUDA GPU only), and every one of the 69 fields records `precision: float32`. The runners pass
  `--precision bfloat16`, which has no effect on a CPU. During the first night a run started with
  `--precision float32` went past 10 GB on a 150k-molecule tile and was stopped; at the time this was put down to
  precision, but given the above its cause was not isolated.
- Speed: about 13.5 min per 150k molecules on 8 threads of a 12-core desktop processor, 8 placements. Whole sections (1.8-15M
  molecules) do not fit in 32 GB; 500 um tiles with a 100 um margin do.

## 3. SEA-AD label file: two traps

File: `SEAAD_MTG_MERFISH.2024-12-11.h5ad` (sea-ad-spatial-transcriptomics, middle-temporal-gyrus/all_donors-h5ad).
- **Cells listed twice:** sections 1296199271, 1296199276, 1296199281 (H20.33.015), 1296199298, 1296199308
  (H21.33.040), 1296510469, 1296510477 (H21.33.031) list every Cell ID twice at the same position: one copy with
  whole-number "Genes detected" (carries layer/depth), one with fractional values. The copies disagree on Supertype
  28-34% of the time, Subclass 8-12%. Possibly two processing versions left in one file.
- **Renumbered cells:** in 1175046718 (H21.33.006) and 1174511265 (H21.33.012) the label Cell IDs match none of the
  transcript files' cell_id; cells can be matched by position instead (99.5% / 93% within 5 um).
- Effect: anyone joining labels to transcripts by Cell ID silently gets wrong labels (first trap) or none (second).
  Our fix: `pipeline\labels.py`. Evidence: `analysis\celltypes\duplicates.csv`, REPORT.md.
- Label retention (labelled / segmented cells) ranges 18-78% per section over all fragments, but 76-91% for real
  cells (>= 20 molecules) inside our tiles, with no CAA vs control difference (86.3% vs 86.7%, p 0.46).

## 4. Cell counts alone do not separate CAA brains (27 donors)

`analysis\celltypes\REPORT.md`. 63 tests, none survives correction (smallest q = 0.078).
- Microglia/macrophages are ~2x enriched within 20 um of vessel cells in every brain, CAA or not (1.99x vs 1.98x).
- Smooth muscle per endothelial cell slightly higher in CAA (driven by fewer endothelial cells; tracks data quality).
- Faint hint: microglia-vessel enrichment stronger in upper than deep cortex in CAA (p 0.04, q 0.44); fits the
  literature (CAA worst near the surface) but too weak to count.
- Confounds in this cohort: APOE4 (5/10 CAA vs 1/17), Alzheimer's change, data quality.

## 5. Study design protections (what guards against a false result)

- Tiles matched for cortical depth (CUX2/RORB/FEZF2 profile), white matter excluded, CAA and control balanced.
- One primary test written down and dated before any result existed; analysis rules frozen (review 7).
- A lead must pass: primary or family-wise p, four Freedman-Lane covariate adjustments, stratified permutation within
  Alzheimer's level and APOE4 status, and a label-free vessel map. Calibrated on synthetic cohorts: false-alarm rates
  2.3-6% at nominal 5%.
- Seven senior reviews before the run (`docs\reviews\`; eleven in all), each fixed until no critical, high or medium issue was left.

## 6. First mapped tile

`results\previews\tile-sea-ad-mtg-H20.33.004-1185930850-upper-1.png`: vessel cells mostly sit in a distinct
neighbourhood colour (blue/violet), i.e. Laminar separates the vessel neighbourhood without being told. One tile, one
donor: an illustration, not a finding.

## 7. Laminar picks out vessel neighbourhoods without being told (upper and deep cortex)

**In plain words:** Laminar never sees cell-type labels, yet the 14 um neighbourhood around a blood-vessel cell looks
much more like other vessel neighbourhoods than like the rest of the tissue. So it can "see" vessels, which is the
precondition for our CAA question. Not a CAA result (CAA and control squares both show it).

**Evidence** (`pipeline\check_find_similar.py`, Laminar's own `Field.query(points, radius=14)` at cell centroids,
cells >= 20 molecules, centred cosine): vessel->vessel 0.40-0.66 vs vessel->other cells -0.12 to -0.18 in H20.33.004,
H21.33.006, H20.33.015, H20.33.001; 72 of 77 vessel cells closer to other vessels; random non-vessel picks show the
reverse.

**Deep cortex confirms it** (same script, 6 deep squares, checked 2026-12-22 ~07:15): vessel->vessel vs vessel->other
H20.33.001 0.546 vs -0.147 (24/25), H20.33.004 0.364 vs -0.063 (24/26), H20.33.012 0.626 vs -0.254 (21/21),
H20.33.015 0.360 vs -0.088 (18/18), H21.33.006 0.292 vs -0.069 (7/8), H21.33.012 0.433 vs -0.082 (20/22): 114 of 120
vessel cells closer to other vessels; random non-vessel picks reverse in every square. The senior review (review 10)
reproduced the explorer's own test on all 22 squares (414 of 442 vessel cells closer to other vessels; deep squares
97 of 105, AUC 0.842; upper AUC 0.886).

## 8. The main test: no CAA difference detected in the tissue around vessels (69 squares, 18 donors)

**In plain words:** we asked whether the tissue around blood vessels (16-64 um away, a ring about 1-4 cells wide)
looks different to Laminar in brains with CAA than in brains without it. We found no difference. The pre-specified
test gave p = 0.74 (a difference this size turns up by chance about 3 times in 4), and none of the 41 follow-up
tests came close. This is a weak "no", for a reason we can measure: Laminar clearly sees the vessel cells
themselves, but once ordinary tissue is subtracted, the ring around them looks almost like any other tissue, in
CAA and control brains alike. The same measure cannot even tell upper from deep cortex. So the test could only
have caught a large, consistent change: one shared by all CAA brains and about half as big as the ordinary
brain-to-brain variation in this signal. A moderate change, or one present in only some CAA brains, would have been
missed. "No difference found", not proof that there is none: 18 donors, one brain region, a 140-gene panel, and
CAA graded per brain rather than per vessel.

**What was run** (2026-12-22, run 13:17-13:18, the first and only run of the primary; `analysis\vessel-niche\results\`,
log `analysis\vessel-niche\run-2026-12-22.log`): `pipeline\vessel_niche.py` with the pinned settings (all 69 tiles,
0 missing, edge 50 um, 9,999 donor-label permutations, seed 0). Analysis files matched their frozen SHA-256 in
`docs\analysis-plan.sha256` before the run (only run-tiles.ps1 differs; its memory-guard change is logged, and the
last two tiles were finished by `pipeline\run-big-tiles.ps1` with the same Laminar settings, see `results\tiles\STATUS.md` and `results\tiles\big-tiles.md`).

**Primary** (10 CAA vs 8 control donors, upper + deep): statistic 0.0064 vs permutation median 0.0082, **p = 0.738**.
Every gate agrees: Freedman-Lane p 0.77 (ADNC), 0.49 (APOE4), 0.79 (retention), 0.74 (molecules); stratified p 0.72
(ADNC), 0.77 (APOE4); label-free vessel map p 0.73. **Leads: none.**

**Secondary** (41 tests, bins and cells, upper/deep/both, 7 features): smallest raw p 0.072 (upper vessel-cell
excess, bins), family-wise p 0.66. Across all 210 rows (main + 4 sensitivity passes) one raw p was below 0.05 (drop-worst-quality, cells, deep,
niche excess, p 0.037). That is ordinary: the rows overlap heavily (same donors, nested measures), and with no
real effect 0 or 1 such rows turn up in about 1 run in 4.

**Why "the tool was working" (positive control):** the vessel band (0-16 um, mostly the vessel cell) sits at cosine
distance 0.07-0.73 from far tissue, above its random-point floor in all 35 donor-depth rows (median 13x the floor,
lowest 3.3x). Distance to far tissue falls off fast with distance from the vessel: medians 0.296 (0-16 um), 0.0155 (16-32),
0.0065 (32-64). The niche ring (16-64 um) beat its random floor in only 20 of 35 rows (median excess about
0.0004). Its inner half (16-32 um) does lean slightly toward the vessel signal (34 of 35 rows, about 11% of the
way; most likely vessel cells spilling into the next square), the outer half hardly at all (about 1%). As a
real-data check of the measure, the same statistic was run on upper versus deep cortex within donor: far tissue
differs strongly (p = 0.0001), the ring-minus-far measure does not (p = 0.88). So there is little vessel-specific
signal in the ring for CAA to change. This also sharpens finding 7: "picks out vessel neighbourhoods" there means
the 14 um disc around a vessel cell, i.e. mostly the vessel cell itself (the 0-16 um band here), not the wider
16-64 um ring.

**What the test could have caught** (review 11; effects planted in the real donor vectors, 1,000 simulations per
size; re-computation of the primary by a separate review step, with full enumeration of all 43,758 labellings: p = 0.740). With 80%
probability: a shift shared by all 10 CAA donors of 0.5 times the ordinary donor-to-donor spread of the ring
signal (about 0.7 times if it lies along the main axis of donor variation; 1.4 times if only half the CAA donors carry
it). 0.5 spreads is about 60% of the ring's own typical difference from far tissue, or about 8.5% of the gap
between the vessel band and far tissue. Put as tissue: the CAA ring would have had to look about 13% like the
vessel band, roughly four times what it does now. A change in how variable CAA brains are, without a change in
their average, would not be caught at all. With no planted effect the test fired 4.7% of the time (target 5%).

**Limits:** 18 donors (80% power only for a shift of about half the donor-to-donor spread shared by all CAA brains; see above);
middle temporal gyrus only; SEA-AD's 140-gene MERFISH panel (few vessel-wall and amyloid-response genes);
CAA is one overall score per brain, so vessels with and without amyloid are mixed; Laminar's 16-64 um signal is
weak in this data.

## Addendum 2026-12-23: CALB1 gene-table row (exploratory composition observation)

Found while drafting the paper; not part of the pre-specified result, which is unchanged (p = 0.7378). Verdict of
review 19, numbers re-run in `analysis/vessel-niche/review-19/calb1_check.txt`: **an exploratory, descriptive
observation about tissue composition. Not a lead (the lead rule does not cover gene tables), not a finding, and not
evidence about the vessel neighbourhood.**

Deep-cortex CALB1 share of ring molecules is higher in CAA donors (0.00084 vs 0.00049, p = 0.00018, q = 0.025
within its family; 1 of 790 bins rows). The cells unit agrees in direction (p 0.002, q 0.28). It is not specific to
the ring: ring-vs-far p 0.24, and the whole analysed box shows the difference too (p 0.012). It is fragile: a median
of 18.5 CALB1 molecules per donor in the ring, 6 of 18 leave-one-donor-out removals lose q < 0.05, q 0.17 without the
3 worst-quality donors. Counted across the whole gene table it is not significant: max-statistic donor-label
permutation p = 0.11 over 790 rows (0.19 over both units' 1,526 rows). (Review 19 had ≈ 0.10 / ≈ 0.17 from 5,000
random permutations; the re-run by exact enumeration is used.) Disclosed on the site (Results, "Gene tables") and in the paper draft. Review 19 itself is not in this repository yet: it
also reviews the unpublished paper draft.
