# Usage: python -I tiles.py <section folder>
# Splits the section into a 1 mm grid, scores each square, and writes the 2 best grey-matter squares
# (low white-matter gene MOG share, high neuron-marker share, >= 100k molecules, not overlapping) to tiles\.
import sys, os, csv, collections, json
d = sys.argv[1]; src = os.path.join(d, "cellpose-detected_transcripts.csv")
NEURON = {"RBFOX3", "SATB2", "CUX2", "RORB", "FEZF2", "GAD2", "SLC32A1"}
tot = collections.Counter(); mog = collections.Counter(); neu = collections.Counter()
with open(src, newline="") as f:
    r = csv.reader(f); h = next(r); gi, xi, yi = h.index("gene"), h.index("global_x"), h.index("global_y")
    for row in r:
        g = row[gi]
        if g.startswith("Blank"): continue
        k = (int(float(row[xi]) // 1000), int(float(row[yi]) // 1000))
        tot[k] += 1
        if g == "MOG": mog[k] += 1
        elif g in NEURON: neu[k] += 1
cand = []
for k, n in tot.items():
    if n < 100_000: continue
    # require full neighbours on at least 3 sides so the square is inside tissue, not at the edge
    inside = sum(tot.get((k[0]+dx, k[1]+dy), 0) > 0.5*n for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)))
    if inside < 3: continue
    cand.append((neu[k]/n - mog[k]/n, k, n, mog[k]/n, neu[k]/n))
cand.sort(reverse=True)
pick = [c for c in cand[:2]]
os.makedirs(os.path.join(d, "tiles"), exist_ok=True)
outs = {c[1]: open(os.path.join(d, "tiles", f"grey-{i+1}.csv"), "w", newline="") for i, c in enumerate(pick)}
ws = {k: csv.writer(o) for k, o in outs.items()}
with open(src, newline="") as f:
    r = csv.reader(f); h = next(r)
    for w in ws.values(): w.writerow(h)
    for row in r:
        k = (int(float(row[xi]) // 1000), int(float(row[yi]) // 1000))
        if k in ws: ws[k].writerow(row)
for o in outs.values(): o.close()
info = [{"tile": f"grey-{i+1}", "x_mm": c[1][0], "y_mm": c[1][1], "molecules": c[2], "MOG_share": round(c[3], 4), "neuron_marker_share": round(c[4], 4)} for i, c in enumerate(pick)]
json.dump({"method": "1 mm grid; squares fully inside tissue with >= 100k molecules; ranked by neuron-marker share minus MOG (white matter) share; top 2", "candidates": len(cand), "tiles": info}, open(os.path.join(d, "tiles", "tiles.json"), "w"), indent=1)
print(os.path.basename(d), len(cand), "candidates;", "; ".join(f"{t['tile']} {t['molecules']:,} mol, MOG {t['MOG_share']:.1%}, neuron {t['neuron_marker_share']:.1%}" for t in info))
