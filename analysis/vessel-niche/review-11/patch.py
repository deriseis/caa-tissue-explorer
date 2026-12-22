# ALREADY APPLIED: one-off edit that rewrote the simulation list in power.py during review 11. The shipped power.py
# already contains it; running this again would fail or duplicate code. Kept only as part of the review record.
s = open("power.py").read()
a = s.index('out["random"] = run'); b = s.index("for k, r in out.items():")
new = '''out["random"] = run("random", [0, .2, .3, .35, .4, .45, .5, .55, .6, .7], NS)
out["random_true"] = run("random", [.3, .4, .45, .5, .55, .6], NS, labels="true")
out["pc1"] = run("pc1", [0, .4, .6, .7, .8, .9, 1.0, 1.2], NS)
out["random_half"] = run("random", [1.0, 1.2, 1.3, 1.4, 1.6, 1.8], NS, half=True)
out["vessel"] = run("vessel", [.04, .08, .1, .12, .14, .16, .2, .25], NS)
out["scale"] = run("scale", [-1.0, -0.9, -0.75, -0.5, 1.0, 3.0], NS)
for dp, d in D.items():
    print(dp, "median |S_vessel| / |S_niche| =", np.median(np.linalg.norm(d["Sv"], axis=1) / np.linalg.norm(d["Sn"], axis=1)), "; |cos(PC1, mean vessel-far dir)| =", float(abs(d["pc1"] @ unit((d["uv"] - d["uf"]).mean(0)))))
'''
open("power.py", "w").write(s[:a] + new + s[b:])
