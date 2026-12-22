# Usage: python -I celltypes_analysis.py  -> analysis\celltypes\ (donors.csv, results.csv, qc_*.csv, confounds_*.csv, fig1-5 PNGs, REPORT.md is hand-written)
# Hypotheses 1-3 (docs\literature.md) from SEA-AD cell labels + positions only (no Laminar), all 27 MERFISH donors.
# Donor is the unit: every measure is pooled over a donor's sections before any test (review 1, H3).
import os
for k in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"): os.environ[k] = "2"
os.environ["CUDA_VISIBLE_DEVICES"] = "-1"
import sys
import numpy as np, pandas as pd, matplotlib
from scipy import stats
from scipy.spatial import cKDTree
matplotlib.use("Agg"); import matplotlib.pyplot as plt
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # python -I leaves the script folder off sys.path
import labels

# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
P = os.environ.get("CAA_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__))); OUT = rf"{P}\analysis\celltypes"; os.makedirs(OUT, exist_ok=True)
UPPER_EX, DEEP_EX = {"L2/3 IT"}, {"L5 IT", "L5 ET", "L5/6 NP", "L6 IT", "L6 IT Car3", "L6 CT", "L6b"}
RADII, NBR, MIN_EX, NBOOT = (20, 50), 200.0, 10, 2000
CAA = {"Not identified": 0, "Mild": 1, "Moderate": 2, "Severe": 3}
ADNC = {"Not AD": 0, "Low": 1, "Intermediate": 2, "High": 3}
BRAAK = {f"Braak {r}": i for i, r in enumerate(["0", "I", "II", "III", "IV", "V", "VI"])}
rng = np.random.default_rng(0)
LOCAL = sorted(f for f in os.listdir(rf"{P}\data") if f.startswith("sea-ad-mtg-"))   # our 18 downloaded sections

def cellpose_counts(folder):
    """Per-cell gene counts + centroid (um) for every cellpose cell (cell_id != -1) in a local transcript CSV; cached .npz."""
    out = rf"{OUT}\cellpose_counts\{folder.split('-')[-1]}.npz"
    if not os.path.exists(out):
        parts, pos = [], []
        for ch in pd.read_csv(rf"{P}\data\{folder}\cellpose-detected_transcripts.csv", usecols=["global_x", "global_y", "gene", "cell_id"],
                              dtype={"gene": "category", "cell_id": "int64"}, chunksize=4_000_000):
            ch = ch[ch.cell_id != -1]; pos.append(ch.groupby("cell_id")[["global_x", "global_y"]].agg(["sum", "count"]))
            ch = ch[~ch.gene.astype(str).str.startswith("Blank")]
            parts.append(ch.groupby(["cell_id", ch.gene.astype(str)]).size())
        s = pd.concat(parts).groupby(level=[0, 1]).sum().unstack(fill_value=0)
        q = pd.concat(pos).groupby(level=0).sum().reindex(s.index)
        xy_ = np.column_stack([q[("global_x", "sum")] / q[("global_x", "count")], q[("global_y", "sum")] / q[("global_y", "count")]])
        os.makedirs(os.path.dirname(out), exist_ok=True)
        np.savez_compressed(out, cells=s.index.values, genes=np.array(list(s.columns), dtype=str), counts=s.values.astype(np.uint16), xy=xy_)
    z = np.load(out); return z["cells"], z["genes"], z["counts"], z["xy"]

# ---------- load: pipeline\labels.py drops the duplicated copies (whole-number "Genes detected" kept) and adds flags ----------
o, meta, DUPS = labels.load()
meta = meta[["Overall CAA Score", "Overall AD neuropathological Change", "Braak", "Thal", "Age at Death", "Sex",
             "APOE4 Status", "Cognitive Status"]]
xy = o[["x", "y"]].values                           # um; checked against transcript global_x/y (median 1.2 um)
DUPS.to_csv(rf"{OUT}\duplicates.csv")
print("duplicates removed:\n", DUPS.round(3).to_string())

o["dv"], o["proxy"] = np.nan, np.nan
for sec, idx in o.groupby("section", observed=True).indices.items():
    p, v = xy[idx], o["vessel"].values[idx]
    d = cKDTree(p[v]).query(p, workers=2)[0]; d[v] = np.nan        # distance to nearest vessel cell (non-vessel cells)
    nu = cKDTree(p[o["sub"].values[idx] == "L2/3 IT"]).query_ball_point(p, NBR, return_length=True, workers=2)
    nd = cKDTree(p[np.isin(o["sub"].values[idx], list(DEEP_EX))]).query_ball_point(p, NBR, return_length=True, workers=2)
    o.iloc[idx, o.columns.get_loc("dv")] = d
    o.iloc[idx, o.columns.get_loc("proxy")] = np.where(nu + nd >= MIN_EX, nu / np.maximum(nu + nd, 1), np.nan)

# ---------- depth zones: SEA-AD layer annotation (subset of cells) and neighbour proxy (all grey-matter cells) ----------
o["zone_annot"] = o["layer"].astype(object).map({"L1": "upper", "L2/3": "upper", "L5": "deep", "L6": "deep"})
cal = o[o["zone_annot"].notna() & o["proxy"].notna()]
ts = np.linspace(0.05, 0.95, 91)
bacc = [((cal.proxy >= t)[cal.zone_annot == "upper"].mean() + (cal.proxy < t)[cal.zone_annot == "deep"].mean()) / 2 for t in ts]
T = ts[int(np.argmax(bacc))]
o["zone_proxy"] = np.where(o["proxy"].isna(), None, np.where(o["proxy"] >= T, "upper", "deep"))
calib = {"threshold": T, "balanced_accuracy": max(bacc), "n_annotated": len(cal),
         "spearman_proxy_vs_depth": stats.spearmanr(cal.proxy, cal.depth)[0]}
print("proxy calibration", calib)

# ---------- per-donor measures ----------
def measures(d):
    c = d["vtype"].value_counts(); n = len(d)
    if n == 0: return {}
    e, pe, sm, vl = (c.get(k, 0) for k in ("endo", "peri", "smc", "vlmc"))
    r = {"n_cells": n, "n_endo": e, "n_peri": pe, "n_smc": sm, "n_vlmc": vl, "n_mg": int(d["mg_all"].sum()),
         "frac_endo": 100 * e / n, "frac_peri": 100 * pe / n, "frac_smc": 100 * sm / n, "frac_vlmc": 100 * vl / n,
         "peri_per_endo": (pe + .5) / (e + .5), "smc_per_endo": (sm + .5) / (e + .5)}
    nv = d[~d["vessel"]]
    for R in RADII:
        near = nv["dv"].values <= R
        for name in ("mg_all", "mg", "mono"):
            x = nv[name].values
            r[f"{name}_enrich_{R}"] = x[near].mean() / x[~near].mean() if x[~near].any() else np.nan
    other = nv[~nv["mg_all"]]["dv"].median()
    r["mg_dist_ratio"] = nv[nv["mg_all"]]["dv"].median() / other
    return r

def is_log(m): return "delta" not in m and (m.endswith(("per_endo", "ratio")) or "enrich" in m)
def ols(y, X):
    b = np.linalg.lstsq(X, y, rcond=None)[0]; res = y - X @ b; df = len(y) - X.shape[1]
    se = np.sqrt(np.diag(res @ res / df * np.linalg.inv(X.T @ X)))
    return b, se, 2 * stats.t.sf(np.abs(b / se), df), stats.t.ppf(.975, df)

rows = []
for don, d in o.groupby("donor", observed=True):
    r = {"donor": don, **measures(d)}
    for z in ("annot", "proxy"):
        for zz in ("upper", "deep"):
            r.update({f"{k}__{zz}_{z}": v for k, v in measures(d[d[f"zone_{z}"] == zz]).items()})
    r.update(n_sections=d["section"].astype(str).nunique(), median_genes=d["genes"].median(),
             vessel_conf=d.loc[d["vessel"], "conf"].median(), other_conf=d.loc[~d["vessel"], "conf"].median(),
             merscope="/".join(sorted(d["merscope"].astype(object).fillna("unknown").astype(str).unique())), frac_annotated=d["zone_annot"].notna().mean())
    rows.append(r)
D = pd.DataFrame(rows).set_index("donor").join(meta)
D["caa"] = D["Overall CAA Score"].astype(str).map(CAA); D["caa_any"] = (D["caa"] > 0).astype(int)
D["adnc"] = D["Overall AD neuropathological Change"].astype(str).map(ADNC); D["braak"] = D["Braak"].astype(str).map(BRAAK)
D["age"] = D["Age at Death"].astype(str).str.replace("+", "", regex=False).astype(float)   # "90+" -> 90
D["male"] = D["Sex"].astype(str).eq("Male").astype(int); D["apoe4"] = D["APOE4 Status"].astype(str).eq("Y").astype(int)
ours = {f.split("-")[3] for f in os.listdir(rf"{P}\data") if f.startswith("sea-ad-mtg-")}
D["in_our_18"] = D.index.isin(ours)
KEY = ["peri_per_endo", "smc_per_endo", "mg_all_enrich_20", "mg_all_enrich_50"]
for z in ("annot", "proxy"):
    for k in KEY: D[f"{k}__delta_{z}"] = np.log2(D[f"{k}__upper_{z}"] / D[f"{k}__deep_{z}"])
o["qtype"] = np.select([o.vtype.eq("endo"), o.vtype.isin(["peri", "smc"]), o.vtype.eq("vlmc"), o.mg_all],
                       ["endo", "mural", "vlmc", "mg_all"], "other")
for t in ("endo", "mural", "vlmc", "mg_all"):
    D[f"conf_{t}"] = o[o.qtype == t].groupby("donor", observed=True)["conf"].median()

# ---------- QC: label retention. SEA-AD dropped many cellpose cells in QC, and unevenly between sections. ----------
# retention = labelled cells (h5ad, after de-duplication) / cellpose cells with cell_id != -1 (our 18 transcript CSVs).
# Which cell types were lost? Marker rule per type (2 most specific panel genes, threshold by Youden), calibrated on
# labelled cells within transcript-count bins, then applied to the unlabelled cells: pi = (obs - fp) / (sens - fp).
TT, BINS = ("endo", "mural", "vlmc", "mg_all"), [0, 15, 30, 60, 120, np.inf]
Xr, tr, sr, Xd, sd, MATCH = [], [], [], [], [], {}
for f in LOCAL:
    sec = f.split("-")[-1]; cells, genes, cnt, cxy = cellpose_counts(f)
    m = (o.section == sec).values; lab = o.loc[m, "qtype"].values
    mt = labels.match(o[m], cells, cxy, sec)                              # by Cell ID, or by position where SEA-AD renumbered
    hit = np.full(m.sum(), -1); hit[mt["lab"]] = mt["unit"]; how = mt["how"]
    assert len(genes) == 140, f"{sec}: gene columns differ"
    MATCH[sec] = {"matched_by": how, "labelled_unmatched": int((hit < 0).sum()), "labelled": int(m.sum()),
                  "median_offset_um": mt["offset_um"]}
    ret = np.zeros(len(cells), bool); ret[hit[hit >= 0]] = True
    Xr.append(cnt[hit[hit >= 0]]); tr.append(lab[hit >= 0]); sr += [sec] * int((hit >= 0).sum())
    Xd.append(cnt[~ret]); sd += [sec] * int((~ret).sum())
Xr, tr, sr, Xd, sd = np.vstack(Xr), np.concatenate(tr), np.array(sr), np.vstack(Xd), np.array(sd)
print("label matching:", pd.DataFrame(MATCH).T.to_string())
br, bd = np.digitize(Xr.sum(1), BINS) - 1, np.digitize(Xd.sum(1), BINS) - 1
MARK, est = {}, {}
for t in TT:
    isT = tr == t; det = Xr > 0
    top = np.argsort(det[isT].mean(0) - det[~isT].mean(0))[-2:]
    sc_r, sc_d = Xr[:, top].sum(1), Xd[:, top].sum(1)
    k = max(range(1, 11), key=lambda k: (sc_r[isT] >= k).mean() - (sc_r[~isT] >= k).mean())
    MARK[t] = {"genes": "+".join(genes[top]), "threshold": k, "sens": (sc_r[isT] >= k).mean(), "false_pos": (sc_r[~isT] >= k).mean()}
    sens = np.array([(sc_r[isT & (br == b)] >= k).mean() if (isT & (br == b)).sum() >= 30 else np.nan for b in range(5)])
    fp = np.array([(sc_r[~isT & (br == b)] >= k).mean() for b in range(5)])
    def pi(score, bins, secs, sec):
        m = secs == sec; num = den = 0
        for b in range(5):
            mb = m & (bins == b)
            if mb.sum() and sens[b] - fp[b] >= 0.15:
                num += mb.sum() * np.clip(((score[mb] >= k).mean() - fp[b]) / (sens[b] - fp[b]), 0, 1); den += mb.sum()
        return num / den if den else np.nan, den / max(m.sum(), 1)
    for sec in np.unique(sr):
        est[(sec, t)] = (*pi(sc_d, bd, sd, sec), pi(sc_r, br, sr, sec)[0], np.mean(tr[sr == sec] == t))
Q = []
for sec in np.unique(sr):
    don = o.loc[o.section == sec, "donor"].astype(str).iloc[0]
    nr, nd_ = (sr == sec).sum(), (sd == sec).sum()
    q_ = {"section": sec, "donor": don, "caa": D.loc[don, "caa"], "caa_any": D.loc[don, "caa_any"], "cellpose_cells": nr + nd_,
          "labelled_cells": MATCH[sec]["labelled"], "matched_by": MATCH[sec]["matched_by"],
          "labelled_unmatched": MATCH[sec]["labelled_unmatched"], "retention": nr / (nr + nd_), "median_counts_labelled": np.median(Xr[sr == sec].sum(1)),
          "median_counts_unlabelled": np.median(Xd[sd == sec].sum(1))}
    for t in TT:
        pd_, use, pr_est, pr = est[(sec, t)]
        q_.update({f"{t}_share_labelled": pr, f"{t}_share_labelled_estimator_check": pr_est, f"{t}_share_unlabelled_est": pd_,
                   f"{t}_usable_share_unlabelled": use, f"{t}_share_all_cellpose_est": (pr * nr + pd_ * nd_) / (nr + nd_)})
    q_.update({f"sec_{k}": v for k, v in measures(o[o.section == sec]).items() if k in
               ("frac_endo", "frac_peri", "frac_smc", "peri_per_endo", "smc_per_endo", "mg_all_enrich_20", "mg_all_enrich_50")})
    Q.append(q_)
Q = pd.DataFrame(Q); Q.to_csv(rf"{OUT}\qc_retention_local_sections.csv", index=False)
pd.DataFrame(MARK).T.to_csv(rf"{OUT}\qc_marker_rules.csv")
o.groupby("section", observed=True).agg(donor=("donor", "first"), labelled_cells=("cell_id", "size")).assign(
    caa=lambda x: x.donor.astype(str).map(D["caa"])).to_csv(rf"{OUT}\qc_labelled_cells_all_sections.csv")
# section-level check (18 sections, one per donor): does a measure track retention, and does CAA survive adding retention?
qcs = []
for m in [c for c in Q if c.startswith("sec_")] + ["endo_share_all_cellpose_est", "mural_share_all_cellpose_est", "mg_all_share_all_cellpose_est"]:
    y = Q[m].astype(float); y = np.log2(y) if is_log(m) else y
    X = np.column_stack([np.ones(len(Q)), Q.caa_any, Q.retention]); b, se, p, _ = ols(y.values, X)
    qcs.append({"measure": m, "rho_vs_retention": stats.spearmanr(Q.retention, y)[0], "p_rho": stats.spearmanr(Q.retention, y)[1],
                "p_mw_caa_18": stats.mannwhitneyu(y[Q.caa_any == 1], y[Q.caa_any == 0]).pvalue,
                "caa_coef_with_retention": b[1], "p_caa_with_retention": p[1], "retention_coef": b[2], "p_retention": p[2]})
QCS = pd.DataFrame(qcs); QCS.to_csv(rf"{OUT}\qc_section_sensitivity.csv", index=False)
print("marker rules\n", pd.DataFrame(MARK).T.round(3).to_string())
print(Q[["section", "donor", "caa", "cellpose_cells", "labelled_cells", "retention", "endo_share_labelled", "endo_share_labelled_estimator_check",
         "endo_share_unlabelled_est", "endo_usable_share_unlabelled", "mg_all_share_labelled", "mg_all_share_unlabelled_est"]].round(3).to_string())
print(QCS.round(3).to_string())
D.to_csv(rf"{OUT}\donors.csv")

# ---------- tests (donor level; ratios on log2 scale) ----------
TESTED = ["frac_endo", "frac_peri", "frac_smc", "frac_vlmc", "peri_per_endo", "smc_per_endo",
          *[f"{n}_enrich_{R}" for R in RADII for n in ("mg_all", "mg", "mono")], "mg_dist_ratio",
          *[f"{k}__delta_{z}" for z in ("annot", "proxy") for k in KEY]]
def y_of(m): y = D[m].astype(float); return np.log2(y) if is_log(m) else y

out = []
for m in TESTED:
    y = y_of(m); ok = y.notna() & np.isfinite(y); y, g, c = y[ok].values, D["caa_any"][ok].values, D["caa"][ok].values
    y1, y0 = y[g == 1], y[g == 0]
    U, p_mw = stats.mannwhitneyu(y1, y0); rho, p_sp = stats.spearmanr(c, y)
    bd = [rng.choice(y1, len(y1)).mean() - rng.choice(y0, len(y0)).mean() for _ in range(NBOOT)]
    bi = rng.integers(0, len(y), (NBOOT, len(y))); br = [stats.spearmanr(c[i], y[i])[0] for i in bi]
    X = np.column_stack([np.ones(ok.sum()), D.loc[ok, ["caa_any", "adnc", "age", "male", "apoe4"]].values.astype(float)])
    b, se, p, tq = ols(y, X); p_noapoe = ols(y, X[:, :5])[2][1]
    clean = ~D.index[ok].isin(DUPS["donor"].astype(str))
    loo = [stats.mannwhitneyu(*(np.delete(y, i)[np.delete(g, i) == k] for k in (1, 0))).pvalue for i in range(len(y))]
    out.append({"measure": m, "scale": "log2" if is_log(m) else ("log2 upper/deep" if "delta" in m else "percent"),
                "n_caa": len(y1), "n_ctrl": len(y0), "median_caa": np.median(y1), "median_ctrl": np.median(y0),
                "mean_diff": y1.mean() - y0.mean(), "mean_diff_lo": np.nanpercentile(bd, 2.5), "mean_diff_hi": np.nanpercentile(bd, 97.5),
                "rank_biserial": 2 * U / (len(y1) * len(y0)) - 1, "p_mannwhitney": p_mw,
                "spearman_caa_ordinal": rho, "rho_lo": np.nanpercentile(br, 2.5), "rho_hi": np.nanpercentile(br, 97.5), "p_spearman": p_sp,
                "adj_caa_coef": b[1], "adj_lo": b[1] - tq * se[1], "adj_hi": b[1] + tq * se[1], "p_adjusted": p[1],
                "adj_adnc_coef": b[2], "p_adnc_in_model": p[2],
                # robustness checks (not in the BH family): no APOE4 in model, drop donors with duplicated sections,
                # worst p when leaving out any one donor, link to data quality (median genes per cell)
                "sens_p_adjusted_no_apoe4": p_noapoe, "sens_p_mw_without_dup_donors": stats.mannwhitneyu(y[clean & (g == 1)], y[clean & (g == 0)]).pvalue,
                "sens_p_mw_leave_one_out_max": max(loo), "sens_rho_vs_median_genes": stats.spearmanr(D["median_genes"][ok], y)[0]})
R_ = pd.DataFrame(out)
pcols = ["p_mannwhitney", "p_spearman", "p_adjusted"]
q = stats.false_discovery_control(R_[pcols].values.ravel(), method="bh").reshape(-1, 3)
for i, c in enumerate(pcols): R_[c.replace("p_", "q_")] = q[:, i]
R_.to_csv(rf"{OUT}\results.csv", index=False)
print(f"{R_[pcols].size} tests, BH over all; smallest q = {q.min():.3f}")
print(R_[["measure", "median_caa", "median_ctrl", "rank_biserial", "p_mannwhitney", "p_spearman", "p_adjusted", "q_mannwhitney"]].round(3).to_string())

# ---------- confounds ----------
grp = np.where(D["caa_any"] == 1, "CAA", "no CAA")
conf = [pd.crosstab(D[c].astype(str), grp).assign(variable=c) for c in
        ("Overall CAA Score", "Overall AD neuropathological Change", "Braak", "Thal", "APOE4 Status", "Sex", "Cognitive Status", "merscope")]
cont = []
for c in ("age", "n_sections", "n_cells", "median_genes", "vessel_conf", "other_conf", "frac_annotated", "adnc", "braak"):
    x1, x0 = D.loc[D.caa_any == 1, c], D.loc[D.caa_any == 0, c]
    cont.append({"variable": c, "median_caa": x1.median(), "median_ctrl": x0.median(), "p_mannwhitney": stats.mannwhitneyu(x1, x0).pvalue})
pd.concat(conf).to_csv(rf"{OUT}\confounds_categorical.csv")
pd.DataFrame(cont).to_csv(rf"{OUT}\confounds_continuous.csv", index=False)
pd.Series(calib).to_csv(rf"{OUT}\depth_proxy_calibration.csv", header=["value"])
print(pd.DataFrame(cont).round(3).to_string())

# ---------- figures (dark, donors as dots) ----------
BG, FG = "#0d0d10", "#dddddd"
COL = {0: "#7aa2ff", 1: "#ffd23f", 2: "#ff8c00"}; NAME = {0: "No CAA", 1: "Mild CAA", 2: "Moderate CAA"}
plt.rcParams.update({"text.color": FG, "axes.labelcolor": FG, "xtick.color": FG, "ytick.color": FG, "axes.edgecolor": "#555",
                     "axes.facecolor": BG, "figure.facecolor": BG, "font.size": 11})
def qtxt(m, short=False):
    if m not in R_.measure.values: return ""
    r = R_.set_index("measure").loc[m]
    return f"p={r.p_mannwhitney:.2f}, q={r.q_mannwhitney:.2f}" if short else f"p={r.p_mannwhitney:.2f}  (after correction q={r.q_mannwhitney:.2f})"
def dots(ax, m, title, ylab, log=False):
    for k in (0, 1, 2):
        v = D.loc[D.caa == k, m].astype(float).dropna()
        ax.scatter(k + rng.uniform(-.12, .12, len(v)), v, s=46, color=COL[k], edgecolor="k", lw=.5, zorder=3)
        if len(v): ax.hlines(v.median(), k - .25, k + .25, color=COL[k], lw=2.5)
    ax.set_xticks([0, 1, 2], [f"{NAME[k]}\n(n={int((D.caa == k).sum())})" for k in (0, 1, 2)], fontsize=9.5)
    ax.set_title(f"{title}\n{qtxt(m)}", fontsize=11.5); ax.set_ylabel(ylab)
    if log: ax.set_yscale("log", base=2)
    if "enrich" in m or "ratio" in m: ax.axhline(1, color="#666", ls=":", lw=1)
    for s in ("top", "right"): ax.spines[s].set_visible(False)
FOOT = ("Each dot is one brain donor (sections pooled). Bars = group median. p = CAA (mild+moderate) vs no CAA, Mann-Whitney; "
        "q = after Benjamini-Hochberg correction across all tests.")
def save(fig, name, sup, foot=FOOT):
    fig.suptitle(sup, color=FG, fontsize=13.5); fig.tight_layout(rect=(0, 0.03, 1, 0.94))
    fig.text(0.5, 0.008, foot, ha="center", fontsize=9, color="#999")
    fig.savefig(rf"{OUT}\{name}", dpi=110); plt.close(fig)

fig, ax = plt.subplots(2, 3, figsize=(15, 9.5))
for a_, (m, t, yl, lg) in zip(ax.flat, [("frac_endo", "Endothelial cells", "% of all cells", 0), ("frac_peri", "Pericytes", "% of all cells", 0),
        ("frac_smc", "Smooth muscle cells", "% of all cells", 0), ("frac_vlmc", "VLMC (vessel/meningeal fibroblasts)", "% of all cells", 0),
        ("peri_per_endo", "Pericytes per endothelial cell", "ratio (log scale)", 1), ("smc_per_endo", "Smooth muscle per endothelial cell", "ratio (log scale)", 1)]):
    dots(a_, m, t, yl, lg)
save(fig, "fig1_vessel_composition.png", "Hypothesis 2: are there fewer wall cells (pericytes, smooth muscle) per vessel in CAA?")

fig, ax = plt.subplots(2, 3, figsize=(15, 9.5))
for a_, (m, t) in zip(ax.flat, [("mg_all_enrich_20", "Microglia/macrophages within 20 um of a vessel cell"),
        ("mg_all_enrich_50", "... within 50 um of a vessel cell"), ("mg_enrich_20", "Within 20 um, monocytes left out"),
        ("mono_enrich_20", "Monocytes (blood cells) within 20 um"), ("mg_dist_ratio", "Microglia distance to nearest vessel\nvs other cells' distance")]):
    dots(a_, m, t, "x more likely near a vessel (log)" if "enrich" in m else "ratio of medians (log)", True)
a_ = ax.flat[5]; bins = np.arange(0, 151, 2)
for don, d in o[o.mg_all].groupby("donor", observed=True):
    h = np.histogram(d.dv, bins)[0].cumsum() / len(d); a_.plot(bins[1:], h, color=COL[int(D.loc[don, "caa"])], lw=1.2, alpha=.85)
a_.set_title("Microglia: distance to nearest vessel cell\n(one line per donor)", fontsize=11.5); a_.set_xlabel("um"); a_.set_ylabel("share of microglia within")
a_.legend(handles=[plt.Line2D([], [], color=COL[k], label=NAME[k]) for k in COL], frameon=False, fontsize=9)
save(fig, "fig2_immune_near_vessels.png", "Hypothesis 1: are microglia / macrophages gathered around vessels more in CAA? (1 = no preference)")

fig, ax = plt.subplots(2, 4, figsize=(19, 10))
for row, z, zl in ((0, "annot", "SEA-AD layer labels (subset of cells)"), (1, "proxy", "neighbour proxy (all grey matter)")):
    for col, (k, t) in enumerate(zip(KEY, ["Pericytes per endothelial", "Smooth muscle per endothelial", "Microglia within 20 um (x)", "Microglia within 50 um (x)"])):
        a_ = ax[row, col]
        for gi, gv in enumerate((0, 1)):
            sub = D[D.caa_any == gv]
            for don, r in sub.iterrows():
                c = COL[int(r.caa)]; a_.plot([2 * gi, 2 * gi + 1], [r[f"{k}__upper_{z}"], r[f"{k}__deep_{z}"]], "-o", color=c, ms=5, lw=1, alpha=.85)
        a_.set_yscale("log", base=2); a_.set_xticks([0, 1, 2, 3], ["no CAA\nupper", "no CAA\ndeep", "CAA\nupper", "CAA\ndeep"], fontsize=9.5)
        a_.set_title(f"{t}\n{zl}\nupper-vs-deep change, CAA vs none: {qtxt(f'{k}__delta_{z}', True)}", fontsize=10)
        for s in ("top", "right"): a_.spines[s].set_visible(False)
save(fig, "fig3_depth_upper_vs_deep.png", "Hypothesis 3: is any CAA difference stronger in upper cortex (near the brain surface) than deep? (lines join one donor's upper and deep values)",
     "Each line is one donor (sections pooled); y axis log scale. p/q compare the upper-minus-deep change between CAA and no-CAA donors (Mann-Whitney, then Benjamini-Hochberg).")

fig, ax = plt.subplots(2, 3, figsize=(15, 9.5))
for a_, c in zip(ax.flat[:3], ("Overall AD neuropathological Change", "Braak", "APOE4 Status")):
    ct = pd.crosstab(D["caa"].map(NAME), D[c].astype(str)).reindex([NAME[k] for k in (0, 1, 2)]).fillna(0)
    ct.plot.bar(stacked=True, ax=a_, colormap="viridis", rot=0, width=.7); a_.set_title(c.replace("Overall AD neuropathological Change", "Alzheimer's change (ADNC)"))
    a_.set_ylim(0, 25); a_.legend(frameon=False, fontsize=8, ncol=3, loc="upper center"); a_.set_xlabel(""); a_.set_ylabel("donors")
dots(ax.flat[3], "n_cells", "Cells per donor (all sections)", "cells")
dots(ax.flat[4], "vessel_conf", "Label confidence of vessel cells", "median Supertype confidence")
a_ = ax.flat[5]; s = cal.sample(min(len(cal), 40000), random_state=0)
a_.hexbin(s.depth, s.proxy, gridsize=45, cmap="magma", mincnt=1); a_.axhline(T, color="#7aa2ff", ls="--")
a_.set_xlabel("depth from brain surface (um, SEA-AD)"); a_.set_ylabel("upper-layer neuron share within 200 um")
a_.set_title(f"Depth proxy check: rho={calib['spearman_proxy_vs_depth']:.2f}, L1-3 vs L5-6 accuracy {calib['balanced_accuracy']:.0%}", fontsize=11)
for s_ in ("top", "right"): a_.spines[s_].set_visible(False)
save(fig, "fig4_confounds.png", "Checks: how else do the CAA and no-CAA donors differ?")

# QC figure: label retention (18 local sections, one per donor)
fig, ax = plt.subplots(2, 3, figsize=(15, 9.5))
def qdots(a_, col, title, ylab, pct=True):
    for k in (0, 1, 2):
        v = Q.loc[Q.caa == k, col].astype(float) * (100 if pct else 1)
        a_.scatter(k + rng.uniform(-.12, .12, len(v)), v, s=46, color=COL[k], edgecolor="k", lw=.5, zorder=3)
        if len(v): a_.hlines(v.median(), k - .25, k + .25, color=COL[k], lw=2.5)
    p_ = stats.mannwhitneyu(Q.loc[Q.caa_any == 1, col], Q.loc[Q.caa_any == 0, col]).pvalue
    a_.set_xticks([0, 1, 2], [f"{NAME[k]}\n(n={int((Q.caa == k).sum())})" for k in (0, 1, 2)], fontsize=9.5)
    a_.set_title(f"{title}\np={p_:.2f} (CAA vs none, 18 sections)", fontsize=11.5); a_.set_ylabel(ylab)
    for s_ in ("top", "right"): a_.spines[s_].set_visible(False)
qdots(ax[0, 0], "retention", "Share of detected cells that SEA-AD kept and labelled", "% of cellpose cells")
for a_, t, tl in ((ax[0, 1], "endo", "Endothelial"), (ax[0, 2], "mg_all", "Microglia/macrophages")):
    for k in (0, 1, 2):
        s_ = Q[Q.caa == k]; a_.scatter(100 * s_[f"{t}_share_labelled"], 100 * s_[f"{t}_share_unlabelled_est"], s=46, color=COL[k], edgecolor="k", lw=.5, label=NAME[k])
    lim = 100 * max(Q[f"{t}_share_labelled"].max(), Q[f"{t}_share_unlabelled_est"].max()) * 1.1
    a_.plot([0, lim], [0, lim], ":", color="#666"); a_.set_xlim(0, lim); a_.set_ylim(0, lim)
    a_.set_xlabel("% among labelled (kept) cells"); a_.set_ylabel("estimated % among dropped cells")
    a_.set_title(f"{tl}: dropped more or less often?\n(above dotted line = more common among dropped)", fontsize=11)
    a_.legend(frameon=False, fontsize=9)
for a_, m, tl in ((ax[1, 0], "sec_frac_endo", "Endothelial % (kept cells)"), (ax[1, 1], "sec_mg_all_enrich_20", "Microglia within 20 um of vessel (x)")):
    for k in (0, 1, 2):
        s_ = Q[Q.caa == k]; a_.scatter(100 * s_.retention, s_[m], s=46, color=COL[k], edgecolor="k", lw=.5)
    r_ = QCS.set_index("measure").loc[m]
    a_.set_xlabel("% of detected cells kept by SEA-AD"); a_.set_ylabel(tl)
    a_.set_title(f"{tl} vs retention: rho={r_.rho_vs_retention:.2f}\nCAA effect with retention in model: p={r_.p_caa_with_retention:.2f}", fontsize=11)
    for s_ in ("top", "right"): a_.spines[s_].set_visible(False)
qdots(ax[1, 2], "endo_share_all_cellpose_est", "Endothelial %, dropped cells counted back (est.)", "% of all cellpose cells")
save(fig, "fig5_qc_label_retention.png", "Quality check: SEA-AD kept different shares of cells in different sections. Could that fake a difference?",
     "Each dot is one local section (one per donor, 18 donors). Dropped-cell shares are rough marker-gene estimates (typical error about 1 percentage point).")
print("done", OUT)
