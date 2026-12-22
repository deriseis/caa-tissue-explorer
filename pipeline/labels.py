"""SEA-AD MERFISH cell labels, loaded and joined the same way everywhere (review 4: C1, C2, M4).

The label file (data\\sea-ad-reference\\SEAAD_MTG_MERFISH.2024-12-11.h5ad) has two traps:

1. Duplicated cells. Seven sections (1296199271/76/81 = H20.33.015, 1296199298/308 = H21.33.040,
   1296510469/477 = H21.33.031) list every Cell ID twice at the same position. One copy has whole-number
   "Genes detected" (the original counts; it alone carries layer/depth), the other fractional values, and the two
   disagree on Supertype about 1/3 of the time. load() keeps the whole-number copy and asserts exactly one row per
   (section, Cell ID).
2. Renumbered cells. In 1175046718 (H21.33.006) and 1174511265 (H21.33.012) the Cell IDs share nothing with the
   transcript files' cell_id. match() joins by Cell ID when at least half of the labelled cells inside the units'
   extent find their ID, otherwise by mutual nearest neighbour within 5 um (label position <-> segmentation-cell
   centroid).

obsm["spatial"] is global um, the frame of the transcripts' global_x/global_y. match() checks that on every call:
it warns when the median distance between matched label positions and unit centroids is 2 um or more.

Use:
    import labels
    cells, donors, dups = labels.load({"1194111462"})      # None = every section in the file
    m = labels.match(cells[cells.section == "1194111462"], unit_ids, unit_xy)
    m["lab"], m["unit"]   # matched pairs: row of `cells` (positional) <-> row of the units
    m["how"], m["matched"], m["offset_um"]

For viewer\\build_data.py (adopt later, not done here): replace its own Cell-ID dictionary with
load({barcode}) and match(section_cells, window_cell_ids, window_cell_centroids), where the centroids are the mean
global_x/global_y of each cell_id's molecules in the window; then colour molecules by
cells.sup.values[m["lab"]] for the units m["unit"]. That fixes both traps there too.
"""
import warnings
import numpy as np, pandas as pd

import os
# Release copy: SEAAD_H5AD = path to SEAAD_MTG_MERFISH.2024-12-11.h5ad (the original had a fixed machine path here).
# Default: <CAA_ROOT, or this repository>\data\sea-ad-reference\. Identical to the original when CAA_ROOT is the original root.
H5AD = os.environ.get("SEAAD_H5AD") or os.path.join(os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
                                                    "data", "sea-ad-reference", "SEAAD_MTG_MERFISH.2024-12-11.h5ad")
COLS = {"Donor ID": "donor", "Specimen Barcode": "section", "Class": "class", "Subclass": "sub", "Supertype": "sup",
        "Supertype confidence": "conf", "Layer annotation": "layer", "Depth from pia": "depth",
        "Genes detected": "genes", "Merscope": "merscope", "Cell ID": "cell_id"}
DONOR_COLS = ["Overall CAA Score", "Overall AD neuropathological Change", "Braak", "Thal", "Age at Death", "Sex",
              "APOE4 Status", "Cognitive Status", "Arteriolosclerosis"]
VESSEL = {"Endo_1": "endo", "Endo_2": "endo", "Endo_3": "endo", "Pericyte_1": "peri", "Pericyte_2-SEAAD": "peri",
          "SMC-SEAAD": "smc", "VLMC_1": "vlmc"}
MATCH_UM, ID_SHARE, OFFSET_WARN_UM = 5.0, 0.5, 2.0


def load(barcodes=None):
    """-> (cells, donors, dups). cells: one row per real cell (section, donor, cell_id, class, sub, sup, conf, layer, depth,
    genes, merscope, x, y in um, vtype, vessel, mg_all, mono, mg). donors: per-donor covariates (whole file).
    dups: per duplicated section, rows dropped and how often the two copies disagreed."""
    import anndata as ad
    a = ad.read_h5ad(H5AD, backed="r")
    donors = a.obs.groupby("Donor ID", observed=True)[DONOR_COLS].first()
    sel = np.ones(a.n_obs, bool) if barcodes is None else a.obs["Specimen Barcode"].astype(str).isin(set(map(str, barcodes))).values
    o = a.obs.loc[sel, list(COLS)].rename(columns=COLS)
    xy = np.asarray(a.obsm["spatial"][np.flatnonzero(sel)] if barcodes is not None else a.obsm["spatial"], float)
    a.file.close()
    o["x"], o["y"] = xy[:, 0], xy[:, 1]
    # C1: keep the whole-number "Genes detected" copy of each duplicated (section, Cell ID)
    o["frac_genes"] = (o["genes"] % 1) != 0
    dup = o.duplicated(["section", "cell_id"], keep=False)
    pairs = o[dup].sort_values(["section", "cell_id", "frac_genes"])
    first = lambda s: s.astype(str).values[0::2]; second = lambda s: s.astype(str).values[1::2]
    dups = pairs.groupby("section", observed=True).agg(
        donor=("donor", "first"), rows_dropped=("cell_id", lambda s: len(s) // 2),
        supertype_disagree=("sup", lambda s: np.mean(first(s) != second(s))),
        subclass_disagree=("sub", lambda s: np.mean(first(s) != second(s))),
        depth_on_kept=("depth", lambda s: np.isfinite(s.values[0::2].astype(float)).mean()),
        depth_on_dropped=("depth", lambda s: np.isfinite(s.values[1::2].astype(float)).mean()))
    keep = ~o.sort_values("frac_genes", kind="stable").duplicated(["section", "cell_id"]).reindex(o.index)
    o = o[keep.values].drop(columns="frac_genes")
    assert not o.duplicated(["section", "cell_id"]).any(), "labels: a (section, Cell ID) is still duplicated"
    o["vtype"] = o["sup"].astype(object).map(VESSEL)
    o["vessel"] = o["vtype"].notna()
    o["mg_all"] = o["sub"].eq("Microglia-PVM")   # SEA-AD subclass (includes the Monocyte supertype)
    o["mono"] = o["sup"].eq("Monocyte")          # blood-borne; can sit inside vessels
    o["mg"] = o["mg_all"] & ~o["mono"]           # microglia + perivascular macrophages only
    return o, donors, dups


def match(cells, unit_ids, unit_xy, tag=""):
    """Pair SEA-AD rows of ONE section (`cells`, with cell_id, x, y) with segmentation units (ids, centroids in um).
    By Cell ID if >= 50% of the labelled cells inside the units' extent find their ID; else by mutual nearest
    neighbour within 5 um. Returns dict(lab, unit, how, matched, labelled_in_extent, units, offset_um)."""
    from scipy.spatial import cKDTree
    uid = np.asarray(unit_ids).astype(str); uxy = np.asarray(unit_xy, float)
    lid = cells["cell_id"].values.astype(str); lxy = cells[["x", "y"]].values.astype(float)
    inside = np.all((lxy >= uxy.min(0)) & (lxy <= uxy.max(0)), 1) if len(uxy) else np.zeros(len(lid), bool)
    pos = pd.Index(uid).get_indexer(lid)
    if inside.sum() and (pos[inside] >= 0).mean() >= ID_SHARE:
        lab = np.flatnonzero(pos >= 0); unit = pos[lab]; how = "cell_id"
    elif len(uxy) and len(lxy):
        d1, i1 = cKDTree(uxy).query(lxy)
        back = cKDTree(lxy).query(uxy[i1])[1]
        lab = np.flatnonzero((d1 <= MATCH_UM) & (back == np.arange(len(lxy)))); unit = i1[lab]
        how = f"position (mutual nearest, <= {MATCH_UM:g} um)"
    else:
        lab = unit = np.zeros(0, int); how = "none"
    off = float(np.median(np.linalg.norm(lxy[lab] - uxy[unit], axis=1))) if len(lab) else np.nan
    if off >= OFFSET_WARN_UM:
        warnings.warn(f"labels.match {tag}: median offset {off:.2f} um between label positions and unit centroids "
                      f"(>= {OFFSET_WARN_UM:g} um): frames may not line up")
    return {"lab": lab, "unit": unit, "how": how, "matched": len(lab), "labelled_in_extent": int(inside.sum()),
            "units": len(uid), "offset_um": off}
