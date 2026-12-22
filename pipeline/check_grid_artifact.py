# Grid-artifact check on real finished tiles (review 2 follow-up): share of 8 um bin-embedding variance explained by
# lattice position mod k bins, vs a null from randomly shifting positions. offsets 8 should sit at the null.
import glob, os, numpy as np
from laminar import Field
rng = np.random.default_rng(0)
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
P = os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def share(ij, X, k):
    g = (ij[:, 0] % k) * k + (ij[:, 1] % k); u, inv = np.unique(g, return_inverse=True)
    M = np.zeros((len(u), X.shape[1])); np.add.at(M, inv, X); n = np.bincount(inv)[:, None]
    return ((M / n - X.mean(0)) ** 2 * n).sum() / ((X - X.mean(0)) ** 2).sum()
for d in sorted(glob.glob(rf"{P}\results\tiles\*\DONE")):
    d = os.path.dirname(d); b = Field.load(os.path.join(d, "field.npz")).query(bins=8)
    keep = b.obs["n_transcripts"].values >= 5
    ij = np.asarray(b.obsm["lattice"])[keep]; X = b.obsm["X_laminar"][keep]; X = X / np.linalg.norm(X, axis=1, keepdims=True)
    out = []
    for k in (8, 16):
        obs = share(ij, X, k)
        null = [share(np.c_[rng.permutation(ij[:, 0]), rng.permutation(ij[:, 1])], X, k) for _ in range(20)]
        out.append(f"mod {k*8} um: {obs:.3f} (null {np.mean(null):.3f})")
    print(os.path.basename(d)[11:], "|", " | ".join(out))
