# Literature check (2026-12-22, web search, not exhaustive)

**Question:** has anyone already compared the neighbourhoods around vessels in CAA vs non-CAA human brain at single-cell resolution (MERFISH / Xenium), e.g. with SEA-AD?
**Answer so far:** nothing found. Closest work is lower resolution (GeoMx regions, Visium spots), conference abstracts, or mice. Re-check with a proper literature search before any public claim of novelty.

| Work | Method | What it found / why it matters |
|---|---|---|
| [Spatially resolved transcriptomics/proteomics ... AD patients with CAA](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12725012/) (Alzheimer's & Dementia 2025, abstract; in `data\papers\`) | GeoMx (regions) | AD+CAA plaque regions: vasculature development, T cell activation, inflammation; **perivascular immune cells around leptomeningeal CAA vessels look like cytotoxic T cells** |
| [Unraveling vascular and parenchymal microenvironment changes in mixed CAA/AD](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11709646/) (abstract) | spatial transcriptomics | vascular vs parenchymal amyloid niches differ in some pathways |
| Chimal-Juárez et al. 2026 (full text in `data\papers\`) | GeoMx | parenchymal vs vascular amyloid microenvironments in AD with CAA |
| [Spatial transcriptomics of CAA and amyloid-related angiitis](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12736647/) (2025; data = GSE317240) | Visium (spots) | CAA / ABRA biopsies; spot deconvolution |
| [Expansive spatial pattern of Abeta deposition in CAA, 3D surface-to-depth](https://www.science.org/doi/10.1126/sciadv.aea7539) (Science Advances) | 3D tissue clearing | (Background, from earlier autopsy studies it cites: Abeta sits in the outer basement membrane of smooth muscle cells.) Its 3-D imaging: heavily affected vessels often **lose smooth-muscle actin**; CAA is strongest at the surface and fades with depth |
| [Blood-brain barrier leakage and perivascular inflammation in CAA](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9576155/) | histology | perivascular inflammation, BBB leakage |
| [Anti-amyloid immunotherapy ... perivascular immune activation, ARIA-like events](https://pmc.ncbi.nlm.nih.gov/articles/PMC13344941/) (mouse) | scRNA-seq + Xenium | the CAA niche is a spatial hotspot of response; perivascular niche reorganises |
| [At the edge of spatial omics, cellular response to amyloid comes into view](https://www.alzforum.org/news/conference-coverage/edge-spatial-omics-cellular-response-amyloid-comes-view) (Alzforum) | overview | Xenium + PhenoCycler; one case with severe CAA and perivascular lymphocytes |

## Hypotheses this suggests for our data (SEA-AD MTG MERFISH, 10 CAA vs 8 control donors)
1. **More immune cells near vessels in CAA:** microglia / perivascular macrophages (SEA-AD subclass "Microglia-PVM") closer to or more frequent around vessel cells. T cells are not in the 140-gene panel.
2. **Fewer smooth muscle cells / pericytes per vessel in CAA** (the 3D study saw smooth muscle loss in affected vessels).
3. **Surface-to-depth gradient:** CAA effects stronger in upper (superficial) cortex than deep. Our UPPER vs DEEP tiles can test this.
4. **Laminar neighbourhood fingerprints around vessels differ** between CAA and control (the main Laminar analysis).

Hypotheses 1-3 can be tested from SEA-AD's cell labels and positions alone (no Laminar needed).
