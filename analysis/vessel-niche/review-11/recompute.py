# Review 11: separate recomputation of the per-donor band sums (bins, labels map) from the 69 Laminar fields.
# Own label loading (no pipeline imports). Also own pseudo-vessel floor (20 reps, own seeds) and label-free map.
import os, sys, json, glob, time, warnings
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"; os.environ.setdefault("OMP_NUM_THREADS", "2")
import numpy as np, pandas as pd
from scipy.spatial import cKDTree
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
R = ROOT
OUT = os.path.dirname(os.path.abspath(__file__))
import anndata as ad
a = ad.read_h5ad(R + r"\data\sea-ad-reference\SEAAD_MTG_MERFISH.2024-12-11.h5ad", backed="r")
obs = a.obs[["Donor ID", "Specimen Barcode", "Supertype", "Genes detected", "Cell ID", "Overall CAA Score", "Overall AD neuropathological Change", "APOE4 Status"]].copy()
xy = np.asarray(a.obsm["spatial"], float); a.file.close()
obs["x"], obs["y"] = xy[:, 0], xy[:, 1]
obs["sec"] = obs["Specimen Barcode"].astype(str)
don = obs.groupby("Donor ID", observed=True)[["Overall CAA Score", "Overall AD neuropathological Change", "APOE4 Status"]].agg(lambda s: "|".join(sorted(set(map(str, s)))))
don.to_csv(os.path.join(OUT, "donor_meta_from_h5ad.csv"))
VES = {"Endo_1", "Endo_2", "Endo_3", "Pericyte_1", "Pericyte_2-SEAAD", "SMC-SEAAD", "VLMC_1"}
tiles = []
for j in sorted(glob.glob(R + r"\data\sea-ad-mtg-*\tiles\tiles.json")):
    sec = os.path.basename(os.path.dirname(os.path.dirname(j)))
    for t in json.load(open(j))["tiles"]:
        tiles.append({"section": sec, "donor": sec.split("-")[3], "barcode": sec.split("-")[4], **t})
print("tiles in json:", len(tiles)); sys.stdout.flush()
from laminar import Field
rows, Sall, Nall, Mall = [], [], [], []
vcache = {}
rng = np.random.default_rng(777)
for ti, t in enumerate(tiles):
    name = f"{t['section']}-{t['tile']}"; d = os.path.join(R, "results", "tiles", name)
    assert os.path.exists(os.path.join(d, "DONE")) and os.path.exists(os.path.join(d, "field.npz")), name
    if t["barcode"] not in vcache:
        o = obs[obs.sec == t["barcode"]]
        assert set(o["Donor ID"].astype(str)) == {t["donor"]}, (name, set(o["Donor ID"]))
        ndup = int(o.duplicated(["Cell ID"], keep=False).sum())
        whole = (o["Genes detected"].astype(float) % 1 == 0)
        if ndup:                       # keep the whole-number copy of duplicated Cell IDs (the plan's rule)
            dup = o.duplicated(["Cell ID"], keep=False)
            o = o[~dup | whole]
            assert not o.duplicated(["Cell ID"]).any()
        v = o[o["Supertype"].astype(str).isin(VES)][["x", "y"]].values.astype(float)
        vcache[t["barcode"]] = (v, ndup, len(o))
    vxy = vcache[t["barcode"]][0]
    t0 = time.time()
    f = Field.load(os.path.join(d, "field.npz"))
    with warnings.catch_warnings():
        warnings.simplefilter("ignore"); b = f.query(bins=16.0); b8 = f.query(bins=8.0)
    lat = np.asarray(b.obsm["lattice"], float) * 16.0; cen = np.asarray(b.obsm["spatial"], float)
    x0, y0 = t["x_um"] + 50.0, t["y_um"] + 50.0; x1, y1 = t["x_um"] + 450.0, t["y_um"] + 450.0
    keep = (lat[:, 0] >= x0 - 1e-6) & (lat[:, 1] >= y0 - 1e-6) & (lat[:, 0] + 16 <= x1 + 1e-6) & (lat[:, 1] + 16 <= y1 + 1e-6)
    S = np.asarray(b.obsm["sum"], np.float64); nt = np.asarray(b.obs["n_transcripts"].values, np.int64)
    var = list(map(str, b8.var_names)); X8 = b8.X[:, [var.index(g) for g in ("EBF1", "NOSTRIN", "DCN")]]
    m8 = np.asarray(X8.sum(1)).ravel() >= 3
    mxy = np.asarray(b8.obsm["spatial"], float)[m8]
    def sums(points):
        dist = cKDTree(points).query(cen[keep])[0] if len(points) else np.full(keep.sum(), 1e9)
        band = np.searchsorted([16, 32, 64, 128], dist, side="right")
        out = np.zeros((5, S.shape[1])); nn = np.zeros(5); un = np.zeros(5)
        for k in range(5):
            mk = band == k; out[k] = S[keep][mk].sum(0); nn[k] = nt[keep][mk].sum(); un[k] = mk.sum()
        return out, nn, un
    s, nn, un = sums(vxy); sm, nm, um = sums(mxy)
    lo, hi = cen.min(0), cen.max(0)
    nv = int(((vxy >= lo) & (vxy <= hi)).all(1).sum())
    nul = np.stack([sums(cen[rng.choice(len(cen), min(nv, len(cen)), replace=False)])[0] for _ in range(20)])
    nul3 = np.stack([nul[:, 0], nul[:, 1] + nul[:, 2], nul[:, 3] + nul[:, 4]], 1).astype(np.float32)
    rows.append({"name": name, "donor": t["donor"], "depth": t["depth_target"], "n_bins_kept": int(keep.sum()), "mol_kept": int(nt[keep].sum()),
                 "n_vessel_in_field": nv, "n_vessel_in_box": int(((vxy >= [x0, y0]) & (vxy < [x1, y1])).all(1).sum()),
                 "n_marker_pts": int(len(mxy)), **{f"units_{k}": int(un[k]) for k in range(5)}, **{f"mol_{k}": int(nn[k]) for k in range(5)},
                 "field_extent": f"{lo[0]:.0f}-{hi[0]:.0f} x {lo[1]:.0f}-{hi[1]:.0f}", "box": f"{t['x_um']}-{t['y_um']}", "sec": round(time.time() - t0, 1)})
    Sall.append(s); Nall.append(nul3); Mall.append(sm)
    print(ti, name, rows[-1]["n_bins_kept"], rows[-1]["mol_kept"], nv, rows[-1]["sec"]); sys.stdout.flush()
    del f, b, b8, S
pd.DataFrame(rows).to_csv(os.path.join(OUT, "tiles_recomputed.csv"), index=False)
np.savez_compressed(os.path.join(OUT, "tile_sums.npz"), names=np.array([r["name"] for r in rows]), donor=np.array([r["donor"] for r in rows]),
                    depth=np.array([r["depth"] for r in rows]), S=np.stack(Sall), null=np.stack(Nall), Smark=np.stack(Mall))
print({k: (v[1], v[2], len(v[0])) for k, v in vcache.items()})
