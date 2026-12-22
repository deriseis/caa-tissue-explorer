import os, numpy as np, pandas as pd, itertools
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
R = rf"{ROOT}\analysis\vessel-niche\results"
t = np.load("tile_sums.npz"); tr = pd.read_csv("tiles_recomputed.csv")
qc = pd.read_csv(R + r"\tile-qc.csv"); stt = pd.read_csv(R + r"\tiles-status.csv")
print("tiles recomputed", len(tr), "unique", tr.name.nunique(), "| tile-qc rows", len(qc), "| status done", (stt.status == "done").sum(), "| same names:", set(tr.name) == set(qc.name) == set(stt.name))
print("tiles per donor/depth:\n", tr.groupby(["donor", "depth"]).size().unstack().fillna(0).astype(int).T.to_string())
print("bins kept per tile: min/max", tr.n_bins_kept.min(), tr.n_bins_kept.max(), "(full 25x25 = 625)")
m = tr.merge(qc[["name", "n_vessel_labels", "n_vessel_markers"]], on="name")
print("vessel cells in box, mine vs tile-qc: max abs diff", (m.n_vessel_in_box - m.n_vessel_labels).abs().max())
for ps, key in (("all-tiles", "S"), ("label-free-vessels", "Smark")):
    z = np.load(R + rf"\{ps}\bins\band-sums.npz"); worst = 0; wn = 0
    for k, s, n in zip(z["keys"], z["S"], z["n"]):
        d, dp = str(k).split("|"); sel = (t["donor"] == d) & (t["depth"] == dp)
        mine = t[key][sel].sum(0)
        worst = max(worst, np.abs(mine - s).max() / np.abs(s).max())
        if key == "S": wn = max(wn, np.abs(n - tr.loc[sel, [f"mol_{i}" for i in range(5)]].values.sum(0)).max())
    print(ps, "max relative difference of my per-donor band sums vs saved:", worst, "| molecules max abs diff:", wn, "| keys", len(z["keys"]))
# leave-one-tile-out: does every tile matter to its donor sum? (norm share)
S = t["S"]
