# Usage: laminar-python preview_celltypes.py [out.png] -> results\previews\1mm-celltypes.png
# Each molecule coloured by the SEA-AD cell type of the cell it sits in; vessel cells drawn on top in bright colours.
# Labels come from pipeline\labels.py (duplicates dropped; joined by Cell ID, or by position where SEA-AD renumbered).
import os, sys, csv, numpy as np, matplotlib
matplotlib.use("Agg"); import matplotlib.pyplot as plt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import labels
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
P = os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VESSEL = {"Endo": ("Endothelial (vessel lining)", "#ff3b6b"), "Pericyte": ("Pericytes (wrap capillaries)", "#ffd23f"),
          "SMC": ("Smooth muscle (artery wall)", "#ff8c00"), "VLMC": ("VLMC (vessel / meninges)", "#3ee8ff")}
OTHER = {"Glutamatergic": "#4a5a8a", "GABAergic": "#6b4a8a", "Oligodendrocyte": "#3a6a5a", "OPC": "#3a6a5a",
         "Astrocyte": "#5a7a4a", "Microglia-PVM": "#8a6a3a"}
def kind(sub, sup):
    for k in VESSEL:
        if sup.startswith(k): return k
    if sub in OTHER: return sub
    return "Glutamatergic" if ("IT" in sub or sub.startswith("L")) else "GABAergic"
RUNS = [("Control: no CAA (donor H20.33.001)", "1194111462", r"data\sea-ad-mtg-H20.33.001-1194111462\window-1mm-centre.csv"),
        ("Moderate CAA (donor H21.33.028)", "1195927756", r"data\sea-ad-mtg-H21.33.028-1195927756\window-1mm-centre.csv")]
fig, axes = plt.subplots(1, 2, figsize=(20, 10.8), facecolor="#0d0d10")
lab = labels.load({sec for _, sec, _ in RUNS})[0]
for ax, (title, sec, csvp) in zip(axes, RUNS):
    with open(rf"{P}\{csvp}", newline="") as f:
        r = csv.reader(f); h = next(r); xi, yi, ci = h.index("global_x"), h.index("global_y"), h.index("cell_id")
        mol = [(float(row[xi]), float(row[yi]), row[ci]) for row in r]
    ids = np.array([m[2] for m in mol]); mxy = np.array([m[:2] for m in mol])
    uid, inv = np.unique(ids, return_inverse=True)                       # window cells and their molecule centroids
    uxy = np.stack([np.bincount(inv, mxy[:, k]) / np.bincount(inv) for k in (0, 1)], 1)
    real = ~np.isin(uid, ["-1", ""])
    s = lab[lab.section == sec]; m = labels.match(s, uid[real], uxy[real], sec)
    kinds = np.full(len(uid), "none", dtype=object)
    kinds[np.flatnonzero(real)[m["unit"]]] = [kind(str(a), str(b)) for a, b in zip(s["sub"].values[m["lab"]], s["sup"].values[m["lab"]])]
    cell = dict(zip(uid, kinds))
    pts = {}
    for (x, y), k in zip(mxy, kinds[inv]):
        pts.setdefault(k, []).append((x, y))
    ax.set_facecolor("#0d0d10")
    for k in ["none"] + list(OTHER):
        if k in pts:
            a = np.array(pts[k]); ax.scatter(a[:, 0], a[:, 1], s=0.15, c="#2a2a30" if k == "none" else OTHER[k], linewidths=0)
    for k, (_, col) in VESSEL.items():
        if k in pts:
            a = np.array(pts[k]); ax.scatter(a[:, 0], a[:, 1], s=0.9, c=col, linewidths=0)
    nv = sum(1 for v in cell.values() if v in VESSEL)
    ax.set_title(f"{title}", color="w", fontsize=15, pad=10)
    ax.set_aspect("equal"); ax.invert_yaxis(); ax.set_xticks([]); ax.set_yticks([])
    for sp in ax.spines.values(): sp.set_visible(False)
    a = np.array(pts["none"] if "none" in pts else list(pts.values())[0]); x0, y1 = a[:, 0].min(), a[:, 1].max()
    ax.plot([x0 + 40, x0 + 240], [y1 + 25, y1 + 25], color="w", lw=2); ax.text(x0 + 140, y1 + 18, "200 um", color="w", ha="center", fontsize=10)
handles = [plt.Line2D([], [], marker="o", ls="", color=c, label=n) for n, c in VESSEL.values()] + \
          [plt.Line2D([], [], marker="o", ls="", color=c, label=n) for n, c in [("Excitatory neurons", "#4a5a8a"), ("Inhibitory neurons", "#6b4a8a"),
           ("Oligodendrocytes / OPC", "#3a6a5a"), ("Astrocytes", "#5a7a4a"), ("Microglia / macrophages", "#8a6a3a")]]
fig.legend(handles=handles, loc="lower center", ncol=5, labelcolor="w", fontsize=12, frameon=False, markerscale=3)
fig.suptitle("Human brain cortex, 1 x 1 mm, every dot is one RNA molecule, coloured by the cell it belongs to (SEA-AD cell labels). Vessel cells in bright colours.",
             color="#bbb", fontsize=13, y=0.985)
fig.tight_layout(rect=(0, 0.06, 1, 0.96))
out = sys.argv[1] if len(sys.argv) > 1 else rf"{P}\results\previews\1mm-celltypes.png"; fig.savefig(out, dpi=100, facecolor="#0d0d10"); print(out)
