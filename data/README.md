# Data: what to download and where to put it

This repository does not include the raw data (about 12 GB of transcript files) or the Laminar outputs (about 4 GB).
Everything the study used is public and free for noncommercial research from the Allen Institute's Seattle
Alzheimer's Disease Brain Cell Atlas (SEA-AD). Please read and follow the
[Allen Institute Terms of Use](https://alleninstitute.org/legal/terms-of-use/) and cite SEA-AD (Gabitto et al., *Nature
Neuroscience*, 2024) in anything you publish.

## Sources

- **SEA-AD on the Allen Brain Map portal:** <https://portal.brain-map.org/explore/seattle-alzheimers-disease>
  ("Study Documentation, Data, and Downloads"), for the donor metadata table and column descriptions.
- **SEA-AD on the AWS Registry of Open Data:** <https://registry.opendata.aws/allen-sea-ad-atlas/>, for the MERFISH
  files. The spatial transcriptomics bucket is browsable without an account; the AWS CLI works with `--no-sign-request`.

## What goes where

The scripts expect this layout under the project root (the repository folder, or the folder named by the
`CAA_ROOT` environment variable):

```
data\
  sea-ad-reference\
    SEAAD_MTG_MERFISH.2024-12-11.h5ad              cell-type labels for every MERFISH cell (about 0.5 GB)
    sea-ad_cohort_donor_metadata_072524.xlsx       donor table (only needed by pipeline\prep.py)
  sea-ad-mtg-<donor>-<section>\
    cellpose-detected_transcripts.csv              one middle temporal gyrus section (1-2 GB each)
    tiles\tiles.json                               INCLUDED: the study's tile picks (from pipeline\tiles2.py)
  sea-ad-spatial-donors-caa.csv                    INCLUDED: public SEA-AD donor metadata for the spatial donors
```

Example downloads (AWS CLI, no account needed):

```
aws s3 cp --no-sign-request ^
  s3://sea-ad-spatial-transcriptomics/middle-temporal-gyrus/all_donors-h5ad/SEAAD_MTG_MERFISH.2024-12-11.h5ad ^
  data\sea-ad-reference\

aws s3 cp --no-sign-request ^
  s3://sea-ad-spatial-transcriptomics/middle-temporal-gyrus/H20.33.001/1194111462/cellpose-detected_transcripts.csv ^
  data\sea-ad-mtg-H20.33.001-1194111462\
```

Repeat the second command for each section in the table below. If a path has moved, browse the bucket from the
AWS registry page above; the file names are the same.

## The 18 sections used (middle temporal gyrus, MERFISH, 140-gene panel)

Group comes from SEA-AD's **Overall CAA Score** (one score per brain): CAA = Mild/Moderate/Severe, control = Not
identified. Molecule counts are for the whole section file.

| Folder | Donor | Section | Group (Overall CAA Score) | Molecules |
|---|---|---|---|---|
| `sea-ad-mtg-H20.33.004-1185930850` | H20.33.004 | 1185930850 | CAA (Moderate) | 5,290,878 |
| `sea-ad-mtg-H21.33.006-1175046718` | H21.33.006 | 1175046718 | CAA (Mild) | 2,784,087 |
| `sea-ad-mtg-H21.33.012-1174511265` | H21.33.012 | 1174511265 | CAA (Mild) | 5,027,365 |
| `sea-ad-mtg-H21.33.015-1162693732` | H21.33.015 | 1162693732 | CAA (Mild) | 5,978,430 |
| `sea-ad-mtg-H21.33.022-1182389669` | H21.33.022 | 1182389669 | CAA (Mild) | 2,580,981 |
| `sea-ad-mtg-H21.33.025-1218552020` | H21.33.025 | 1218552020 | CAA (Moderate) | 5,085,376 |
| `sea-ad-mtg-H21.33.028-1195927756` | H21.33.028 | 1195927756 | CAA (Moderate) | 2,083,561 |
| `sea-ad-mtg-H21.33.031-1296510477` | H21.33.031 | 1296510477 | CAA (Moderate) | 11,414,994 |
| `sea-ad-mtg-H21.33.032-1196150174` | H21.33.032 | 1196150174 | CAA (Moderate) | 5,080,771 |
| `sea-ad-mtg-H21.33.040-1296199298` | H21.33.040 | 1296199298 | CAA (Moderate) | 3,444,240 |
| `sea-ad-mtg-H20.33.001-1194111462` | H20.33.001 | 1194111462 | control (Not identified) | 13,701,180 |
| `sea-ad-mtg-H20.33.012-1218552479` | H20.33.012 | 1218552479 | control (Not identified) | 4,353,595 |
| `sea-ad-mtg-H20.33.015-1296199281` | H20.33.015 | 1296199281 | control (Not identified) | 5,256,055 |
| `sea-ad-mtg-H20.33.025-1176833739` | H20.33.025 | 1176833739 | control (Not identified) | 5,438,264 |
| `sea-ad-mtg-H21.33.013-1116997297` | H21.33.013 | 1116997297 | control (Not identified) | 2,051,838 |
| `sea-ad-mtg-H21.33.014-1217501462` | H21.33.014 | 1217501462 | control (Not identified) | 15,050,188 |
| `sea-ad-mtg-H21.33.019-1238559483` | H21.33.019 | 1238559483 | control (Not identified) | 4,870,851 |
| `sea-ad-mtg-H21.33.038-1218552100` | H21.33.038 | 1218552100 | control (Not identified) | 1,810,525 |

10 CAA donors (4 mild, 6 moderate, 0 severe) and 8 controls, one section each. 69 tiles in all: 2 upper-cortex and 2
deep-cortex tiles per donor, except H20.33.004 (1 upper) and H21.33.012 (deep only). The cell-type side analysis
(`analysis\celltypes\`) uses the labels of all 27 MERFISH donors in the h5ad, not only these 18.

`sea-ad-spatial-donors-caa.csv` lists SEA-AD's public donor metadata (CAA score, Alzheimer's staging, cognitive
status, age at death, sex, APOE genotype, vessel disease) for the donors with spatial data, one row per brain
region with MERFISH sections: 38 rows for 35 donors (28 middle temporal gyrus rows, 10 caudate nucleus rows). The
study uses only the middle temporal gyrus rows; the h5ad label file covers 27 of those donors. The values are
selected columns of the SEA-AD donor table, not edited.

## Not included

- Raw transcript files, the h5ad and the donor workbook: download them as above.
- Tile CSVs (`tiles\upper-1.csv` etc.) and `tiles\grid50.npz`: rebuild with `pipeline\tiles2.py cut` (and `scan`).
- Laminar fields (`results\tiles\<tile>\field.npz`): rebuild with `pipeline\run-tiles.ps1`.
- The cell-count cache `analysis\celltypes\cellpose_counts\` (about 38 MB): rebuilt automatically by
  `pipeline\celltypes_analysis.py`.
- Papers cited in `docs\literature.md` (the `data\papers\` folder mentioned there): follow the links instead.
