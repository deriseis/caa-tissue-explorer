import os, numpy as np, pandas as pd
from scipy.stats import mannwhitneyu, wilcoxon, fisher_exact
# Release copy: CAA_ROOT = project root holding data\, results\, analysis\ (the original had a fixed machine path here).
# Default: this repository. Behaviour is identical when CAA_ROOT is set to the original root.
ROOT = os.environ.get("CAA_ROOT") or os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))
R = rf"{ROOT}\analysis\vessel-niche\results"
t = pd.read_csv(R + r"\all-tiles\bins\donors.csv"); print("rows", len(t))
r = t.cosdist_vessel_far / t.cosdist_vessel_far_floor
print("vessel cosdist range", t.cosdist_vessel_far.min(), t.cosdist_vessel_far.max(), "| above floor in", (t["vessel excess"] > 0).sum(), "| ratio median", r.median(), "min", r.min(), "max", r.max(), "| floor median", t.cosdist_vessel_far_floor.median())
print("band medians:", {b: round(t[f"cosdist_{b}_far"].median(), 5) for b in ["0-16", "16-32", "32-64", "64-128", ">128"]})
print("band medians by group:", {g: {b: round(t[t.group == g][f"cosdist_{b}_far"].median(), 5) for b in ["0-16", "16-32", "32-64", "64-128", ">128"]} for g in ("CAA", "control")})
print("niche: cosdist median", t.cosdist_niche_far.median(), "floor median", t.cosdist_niche_far_floor.median(), "excess>0 in", (t["niche excess"] > 0).sum(), "median excess", t["niche excess"].median(), "mean", t["niche excess"].mean(),
      "| ratio median", (t.cosdist_niche_far / t.cosdist_niche_far_floor).median(), "| Wilcoxon signed-rank p (35 rows, not independent)", wilcoxon(t["niche excess"]).pvalue)
dd = t.groupby("donor")["niche excess"].mean(); print("  per donor (mean over depths): >0 in", (dd > 0).sum(), "of", len(dd), "Wilcoxon p", wilcoxon(dd).pvalue)
print("molecule share by band (median):", {g: round((t[f"molecules_{g}"] / (t.molecules_vessel + t.molecules_niche + t.molecules_far)).median(), 3) for g in ("vessel", "niche", "far")})
print("share of 'far' molecules that are 64-128:", (t["molecules_64-128"] / t.molecules_far).median(), "min units >128:", t["units_>128"].min(), "median", t["units_>128"].median())
# own floor (20 reps, own seeds) from the recomputed tile sums
z = np.load("tile_sums.npz"); cos = lambda a, b: 1 - a @ b / np.linalg.norm(a) / np.linalg.norm(b)
rows = []
unit = lambda v: v / np.linalg.norm(v)
for (d, dp), g in pd.DataFrame({"donor": z["donor"], "depth": z["depth"]}).groupby(["donor", "depth"]):
    i = g.index.values; S = z["S"][i].sum(0); N = z["null"][i].astype(float).sum(0)      # reps x 3 x 1024
    v, n, f = S[0], S[1] + S[2], S[3] + S[4]
    x, vd = unit(n) - unit(f), unit(v) - unit(f)
    xn = np.stack([unit(N[k, 1]) - unit(N[k, 2]) for k in range(len(N))])
    rows.append({"donor": d, "depth": dp, "ves": cos(v, f), "ves_floor": np.median([cos(N[k, 0], N[k, 2]) for k in range(len(N))]),
                 "niche": cos(n, f), "niche_floor": np.median([cos(N[k, 1], N[k, 2]) for k in range(len(N))]),
                 "niche_rank_in_null": int((np.array([cos(N[k, 1], N[k, 2]) for k in range(len(N))]) < cos(n, f)).sum()),
                 "cos_x_vdir": float(x @ vd / np.linalg.norm(x) / np.linalg.norm(vd)), "cos_null_vdir_med": float(np.median(xn @ vd / np.linalg.norm(xn, axis=1) / np.linalg.norm(vd))),
                 "cos_null_vdir_max": float(np.max(xn @ vd / np.linalg.norm(xn, axis=1) / np.linalg.norm(vd))),
                 "proj_x_on_vdir": float(x @ vd / (vd @ vd)), "c1632_vdir": float((unit(S[1]) - unit(f)) @ vd / (vd @ vd)), "c3264_vdir": float((unit(S[2]) - unit(f)) @ vd / (vd @ vd))})
m = pd.DataFrame(rows)
print("\nOWN floor (20 re-centrings, own seeds):")
print("  vessel: above floor", (m.ves > m.ves_floor).sum(), "of", len(m), "ratio median", (m.ves / m.ves_floor).median(), "min", (m.ves / m.ves_floor).min())
print("  niche: above floor", (m.niche > m.niche_floor).sum(), "median excess", (m.niche - m.niche_floor).median(), "ratio median", (m.niche / m.niche_floor).median())
print("  direction: cos(niche-far, vessel-far) median", m.cos_x_vdir.median(), "range", m.cos_x_vdir.min(), m.cos_x_vdir.max(), "| same for pseudo-vessel rings vs the real vessel direction: median", m.cos_null_vdir_med.median(), "| rows where real cos > all 20 null cos:", (m.cos_x_vdir > m.cos_null_vdir_max).sum())
print("  projection of ring onto vessel direction (1 = as vessel-like as the vessel band): niche median", m.proj_x_on_vdir.median(), "16-32 median", m.c1632_vdir.median(), "32-64 median", m.c3264_vdir.median())
m.to_csv("posctl_own.csv", index=False)
# pairwise consistency of niche-far direction across donors
S = {}
for (d, dp), g in pd.DataFrame({"donor": z["donor"], "depth": z["depth"]}).groupby(["donor", "depth"]):
    s = z["S"][g.index.values].sum(0); S[(d, dp)] = unit(s[1] + s[2]) - unit(s[3] + s[4])
for dp in ("upper", "deep"):
    X = np.stack([unit(v) for k, v in S.items() if k[1] == dp]); C = X @ X.T
    print(f"  {dp}: median pairwise cosine between donors' niche-far vectors {np.median(C[np.triu_indices(len(X), 1)]):.3f}")
# covariate balance
per = t.groupby("donor").agg(group=("group", "first"), ADNC=("ADNC", "first"), APOE4=("APOE4", "first"), sex=("sex", "first"), retention=("retention", "mean"),
                             logmol=("log_molecules_per_tile", "mean"), vcells=("labelled_vessel_cells_per_mm2", "mean"), mark=("vessel_marker_molecules_per_mm2", "mean"),
                             niche_share=("molecules_niche", "sum"), far=("molecules_far", "sum"), ves=("molecules_vessel", "sum"), CAA_score=("CAA_score", "first"), arterio=("arteriolosclerosis", "first"), pd_max=("profile_d_max", "max"))
per["niche_frac"] = per.niche_share / (per.niche_share + per.far + per.ves)
print("\nCovariate balance (donor level; Mann-Whitney CAA vs control):")
for c in ["ADNC", "APOE4", "retention", "logmol", "vcells", "mark", "niche_frac", "pd_max"]:
    a, b = per[per.group == "CAA"][c].astype(float), per[per.group == "control"][c].astype(float)
    print(f"  {c:10s} CAA mean {a.mean():.3f} median {a.median():.3f} | control mean {b.mean():.3f} median {b.median():.3f} | p {mannwhitneyu(a, b).pvalue:.3f}")
print("  sex:", pd.crosstab(per.group, per.sex).to_dict(), "| APOE4 Fisher p", fisher_exact(pd.crosstab(per.group, per.APOE4).values)[1], "| CAA scores:", per.CAA_score.value_counts().to_dict())
print(pd.crosstab(per.group, per.ADNC).to_string()); print(pd.crosstab(per.group, per.arterio).to_string())
qc = pd.read_csv(R + r"\tile-qc.csv")
print("\ntile QC: offset flags", qc.offset_flag.sum(), "| max offset", qc.match_offset_um.max(), "| retention min", qc.retention.min(), "| tiles profile_distance > 0.08:", (qc.profile_distance > 0.08).sum(), "by donor", qc[qc.profile_distance > 0.08].donor.value_counts().to_dict(), "| vessel labels in box min", qc.n_vessel_labels.min(), "| low_match donors", sorted(qc[qc.low_match_donor].donor.unique()))
st = pd.read_csv(R + r"\stats.csv")
print(st[(st["pass"] == "all-tiles") & (st.unit == "bins")][["depth", "feature", "p", "p_FWER", "p_label_free", "probe_AUC_descriptive"]].to_string(index=False))
print(st[(st.feature == "niche-far") & (st.depth == "both")][["pass", "unit", "n_CAA", "n_control", "stat", "null_median", "p"]].to_string(index=False))
print("role counts", st.role.value_counts().to_dict(), "| leads", st.lead.sum(), "| notes:", st.note.dropna().unique()[:6])
print("ages:", t.drop_duplicates("donor").groupby("group").age.apply(list).to_dict())
print("real cos>0 in", (m.cos_x_vdir > 0).sum(), "of 35; quantiles", m.cos_x_vdir.quantile([.1, .25, .5, .75, .9]).round(3).tolist(), "| proj 16-32 >0 in", (m.c1632_vdir > 0).sum(), "quantiles", m.c1632_vdir.quantile([.1, .25, .5, .75, .9]).round(3).tolist(), "| proj 32-64 > 0 in", (m.c3264_vdir > 0).sum(), "quantiles", m.c3264_vdir.quantile([.1,.5,.9]).round(4).tolist())
# null spread of cos and projection, pooled over all rows/reps
allc, allp, rk = [], [], []
for (d, dp), g in pd.DataFrame({"donor": z["donor"], "depth": z["depth"]}).groupby(["donor", "depth"]):
    i = g.index.values; S_ = z["S"][i].sum(0); N = z["null"][i].astype(float).sum(0)
    f = S_[3] + S_[4]; vd = unit(S_[0]) - unit(f); x = unit(S_[1] + S_[2]) - unit(f)
    xn = np.stack([unit(N[k, 1]) - unit(N[k, 2]) for k in range(len(N))])
    pn = xn @ vd / (vd @ vd); allp += list(pn); rk.append((pn < x @ vd / (vd @ vd)).mean())
print("null projection of pseudo rings on the real vessel direction: quantiles 5/50/95", np.quantile(allp, [.05, .5, .95]).round(4), "| share of null reps below the real projection, median over rows", np.median(rk), "| rows with real proj above >=95% of null reps:", (np.array(rk) >= 0.95).sum())
