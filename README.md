# CAA Tissue Explorer

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25553841.svg)](https://doi.org/10.5281/zenodo.25553841)

**Does the tissue around small blood vessels look different in brains with cerebral amyloid angiopathy (CAA)?**
This repository holds the code, results and review record of a small study that asked that question of public
spatial transcriptomics data, using the Laminar tissue model.

**Explore the study:** <https://deriseis.github.io/caa-tissue-explorer/> (interactive explorer, plain-English write-up and results).

**Cite:** DeRiseis, C. (2026). *CAA Tissue Explorer: Laminar neighbourhoods around blood vessels in cerebral amyloid angiopathy* (Version 1.1) [Software]. Zenodo. https://doi.org/10.5281/zenodo.25553841 (version 1.1; [all versions](https://doi.org/10.5281/zenodo.25553840)) · Author ORCID: [0009-0009-2706-0082](https://orcid.org/0009-0009-2706-0082)

*Research use only; not medical advice.*

## The study in brief

CAA is the build-up of amyloid in the walls of brain blood vessels. We used SEA-AD MERFISH sections of the middle
temporal gyrus from the Allen Institute (10 donors with CAA, 8 without; one section each) and Laminar, a model that
turns the molecules in a patch of tissue into a numeric "state" for every small neighbourhood (Heidari et al.,
arXiv:2612.12003). For each donor we cut 500 µm squares matched for cortical depth (69 in all), ran Laminar on them,
found the vessel cells from SEA-AD's cell labels, and compared the tissue 16–64 µm from the nearest vessel (a ring
about 1–4 cells wide) with tissue further away. The question was whether that near-versus-far contrast differs
between CAA and control donors. One primary test was written down and dated before any result existed: a
donor-level permutation test (9,999 permutations, donors as the unit).

## Result

**No difference was detected.** The primary test gave p = 0.738, and every pre-specified check agreed (four
covariate-adjusted versions, two stratified versions and a vessel map that does not use cell labels: p 0.49–0.79);
none of the 41 secondary tests came close (family-wise p 0.66).

This is a weak "no". Laminar clearly separates vessel cells from other tissue, but once ordinary tissue is
subtracted, the 16–64 µm ring looks almost like any other tissue in both groups; the same measure cannot even tell
upper from deep cortex (p = 0.88). With 18 donors the test could only have caught a large change shared by all CAA
brains (80% power for a shift of about half the ordinary donor-to-donor spread). A moderate change, or one present
in only some CAA brains, would have been missed. Other limits: one brain region, SEA-AD's 140-gene panel (few
vessel-wall genes), CAA graded once per brain rather than per vessel, arteries and capillaries not separated, and
the pial surface (where CAA is strongest) excluded by the tile rules.

Full write-up with all numbers: [`docs/FINDINGS.md`](docs/FINDINGS.md) (section 8 is the main test). Along the way
the study also documented a grid pattern that appears in Laminar maps with a single grid placement and disappears
with Laminar's default of 8 (section 1), two pitfalls when joining the SEA-AD label file to the transcript files
(section 3), and a cell-count comparison across all 27 SEA-AD MERFISH donors in which no CAA difference survived
correction for multiple tests (section 4, `analysis/celltypes/REPORT.md`).

## Repository layout

| Path | What |
|---|---|
| `pipeline/` | The study scripts: tile picking, the Laminar runner, the label loader, the vessel-niche analysis, checks and preview figures. `prep.py`, `tiles.py`, `preview.py` and `preview_celltypes.py` are early exploratory scripts (1 mm test windows, later replaced by `tiles2.py`), kept for the record; the study does not use them |
| `analysis/vessel-niche/` | Method and pre-specified test (`README.md`), results (`results/`, `primary.txt` first), run log, statistics self-test (`test/`), calibration logs, and the scripts of the separate review that recomputed the primary and all 210 unadjusted p values (`review-11/`) |
| `analysis/celltypes/` | Side analysis of cell counts near vessels from SEA-AD labels alone (no Laminar) |
| `results/` | Run records for the Laminar tiles, the grid-pattern check on all 69 tiles, one example tile figure |
| `docs/` | `FINDINGS.md`, `literature.md`, `analysis-plan.sha256` and the review record (`reviews/`) |
| `site/` | The explorer website, served by GitHub Pages (static HTML, CSS, JS and data; `.github/workflows/pages.yml` publishes it) |
| `data/` | How to download the SEA-AD data; the study's tile picks (`tiles.json`) and the donor table |

## How to reproduce

The scripts were written and run on Windows (PowerShell runners, Windows-style paths). They build paths with
backslashes, so on Linux or macOS the path lines need adapting. They find the project root by themselves; set
`CAA_ROOT` to use another folder. Commands below are run from the repository root in PowerShell.

**1. Environment.** Install the Laminar package (`laminar-bio`, Apache 2.0) in a Python environment and download
the `laminar-b` weights from <https://huggingface.co/Elihei/laminar-b> (CC BY-NC 4.0), following Laminar's own
instructions. The analysis also needs `numpy`, `pandas`, `scipy`, `matplotlib`, `anndata` and, for `prep.py`,
`openpyxl`. Below, `laminar-python` means the Python of that environment. Versions in the study's environment
(Python 3.12.10, read from it at release time): laminar-bio 1.0.1, torch 2.11.0, numpy 2.5.5, pandas 3.1.2,
scipy 1.18.1, matplotlib 3.11.2, anndata 0.13.5, h5py 3.16.0, scikit-learn 1.10.0, pyarrow 27.0.0. `tiles2.py` needs only `numpy`; every other analysis script needs the full list, so the
simplest route is to run them all with `laminar-python`.

Environment variables used by the release copies of the scripts:

| Variable | Needed by | Meaning |
|---|---|---|
| `CAA_ROOT` | all scripts (optional) | Project root holding `data\`, `results\`, `analysis\`. Default: this repository |
| `LAMINAR_LAUNCHER` | `run-tiles.ps1`, `run-big-tiles.ps1` | A command that runs Laminar as `<launcher> <transcripts.csv> --out <folder> --offsets 8 --lattice-um 8 --precision bfloat16`, e.g. a one-line `.cmd` wrapper around the Laminar command-line tool (see below) |
| `SEAAD_H5AD` | `labels.py` (optional) | Path to `SEAAD_MTG_MERFISH.2024-12-11.h5ad`. Default: `data\sea-ad-reference\` |
| `LAMINAR_COLOR_BASIS` | `preview.py` only | Path to `color_basis.npz` in the Laminar model folder |

**2. Data.** Download the SEA-AD files as described in [`data/README.md`](data/README.md).

**3. Tiles.** The study's tile picks are included (`data\sea-ad-mtg-*\tiles\tiles.json`). To cut them from the
downloaded sections, run for each section folder:

```
python -I pipeline\tiles2.py cut data\sea-ad-mtg-<donor>-<section>
```

(`tiles2.py scan` and `pick` rebuild the picks from scratch; `pick` overwrites the included `tiles.json` files.)
Each section is one pass over its transcript file (a 13.7-million-molecule section reads in about 30 seconds).

**4. Laminar.** On the processor (CPU), one tile at a time, 8 grid placements, 8 µm lattice:

```
$env:LAMINAR_LAUNCHER = '<your launcher>'
powershell -ExecutionPolicy Bypass -File pipeline\run-tiles.ps1
```

The study used laminar-bio 1.0.1 (PyTorch 2.11) with the laminar-b weights from
<https://huggingface.co/Elihei/laminar-b>, on CPU. A minimal Windows launcher (`run-laminar.cmd`) is one line:

```bat
@"<path to venv>\Scripts\laminar.exe" embed --model "<path to laminar-b weights>" --device cpu %*
```

The run scripts then call it as `run-laminar.cmd <transcripts.csv> --out <folder> --offsets 8 --lattice-um 8 --precision bfloat16`
(8 shifted placements of the window grid, which is also `laminar embed`'s default; Laminar's release notes give
the paper's protocol as a single placement and a single pass, `--offsets 1 --passes 1`). The 8 µm lattice is set
explicitly: Laminar's own default picks the lattice from the input and can choose a finer one for a small window.
`--precision bfloat16` is what the runners pass, but on a CPU Laminar 1.0.1 computes in float32 whatever this flag
says (bfloat16 autocast applies only on a CUDA GPU); every field the study produced records `precision: float32`.
These flags are not in Laminar's README; they are defined in its command-line source and printed by
`laminar embed --help`, so check them against your installed version.

Each tile needs about 8–10 GB of RAM whatever its size; the two largest tiles (about 330,000 molecules) peaked at
about 18–19 GB and were finished with `pipeline\run-big-tiles.ps1`, which uses the same Laminar settings with a
different memory guard. A tile took from a few minutes to about 25 minutes on 12 threads of a 12-core desktop
processor (about 7 minutes on average; roughly 8–9 hours for all 69 tiles). Results go to
`results\tiles\<tile>\field.npz` (about 4 GB in all); progress to `results\tiles\STATUS.md`.

**5. Analysis.**

```
laminar-python -I pipeline\vessel_niche.py           # all 69 tiles -> analysis\vessel-niche\results\
laminar-python -I pipeline\vessel_niche.py --test    # statistics self-test (needs the 400 um test crop)
laminar-python -I pipeline\celltypes_analysis.py     # cell-count side analysis -> analysis\celltypes\
```

The primary run is pinned (all 69 tiles, `--edge 50`, `--perms 9999`, seed 0); any other setting labels the primary
"PROVISIONAL". The method and the dated primary test are in `analysis\vessel-niche\README.md`. The full analysis
took a minute or two and the cell-count analysis about one minute, on 2 processor cores. Compare your output
with the shipped files: `analysis\vessel-niche\results\primary.txt` should report p = 0.7378 (10 CAA, 8 control).
Checks: `pipeline\check_grid_artifact.py` (grid pattern) and `pipeline\check_find_similar.py` (vessel neighbourhoods).

**The 400 µm test crop** (needed by `--test` and by the calibration script). It is the box x 3270–3670 µm,
y 5418–5818 µm of control section H20.33.001 (1194111462), cut with the same rule as `tiles2.py cut` (all columns
kept, half-open bounds), then mapped by Laminar with the study's settings:

```
python -I -c "import csv,sys; r=csv.reader(open(sys.argv[1],newline='')); w=csv.writer(open(sys.argv[2],'w',newline='')); h=next(r); w.writerow(h); xi,yi=h.index('global_x'),h.index('global_y'); [w.writerow(row) for row in r if 3270<=float(row[xi])<3670 and 5418<=float(row[yi])<5818]" data\sea-ad-mtg-H20.33.001-1194111462\cellpose-detected_transcripts.csv results\offsets-check\crop-400um.csv
run-laminar.cmd results\offsets-check\crop-400um.csv --out results\offsets-check\offsets-8 --offsets 8 --lattice-um 8 --precision bfloat16
```

The crop has 40,684 molecules. Repeating the Laminar call with
`--offsets 1 --out results\offsets-check\offsets-1` gives the single-placement field used for the grid-pattern
comparison in `docs/FINDINGS.md` section 1.

**Calibration (optional).** `analysis\vessel-niche\calibration\fake_full.py <output folder> [all|match|full|calib]`
(run with `laminar-python -I`) checks the full analysis path on fake donors and measures false-alarm rates on
synthetic cohorts. It needs the h5ad, the test-crop field above and the cell-count cache
`analysis\celltypes\cellpose_counts\`, which `pipeline\celltypes_analysis.py` builds. `COHORTS` and `PERMS`
environment variables set the cohort and permutation counts (defaults 200 and 1999; the logs used 300 and 1999).
`calib4.log` is the output of the shipped version; `calib.log` to `calib3.log` come from earlier versions of the
script during reviews 5–7.

**Review 11 scripts.** See [`analysis/vessel-niche/review-11/README.md`](analysis/vessel-niche/review-11/README.md).

### About `docs/analysis-plan.sha256`

This file is the SHA-256 fingerprint of the analysis files, taken on 2026-12-22 at 04:37, before any real tile
result existed. It fingerprints the **original** files. The copies in this repository differ from them only in
path configuration and wording, not in logic:

- `pipeline/vessel_niche.py`: the fixed project path became `CAA_ROOT` (default: this repository); the wording of
  some comments and printed labels was made consistent with "pre-specified".
- `pipeline/labels.py`: the fixed path of the label file became `SEAAD_H5AD` / `CAA_ROOT`.
- `analysis/vessel-niche/README.md`: local paths in the run commands became placeholders, and the primary
  test is called "pre-specified" throughout.
- `pipeline/run-tiles.ps1`: the fixed project and launcher paths became `CAA_ROOT` and `LAMINAR_LAUNCHER`, and its
  header comment now says that on a CPU Laminar computes in float32 whatever `--precision` says. (The original
  runner had already changed after the fingerprint, in its memory guard only, as recorded in `docs/FINDINGS.md`
  section 8.)

`pipeline/tiles2.py` is unchanged and matches its fingerprint. Before the primary run the original analysis files
were checked against the fingerprints (`docs/FINDINGS.md` section 8; and again in review 11).

**Note on wording (2026-12-22).** A few frozen files keep their original wording "pre-registered": the run's own
outputs (`analysis/vessel-niche/results/primary.txt` line 1 and the run log), the original analysis README that the
fingerprint covers (not shipped; the copy here says "pre-specified", as listed above), and the early reviews. They are kept byte-for-byte so that the fingerprints and the run record
stay checkable. The plan was **pre-specified**: written down, dated and reviewed (reviews 4–7) before the Laminar
run on the 69 squares began, and fingerprinted at 04:37 that morning, when the first few squares had been mapped
but before the analysis had been run on any of them. It was not registered with an outside registry. See also
[`docs/reviews/README.md`](docs/reviews/README.md).

## Credits

- **Laminar** by Heidari et al. (arXiv:2612.12003): the model and code that made this study possible.
  Code under Apache 2.0; `laminar-b` weights under CC BY-NC 4.0. Thank you for releasing them openly.
- **The Allen Institute for Brain Science and the SEA-AD consortium** for the Seattle Alzheimer's Disease Brain
  Cell Atlas, its MERFISH data, cell labels and donor metadata (Gabitto et al., *Nature Neuroscience*, 2024).
- **The brain donors and their families**, whose gift makes this research possible.

## Licences

- Code in this repository: Apache License 2.0 ([`LICENSE`](LICENSE)).
- Results, tables and figures derived from the data: CC BY-NC 4.0 ([`DATA-LICENSE.md`](DATA-LICENSE.md)). They
  inherit noncommercial terms from the Laminar weights and the Allen Institute Terms of Use.
- The SEA-AD data and the Laminar weights are not redistributed here; their own terms apply.

## How to cite

DeRiseis, C. (2026). *CAA Tissue Explorer: Laminar neighbourhoods around blood vessels in cerebral amyloid
angiopathy* (Version 1). Independent research. https://deriseis.github.io/caa-tissue-explorer/ (code and results: https://github.com/deriseis/caa-tissue-explorer)

Please also cite Laminar (Heidari et al., arXiv:2612.12003) and SEA-AD (Gabitto et al., *Nature Neuroscience*,
2024).

## Author

Christopher DeRiseis, independent researcher. Developed with AI assistance (Claude, Anthropic) under the author's
direction; the review record is in [`docs/reviews/`](docs/reviews/). Corrections, questions and collaboration are
welcome through the repository's issues.
