"""Review 19: reproducible check of the CALB1 gene-table row and related numbers.

Reads ONLY files under analysis/vessel-niche/results/ (band-sums.npz, genes.csv, donors.csv, tile-qc.csv).
Writes nothing; print to stdout. Run from anywhere:

    python analysis/vessel-niche/review-19/calb1_check.py > analysis/vessel-niche/review-19/calb1_check.txt

All random steps use fixed seeds (numpy default_rng). The family-wise test is done twice: by exact enumeration of
all C(18,10) = 43,758 donor labellings (no randomness) and by 5,000 random labellings (seed 0) as in review 19.
Everything here is post hoc (written after the primary result and after the gene tables were first opened on
2026-12-23). None of it is part of the pre-specified plan.
"""
from itertools import combinations
from math import comb
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import mannwhitneyu, norm, spearmanr

RES = Path(__file__).resolve().parents[1] / "results"
GROUPS = {"vessel": [0], "niche": [1, 2], "far": [3, 4]}          # as pipeline/vessel_niche.py
DEPTHS = ("upper", "deep")
MEASURES = (("log2 niche/far", "niche", "enr"), ("log2 vessel/far", "vessel", "enr"), ("niche share", "niche", "share"))
WORST = ("H21.33.025", "H21.33.028", "H21.33.013")
GENE = "CALB1"


def bh(p):                                                           # same as pipeline/vessel_niche.py
    p = np.asarray(p, float); o = np.argsort(p); q = np.empty_like(p)
    q[o] = np.minimum.accumulate((p[o] * len(p) / np.arange(1, len(p) + 1))[::-1])[::-1]
    return np.minimum(q, 1)


def log2_enrichment(band, far, share, n_genes):                     # same as pipeline/vessel_niche.py
    pc = 0.5 * n_genes * share
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.log2((band + pc) / (band.sum() + pc.sum())) - np.log2((far + pc) / (far.sum() + pc.sum()))


def mw(a, b):
    return mannwhitneyu(a, b).pvalue


def load(pass_="all-tiles", unit="bins"):
    z = np.load(RES / pass_ / unit / "band-sums.npz")
    keys = [k.split("|") for k in z["keys"]]
    don = pd.read_csv(RES / pass_ / unit / "donors.csv").set_index(["donor", "depth"])
    return dict(keys=keys, G=z["G"], n=z["n"], genes=list(z["genes"]), don=don)


def family_matrix(d, depth, band, kind, drop=()):
    """Donor x gene measure matrix for one depth x measure family, with the pipeline's gene filter."""
    idx = [i for i, (dn, dp) in enumerate(d["keys"]) if dp == depth and dn not in drop]
    donors = [d["keys"][i][0] for i in idx]
    G = d["G"][idx]
    far, B = G[:, GROUPS["far"]].sum(1), G[:, GROUPS[band]].sum(1)
    ok = (B + far >= 10).mean(0) >= 0.8
    if kind == "share":
        M = B / np.maximum(B.sum(1, keepdims=True), 1)
    else:
        share = (B + far).sum(0) / max((B + far).sum(), 1)
        M = np.stack([log2_enrichment(B[i], far[i], share, len(d["genes"])) for i in range(len(idx))])
    js = np.flatnonzero(ok)
    y = np.array([d["don"].loc[(dn, depth), "group"] == "CAA" for dn in donors])
    return donors, y, M[:, js], [d["genes"][j] for j in js]


def gene_table(d, drop=()):
    rows = []
    for depth in DEPTHS:
        for name, band, kind in MEASURES:
            donors, y, M, gs = family_matrix(d, depth, band, kind, drop)
            ps = np.array([mw(M[y, j], M[~y, j]) if np.ptp(M[:, j]) > 0 else 1.0 for j in range(len(gs))])
            for g, j, p, q in zip(gs, range(len(gs)), ps, bh(ps)):
                rows.append(dict(depth=depth, measure=name, gene=g, CAA_mean=M[y, j].mean(),
                                 control_mean=M[~y, j].mean(), p=p, q_BH=q, genes_tested=len(gs), donors_used=len(donors)))
    return pd.DataFrame(rows)


def row(t, depth="deep", measure="niche share", gene=GENE):
    r = t[(t.depth == depth) & (t.measure == measure) & (t.gene == gene)]
    return r.iloc[0] if len(r) else None


# ------------------------------------------------------------------ fast Mann-Whitney p for many labellings
def exact_two_sided_table(n1, n2):
    """P(U <= u) for the exact null of U (no ties); returns two-sided p for every integer u, as scipy 'exact'."""
    # number of ways: DP over partitions (counts of subsets of size n1 of {1..n1+n2} by rank-sum)
    N = n1 + n2; maxs = sum(range(N - n1 + 1, N + 1))
    f = np.zeros((n1 + 1, maxs + 1)); f[0, 0] = 1
    for r in range(1, N + 1):
        for k in range(min(r, n1), 0, -1):
            f[k, r:] += f[k - 1, :maxs + 1 - r]
    cnt = f[n1, n1 * (n1 + 1) // 2: n1 * (n1 + 1) // 2 + n1 * n2 + 1]
    pmf = cnt / cnt.sum(); cdf = np.cumsum(pmf); sf = np.cumsum(pmf[::-1])[::-1]
    return np.minimum(1.0, 2 * np.minimum(cdf, sf))


class FastMW:
    """Mann-Whitney two-sided p for every labelling row of L (K x donors) and every column of M.
    Mirrors scipy.stats.mannwhitneyu defaults (method 'auto': exact if no ties and min(n1,n2) <= 8, else normal
    approximation with tie correction and continuity correction). Validated against scipy on the observed labels."""

    def __init__(self, M):
        from scipy.stats import rankdata
        self.R = rankdata(M, axis=0)                     # donors x genes, mid-ranks
        n = M.shape[0]; self.n = n
        self.tie = np.array([((c := np.unique(M[:, j], return_counts=True)[1]) ** 3 - c).sum() for j in range(M.shape[1])], float)
        self.const = np.ptp(M, axis=0) == 0
        self._tables = {}

    def p(self, L):
        L = L.astype(float); n1 = L.sum(1); n2 = self.n - n1
        U1 = L @ self.R - (n1 * (n1 + 1) / 2)[:, None]
        out = np.empty_like(U1)
        for a in np.unique(n1):
            ka = n1 == a; b = self.n - a
            mu = a * b / 2
            s = np.sqrt(a * b / 12 * ((self.n + 1) - self.tie / (self.n * (self.n - 1))))
            U = np.maximum(U1[ka], a * b - U1[ka])
            pa = np.clip(2 * norm.sf((U - mu - 0.5) / s), 0, 1)
            if min(a, b) <= 8:
                key = (int(a), int(b))
                if key not in self._tables:
                    self._tables[key] = exact_two_sided_table(int(a), int(b))
                notie = self.tie == 0
                if notie.any():
                    pe = self._tables[key][np.rint(U1[ka][:, notie]).astype(int)]
                    pa[:, notie] = pe
            out[ka] = pa
        out[:, self.const] = 1.0
        return out


def all_rows(d):
    """Families of one unit: list of (depth, measure, donors, FastMW, observed y)."""
    fam = []
    for depth in DEPTHS:
        for name, band, kind in MEASURES:
            donors, y, M, gs = family_matrix(d, depth, band, kind)
            fam.append((depth, name, donors, FastMW(M), y, gs, M))
    return fam


def labellings_over(donor_list, L_full, fam_donors):
    pos = {dn: i for i, dn in enumerate(donor_list)}
    return L_full[:, [pos[dn] for dn in fam_donors]]


def min_p(fams, donor_list, L):
    m = np.ones(len(L))
    for depth, name, donors, f, y, gs, M in fams:
        m = np.minimum(m, f.p(labellings_over(donor_list, L, donors)).min(1))
    return m


def main():
    pr = print
    b = load("all-tiles", "bins"); c = load("all-tiles", "cells")
    groups = b["don"].reset_index().drop_duplicates("donor").set_index("donor")["group"]
    apoe = b["don"].reset_index().drop_duplicates("donor").set_index("donor")["APOE4"]
    donor_list = sorted(groups.index); y18 = np.array([groups[dn] == "CAA" for dn in donor_list])
    pr(f"Donors: {len(donor_list)} ({y18.sum()} CAA, {(~y18).sum()} control)")

    # 0. the recomputed gene tables match the released genes.csv
    pr("\n== 0. Recompute every gene-table row and compare with the released genes.csv ==")
    for pass_ in ("all-tiles", "sensitivity-d0.08", "label-free-vessels", "drop-worst-quality", "without-low-match"):
        for unit in ("bins", "cells"):
            d = load(pass_, unit)
            t = gene_table(d)
            g = pd.read_csv(RES / pass_ / unit / "genes.csv")
            m = t.merge(g, on=["depth", "measure", "gene"], suffixes=("", "_rel"))
            pr(f"{pass_:20s} {unit:5s} rows recomputed {len(t):4d}, released {len(g):4d}, matched {len(m):4d}, "
               f"max |p diff| {np.abs(m.p - m.p_rel).max():.1e}, max |q diff| {np.abs(m.q_BH - m.q_BH_rel).max():.1e}, "
               f"rows q<0.05: {int((g.q_BH < 0.05).sum())}")
            r = row(g)
            if r is not None:
                pr(f"{'':27s}CALB1 deep niche share: CAA {r.CAA_mean:.6f} control {r.control_mean:.6f} "
                   f"p {r.p:.6f} q {r.q_BH:.4f} genes {r.genes_tested} donors {r.donors_used}")
            for _, rr in g[g.q_BH < 0.05].iterrows():
                if rr.gene != GENE:
                    pr(f"{'':27s}other q<0.05 row: {rr.depth} {rr.measure} {rr.gene} CAA {rr.CAA_mean:.4f} control {rr.control_mean:.4f} p {rr.p:.2e} q {rr.q_BH:.4f}")
    tb = gene_table(b)
    r = row(tb, measure="log2 niche/far")
    pr(f"\nCALB1 deep log2 niche/far (bins, main): CAA {r.CAA_mean:+.3f} control {r.control_mean:+.3f} p {r.p:.4f} q {r.q_BH:.3f}")
    r = row(tb, depth="deep", measure="log2 niche/far", gene="EYA4")
    pr(f"Nearest miss on the measure the plan describes: EYA4 deep log2 niche/far p {r.p:.5f} q {r.q_BH:.4f}")
    tc = gene_table(c)
    r = row(tc)
    pr(f"Cells unit, main pass, CALB1 deep niche share: CAA {r.CAA_mean:.6f} control {r.control_mean:.6f} p {r.p:.4f} q {r.q_BH:.3f}")
    r = row(gene_table(load("drop-worst-quality", "cells")))
    pr(f"Cells unit, drop-worst-quality, CALB1 deep niche share: p {r.p:.4f} q {r.q_BH:.3f}")
    i = tc.q_BH.idxmin()
    pr(f"Lowest cells-unit q in the main pass: {tc.q_BH[i]:.3f} ({tc.gene[i]}, {tc.depth[i]}, {tc.measure[i]})")
    pr(f"Rows: bins {len(tb)}, cells {len(tc)}, both {len(tb) + len(tc)}")

    # 1. CALB1 share by band, deep cortex
    pr("\n== 1. CALB1 share of all molecules by region, deep cortex, bins, main pass (Mann-Whitney, CAA vs control) ==")
    j = b["genes"].index(GENE)
    idx = [i for i, (dn, dp) in enumerate(b["keys"]) if dp == "deep"]
    dn_deep = [b["keys"][i][0] for i in idx]
    yd = np.array([groups[dn] == "CAA" for dn in dn_deep])
    G = b["G"][idx]
    regions = {"vessel band (0-16 um)": [0], "ring (16-64 um), the reported row": [1, 2], "far (>= 64 um)": [3, 4],
               "whole analysed box (all bands)": [0, 1, 2, 3, 4]}
    sh = {}
    for name, bands in regions.items():
        s = G[:, bands, j].sum(1) / G[:, bands].sum((1, 2))
        sh[name] = s
        pr(f"  {name:36s} CAA mean {s[yd].mean():.5f}  control mean {s[~yd].mean():.5f}  p {mw(s[yd], s[~yd]):.5f}")
    ring_cnt = G[:, [1, 2], j].sum(1)
    pr(f"  CAA donors: ring share {sh['ring (16-64 um), the reported row'][yd].mean():.5f} vs far share {sh['far (>= 64 um)'][yd].mean():.5f}")
    rs = b["n"][:, [1, 2]].sum(1) / b["n"].sum(1)
    pr(f"  Ring (16-64 um) share of all analysed molecules: {b['n'][:, [1, 2]].sum() / b['n'].sum():.1%} overall, "
       f"{rs.min():.0%}-{rs.max():.0%} per donor-depth (35 rows)")
    pr("\nCALB1 molecules in the deep ring per donor:")
    pr("  CAA:     " + ", ".join(f"{int(v)}" for v in ring_cnt[yd]))
    pr("  control: " + ", ".join(f"{int(v)}" for v in ring_cnt[~yd]))
    pr(f"  median over 18 donors {np.median(ring_cnt):.1f}; CAA median {np.median(ring_cnt[yd]):.1f}; control median "
       f"{np.median(ring_cnt[~yd]):.1f}; min {int(ring_cnt.min())}; total {int(ring_cnt.sum())}")
    up = [i for i, (dn, dp) in enumerate(b["keys"]) if dp == "upper"]
    su = b["G"][up][:, [1, 2], j].sum(1) / b["G"][up][:, [1, 2]].sum((1, 2))
    pr(f"  for scale: CALB1 ring share in upper cortex, donor range {su.min():.5f}-{su.max():.5f}; deep {sh['ring (16-64 um), the reported row'].min():.5f}-{sh['ring (16-64 um), the reported row'].max():.5f}")

    # 2. fragility
    pr("\n== 2. Fragility of the CALB1 row (bins, main pass) ==")
    lost = []
    for dn in donor_list:
        t = gene_table(b, drop=(dn,))
        r = row(t)
        if r is None or r.q_BH >= 0.05:
            lost.append(f"{dn} ({groups[dn]}; q {r.q_BH:.3f})" if r is not None else f"{dn} (gene filtered out)")
    pr(f"Leave one donor out (gene filter and BH redone each time): {len(lost)} of {len(donor_list)} removals lose q < 0.05")
    for s in lost:
        pr("   " + s)
    # Poisson redraw of each donor's CALB1 ring count (seed 0)
    rng = np.random.default_rng(0)
    tot = G[:, [1, 2]].sum((1, 2))
    draws = rng.poisson(ring_cnt, size=(5000, len(ring_cnt)))
    S = draws / (tot - ring_cnt + draws)
    ps = np.array([mw(s[yd], s[~yd]) for s in S])
    pr(f"Poisson redraw of each donor's CALB1 ring count (5,000 draws, seed 0): p < 0.05/137 in {np.mean(ps < 0.05 / 137):.1%} "
       f"of draws; median p {np.median(ps):.4f}")
    # family-wise: min-p over all rows, donor labels permuted jointly at both depths
    pr("\nFamily-wise (max-statistic = min-p) donor-label permutation; one label per donor at both depths:")
    fb, fc = all_rows(b), all_rows(c)
    worst = 0.0
    for depth, name, donors, f, y, gs, M in fb + fc:
        pobs_scipy = np.array([mw(M[y, k], M[~y, k]) if np.ptp(M[:, k]) > 0 else 1.0 for k in range(M.shape[1])])
        worst = max(worst, np.abs(f.p(y[None, :]).ravel() - pobs_scipy).max())
    pr(f"  fast Mann-Whitney vs scipy on the observed labels, all 1,526 rows: max |p diff| {worst:.1e}")
    L_all = np.zeros((comb(18, 10), 18), bool)
    for k, cmb in enumerate(combinations(range(18), 10)):
        L_all[k, list(cmb)] = True
    obs = y18[None, :]
    for label, fams in (("bins unit, 790 rows", fb), ("both units, 1,526 rows", fb + fc)):
        mobs = min_p(fams, donor_list, obs)[0]
        mall = min_p(fams, donor_list, L_all)
        pex = np.mean(mall <= mobs * (1 + 1e-9))
        sel = np.random.default_rng(0).choice(len(L_all), 5000, replace=True)
        Lr = L_all[sel]
        mr = min_p(fams, donor_list, Lr)
        prand = (np.sum(mr <= mobs * (1 + 1e-9)) + 1) / (5000 + 1)
        pr(f"  {label}: observed min p {mobs:.6f}; exact enumeration of all 43,758 labellings p = {pex:.4f}; "
           f"5,000 random labellings (seed 0) p = {prand:.4f}")
    pr(f"  Bonferroni over 790 bins rows: {row(tb).p * 790:.3f}; over 1,526 rows: {row(tb).p * 1526:.3f}")

    # 3. confounds, post hoc
    pr("\n== 3. Confound checks, post hoc (CALB1 deep ring share, bins, main pass) ==")
    ring = sh["ring (16-64 um), the reported row"]
    car = np.array([apoe[dn] for dn in dn_deep]) > 0
    nc = ~car
    pr(f"  APOE4 non-carriers only: {int((yd & nc).sum())} CAA vs {int((~yd & nc).sum())} control, p = {mw(ring[yd & nc], ring[~yd & nc]):.4f}")
    rho, p = spearmanr(ring, car.astype(float))
    pr(f"  Spearman with APOE4 carrier status: rho {rho:.2f}, p {p:.3f}")
    adnc = np.array([b["don"].loc[(dn, "deep"), "ADNC"] for dn in dn_deep])
    rho, p = spearmanr(ring, adnc)
    pr(f"  Spearman with ADNC: rho {rho:.2f}, p {p:.3f}")
    for lev in sorted(set(adnc)):
        k = adnc == lev
        if (yd & k).sum() and (~yd & k).sum():
            pr(f"    ADNC level {lev}: {int((yd & k).sum())} CAA vs {int((~yd & k).sum())} control, p {mw(ring[yd & k], ring[~yd & k]):.3f}")
    cux = b["G"][idx]; gi = {g: b["genes"].index(g) for g in ("CUX2", "RORB", "FEZF2")}
    tot_all = cux.sum((1, 2))
    prof = {g: cux[:, :, gi[g]].sum(1) / tot_all for g in gi}
    r = prof["CUX2"] / (prof["CUX2"] + prof["RORB"] + prof["FEZF2"])
    pr(f"  Depth marker CUX2/(CUX2+RORB+FEZF2), deep boxes: CAA {r[yd].mean():.3f} vs control {r[~yd].mean():.3f}, p {mw(r[yd], r[~yd]):.2f}; "
       f"Spearman with CALB1 ring share {spearmanr(r, ring)[0]:.2f}")
    X = np.c_[np.ones(len(r)), r]; res = ring - X @ np.linalg.lstsq(X, ring, rcond=None)[0]
    pr(f"  CALB1 ring share residualised on that marker ratio: p {mw(res[yd], res[~yd]):.5f}")

    # 4. SATB2 whole box
    pr("\n== 4. SATB2 share of the whole analysed box (all bands), bins, main pass, post hoc ==")
    js = b["genes"].index("SATB2")
    for depth in DEPTHS:
        ii = [i for i, (dn, dp) in enumerate(b["keys"]) if dp == depth]
        yy = np.array([groups[b["keys"][i][0]] == "CAA" for i in ii])
        s = b["G"][ii][:, :, js].sum(1) / b["G"][ii].sum((1, 2))
        pr(f"  {depth}: CAA {s[yy].mean():.4f} vs control {s[~yy].mean():.4f}, p {mw(s[yy], s[~yy]):.4f} ({yy.sum()} vs {(~yy).sum()})")

    # 5. numbers for the paper's Methods (B-M1, B-M2, B-L1)
    pr("\n== 5. Label retention, analysed-box counts and depth profiles from the run files (paper B-M1, B-M2, B-L1) ==")
    q = pd.read_csv(RES / "tile-qc.csv")
    q["group"] = q.donor.map(groups)
    dr = q.groupby("donor").agg(big=("cells_big", "sum"), lab=("cells_big_labelled", "sum"), group=("group", "first"))
    dr["ret"] = dr.lab / dr.big
    pr(f"  Tiles in tile-qc.csv: {len(q)}; per-tile retention {q.retention.min():.1%}-{q.retention.max():.1%}")
    pr(f"  Per-donor retention (pooled over the donor's tiles): {dr.ret.min():.1%}-{dr.ret.max():.1%}; "
       f"lowest {dr.ret.idxmin()} {dr.ret.min():.1%}, next {dr.ret.drop(dr.ret.idxmin()).idxmin()} {dr.ret.drop(dr.ret.idxmin()).min():.1%}; "
       f"highest {dr.ret.max():.1%}")
    a, c_ = dr[dr.group == "CAA"].ret, dr[dr.group == "control"].ret
    pr(f"  Mean of donor retention: CAA {a.mean():.1%} vs control {c_.mean():.1%}, Mann-Whitney p {mw(a, c_):.2f}")
    pg = dr.groupby("group")[["big", "lab"]].sum()
    pr(f"  Pooled over cells: CAA {pg.lab['CAA'] / pg.big['CAA']:.1%} vs control {pg.lab['control'] / pg.big['control']:.1%}; all {pg.lab.sum() / pg.big.sum():.1%} "
       f"({int(pg.big.sum() - pg.lab.sum())} of {int(pg.big.sum())} cells with >= 20 molecules unlabelled)")
    pr(f"  Analysed 400 um boxes, bins unit: {int(b['n'].sum()):,} molecules (band-sums.npz); "
       f"{int(q.n_vessel_labels.sum())} SEA-AD-labelled vessel cells inside the boxes (tile-qc n_vessel_labels); "
       f"500 um squares hold {int(q.molecules.sum()):,} molecules (tile-qc molecules)")
    for dp in DEPTHS:
        for gname in ("CAA", "control"):
            k = (q.depth_target == dp) & (q.group == gname)
            tile_mean = q.loc[k, ["CUX2_share", "RORB_share", "FEZF2_share"]]
            tile_mean = tile_mean.div(tile_mean.sum(axis=1), axis=0).mean()
            pr(f"  depth profile CUX2/RORB/FEZF2, {dp:5s} {gname:7s} (mean of per-tile normalised shares, {int(k.sum())} tiles): "
               + "/".join(f"{v:.2f}" for v in tile_mean))
    vc = q.groupby("group").n_vessel_labels.sum()
    pr(f"  vessel cells in analysed boxes by group: CAA {int(vc['CAA'])}, control {int(vc['control'])}")

    # 6. group tests for the cohort table (paper B-M11); post-mortem interval is not in donors.csv
    pr("\n== 6. Cohort table: CAA vs control group tests (donors.csv, one row per donor), post hoc ==")
    from scipy.stats import fisher_exact
    dd = b["don"].reset_index().drop_duplicates("donor").set_index("donor")
    ca = dd.group == "CAA"
    braak = dd.Braak.astype(str).str.extract(r"Braak\s+(\w+)")[0].map({"0": 0, "I": 1, "II": 2, "III": 3, "IV": 4, "V": 5, "VI": 6})
    age = pd.to_numeric(dd.age.astype(str).str.replace("+", "", regex=False), errors="coerce")
    pr(f"  ADNC (levels 1-3), Mann-Whitney p {mw(dd.ADNC[ca], dd.ADNC[~ca]):.2f}")
    pr(f"  Braak stage (ordinal), Mann-Whitney p {mw(braak[ca], braak[~ca]):.2f}  (parsed: {braak.isna().sum()} missing)")
    pr(f"  Age (90+ entered as 90), Mann-Whitney p {mw(age[ca], age[~ca]):.2f}")
    t = pd.crosstab(ca, dd.APOE4 > 0); pr(f"  APOE4 carrier, Fisher exact p {fisher_exact(t.values)[1]:.2f}")
    t = pd.crosstab(ca, dd.sex); pr(f"  Sex, Fisher exact p {fisher_exact(t.values)[1]:.2f}")
    pr(f"  Arteriolosclerosis levels: CAA { {k: int(v) for k, v in dd.arteriolosclerosis[ca].value_counts().items()} }, control { {k: int(v) for k, v in dd.arteriolosclerosis[~ca].value_counts().items()} }")
    yu = np.array([groups[b["keys"][i][0]] == "CAA" for i in up])
    pr(f"\n  (for section 3) CALB1 ring share, upper cortex: CAA mean {su[yu].mean():.5f}, control mean {su[~yu].mean():.5f}; "
       f"deep: CAA {ring[yd].mean():.5f}, control {ring[~yd].mean():.5f}")


if __name__ == "__main__":
    main()
