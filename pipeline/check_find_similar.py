# Separate check of an explorer claim: with 14 um neighbourhoods, vessel cells look more like other vessel cells
# than like non-vessel cells. Uses Laminar's own Field.query (hard discs), not the viewer's data or code.
import sys, json, numpy as np, pandas as pd
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import labels   # release copy: was a fixed machine path
from laminar import Field
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
P = os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import glob, os
TILES = sys.argv[1:] or ["upper-1"]
for sec, tl in [(os.path.basename(d)[:-len(t) - 1], t) for t in TILES for d in sorted(glob.glob(rf"{P}\results\tiles\*-{t}")) if os.path.exists(rf"{d}\DONE")]:
    t = [t for t in json.load(open(rf"{P}\data\{sec}\tiles\tiles.json"))["tiles"] if t["tile"] == tl][0]
    x0, y0 = t["x_um"], t["y_um"]
    m = pd.read_csv(rf"{P}\data\{sec}\tiles\{tl}.csv", usecols=["global_x", "global_y", "cell_id"])
    m = m[m.cell_id.astype(str) != "-1"]
    g = m.groupby("cell_id").agg(x=("global_x", "mean"), y=("global_y", "mean"), n=("global_x", "size")).reset_index()
    g = g[(g.n >= 20) & g.x.between(x0, x0 + 500) & g.y.between(y0, y0 + 500)].reset_index(drop=True)
    cells, _, _ = labels.load([int(sec.split("-")[-1])])
    r = labels.match(cells, g.cell_id.astype(str).values, g[["x", "y"]].values, sec)
    sup = np.full(len(g), None, object); sup[r["unit"]] = cells["sup"].values[r["lab"]]
    lab = pd.notna(sup); ves = np.array([s in labels.VESSEL for s in sup])
    q = Field.load(rf"{P}\results\tiles\{sec}-{tl}\field.npz").query(points=g[["x", "y"]].values, radius=14)
    idx = np.array([int(n.split("_")[-1]) for n in q.obs_names]); X = np.asarray(q.obsm["X_laminar"], float)
    keep = np.zeros(len(g), bool); keep[idx] = True
    Z = np.full((len(g), X.shape[1]), np.nan); Z[idx] = X
    Z = Z - np.nanmean(Z[keep], 0); Z /= np.linalg.norm(Z, axis=1, keepdims=True)
    V = np.flatnonzero(ves & keep); N = np.flatnonzero(lab & ~ves & keep)
    S = Z @ Z.T
    vv = np.array([S[i, np.setdiff1d(V, i)].mean() for i in V]); vn = np.array([S[i, N].mean() for i in V])
    # null: same count of random non-vessel cells as "selections"
    rng = np.random.default_rng(0); R = rng.choice(N, len(V), replace=False)
    rv = np.array([S[i, V].mean() for i in R]); rn = np.array([S[i, np.setdiff1d(N, i)].mean() for i in R])
    print(f"{sec[11:]} {tl} [{r['how'][:8]}] vessel cells {len(V)}, other {len(N)} | vessel->vessel {vv.mean():.3f} vs vessel->other {vn.mean():.3f}, "
          f"wins {(vv > vn).sum()}/{len(V)} | null (random non-vessel picks): ->vessel {rv.mean():.3f} vs ->other {rn.mean():.3f}")
