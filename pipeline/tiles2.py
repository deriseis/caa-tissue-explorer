# Depth-matched tile picking (replaces tiles.py after the 2026-12-22 Fable review).
#
#   python -I tiles2.py scan <section folder>   -> tiles\grid50.npz  (50 um grid: molecule counts per marker)
#   python -I tiles2.py pick <data folder>      -> picks tiles for every section, writes tiles\tiles.json
#   python -I tiles2.py cut  <section folder>   -> tiles\<name>.csv (tile + 100 um halo) for the picks in tiles.json
#
# Method (written into tiles.json):
# - 500 um tiles on a sliding 250 um grid. A cortical layer is a few hundred um thick, so 500 um tiles can sit in
#   one depth band; 1 mm tiles can't.
# - Candidate rules: every 50 um sub-bin inside the tile holds tissue (>= 95% occupied, "occupied" = at least 25% of
#   the section's median sub-bin density); MOG (white-matter gene) share <= 4% (deep grey matter carries 2-4% MOG from myelinated fibres; white matter is > 10%); tile density >= 50% of the
#   section's median tile density.
# - Depth: each candidate has a layer profile from CUX2 (upper layers), RORB (middle), FEZF2 (deep) shares.
#   Two cohort-wide targets: UPPER = median profile of the 25% most CUX2-rich candidates across all donors,
#   DEEP = median profile of the 25% most FEZF2-rich. Each donor gets the 2 candidates closest to UPPER and the 2
#   closest to DEEP, at least 1 mm apart, and only if the profile distance is <= 0.15 (a donor without a close match gets fewer tiles of that kind rather than a mismatched one).
# - Each tile is cut with a 100 um halo so Laminar sees context at the edges; analysis uses only the inner 500 um.
import sys, os, csv, json
import numpy as np

G = 50                      # sub-bin size, um
T = 500                     # tile size, um
STEP = 250                  # tile grid step, um
HALO = 100                  # context margin cut around each tile, um
MAXD = 0.15                 # max layer-profile distance for a tile to count as depth-matched
MARK = ["CUX2", "RORB", "FEZF2", "MOG", "CD74"]


def scan(d):
    # counts per 50 um sub-bin, accumulated on the fly (constant memory even for 15M-molecule sections)
    from collections import Counter
    src = os.path.join(d, "cellpose-detected_transcripts.csv")
    cnt = {k: Counter() for k in ["all"] + MARK}
    with open(src, newline="", encoding="ascii") as f:
        r = csv.reader(f); h = next(r); gi, xi, yi = h.index("gene"), h.index("global_x"), h.index("global_y")
        for row in r:
            g = row[gi]
            if g.startswith("Blank"):
                continue
            key = (int(float(row[yi]) // G), int(float(row[xi]) // G))
            cnt["all"][key] += 1
            if g in cnt:
                cnt[g][key] += 1
    keys = np.array(list(cnt["all"].keys()))
    iy0, ix0 = keys.min(0); ny, nx = keys.max(0) - (iy0, ix0) + 1
    out = {"x0": float(ix0 * G), "y0": float(iy0 * G)}
    for k, c in cnt.items():
        grid = np.zeros((ny, nx), np.int32)
        for (iy, ix), n in c.items():
            grid[iy - iy0, ix - ix0] = n
        out[k] = grid
    os.makedirs(os.path.join(d, "tiles"), exist_ok=True)
    np.savez_compressed(os.path.join(d, "tiles", "grid50.npz"), **out)
    print(os.path.basename(d), "scanned", int(out["all"].sum()), "molecules, grid", out["all"].shape)


def candidates(d):
    z = np.load(os.path.join(d, "tiles", "grid50.npz"))
    allg = z["all"]; occ_thr = 0.25 * np.median(allg[allg > 0])
    k, s = T // G, STEP // G
    ny, nx = allg.shape
    c = []
    for iy in range(0, ny - k + 1, s):
        for ix in range(0, nx - k + 1, s):
            blk = allg[iy:iy + k, ix:ix + k]
            occ = float((blk >= occ_thr).mean()); n = int(blk.sum())
            if occ < 0.95 or n == 0:
                continue
            sh = {m: float(z[m][iy:iy + k, ix:ix + k].sum()) / n for m in MARK}
            c.append({"x_um": float(z["x0"] + ix * G), "y_um": float(z["y0"] + iy * G), "molecules": n,
                      "occupancy": round(occ, 3), **{f"{m}_share": round(sh[m], 5) for m in MARK}})
    if c:
        med = np.median([t["molecules"] for t in c])
        c = [t for t in c if t["MOG_share"] <= 0.04 and t["molecules"] >= 0.5 * med]
    return c


def profile(t):
    v = np.array([t["CUX2_share"], t["RORB_share"], t["FEZF2_share"]])
    return v / max(v.sum(), 1e-9)


def pick(data):
    secs = sorted(os.path.join(data, n) for n in os.listdir(data) if n.startswith("sea-ad-mtg-"))
    cand = {s: candidates(s) for s in secs}
    pool = [t for c in cand.values() for t in c]
    P = np.array([profile(t) for t in pool])
    up = np.median(P[P[:, 0] >= np.quantile(P[:, 0], 0.75)], 0)
    dp = np.median(P[P[:, 2] >= np.quantile(P[:, 2], 0.75)], 0)
    targets = {"upper": up.round(4).tolist(), "deep": dp.round(4).tolist()}
    for s in secs:
        chosen = []
        for name, tgt in (("upper", up), ("deep", dp)):
            ranked = sorted(cand[s], key=lambda t: float(np.linalg.norm(profile(t) - tgt)))
            n = 0
            for t in ranked:
                if float(np.linalg.norm(profile(t) - tgt)) > MAXD:
                    break
                if all(np.hypot(t["x_um"] - u["x_um"], t["y_um"] - u["y_um"]) >= 1000 for u in chosen):
                    chosen.append({**t, "tile": f"{name}-{n + 1}", "depth_target": name,
                                   "profile_distance": round(float(np.linalg.norm(profile(t) - tgt)), 4)})
                    n += 1
                if n == 2:
                    break
        info = {"method": "tiles2.py: 500 um tiles (250 um grid), >=95% of 50 um sub-bins occupied, MOG <= 4%, density >= 50% of section median; "
                          "2 tiles closest to a cohort-wide UPPER-layer profile and 2 closest to a DEEP-layer profile (CUX2/RORB/FEZF2), profile distance <= 0.15, >= 1 mm apart; "
                          "cut with a 100 um halo, analyse the inner 500 um.",
                "cohort_targets_CUX2_RORB_FEZF2": targets, "candidates": len(cand[s]), "tiles": chosen}
        if len(chosen) < 4:
            info["WARNING"] = f"only {len(chosen)} tiles met the rules"
        json.dump(info, open(os.path.join(s, "tiles", "tiles.json"), "w"), indent=1)
        print(os.path.basename(s), f"{len(cand[s])} candidates ->", ", ".join(f"{t['tile']} d={t['profile_distance']}" for t in chosen))
    print("targets", targets)


def cut(d):
    tdir = os.path.join(d, "tiles")
    for old in os.listdir(tdir):                       # remove stale tiles from earlier picks
        if old.endswith(".csv"):
            os.remove(os.path.join(tdir, old))
    tiles = json.load(open(os.path.join(tdir, "tiles.json")))["tiles"]
    boxes = [(t["tile"], t["x_um"] - HALO, t["y_um"] - HALO, t["x_um"] + T + HALO, t["y_um"] + T + HALO) for t in tiles]
    outs = {b[0]: open(os.path.join(tdir, f"{b[0]}.csv"), "w", newline="", encoding="ascii") for b in boxes}
    ws = {k: csv.writer(o) for k, o in outs.items()}
    counts = {b[0]: 0 for b in boxes}
    with open(os.path.join(d, "cellpose-detected_transcripts.csv"), newline="", encoding="ascii") as f:
        r = csv.reader(f); h = next(r); xi, yi = h.index("global_x"), h.index("global_y")
        for w in ws.values():
            w.writerow(h)
        for row in r:
            x, y = float(row[xi]), float(row[yi])
            for name, a, b, c2, d2 in boxes:
                if a <= x < c2 and b <= y < d2:
                    ws[name].writerow(row); counts[name] += 1
    for o in outs.values():
        o.close()
    print(os.path.basename(d), counts)


if __name__ == "__main__":
    {"scan": scan, "pick": pick, "cut": cut}[sys.argv[1]](sys.argv[2])
