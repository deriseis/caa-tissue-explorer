// "How it works" explainers (index.html #how): 1 one arrow per molecule, 2 close-up to wide view (concept diagram),
// 3 arrows to maps and search, 4 our study. Plain Canvas 2D + SVG, no libraries. Every number printed in index.html is
// checked against data/explainers/explainers.json (built by build_explainers.py); a mismatch is logged and corrected.
"use strict";
(() => {
const $q = (s, r = document) => r.querySelector(s);
const TAP = matchMedia("(hover: none)").matches;
const $all = (s, r = document) => [...r.querySelectorAll(s)];
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const nf = n => Number(n).toLocaleString("en-US");
const sgn = (v, k = 2) => v.toFixed(k).replace(/^-/, "−");   // typographic minus
const cl = (v, a, b) => Math.min(Math.max(v, a), b);
const rgb = (c, a = 1) => (a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`);
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const dec = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
const ONE = { endo: "endothelial cell", peri: "pericyte", smc: "smooth muscle cell", vlmc: "VLMC", glut: "excitatory neuron",
  gaba: "inhibitory neuron", oligo: "oligodendrocyte", astro: "astrocyte", micro: "microglial cell", none: "unlabelled spot" };
const QCOL = [159, 224, 192];
// similarity ramp: the explorer's own (js/explore.js), so the two maps read the same
const ramp = t => (typeof rampColor === "function" ? rampColor(t) : [Math.round(22 + 231 * cl(t, 0, 1)), Math.round(20 + 216 * cl(t, 0, 1)), 90]);
let D = null;

// ---------------------------------------------------------------- canvas plumbing
function surface(host, draw) {
  const cv = $q("canvas", host), ctx = cv.getContext("2d");
  const s = { host, cv, ctx, w: 1, h: 1, dpr: 1, draw, pending: false };
  s.req = () => {
    if (s.pending) return; s.pending = true;
    requestAnimationFrame(() => { s.pending = false; if (!cv.width || !cv.height) return; ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0); ctx.clearRect(0, 0, s.w, s.h); s.draw(s); });
  };
  const fit = () => {
    const r = host.getBoundingClientRect(); if (!r.width || !r.height) return;   // hidden or collapsed: keep the last size
    s.dpr = Math.min(2, window.devicePixelRatio || 1); s.w = r.width; s.h = r.height;
    cv.width = Math.round(r.width * s.dpr); cv.height = Math.round(r.height * s.dpr); s.req();
  };
  new ResizeObserver(fit).observe(host); fit();
  return s;
}
// pointer + keyboard on a panel. Coordinates in CSS px of the host.
function bindPointer(host, { move, leave, down, drag, up, key }) {
  let dragging = null;
  const at = e => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  host.addEventListener("pointermove", e => {
    const p = at(e);
    if (dragging && drag) { drag(p[0] - dragging[0], p[1] - dragging[1], e); dragging = p; return; }
    if (e.pointerType !== "touch" || !drag) move && move(p[0], p[1], e);
  });
  host.addEventListener("pointerdown", e => {
    const p = at(e); down && down(p[0], p[1], e);
    if (drag) { dragging = p; host.setPointerCapture(e.pointerId); host.classList.add("dragging"); if (e.pointerType !== "mouse") e.preventDefault(); }
  });
  const stop = e => { if (dragging) { dragging = null; host.classList.remove("dragging"); up && up(e); } };
  host.addEventListener("pointerup", stop); host.addEventListener("pointercancel", stop);
  host.addEventListener("pointerleave", () => { if (!dragging) leave && leave(); });
  if (key) host.addEventListener("keydown", e => { if (e.ctrlKey || e.metaKey || e.altKey) return; if (key(e)) e.preventDefault(); });
}
function radio(box, onPick) {
  const bs = $all("[role=radio]", box);
  const set = b => { for (const o of bs) { o.setAttribute("aria-checked", String(o === b)); o.tabIndex = o === b ? 0 : -1; } onPick(b.dataset.v); };
  bs.forEach(b => { b.tabIndex = b.getAttribute("aria-checked") === "true" ? 0 : -1; b.addEventListener("click", () => set(b)); });
  box.addEventListener("keydown", e => {
    const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!d) return;
    e.preventDefault(); const i = (bs.findIndex(b => b.getAttribute("aria-checked") === "true") + d + bs.length) % bs.length; set(bs[i]); bs[i].focus();
  });
}
function tabs(box, panel, onPick) {
  const bs = $all("[role=tab]", box);
  bs.forEach((b, k) => { if (!b.id) b.id = `${box.id || "xp-tabs"}-${k}`; if (panel.id) b.setAttribute("aria-controls", panel.id); });
  const set = (i, focus) => {
    bs.forEach((b, k) => { b.setAttribute("aria-selected", String(k === i)); b.tabIndex = k === i ? 0 : -1; });
    panel.setAttribute("aria-labelledby", bs[i].id);
    for (const d of $all("[data-for]", panel)) d.hidden = d.dataset.for !== String(i);
    if (focus) bs[i].focus(); onPick(i);
  };
  bs.forEach((b, k) => { b.tabIndex = k ? -1 : 0; b.addEventListener("click", () => set(k)); });
  panel.setAttribute("aria-labelledby", bs[0].id);
  box.addEventListener("keydown", e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!d) return;
    e.preventDefault(); set((bs.findIndex(b => b.getAttribute("aria-selected") === "true") + d + bs.length) % bs.length, true);
  });
}
// one animation loop shared by every explainer; jobs return false when done
const jobs = new Set();
function animate(fn) { if (RM) return; jobs.add(fn); if (jobs.size === 1) requestAnimationFrame(tick); }
function tick(now) { for (const f of [...jobs]) if (f(now) === false) jobs.delete(f); if (jobs.size) requestAnimationFrame(tick); }
function onScreen(el) { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }
function scaleBar(ctx, s, k, um) {   // k = px per um
  const L = um * k, x = 10, y = s.h - 12;
  ctx.fillStyle = "rgba(255,255,255,0.9)"; ctx.fillRect(s.w - x - L, y, L, 2);
  ctx.font = "10.5px Cascadia Mono, Consolas, monospace"; ctx.textAlign = "right"; ctx.fillStyle = "rgba(233,235,241,0.7)";
  ctx.fillText(`${um} µm`, s.w - x, y - 5);
}

// ---------------------------------------------------------------- the globe: where arrows point
// Points are unit 3-vectors (the arrows along the three directions of Laminar's colour rule, pushed onto the sphere).
function Globe(host, pts, cols) {
  const g = { yaw: -0.65, pitch: 0.42, pts, cols, n: pts.length / 3, emph: null, hover: -1, arrows: [], arc: null, show: null, onHover: null };
  const P = new Float32Array(pts.length);
  const rot = () => {
    const cy = Math.cos(g.yaw), sy = Math.sin(g.yaw), cp = Math.cos(g.pitch), sp = Math.sin(g.pitch);
    return v => { const x = cy * v[0] + sy * v[2], z = -sy * v[0] + cy * v[2]; return [x, cp * v[1] - sp * z, sp * v[1] + cp * z]; };
  };
  const view = (s) => ({ cx: s.w / 2, cy: s.h / 2, R: Math.min(s.w, s.h) * 0.4 });
  g.s = surface(host, s => {
    const c = s.ctx, { cx, cy, R } = view(s), r = rot();
    // the sphere
    const grd = c.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R);
    grd.addColorStop(0, "rgba(143,216,255,0.07)"); grd.addColorStop(1, "rgba(143,216,255,0.015)");
    c.fillStyle = grd; c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fill();
    c.strokeStyle = "rgba(143,216,255,0.22)"; c.lineWidth = 1; c.stroke();
    // a few great circles (front solid, back faint)
    const circle = (f) => {
      let prev = null;
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2, p = r(f(a)), sx = cx + R * p[0], sy = cy - R * p[1];
        if (prev) { c.strokeStyle = p[2] > 0 && prev[2] > 0 ? "rgba(180,185,198,0.16)" : "rgba(180,185,198,0.05)"; c.beginPath(); c.moveTo(prev[0], prev[1]); c.lineTo(sx, sy); c.stroke(); }
        prev = [sx, sy, p[2]];
      }
    };
    circle(a => [Math.cos(a), 0, Math.sin(a)]);
    for (const m of [0, Math.PI / 3, (2 * Math.PI) / 3]) circle(a => [Math.cos(a) * Math.cos(m), Math.sin(a), Math.cos(a) * Math.sin(m)]);
    // points, back to front
    const order = new Uint32Array(g.n), depth = new Float32Array(g.n);
    for (let i = 0; i < g.n; i++) { const p = r([pts[3 * i], pts[3 * i + 1], pts[3 * i + 2]]); P[3 * i] = cx + R * p[0]; P[3 * i + 1] = cy - R * p[1]; P[3 * i + 2] = p[2]; depth[i] = p[2]; order[i] = i; }
    order.sort((a, b) => depth[a] - depth[b]);
    const dot = Math.max(1.4, R / 95);
    for (const i of order) {
      if (g.show && !g.show(i)) continue;
      const e = g.emph ? g.emph(i) : 1, z = P[3 * i + 2];
      const a = (z > 0 ? 0.92 : 0.28) * (e ? 1 : 0.14);
      c.fillStyle = rgb([cols[3 * i], cols[3 * i + 1], cols[3 * i + 2]], a);
      const rr = dot * (0.75 + 0.25 * z) * (e === 2 ? 1.8 : 1);
      c.beginPath(); c.arc(P[3 * i], P[3 * i + 1], rr, 0, 7); c.fill();
      if (e === 2) { c.strokeStyle = z > 0 ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.3)"; c.lineWidth = 1; c.stroke(); }
    }
    // arc between two arrows (along the great circle)
    if (g.arc) {
      const [a, b, label] = g.arc, ang = Math.acos(cl(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
      const w = [b[0] - Math.cos(ang) * a[0], b[1] - Math.cos(ang) * a[1], b[2] - Math.cos(ang) * a[2]], wl = Math.hypot(...w) || 1;
      c.strokeStyle = "rgba(255,255,255,0.75)"; c.lineWidth = 1.4; c.setLineDash([3, 3]); c.beginPath();
      let mid = null;
      for (let i = 0; i <= 40; i++) {
        const t = (i / 40) * ang, v = a.map((x, k) => (Math.cos(t) * x + (Math.sin(t) * w[k]) / wl) * 0.62), p = r(v);
        const sx = cx + R * p[0], sy = cy - R * p[1]; i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); if (i === 20) mid = [sx, sy];
      }
      c.stroke(); c.setLineDash([]);
      if (label && mid) { c.font = "600 12px Cascadia Mono, Consolas, monospace"; c.textAlign = "center"; c.fillStyle = "#fff"; c.strokeStyle = "rgba(0,0,0,0.7)"; c.lineWidth = 3; c.strokeText(label, mid[0], mid[1] - 6); c.fillText(label, mid[0], mid[1] - 6); }
    }
    // arrows from the centre
    for (const ar of g.arrows) {
      const p = r(ar.v), ex = cx + R * p[0], ey = cy - R * p[1], front = p[2] > -0.05;
      c.strokeStyle = rgb(ar.c, front ? 1 : 0.5); c.lineWidth = ar.w || 2.2; c.lineCap = "round";
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(ex, ey); c.stroke();
      const ang = Math.atan2(ey - cy, ex - cx), hl = 7 + (ar.w || 2.2);
      c.fillStyle = rgb(ar.c, front ? 1 : 0.5); c.beginPath(); c.moveTo(ex, ey);
      c.lineTo(ex - hl * Math.cos(ang - 0.42), ey - hl * Math.sin(ang - 0.42)); c.lineTo(ex - hl * Math.cos(ang + 0.42), ey - hl * Math.sin(ang + 0.42)); c.fill();
      c.strokeStyle = "rgba(0,0,0,0.6)"; c.lineWidth = 1; c.beginPath(); c.arc(ex, ey, 0.1, 0, 7); c.stroke();
      if (ar.label) {
        c.font = "600 11.5px Cascadia Mono, Consolas, monospace"; c.textAlign = "center"; c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,0.75)";
        const lx = cx + R * 1.13 * p[0], ly = cy - R * 1.13 * p[1] + 4; c.strokeText(ar.label, lx, ly); c.fillStyle = "#fff"; c.fillText(ar.label, lx, ly);
      }
    }
    c.fillStyle = "rgba(233,235,241,0.9)"; c.beginPath(); c.arc(cx, cy, 2.2, 0, 7); c.fill();
    if (g.hover >= 0) {
      const i = g.hover, px = P[3 * i], py = P[3 * i + 1], z = P[3 * i + 2];
      c.strokeStyle = "#fff"; c.lineWidth = 1.6; c.globalAlpha = z > 0 ? 1 : 0.55;
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(px, py); c.stroke();
      c.beginPath(); c.arc(px, py, 6, 0, 7); c.stroke(); c.globalAlpha = 1;
      c.fillStyle = rgb([cols[3 * i], cols[3 * i + 1], cols[3 * i + 2]]); c.beginPath(); c.arc(px, py, 3.6, 0, 7); c.fill();
    }
  });
  g.pick = (x, y) => {           // nearest drawn point within 9 px, front side first
    let best = -1, bd = 81;
    for (let i = 0; i < g.n; i++) {
      if (g.show && !g.show(i)) continue; if (g.emph && !g.emph(i)) continue;
      const dx = P[3 * i] - x, dy = P[3 * i + 1] - y, d = dx * dx + dy * dy - (P[3 * i + 2] > 0 ? 30 : 0);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  bindPointer(host, {
    move: (x, y) => { const i = g.pick(x, y); if (i !== g.hover) { g.hover = i; g.s.req(); g.onHover && g.onHover(i); } },
    leave: () => { if (g.hover >= 0) { g.hover = -1; g.s.req(); g.onHover && g.onHover(-1); } },
    drag: (dx, dy) => { g.yaw += dx * 0.01; g.pitch = cl(g.pitch + dy * 0.01, -1.45, 1.45); g.s.req(); },
    key: e => {
      const d = { ArrowLeft: [-0.14, 0], ArrowRight: [0.14, 0], ArrowUp: [0, -0.14], ArrowDown: [0, 0.14] }[e.key]; if (!d) return false;
      g.yaw += d[0]; g.pitch = cl(g.pitch + d[1], -1.45, 1.45); g.s.req(); return true;
    },
  });
  return g;
}

// ---------------------------------------------------------------- 1 · one arrow per molecule
function x1() {
  const d = D.detail, gp = D.gene_pair, groups = D.groups;
  const [wx, wy, ws] = d.win, [cx0, cy0, cs] = d.crop, ox = cx0 - wx, oy = cy0 - wy;
  const inCrop = i => d.X[i] >= ox && d.X[i] < ox + cs && d.Y[i] >= oy && d.Y[i] < oy + cs;
  const A = new Set(gp.mol_a), B = new Set(gp.mol_b);
  const st = { mode: "arrow", pair: true, hover: -1 };
  const gcol = groups.map(g => hex(g.color));
  const glob = Globe($q("#xp1-globe"), d.S3, d.RGB);
  glob.show = inCrop;
  const read = $q("#xp1-read");
  const describe = i => {
    if (i < 0) { read.innerHTML = st.pair ? `<span class="dim">Ringed: <b>${gp.gene}</b> molecules in the ${ONE[gp.groups[0]]} (A) and the ${ONE[gp.groups[1]]} (B). ${TAP ? "Tap" : "Point at"} any molecule.</span>` : `<span class="dim">${TAP ? "Tap" : "Point at"} a molecule.</span>`; return; }
    const g = groups[d.GRP[i]], c = [d.RGB[3 * i], d.RGB[3 * i + 1], d.RGB[3 * i + 2]];
    read.innerHTML = `<span><span class="sw" style="background:${rgb(c)}"></span><span class="k">gene</span><b>${D.genes[d.GENE[i]]}</b></span><span><span class="k">in</span>${g.key === "none" ? "no labelled cell" : `${ONE[g.key] || g.label}`}</span><span><span class="k">at</span>${(d.X[i] + wx).toFixed(1)}, ${(d.Y[i] + wy).toFixed(1)} µm</span>${A.has(i) ? '<span class="k">group A</span>' : B.has(i) ? '<span class="k">group B</span>' : ""}`;
  };
  const setPair = () => {
    glob.emph = st.pair ? i => (A.has(i) || B.has(i) ? 2 : 0) : null;
    glob.arrows = st.pair ? [{ v: gp.mean_s3[0], c: gp.mean_rgb[0], label: "A", w: 2.6 }, { v: gp.mean_s3[1], c: gp.mean_rgb[1], label: "B", w: 2.6 }] : [];
    glob.arc = st.pair ? [gp.mean_s3[0], gp.mean_s3[1], `${Math.round(gp.angle_deg)}°`] : null;
    glob.s.req(); tis.req(); describe(st.hover);
  };
  const tis = surface($q("#xp1-tissue"), s => {
    const c = s.ctx, k = s.w / cs;
    c.fillStyle = "#050608"; c.fillRect(0, 0, s.w, s.h);
    const r = cl(0.62 * k, 1.1, 3.4);
    for (let pass = 0; pass < 2; pass++) for (let i = 0; i < d.n; i++) {
      if (!inCrop(i)) continue;
      const hit = A.has(i) || B.has(i); if ((pass === 1) !== (st.pair && hit)) continue;
      const col = st.mode === "arrow" ? [d.RGB[3 * i], d.RGB[3 * i + 1], d.RGB[3 * i + 2]] : gcol[d.GRP[i]];
      const a = st.pair && !hit ? 0.42 : 1;
      const px = (d.X[i] - ox) * k, py = (d.Y[i] - oy) * k;
      c.fillStyle = rgb(col, a); c.beginPath(); c.arc(px, py, pass ? r * 1.5 : r, 0, 7); c.fill();
      if (pass) { c.strokeStyle = A.has(i) ? "rgba(255,255,255,0.95)" : "rgba(255,210,122,0.95)"; c.lineWidth = 1.2; c.stroke(); }
    }
    if (st.pair) {           // label the two cells
      c.font = "600 12px Cascadia Mono, Consolas, monospace"; c.textAlign = "center"; c.lineWidth = 3; c.strokeStyle = "rgba(0,0,0,0.75)";
      for (const [set, lab, col] of [[gp.mol_a, "A", "#fff"], [gp.mol_b, "B", "#ffd27a"]]) {
        let mx = 0, my = Infinity; for (const i of set) { mx += d.X[i]; my = Math.min(my, d.Y[i]); } mx /= set.length;
        const px = (mx - ox) * k, py = Math.max(14, (my - oy) * k - 9); c.strokeText(lab, px, py); c.fillStyle = col; c.fillText(lab, px, py);
      }
    }
    if (st.hover >= 0) {
      const i = st.hover, px = (d.X[i] - ox) * k, py = (d.Y[i] - oy) * k;
      c.strokeStyle = "#fff"; c.lineWidth = 1.6; c.beginPath(); c.arc(px, py, r + 5, 0, 7); c.stroke();
    }
    scaleBar(c, s, k, 10);
  });
  const near = (x, y, k, rad) => {
    let best = -1, bd = rad * rad;
    for (let i = 0; i < d.n; i++) { if (!inCrop(i)) continue; const dx = (d.X[i] - ox) * k - x, dy = (d.Y[i] - oy) * k - y, dd = dx * dx + dy * dy; if (dd < bd) { bd = dd; best = i; } }
    return best;
  };
  const setHover = i => { st.hover = i; glob.hover = i; tis.req(); glob.s.req(); describe(i); };
  let kx = ox + cs / 2, ky = oy + cs / 2;
  bindPointer($q("#xp1-tissue"), {
    move: (x, y) => { const i = near(x, y, tis.w / cs, 12); if (i !== st.hover) setHover(i); },
    down: (x, y) => { const i = near(x, y, tis.w / cs, 18); if (i !== st.hover) setHover(i); },
    leave: () => setHover(-1),
    key: e => {
      const v = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] }[e.key]; if (!v) return false;
      const m = e.shiftKey ? 4 : 1; kx = cl(kx + v[0] * m, ox, ox + cs); ky = cl(ky + v[1] * m, oy, oy + cs);
      const k = tis.w / cs; setHover(near((kx - ox) * k, (ky - oy) * k, k, 1e4)); return true;
    },
  });
  $q("#xp1-tissue").addEventListener("blur", () => setHover(-1));
  glob.onHover = i => { st.hover = i; tis.req(); describe(i); };
  radio($q("#xp1-mode"), v => { st.mode = v; tis.req(); });
  const sw = $q("#xp1-pair");
  sw.addEventListener("click", () => { st.pair = !st.pair; sw.setAttribute("aria-checked", String(st.pair)); setPair(); });
  setPair();
}

// ---------------------------------------------------------------- 2 · close-up to wide view (concept diagram)
const LEVELS = [16, 32, 64, 128];
const LVCOL = ["--lv0", "--lv1", "--lv2", "--lv3"].map(v => hex(getComputedStyle(document.documentElement).getPropertyValue(v).trim() || "#8fd8ff"));
// the 8 placements a field is averaged over (laminar.inference.placements(8)): every 2nd point of (8 i, 8 (3 i mod 16))
const PLACE8 = Array.from({ length: 8 }, (_, k) => [8 * 2 * k, 8 * ((3 * 2 * k) % 16)]);
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function x2() {
  const r = D.region, [rx, ry, rs] = r.win;
  const st = { step: 0, mol: -1, pinned: false, level: 0, place: 0 };
  // spatial bins (8 um) for neighbour search
  const NB = Math.ceil(rs / 8), bins = Array.from({ length: NB * NB }, () => []);
  for (let i = 0; i < r.n; i++) bins[cl(Math.floor(r.Y[i] / 8), 0, NB - 1) * NB + cl(Math.floor(r.X[i] / 8), 0, NB - 1)].push(i);
  const within = (i, R) => {
    const out = [], bx = Math.floor(r.X[i] / 8), by = Math.floor(r.Y[i] / 8), k = Math.ceil(R / 8);
    for (let y = Math.max(0, by - k); y <= Math.min(NB - 1, by + k); y++) for (let x = Math.max(0, bx - k); x <= Math.min(NB - 1, bx + k); x++)
      for (const j of bins[y * NB + x]) if (j !== i && (r.X[j] - r.X[i]) ** 2 + (r.Y[j] - r.Y[i]) ** 2 <= R * R) out.push(j);
    return out;
  };
  const nearest = (x, y) => { let b = -1, bd = Infinity; for (let i = 0; i < r.n; i++) { const dd = (r.X[i] - x) ** 2 + (r.Y[i] - y) ** 2; if (dd < bd) { bd = dd; b = i; } } return b; };
  const home = nearest(D.discs.x - rx, D.discs.y - ry);
  st.mol = home;
  const occ = new Set(); for (let i = 0; i < r.n; i++) occ.add(Math.floor(r.X[i] / 16) + ":" + Math.floor(r.Y[i] / 16));
  // the readout stencil: the 2 x 2 tiles whose centres surround the molecule, bilinear "hat" weights (laminar.readout)
  const stencil = (x, y, s, o) => {
    const ix = Math.floor((x - o[0]) / s), iy = Math.floor((y - o[1]) / s);
    const dx = (x - o[0]) / s - ix - 0.5, dy = (y - o[1]) / s - iy - 0.5, sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1, ax = Math.abs(dx), ay = Math.abs(dy);
    return [[ix, iy, (1 - ax) * (1 - ay)], [ix + sx, iy, ax * (1 - ay)], [ix, iy + sy, (1 - ax) * ay], [ix + sx, iy + sy, ax * ay]];
  };
  const legend = $q("#xp2-legend"), host = $q("#xp2-canvas"), corner = host.querySelector(".xp-corner");
  // each stage has its own zoom (µm across), centred on the anchor molecule: close for the neighbours, wide for the levels
  const VS = [64, 112, rs, rs, rs], anchor = [r.X[home], r.Y[home]];
  let view = "flat";                 // "flat" | "stack" (the stacked drawing exists on the v3 page only)
  const viewOf = () => { const vs = VS[st.step]; return [cl(anchor[0] - vs / 2, 0, rs - vs), cl(anchor[1] - vs / 2, 0, rs - vs), vs]; };
  const sfc = surface(host, s => {
    const [v0x, v0y, vs] = viewOf(), c = s.ctx, k = s.w / vs, i0 = st.mol, mx = r.X[i0], my = r.Y[i0];
    const off = st.step === 4 ? PLACE8[st.place].map(v => v % 128) : [0, 0];
    c.fillStyle = "#050608"; c.fillRect(0, 0, s.w, s.h);
    c.save(); c.beginPath(); c.rect(0, 0, s.w, s.h); c.clip(); c.translate(-v0x * k, -v0y * k);
    const dim = st.step === 4 ? 0.95 : st.step === 0 ? 0.32 : 0.45, rad = cl(0.55 * k, 0.9, 3.4);
    for (let i = 0; i < r.n; i++) { c.fillStyle = rgb([r.RGB[3 * i], r.RGB[3 * i + 1], r.RGB[3 * i + 2]], dim); c.fillRect(r.X[i] * k - rad / 2, r.Y[i] * k - rad / 2, rad, rad); }
    const grid = (sz, col, a, w) => {
      c.strokeStyle = rgb(col, a); c.lineWidth = w; c.beginPath();
      for (let v = ((off[0] % sz) + sz) % sz; v <= rs; v += sz) { c.moveTo(v * k, 0); c.lineTo(v * k, rs * k); }
      for (let v = ((off[1] % sz) + sz) % sz; v <= rs; v += sz) { c.moveTo(0, v * k); c.lineTo(rs * k, v * k); }
      c.stroke();
    };
    const tile = (ix, iy, sz, col, fa, sa, o = off) => {
      const x = (o[0] + ix * sz) * k, y = (o[1] + iy * sz) * k;
      if (fa) { c.fillStyle = rgb(col, fa); c.fillRect(x, y, sz * k, sz * k); }
      if (sa) { c.strokeStyle = rgb(col, sa); c.lineWidth = 1.5; c.strokeRect(x + 0.75, y + 0.75, sz * k - 1.5, sz * k - 1.5); }
    };
    let leg = "";
    if (st.step === 0) {
      const nb = within(i0, 15), rnd = mulberry(i0 + 1), pick = nb.slice();
      for (let a = pick.length - 1; a > 0; a--) { const b = Math.floor(rnd() * (a + 1)); [pick[a], pick[b]] = [pick[b], pick[a]]; }
      const take = pick.slice(0, 8);
      c.strokeStyle = "rgba(255,255,255,0.55)"; c.setLineDash([4, 4]); c.lineWidth = 1; c.beginPath(); c.arc(mx * k, my * k, 15 * k, 0, 7); c.stroke(); c.setLineDash([]);
      for (const j of nb) { c.fillStyle = rgb([r.RGB[3 * j], r.RGB[3 * j + 1], r.RGB[3 * j + 2]], 0.8); c.beginPath(); c.arc(r.X[j] * k, r.Y[j] * k, rad * 0.9, 0, 7); c.fill(); }
      c.lineWidth = 1.4;
      for (const j of take) {
        c.strokeStyle = "rgba(143,216,255,0.85)"; c.beginPath(); c.moveTo(r.X[j] * k, r.Y[j] * k); c.lineTo(mx * k, my * k); c.stroke();
        c.fillStyle = "#8fd8ff"; c.beginPath(); c.arc(r.X[j] * k, r.Y[j] * k, rad + 1.6, 0, 7); c.fill();
      }
      leg = `<span><i style="background:#8fd8ff"></i>${take.length} of the ${nb.length} molecules within 15 µm, picked at random</span><span><i style="border:1px dashed #fff;background:none"></i>15 µm</span>`;
    } else if (st.step === 1) {
      grid(16, LVCOL[0], 0.32, 1);
      for (const key of occ) { const [ix, iy] = key.split(":").map(Number); for (let t = 0; t < 4; t++) { c.fillStyle = rgb(LVCOL[0], 0.75); const ds = cl(1.6 * k, 1.5, 4.5); c.fillRect((ix * 16 + 2.4 + (t % 2) * 2.4) * k, (iy * 16 + 2.4 + Math.floor(t / 2) * 2.4) * k, ds, ds); } }
      tile(Math.floor(mx / 16), Math.floor(my / 16), 16, LVCOL[0], 0.16, 0.95);
      leg = `<span><i style="background:${rgb(LVCOL[0])}"></i>16 µm squares; 4 dots = 4 summaries each</span>`;
    } else if (st.step === 2) {
      LEVELS.forEach((sz, l) => grid(sz, LVCOL[l], 0.16 + 0.14 * l, 0.8 + 0.5 * l));
      const show = RM ? [0, 1, 2, 3] : [st.level];
      for (const l of show) {
        const sz = LEVELS[l], ix = Math.floor(mx / sz), iy = Math.floor(my / sz);
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) tile(ix + a, iy + b, sz, LVCOL[l], RM ? 0.03 : 0.09, RM ? 0 : 0.35);
        tile(ix, iy, sz, LVCOL[l], RM ? 0.08 : 0.2, 1);
      }
      leg = LEVELS.map((sz, l) => `<span${show.includes(l) ? "" : ' style="opacity:.45"'}><i style="background:${rgb(LVCOL[l])}"></i>${sz} µm</span>`).join("") + `<span style="color:var(--muted)">… up to 1,024 µm</span>`;
    } else if (st.step === 3) {
      LEVELS.forEach((sz, l) => grid(sz, LVCOL[l], 0.1 + 0.06 * l, 0.8));
      const ws = [];
      for (let l = LEVELS.length - 1; l >= 0; l--) {
        const sz = LEVELS[l], S = stencil(mx, my, sz, [0, 0]); ws[l] = S;
        for (const [ix, iy, w] of S) tile(ix, iy, sz, LVCOL[l], 0.05 + 0.42 * w, 0.25 + 0.7 * w);
      }
      for (let l = 0; l < LEVELS.length; l++) for (const [ix, iy, w] of ws[l]) {
        c.strokeStyle = rgb(LVCOL[l], 0.25 + 0.6 * w); c.lineWidth = 0.6 + 2.2 * w;
        c.beginPath(); c.moveTo((ix + 0.5) * LEVELS[l] * k, (iy + 0.5) * LEVELS[l] * k); c.lineTo(mx * k, my * k); c.stroke();
      }
      leg = LEVELS.map((sz, l) => `<span><i style="background:${rgb(LVCOL[l])}"></i>${sz} µm: ${ws[l].map(t => t[2].toFixed(2)).join(" · ")}</span>`).join("");
    } else {
      grid(16, [233, 235, 241], 0.16, 1); grid(128, [233, 235, 241], 0.4, 1.4);
      leg = `<span>Placement ${st.place + 1} of 8: grid shifted by ${PLACE8[st.place][0]}, ${PLACE8[st.place][1]} µm</span><span style="color:var(--muted)">molecules: their final arrows</span>`;
    }
    // the chosen molecule
    const col = [r.RGB[3 * i0], r.RGB[3 * i0 + 1], r.RGB[3 * i0 + 2]];
    c.fillStyle = rgb(col); c.strokeStyle = "#fff"; c.lineWidth = 2; c.beginPath(); c.arc(mx * k, my * k, st.step === 4 ? 6 : 4.5, 0, 7); c.fill(); c.stroke();
    c.restore();
    scaleBar(c, s, k, vs <= 64 ? 10 : vs <= 128 ? 20 : 50);
    const cs = `${Math.round(vs)} × ${Math.round(vs)} µm`; if (corner.textContent !== cs) corner.textContent = cs;
    if (view === "flat" && legend.innerHTML !== leg) legend.innerHTML = leg;
  });
  const pickAt = (x, y) => { const [v0x, v0y, vs] = viewOf(); return nearest(v0x + x * vs / sfc.w, v0y + y * vs / sfc.h); };
  const inView = i => { const [v0x, v0y, vs] = viewOf(); return r.X[i] >= v0x && r.X[i] <= v0x + vs && r.Y[i] >= v0y && r.Y[i] <= v0y + vs; };
  let kx = r.X[home], ky = r.Y[home], stk = null;
  const redraw = () => { sfc.req(); if (stk) stk.req(); };
  // a click keeps the molecule; the close-up stages re-centre on it
  const keyH = e => {
    const v = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
    if (v) { kx = cl(kx + v[0] * (e.shiftKey ? 4 : 1), 0, rs); ky = cl(ky + v[1] * (e.shiftKey ? 4 : 1), 0, rs); st.mol = nearest(kx, ky); st.pinned = true; if (!inView(st.mol)) { anchor[0] = r.X[st.mol]; anchor[1] = r.Y[st.mol]; } redraw(); return true; }
    if (e.key === "Enter") { st.mol = nearest(kx, ky); st.pinned = true; redraw(); return true; }
    return false;
  };
  const handlers = pick => ({
    move: (x, y) => { if (st.pinned) return; const i = pick(x, y); if (i >= 0 && i !== st.mol) { st.mol = i; redraw(); } },
    leave: () => { if (!st.pinned && st.mol !== home) { st.mol = home; redraw(); } },
    down: (x, y) => { const i = pick(x, y); if (i < 0) return; st.mol = i; st.pinned = true; home2(); redraw(); },
    key: keyH,
  });
  bindPointer(host, handlers(pickAt));
  function home2() { kx = r.X[st.mol]; ky = r.Y[st.mol]; }
  const recentre = () => { anchor[0] = r.X[st.mol]; anchor[1] = r.Y[st.mol]; };

  // ---- stacked drawing (v3 page only): the same stages and molecule, Laminar's levels as tilted planes over the
  // molecules. Each square is tinted by the colour of the summed arrows of the real molecules inside it (build_v3.py).
  const sHost = $q("#xp2-stack"), Q = D.v3 && D.v3.quad;
  if (sHost && Q) {
    const LV = Q.levels.filter(l => l.um <= 128).map(l => ({ um: l.um, n: l.n, RGB: dec(l.rgb, Uint8Array), cnt: l.count }));
    const NPL = LV.length + 1;                      // plane 0 = molecules
    const geo = s => {                              // isometric: x = (u - v) a, y = (u + v) b, planes stacked by gap
      const a = Math.min(s.w * 0.4, s.h * 0.62) / rs, b = a * 0.5, base = s.h - 2 * rs * b - 10, gap = (base - 22) / (NPL - 1);
      return { a, b, gap, base, cx: s.w / 2 + Math.min(18, s.w * 0.03) };
    };
    const P = (g, u, v, k) => [g.cx + (u - v) * g.a, g.base - k * g.gap + (u + v) * g.b];
    const quadPath = (c, g, u0, v0, L, k) => {
      const p = [P(g, u0, v0, k), P(g, u0 + L, v0, k), P(g, u0 + L, v0 + L, k), P(g, u0, v0 + L, k)];
      c.beginPath(); c.moveTo(p[0][0], p[0][1]); for (let q = 1; q < 4; q++) c.lineTo(p[q][0], p[q][1]); c.closePath();
    };
    const labels = ["molecules", ...LV.map(l => `${l.um} µm`)];
    stk = surface(sHost, s => {
      const c = s.ctx, g = geo(s), i0 = st.mol, mx = r.X[i0], my = r.Y[i0], step = st.step;
      const lit = k => {                            // emphasis of plane k at this stage
        if (step === 0) return k === 0 ? 1 : 0.18;
        if (step === 1) return k <= 1 ? (k === 1 ? 1 : 0.55) : 0.18;
        if (step === 2) return k === 0 ? 0.45 : (RM || k - 1 <= st.level ? 1 : 0.2);
        if (step === 3) return k === 0 ? 0.6 : 0.75;
        return k === 0 ? 0.9 : 0.3;
      };
      c.fillStyle = "#050608"; c.fillRect(0, 0, s.w, s.h);
      c.font = "10.5px IBM Plex Mono, Cascadia Mono, Consolas, monospace"; c.textAlign = "left"; c.lineJoin = "round";
      for (let k = 0; k < NPL; k++) {
        const e = lit(k);
        quadPath(c, g, 0, 0, rs, k); c.fillStyle = `rgba(14,16,22,${0.55 + 0.25 * e})`; c.fill();
        if (k === 0) {                              // the real molecules, coloured by their own arrows
          const rad = Math.max(0.8, g.a * 0.55), al = 0.25 + 0.7 * e;
          for (let i = 0; i < r.n; i++) { const [x, y] = P(g, r.X[i], r.Y[i], 0); c.fillStyle = rgb([r.RGB[3 * i], r.RGB[3 * i + 1], r.RGB[3 * i + 2]], al); c.fillRect(x - rad / 2, y - rad / 2, rad, rad); }
          if (step === 0) {                         // up to 8 neighbours within 15 um, the same draw as the flat view
            const nb = within(i0, 15), rnd = mulberry(i0 + 1), pick = nb.slice();
            for (let q = pick.length - 1; q > 0; q--) { const z = Math.floor(rnd() * (q + 1)); [pick[q], pick[z]] = [pick[z], pick[q]]; }
            c.strokeStyle = "rgba(143,216,255,0.9)"; c.lineWidth = 1.3;
            const [ax, ay] = P(g, mx, my, 0);
            for (const j of pick.slice(0, 8)) { const [x, y] = P(g, r.X[j], r.Y[j], 0); c.beginPath(); c.moveTo(x, y); c.lineTo(ax, ay); c.stroke(); c.fillStyle = "#8fd8ff"; c.beginPath(); c.arc(x, y, 2.4, 0, 7); c.fill(); }
          }
        } else {
          const L = LV[k - 1], n = L.n, col = LVCOL[k - 1];
          for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
            const q = j * n + i; if (!L.cnt[q]) continue;
            quadPath(c, g, i * L.um, j * L.um, L.um, k);
            c.fillStyle = rgb([L.RGB[3 * q], L.RGB[3 * q + 1], L.RGB[3 * q + 2]], 0.12 + 0.78 * e); c.fill();
          }
          c.strokeStyle = rgb(col, 0.12 + 0.4 * e); c.lineWidth = 0.7; c.beginPath();
          for (let t = 0; t <= rs; t += L.um) { let [x1, y1] = P(g, t, 0, k), [x2, y2] = P(g, t, rs, k); c.moveTo(x1, y1); c.lineTo(x2, y2); [x1, y1] = P(g, 0, t, k); [x2, y2] = P(g, rs, t, k); c.moveTo(x1, y1); c.lineTo(x2, y2); }
          c.stroke();
          const ix = Math.min(n - 1, Math.floor(mx / L.um)), iy = Math.min(n - 1, Math.floor(my / L.um));
          if (step === 2 && (RM || k - 1 === st.level)) {   // the square's 3 x 3 neighbourhood while building up
            c.strokeStyle = rgb(col, 0.6); c.lineWidth = 1;
            for (let a2 = -1; a2 <= 1; a2++) for (let b2 = -1; b2 <= 1; b2++) if ((a2 || b2) && ix + a2 >= 0 && iy + b2 >= 0 && ix + a2 < n && iy + b2 < n) { quadPath(c, g, (ix + a2) * L.um, (iy + b2) * L.um, L.um, k); c.stroke(); }
          }
          if (step === 3) {                         // readout: the 2 x 2 nearest squares, bilinear weights
            for (const [sx, sy, w] of stencil(mx, my, L.um, [0, 0])) {
              if (sx < 0 || sy < 0 || sx >= n || sy >= n) continue;
              quadPath(c, g, sx * L.um, sy * L.um, L.um, k); c.strokeStyle = rgb(col, 0.35 + 0.65 * w); c.lineWidth = 0.8 + 2.4 * w; c.stroke();
            }
          } else if (e >= 0.99 || (step === 1 && k === 1)) { quadPath(c, g, ix * L.um, iy * L.um, L.um, k); c.strokeStyle = "rgba(255,255,255,0.95)"; c.lineWidth = 1.8; c.stroke(); }
        }
        const [lx, ly] = P(g, 0, rs, k);
        c.fillStyle = `rgba(233,235,241,${0.35 + 0.6 * e})`; c.fillText(labels[k], Math.max(4, lx - 4), ly - 6);
      }
      // lines between the molecule and its squares: going up while building, coming back down in the readout
      const [ax, ay] = P(g, mx, my, 0);
      if (step === 1 || step === 2) {
        const top = step === 1 ? 1 : RM ? LV.length : st.level + 1;
        c.setLineDash([3, 3]); c.strokeStyle = "rgba(255,255,255,0.7)"; c.lineWidth = 1;
        for (let k = 1; k <= top; k++) { const L = LV[k - 1], cxs = (Math.floor(mx / L.um) + 0.5) * L.um, cys = (Math.floor(my / L.um) + 0.5) * L.um, [x, y] = P(g, Math.min(cxs, rs), Math.min(cys, rs), k); c.beginPath(); c.moveTo(ax, ay); c.lineTo(x, y); c.stroke(); }
        c.setLineDash([]);
      } else if (step === 3) {
        for (let k = 1; k <= LV.length; k++) {
          const L = LV[k - 1];
          for (const [sx, sy, w] of stencil(mx, my, L.um, [0, 0])) {
            if (sx < 0 || sy < 0 || sx >= L.n || sy >= L.n) continue;
            const [x, y] = P(g, (sx + 0.5) * L.um, (sy + 0.5) * L.um, k);
            c.strokeStyle = rgb(LVCOL[k - 1], 0.25 + 0.65 * w); c.lineWidth = 0.6 + 2 * w; c.beginPath(); c.moveTo(x, y); c.lineTo(ax, ay); c.stroke();
          }
        }
      }
      const col = [r.RGB[3 * i0], r.RGB[3 * i0 + 1], r.RGB[3 * i0 + 2]];
      c.fillStyle = rgb(col); c.strokeStyle = "#fff"; c.lineWidth = 2; c.beginPath(); c.arc(ax, ay, step === 4 ? 6.5 : 4.5, 0, 7); c.fill(); c.stroke();
      if (view === "stack") {
        const leg = step === 0 ? `<span><i style="background:#8fd8ff"></i>up to 8 molecules within 15 µm</span><span>upper planes: Laminar's squares, coloured by their summed arrows</span>`
          : step === 1 ? `<span><i style="background:${rgb(LVCOL[0])}"></i>16 µm squares; white: the chosen molecule's square</span>`
          : step === 2 ? LV.map((l, k) => `<span${RM || k <= st.level ? "" : ' style="opacity:.45"'}><i style="background:${rgb(LVCOL[k])}"></i>${l.um} µm</span>`).join("") + `<span style="color:var(--muted)">… up to 1,024 µm</span>`
          : step === 3 ? `<span>outline and line width: the readout weight of each of the 2 × 2 nearest squares at 16, 32, 64 and 128 µm</span>`
          : `<span>the molecule's own signal plus what it read: its arrow (its colour)</span>`;
        if (legend.innerHTML !== leg) legend.innerHTML = leg;
      }
    });
    const pickStack = (x, y) => {                   // invert the projection onto the molecule plane
      const g = geo(stk), d1 = (x - g.cx) / g.a, d2 = (y - g.base) / g.b, u = (d1 + d2) / 2, v = (d2 - d1) / 2;
      return u < -8 || v < -8 || u > rs + 8 || v > rs + 8 ? -1 : nearest(u, v);
    };
    bindPointer(sHost, handlers(pickStack));
    const fFlat = $q("#xp2-flatfig"), fStack = $q("#xp2-stackfig"), vbox = $q("#xp2-view");
    const setView = v => { view = v; fFlat.hidden = v !== "flat"; fStack.hidden = v !== "stack"; legend.innerHTML = ""; redraw(); };
    if (vbox && fFlat && fStack) {
      if (innerWidth < 640) for (const b of $all("[role=radio]", vbox)) b.setAttribute("aria-checked", String(b.dataset.v === "flat"));
      radio(vbox, setView);
      setView($q('[aria-checked="true"]', vbox).dataset.v);
    }
  }
  let last = 0;
  const loop = now => {
    if (st.step !== 2 && st.step !== 4) return false;
    if (!onScreen(view === "stack" ? sHost : host)) { last = now; return true; }
    if (now - last > (st.step === 2 ? 1100 : 900)) { last = now; if (st.step === 2) st.level = (st.level + 1) % 4; else st.place = (st.place + 1) % 8; redraw(); }
    return true;
  };
  tabs($q("#xp2-steps"), $q("#xp2-text"), i => { if (st.pinned) recentre(); st.step = i; st.level = 0; st.place = 0; last = performance.now(); redraw(); if (i === 2 || i === 4) animate(loop); });
}

// ---------------------------------------------------------------- 3 · arrows to maps and search
function x3() {
  const d = D.detail, ds = D.discs, [wx, wy, ws] = d.win, vx = ds.x - wx, vy = ds.y - wy;
  const st = { r: 0, rDraw: ds.discs[0].r };
  const inDisc = i => (d.X[i] - vx) ** 2 + (d.Y[i] - vy) ** 2 <= st.rDraw * st.rDraw;
  const glob = Globe($q("#xp3-globe"), d.S3, d.RGB);
  glob.yaw = -0.4; glob.pitch = 0.3;
  glob.emph = i => (inDisc(i) ? 1 : 0);
  const sw = $q("#xp3-sw");
  const setR = () => {
    const c = ds.discs[st.r];
    glob.arrows = [{ v: c.s3, c: c.rgb, w: 4, label: "sum" }];
    sw.innerHTML = `<span class="s"><span class="c" style="background:${rgb(c.rgb)}"></span><span>sum of ${nf(c.molecules)} arrows<small>${c.r} µm disc, this page</small></span></span><span class="eq">≈</span><span class="s"><span class="c" style="background:${rgb(c.map_rgb_soft_disc)}"></span><span>explorer's ${c.r} µm map<small>cosine ${c.cos_to_map.toFixed(3)}</small></span></span>`;
    tis.req(); glob.s.req();
  };
  const tis = surface($q("#xp3-tissue"), s => {
    const c = s.ctx, k = s.w / ws, rad = cl(0.55 * k, 1, 3);
    c.fillStyle = "#050608"; c.fillRect(0, 0, s.w, s.h);
    for (let i = 0; i < d.n; i++) {
      const on = inDisc(i);
      c.fillStyle = rgb([d.RGB[3 * i], d.RGB[3 * i + 1], d.RGB[3 * i + 2]], on ? 1 : 0.16);
      c.beginPath(); c.arc(d.X[i] * k, d.Y[i] * k, on ? rad * 1.15 : rad, 0, 7); c.fill();
    }
    c.strokeStyle = "rgba(255,255,255,0.85)"; c.setLineDash([4, 4]); c.lineWidth = 1.3; c.beginPath(); c.arc(vx * k, vy * k, st.rDraw * k, 0, 7); c.stroke(); c.setLineDash([]);
    c.strokeStyle = rgb(QCOL); c.lineWidth = 2; c.beginPath(); c.arc(vx * k, vy * k, 4, 0, 7); c.stroke();
    scaleBar(c, s, k, 20);
  });
  radio($q("#xp3-r"), v => {
    const from = st.rDraw, to = ds.discs[+v].r, t0 = performance.now(); st.r = +v;
    if (RM) { st.rDraw = to; setR(); return; }
    animate(now => { const t = cl((now - t0) / 380, 0, 1), e = t * t * (3 - 2 * t); st.rDraw = from + (to - from) * e; tis.req(); glob.s.req(); if (t >= 1) { setR(); return false; } return true; });
    setR();
  });
  setR();

  // Find similar
  const sr = D.search, N = sr.N, step = sr.step, sim = sr.SIM, al = sr.ALPHA;
  const stS = { show: "sim", at: null };
  const off = document.createElement("canvas"); off.width = N; off.height = N;
  const ox = off.getContext("2d"), im = ox.createImageData(N, N);
  for (let k = 0; k < N * N; k++) {
    if (sim[k] === -128) continue;
    const c = ramp(sim[k] / 127), a = al[k] / 255;
    im.data[4 * k] = c[0] * a; im.data[4 * k + 1] = c[1] * a; im.data[4 * k + 2] = c[2] * a; im.data[4 * k + 3] = 255;
  }
  ox.putImageData(im, 0, 0);
  const mapImg = new Image(); mapImg.src = "data/explainers/map14.webp";
  const vessels = sr.cells.filter(c => c.vessel);
  const map = surface($q("#xp3-map"), s => {
    const c = s.ctx, k = s.w / 500;
    c.fillStyle = "#050608"; c.fillRect(0, 0, s.w, s.h);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
    if (stS.show === "sim") { if (off.width && off.height) c.drawImage(off, 0, 0, s.w, s.h); }
    else if (mapImg.complete && mapImg.naturalWidth) c.drawImage(mapImg, 0, 0, s.w, s.h);
    c.lineWidth = 1.2;
    for (const v of vessels) { c.strokeStyle = "rgba(255,255,255,0.75)"; c.beginPath(); c.arc(v.x * k, v.y * k, 4.2, 0, 7); c.stroke(); }
    c.strokeStyle = rgb(QCOL); c.lineWidth = 2.2; c.beginPath(); c.arc(sr.x * k, sr.y * k, 7.5, 0, 7); c.stroke();
    if (stS.at) {
      const [x, y] = stS.at; c.strokeStyle = "#fff"; c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(x * k - 9, y * k); c.lineTo(x * k + 9, y * k); c.moveTo(x * k, y * k - 9); c.lineTo(x * k, y * k + 9); c.stroke();
      c.beginPath(); c.arc(x * k, y * k, 14 * k, 0, 7); c.setLineDash([3, 3]); c.stroke(); c.setLineDash([]);
    }
    scaleBar(c, s, k, 100);
  });
  mapImg.onload = () => map.req();
  const simAt = (x, y) => { const gx = cl(Math.floor(x / step), 0, N - 1), gy = cl(Math.floor(y / step), 0, N - 1), v = sim[gy * N + gx]; return v === -128 ? null : v / 127; };
  const dial = $q("#xp3-dial"), read = $q("#xp3-read");
  const NS = "http://www.w3.org/2000/svg";
  const el = (t, a, parent = dial) => { const e = document.createElementNS(NS, t); for (const k in a) e.setAttribute(k, a[k]); parent.append(e); return e; };
  const CX = 120, CY = 118, R = 92;
  const pt = (deg, rr = R) => [CX + rr * Math.cos((deg * Math.PI) / 180), CY - rr * Math.sin((deg * Math.PI) / 180)];
  el("path", { d: `M${CX - R},${CY} A${R},${R} 0 0 1 ${CX + R},${CY}`, fill: "none", stroke: "#2a3142", "stroke-width": 1.5 });
  for (const [a, lab] of [[0, "1"], [60, "0.5"], [90, "0"], [120, "−0.5"], [180, "−1"]]) {
    const [x1, y1] = pt(a, R), [x2, y2] = pt(a, R + 6), [tx, ty] = pt(a, R + 16);
    el("line", { x1, y1, x2, y2, stroke: "#5d6476", "stroke-width": 1 });
    const t = el("text", { x: tx, y: ty + 3.5, "text-anchor": "middle" }); t.textContent = lab;
  }
  const wedge = el("path", { fill: "rgba(159,224,192,0.14)", stroke: "none" });
  const armA = el("line", { x1: CX, y1: CY, stroke: rgb(QCOL), "stroke-width": 3, "stroke-linecap": "round" });
  const armB = el("line", { x1: CX, y1: CY, stroke: "#fff", "stroke-width": 3, "stroke-linecap": "round" });
  const big = el("text", { x: CX, y: CY + 46, "text-anchor": "middle", class: "big" });
  const mid = el("text", { x: CX, y: CY + 66, "text-anchor": "middle", class: "mid" });
  const [ax, ay] = pt(0, R - 4); armA.setAttribute("x2", ax); armA.setAttribute("y2", ay);
  const la = el("text", { x: CX + R - 4, y: CY + 16, "text-anchor": "end" }); la.textContent = "vessel cell";
  const lb = el("text", { "text-anchor": "middle" });
  const setDial = s => {
    if (s == null) { armB.setAttribute("opacity", 0); wedge.setAttribute("d", ""); big.textContent = "–"; mid.textContent = "too few molecules"; lb.textContent = ""; return; }
    const a = (Math.acos(cl(s, -1, 1)) * 180) / Math.PI, [bx, by] = pt(a, R - 4), [lx, ly] = pt(Math.min(a + 10, 172), R - 20);
    armB.setAttribute("opacity", 1); armB.setAttribute("x2", bx); armB.setAttribute("y2", by);
    const [ex, ey] = pt(a, 44); wedge.setAttribute("d", `M${CX},${CY} L${CX + 44},${CY} A44,44 0 0 0 ${ex},${ey} Z`);
    big.textContent = sgn(s); mid.textContent = `${Math.round(a)}° apart`;
    lb.setAttribute("x", lx); lb.setAttribute("y", ly); lb.textContent = a < 22 ? "" : "here";
  };
  const point = (x, y, label) => {
    stS.at = [cl(x, 0, 499.9), cl(y, 0, 499.9)]; const s = simAt(...stS.at); setDial(s); map.req();
    read.innerHTML = s == null ? `<span><span class="k">at</span>${stS.at[0].toFixed(0)}, ${stS.at[1].toFixed(0)} µm</span><span class="dim">too few molecules here to describe</span>`
      : `<span><span class="k">${label || "at"}</span>${label ? "" : `${stS.at[0].toFixed(0)}, ${stS.at[1].toFixed(0)} µm`}</span><span><span class="k">similarity</span><b>${sgn(s)}</b></span><span><span class="k">angle</span>${Math.round((Math.acos(cl(s, -1, 1)) * 180) / Math.PI)}°</span>`;
  };
  const nearV = vessels.slice().sort((a, b) => (a.x - sr.x) ** 2 + (a.y - sr.y) ** 2 - ((b.x - sr.x) ** 2 + (b.y - sr.y) ** 2))[0];
  const rest = () => (nearV ? point(nearV.x, nearV.y, `nearest other vessel cell (${ONE[nearV.group]}), ${Math.round(Math.hypot(nearV.x - sr.x, nearV.y - sr.y))} µm away:`) : setDial(null));
  bindPointer($q("#xp3-map"), {
    move: (x, y) => { const k = map.w / 500; const v = vessels.find(o => (o.x * k - x) ** 2 + (o.y * k - y) ** 2 < 49); v ? point(v.x, v.y, `vessel cell (${ONE[v.group]}):`) : point(x / k, y / k); },
    down: (x, y) => { const k = map.w / 500; point(x / k, y / k); },
    leave: rest,
    key: e => {
      const v = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key]; if (!v) return false;
      const m = e.shiftKey ? 5 : 1, [x, y] = stS.at || [sr.x, sr.y]; point(x + v[0] * m, y + v[1] * m); return true;
    },
  });
  radio($q("#xp3-show"), v => { stS.show = v; $q("#xp3-mapcap").textContent = v === "sim" ? "Similarity of every place to the vessel cell (ring)" : "The explorer's 14 µm map of the same square"; map.req(); });
  $q("#xp3-ramp").style.background = typeof RAMP !== "undefined" ? `linear-gradient(90deg, ${RAMP.map(([t, c]) => `${rgb(c)} ${t * 100}%`).join(", ")})` : "linear-gradient(90deg,#161430,#fdec8c)";
  rest();
}

// ---------------------------------------------------------------- 4 · our study
function x4() {
  const co = D.cohort, read = $q("#xp4-read");
  // cohort grid: one column per donor (no CAA, then CAA), rows upper-1, upper-2, deep-1, deep-2
  const box = $q("#xp4-cohort"), byD = {};
  for (const t of co.tiles) (byD[t.donor] = byD[t.donor] || { g: t.caa_group, score: t.caa_score, t: {} }).t[t.tile] = t;
  const ctrl = Object.keys(byD).filter(k => byD[k].g !== "CAA").sort(), caa = Object.keys(byD).filter(k => byD[k].g === "CAA").sort();
  const ROWS = ["upper-1", "upper-2", "deep-1", "deep-2"];
  let html = `<span class="gh ctrl" style="grid-column:2/span ${ctrl.length};grid-row:1">No CAA · ${ctrl.length}</span><span class="gh caa" style="grid-column:${ctrl.length + 3}/span ${caa.length};grid-row:1">CAA · ${caa.length}</span>`;
  ROWS.forEach((rw, ri) => { html += `<span class="rh" style="grid-column:1;grid-row:${ri + 2}">${rw.replace("-", " ")}</span>`; });
  const col = (dn, ci) => {
    const o = byD[dn], cls = o.g === "CAA" ? "caa" : "ctrl";
    ROWS.forEach((rw, ri) => {
      const t = o.t[rw];
      html += t ? `<button type="button" aria-pressed="false" class="tl ${cls} ${t.depth}${t.name === D.square ? " ours" : ""}" style="grid-column:${ci};grid-row:${ri + 2}" data-name="${t.name}" aria-label="Donor ${dn}, ${t.depth} cortex square ${rw.split("-")[1]}, ${t.caa_score === "Not identified" ? "no CAA" : "CAA " + t.caa_score.toLowerCase()}"></button>`
        : `<span style="grid-column:${ci};grid-row:${ri + 2}"></span>`;
    });
    html += `<span class="dn" style="grid-column:${ci};grid-row:6" title="${dn}">${dn.slice(1)}</span>`;
  };
  ctrl.forEach((dn, i) => col(dn, i + 2)); caa.forEach((dn, i) => col(dn, ctrl.length + 3 + i));
  // narrow screens: two blocks (no CAA | CAA), one row per donor, so every square is a 24 px+ target
  let nar = "";
  for (const [list, cls, lab] of [[ctrl, "ctrl", "No CAA"], [caa, "caa", "CAA"]]) {
    nar += `<div class="nb"><span class="gh ${cls}">${lab} · ${list.length}</span><span></span><span class="nh">u1</span><span class="nh">u2</span><span class="nh">d1</span><span class="nh">d2</span>`;
    for (const dn of list) {
      nar += `<span class="nd" title="${dn}">${dn.slice(1).replace(".33.", "-")}</span>`;
      for (const rw of ROWS) { const t = byD[dn].t[rw]; nar += t ? `<button type="button" aria-pressed="false" class="tl ${cls} ${t.depth}${t.name === D.square ? " ours" : ""}" data-name="${t.name}" aria-label="Donor ${dn}, ${t.depth} cortex square ${rw.split("-")[1]}, ${t.caa_score === "Not identified" ? "no CAA" : "CAA " + t.caa_score.toLowerCase()}"></button>` : "<span></span>"; }
    }
    nar += "</div>";
  }
  box.innerHTML = `<div class="cw">${html}</div><div class="cn">${nar}</div>`;
  const tileBy = Object.fromEntries(co.tiles.map(t => [t.name, t]));
  const where = xWhere();
  const show = name => {
    if (where) where(name);
    if (!name) { read.innerHTML = `<span class="dim">${TAP ? "Tap" : "Point at"} a square. Bright: upper cortex; faint: deep cortex; outlined: the square used in these explainers.</span>`; return; }
    const t = tileBy[name];
    read.innerHTML = `<span><span class="k">donor</span><b>${t.donor}</b></span><span>${t.caa_score === "Not identified" ? "no CAA" : `CAA ${t.caa_score.toLowerCase()}`}</span><span>${t.depth} cortex, square ${t.tile.split("-")[1]}</span><span><span class="k">depth-match distance</span>${t.profile_distance.toFixed(3)}</span>${name === D.square ? '<span class="k">used in these explainers</span>' : ""}`;
  };
  // hover or focus previews a square; click / tap / Enter pins it (again to unpin); leaving returns to the pinned one
  let pinned = null;
  const pin = name => {
    pinned = pinned === name ? null : name;
    for (const t of $all(".tl[data-name]", box)) t.setAttribute("aria-pressed", String(t.dataset.name === pinned));
    show(pinned);
  };
  for (const b of $all(".tl[data-name]", box)) {
    b.addEventListener("mouseenter", () => show(b.dataset.name)); b.addEventListener("focus", () => show(b.dataset.name));
    b.addEventListener("blur", () => show(pinned));
    b.addEventListener("click", () => pin(b.dataset.name));
  }
  box.addEventListener("mouseleave", () => show(pinned)); show(null);

  // bands
  const bd = D.bands, V = bd.vessels, [bx0, by0] = bd.origin, view = [-40, -40, 580];
  const BAND_COL = [hex("#ff8fc4"), hex("#8fd8ff"), hex("#4a5470")], grpOf = b => (b === 0 ? 0 : b <= 2 ? 1 : 2);
  const gsum = [bd.groups.vessel.rgb, bd.groups.niche.rgb, bd.groups.far.rgb];
  const img = new Image(); img.src = "data/explainers/cells.webp";
  const st = { step: 0, grow: 1 };
  const host = $q("#xp4-bands");
  const sfc = surface(host, s => {
    const c = s.ctx, k = s.w / view[2], X = x => (x - view[0]) * k, Y = y => (y - view[1]) * k;
    c.fillStyle = "#050608"; c.fillRect(0, 0, s.w, s.h);
    if (img.complete && img.naturalWidth) { c.globalAlpha = st.step >= 2 ? 0.35 : 0.85; c.drawImage(img, X(0), Y(0), 500 * k, 500 * k); c.globalAlpha = 1; }
    c.strokeStyle = "rgba(233,235,241,0.5)"; c.lineWidth = 1; c.strokeRect(X(0) + 0.5, Y(0) + 0.5, 500 * k - 1, 500 * k - 1);
    if (st.step >= 1) {
      for (const b of bd.table) {           // 16 um bins: [ix, iy, band] from the grid origin

        const x = X(bx0 + b[0] * 16), y = Y(by0 + b[1] * 16), w = 16 * k;
        if (st.step >= 2) { const g = grpOf(b[2]); c.fillStyle = rgb(st.step === 3 ? gsum[g] : BAND_COL[g], st.step === 3 ? 0.9 : g === 2 ? 0.5 : 0.66); c.fillRect(x, y, w, w); }
        c.strokeStyle = "rgba(5,6,8,0.65)"; c.lineWidth = 0.6; c.strokeRect(x, y, w, w);
      }
      c.strokeStyle = "rgba(233,235,241,0.75)"; c.setLineDash([5, 4]); c.strokeRect(X(50), Y(50), 400 * k, 400 * k); c.setLineDash([]);
    }
    if (st.step === 1) {
      for (const [R, col] of [[64 * st.grow, "rgba(143,216,255,0.5)"], [16 * st.grow, "rgba(255,143,196,0.85)"]]) {
        c.strokeStyle = col; c.lineWidth = 1;
        for (const v of V) { c.beginPath(); c.arc(X(v[0]), Y(v[1]), R * k, 0, 7); c.stroke(); }
      }
    }
    for (const v of V) {
      c.fillStyle = "#ff8fc4"; c.strokeStyle = "#050608"; c.lineWidth = 1.2;
      c.beginPath(); c.arc(X(v[0]), Y(v[1]), st.step >= 2 ? 2.6 : 3.6, 0, 7); c.fill(); c.stroke();
    }
    const kk = s.w / view[2]; c.fillStyle = "rgba(233,235,241,0.6)"; c.font = "10.5px Cascadia Mono, Consolas, monospace"; c.textAlign = "left";
    if (st.step >= 1) c.fillText("analysed 400 µm", X(50) + 4, Y(50) - 5);
    scaleBar(c, s, kk, 100);
  });
  img.onload = () => sfc.req();
  const swb = $q("#xp4-sw");
  tabs($q("#xp4-steps"), $q("#xp4-text"), i => {
    st.step = i;
    swb.innerHTML = i === 3 ? [["vessel cell", "vessel"], ["niche", "niche"], ["far", "far"]].map(([lab, key]) => `<span class="s"><span class="c" style="background:${rgb(bd.groups[key].rgb)}"></span><span>${lab}<small>${nf(bd.groups[key].bins)} squares, ${nf(bd.groups[key].molecules)} molecules</small></span></span>`).join("")
      : i === 2 ? `<span class="s"><span class="band-dot b0"></span>vessel cell 0–16 µm</span><span class="s"><span class="band-dot b1"></span>niche 16–64 µm</span><span class="s"><span class="band-dot b2"></span>far ≥ 64 µm</span>` : "";
    if (i === 1 && !RM) { const t0 = performance.now(); st.grow = 0; animate(now => { st.grow = cl((now - t0) / 1400, 0, 1); sfc.req(); return st.grow < 1 && st.step === 1; }); }
    else st.grow = 1;
    sfc.req();
  });

  // label shuffle (procedure only: no data drawn)
  const sh = $q("#xp4-shuffle"), donors = [...ctrl, ...caa], truth = donors.map(dn => byD[dn].g === "CAA");
  let labels = truth.slice(), count = 0;
  const arrow = `<svg viewBox="0 0 22 22" aria-hidden="true"><path d="M4 16 L16 6" stroke="#b4b9c6" stroke-width="1.6" stroke-linecap="round"/><path d="M11 5.5 L16.6 5.4 L16.5 11" fill="none" stroke="#b4b9c6" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const paint = () => {
    sh.innerHTML = donors.map((dn, i) => `<div class="ch ${labels[i] ? "caa" : "ctrl"}" title="${dn}">${arrow}<b>${dn.slice(1, 3)}.${dn.slice(-3)}</b><span class="lab">${labels[i] ? "CAA" : "no CAA"}</span></div>`).join("");
  };
  paint();
  const go = $q("#xp4-go"), cnt = $q("#xp4-count");
  go.addEventListener("click", () => {
    if (count >= 1 && go.dataset.reset) { labels = truth.slice(); count = 0; delete go.dataset.reset; go.textContent = "Shuffle the labels"; cnt.textContent = "The real labels"; paint(); return; }
    for (let a = labels.length - 1; a > 0; a--) { const b = Math.floor(Math.random() * (a + 1)); [labels[a], labels[b]] = [labels[b], labels[a]]; }
    count++; paint();
    cnt.textContent = `Shuffle ${count} of 9,999: still 10 CAA and 8 no-CAA labels, now on different donors`;
    if (count >= 3) { go.dataset.reset = "1"; go.textContent = "Back to the real labels"; }
  });
}

// ---------------------------------------------------------------- where in the brain (v3 page): section + depth
// Section outlines: 100 um cells from each section's tiles\grid50.npz (build_v3.py): 0 none, 1 tissue, 2 white-matter-like.
let WHERE = null, V3 = null, v3p = null;
const getJSON = url => (window.__get ? window.__get(url) : fetch(url).then(r => { if (!r.ok) throw new Error(`${url} returned ${r.status}`); return r.json(); }));
const loadV3 = () => v3p || (v3p = getJSON("data/explainers/v3.json").then(j => { V3 = j; if (D) D.v3 = j; return j; }));
function whereData() {
  if (WHERE || !V3) return WHERE;
  const W = V3.where, byName = {};
  for (const sec of W.sections) {
    const b = dec(sec.grid, Uint8Array), n = sec.nx * sec.ny, code = new Uint8Array(n);
    for (let i = 0; i < n; i++) code[i] = (b[i >> 2] >> ((i & 3) * 2)) & 3;
    const off = document.createElement("canvas"); off.width = sec.nx; off.height = sec.ny;
    const ox = off.getContext("2d"), im = ox.createImageData(sec.nx, sec.ny);
    for (let i = 0; i < n; i++) if (code[i]) { const c = code[i] === 2 ? [58, 74, 104] : [92, 96, 108]; im.data.set([c[0], c[1], c[2], 255], 4 * i); }
    ox.putImageData(im, 0, 0); sec.img = off;
    for (const t of sec.tiles) byName[t.name] = { sec, t };
  }
  WHERE = { W, byName };
  return WHERE;
}
// draw one section into a 2D context of w x h CSS px with its squares; the named one outlined in white
function secFit(w, h, sec, small) {
  const pad = small ? 6 : 10, wum = sec.nx * sec.cell, hum = sec.ny * sec.cell;
  const k = Math.min((w - 2 * pad) / wum, (h - 2 * pad - (small ? 0 : 16)) / hum);
  return { k, wum, hum, ox: (w - wum * k) / 2, oy: (h - (small ? 0 : 16) - hum * k) / 2 };
}
function drawSection(c, w, h, sec, hi, small) {
  const { k, wum, hum, ox, oy } = secFit(w, h, sec, small);
  c.fillStyle = "#050608"; c.fillRect(0, 0, w, h);
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high"; c.drawImage(sec.img, ox, oy, wum * k, hum * k);
  const gc = sec.caa_group === "CAA" ? [255, 184, 102] : [121, 224, 200];
  for (const t of sec.tiles) {
    const x = ox + (t.x - sec.x0) * k, y = oy + (t.y - sec.y0) * k, s = Math.max(3, 500 * k), on = t.name === hi;
    c.fillStyle = rgb(gc, t.depth === "upper" ? 0.55 : 0.28); c.fillRect(x, y, s, s);
    c.strokeStyle = on ? "#fff" : rgb(gc, 0.95); c.lineWidth = on ? 2 : 1; c.strokeRect(x + 0.5, y + 0.5, s - 1, s - 1);
    if (!small) { c.font = "10px IBM Plex Mono, Cascadia Mono, Consolas, monospace"; c.textAlign = "left"; c.fillStyle = on ? "#fff" : "rgba(233,235,241,0.7)"; c.fillText(t.tile.replace("upper-", "u").replace("deep-", "d"), x + s + 3, y + 9); }
  }
  if (!small) scaleBar(c, { w, h }, k, 1000);
}
function xWhere() {
  const box = $q("#xp4-where"), wd = whereData(); if (!box || !wd) return null;
  const cap = $q("#xp4-seccap"), up = $q("#xp4-band-up"), dp = $q("#xp4-band-dp");
  let cur = wd.byName[D.square];
  const sfc = surface($q("#xp4-sec"), s => drawSection(s.ctx, s.w, s.h, cur.sec, cur.t.name, false));
  return name => {
    cur = wd.byName[name] || wd.byName[D.square]; sfc.req();
    const g = cur.sec.caa_group === "CAA" ? `CAA ${cur.sec.caa_score.toLowerCase()}` : "no CAA";
    cap.textContent = `Donor ${cur.sec.donor} (${g}): the slice as imaged, with its ${cur.sec.tiles.length} squares; white: ${cur.t.depth} square ${cur.t.tile.split("-")[1]}. Blue: white-matter-like tissue.`;
    up.classList.toggle("on", cur.t.depth === "upper"); dp.classList.toggle("on", cur.t.depth === "deep");
  };
}
// the explorer's small locator (v3 page): draw the section of square `name` into `canvas`, return a caption
window.__where = {
  draw(canvas, name) {
    const wd = whereData(); if (!wd || !wd.byName[name]) return "";
    const { sec, t } = wd.byName[name], r = canvas.getBoundingClientRect(); if (!r.width) return "";
    const dpr = Math.min(2, devicePixelRatio || 1); canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    const c = canvas.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0); drawSection(c, r.width, r.height, sec, name, true);
    return `${t.depth === "upper" ? "Upper" : "Deep"} square ${t.tile.split("-")[1]} of donor ${sec.donor}'s slice (outlined). Upper squares sit mostly in layers 2/3, deep squares in layers 5 and 6.`;
  },
  // the squares of square `name`'s slice as drawn in `canvas` (CSS px): centre, drawn size, label parts
  tiles(canvas, name) {
    const wd = whereData(); if (!wd || !wd.byName[name]) return [];
    const { sec } = wd.byName[name], r = canvas.getBoundingClientRect(); if (!r.width) return [];
    const { k, ox, oy } = secFit(r.width, r.height, sec, true);
    return sec.tiles.map(t => { const s = Math.max(3, 500 * k); return { name: t.name, depth: t.depth, n: t.tile.split("-")[1], donor: sec.donor, group: sec.caa_group,
      cx: ox + (t.x - sec.x0) * k + s / 2, cy: oy + (t.y - sec.y0) * k + s / 2, s }; });
  },
  ready: () => !!whereData(),
  load: () => loadV3().then(() => !!whereData()),
};

// ---------------------------------------------------------------- numbers printed in index.html
function numbers() {
  const gp = D.gene_pair, ch = D.check, ds = D.discs, sr = D.search, co = D.cohort, bd = D.bands;
  const d14 = ds.discs.find(x => x.r === 14);
  const N = {
    "gene_pair.gene": gp.gene, "gene_pair.place_a": ONE[gp.groups[0]], "gene_pair.place_b": ONE[gp.groups[1]],
    "gene_pair.angle_deg": `${Math.round(gp.angle_deg)}°`, "gene_pair.within_a": `${Math.round(gp.within_deg[0])}°`, "gene_pair.within_b": `${Math.round(gp.within_deg[1])}°`, "gene_pair.dist": `${Math.round(gp.dist_um)} µm`, "gene_pair.random": `${Math.round(gp.random_pair_median_deg)}°`,
    "check.cos_min": (Math.floor(Math.min(ch.run_vs_study_bin_cos_min, ch.vectors_vs_bins_cos_min) * 1e6) / 1e6).toFixed(6), "check.bins": nf(ch.bins),
    "detail.fid": D.detail.fidelity.colour_basis_r.toFixed(2), "detail.share": `${Math.round(100 * D.detail.fidelity.colour_basis_share_of_length)}%`,
    "discs.what": ONE[ds.group], "discs.r14": "14 µm", "discs.n14": nf(d14.molecules), "discs.cos14": d14.cos_to_map.toFixed(3),
    "search.vessel_n": nf(sr.vessel_n), "search.vessel_mean": sgn(sr.vessel_mean), "search.non_vessel_n": nf(sr.non_vessel_n), "search.non_vessel_mean": sgn(sr.non_vessel_mean),
    "cohort.donors": nf(co.donors), "cohort.caa_donors": nf(co.caa_donors), "cohort.control_donors": nf(co.control_donors), "cohort.squares": nf(co.squares),
    "cohort.split": `${co.upper} from upper and ${co.deep} from deep cortex`,
    "bands.vessels_in_square": nf(bd.vessels_in_square), "bands.bins_total": nf(bd.bins_total),
    "bands.g_vessel": nf(bd.groups.vessel.bins), "bands.g_niche": nf(bd.groups.niche.bins), "bands.g_far": nf(bd.groups.far.bins),
  };
  if (D.v3) {
    const W = D.v3.where, T = W.targets, L = W.layers, f2 = a => a.map(v => v.toFixed(2)).join(" : ");
    const pct = (b, k) => { const c = L[b].cells_by_layer, t = Object.values(c).reduce((x, y) => x + y, 0); return `${Math.round(100 * (c[k] || 0) / t)}%`; };
    Object.assign(N, { "where.up": f2(T.upper), "where.dp": f2(T.deep), "where.up_l23": pct("upper", "L2/3"), "where.up_l1": pct("upper", "L1"),
      "where.dp_l6": pct("deep", "L6"), "where.dp_l5": pct("deep", "L5"), "where.dp_l4": pct("deep", "L4"),
      "where.up_sq": `${L.upper.squares_with_layers} of ${L.upper.squares}`, "where.dp_sq": `${L.deep.squares_with_layers} of ${L.deep.squares}`,
      "where.up_depth": `${nf(Math.round(L.upper.depth_below_pia_um_p10_p50_p90[1] / 10) * 10)} µm`, "where.dp_depth": `${nf(Math.round(L.deep.depth_below_pia_um_p10_p50_p90[1] / 10) * 10)} µm` });
  }
  for (const el of $all("#how [data-n]")) {
    const k = el.dataset.n; if (!(k in N)) { console.warn(`explainers: no value for ${k}`); continue; }
    if (el.textContent !== String(N[k])) { console.warn(`explainers: "${k}" printed "${el.textContent}", data says "${N[k]}" (corrected)`); el.textContent = N[k]; }
  }
  return N;
}

async function boot() {
  const [d0, v3] = await Promise.all([getJSON("data/explainers/explainers.json"),
    document.querySelector("#xp2-stack, #xp4-where") ? loadV3().catch(err => { console.error(err); return null; }) : null]);
  D = d0; if (v3) D.v3 = v3;
  const d = D.detail;
  d.X = Float32Array.from(dec(d.x, Uint16Array), v => v / 64); d.Y = Float32Array.from(dec(d.y, Uint16Array), v => v / 64);
  d.GENE = dec(d.gene, Uint8Array); d.GRP = dec(d.grp, Uint8Array); d.RGB = dec(d.rgb, Uint8Array);
  d.S3 = Float32Array.from(dec(d.s3, Int8Array), v => v / 127);
  for (let i = 0; i < d.n; i++) { const a = d.S3[3 * i], b = d.S3[3 * i + 1], c = d.S3[3 * i + 2], l = Math.hypot(a, b, c) || 1; d.S3[3 * i] = a / l; d.S3[3 * i + 1] = b / l; d.S3[3 * i + 2] = c / l; }
  const g = D.region; g.X = Float32Array.from(dec(g.x, Uint16Array), v => v / 64); g.Y = Float32Array.from(dec(g.y, Uint16Array), v => v / 64); g.RGB = dec(g.rgb, Uint8Array);
  D.search.SIM = dec(D.search.sim, Int8Array); D.search.ALPHA = dec(D.search.alpha, Uint8Array);
  const bb = dec(D.bands.bins, Int8Array); D.bands.BINS = bb; D.bands.table = []; for (let i = 0; i < bb.length / 3; i++) D.bands.table.push([bb[3 * i], bb[3 * i + 1], bb[3 * i + 2]]);
  numbers();
  for (const [f, id] of [[x1, "xp-1"], [x2, "xp-2"], [x3, "xp-3"], [x4, "xp-4"]]) {
    if (id === "xp-2" && !$q("#xp2-stack")) continue;   // index-v3: figure 2 is the fig-a module (js/fig-a.js)
    try { f(); } catch (err) { console.error(`explainer ${id}:`, err); $q(`#${id} .xp-fig`)?.insertAdjacentHTML("afterbegin", `<p class="xp-fine">This figure could not be drawn (${String(err.message).replace(/[<>&]/g, "")}).</p>`); }
  }
  window.__explainers = { D, numbers };
  document.dispatchEvent(new Event("explainers-ready"));
}
const start = () => boot().catch(err => { console.error(err); for (const f of $all("#how .xp-fig")) f.insertAdjacentHTML("afterbegin", `<p class="xp-fine">These figures could not be loaded. Check your connection and reload the page.</p>`); });
// on index-v3.html ("How it works" marked data-lazy) the figures' data and pictures load only when the section comes near
const host = document.querySelector("#how[data-lazy]");
if (host && "IntersectionObserver" in window) {
  const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: "600px 0px" });
  io.observe(host);
} else start();
})();
