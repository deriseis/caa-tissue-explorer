// Figure family for the study page: P1 (study pipeline) and R1, R2, R2b, R3, R4 (results). No framework.
// Each fragment is one <figure class="r-fg" data-fig="p1|r1|r2|r2b|r3|r4">; it is drawn when it comes near the
// viewport. Charts render at their real pixel width, so text keeps its true size on phones; heights are reserved in
// fig-r.css so nothing shifts. One axis style: hairline axis + 5 px ticks, 11 px mono labels 19 px below, title 40 px.
// Data: data/figures/result.json (R1, R2, R2b), data/explainers/explainers.json (R4), both resolved from this script.
// R3 is static HTML. Numbers come from the study's saved outputs (see data/figures/r-README.md).
(() => {
  const SRC = (document.currentScript && document.currentScript.src) || location.href;
  const url = p => new URL(p, SRC).href;
  const NS = "http://www.w3.org/2000/svg";
  const TICK = 5, LAB = 19, TITLE = 40;
  const plain = h => h.replace(/<br\s*\/?>/g, ", ").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
  const el = (tag, attrs = {}, parent, text) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) n.setAttribute(k, attrs[k]);
    if (text !== undefined) n.textContent = text;
    if (parent) parent.appendChild(n);
    return n;
  };
  const q = (root, k) => root.querySelector(`[data-r="${k}"]`);
  // hit box sized to what a label group really draws (+5 px), kept inside the chart (0..W); goes under the text
  const fitHit = (g, W) => {
    const b = g.getBBox(), x0 = Math.max(0, b.x - 5), x1 = Math.min(W, b.x + b.width + 5);
    g.insertBefore(el("rect", { class: "hit", x: x0, y: b.y - 3, width: Math.max(0, x1 - x0), height: b.height + 6, rx: 4 }), g.firstChild);
  };
  const getJSON = u => window.__get ? window.__get(u) : fetch(u).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });   // shared cache (head script)

  // re-draw on width change; draw(svg, width) returns the height it used
  const mount = (host, draw) => {
    let w0 = 0;
    const run = () => {
      const w = Math.round(host.clientWidth);
      if (!w || w === w0) return;
      w0 = w;
      host.querySelectorAll("svg.r-svg").forEach(s => s.remove());
      const svg = el("svg", { class: "r-svg", width: w, role: "group", "aria-label": host.dataset.label || "" });
      host.prepend(svg);
      const h = draw(svg, w);
      svg.setAttribute("height", h);
      svg.setAttribute("viewBox", `0 0 ${w} ${h}`);
      svg.querySelectorAll("[data-tip][tabindex]").forEach(g => {
        g.setAttribute("role", "img"); g.setAttribute("aria-label", plain(g.dataset.tip));
        // touch: every focusable mark's hit box is at least 40 x 40 px, grown about its centre and kept inside the chart
        const r = g.querySelector(":scope > rect.hit"); if (!r) return;
        const grow = (a, len, max) => { const v = +r.getAttribute(len); if (v >= 40) return; const c = +r.getAttribute(a) + v / 2, n = Math.min(40, max);
          r.setAttribute(a, Math.min(Math.max(0, c - n / 2), max - n)); r.setAttribute(len, n); };
        grow("x", "width", w); grow("y", "height", h);
      });
    };
    new ResizeObserver(run).observe(host);
    run();
  };
  // one readout per chart; marks carry data-tip (HTML) and, where useful, tabindex for keyboard
  const tips = host => {
    const tip = document.createElement("div");
    tip.className = "r-tip"; tip.setAttribute("aria-hidden", "true");
    host.appendChild(tip);
    const show = (t, e) => {
      const m = t.closest && t.closest("[data-tip]"); if (!m) return;
      tip.innerHTML = m.dataset.tip;
      const hb = host.getBoundingClientRect(), mb = m.getBoundingClientRect();
      tip.classList.add("r-on");
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let x = (e && e.clientX ? e.clientX : mb.left + mb.width / 2) - hb.left - tw / 2;
      x = Math.max(0, Math.min(hb.width - tw, x));
      let y = mb.top - hb.top - th - 10;
      if (y < 0) y = mb.bottom - hb.top + 10;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    };
    const hide = () => tip.classList.remove("r-on");
    host.addEventListener("pointerover", e => show(e.target, e));
    host.addEventListener("pointerout", e => { if (!e.relatedTarget || !e.relatedTarget.closest || !e.relatedTarget.closest("[data-tip]")) hide(); });
    host.addEventListener("focusin", e => show(e.target));
    host.addEventListener("focusout", hide);
    host.addEventListener("pointerdown", e => { if (e.target.closest && e.target.closest("[data-tip]")) show(e.target, e); else hide(); });
    return tip;
  };

  // ---- the family's axis pieces
  const axisX = (svg, { x, y, x0, x1, ticks, title, ends = true }) => {
    el("line", { class: "ax", x1: x0, x2: x1, y1: y, y2: y }, svg);
    const last = ticks.length - 1;
    ticks.forEach(([v, s], i) => {
      el("line", { class: "ax", x1: x(v), x2: x(v), y1: y, y2: y + TICK }, svg);
      if (s !== "" && s != null) el("text", { x: x(v), y: y + LAB, "text-anchor": ends && i === 0 && Math.abs(x(v) - x0) < 2 ? "start" : ends && i === last && Math.abs(x(v) - x1) < 2 ? "end" : "middle", class: "t-num" }, svg, s);
    });
    if (title) el("text", { x: x0, y: y + TITLE }, svg, title);
  };
  const gridY = (svg, { y, x0, x1, ticks, title }) => {
    ticks.forEach(([v, s], i) => {
      el("line", { class: i ? "grid" : "ax", x1: x0, x2: x1, y1: y(v), y2: y(v) }, svg);
      el("text", { x: x0 - 8, y: y(v) + 4, "text-anchor": "end", class: "t-num" }, svg, s);
    });
    if (title) el("text", { x: 0, y: y(ticks[ticks.length - 1][0]) - 18 }, svg, title);
  };
  const gridX = (svg, { x, y0, y1, ticks }) => ticks.forEach(([v]) => el("line", { class: "grid", x1: x(v), x2: x(v), y1: y0, y2: y1 }, svg));
  // a donor dot: CAA filled orange, control a teal ring (shape carries the group as well as colour)
  const dot = (g, cx, cy, r, group) => group === "CAA"
    ? el("circle", { cx, cy, r, fill: "var(--caa)", stroke: "var(--bg)", "stroke-width": 1.5 }, g)
    : el("circle", { cx, cy, r: r - 0.6, fill: "var(--bg)", stroke: "var(--ctrl)", "stroke-width": 1.6 }, g);
  // dodge: points with .a (position along the value axis); returns each point's offset .o across it
  const dodge = (pts, step, maxOff) => {
    const cand = [0]; for (let k = 1; k * step * 0.6 <= maxOff; k++) cand.push(-k * step * 0.6, k * step * 0.6);
    const placed = [];
    for (const p of [...pts].sort((a, b) => a.a - b.a)) {
      let off = 0, best = -1;
      for (const c of cand) {
        const dmin = Math.min(99, ...placed.map(o => Math.hypot(o.a - p.a, o.o - c)));
        if (dmin >= step) { off = c; break; }
        if (dmin > best) { best = dmin; off = c; }
      }
      p.o = off; placed.push(p);
    }
    return pts;
  };
  const int = v => Math.round(v).toLocaleString("en-US");
  const median = a => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const ax = v => [v, v === 0 ? "0" : String(v)];
  let RES = null;
  const result = () => RES || (RES = getJSON(url("../data/figures/result.json")));

  // ---------------------------------------------------------------- R1 · the shuffle test
  const r1hist = (host, D) => {
    const P = D.primary, H = D.null_hist, E = H.edges, C = H.counts;
    const NGE = H.n_ge_obs, iObs = H.obs_bin;   // p = (NGE + 1) / (perms + 1); iObs = bin holding the real gap
    tips(host);
    mount(host, (svg, W) => {
      const narrow = W < 560;
      const m = { l: 40, r: 8, t: 92 };
      const ph = Math.round(Math.max(190, Math.min(300, W * 0.3))), H2 = m.t + ph + TITLE + 8;
      const xmax = E[E.length - 1], ymax = 720;
      const x = v => m.l + (v / xmax) * (W - m.l - m.r), y = v => m.t + ph - (v / ymax) * ph;
      gridY(svg, { y, x0: m.l, x1: W - m.r, ticks: [0, 200, 400, 600].map(ax), title: "shuffles" });
      const bw = x(E[1]) - x(E[0]), g = el("g", {}, svg);
      C.forEach((c, i) => {
        const x0 = x(E[i]) + 0.5, x1 = x(E[i + 1]) - 0.5, top = y(c);
        const tip = `<b>${int(c)}</b> shuffles<br><i>gap ${E[i].toFixed(4)} to ${E[i + 1].toFixed(4)}</i>${i === iObs ? `<br><i>${H.obs_bin_ge} of them at or above the real gap</i>` : ""}`;
        const b = el("g", { "data-tip": tip }, g);
        el("rect", { class: "hit", x: x(E[i]), y: m.t, width: bw, height: ph }, b);
        if (!c) return;
        if (i === iObs) {
          const xs = x0 + (x1 - x0) * (1 - H.obs_bin_ge / H.obs_bin_n);   // split by count: light part = shuffles >= real gap
          el("rect", { x: x0, y: top, width: Math.max(0, xs - x0), height: y(0) - top, fill: "var(--r-pile)" }, b);
          el("rect", { x: xs, y: top, width: Math.max(0, x1 - xs), height: y(0) - top, fill: "var(--r-tail)" }, b);
        } else el("rect", { x: x0, y: top, width: Math.max(0.5, x1 - x0), height: y(0) - top, fill: i > iObs ? "var(--r-tail)" : "var(--r-pile)", rx: Math.min(1.5, (x1 - x0) / 2) }, b);
      });
      axisX(svg, { x, y: y(0), x0: m.l, x1: W - m.r, ticks: [0, 0.005, 0.01, 0.015, 0.02, 0.025].map(t => [t, narrow && t * 1000 % 10 ? "" : t ? t.toFixed(3) : "0"]),
        title: narrow ? "gap between CAA and control →" : "gap between CAA and control average fingerprints (squared distance, upper + deep) →" });
      const xm = x(P.null_median), xr = x(P.stat), rowA = 14;
      el("line", { class: "ref", x1: xm, x2: xm, y1: y(0), y2: rowA + 8 }, svg);
      // narrow: name and value on two lines, so the labels either side of the two lines stay inside the chart at 320 px
      const lab = (g, x, anchor, cls, name, v) => {
        if (narrow) { el("text", { x, y: rowA + 2, "text-anchor": anchor, class: cls }, g, name); el("text", { x, y: rowA + 17, "text-anchor": anchor, class: cls }, g, v); }
        else el("text", { x, y: rowA + 2, "text-anchor": anchor, class: cls }, g, `${name} ${v}`);
        fitHit(g, W);
      };
      const mg = el("g", { "data-tip": `Middle of the 9,999 shuffles<br><b>${P.null_median.toFixed(4)}</b>`, tabindex: 0 }, svg);
      lab(mg, xm + 7, "start", undefined, "shuffled median", P.null_median.toFixed(4));
      el("line", { x1: xr, x2: xr, y1: y(0), y2: rowA - 8, stroke: "var(--head)", "stroke-width": 2 }, svg);
      el("circle", { cx: xr, cy: y(0), r: 4, fill: "var(--head)", stroke: "var(--bg)", "stroke-width": 2 }, svg);
      const rg = el("g", { "data-tip": `Real gap, CAA vs control<br><b>${P.stat.toFixed(4)}</b><br><i>${P.n_caa} CAA donors, ${P.n_control} controls</i>`, tabindex: 0 }, svg);
      lab(rg, xr - 7, "end", "t-h", "real gap", P.stat.toFixed(4));
      const yb = rowA + 62, xe = W - m.r;
      el("path", { d: `M${xr},${yb + 6}V${yb}H${xe}V${yb + 6}`, fill: "none", stroke: "var(--r-tail)", "stroke-width": 1 }, svg);
      const tg = el("g", { "data-tip": `<b>${int(NGE)}</b> of ${int(P.perms)} shuffles ≥ the real gap<br><i>p = (${int(NGE)} + 1) / (${int(P.perms)} + 1) = ${P.p.toFixed(4)}</i>`, tabindex: 0 }, svg);
      el("text", { x: xe, y: yb - 26, "text-anchor": "end", class: "t-sh" }, tg, `${int(NGE)} of ${int(P.perms)} shuffles`);
      el("text", { x: xe, y: yb - 9, "text-anchor": "end", class: "t-sm" }, tg, `${narrow ? "" : "gave a gap "}at least this big: p = ${P.p.toFixed(2)}`);
      fitHit(tg, W);
      return H2;
    });
  };

  // ---------------------------------------------------------------- R1 · every re-run
  const r1gates = (host, D) => {
    const G = D.gates, rows = [
      ["", "The main test", G.p, 1],
      ["Adjusted for", "Alzheimer's stage (ADNC)", G.p_FL_ADNC], ["", "APOE4", G.p_FL_APOE4], ["", "Data quality (retention)", G.p_FL_retention], ["", "Molecules per square", G.p_FL_log_molecules_per_tile],
      ["Shuffled within", "Alzheimer's-stage groups", G.p_strat_ADNC], ["", "APOE4 groups", G.p_strat_APOE4],
      ["Other", "Vessels found without cell labels", G.p_label_free], ["", "41 follow-ups (lowest p)", G.p_FWER_secondary, 2]
    ];
    // narrow widths: one compact row per test, short labels (the expert note spells each one out)
    const short = ["Main test", "Adj. for ADNC", "Adj. for APOE4", "Adj. for quality", "Adj. for molecules", "Within ADNC", "Within APOE4", "No cell labels", "Lowest of 41"];
    tips(host);
    mount(host, (svg, W) => {
      const narrow = W < 620;
      const lw = narrow ? Math.min(150, Math.round(W * 0.42)) : 290, vw = narrow ? 34 : 44, top = 34, rh = narrow ? 40 : 30;   // phones: 40 px rows = touch targets
      const x0 = lw, x1 = W - vw, x = p => x0 + p * (x1 - x0);
      const yEnd = top + rows.length * rh + 4, Hh = yEnd + TITLE + 8;
      el("rect", { x: x(0), y: top - 6, width: x(0.05) - x(0), height: yEnd - top + 6, fill: "var(--r-zone)" }, svg);
      el("line", { class: "ref", x1: x(0.05), x2: x(0.05), y1: top - 10, y2: yEnd }, svg);
      gridX(svg, { x, y0: top - 6, y1: yEnd, ticks: [[0.5], [1]] });
      if (narrow) el("text", { x: W, y: top - 16, "text-anchor": "end" }, svg, "p below 0.05 = a difference");
      else el("text", { x: x(0.05) + 6, y: top - 16 }, svg, "0.05: below this would count as a difference");
      axisX(svg, { x, y: yEnd, x0, x1, ticks: [[0, "0"], [0.05, ""], [0.5, "0.5"], [1, "1"]], title: "p value" });
      rows.forEach(([grp, lab, p, kind], i) => {
        const yy = top + i * rh + rh / 2;
        const gname = rows.slice(0, i + 1).reverse().find(r => r[0]);
        const g = el("g", { "data-tip": `${kind === 1 ? "The main test" : kind === 2 ? "Lowest family-wise corrected p of the 41 follow-up tests" : (gname ? gname[0] + " " : "") + lab.toLowerCase()}<br><b>p = ${p.toFixed(4)}</b>`, tabindex: 0 }, svg);
        el("rect", { class: "hit", x: 0, y: yy - rh / 2, width: W, height: rh, rx: 4 }, g);
        if (i) el("line", { class: "grid", x1: 0, x2: W, y1: yy - rh / 2, y2: yy - rh / 2, opacity: grp ? 1 : 0.5 }, g);
        if (narrow) el("text", { x: 0, y: yy + 4, class: kind === 1 ? "t-sh" : "t-sm" }, g, short[i]);
        else {
          if (grp) el("text", { x: 0, y: yy + 4 }, g, grp.toLowerCase());
          el("text", { x: 118, y: yy + 4, class: kind === 1 ? "t-sh" : "t-sm" }, g, lab);
        }
        el("circle", { cx: x(p), cy: yy, r: kind === 1 ? 6 : 4.5, fill: kind === 1 ? "var(--head)" : kind === 2 ? "none" : "var(--text-2)", stroke: kind === 2 ? "var(--text-2)" : "var(--bg)", "stroke-width": 2 }, g);
        el("text", { x: W, y: yy + 4, "text-anchor": "end", class: (kind === 1 ? "t-h" : "t-b") + " t-num" }, g, p.toFixed(2));
      });
      return Hh;
    });
  };

  // ---------------------------------------------------------------- R2 · distance fall-off
  const r2 = (host, D) => {
    const rows = D.donor_depth;
    const bands = [
      { k: 0, lab: "0–16 µm", sub: "the vessel", floor: rows.map(r => r.vessel_floor) },
      { k: 1, lab: "16–32 µm", sub: "inner ring", floor: rows.map(r => r.niche_floor) },
      { k: 2, lab: "32–64 µm", sub: "outer ring", floor: rows.map(r => r.niche_floor) }
    ];
    bands.forEach(b => { b.med = median(rows.map(r => r.d[b.k])); const f = [...b.floor].sort((a, c) => a - c); b.fq = [f[Math.floor(f.length * 0.25)], median(f), f[Math.floor(f.length * 0.75)]]; });
    const vAbove = rows.filter(r => r.vessel_far > r.vessel_floor).length, nAbove = rows.filter(r => r.niche_far > r.niche_floor).length;
    tips(host);
    mount(host, (svg, W) => {
      const narrow = W < 560;
      const m = { l: 46, r: narrow ? 8 : 24, t: 34, b: narrow ? 122 : 96 };
      const ph = Math.round(Math.max(330, Math.min(460, W * 0.36))), H = m.t + ph + m.b;
      const lo = Math.log10(0.001), hi = Math.log10(1), y = v => m.t + ph - (Math.log10(v) - lo) / (hi - lo) * ph;
      const cw = (W - m.l - m.r) / 3, cx = i => m.l + cw * (i + 0.5);
      gridY(svg, { y, x0: m.l, x1: W - m.r, ticks: [[0.001, "0.001"], [0.01, "0.01"], [0.1, "0.1"], [1, "1"]], title: narrow ? "difference from far tissue (log)" : "difference from far tissue (cosine distance, log scale) ↑" });
      const floorBox = (x0, x1, fq) => {
        el("rect", { x: x0, y: y(fq[2]), width: x1 - x0, height: y(fq[0]) - y(fq[2]), fill: "var(--r-floor)", rx: 3 }, svg);
        el("line", { x1: x0, x2: x1, y1: y(fq[1]), y2: y(fq[1]), stroke: "rgba(255,255,255,0.3)", "stroke-width": 1 }, svg);
      };
      floorBox(cx(0) - cw / 2 + 6, cx(0) + cw / 2 - 6, bands[0].fq);
      floorBox(cx(1) - cw / 2 + 6, cx(2) + cw / 2 - 6, bands[1].fq);
      el("text", { x: cx(0) - cw / 2 + 10, y: y(bands[0].fq[0]) + 15 }, svg, "random spots");
      ["random spots,", "whole ring", "(16–64 µm)"].forEach((t, k) => el("text", { x: cx(1) - cw / 2 + 10, y: y(bands[1].fq[0]) + 14 + k * 13 }, svg, t));
      el("polyline", { points: bands.map((b, i) => `${cx(i)},${y(b.med)}`).join(" "), fill: "none", stroke: "rgba(255,255,255,0.22)", "stroke-width": 1 }, svg);
      const r = narrow ? 3.6 : 4.2, go = Math.min(cw * 0.22, 58), mw = Math.min(cw * 0.4, 118);
      bands.forEach((b, i) => {
        for (const [gi, grp] of [[0, "CAA"], [1, "control"]]) {
          const pts = dodge(rows.filter(o => o.group === grp).map(o => ({ o2: o, v: o.d[b.k], a: y(o.d[b.k]) })), r * 2 + 1, Math.min(cw * 0.2, 48) - r);
          const base = cx(i) + (gi ? 1 : -1) * go;
          for (const p of pts) {
            const o = p.o2, fl = i ? o.niche_floor : o.vessel_floor;
            const g = el("g", { "data-tip": `<b>${o.donor}</b> · ${o.depth} cortex<br><i>${grp === "CAA" ? "CAA, " + o.caa_score.toLowerCase() : "control"}</i><br>${b.lab}: <b>${p.v.toFixed(4)}</b><br><i>random spots${i ? " (16–64)" : ""}: ${fl.toFixed(4)}</i>` }, svg);
            el("circle", { class: "hit", cx: base + p.o, cy: p.a, r: Math.max(8, r + 4) }, g);
            dot(g, base + p.o, p.a, r, grp);
          }
        }
        const x0 = cx(i) - mw, x1 = cx(i) + mw;
        const mg = el("g", { "data-tip": `${b.lab}, all ${rows.length} rows<br>median <b>${b.med.toFixed(4)}</b>`, tabindex: 0 }, svg);
        el("rect", { class: "hit", x: x0, y: y(b.med) - 6, width: x1 - x0, height: 12 }, mg);
        el("line", { x1: x0, x2: x1, y1: y(b.med), y2: y(b.med), stroke: "var(--head)", "stroke-width": 2, "stroke-linecap": "round" }, mg);
        const mtxt = b.med < 0.1 ? b.med.toFixed(4) : b.med.toFixed(3);
        if (!narrow) el("text", { x: x1 + 4, y: y(b.med) - 6, class: "t-h t-num" }, mg, mtxt);
        else el("text", { x: cx(i), y: y(0.001) + 54, "text-anchor": "middle", class: "t-h t-num" }, svg, "median " + mtxt);
        el("text", { x: cx(i), y: y(0.001) + LAB + 3, "text-anchor": "middle", class: "t-b" }, svg, b.lab);
        el("text", { x: cx(i), y: y(0.001) + 38, "text-anchor": "middle" }, svg, b.sub);
        el("text", { x: cx(i) - go, y: y(0.001) - 8, "text-anchor": "middle" }, svg, "CAA");
        el("text", { x: cx(i) + go, y: y(0.001) - 8, "text-anchor": "middle" }, svg, narrow ? "ctrl" : "control");
      });
      const yb = y(0.001) + (narrow ? 70 : 54), bx0 = cx(1) - cw / 2 + 6, bx1 = cx(2) + cw / 2 - 6;
      el("path", { d: `M${bx0},${yb}v6H${bx1}v-6`, fill: "none", stroke: "var(--b1)", "stroke-width": 1.5 }, svg);
      el("text", { x: (bx0 + bx1) / 2, y: yb + 22, "text-anchor": "middle", class: "t-sh" }, svg, narrow ? "the ring: what was tested" : "the ring, 16–64 µm: what the test compared");
      el("text", { x: (bx0 + bx1) / 2, y: yb + 38, "text-anchor": "middle", class: "t-sm" }, svg, narrow ? `${nAbove} of ${rows.length} beat random spots` : `beat random spots in ${nAbove} of ${rows.length} rows`);
      el("path", { d: `M${cx(0) - cw / 2 + 6},${yb}v6H${cx(0) + cw / 2 - 6}v-6`, fill: "none", stroke: "var(--b0)", "stroke-width": 1.5 }, svg);
      el("text", { x: cx(0), y: yb + 22, "text-anchor": "middle", class: "t-sh" }, svg, narrow ? `${vAbove} of ${rows.length}` : `beat random spots in ${vAbove} of ${rows.length}`);
      if (narrow) el("text", { x: cx(0), y: yb + 38, "text-anchor": "middle", class: "t-sm" }, svg, "beat random spots");
      return H;
    });
  };

  // ---------------------------------------------------------------- R2b · signal above random spots
  const r2b = (host, D) => {
    const rows = D.donor_depth.map(r => ({ ...r, v: r.vessel_far / r.vessel_floor, n: r.niche_far / r.niche_floor }));
    const strips = [{ k: "v", lab: "Vessel band, 0–16 µm", short: "Vessel band" }, { k: "n", lab: "Ring, 16–64 µm (tested)", short: "Ring (tested)" }];
    strips.forEach(s => { const v = rows.map(r => r[s.k]); s.med = median(v); s.above = v.filter(a => a > 1).length; s.min = Math.min(...v); s.max = Math.max(...v); });
    const fx = v => v >= 10 ? Math.round(v) + "×" : v >= 2 ? v.toFixed(1) + "×" : v.toFixed(2) + "×";
    tips(host);
    mount(host, (svg, W) => {
      const narrow = W < 600, lw = narrow ? 0 : 250, m = { l: lw, r: 10, t: 30 };
      const lo = Math.log(0.2), hi = Math.log(50), x = v => m.l + (Math.log(v) - lo) / (hi - lo) * (W - m.l - m.r);
      const r = narrow ? 3.8 : 4.4, rowH = narrow ? 36 : 40, stripH = rowH * 2 + (narrow ? 40 : 26);
      const top = m.t + 8, yA = top + stripH * 2 - 14, H = yA + TITLE + 8;
      const ticks = [0.25, 0.5, 1, 2, 5, 10, 20, 40].filter(t => !(narrow && (t === 0.5 || t === 2 || t === 20)));
      el("rect", { x: x(0.2), y: top - 8, width: x(1) - x(0.2), height: yA - top + 8, fill: "var(--r-zone)" }, svg);
      gridX(svg, { x, y0: top - 8, y1: yA, ticks: ticks.filter(t => t !== 1).map(t => [t]) });
      el("line", { class: "ref", x1: x(1), x2: x(1), y1: top - 8, y2: yA }, svg);
      axisX(svg, { x, y: yA, x0: m.l, x1: W - m.r, ticks: ticks.map(t => [t, t + "×"]), ends: false, title: "times the random-spot level (log scale)" });
      el("text", { x: x(1) - 6, y: m.t - 10, "text-anchor": "end" }, svg, narrow ? "← like random" : "← no better than random spots");
      el("text", { x: x(1) + 6, y: m.t - 10 }, svg, narrow ? "more vessel-like →" : "stands out from random spots →");
      strips.forEach((s, si) => {
        const y0 = top + si * stripH + (narrow ? 26 : 0);
        if (si) el("line", { class: "grid", x1: 0, x2: W, y1: y0 - (narrow ? 34 : 12), y2: y0 - (narrow ? 34 : 12) }, svg);
        if (narrow) {
          el("text", { x: 0, y: y0 - 14, class: si ? "t-sh" : "t-sm" }, svg, s.short);
          el("text", { x: W - m.r, y: y0 - 14, "text-anchor": "end", class: "t-b" }, svg, `${s.above} of ${rows.length} above · median ${fx(s.med)}`);
        } else {
          el("text", { x: 0, y: y0 + rowH - 6, class: si ? "t-sh" : "t-sm" }, svg, s.lab);
          el("text", { x: 0, y: y0 + rowH + 12, class: "t-b" }, svg, `${s.above} of ${rows.length} above random`);
        }
        [["CAA", 0], ["control", 1]].forEach(([grp, gi]) => {
          const cy = y0 + gi * rowH + rowH / 2;
          if (!narrow) el("text", { x: lw - 14, y: cy + 4, "text-anchor": "end" }, svg, grp);
          const pts = dodge(rows.filter(o => o.group === grp).map(o => ({ o2: o, a: x(o[s.k]) })), 2 * r + 1, (2 * r + 1) * 1.8);
          for (const p of pts) {
            const o = p.o2;
            const g = el("g", { "data-tip": `<b>${o.donor}</b> · ${o.depth} cortex<br><i>${grp === "CAA" ? "CAA, " + o.caa_score.toLowerCase() : "control"}</i><br>${s.short}: <b>${fx(o[s.k])}</b> random spots` }, svg);
            el("circle", { class: "hit", cx: p.a, cy: cy + p.o, r: r + 4 }, g);
            dot(g, p.a, cy + p.o, r, grp);
          }
        });
        const mx = x(s.med), mg = el("g", { "data-tip": `${s.lab}<br>median <b>${fx(s.med)}</b> · range ${fx(s.min)} to ${fx(s.max)}`, tabindex: 0 }, svg);
        el("rect", { class: "hit", x: mx - 8, y: y0 - 4, width: 16, height: rowH * 2 + 8 }, mg);
        el("line", { x1: mx, x2: mx, y1: y0 - 2, y2: y0 + rowH * 2 + 2, stroke: "var(--head)", "stroke-width": 2, "stroke-linecap": "round" }, mg);
        if (!narrow) el("text", { x: mx + 6, y: y0 + rowH * 2 + 14, class: "t-h t-num" }, mg, `median ${fx(s.med)}`);
      });
      return H;
    });
  };

  // ---------------------------------------------------------------- R4 · the rings to scale
  // Region of the explorer's data (donor H20.33.001, upper square 1): molecules, their Laminar colour, and the
  // distance of each to the nearest of the section's SEA-AD vessel cells (bands 0-16, 16-64, >= 64 µm).
  let REG = null;
  const region = () => REG || (REG = getJSON(url("../data/explainers/explainers.json")).then(D => {
    const dec = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
    const g = D.region, [rx, ry, rs] = g.win;
    const X = Float32Array.from(dec(g.x, Uint16Array), v => v / 64), Y = Float32Array.from(dec(g.y, Uint16Array), v => v / 64), RGB = dec(g.rgb, Uint8Array);
    const vessels = D.bands.vessels.map(([x, y]) => ({ x: x - rx, y: y - ry }));
    const n = g.n, Dst = new Float32Array(n), BAND = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let best = Infinity;
      for (const v of vessels) { const d = (X[i] - v.x) ** 2 + (Y[i] - v.y) ** 2; if (d < best) best = d; }
      Dst[i] = Math.sqrt(best); BAND[i] = Dst[i] < 16 ? 0 : Dst[i] < 64 ? 1 : 2;
    }
    return { rs, mol: { n, X, Y, RGB, D: Dst, BAND }, vessels, home: { x: D.discs.x - rx, y: D.discs.y - ry } };
  }));
  const FAR = "#6c7896";   // = --r-far
  const r4map = (root, A) => {
    const { rs, mol, vessels, home } = A, n = mol.n, BC = ["#ff8fc4", "#8fd8ff", FAR];
    const map = q(root, "map"), cv = map.querySelector("canvas"), ov = map.querySelector("svg");
    let mode = "band";
    const draw = () => {
      const px = map.clientWidth, dpr = Math.min(2, devicePixelRatio || 1), s = px / rs;
      if (!px) return;
      cv.width = Math.round(px * dpr); cv.height = Math.round(px * dpr);
      const c = cv.getContext("2d"); c.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
      c.fillStyle = "#050608"; c.fillRect(0, 0, rs, rs);
      const rr = Math.max(0.55, 1.1 / s);
      c.globalAlpha = 0.9;
      for (const b of [2, 1, 0]) for (let i = 0; i < n; i++) {   // far first so the thin bands stay visible
        if (mol.BAND[i] !== b) continue;
        c.fillStyle = mode === "band" ? BC[b] : `rgb(${mol.RGB[3 * i]},${mol.RGB[3 * i + 1]},${mol.RGB[3 * i + 2]})`;
        c.fillRect(mol.X[i] - rr / 2, mol.Y[i] - rr / 2, rr, rr);
      }
      c.globalAlpha = 1;
      ov.setAttribute("viewBox", `0 0 ${px} ${px}`); ov.textContent = "";
      const X = v => v * s;
      const defs = el("defs", {}, ov), cp = el("clipPath", { id: "r4-clip" }, defs); el("rect", { width: px, height: px }, cp);
      const g = el("g", { "clip-path": "url(#r4-clip)" }, ov);
      for (const v of vessels) if (v.x > -2 && v.x < rs + 2 && v.y > -2 && v.y < rs + 2)
        el("circle", { cx: X(v.x), cy: X(v.y), r: 3.2, fill: "none", stroke: "rgba(255,255,255,0.85)", "stroke-width": 1.2 }, g);
      for (const r of [16, 64]) el("circle", { cx: X(home.x), cy: X(home.y), r: X(r), fill: "none", stroke: "#fff", "stroke-width": 1.5, opacity: 0.95 }, g);
      el("circle", { cx: X(home.x), cy: X(home.y), r: 4.5, fill: "#fff", stroke: "#050608", "stroke-width": 1.5 }, g);
      const a = Math.PI * 0.27;
      for (const r of [16, 64]) {
        const lx = X(home.x + Math.cos(a) * r), ly = X(home.y + Math.sin(a) * r), o = r === 64 ? 16 : 9;
        el("line", { x1: lx, y1: ly, x2: lx + o, y2: ly + o, stroke: "#fff", "stroke-width": 1 }, ov);
        el("text", { x: lx + o + 3, y: ly + o + 8 }, ov, `${r} µm`);
      }
      const nm = px < 420;
      el("text", { x: X(home.x) + 9, y: X(home.y) - 8 }, ov, nm ? "vessel cell" : "one vessel cell (endothelial)");
      const sb = X(20), y0 = px - 18, x0 = 14;
      el("rect", { x: x0 - 8, y: y0 - 40, width: Math.max(sb, X(15) + X(10) + 14) + 16 + (nm ? 0 : 92), height: 52, rx: 4, fill: "rgba(5,6,8,0.78)" }, ov);
      el("line", { x1: x0, x2: x0 + sb, y1: y0, y2: y0, stroke: "#fff", "stroke-width": 2 }, ov);
      el("text", { x: x0 + sb + 8, y: y0 + 4 }, ov, "20 µm");
      const cy = y0 - 22;
      el("circle", { cx: x0 + X(5), cy, r: X(5), fill: "none", stroke: "#fff", "stroke-width": 1, "stroke-dasharray": "2 2" }, ov);
      el("circle", { cx: x0 + X(10) + 6 + X(7.5), cy, r: X(7.5), fill: "none", stroke: "#fff", "stroke-width": 1, "stroke-dasharray": "2 2" }, ov);
      if (!nm) el("text", { x: x0 + X(25) + 16, y: cy + 4, class: "r-dim" }, ov, "cells, 10 and 15 µm");
    };
    let w0 = 0;
    new ResizeObserver(() => { if (map.clientWidth !== w0) { w0 = map.clientWidth; draw(); } }).observe(map);
    const btns = [...root.querySelectorAll(".rg-tg button")];
    btns.forEach(b => b.addEventListener("click", () => { mode = b.dataset.m; btns.forEach(o => o.setAttribute("aria-pressed", o === b)); draw(); }));
    // point or tap: nearest molecule's distance (bucket grid, 4 µm)
    const G = 4, gw = Math.ceil(rs / G), grid = Array.from({ length: gw * gw }, () => []);
    for (let i = 0; i < n; i++) { const gx = Math.min(gw - 1, mol.X[i] / G | 0), gy = Math.min(gw - 1, mol.Y[i] / G | 0); if (gx >= 0 && gy >= 0) grid[gy * gw + gx].push(i); }
    const tip = document.createElement("div"); tip.className = "r-tip"; tip.setAttribute("aria-hidden", "true"); map.appendChild(tip);
    const point = e => {
      const b = map.getBoundingClientRect(), s = b.width / rs, ux = (e.clientX - b.left) / s, uy = (e.clientY - b.top) / s;
      let best = -1, bd = 36; const gx = ux / G | 0, gy = uy / G | 0;
      for (let yy = gy - 1; yy <= gy + 1; yy++) for (let xx = gx - 1; xx <= gx + 1; xx++) {
        if (xx < 0 || yy < 0 || xx >= gw || yy >= gw) continue;
        for (const i of grid[yy * gw + xx]) { const d = (mol.X[i] - ux) ** 2 + (mol.Y[i] - uy) ** 2; if (d < bd) { bd = d; best = i; } }
      }
      if (best < 0) { tip.classList.remove("r-on"); return; }
      tip.innerHTML = `<b>${mol.D[best].toFixed(1)} µm</b> from the nearest vessel cell<br><i>${["vessel band", "ring", "far tissue"][mol.BAND[best]]}</i>`;
      tip.classList.add("r-on");
      const tw = tip.offsetWidth; let x = e.clientX - b.left - tw / 2; x = Math.max(4, Math.min(b.width - tw - 4, x));
      let y = e.clientY - b.top - tip.offsetHeight - 14; if (y < 4) y = e.clientY - b.top + 18;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    };
    map.addEventListener("pointermove", point);
    map.addEventListener("pointerdown", point);
    map.addEventListener("pointerleave", () => tip.classList.remove("r-on"));
  };
  const r4ruler = host => mount(host, (svg, W) => {
    const narrow = W < 420, xm = 128, cell = 12.5, m = { l: (cell / 2) / (xm + cell / 2) * (W - 16) + 2, r: 14 };
    const x = v => m.l + v / xm * (W - m.l - m.r);
    const rC = x(cell / 2) - x(0), yC = 30 + rC, yB = yC + rC + 16, yA = yB + 12;
    const cpd = el("defs", {}, svg), cpp = el("clipPath", { id: "r4-rclip" }, cpd); el("rect", { x: 0, y: 0, width: W, height: yA }, cpp);
    const cg = el("g", { "clip-path": "url(#r4-rclip)" }, svg);
    el("text", { x: 0, y: 14, class: "t-b" }, svg, narrow ? "vessel" : "vessel cell");
    el("text", { x: x(40), y: 14, "text-anchor": "middle", class: "t-h" }, svg, narrow ? "ring (tested)" : "the ring (tested)");
    el("text", { x: x(96), y: 14, "text-anchor": "middle", class: "t-b" }, svg, "far tissue");
    for (let k = 0; k * cell <= xm; k++)
      el("circle", { cx: x(k * cell), cy: yC, r: rC - 1, fill: k === 0 ? "rgba(255,143,196,0.18)" : "none", stroke: k === 0 ? "var(--b0)" : k * cell >= 16 && k * cell < 64 ? "rgba(143,216,255,0.7)" : "rgba(255,255,255,0.3)", "stroke-width": 1.2 }, cg);
    el("rect", { x: x(0), y: yB, width: x(16) - x(0) - 1, height: 8, rx: 2, fill: "var(--b0)" }, svg);
    el("rect", { x: x(16) + 1, y: yB, width: x(64) - x(16) - 2, height: 8, rx: 2, fill: "var(--b1)" }, svg);
    el("rect", { x: x(64) + 1, y: yB, width: x(xm) - x(64) - 1, height: 8, rx: 2, fill: "var(--r-far)" }, svg);
    axisX(svg, { x, y: yA, x0: x(0), x1: x(xm), ticks: [0, 16, 32, 64, 96, 128].map(t => [t, narrow && (t === 32 || t === 96) ? "" : t === xm ? `${t} µm` : String(t)]), title: "µm from the vessel cell's centre, to scale" });
    return yA + TITLE + 8;
  });

  // ---------------------------------------------------------------- P1 · study pipeline
  const p1 = root => {
    // real cohort layout: [upper squares, deep squares] per donor; CAA donors first (from the explorer's cohort data)
    const CAA = [[1, 2], [2, 2], [0, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 2]];
    const CTL = Array.from({ length: 8 }, () => [2, 2]);
    const cols = [...CAA.map(d => [d, "p1-g-caa"]), ...CTL.map(d => [d, "p1-g-ctl"])];
    const lab = (svg, t, x, y, a, c) => { const e = el("text", { x, y, class: "p1-g-lab p1-sv", "text-anchor": a || "start" }, svg, t); if (c) e.style.fill = c; };
    // 02 cohort: 18 columns x 4 rows (upper, upper | deep, deep)
    const co = q(root, "cohort");
    if (co && !co.firstChild) {
      const cw = 8.2, gx = 1.6, gGrp = 7, x0 = 14, yU = 46, yD = 102, ch = 8.2, gy = 1.6;
      cols.forEach(([[u, dp], cls], i) => {
        const x = x0 + i * (cw + gx) + (i >= 10 ? gGrp : 0);
        for (let r = 0; r < 2; r++) {
          el("rect", r < u ? { x, y: yU + r * (ch + gy), width: cw, height: ch, rx: 1, class: cls } : { x: x + 0.5, y: yU + r * (ch + gy) + 0.5, width: cw - 1, height: ch - 1, rx: 1, class: "p1-g-miss" }, co);
          el("rect", r < dp ? { x, y: yD + r * (ch + gy), width: cw, height: ch, rx: 1, class: cls } : { x: x + 0.5, y: yD + r * (ch + gy) + 0.5, width: cw - 1, height: ch - 1, rx: 1, class: "p1-g-miss" }, co);
        }
      });
      const xEnd = x0 + 18 * (cw + gx) - gx + gGrp;
      el("line", { x1: x0, x2: xEnd, y1: 86, y2: 86, stroke: "rgba(255,255,255,0.14)", "stroke-dasharray": "2 2" }, co);
      lab(co, "upper", x0, yU - 8); lab(co, "deep", x0, yD - 8);
      lab(co, "CAA", x0, 170); lab(co, "no CAA", xEnd, 170, "end");
      el("line", { x1: x0, x2: x0 + 10 * (cw + gx) - gx, y1: 148, y2: 148, stroke: "rgba(255,184,102,0.7)" }, co);
      el("line", { x1: x0 + 10 * (cw + gx) + gGrp, x2: xEnd, y1: 148, y2: 148, stroke: "rgba(121,224,200,0.7)" }, co);
    }
    // 05 fingerprint, schematic: ring arrow - far arrow (both unit length); then the 35 real fingerprints
    const fp = q(root, "fp");
    if (fp && !fp.firstChild) {
      const defs = el("defs", {}, fp);
      [["p1-ah1", "#8fd8ff"], ["p1-ah2", "#8a93ad"]].forEach(([id, c]) => { const m = el("marker", { id, viewBox: "0 0 6 6", refX: 5, refY: 3, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse" }, defs); el("path", { d: "M0 0 6 3 0 6z", fill: c }, m); });
      const O = [18, 96], U = 150, RG = [O[0] + U * Math.cos(0.49), O[1] - U * Math.sin(0.49)], FR = [O[0] + U * Math.cos(0.25), O[1] - U * Math.sin(0.25)];
      el("line", { x1: O[0], y1: O[1], x2: RG[0], y2: RG[1], stroke: "#8fd8ff", "stroke-width": 1.6, "marker-end": "url(#p1-ah1)" }, fp);
      el("line", { x1: O[0], y1: O[1], x2: FR[0], y2: FR[1], stroke: "#8a93ad", "stroke-width": 1.6, "marker-end": "url(#p1-ah2)" }, fp);
      el("line", { x1: FR[0], y1: FR[1], x2: RG[0] + 4, y2: RG[1] + 3, stroke: "#fff", "stroke-width": 2, "stroke-dasharray": "3 2" }, fp);
      el("circle", { cx: O[0], cy: O[1], r: 2.4, fill: "#fff" }, fp);
      lab(fp, "ring", 52, 58, null, "#8fd8ff"); lab(fp, "far", 104, 96, null, "#8a93ad"); lab(fp, "fingerprint", 196, 14, "end", "#fff");
      const cs = 7.4, cg = 2.2, fx0 = 14, fy0 = 118;
      cols.forEach(([[u], cls], i) => {
        const x = fx0 + i * (cs + cg) + (i >= 10 ? 7 : 0);
        el("rect", u ? { x, y: fy0, width: cs, height: cs, rx: cs / 2, class: cls } : { x: x + 0.5, y: fy0 + 0.5, width: cs - 1, height: cs - 1, rx: cs / 2, class: "p1-g-miss" }, fp);
        el("rect", { x, y: fy0 + cs + cg, width: cs, height: cs, rx: cs / 2, class: cls }, fp);
      });
      const fxE = fx0 + 18 * (cs + cg) + 7 - cg, fxM = fx0 + 10 * (cs + cg) - cg;
      el("line", { x1: fx0, x2: fxM, y1: 148, y2: 148, stroke: "rgba(255,184,102,0.7)" }, fp);
      el("line", { x1: fxM + cg + 7, x2: fxE, y1: 148, y2: 148, stroke: "rgba(121,224,200,0.7)" }, fp);
      lab(fp, "CAA", fx0, 170); lab(fp, "no CAA", fxE, 170, "end");
    }
    // 06 test, schematic: a right-skewed null curve; the real line where 74% of the area lies to its right
    const ts = q(root, "test");
    if (ts && !ts.firstChild) {
      const N = 120, L = 16, R = 186, base = 140, H = 84, pdf = x => Math.pow(x, 5) * Math.exp(-x / 0.3);
      const ys = []; let tot = 0; for (let i = 0; i <= N; i++) { const y = pdf((i / N) * 4.2); ys.push(y); tot += y; }
      const ym = Math.max(...ys); let acc = 0, obs = 0; for (let i = 0; i <= N; i++) { acc += ys[i]; if (acc / tot >= 0.26) { obs = i; break; } }
      const X = i => L + (i / N) * (R - L), Y = y => base - (y / ym) * H;
      let d = `M${X(0)} ${base}`; for (let i = 0; i <= N; i++) d += `L${X(i).toFixed(1)} ${Y(ys[i]).toFixed(1)}`; d += `L${R} ${base}Z`;
      let dr = `M${X(obs)} ${base}`; for (let i = obs; i <= N; i++) dr += `L${X(i).toFixed(1)} ${Y(ys[i]).toFixed(1)}`; dr += `L${R} ${base}Z`;
      el("path", { d: dr, fill: "rgba(255,255,255,0.16)" }, ts);
      el("path", { d, fill: "rgba(255,255,255,0.03)", stroke: "rgba(255,255,255,0.5)", "stroke-width": 1 }, ts);
      el("line", { x1: L, x2: R, y1: base + 0.5, y2: base + 0.5, stroke: "rgba(255,255,255,0.3)" }, ts);
      el("line", { x1: X(obs), x2: X(obs), y1: 40, y2: base, stroke: "#fff", "stroke-width": 1.4 }, ts);
      lab(ts, "74%", X(Math.round(obs + (N - obs) * 0.18)), base - 12, "start", "#fff");
      lab(ts, "real", X(obs), base + 20, "middle", "#fff");
      lab(ts, "gap in 9,999 shuffles", L, 186);
    }
    // keep SVG text >= 11 px as rendered: scale the font with the thumbnail; hide it on very small thumbnails
    const fit = () => root.querySelectorAll(".p1-st-fig svg").forEach(s => { const w = s.getBoundingClientRect().width; if (!w) return; const k = 200 / w; s.querySelectorAll(".p1-sv").forEach(e => { e.style.fontSize = Math.max(11 * k, 11) + "px"; }); s.classList.toggle("p1-tiny", k > 1.6); });
    new ResizeObserver(fit).observe(root); fit();
    // stage selection (wider layouts): hover previews, click or Enter pins; the expert line shows the chosen stage
    const items = [...root.querySelectorAll(".p1-st")], xp = root.querySelector(".p1-x .xn-b p");
    if (!xp || !items.length) return;
    let pinned = Math.max(0, items.findIndex(li => li.classList.contains("p1-on")));
    const show = i => {
      items.forEach((li, j) => { li.classList.toggle("p1-on", j === i); li.querySelector(".p1-st-b").setAttribute("aria-pressed", j === pinned); });
      const st = items[i];
      xp.innerHTML = `<b>${st.querySelector(".p1-st-n").textContent} · ${st.querySelector(".p1-st-t").textContent}.</b> `;
      xp.append(st.querySelector(".p1-st-x").textContent);
    };
    const hover = matchMedia("(hover: hover)");
    items.forEach((li, i) => {
      const b = li.querySelector(".p1-st-b");
      b.addEventListener("click", () => { pinned = i; show(i); });
      b.addEventListener("mouseenter", () => { if (hover.matches) show(i); });
      b.addEventListener("mouseleave", () => show(pinned));
    });
    show(pinned);
  };

  // ---------------------------------------------------------------- wiring: draw each figure when it nears view
  const fail = (root, e) => { console.warn("fig-r:", root.dataset.fig, e); };
  const INIT = {
    p1,
    r1: root => result().then(D => { r1hist(q(root, "hist"), D); r1gates(q(root, "gates"), D); }),
    r2: root => result().then(D => r2(q(root, "fall"), D)),
    r2b: root => result().then(D => r2b(q(root, "fl"), D)),
    r3: () => {},   // static HTML
    r4: root => { r4ruler(q(root, "ruler")); return region().then(A => r4map(root, A)); }
  };
  const start = root => {
    if (root.dataset.figReady) return;
    root.dataset.figReady = "1";
    const f = INIT[root.dataset.fig];
    if (f) Promise.resolve().then(() => f(root)).catch(e => fail(root, e));
  };
  const boot = () => {
    const roots = [...document.querySelectorAll("figure.r-fg[data-fig]")];
    if (!("IntersectionObserver" in window)) { roots.forEach(start); return; }
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { io.unobserve(e.target); start(e.target); } }), { rootMargin: "600px 0px" });
    roots.forEach(r => io.observe(r));
  };
  window.FigR = { boot, start, mount, tips, axisX, gridY, gridX, dot, dodge };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", boot) : boot();
})();
