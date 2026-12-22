# Review 11: reproduce all 210 unadjusted p-values of stats.csv with own code, then ask how many raw p < 0.05
# one should expect by chance given how correlated the rows are (joint permutation null).
import numpy as np, pandas as pd, os
from scipy.stats import rankdata
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
R = rf"{ROOT}\analysis\vessel-niche\results"
st = pd.read_csv(R + r"\stats.csv")
main = pd.read_csv(R + r"\all-tiles\bins\donors.csv")
cohort = sorted(main.donor.unique()); y = np.array([main[main.donor == d].group.iloc[0] == "CAA" for d in cohort])
rng0 = np.random.default_rng(0); Pm = np.vstack([np.arange(18), np.array([rng0.permutation(18) for _ in range(9999)])]); Y = y[Pm]
def unit(v):
    nv = np.linalg.norm(v, axis=-1, keepdims=True)
    with np.errstate(invalid="ignore", divide="ignore"): return v / nv
cols, meta = [], []
for ps in ["all-tiles", "sensitivity-d0.08", "label-free-vessels", "drop-worst-quality", "without-low-match"]:
    for unitn in ["bins", "cells"]:
        z = np.load(os.path.join(R, ps, unitn, "band-sums.npz")); tab = pd.read_csv(os.path.join(R, ps, unitn, "donors.csv"))
        S = {tuple(str(k).split("|")): s for k, s in zip(z["keys"], z["S"])}
        for depth in ["both", "upper", "deep"]:
            for feat in ["niche-far", "vessel-far", "niche", "vessel", "far", "niche excess", "vessel excess"]:
                T = np.zeros(len(Y)); nb = 0
                for dp in (["upper", "deep"] if depth == "both" else [depth]):
                    t = tab[tab.depth == dp].set_index("donor")
                    used = [d for d in cohort if d in t.index and t.loc[d, "molecules_niche"] > 0 and t.loc[d, "molecules_far"] > 0]
                    if "vessel" in feat: used = [d for d in used if t.loc[d, "molecules_vessel"] > 0]
                    idx = np.array([cohort.index(d) for d in used])
                    if len(idx) == 0 or min(y[idx].sum(), (~y[idx]).sum()) < 2: continue
                    if feat.endswith("excess"):
                        v = t.loc[used, feat].values.astype(float)
                        if not np.isfinite(v).all(): continue
                        X = rankdata(v)[:, None]
                    else:
                        u = {g: unit(np.stack([S[(d, dp)][i].sum(0) for d in used])) for g, i in (("vessel", [0]), ("niche", [1, 2]), ("far", [3, 4]))}
                        X = u["niche"] - u["far"] if feat == "niche-far" else u["vessel"] - u["far"] if feat == "vessel-far" else u[feat]
                    L = Y[:, idx].astype(float); ka = L.sum(1, keepdims=True)
                    W = L / np.maximum(ka, 1) - (1 - L) / np.maximum(len(idx) - ka, 1)
                    T += np.einsum("ki,ij,kj->k", W, X @ X.T, W); nb += 1
                if nb: cols.append(T); meta.append((ps, unitn, depth, feat))
T = np.column_stack(cols); print("tests computed:", T.shape[1], "of", len(st))
p_mine = ((T[1:] >= T[0] - 1e-12 * np.maximum(1, np.abs(T[0]))).sum(0) + 1) / 10000
m = pd.DataFrame(meta, columns=["pass", "unit", "depth", "feature"]); m["p_mine"] = p_mine; m["stat_mine"] = T[0]
j = st.merge(m, on=["pass", "unit", "depth", "feature"], how="left")
print("rows with p in stats.csv:", j.p.notna().sum(), "| mine missing:", j.p_mine.isna().sum(), "| max |p - p_mine|:", (j.p - j.p_mine).abs().max(), "| max rel stat diff:", ((j.stat - j.stat_mine).abs() / j.stat.abs()).max())
print("raw p < 0.05:", (j.p < 0.05).sum(), "; < 0.10:", (j.p < 0.10).sum(), "; median p:", j.p.median(), "; min p rows:\n", j.sort_values("p")[["pass", "unit", "depth", "feature", "p", "p_FWER"]].head(6).to_string(index=False))
print("p quantiles all 210:", np.quantile(j.p, [0, .1, .25, .5, .75, .9, 1]).round(3))
# permutation p for every row (rank within its own column incl. observed), then count per row how many tests < 0.05
order = np.argsort(np.argsort(-T, axis=0, kind="stable"), axis=0)          # 0 = largest
# p_k = (#rows >= T_k)/N ; use sort-based with ties
N = len(T); Pv = np.empty_like(T)
for c in range(T.shape[1]):
    s = np.sort(T[:, c]); Pv[:, c] = (N - np.searchsorted(s, T[:, c] - 1e-12 * np.maximum(1, np.abs(T[:, c])), "left")) / N
cnt = (Pv < 0.05).sum(1)
print("\nJoint null over the 10,000 labellings: number of the", T.shape[1], "rows with p < 0.05")
print("  mean", cnt.mean(), "median", np.median(cnt), "P(count = 0)", (cnt == 0).mean(), "P(count <= 1)", (cnt <= 1).mean(), "P(count >= 10)", (cnt >= 10).mean(), "quantiles 10/25/50/75/90/99:", np.quantile(cnt, [.1, .25, .5, .75, .9, .99]))
print("  observed count:", cnt[0])
mainm = np.array([a[0] == "all-tiles" for a in meta]); c2 = (Pv[:, mainm] < 0.05).sum(1)
print("  main pass (42 rows): mean", c2.mean(), "P(count = 0)", (c2 == 0).mean(), "observed", c2[0])
C = np.corrcoef(np.log(Pv[1:].T)); ev = np.linalg.eigvalsh(C)[::-1]
print("  correlation of log p across rows: median pairwise r", np.median(C[np.triu_indices(len(C), 1)]), "; effective number of tests (participation ratio)", ev.sum() ** 2 / (ev ** 2).sum(), "; eigen share top 5:", (ev[:5] / ev.sum()).round(3))
# FWER reproduction for the 41 secondaries
sec = np.array([a[0] == "all-tiles" and a[1:] != ("bins", "both", "niche-far") for a in meta])
mn = Pv[:, sec].min(1); fw = [(mn <= p + 1e-15).mean() for p in Pv[0, sec]]
print("secondaries:", sec.sum(), "min raw p", Pv[0, sec].min(), "min FWER (mine)", min(fw), "stats.csv min FWER", st.p_FWER.min())
# gates on the primary: stratified permutation, own code
for cov, lev in (("ADNC", main.drop_duplicates("donor").set_index("donor").loc[cohort, "ADNC"].values), ("APOE4", main.drop_duplicates("donor").set_index("donor").loc[cohort, "APOE4"].values)):
    rs = np.random.default_rng(99); P = np.tile(np.arange(18), (20000, 1))
    for s in np.unique(lev):
        i = np.flatnonzero(lev == s); P[:, i] = rs.permuted(np.tile(i, (20000, 1)), axis=1)
    z = np.load(os.path.join(R, "all-tiles", "bins", "band-sums.npz")); S = {tuple(str(k).split("|")): s for k, s in zip(z["keys"], z["S"])}
    Ts = np.zeros(20001)
    for dp in ("upper", "deep"):
        used = [d for d in cohort if (d, dp) in S]; idx = np.array([cohort.index(d) for d in used])
        X = unit(np.stack([S[(d, dp)][1:3].sum(0) for d in used])) - unit(np.stack([S[(d, dp)][3:5].sum(0) for d in used]))
        L = np.vstack([y[None], y[P]])[:, idx].astype(float); ka = L.sum(1, keepdims=True); W = L / ka - (1 - L) / (len(idx) - ka)
        Ts += np.einsum("ki,ij,kj->k", W, X @ X.T, W)
    print(f"primary, stratified within {cov} (levels {dict(zip(*np.unique(lev, return_counts=True)))}; CAA per level {[int(y[lev == s].sum()) for s in np.unique(lev)]}): p = {((Ts[1:] >= Ts[0] - 1e-15).sum() + 1) / 20001:.4f}")
j.to_csv("allrows_compare.csv", index=False)
