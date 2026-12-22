# Fake-donor full-path check of vessel_niche.run_full (output goes to the folder given as the first argument, outside the project), plus:
#  (a) real per-tile label matching on cellpose centroids (exercises labels.match on the renumbered/duplicated sections),
#  (b) false-positive calibration of the primary test and the family-wise p on synthetic null donors.
import os, sys, argparse
for k in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"): os.environ[k] = "2"
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Note: `pipeline` is imported from CAA_ROOT, not from this repository.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "pipeline"))
import numpy as np, pandas as pd
import vessel_niche as vn, labels

OUT = sys.argv[1]
P = ROOT
what = sys.argv[2] if len(sys.argv) > 2 else "all"

if what in ("all", "match"):
    exp = vn.expected_tiles(rf"{P}\data")
    cells, _, _ = labels.load(set(exp.barcode))
    rows = []
    for _, r in exp.iterrows():
        z = np.load(rf"{P}\analysis\celltypes\cellpose_counts\{r.barcode}.npz")
        ids, cnt, xy = z["cells"], z["counts"].sum(1), z["xy"]
        ext = np.all((xy >= [r.x_um - 100, r.y_um - 100]) & (xy < [r.x_um + 600, r.y_um + 600]), 1)
        sc = cells[cells.section == r.barcode]
        m = labels.match(sc, ids[ext], xy[ext], f"{r.donor} {r.tile}")
        lab = np.zeros(ext.sum(), bool); lab[m["unit"]] = True
        inner = np.all((xy[ext] >= [r.x_um + 50, r.y_um + 50]) & (xy[ext] < [r.x_um + 450, r.y_um + 450]), 1)
        big = inner & (cnt[ext] >= 20)
        rows.append({"donor": r.donor, "barcode": r.barcode, "tile": r.tile, "how": m["how"], "offset_um": round(m["offset_um"], 2),
                     "big_cells": int(big.sum()), "retention": round((big & lab).sum() / max(big.sum(), 1), 3)})
    q = pd.DataFrame(rows); q.to_csv(os.path.join(OUT, "tile-match-qc.csv"), index=False)
    print(q.to_string(index=False))
    print("retention range over tiles:", q.retention.min(), "-", q.retention.max())

if what in ("all", "full"):
    cache = {}
    real = vn.tile_units
    def fake(field_path, box, edge, sec_cells, seed, tag=""):
        if "res" not in cache:
            c, _, _ = labels.load({"1194111462"})
            cache["res"] = real(rf"{P}\results\offsets-check\offsets-8\field.npz", (3270.0, 5418.0, 400.0), edge,
                                c[c.section == "1194111462"], seed=0, tag="crop")
        res, rng = cache["res"], np.random.default_rng(seed + 1000)
        units = {}
        for name, u in res["units"].items():
            i = rng.integers(0, len(u["n"]), len(u["n"]))
            units[name] = {"S": u["S"][i], "n": u["n"][i], "X": u["X"][i], "genes": u["genes"], "xy": u["xy"][i],
                           "band": {k: b[i] for k, b in u["band"].items()}, "null": {k: b[:, i] for k, b in u["null"].items()}}
        qc = dict(res["qc"])
        ret = 0.55 if "H21.33.012" in tag else rng.uniform(0.75, 0.92)
        qc.update(retention=ret, cells_big_labelled=int(ret * qc["cells_big"]), marker_molecules=qc["marker_molecules"] * rng.uniform(0.7, 1.3))
        return {"units": units, "qc": qc, "vessel_xy": res["vessel_xy"]}
    vn.tile_units = fake
    vn.tile_status = lambda exp, results: ["done"] * len(exp)
    vn.run_full(argparse.Namespace(edge=50.0, maxd=0.08, perms=int(os.environ.get("PERMS", "9999")), allow_partial=False, out=os.path.join(OUT, "fake-results")))

if what in ("all", "calib"):
    NP = int(os.environ.get("PERMS", "1999")); NC = int(os.environ.get("COHORTS", "200"))
    cohort = [f"D{i:02d}" for i in range(18)]; y = np.array([True] * 10 + [False] * 8)
    SCEN = ("pure null", "covariate-confounded null (ADNC tracks CAA and drives the features)",
            "linear confounded null (as above, features not unit-normalised)")
    for scen in [SCEN[int(i)] for i in os.environ.get("SCEN", "0,1,2").split(",")]:
        rng = np.random.default_rng(7)
        prim, fam, raw_any, fl_prim, fl_all = [], [], [], {c: [] for c in vn.COVARIATES}, []
        sp, sa = {c: [] for c in vn.STRATA}, {c: [] for c in vn.STRATA}
        for rep in range(NC):
            pa = lambda caa: [.1, .3, .6] if (caa and scen != "pure null") else ([.6, .3, .1] if scen != "pure null" else [1/3] * 3)
            adnc = np.array([rng.choice([1, 2, 3], p=pa(c)) for c in y]).astype(float)   # 3 levels, as in this cohort
            apoe = (rng.random(18) < np.where(y, .5, .1)).astype(float)
            tabs, vec = [], {}
            for depth in vn.DEPTHS:
                for i, d in enumerate(cohort):
                    if depth == "upper" and i == 0:
                        continue
                    raw = {g: rng.normal(size=1024) + 3 * rng.normal(size=1024) * (g == "far") for g in ("vessel", "niche", "far")}
                    if scen != "pure null":
                        for g in raw: raw[g][:20] += 2.0 * adnc[i]
                    u = raw if scen.startswith("linear") else {g: vn.unitv(v) for g, v in raw.items()}
                    vec[(d, depth)] = {**u, "niche-far": u["niche"] - u["far"], "vessel-far": u["vessel"] - u["far"]}
                    tabs.append({"donor": d, "depth": depth, "group": "CAA" if y[i] else "control",
                                 "niche excess": rng.normal() + (adnc[i] if scen != "pure null" else 0), "vessel excess": rng.normal(),
                                 "ADNC": adnc[i], "APOE4": apoe[i], "retention": rng.random(),
                                 "log_molecules_per_tile": rng.normal(), **{f"molecules_{g}": 1.0 for g in vn.GROUPS}})
            tab = pd.DataFrame(tabs)
            st = vn.run_tests({(vn.MAIN, "bins"): (tab, vec, vn.donor_masks(tab, cohort, {}))}, cohort, y, NP, seed=rep)
            pr = st[st.role == "primary"].iloc[0]; sec = st[st.role == "secondary"]
            prim.append(pr.p); fam.append(sec.p_FWER.min()); raw_any.append(sec.p.min())
            for c in vn.COVARIATES: fl_prim[c].append(pr[f"p_FL_{c}"])
            mt = st[st.role.isin(["primary", "secondary"])]
            fl_all.append((mt.p_FL_ADNC < .05).mean())
            for c in vn.STRATA: sp[c].append(pr[f"p_strat_{c}"]); sa[c].append((mt[f"p_strat_{c}"] < .05).mean())
        r = lambda v: float(np.mean(np.array(v) < .05))
        print(f"CALIBRATION [{scen}], {NC} cohorts x {NP} permutations, one donor missing at one depth:")
        print(f"  primary p<0.05: {r(prim):.3f}; any secondary family-wise p<0.05: {r(fam):.3f}; any secondary raw p<0.05: {r(raw_any):.3f}")
        print("  Freedman-Lane, primary p<0.05: " + ", ".join(f"{c} {r(v):.3f}" for c, v in fl_prim.items())
              + f"; FL-ADNC across the {len(mt)} bins tests (1 primary + {len(mt) - 1} secondaries): {np.mean(fl_all):.3f}")
        print("  Stratified permutation, primary p<0.05: " + ", ".join(f"{c} {r(v):.3f}" for c, v in sp.items())
              + "; across the bins tests: " + ", ".join(f"{c} {np.mean(v):.3f}" for c, v in sa.items()), flush=True)
