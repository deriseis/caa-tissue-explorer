# Vessel-niche analysis of the Laminar tile fields (runs AFTER run-tiles.ps1). Spec and the PRE-SPECIFIED primary
# test: analysis\vessel-niche\README.md (review 4-6 fixes applied).
#
#   laminar-python vessel_niche.py            -> analysis\vessel-niche\results\  (every finished tile; prints missing ones)
#   laminar-python vessel_niche.py --test     -> analysis\vessel-niche\test\     (the 400 um offsets-8 crop + stats self-test)
#   options: --edge 50 (um dropped inside each tile), --maxd 0.08 (sensitivity cut on profile distance),
#            --perms 9999 (donor-label permutations, shared by every test; >= 4999 for a full run), --out <folder>,
#            --allow-partial (run with missing tiles; the primary is then PROVISIONAL and no lead is computed)
#
# Question: do the neighbourhoods around blood vessels look different (Laminar embedding) in CAA donors vs controls?
# - Vessel map (main): SEA-AD vessel cells (Endo/Pericyte/SMC/VLMC) of the whole section, via pipeline\labels.py.
#   Label-free map (required sensitivity pass): 8 um bins with >= 3 EBF1/NOSTRIN/DCN molecules.
# - Units: 16 um bins inside the inner tile box (main) and labelled non-vessel cells (secondary).
# - Bands by distance to the nearest vessel point: 0-16 = "vessel" (the vessel cell itself), 16-64 = "niche",
#   >= 64 = "far". Per donor and depth the band embedding is the unit vector of the summed Laminar states.
# - Primary: bins, niche-minus-far, sum over depths of squared CAA-vs-control centroid distances, donor-label
#   permutation. Secondary tests: min-p (Westfall-Young) family-wise p. Freedman-Lane passes for ADNC, APOE4, retention and
#   log molecules per tile. Probe AUC is descriptive only.
import os, sys, json, glob, argparse, warnings
for _k in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ.setdefault(_k, "2")
os.environ.setdefault("CUDA_VISIBLE_DEVICES", "-1")
import numpy as np, pandas as pd
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # python -I leaves the script folder off sys.path
import labels

# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
P = os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EDGES = [0, 16, 32, 64, 128, np.inf]
BANDS = ["0-16", "16-32", "32-64", "64-128", ">128"]
GROUPS = {"vessel": [0], "niche": [1, 2], "far": [3, 4]}
FEATURES = ["niche-far", "vessel-far", "niche", "vessel", "far"]
SCALARS = ["niche excess", "vessel excess"]
DEPTHS = ("upper", "deep")
MAIN = "all-tiles"
PRIMARY = (MAIN, "bins", "both", "niche-far")
PINNED = {"edge": 50.0, "perms": 9999}   # pre-specification amendment (README): any other value -> PROVISIONAL
EXPECTED_TILES = 69                       # tiles in the tiles.json files when the test was pre-specified
DECLARED_FAILED = ()                      # tile names declared failed for good, dated in the README BEFORE the run
STRATA = ("ADNC", "APOE4")                # exact stratified permutation within these levels (review 6, M-1)
OFFSET_FLAG_UM = labels.OFFSET_WARN_UM
COVARIATES = ["ADNC", "APOE4", "retention", "log_molecules_per_tile"]
MARKERS, MARK_MIN, BIG = ("EBF1", "NOSTRIN", "DCN"), 3, 20
WORST = ("H21.33.025", "H21.33.028", "H21.33.013")    # review 4, H4: worst data quality
LOW_MATCH = 0.7          # cells unit: donor flagged if a tile labels < 70% of its cells with >= 20 molecules
NULL_R, BIN, T = 50, 16.0, 500.0
ADNC = {"Not AD": 0, "Low": 1, "Intermediate": 2, "High": 3}
BLUES = ["#0a2f6b", "#2f6fd0", "#7fb0ec", "#c4dcf7", "#eef4fc"]   # near (dark) -> far (light)
GROUP_COL = {"control": "#257de0", "CAA": "#f47230"}


# ---------------------------------------------------------------- inputs
def expected_tiles(data):
    """Every tile picked by tiles2.py: one row per tile with its box and depth covariates."""
    rows = []
    for j in sorted(glob.glob(os.path.join(data, "sea-ad-mtg-*", "tiles", "tiles.json"))):
        sec = os.path.basename(os.path.dirname(os.path.dirname(j)))
        _, _, _, donor, barcode = sec.split("-")
        rows += [{"section": sec, "donor": donor, "barcode": barcode, **t} for t in json.load(open(j))["tiles"]]
    return pd.DataFrame(rows)


def tile_status(exp, results):
    st = []
    for _, r in exp.iterrows():
        d = os.path.join(results, f"{r.section}-{r.tile}")
        if os.path.exists(os.path.join(d, "DONE")) and os.path.exists(os.path.join(d, "field.npz")):
            st.append("done")
        elif os.path.isdir(d):
            st.append("folder without DONE (running or failed)")
        else:
            st.append("failed earlier, not redone" if glob.glob(d + ".failed-*") else "not run")
    return st


def group_of(score):
    s = str(score)
    return "CAA" if s in ("Mild", "Moderate", "Severe") else "control" if s == "Not identified" else "unknown"


def dense(X):
    return np.asarray(X.toarray() if hasattr(X, "toarray") else X, np.float64)


def gene_cols(a, names):
    v = list(map(str, a.var_names))
    return dense(a.X[:, [v.index(g) for g in names if g in v]])


# ---------------------------------------------------------------- per tile
def band_of(dist):
    return np.digitize(dist, EDGES[1:-1]).astype(np.int8)       # 0..4


def bands_to(points, xy):
    from scipy.spatial import cKDTree
    return band_of(cKDTree(points).query(xy)[0]) if len(points) else np.full(len(xy), len(BANDS) - 1, np.int8)


def tile_units(field_path, box, edge, sec_cells, seed, tag=""):
    """One tile -> {"units": {bins, cells}: S, n, X, genes, xy, band/null per vessel map; "qc": numbers}.
    null[map] = bands after re-centring on NULL_R sets of random pseudo-vessel points (same count as the map's vessel
    points in the field, placed on random occupied bins), which keeps the tissue's spatial correlation (M2)."""
    from laminar import Field
    f = Field.load(field_path)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        b, b8, c = f.query(bins=BIN), f.query(bins=8.0), f.query(by="cell_id")
    x0, y0, size = box
    lo, hi = np.array([x0 + edge, y0 + edge]), np.array([x0 + size - edge, y0 + size - edge])
    bxy = np.asarray(b.obsm["spatial"], float)
    ll = np.asarray(b.obsm["lattice"], float) * BIN               # whole 16 um squares inside the box only
    keep_b = np.all((ll >= lo - 1e-6) & (ll + BIN <= hi + 1e-6), 1)
    cxy, cn = np.asarray(c.obsm["spatial"], float), c.obs["n_transcripts"].values
    m = labels.match(sec_cells, c.obs_names, cxy, tag)            # C2: by Cell ID, or by position if renumbered
    lab = np.zeros(len(cxy), bool); lab[m["unit"]] = True
    isv = np.zeros(len(cxy), bool); isv[m["unit"]] = sec_cells["vessel"].values[m["lab"]]
    in_c = np.all((cxy >= lo) & (cxy < hi), 1)
    big = in_c & (cn >= BIG)
    vmap = {"labels": sec_cells.loc[sec_cells.vessel, ["x", "y"]].values.astype(float),
            "markers": np.asarray(b8.obsm["spatial"], float)[gene_cols(b8, MARKERS).sum(1) >= MARK_MIN]}
    inside = lambda p: int(np.all((p >= lo) & (p < hi), 1).sum()) if len(p) else 0
    ext_lo, ext_hi = bxy.min(0), bxy.max(0)
    rng = np.random.default_rng(seed)
    units = {}
    for name, a, keep, xy in (("bins", b, keep_b, bxy), ("cells", c, lab & ~isv & in_c, cxy)):
        units[name] = {"S": np.asarray(a.obsm["sum"], np.float64)[keep], "n": a.obs["n_transcripts"].values[keep].astype(np.int64),
                       "X": dense(a.X[keep]), "genes": list(map(str, a.var_names)), "xy": xy[keep], "band": {}, "null": {}}
    for mp, pts in vmap.items():
        n_v = int(np.all((pts >= ext_lo) & (pts <= ext_hi), 1).sum()) if len(pts) else 0
        pseudo = [bxy[rng.choice(len(bxy), min(n_v, len(bxy)), replace=False)] for _ in range(NULL_R)]
        for u in units.values():
            u["band"][mp] = bands_to(pts, u["xy"])
            u["null"][mp] = np.stack([bands_to(p, u["xy"]) for p in pseudo]) if len(u["xy"]) else np.zeros((NULL_R, 0), np.int8)
    qc = {"matched_by": m["how"], "cells_matched": m["matched"], "match_offset_um": m["offset_um"],
          "cells_big": int(big.sum()), "cells_big_labelled": int((big & lab).sum()),
          "n_vessel_labels": inside(vmap["labels"]), "n_vessel_markers": inside(vmap["markers"]),
          "marker_molecules": float(gene_cols(b, MARKERS)[keep_b].sum()), "area_mm2": float(np.prod(hi - lo)) / 1e6}
    qc["retention"] = qc["cells_big_labelled"] / max(qc["cells_big"], 1)
    return {"units": units, "qc": qc, "vessel_xy": vmap}


def band_sums(u, mp, genes):
    """Sum S, molecules, units and gene counts per band (genes aligned to the shared list), plus the vessel/niche/far
    sums under each pseudo-vessel re-centring."""
    col = [genes.index(g) for g in u["genes"]]
    oh = lambda band: (band[None, :] == np.arange(len(BANDS))[:, None]).astype(np.float64)   # bands x units
    M = oh(u["band"][mp])
    G = np.zeros((len(BANDS), len(genes))); G[:, col] = M @ u["X"]
    out = {"S": M @ u["S"], "n": M @ u["n"], "units": M.sum(1), "G": G}
    nul = np.stack([oh(r) @ u["S"] for r in u["null"][mp]]) if len(u["null"][mp]) else np.zeros((0, len(BANDS), u["S"].shape[1]))
    for g, i in GROUPS.items():
        out[f"null_{g}"] = nul[:, i].sum(1).astype(np.float32)
    return out


# ---------------------------------------------------------------- per donor-depth
def unitv(v):
    nv = np.linalg.norm(v, axis=-1, keepdims=True)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(nv > 0, v / nv, np.nan)


def cosd(a, b):
    return float(1 - np.dot(unitv(a), unitv(b)))


def pool(tile_sums, tiles):
    agg = {}
    for _, r in tiles.iterrows():
        s, key = tile_sums[r["name"]], (r.donor, r.depth_target)
        agg[key] = {k: v.copy() for k, v in s.items()} if key not in agg else {k: agg[key][k] + s[k] for k in s}
    return agg


def donor_table(agg, tiles, don):
    """One row per donor-depth (covariates, QC, band distances, floors) and the feature vectors."""
    rows, vec = [], {}
    for (donor, depth), s in sorted(agg.items()):
        tt = tiles[(tiles.donor == donor) & (tiles.depth_target == depth)]
        cv = don.loc[donor] if donor in don.index else pd.Series(dtype=str)
        S = {g: s["S"][i].sum(0) for g, i in GROUPS.items()}
        mol = {g: float(s["n"][i].sum()) for g, i in GROUPS.items()}
        area = tt.area_mm2.sum()
        row = {"donor": donor, "depth": depth, "group": group_of(cv.get("Overall CAA Score", "")),
               "CAA_score": cv.get("Overall CAA Score", ""), "ADNC_stage": cv.get("Overall AD neuropathological Change", ""),
               "ADNC": ADNC.get(cv.get("Overall AD neuropathological Change", ""), np.nan),
               "APOE4": {"Y": 1.0, "N": 0.0}.get(cv.get("APOE4 Status", ""), np.nan), "Braak": cv.get("Braak", ""),
               "age": cv.get("Age at Death", ""), "sex": cv.get("Sex", ""), "arteriolosclerosis": cv.get("Arteriolosclerosis", ""),
               "n_tiles": len(tt), "log_molecules_per_tile": np.log(tt.molecules.mean()), "MOG_share_mean": tt.MOG_share.mean(),
               "CD74_share_mean": tt.CD74_share.mean(), "profile_d_max": tt.profile_distance.max(),
               "retention": tt.cells_big_labelled.sum() / max(tt.cells_big.sum(), 1),
               "vessel_marker_molecules_per_mm2": tt.marker_molecules.sum() / area,
               "marker_molecules_per_labelled_vessel_cell": tt.marker_molecules.sum() / tt.n_vessel_labels.sum() if tt.n_vessel_labels.sum() else np.nan,
               "labelled_vessel_cells_per_mm2": tt.n_vessel_labels.sum() / area, "marker_vessel_points_per_mm2": tt.n_vessel_markers.sum() / area}
        for g in GROUPS:
            row[f"molecules_{g}"] = mol[g]
        for g in ("vessel", "niche"):
            obs = cosd(S[g], S["far"]) if mol[g] and mol["far"] else np.nan
            nul = [cosd(a, b) for a, b in zip(s[f"null_{g}"], s["null_far"]) if a.any() and b.any()]
            row[f"cosdist_{g}_far"], row[f"cosdist_{g}_far_floor"] = obs, float(np.median(nul)) if nul else np.nan
            row[f"{g} excess"] = obs - row[f"cosdist_{g}_far_floor"]
        for bi, bn in enumerate(BANDS):
            row[f"units_{bn}"], row[f"molecules_{bn}"] = int(s["units"][bi]), int(s["n"][bi])
            row[f"cosdist_{bn}_far"] = cosd(s["S"][bi], S["far"]) if s["n"][bi] and mol["far"] else np.nan
        rows.append(row)
        u = {g: unitv(v) for g, v in S.items()}
        vec[(donor, depth)] = {**u, "niche-far": u["niche"] - u["far"], "vessel-far": u["vessel"] - u["far"]}
    return pd.DataFrame(rows), vec


def spread(vec, tab, depth):
    """Median pairwise cosine distance between donors' u_niche, and between their u_far, at one depth (label-blind)."""
    out = []
    for g in ("niche", "far"):
        U = np.stack([vec[(d, depth)][g] for d in tab[tab.depth == depth].donor])
        U = U[np.isfinite(U).all(1)]
        D = 1 - U @ U.T
        out.append(float(np.median(D[np.triu_indices(len(U), 1)])) if len(U) > 1 else np.nan)
    return out


def donor_masks(tab, cohort, excluded):
    """M3: one donor set per depth, used by every test and the gene tables: known group, molecules in niche and far.
    -> {depth: (used, {donor: reason}, {donor: reason} of used donors with an empty 0-16 um band)}. The 0-16 um band
    is thin in the cells unit (a few cells per donor-depth), so an empty one drops the donor from the vessel-band
    tests only (see donors_for), not from the niche tests."""
    out = {}
    for depth in DEPTHS:
        t = tab[tab.depth == depth].set_index("donor")
        used, why = [], {}
        for d in cohort:
            if d in excluded:
                why[d] = excluded[d]
            elif d not in t.index:
                why[d] = f"no {depth} tiles in this pass"
            elif t.loc[d, "group"] not in ("CAA", "control"):
                why[d] = "CAA group unknown"
            elif any(not t.loc[d, f"molecules_{g}"] > 0 for g in ("niche", "far")):
                why[d] = "no molecules in " + "/".join(g for g in ("niche", "far") if not t.loc[d, f"molecules_{g}"] > 0)
            else:
                used.append(d)
        out[depth] = (used, why, {d: "no molecules in the 0-16 um band (vessel-band tests only)"
                                  for d in used if not t.loc[d, "molecules_vessel"] > 0})
    return out


def donors_for(masks, depth, feature):
    """The depth's donor mask; features built on the 0-16 um band also need molecules in it."""
    used, why, nov = masks[depth]
    return ([d for d in used if d not in nov], {**why, **nov}) if "vessel" in feature else (used, why)


# ---------------------------------------------------------------- statistics (donor = unit)
def perm_stats(blocks, Y):
    """Sum over blocks of the squared CAA-minus-control centroid distance, for every label row of Y (K x donors).
    blocks: (X rows = donors, idx into the global donor list). Uses the Gram matrix, so it is fast for 1024-d X."""
    out = np.zeros(len(Y))
    for X, idx, _ in blocks:
        L = Y[:, idx].astype(float); ka = L.sum(1, keepdims=True)
        W = L / np.maximum(ka, 1) - (1 - L) / np.maximum(len(idx) - ka, 1)
        out += np.einsum("ki,ij,kj->k", W, X @ X.T, W)
    return out


def fl_stats(blocks, y, cov, Pm):
    """Freedman-Lane: per block, residualise the features (r) and the group (g) on [1, covariate]; permute g with the
    shared donor permutation and re-residualise it (W); statistic = sum over blocks of |W r|^2 / (|W|^2 |g|^2).
    A depth missing a donor follows the permutation's cycle on past the missing donor (splice), so donors present at
    both depths keep the same pairing at both depths. Row 0 of Pm must be the identity (observed)."""
    out = np.zeros(len(Pm))
    for X, idx, cv in blocks:
        c = cv[cov]
        if not np.isfinite(c).all():
            return np.full(len(Pm), np.nan)
        Z = np.column_stack([np.ones(len(idx)), c])
        R = np.eye(len(idx)) - Z @ np.linalg.pinv(Z)
        r, g = R @ X, R @ y[idx].astype(float)
        if g @ g < 1e-12:                                          # group fully explained by the covariate
            return np.full(len(Pm), np.nan)
        pos = np.full(Pm.shape[1], -1); pos[idx] = np.arange(len(idx))
        tgt = Pm[:, idx]
        while (pos[tgt] < 0).any():                                # image is a donor missing at this depth: follow on
            bad = pos[tgt] < 0
            tgt = np.where(bad, np.take_along_axis(Pm, np.where(bad, tgt, 0), 1), tgt)
        W = g[pos[tgt]] @ R                                        # permuted group residual, re-residualised
        out += np.einsum("ki,ij,kj->k", W, r @ r.T, W) / np.maximum((W * W).sum(1), 1e-12) / (g @ g)
    return out


def strat_perms(levels, perms, rng):
    """Donor permutations that only swap donors within the same level (row 0 = observed)."""
    P = np.tile(np.arange(len(levels)), (perms + 1, 1))
    for s in np.unique(levels):
        i = np.flatnonzero(levels == s)
        P[1:, i] = rng.permuted(np.tile(i, (perms, 1)), axis=1)
    return P


def pvalue(null, obs):
    return float(((null >= obs - 1e-12 * max(1.0, abs(obs))).sum() + 1) / (len(null) + 1))


def maxstat_fwer(T):
    """Family-wise p by min-p (Westfall-Young). T: (perms+1) x tests, row 0 observed, every column computed on the
    same permuted labels. Each statistic is first turned into its permutation p-value among all perms+1 rows (a 1-d
    rank test and a 1024-d distance have very differently shaped nulls); the family-wise p of a test is the share of
    rows whose smallest p is at least as small as its own."""
    P_ = np.empty_like(T, dtype=float)
    for j in range(T.shape[1]):
        s = np.sort(T[:, j]); tol = 1e-12 * np.maximum(1, np.abs(T[:, j]))
        P_[:, j] = (len(s) - np.searchsorted(s, T[:, j] - tol, "left")) / len(s)
    mn = P_.min(1)
    return np.array([(mn <= p + 1e-15).mean() for p in P_[0]])


def lpo_probe(X, y):
    """Leave-pair-out difference-of-centroids probe (descriptive only). For each (CAA, control) pair, train on the
    other donors and count the pair right if the CAA donor scores higher. -> per-donor mean held-out score, AUC."""
    a, c = np.flatnonzero(y), np.flatnonzero(~y)
    sa, sc = X[a].sum(0), X[c].sum(0)
    tot, k, right = np.zeros(len(y)), np.zeros(len(y)), 0.0
    for i in a:
        ma = (sa - X[i]) / (len(a) - 1)
        for j in c:
            mc = (sc - X[j]) / (len(c) - 1)
            w, mid = ma - mc, (ma + mc) / 2
            si, sj = float(w @ (X[i] - mid)), float(w @ (X[j] - mid))
            right += 1.0 if si > sj else 0.5 if si == sj else 0.0
            tot[i] += si; tot[j] += sj; k[i] += 1; k[j] += 1
    return tot / np.maximum(k, 1), right / (len(a) * len(c))


def make_blocks(tab, vec, masks, feature, depths, cidx, y_all):
    """Per depth: feature rows of the used donors (ranks for the scalar features), their global indices, covariates.
    -> (blocks, notes); a depth with a missing scalar or < 2 donors per group is left out with a note."""
    from scipy.stats import rankdata
    out, notes = [], []
    for depth in depths:
        used = donors_for(masks, depth, feature)[0]
        if not used:
            continue
        t = tab[tab.depth == depth].set_index("donor").loc[used]
        if feature in SCALARS and not np.isfinite(t[feature].values).all():
            notes.append(f"{depth} left out: no {feature} for " + " ".join(t.index[~np.isfinite(t[feature].values)]))
            continue
        idx = np.array([cidx[d] for d in used])
        if min(y_all[idx].sum(), (~y_all[idx]).sum()) < 2:
            notes.append(f"{depth} left out: < 2 donors per group"); continue
        X = rankdata(t[feature].values)[:, None] if feature in SCALARS else np.stack([vec[(d, depth)][feature] for d in used])
        out.append((X, idx, {c: t[c].values.astype(float) for c in COVARIATES}))
    return out, notes


def run_tests(runs, cohort, y_all, perms, seed=0, provisional=()):
    """runs: {(pass, unit): (tab, vec, masks)}. Every test uses the SAME donor-label permutations. provisional: reasons
    the run departs from the pre-specification; then (or if the primary has < 2 depth blocks) the primary is labelled
    primary-PROVISIONAL and no lead is computed."""
    provisional = list(provisional)
    rng = np.random.default_rng(seed)
    n = len(cohort); cidx = {d: i for i, d in enumerate(cohort)}
    Pm = np.vstack([np.arange(n), np.array([rng.permutation(n) for _ in range(perms)])])
    Y = y_all[Pm]
    main = next((v[0] for k, v in runs.items() if k[0] == MAIN), None)
    rs = np.random.default_rng(seed + 1)                           # separate stream: Pm is unchanged
    per = main.drop_duplicates("donor").set_index("donor") if main is not None else pd.DataFrame(columns=STRATA)
    lev = {c: np.array([str(per[c].get(d, np.nan)) for d in cohort]) for c in STRATA}   # missing level -> stratum "nan"
    Ps = {c: strat_perms(lev[c], perms, rs) for c in STRATA}
    rows, Tmain = [], {}
    for (ps, unit), (tab, vec, masks) in runs.items():
        for depth in ("both",) + DEPTHS:
            dl = DEPTHS if depth == "both" else (depth,)
            for feat in FEATURES + SCALARS:
                key = (ps, unit, depth, feat)
                used = sorted({d for x in dl for d in donors_for(masks, x, feat)[0]})
                dropped = {f"{d} ({x})": r for x in dl for d, r in donors_for(masks, x, feat)[1].items()}
                blocks, notes = make_blocks(tab, vec, masks, feat, dl, cidx, y_all)
                if key == PRIMARY and len(blocks) < 2:
                    provisional.append(f"primary has {len(blocks)} depth block(s), not 2")
                role = "primary" if key == PRIMARY else "secondary" if ps == MAIN else "sensitivity"
                row = {"pass": ps, "unit": unit, "depth": depth, "feature": feat, "role": role,
                       "n_CAA": int(sum(y_all[cidx[d]] for d in used)), "n_control": int(sum(~y_all[cidx[d]] for d in used)),
                       "donors_used": " ".join(used), "donors_dropped": "; ".join(f"{k}: {v}" for k, v in dropped.items()),
                       "note": "; ".join(notes)}
                if not blocks:
                    rows.append({**row, "note": "; ".join(notes + ["skipped (need >= 2 donors per group)"])}); continue
                T = perm_stats(blocks, Y)
                row.update(stat=T[0], null_median=float(np.median(T[1:])), p=pvalue(T[1:], T[0]))
                if ps == MAIN:
                    Tmain[key] = T
                    for cov in COVARIATES:
                        F = fl_stats(blocks, y_all, cov, Pm)
                        row[f"p_FL_{cov}"] = pvalue(F[1:], F[0]) if np.isfinite(F).all() else np.nan
                        if not np.isfinite(F).all():
                            row["note"] = "; ".join(filter(None, [row["note"], f"p_FL_{cov} not computed (covariate missing, or it fully explains the group)"]))
                    for c in STRATA:
                        Ts = perm_stats(blocks, y_all[Ps[c]])
                        row[f"p_strat_{c}"] = pvalue(Ts[1:], Ts[0])
                    if depth != "both" and feat in FEATURES:
                        X, idx, _ = blocks[0]
                        row["probe_AUC_descriptive"] = lpo_probe(X, y_all[idx])[1]
                rows.append(row)
    st = pd.DataFrame(rows)
    for c in ["stat", "null_median", "p", "p_FWER", "note"] + [f"p_FL_{c}" for c in COVARIATES] + [f"p_strat_{c}" for c in STRATA]:
        if c not in st:
            st[c] = np.nan
    fam = [k for k in Tmain if k != PRIMARY]
    if fam:
        pf = maxstat_fwer(np.column_stack([Tmain[k] for k in fam]))
        for k, p in zip(fam, pf):
            st.loc[(st["pass"] == k[0]) & (st.unit == k[1]) & (st.depth == k[2]) & (st.feature == k[3]), "p_FWER"] = p
    # a lead must survive every covariate pass and the label-free vessel map (H3, H4)
    lf = st[st["pass"] == "label-free-vessels"].set_index(["unit", "depth", "feature"])["p"]
    m = st["pass"] == MAIN
    st.loc[m, "p_label_free"] = [lf.get((u, d, f), np.nan) for u, d, f in zip(st.unit[m], st.depth[m], st.feature[m])]
    ok = (np.where(st.role == "primary", st.p, st.p_FWER) < 0.05) & (st.p_label_free < 0.05)
    for cov in COVARIATES:
        ok &= st[f"p_FL_{cov}"] < 0.05
    for c in STRATA:                                               # review 6: also within-level permutation
        ok &= st[f"p_strat_{c}"] < 0.05
    st["lead"] = pd.Series(np.nan, index=st.index, dtype=object)
    if provisional:
        st.loc[st.role == "primary", "role"] = "primary-PROVISIONAL"
        st.attrs["provisional"] = provisional
    else:
        st.loc[m, "lead"] = ok[m]
    return st


def bh(p):
    p = np.asarray(p, float); o = np.argsort(p); q = np.empty_like(p)
    q[o] = np.minimum.accumulate((p[o] * len(p) / np.arange(1, len(p) + 1))[::-1])[::-1]
    return np.minimum(q, 1)


def log2_enrichment(band, far, share, n_genes):
    """log2 (band share / far share) with a pseudo-count proportional to the gene's cohort share (M1)."""
    pc = 0.5 * n_genes * share
    with np.errstate(divide="ignore", invalid="ignore"):          # genes absent from both bands -> nan
        return np.log2((band + pc) / (band.sum() + pc.sum())) - np.log2((far + pc) / (far.sum() + pc.sum()))


def gene_stats(agg, tab, masks, genes):
    """CAA vs control per gene (Mann-Whitney, BH within depth x measure), same donors as the tests. Only genes with
    >= 10 band+far molecules in >= 80% of donors; Blank probes and <unk> left out."""
    from scipy.stats import mannwhitneyu
    real = np.array([not (g.startswith("Blank") or g.startswith("<")) for g in genes])
    rows = []
    for depth in DEPTHS:
        t = tab[tab.depth == depth].set_index("donor")
        for name, band, kind in (("log2 niche/far", "niche", "enr"), ("log2 vessel/far", "vessel", "enr"), ("niche share", "niche", "share")):
            used = donors_for(masks, depth, band)[0]
            y = (t.loc[used, "group"] == "CAA").values
            if y.sum() < 2 or (~y).sum() < 2:
                continue
            G = np.stack([agg[(d, depth)]["G"] for d in used])      # donors x bands x genes
            far, B = G[:, GROUPS["far"]].sum(1), G[:, GROUPS[band]].sum(1)
            ok = real & ((B + far >= 10).mean(0) >= 0.8)
            if kind == "share":
                M = B / np.maximum(B.sum(1, keepdims=True), 1)
            else:
                share = (B + far).sum(0) / max((B + far).sum(), 1)
                M = np.stack([log2_enrichment(B[i], far[i], share, len(genes)) for i in range(len(used))])
            js = np.flatnonzero(ok)
            ps = np.array([mannwhitneyu(M[y, j], M[~y, j]).pvalue if np.ptp(M[:, j]) > 0 else 1.0 for j in js])
            for j, p, q in zip(js, ps, bh(ps) if len(ps) else []):
                rows.append({"depth": depth, "measure": name, "gene": genes[j], "CAA_mean": M[y, j].mean(),
                             "control_mean": M[~y, j].mean(), "diff": M[y, j].mean() - M[~y, j].mean(), "p": p, "q_BH": q,
                             "genes_tested": len(js), "donors_used": len(used)})
    return pd.DataFrame(rows).sort_values(["depth", "measure", "p"]) if rows else pd.DataFrame()


# ---------------------------------------------------------------- figures
def style(a):
    for s in ("top", "right"):
        a.spines[s].set_visible(False)


def fig_test(res, vxy, box, edge, bs, genes, path, title):
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    from matplotlib.collections import PatchCollection
    u = res["units"]["bins"]
    fig, ax = plt.subplots(1, 3, figsize=(18, 6.8), gridspec_kw={"width_ratios": [1, 1.1, 0.9]})
    x0, y0, size = box
    a = ax[0]
    ll = np.floor(u["xy"] / BIN) * BIN
    for bi in range(len(BANDS)):
        m = u["band"]["labels"] == bi
        a.add_collection(PatchCollection([plt.Rectangle(p, BIN, BIN) for p in ll[m]], facecolor=BLUES[bi], edgecolor="white", lw=0.3))
        a.scatter([], [], s=60, marker="s", color=BLUES[bi], edgecolor="#999", linewidths=0.5, label=f"{BANDS[bi]} um ({m.sum()} bins)")
    pad = 60
    near = lambda p: p[(p[:, 0] > x0 - pad) & (p[:, 0] < x0 + size + pad) & (p[:, 1] > y0 - pad) & (p[:, 1] < y0 + size + pad)]
    vl, vm = near(vxy["labels"]), near(vxy["markers"])
    a.scatter(vm[:, 0], vm[:, 1], s=26, marker="x", color="#191919", linewidths=1.2, label="label-free vessel point\n(8 um bin, >= 3 EBF1/NOSTRIN/DCN)", zorder=3)
    a.scatter(vl[:, 0], vl[:, 1], s=60, marker="o", facecolor="#f47230", edgecolor="white", linewidths=1.5, label="vessel cell (SEA-AD label)", zorder=4)
    a.add_patch(plt.Rectangle((x0, y0), size, size, fill=False, ec="#666", lw=1, ls="--"))
    a.add_patch(plt.Rectangle((x0 + edge, y0 + edge), size - 2 * edge, size - 2 * edge, fill=False, ec="#191919", lw=1.2))
    a.set_xlim(x0 - pad, x0 + size + pad); a.set_ylim(y0 + size + pad, y0 - pad); a.set_aspect("equal")
    a.set_title("16 um bins by distance to nearest labelled vessel cell\n(dashed = crop, solid = analysed area)", fontsize=10)
    a.set_xlabel("x (um)"); a.set_ylabel("y (um)"); a.legend(fontsize=7.5, loc="upper center", bbox_to_anchor=(0.5, -0.13), ncol=2, frameon=False)
    a = ax[1]; xs = np.arange(len(BANDS))
    for mp, col, lab in (("labels", "#257de0", "vessel map: SEA-AD labels"), ("markers", "#191919", "vessel map: label-free markers")):
        s = bs[mp]; far = s["S"][GROUPS["far"]].sum(0)
        a.plot(xs, [cosd(s["S"][i], far) if s["n"][i] else np.nan for i in xs], "-o", color=col, lw=2, ms=7, label=lab)
        for g, x in (("vessel", 0), ("niche", 1.5)):
            fl = np.median([cosd(p, q) for p, q in zip(s[f"null_{g}"], s["null_far"]) if p.any() and q.any()])
            a.plot([x - 0.35, x + 0.35], [fl, fl], ls=":", color=col, lw=1.6)
    a.plot([], [], ls=":", color="#666", label="pseudo-vessel floor (vessel, niche)")
    s = bs["labels"]
    a.set_xticks(xs, [f"{b}\n{int(s['units'][i])} bins\n{int(s['n'][i])} mol" for i, b in enumerate(BANDS)], fontsize=8)
    a.set_xlabel("distance band (um), labels map")
    a.set_ylabel("cosine distance to far tissue (>= 64 um)")
    a.set_title("How different each band looks\n(0-16 = vessel cell, 16-64 = niche)", fontsize=10)
    a.legend(fontsize=8, frameon=False); a.grid(axis="y", color="#e6e6e6"); a.set_axisbelow(True); style(a)
    a = ax[2]
    nearG, farG = s["G"][0], s["G"][GROUPS["far"]].sum(0)
    lr = log2_enrichment(nearG, farG, (nearG + farG) / max((nearG + farG).sum(), 1), len(genes))
    ok = (nearG + farG) >= 10
    gi = np.flatnonzero(ok)[np.argsort(lr[ok])]
    sel = np.r_[gi[:6], gi[-10:]]
    a.barh(range(len(sel)), lr[sel], color=["#257de0" if v < 0 else "#f47230" for v in lr[sel]], height=0.7)
    a.set_yticks(range(len(sel)), [genes[j] for j in sel], fontsize=8); a.axvline(0, color="#191919", lw=0.8)
    a.set_xlabel("log2 share vessel band (0-16 um) / far (>= 64 um)")
    a.set_title("Genes enriched / depleted in the vessel band\n(genes with >= 10 molecules in band+far)", fontsize=10); style(a)
    fig.suptitle(title, fontsize=11); fig.tight_layout(); fig.savefig(path, dpi=110, bbox_inches="tight"); plt.close(fig)


def fig_full(tab, masks, scores, path, title):
    import matplotlib; matplotlib.use("Agg"); import matplotlib.pyplot as plt
    fig, ax = plt.subplots(2, 2, figsize=(13, 9))
    xs = np.arange(len(BANDS))
    for c, depth in enumerate(DEPTHS):
        a = ax[0, c]; t = tab[(tab.depth == depth) & tab.donor.isin(masks[depth][0])]
        for grp in ("control", "CAA"):
            M = t[t.group == grp][[f"cosdist_{b}_far" for b in BANDS]].values.astype(float)
            for r in M:
                a.plot(xs, r, color=GROUP_COL[grp], lw=0.8, alpha=0.35)
            if len(M):
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore"); a.plot(xs, np.nanmean(M, 0), "-o", color=GROUP_COL[grp], lw=2.2, ms=8, label=f"{grp} (n = {len(M)} donors, mean)")
        a.axvspan(0.5, 2.5, color="#f2f2f2", zorder=0); a.text(1.5, a.get_ylim()[1], "niche", ha="center", va="top", fontsize=8, color="#666")
        a.set_xticks(xs, [f"{b} um" for b in BANDS]); a.set_ylabel("cosine distance to far tissue (>= 64 um)")
        a.set_title(f"{depth.upper()} tiles: band vs far tissue, one line per donor", fontsize=10)
        a.legend(fontsize=8, frameon=False); a.grid(axis="y", color="#e6e6e6"); a.set_axisbelow(True); style(a)
        a = ax[1, c]
        s = scores[scores.depth == depth] if len(scores) else scores
        for fi, feat in enumerate(FEATURES):
            for grp, off in (("control", -0.12), ("CAA", 0.12)):
                dd = t[t.group == grp].donor
                v = s[(s.features == feat) & s.donor.isin(dd)].probe_score.values if len(s) else []
                a.scatter(np.full(len(v), fi + off), v, s=36, color=GROUP_COL[grp], edgecolor="white", linewidths=1, label=grp if fi == 0 else None)
        a.axhline(0, color="#191919", lw=0.8); a.set_xticks(range(len(FEATURES)), ["niche - far", "vessel - far", "niche\n(16-64 um)", "vessel\n(0-16 um)", "far\n(>= 64 um)"], fontsize=8.5)
        a.set_ylabel("held-out probe score (> 0 = called CAA)")
        a.set_title(f"{depth.upper()}: leave-pair-out probe (descriptive only)", fontsize=10); a.legend(fontsize=8, frameon=False); style(a)
    fig.suptitle(title, fontsize=11); fig.tight_layout(); fig.savefig(path, dpi=110); plt.close(fig)


# ---------------------------------------------------------------- runs
def run_test(args):
    """The 400 um offsets-8 crop of control section H20.33.001 (no halo: the crop edge is the tile edge)."""
    out = args.out or rf"{P}\analysis\vessel-niche\test"; os.makedirs(out, exist_ok=True)
    field = rf"{P}\results\offsets-check\offsets-8\field.npz"
    barcode, donor, box = "1194111462", "H20.33.001", (3270.0, 5418.0, 400.0)
    cells, don, _ = labels.load({barcode})
    don.index = don.index.astype(str)
    cs = cells[cells.section == barcode]
    res = tile_units(field, box, args.edge, cs, seed=0, tag="test crop")
    qc = res["qc"]; genes = res["units"]["bins"]["genes"]
    vxy = res["vessel_xy"]
    from scipy.spatial import cKDTree
    dm = cKDTree(vxy["labels"]).query(vxy["markers"])[0]
    lines = [f"TEST: {field}", f"crop x {box[0]:g}-{box[0]+box[2]:g}, y {box[1]:g}-{box[1]+box[2]:g} um; edge {args.edge:g} um -> box area {qc['area_mm2']:.4f} mm2",
             f"donor {donor} ({don.loc[donor, 'Overall CAA Score']} CAA, ADNC {don.loc[donor, 'Overall AD neuropathological Change']}, {don.loc[donor, 'Braak']})",
             f"cells matched to labels: {qc['cells_matched']} by {qc['matched_by']}, median offset {qc['match_offset_um']:.2f} um",
             f"retention (labelled / cells >= {BIG} molecules in box): {qc['cells_big_labelled']}/{qc['cells_big']} = {qc['retention']:.3f}",
             f"vessel points in box: {qc['n_vessel_labels']} labelled cells, {qc['n_vessel_markers']} label-free marker bins; "
             f"marker molecules {qc['marker_molecules']:.0f} ({qc['marker_molecules'] / qc['area_mm2']:.0f}/mm2)",
             f"label-free points within 16 um of a labelled vessel cell: {(dm <= 16).mean():.0%} ({len(dm)} points in crop)"]
    tabs, bs_all = [], {}
    for unit in ("bins", "cells"):
        u = res["units"][unit]; bs = {mp: band_sums(u, mp, genes) for mp in ("labels", "markers")}; bs_all[unit] = bs
        for mp, s in bs.items():
            far = s["S"][GROUPS["far"]].sum(0)
            tabs.append(pd.DataFrame({"unit": unit, "vessel_map": mp, "band_um": BANDS, "units": s["units"].astype(int),
                                      "molecules": s["n"].astype(int),
                                      "cosdist_vs_far": [cosd(s["S"][i], far) if s["n"][i] else np.nan for i in range(len(BANDS))]}))
    tab = pd.concat(tabs); tab.to_csv(os.path.join(out, "test-bands.csv"), index=False)
    lines += ["", tab.to_string(index=False, float_format=lambda v: f"{v:.4f}")]
    fig_test(res, vxy, box, args.edge, bs_all["bins"], genes, os.path.join(out, "test-bins.png"),
             f"TEST ONLY: one 400 um crop of a control donor ({donor}), offsets-8 field. Not a result.")
    s = bs_all["bins"]["labels"]; nearG, farG = s["G"][0], s["G"][GROUPS["far"]].sum(0)
    lr = log2_enrichment(nearG, farG, (nearG + farG) / max((nearG + farG).sum(), 1), len(genes))
    pd.DataFrame({"gene": genes, "vessel_0_16": nearG.astype(int), "far_ge64": farG.astype(int), "log2_vessel_far": lr}) \
        .sort_values("log2_vessel_far", ascending=False).to_csv(os.path.join(out, "test-genes-near-far.csv"), index=False)
    # same pooling / donor table / masks path as the full run (one donor, so the group tests skip)
    tl = pd.DataFrame([{"name": "test", "donor": donor, "depth_target": "upper", "molecules": int(res["units"]["bins"]["n"].sum()),
                        "MOG_share": np.nan, "CD74_share": np.nan, "profile_distance": np.nan, **qc}])
    for mp in ("markers", "labels"):                              # labels last: its table feeds the stats path below
        dt, vec = donor_table(pool({"test": band_sums(res["units"]["bins"], mp, genes)}, tl), tl, don)
        keep = ["retention", "vessel_marker_molecules_per_mm2", "marker_molecules_per_labelled_vessel_cell", "labelled_vessel_cells_per_mm2",
                "marker_vessel_points_per_mm2", "cosdist_vessel_far", "cosdist_vessel_far_floor", "vessel excess",
                "cosdist_niche_far", "cosdist_niche_far_floor", "niche excess"]
        lines += ["", f"donor table row, bins, vessel map = {mp} (full-run code path; floor = pseudo-vessel re-centring):",
                  dt[keep].T.to_string(header=False, float_format=lambda v: f"{v:.4f}")]
    masks = donor_masks(dt, [donor], {})
    st = run_tests({(MAIN, "bins"): (dt, vec, masks)}, [donor], np.array([False]), 99)
    lines += ["", "group stats (full-run code path): " + "; ".join(sorted(set(st.note.dropna())))]
    lines += ["", selftest_stats()]
    txt = "\n".join(lines); print(txt)
    open(os.path.join(out, "test-summary.txt"), "w", encoding="utf-8").write(txt + "\n")


def selftest_stats():
    """Synthetic donors (no data): 10 CAA + 8 controls, one CAA donor missing at the upper depth (as H21.33.012)."""
    rng = np.random.default_rng(1)
    cohort = [f"D{i:02d}" for i in range(18)]; y = np.array([True] * 10 + [False] * 8)
    rep = ["SELF-TEST of the statistics on SYNTHETIC donors (random 1024-d vectors; not data). 999 permutations."]
    cov = rng.normal(size=18) + 1.5 * y                            # a covariate that tracks the group
    for name, eff, conf in (("no effect", 0.0, 0.0), ("planted group effect", 0.6, 0.0), ("covariate-only effect", 0.0, 0.9)):
        tabs, vec = [], {}
        for depth in DEPTHS:
            for i, d in enumerate(cohort):
                if depth == "upper" and i == 0:
                    continue
                v = rng.normal(size=1024); v[:20] += eff * 3 * y[i] + conf * 3 * cov[i]
                feats = {f: v + rng.normal(size=1024) * 0.1 for f in FEATURES}
                vec[(d, depth)] = feats
                tabs.append({"donor": d, "depth": depth, "group": "CAA" if y[i] else "control", "niche excess": v[0], "vessel excess": v[1],
                             "ADNC": cov[i], "APOE4": float(rng.random() < 0.3), "retention": rng.random(), "log_molecules_per_tile": rng.normal(),
                             **{f"molecules_{g}": 1.0 for g in GROUPS}})
        tab = pd.DataFrame(tabs)
        st = run_tests({(MAIN, "bins"): (tab, vec, donor_masks(tab, cohort, {}))}, cohort, y, 999).set_index(["depth", "feature"])
        r = st.loc[("both", "niche-far")]
        sec = st[st.role == "secondary"]
        rep.append(f"  {name}: PRIMARY p = {r.p:.3f} (Freedman-Lane on the covariate: p = {r.p_FL_ADNC:.3f}); "
                   f"secondary min raw p {sec.p.min():.3f}, min family-wise p {sec.p_FWER.min():.3f} "
                   f"(FWER >= raw in all: {bool((sec.p_FWER >= sec.p - 1e-12).all())}); upper probe AUC {st.loc[('upper', 'niche-far'), 'probe_AUC_descriptive']:.2f}")
    return "\n".join(rep)


def tile_sums(res, genes):
    return {(mp, unit): band_sums(res["units"][unit], mp, genes) for mp in ("labels", "markers") for unit in ("bins", "cells")}


def run_full(args):
    out = args.out or rf"{P}\analysis\vessel-niche\results"
    results = rf"{P}\results\tiles"
    exp = expected_tiles(rf"{P}\data")
    exp["name"] = exp.section + "-" + exp.tile
    exp["status"] = tile_status(exp, results)
    done = exp[exp.status == "done"].copy()
    print(f"Tiles expected: {len(exp)}; finished: {len(done)}; missing: {len(exp) - len(done)}")
    for _, r in exp[exp.status != "done"].iterrows():
        print(f"  MISSING {r['name']}: {r.status}")
    if done.empty:
        print("Nothing to analyse yet."); return
    missing = set(exp.loc[exp.status != "done", "name"])
    if missing - set(DECLARED_FAILED) and not args.allow_partial:
        print("Tiles are missing that are not in DECLARED_FAILED: refusing to run (the primary would be spent on a "
              "partial run). Use --allow-partial for a PROVISIONAL run."); return
    if args.perms < 4999:
        raise SystemExit(f"--perms {args.perms}: a full run needs >= 4999 permutations (pre-specified: 9999)")
    provisional = ([f"missing tiles differ from DECLARED_FAILED ({len(missing)} missing, {len(DECLARED_FAILED)} declared)"]
                   if missing != set(DECLARED_FAILED) else []) + \
        ([f"{len(exp)} tiles in tiles.json, pre-specified {EXPECTED_TILES}"] if len(exp) != EXPECTED_TILES else []) + \
        [f"--{k} {getattr(args, k):g} (pre-specified {v:g})" for k, v in PINNED.items() if getattr(args, k) != v]
    os.makedirs(out, exist_ok=True)
    exp[["name", "donor", "depth_target", "status", "profile_distance"]].to_csv(os.path.join(out, "tiles-status.csv"), index=False)
    cells, don, dups = labels.load(set(done.barcode))
    don.index = don.index.astype(str)
    if len(dups):
        print("Duplicated label rows dropped (labels.py):\n" + dups[["donor", "rows_dropped"]].to_string())
    sums, qc, genes = {}, [], None
    for ti, r in done.iterrows():                                  # seed = tile index in tiles.json order
        res = tile_units(os.path.join(results, r["name"], "field.npz"), (r.x_um, r.y_um, T), args.edge,
                         cells[cells.section == r.barcode], seed=int(ti), tag=r["name"])
        genes = genes or res["units"]["bins"]["genes"]
        for u in res["units"].values():
            if set(u["genes"]) - set(genes):
                raise ValueError(f"{r['name']}: genes not in the first tile's list: {sorted(set(u['genes']) - set(genes))}")
        for k, v in tile_sums(res, genes).items():
            sums.setdefault(k, {})[r["name"]] = v
        qc.append(res["qc"])
        print(f"  {r['name']}: cells labelled {res['qc']['cells_matched']} by {res['qc']['matched_by']} "
              f"(offset {res['qc']['match_offset_um']:.2f} um); retention {res['qc']['retention']:.2f}")
    done = pd.concat([done.reset_index(drop=True), pd.DataFrame(qc)], axis=1)
    low = sorted(done.loc[done.retention < LOW_MATCH, "donor"].unique())
    done["low_match_donor"] = done.donor.isin(low)
    done["offset_flag"] = done.match_offset_um >= OFFSET_FLAG_UM
    for _, r in done[done.offset_flag].iterrows():
        print(f"FLAG: {r['name']}: label positions sit a median {r.match_offset_um:.2f} um from the cells (>= {OFFSET_FLAG_UM:g} um): frames may not line up")
    done.drop(columns=["status"]).to_csv(os.path.join(out, "tile-qc.csv"), index=False)
    print("\nMatched cells per section:\n" + done.groupby(["donor", "barcode"]).agg(
        matched_by=("matched_by", "first"), cells_labelled=("cells_matched", "sum"), retention_min=("retention", "min")).to_string())
    if low:
        print(f"FLAG: label match below {LOW_MATCH:.0%} of cells >= {BIG} molecules in a tile: {', '.join(low)}"
              " -> also run without them (pass without-low-match)")
    grp = {d: group_of(don.loc[d, "Overall CAA Score"] if d in don.index else "") for d in sorted(exp.donor.unique())}
    for d in [d for d, g in grp.items() if g == "unknown"]:
        print(f"  DROPPED {d}: CAA group unknown (left out of every test and permutation)")
    cohort = [d for d, g in grp.items() if g != "unknown"]
    y_all = np.array([grp[d] == "CAA" for d in cohort])
    passes = [(MAIN, "labels", done, {}, ("bins", "cells")),
              (f"sensitivity-d{args.maxd:g}", "labels", done[done.profile_distance <= args.maxd], {}, ("bins", "cells")),
              ("label-free-vessels", "markers", done, {}, ("bins", "cells")),
              ("drop-worst-quality", "labels", done, {d: "dropped: worst data quality" for d in WORST}, ("bins", "cells")),
              ("without-low-match", "labels", done, {d: "dropped: low label match" for d in low}, ("bins", "cells") if low else ())]
    runs = {}
    for ps, mp, sel, excl, units in passes:
        sel = sel[~sel.donor.isin(list(excl))]
        for unit in units:
            o = os.path.join(out, ps, unit); os.makedirs(o, exist_ok=True)
            agg = pool(sums[(mp, unit)], sel)
            tab, vec = donor_table(agg, sel, don)
            masks = donor_masks(tab, cohort, excl)
            for depth in DEPTHS:
                for d, why in {**masks[depth][1], **masks[depth][2]}.items():
                    print(f"  DROPPED {ps}/{unit}/{depth}: {d}: {why}")
            for depth in DEPTHS:                                       # review 6, L-3: label-blind spread of donors
                sn, sf = spread(vec, tab, depth)
                tab.loc[tab.depth == depth, "spread_niche_median_pairwise_cosdist"] = sn
                tab.loc[tab.depth == depth, "spread_far_median_pairwise_cosdist"] = sf
            tab.to_csv(os.path.join(o, "donors.csv"), index=False)
            np.savez_compressed(os.path.join(o, "band-sums.npz"), keys=np.array([f"{d}|{k}" for d, k in agg]),
                                S=np.stack([v["S"] for v in agg.values()]), n=np.stack([v["n"] for v in agg.values()]),
                                G=np.stack([v["G"] for v in agg.values()]), genes=np.array(genes), bands=np.array(BANDS))
            gene_stats(agg, tab, masks, genes).to_csv(os.path.join(o, "genes.csv"), index=False)
            scores = []
            for depth in DEPTHS:
                for feat in FEATURES:
                    used = donors_for(masks, depth, feat)[0]; yy = np.array([y_all[cohort.index(d)] for d in used])
                    if yy.sum() >= 2 and (~yy).sum() >= 2:
                        sc, _ = lpo_probe(np.stack([vec[(d, depth)][feat] for d in used]), yy)
                        scores += [{"donor": d, "depth": depth, "features": feat, "probe_score": s} for d, s in zip(used, sc)]
            scores = pd.DataFrame(scores); scores.to_csv(os.path.join(o, "probe-scores.csv"), index=False)
            fig_full(tab, masks, scores, os.path.join(o, "summary.png"),
                     f"Vessel niche, {unit}, {ps}: {sel.donor.nunique()} donors, {len(sel)} tiles (leads, not findings)")
            runs[(ps, unit)] = (tab, vec, masks)
    st = run_tests(runs, cohort, y_all, args.perms, provisional=provisional)
    st.to_csv(os.path.join(out, "stats.csv"), index=False)
    prov = st.attrs.get("provisional", [])
    pr = st[st.role.str.startswith("primary")]
    mt = runs[(MAIN, "bins")][0].drop_duplicates("depth").set_index("depth")
    spread_txt = ["", "Linearity diagnostic (label-blind; main pass, bins): median pairwise cosine distance between donors' unit "
                  "vectors. Small values mean the unit-vector normalisation is close to linear over the cohort."] + \
        [f"  {d}: niche {mt.loc[d, 'spread_niche_median_pairwise_cosdist']:.4f}, far {mt.loc[d, 'spread_far_median_pairwise_cosdist']:.4f}"
         for d in DEPTHS if d in mt.index]
    txt = (["PRIMARY-PROVISIONAL: this run departs from the pre-specification, so it does not spend the primary test and "
            "no lead is computed. Reasons: " + "; ".join(prov), ""] if prov else []) + [
           "PRIMARY (pre-specified, analysis\\vessel-niche\\README.md):",
           pr[["n_CAA", "n_control", "stat", "null_median", "p"] + [f"p_FL_{c}" for c in COVARIATES] + [f"p_strat_{c}" for c in STRATA] + ["p_label_free", "lead"]].to_string(index=False),
           "", "Leads (family-wise p < 0.05, all Freedman-Lane and stratified passes and the label-free vessel map p < 0.05):",
           "  not computed (PROVISIONAL run)" if prov else st[st.lead == True][["unit", "depth", "feature", "p", "p_FWER"]].to_string(index=False)
           if (st.lead == True).any() else "  none"] + spread_txt
    open(os.path.join(out, "primary.txt"), "w", encoding="utf-8").write("\n".join(txt) + "\n")
    print("\n" + "\n".join(txt) + f"\n\nWritten to {out}. Missing tiles listed above and in tiles-status.csv.")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--test", action="store_true")
    ap.add_argument("--edge", type=float, default=50.0)
    ap.add_argument("--maxd", type=float, default=0.08)
    ap.add_argument("--perms", type=int, default=9999)
    ap.add_argument("--out")
    ap.add_argument("--allow-partial", action="store_true")
    a = ap.parse_args()
    run_test(a) if a.test else run_full(a)
