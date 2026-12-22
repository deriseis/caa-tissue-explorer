# Review 11: power of the primary test on the real donor feature vectors, with planted CAA effects.
import os, numpy as np, pandas as pd, sys
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
R = rf"{ROOT}\analysis\vessel-niche\results"
z = np.load(R + r"\all-tiles\bins\band-sums.npz"); tab = pd.read_csv(R + r"\all-tiles\bins\donors.csv")
S = {tuple(str(k).split("|")): s for k, s in zip(z["keys"], z["S"])}
cohort = sorted({k[0] for k in S}); ytrue = np.array([tab[tab.donor == d].group.iloc[0] == "CAA" for d in cohort])
unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)
D = {}
for dp in ("upper", "deep"):
    idx = np.array([i for i, d in enumerate(cohort) if (d, dp) in S])
    Sv = np.stack([S[(cohort[i], dp)][0] for i in idx]); Sn = np.stack([S[(cohort[i], dp)][1:3].sum(0) for i in idx]); Sf = np.stack([S[(cohort[i], dp)][3:5].sum(0) for i in idx])
    X = unit(Sn) - unit(Sf); Xc = X - X.mean(0)
    sig = np.sqrt((Xc ** 2).sum() / (len(idx) - 1))                 # label-blind donor SD: root of the trace of the covariance
    # pooled within-group SD with the true labels (for reference)
    l = ytrue[idx]; sw = np.sqrt((((X[l] - X[l].mean(0)) ** 2).sum() + ((X[~l] - X[~l].mean(0)) ** 2).sum()) / (len(idx) - 2))
    U, sv, Vt = np.linalg.svd(Xc, full_matrices=False)
    D[dp] = dict(idx=idx, Sv=Sv, Sn=Sn, Sf=Sf, X=X, sig=sig, pc1=Vt[0], uv=unit(Sv), un=unit(Sn), uf=unit(Sf))
    print(f"{dp}: n {len(idx)}; donor SD of niche-far (root trace cov) {sig:.4f} (within-group, true labels {sw:.4f}); median |niche-far| {np.median(np.linalg.norm(X, axis=1)):.4f}; "
          f"median |vessel-far| {np.median(np.linalg.norm(unit(Sv) - unit(Sf), axis=1)):.4f}; |mean niche-far over donors| {np.linalg.norm(X.mean(0)):.4f}; "
          f"variance share PC1..3 {(sv[:3] ** 2 / (sv ** 2).sum()).round(3)}; participation ratio {(sv ** 2).sum() ** 2 / (sv ** 4).sum():.1f}; "
          f"observed |CAA mean - control mean| {np.linalg.norm(X[l].mean(0) - X[~l].mean(0)):.4f}")
rng = np.random.default_rng(11)
NP = 999
def test(Xs, lab, Pm):
    """Xs: {depth: X'}; lab: bool per cohort donor; Pm: (NP+1) x 18 permutations, row 0 identity -> p"""
    T = np.zeros(len(Pm)); Y = lab[Pm]
    for dp, X in Xs.items():
        L = Y[:, D[dp]["idx"]].astype(float); ka = L.sum(1, keepdims=True); W = L / ka - (1 - L) / (L.shape[1] - ka)
        T += np.einsum("ki,ij,kj->k", W, X @ X.T, W)
    return ((T[1:] >= T[0] - 1e-15).sum() + 1) / len(T)
def plant(kind, size, lab, v, sub=None):
    out = {}
    for dp, d in D.items():
        l = (lab if sub is None else sub)[d["idx"]]
        if kind == "random":   X = d["X"] + size * d["sig"] * l[:, None] * v[None]
        elif kind == "pc1":    X = d["X"] + size * d["sig"] * l[:, None] * d["pc1"][None]
        elif kind == "vessel":                                         # ring's summed state gains a vessel-band-like part: fraction `size` of its norm
            Sn = d["Sn"] + size * np.linalg.norm(d["Sn"], axis=1, keepdims=True) * d["uv"] * l[:, None]
            X = unit(Sn) - d["uf"]
        elif kind == "scale":  X = d["X"] * (1 + size * l[:, None])    # ring-vs-far contrast stronger (or weaker) by `size`
        out[dp] = X
    return out
def run(kind, sizes, nsim, labels="random", half=False):
    res = []
    for size in sizes:
        hits = 0; shift = []
        for _ in range(nsim):
            lab = rng.permutation(ytrue) if labels == "random" else ytrue
            sub = None
            if half:
                sub = np.zeros(18, bool); sub[rng.choice(np.flatnonzero(lab), 5, replace=False)] = True
            v = unit(rng.normal(size=1024))
            Pm = np.vstack([np.arange(18), np.array([rng.permutation(18) for _ in range(NP)])])
            Xs = plant(kind, size, lab, v, sub)
            hits += test(Xs, lab, Pm) < 0.05
            shift.append(np.mean([np.linalg.norm((Xs[dp] - D[dp]["X"])[(lab if sub is None else sub)[D[dp]["idx"]]], axis=1).mean() / D[dp]["sig"] for dp in D]))
        res.append((size, hits / nsim, float(np.mean(shift))))
        print(f"  {kind:7s} labels={labels:6s} half={half} size {size:6.3f}: power {hits / nsim:.3f}  (mean shift = {np.mean(shift):.3f} donor SD)"); sys.stdout.flush()
    return res
def at80(res, col=0):
    s = np.array([r[col] for r in res]); p = np.array([r[1] for r in res])
    for i in range(1, len(s)):
        if p[i - 1] < 0.8 <= p[i]: return s[i - 1] + (0.8 - p[i - 1]) / (p[i] - p[i - 1]) * (s[i] - s[i - 1])
    return np.nan
NS = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
out = {}
out["random"] = run("random", [0, .2, .3, .35, .4, .45, .5, .55, .6, .7], NS)
out["random_true"] = run("random", [.3, .4, .45, .5, .55, .6], NS, labels="true")
out["pc1"] = run("pc1", [0, .4, .6, .7, .8, .9, 1.0, 1.2], NS)
out["random_half"] = run("random", [1.0, 1.2, 1.3, 1.4, 1.6, 1.8], NS, half=True)
out["vessel"] = run("vessel", [.04, .08, .1, .12, .14, .16, .2, .25], NS)
out["scale"] = run("scale", [-1.0, -0.9, -0.75, -0.5, 1.0, 3.0], NS)
for dp, d in D.items():
    print(dp, "median |S_vessel| / |S_niche| =", np.median(np.linalg.norm(d["Sv"], axis=1) / np.linalg.norm(d["Sn"], axis=1)), "; |cos(PC1, mean vessel-far dir)| =", float(abs(d["pc1"] @ unit((d["uv"] - d["uf"]).mean(0)))))
for k, r in out.items():
    print(k, "size at 80% power:", round(float(at80(r)), 3), "| shift in donor SDs at 80%:", round(float(at80(r, 2)), 3))
import json; json.dump(out, open("power_out.json", "w"))
