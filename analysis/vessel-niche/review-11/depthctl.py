import os, numpy as np
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
z = np.load(rf"{ROOT}\analysis\vessel-niche\results\all-tiles\bins\band-sums.npz")
S = {tuple(str(k).split("|")): s for k, s in zip(z["keys"], z["S"])}
u = lambda v: v / np.linalg.norm(v)
don = sorted({k[0] for k in S if (k[0], "upper") in S and (k[0], "deep") in S})
rng = np.random.default_rng(5)
for name, f in (("niche-far", lambda s: u(s[1] + s[2]) - u(s[3] + s[4])), ("far", lambda s: u(s[3] + s[4])), ("vessel-far", lambda s: u(s[0]) - u(s[3] + s[4]))):
    Dm = np.stack([f(S[(d, "upper")]) - f(S[(d, "deep")]) for d in don]); G = Dm @ Dm.T
    sg = np.vstack([np.ones(len(don)), rng.choice([-1, 1], (9999, len(don)))]) / len(don)
    T = np.einsum("ki,ij,kj->k", sg, G, sg)
    print(f"real-data control of the statistic, upper vs deep within donor ({len(don)} donors), {name}: stat {T[0]:.5f}, null median {np.median(T[1:]):.5f}, sign-flip p = {((T[1:] >= T[0]).sum() + 1) / 10000}")
