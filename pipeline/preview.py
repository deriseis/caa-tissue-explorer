# Usage: laminar-python preview.py  -> results\previews\1mm-tests-preview.png
# Draws each 1 mm test square two ways: molecules coloured by cell-type marker genes, and the Laminar field (shared colour map).
import csv, os, numpy as np, matplotlib
matplotlib.use("Agg"); import matplotlib.pyplot as plt
from laminar import Field
from laminar.pl import colors, fit_colors
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
P = os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# Release copy: LAMINAR_COLOR_BASIS = path to color_basis.npz in your Laminar model folder (the original had a fixed machine path).
CMAP = dict(np.load(os.environ["LAMINAR_COLOR_BASIS"]))
GROUPS = [("Excitatory neurons", "#f2a541", {"SATB2", "CUX2", "RORB", "FEZF2", "SLC24A2", "RBFOX3"}),
          ("Inhibitory neurons", "#e4572e", {"GAD2", "SLC32A1", "LHX6", "PVALB", "VIP", "LAMP5", "NPY", "SV2C"}),
          ("Oligodendrocytes (white matter)", "#4f86c6", {"MOG"}),
          ("Microglia / immune", "#9b5de5", {"CD74", "CTSS", "CD22"}),
          ("Astrocytes", "#2ec4b6", {"ETNPPL", "GPC5", "SLC14A1"}),
          ("Vessel-related (few genes)", "#ff4fa3", {"EBF1", "ITGA8", "NOSTRIN", "ID3", "LAMA4", "DCN", "PRRX1"})]
RUNS = [("Control: no CAA (donor H20.33.001)", r"data\sea-ad-mtg-H20.33.001-1194111462\window-1mm-centre.csv", r"results\1mm-tests\sea-ad-window-1mm\field.npz"),
        ("CAA case: moderate CAA (donor H21.33.028)", r"data\sea-ad-mtg-H21.33.028-1195927756\window-1mm-centre.csv", r"results\1mm-tests\sea-ad-mtg-H21.33.028-1195927756-window-1mm\field.npz")]
BIN = 24
fields = [Field.load(rf"{P}\{fp}").query(bins=BIN) for _, _, fp in RUNS]
RULE = fit_colors(np.concatenate([b.obsm["X_laminar"] for b in fields]))   # one colour rule for both, so colours compare
fig, axes = plt.subplots(2, 2, figsize=(16, 16), facecolor="#111")
for row, (title, csvp, fieldp) in enumerate(RUNS):
    xs, ys, cs = [], [], []
    with open(rf"{P}\{csvp}", newline="") as f:
        r = csv.reader(f); h = next(r); gi, xi, yi = h.index("gene"), h.index("global_x"), h.index("global_y")
        for rw in r:
            for _, col, genes in GROUPS:
                if rw[gi] in genes: xs.append(float(rw[xi])); ys.append(float(rw[yi])); cs.append(col); break
    ax = axes[row, 0]; ax.set_facecolor("#111"); ax.scatter(xs, ys, c=cs, s=0.7, linewidths=0)
    ax.set_title(f"{title}\nmolecules coloured by cell-type marker genes", color="w", fontsize=13)
    b = fields[row]; rgb = colors(b.obsm["X_laminar"], basis=RULE, stretch=0.8)
    ij = np.asarray(b.obsm["lattice"]); ij = ij - ij.min(0); img = np.full((ij[:, 1].max() + 1, ij[:, 0].max() + 1, 3), 0.067)
    img[ij[:, 1], ij[:, 0]] = rgb
    x0b, y0b = b.obsm["spatial"].min(0) - BIN / 2
    ax2 = axes[row, 1]; ax2.set_facecolor("#111")
    ax2.imshow(img, extent=(x0b, x0b + img.shape[1] * BIN, y0b + img.shape[0] * BIN, y0b), interpolation="nearest")
    ax2.set_title(f"{title}\nLaminar tissue embedding field ({BIN} um squares; same colour = similar neighbourhood)", color="w", fontsize=13)
    for a in (ax, ax2):
        a.set_aspect("equal")
        if a is ax: a.invert_yaxis()
        a.set_xticks([]); a.set_yticks([])
        for s in a.spines.values(): s.set_visible(False)
        x0, y1 = min(xs), max(ys); a.plot([x0 + 50, x0 + 250], [y1 + 30, y1 + 30], color="w", lw=2); a.text(x0 + 150, y1 + 25, "200 um", color="w", ha="center", va="bottom", fontsize=10)
handles = [plt.Line2D([], [], marker="o", ls="", color=c, label=n) for n, c, _ in GROUPS]
fig.legend(handles=handles, loc="lower center", ncol=3, facecolor="#111", labelcolor="w", fontsize=12, frameon=False, markerscale=2)
fig.suptitle("SEA-AD human brain (middle temporal gyrus), 1 x 1 mm test squares. Preview only: centre squares may sit in different cortical layers.", color="#bbb", fontsize=12, y=0.995)
fig.tight_layout(rect=(0, 0.04, 1, 0.985))
out = rf"{P}\results\previews\1mm-tests-preview.png"; fig.savefig(out, dpi=110, facecolor="#111"); print(out)
