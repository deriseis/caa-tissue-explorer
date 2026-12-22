# Usage: laminar-python preview_tile.py <tile name, e.g. sea-ad-mtg-H20.33.004-1185930850-upper-1>
# -> results\previews\tile-<name>.png : the inner 500 um box drawn two ways, side by side:
#    left  = every molecule coloured by the SEA-AD cell type of its cell (vessel cells bright)
#    right = the Laminar neighbourhood map (8 um bins; similar colour = similar neighbourhood), vessel cells ringed
import csv, json, os, sys, numpy as np, matplotlib
matplotlib.use("Agg"); import matplotlib.pyplot as plt
from laminar import Field
from laminar.pl import colors, fit_colors
import labels
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
P = os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
name = sys.argv[1]
section_dir, tile = name.rsplit("-", 2)[0], "-".join(name.rsplit("-", 2)[1:])
barcode = section_dir.split("-")[-1]
box = next(t for t in json.load(open(rf"{P}\data\{section_dir}\tiles\tiles.json"))["tiles"] if t["tile"] == tile)
x0, y0, S = box["x_um"], box["y_um"], 500
VCOL = {"endo": "#e0338a", "peri": "#fff27a", "smc": "#ff9a3d", "vlmc": "#3ee8ff"}
OCOL = {"Neuronal: Glutamatergic": "#4a5a8a", "Neuronal: GABAergic": "#6b4a8a"}
SCOL = {"Oligodendrocyte": "#3a6a5a", "OPC": "#3a6a5a", "Astrocyte": "#5a7a4a", "Microglia-PVM": "#8a6a3a"}

# molecules inside the box + cell centroids
xs, ys, cid = [], [], []
with open(rf"{P}\data\{section_dir}\tiles\{tile}.csv", newline="") as f:
    r = csv.reader(f); h = next(r); xi, yi, ci, gi = (h.index(k) for k in ("global_x", "global_y", "cell_id", "gene"))
    for row in r:
        x, y = float(row[xi]), float(row[yi])
        if x0 <= x < x0 + S and y0 <= y < y0 + S and not row[gi].startswith("Blank"):
            xs.append(x); ys.append(y); cid.append(row[ci])
xs, ys, cid = np.array(xs), np.array(ys), np.array(cid)
ids, inv = np.unique(cid, return_inverse=True)
cx = np.bincount(inv, xs) / np.bincount(inv); cy = np.bincount(inv, ys) / np.bincount(inv)
keep = ids != "-1"
cells, _, _ = labels.load({barcode})
m = labels.match(cells, ids[keep], np.c_[cx[keep], cy[keep]], tag=name)
kind = np.full(len(ids), "none", dtype=object)
unit_rows = np.flatnonzero(keep)[m["unit"]]
for u, l in zip(unit_rows, m["lab"]):
    c = cells.iloc[l]
    kind[u] = labels.VESSEL.get(c.sup) or (c["sub"] if c["sub"] in SCOL else c["class"])
mk = kind[inv]

fig, (a, b) = plt.subplots(1, 2, figsize=(20, 10.8), facecolor="#0d0d10")
for ax in (a, b):
    ax.set_facecolor("#0d0d10"); ax.set_xlim(x0, x0 + S); ax.set_ylim(y0 + S, y0); ax.set_aspect("equal")
    ax.set_xticks([]); ax.set_yticks([]); [s.set_visible(False) for s in ax.spines.values()]
    ax.plot([x0 + 20, x0 + 120], [y0 + S - 15] * 2, color="w", lw=2); ax.text(x0 + 70, y0 + S - 22, "100 um", color="w", ha="center", fontsize=10)
other = ~np.isin(mk, list(VCOL))
cols = np.array([OCOL.get(k) or SCOL.get(k) or "#2a2a30" for k in mk[other]])
a.scatter(xs[other], ys[other], s=0.3, c=cols, linewidths=0)
for k, col in VCOL.items():
    s = mk == k; a.scatter(xs[s], ys[s], s=1.2, c=col, linewidths=0)
a.set_title("RNA molecules, coloured by cell type (vessel cells bright)", color="w", fontsize=14, pad=10)

# smooth map: the neighbourhood (disc of radius R) around every point of a fine grid; R and STEP in um
STEP, R = 4.0, 12.0
g = np.arange(STEP / 2, S, STEP); gx, gy = np.meshgrid(x0 + g, y0 + g)
pts = np.c_[gx.ravel(), gy.ravel()]
q = Field.load(rf"{P}\results\tiles\{name}\field.npz").query(points=pts, radius=R)
names = list(q.obs_names); got = np.array([int(n.split("_")[-1]) for n in names])
X = q.obsm["X_laminar"]; rgb = colors(X, basis=fit_colors(X), stretch=1.0)
G = np.full((len(g) * len(g), 3), np.nan); G[got] = rgb; G = G.reshape(len(g), len(g), 3)
# every molecule drawn as a sharp dot, coloured by the neighbourhood map at its position
mc = G[np.clip(((ys - y0) // STEP).astype(int), 0, len(g) - 1), np.clip(((xs - x0) // STEP).astype(int), 0, len(g) - 1)]
ok = ~np.isnan(mc[:, 0])
b.scatter(xs[ok], ys[ok], s=0.55, c=mc[ok], linewidths=0)
for k, col in VCOL.items():
    s = np.isin(kind, [k]); b.scatter(cx[s], cy[s], s=260, facecolors="none", edgecolors="w", linewidths=1.0, alpha=0.9)
b.set_title("Same molecules, coloured by Laminar neighbourhood (white rings = vessel cells)", color="w", fontsize=14, pad=10)
d = name.split("-")[3]
fig.suptitle(f"Donor {d}, {tile.replace('-', ' ')} square, 0.5 x 0.5 mm of human cortex (SEA-AD MERFISH, mapped with Laminar)", color="#bbb", fontsize=13, y=0.985)
fig.tight_layout(rect=(0, 0, 1, 0.96))
out = rf"{P}\results\previews\tile-{name}.png"; fig.savefig(out, dpi=160, facecolor="#0d0d10"); print(out, "vessel cells:", int(np.isin(kind, list(VCOL)).sum()))
