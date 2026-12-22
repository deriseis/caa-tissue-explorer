# Review 11: separate reproduction of the primary from saved band sums. Own code only.
import os, numpy as np, csv, itertools, sys
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
R = ROOT
z = np.load(R + r"\analysis\vessel-niche\results\all-tiles\bins\band-sums.npz", allow_pickle=False)
keys = [str(k) for k in z["keys"]]; S = z["S"]; n = z["n"]
print("keys", len(keys), "S", S.shape, "bands", list(z["bands"]))
# labels straight from the downloaded donor metadata csv (independent of labels.py / donors.csv)
meta = {}
for r in csv.DictReader(open(R + r"\data\sea-ad-spatial-donors-caa.csv")):   # release copy: the original read it from the notes folder
    if r["region"] == "middle-temporal-gyrus":
        meta[r["donor"]] = r
donors = sorted({k.split("|")[0] for k in keys})
grp = {}
for d in donors:
    s = meta[d]["Overall CAA Score"]
    grp[d] = 1 if s in ("Mild", "Moderate", "Severe") else 0 if s == "Not identified" else None
    print(d, s, grp[d], meta[d]["Overall AD neuropathological Change"], meta[d]["APOE Genotype"], [k.split("|")[1] for k in keys if k.startswith(d)])
assert None not in grp.values()
y = np.array([grp[d] for d in donors]); print("CAA", y.sum(), "control", (1 - y).sum())
def unit(v): return v / np.linalg.norm(v)
feat = {}
for k, s in zip(keys, S):
    d, depth = k.split("|")
    feat[(d, depth)] = unit(s[1] + s[2]) - unit(s[3] + s[4])
def stat(lab):  # lab: 0/1 per donor in `donors` order
    t = 0.0
    for depth in ("upper", "deep"):
        a = [feat[(d, depth)] for d, l in zip(donors, lab) if l == 1 and (d, depth) in feat]
        c = [feat[(d, depth)] for d, l in zip(donors, lab) if l == 0 and (d, depth) in feat]
        diff = np.mean(a, 0) - np.mean(c, 0)
        t += float(diff @ diff)
    return t
obs = stat(y)
print("observed statistic", obs, "per depth:", [ (dp, sum(1 for d in donors if (d,dp) in feat)) for dp in ("upper","deep")])
# fast version via Gram matrices for many labellings
G = {}
for depth in ("upper", "deep"):
    idx = [i for i, d in enumerate(donors) if (d, depth) in feat]
    X = np.stack([feat[(donors[i], depth)] for i in idx]); G[depth] = (np.array(idx), X @ X.T)
def stats(L):   # L: K x 18 of 0/1
    out = np.zeros(len(L))
    for idx, g in G.values():
        l = L[:, idx].astype(float); ka = l.sum(1, keepdims=True); kc = len(idx) - ka
        W = l / ka - (1 - l) / kc
        out += np.einsum("ki,ij,kj->k", W, g, W)
    return out
assert abs(stats(y[None])[0] - obs) < 1e-12
# exact: all C(18,10) labellings
combos = np.array(list(itertools.combinations(range(18), 10)))
L = np.zeros((len(combos), 18), int); np.put_along_axis(L, combos, 1, 1)
T = stats(L)
print("exact enumeration:", len(T), "labellings; p_exact =", (T >= obs - 1e-15).mean(), "null median", np.median(T), "null 95th pct", np.quantile(T, .95))
rng = np.random.default_rng(20261222)
Lr = np.array([rng.permutation(y) for _ in range(9999)]); Tr = stats(Lr)
print("my 9999 random perms (own seed): p =", ((Tr >= obs).sum() + 1) / 10000)
# script's seed-0 permutations, reproduced
rng0 = np.random.default_rng(0); Pm = np.array([rng0.permutation(18) for _ in range(9999)]); T0 = stats(y[Pm])
print("seed-0 perms as in the script: p =", ((T0 >= obs - 1e-12).sum() + 1) / 10000, "null median", np.median(T0))
# per-depth pieces
for depth in ("upper", "deep"):
    idx, g = G[depth]; l = y[idx].astype(float); W = l / l.sum() - (1 - l) / (len(l) - l.sum())
    Tl = []
    for row in L:
        l2 = row[idx].astype(float)
        if 0 < l2.sum() < len(l2):
            w = l2 / l2.sum() - (1 - l2) / (len(l2) - l2.sum()); Tl.append(w @ g @ w)
    o = W @ g @ W
    print(depth, "n", len(idx), "stat", o, "sqrt", np.sqrt(o), "depth-only exact p", (np.array(Tl) >= o - 1e-15).mean())
np.savez("repro_out.npz", T=T, obs=obs)
