/* fig-a.js · "From close-up to wide view": Laminar's encoder on real SEA-AD molecules, drawn twice and in sync:
   a stack of every square size (left / top) and a flat camera that zooms through them (right / below).
   Generated from viewer/prototypes/figures/{a-data,a1-stack,a2-zoom}.js by build_fig_a.py; edit the prototypes, then rebuild.
   Markup: tools/fragments/fig-a.html (root #fig-a). Styles: css/fig-a.css. Data: data/explainers/{explainers,v3}.json.
   Starts itself when #fig-a comes near the viewport. Only global: window.FigA = {
     onDone(cb)  cb() runs when the six steps have played through; while any callback is registered the figure then
                 stops on step 6 (instead of looping) so the slide's own autoplay can move on
     pause()     stop the step clock        resume()   start it again (ignored under prefers-reduced-motion)
     go(i)       show step i (0-5), paused  ready      Promise, resolves once the figure has drawn
   } */
(() => {
  "use strict";
  const root = document.getElementById("fig-a");
  if (!root) return;
  const SRC = (document.currentScript && document.currentScript.src) || location.href;
  const BASE = root.dataset.base || new URL("../data/explainers/", SRC).href;
  const done = [];
  const HOOK = { api: null, wantPlay: true, queued: [], done: () => { done.slice().forEach(f => { try { f(); } catch (e) { console.error(e); } }); return done.length > 0; } };
  let readyRes; const ready = new Promise(r => { readyRes = r; });
  const call = (name, ...a) => { if (HOOK.api) HOOK.api[name](...a); else { if (name === "pause") HOOK.wantPlay = false; if (name === "resume") HOOK.wantPlay = true; HOOK.queued.push([name, a]); } };
  window.FigA = { onDone: cb => { if (typeof cb === "function") done.push(cb); }, pause: () => call("pause"), resume: () => call("resume"), go: i => call("go", i), ready };
  const ABus = new EventTarget(); ABus.held = false;
  let loadAData;

  function boot() {
    // ---------------------------------------------------------------- data (same files as the live explainers)
// Shared real data for the "close-up to wide view" prototypes (A1-A3). Same files the live explainers read.
// window.loadAData() -> Promise<{
//   rs: 256,                       region size, µm (region = square x 180-436, y 0-256 µm; donor H20.33.001 upper-1, no CAA)
//   mol: { n, X, Y, RGB, D, BAND } molecules in region coords (µm); RGB = Laminar colour of each molecule's own arrow;
//                                  D = distance (µm) to the nearest study vessel point; BAND 0 = 0-16, 1 = 16-64, 2 = >= 64
//   levels: [{ um, n, RGB, count }] Laminar squares of 16/32/64/128/256 µm over the region, each tinted by the colour of
//                                  the summed arrows of the real molecules inside it (count 0 = empty)
//   vessels: [{ x, y }]           the study's vessel points (SEA-AD vessel cells of the whole section) in region coords
//   vcells: [{ x, y, group }]     labelled vessel cells inside the region (endo / peri / vlmc ...)
//   home: { x, y, i }             explainer anchor: endothelial cell 47 and its nearest molecule index
//   bins16: [{ ix, iy, band }]    the study's 16 µm patches of this square (origin bands.origin), for reference
//   raw: explainers.json, v3: v3.json
// }>
(() => {
  const dec = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
  const get = u => window.__get ? window.__get(u) : fetch(u).then(r => { if (!r.ok) throw new Error(u + " " + r.status); return r.json(); });   // page's shared cache when there
  let P = null;
  loadAData = () => P || (P = Promise.all([get(BASE + "explainers.json"), get(BASE + "v3.json")]).then(([D, V3]) => {
    const g = D.region, [rx, ry, rs] = g.win;
    const X = Float32Array.from(dec(g.x, Uint16Array), v => v / 64), Y = Float32Array.from(dec(g.y, Uint16Array), v => v / 64), RGB = dec(g.rgb, Uint8Array);
    const vessels = D.bands.vessels.map(([x, y]) => ({ x: x - rx, y: y - ry }));
    const n = g.n, Dst = new Float32Array(n), BAND = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let best = Infinity;
      for (const v of vessels) { const d = (X[i] - v.x) ** 2 + (Y[i] - v.y) ** 2; if (d < best) best = d; }
      Dst[i] = Math.sqrt(best); BAND[i] = Dst[i] < 16 ? 0 : Dst[i] < 64 ? 1 : 2;
    }
    const vcells = D.search.cells.filter(c => c.vessel).map(c => ({ x: c.x - rx, y: c.y - ry, group: c.group }))
      .concat([{ x: D.discs.x - rx, y: D.discs.y - ry, group: D.discs.group }])
      .filter(c => c.x >= 0 && c.x <= rs && c.y >= 0 && c.y <= rs);
    const hx = D.discs.x - rx, hy = D.discs.y - ry; let hi = 0, hd = Infinity;
    for (let i = 0; i < n; i++) { const d = (X[i] - hx) ** 2 + (Y[i] - hy) ** 2; if (d < hd) { hd = d; hi = i; } }
    const bb = dec(D.bands.bins, Int8Array), bins16 = [];
    for (let i = 0; i < bb.length / 3; i++) bins16.push({ ix: bb[3 * i], iy: bb[3 * i + 1], band: bb[3 * i + 2] });
    const levels = V3.quad.levels.map(l => ({ um: l.um, n: l.n, RGB: dec(l.rgb, Uint8Array), count: l.count }));
    return { rs, origin: [rx, ry], mol: { n, X, Y, RGB, D: Dst, BAND }, levels, vessels, vcells, home: { x: hx, y: hy, i: hi }, bins16, raw: D, v3: V3 };
  }));
})();

    // ---------------------------------------------------------------- the stack (owns the step clock)
// A1 · "From close-up to wide view" as an isometric stack (prototype). Real molecules and Laminar tints from a-data.js.
// The view is the region turned 180° (u = 256 - x, v = 256 - y) so the explainer's vessel cell sits on the near half
// of the stack and is not hidden under the upper planes.
"use strict";
(root => {
const $ = (s, r = root) => r.querySelector(s), $$ = (s, r = root) => [...r.querySelectorAll(s)];
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const cl = (v, a, b) => Math.min(Math.max(v, a), b);
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const soft = (r, g, b, a) => `rgba(${Math.round(r * 0.75 + 46)},${Math.round(g * 0.75 + 46)},${Math.round(b * 0.75 + 50)},${a})`;
const ease = t => 1 - Math.pow(1 - cl(t, 0, 1), 3);
const nf = n => Number(n).toLocaleString("en-US");
const LV = ["--lv0", "--lv1", "--lv2", "--lv3"].map(v => hex(css(v) || "#8fd8ff"));
const BC = [hex(css("--b0") || "#ff8fc4"), hex(css("--b1") || "#8fd8ff"), [104, 114, 146]];   // far: lifted from --b2 so it reads on black
const SIZES = [16, 32, 64, 128];
const PLACE8 = Array.from({ length: 8 }, (_, k) => [8 * 2 * k, 8 * ((3 * 2 * k) % 16)]);   // as explainers.js
const DUR = [7000, 6500, 8800, 8000, 8800, 9500];
const BUS = ABus;                  // set by A-dual.html: A1 is the clock, A2 follows
const emit = (type, detail) => { if (BUS) BUS.dispatchEvent(new CustomEvent(type, { detail: { ...detail, src: "a1" } })); };
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// readout stencil: the 2 x 2 tiles whose centres surround the point, bilinear "hat" weights (laminar.readout; as explainers.js)
const stencil = (x, y, s) => {
  const ix = Math.floor(x / s), iy = Math.floor(y / s), dx = x / s - ix - 0.5, dy = y / s - iy - 0.5;
  const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1, ax = Math.abs(dx), ay = Math.abs(dy);
  return [[ix, iy, (1 - ax) * (1 - ay)], [ix + sx, iy, ax * (1 - ay)], [ix, iy + sy, (1 - ax) * ay], [ix + sx, iy + sy, ax * ay]];
};

const stage = $("#a1-stage"), cv = $("canvas", stage), ctx = cv.getContext("2d"), labBox = $(".a1-labels", stage);
const lcv = $(".a1-loupe"), lctx = lcv.getContext("2d"), lkey = $(".a1-loupe-k"), read = $("#a1-read");
const tabs = $$("#a1-tabs [role=tab]"), panes = $$("#a1-text [data-for]"), playB = $("#a1-play"), resetB = $(".a1-reset");
const qStep = null;

let A, R, M;                                      // data, region size, molecules
const st = { step: qStep ?? 0, lev: qStep != null ? 3 : 0, place: 0, mol: 0, home: 0, pinned: false, hover: -1,
  playing: !RM && qStep == null, t: 0, last: 0, visible: true, held: false };
const vis = [1, 0, 0, 0, 0], tgt = [1, 0, 0, 0, 0];   // plane visibility, animated
let overlay = 1, ovFrom = 0, raf = 0, W = 0, H = 0, dpr = 1, G = null;

// ------------------------------------------------------------------ geometry
function layout() {
  const r = stage.getBoundingClientRect(); if (!r.width || !r.height) return;   // hidden: keep the last size, redraw on resize
  dpr = Math.min(2, devicePixelRatio || 1);
  W = r.width; H = r.height; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  const narrow = W < 520, LR = narrow ? 70 : 118, g = narrow ? 0.17 : 0.19;
  const Wd = Math.min(W - LR - 10, (H - 26) / (0.5 + 4 * g));
  const a = Wd / (2 * R), b = a / 2, gap = g * Wd;
  G = { a, b, gap, Wd, cx: (W - LR) / 2 + 2, y0: H - Wd / 2 - 10, narrow };
  const lr = devicePixelRatio > 1 ? 2 : 1, ls = lcv.getBoundingClientRect().width;
  lcv.width = Math.round(ls * Math.min(2, lr)); lcv.height = lcv.width;
  placeLabels(); draw();
}
const elev = k => (st.step === 5 && k === 1 ? 2.3 : k);   // step 6: the patch plane floats higher so the molecules stay in view
const P = (x, y, k) => { const u = R - x, v = R - y, vk = vis[k] ?? 1; return [G.cx + (u - v) * G.a, G.y0 - elev(k) * G.gap + (u + v) * G.b + (1 - vk) * G.gap * 0.55]; };
const unP = (sx, sy) => { const d1 = (sx - G.cx) / G.a, d2 = (sy - G.y0) / G.b, u = (d1 + d2) / 2, v = (d2 - d1) / 2; return [R - u, R - v]; };
function quad(c, x0, y0, x1, y1, k) {
  const p = [P(x0, y0, k), P(x1, y0, k), P(x1, y1, k), P(x0, y1, k)];
  c.beginPath(); c.moveTo(p[0][0], p[0][1]); for (let i = 1; i < 4; i++) c.lineTo(p[i][0], p[i][1]); c.closePath();
}
function ring(c, x, y, r, k) {                      // a tissue circle, projected
  c.beginPath();
  for (let t = 0; t <= 64; t++) { const th = t / 64 * Math.PI * 2, p = P(x + r * Math.cos(th), y + r * Math.sin(th), k); t ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); }
  c.closePath();
}

// ------------------------------------------------------------------ plane labels (HTML, so they stay crisp and readable)
const labEls = [];
function placeLabels() {                             // five persistent label elements: only position, opacity and text change
  const nar = G.narrow, x = G.cx + G.Wd / 2 + (nar ? 8 : 14);
  const units = ["", "16 µm", "32 µm", "64 µm", "128 µm"];
  let lastY = Infinity;
  for (let k = 0; k < 5; k++) {
    let el = labEls[k];
    if (!el) { el = labEls[k] = document.createElement("div"); labBox.appendChild(el); }
    const vk = vis[k], ghost = vk < 0.02;
    if (ghost && (st.step === 5 || k === 0)) { if (el.style.display !== "none") el.style.display = "none"; continue; }
    let y = G.y0 - elev(k) * G.gap + R * G.b + (1 - vk) * G.gap * 0.55;
    if (y > lastY - (nar ? 20 : 34)) y = lastY - (nar ? 20 : 34);          // keep a minimum pitch
    lastY = y;
    const op = st.step === 5 && k >= 2 ? 0 : 1, faint = vk < 0.5;   // unbuilt planes: dimmer colour, full opacity (contrast >= 4.5:1)
    let inner;
    if (k === 0) inner = `<span class="fa-m">molecules</span>${st.step === 5 && !nar ? `<span class="fa-u">coloured by band</span>` : ""}`;
    else if (st.step === 5 && k === 1) inner = nar ? `<span class="fa-m">16 µm patches</span>` : `<span class="fa-m">ℓ = 0</span><span class="fa-u">16 µm patches of the analysis</span>`;
    else inner = nar ? `<span class="fa-m">ℓ = ${k - 1} <span class="fa-u1">${units[k]}</span></span>` : `<span class="fa-m">ℓ = ${k - 1}</span><span class="fa-u"><i class="fa-sw" style="background:${rgba(LV[k - 1])}"></i>${units[k]}</span>`;
    const cls = `a1-lab${k === 0 ? " fa-base" : ""}${nar ? " fa-nar" : ""}${faint ? " fa-ghost" : ""}`;
    if (el.className !== cls) el.className = cls;
    if (el._h !== inner) { el.innerHTML = inner; el._h = inner; }
    if (el.style.display) el.style.display = "";
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%)`;
    const o = op.toFixed(3); if (el.style.opacity !== o) el.style.opacity = o;
  }
}

// ------------------------------------------------------------------ targets per step
function targets() {
  const s = st.step;
  for (let k = 0; k < 5; k++) tgt[k] = k === 0 ? 1 : s === 0 ? 0 : s === 1 || s === 5 ? (k === 1 ? 1 : 0) : s === 2 ? (k <= st.lev + 1 ? 1 : 0) : 1;
}
function kick() {                                    // start/continue the frame loop
  if (!raf) raf = requestAnimationFrame(frame);
}
function frame(now) {
  raf = 0;
  const dt = st.last ? Math.min(64, now - st.last) : 16; st.last = now;
  let moving = false;
  for (let k = 0; k < 5; k++) {
    if (RM) vis[k] = tgt[k];
    else if (Math.abs(vis[k] - tgt[k]) > 0.002) { vis[k] += (tgt[k] - vis[k]) * (1 - Math.pow(0.0006, dt / 1000 * 2.4)); moving = true; }
    else vis[k] = tgt[k];
  }
  if (overlay < 1) { overlay = RM ? 1 : Math.min(1, overlay + dt / 260); moving = true; }
  // autoplay
  if (st.playing && st.visible && !st.held && !(BUS && BUS.held) && !document.hidden) {
    st.t += dt;
    const d = DUR[st.step];
    if (st.step === 2) { const lv = Math.min(3, Math.floor(st.t / (d / 4.4))); if (lv !== st.lev) { st.lev = lv; targets(); emit("lev", { lev: lv }); } }
    if (st.step === 4) { const pl = Math.floor(st.t / (d / 8)) % 8; if (pl !== st.place) { st.place = pl; side(); emit("place", { place: pl }); } }
    if (st.t >= d) { if (st.step === 5 && HOOK.done()) setPlaying(false); else go((st.step + 1) % 6, false); }
    moving = true;
  }
  const pi = $("i", tabs[st.step]); if (pi && st.playing) pi.style.setProperty("--p", (st.playing ? cl(st.t / DUR[st.step], 0, 1) * 100 : 100) + "%");
  const sig = vis.map(v => v.toFixed(3)).join() + overlay.toFixed(3) + st.lev + st.place + st.step;
  if (sig !== frame.sig || frame.dirty) { frame.sig = sig; frame.dirty = false; draw(); placeLabels(); }
  if (moving) kick(); else st.last = 0;
}

// ------------------------------------------------------------------ main drawing
function draw() {
  if (!G || !A || !cv.width || !cv.height) return;           // not laid out yet (hidden or zero-size): the resize observer redraws
  const c = ctx; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
  c.lineJoin = "round";
  const s = st.step, i0 = st.hover >= 0 ? st.hover : st.mol, mx = M.X[i0], my = M.Y[i0];
  for (let k = 1; k < 5; k++) {                       // planes still to come: faint dashed scaffolding
    if (vis[k] > 0.98 || st.step === 5) continue;
    c.save(); c.globalAlpha = 1 - vis[k]; c.setLineDash([2, 4]); quad(c, 0, 0, R, R, k);
    c.strokeStyle = "rgba(255,255,255,0.2)"; c.lineWidth = 1; c.stroke(); c.restore();
  }
  for (let k = 0; k < 5; k++) {
    const v = vis[k]; if (v < 0.01) continue;
    c.save(); c.globalAlpha = ease(v);
    if (k === 0) drawMolecules(c, s, i0);
    else { blitLevel(c, k, s); if (s === 5) studyMarks(c, k); else levelMarks(c, k, s, mx, my); }
    c.restore();
  }
  drawColumn(c, s, i0, mx, my);
}
const molCache = {};
function molLayer(mode) {                            // the molecule plane, drawn once per mode and size, then blitted
  const key = `${mode}|${W}|${H}|${dpr}`;
  if (molCache[mode] && molCache[mode].key === key) return molCache[mode].cv;
  const oc = document.createElement("canvas"); oc.width = Math.max(1, cv.width); oc.height = Math.max(1, cv.height);
  const c = oc.getContext("2d"); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const keep = vis[0]; vis[0] = 1;
  quad(c, 0, 0, R, R, 0); c.fillStyle = "#08090c"; c.fill();
  const rad = Math.max(1.05, G.a * 0.95), X = M.X, Y = M.Y, RGB = M.RGB, B = M.BAND, a = mode === "band" ? 0.9 : mode === "full" ? 0.95 : 0.75;
  for (let i = 0; i < M.n; i++) {
    const u = R - X[i], v = R - Y[i], px = G.cx + (u - v) * G.a, py = G.y0 + (u + v) * G.b;
    c.fillStyle = mode === "band" ? rgba(BC[B[i]], a) : `rgba(${RGB[3 * i]},${RGB[3 * i + 1]},${RGB[3 * i + 2]},${a})`;
    c.fillRect(px - rad / 2, py - rad / 4, rad, rad / 2 + 0.6);
  }
  vis[0] = keep;
  molCache[mode] = { key, cv: oc };
  return oc;
}
function drawMolecules(c, s, i0) {
  if (!cv.width || !cv.height) return;
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(molLayer(s === 5 ? "band" : s === 0 || s === 4 ? "full" : "dim"), 0, 0); c.restore();
  quad(c, 0, 0, R, R, 0); c.strokeStyle = "rgba(255,255,255,0.42)"; c.lineWidth = 1; c.stroke();
  const o = overlay;
  if (s === 0) {                                      // the 15 µm reach and the 8 picked neighbours
    const nb = within(i0, 15), take = pick8(i0, nb), [ax, ay] = P(M.X[i0], M.Y[i0], 0);
    c.setLineDash([3, 3]); ring(c, M.X[i0], M.Y[i0], 15, 0); c.strokeStyle = `rgba(255,255,255,${0.8 * o})`; c.lineWidth = 1; c.stroke(); c.setLineDash([]);
    c.strokeStyle = rgba(LV[0], 0.9 * o); c.lineWidth = 1;
    for (const j of take) { const p = P(M.X[j], M.Y[j], 0); c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(ax, ay); c.stroke(); }
  }
  if (s === 5) {                                      // the study's rings around the nearest vessel point
    const v = nearestVessel(M.X[i0], M.Y[i0]);
    for (const w of A.vessels) { if (w.x < -4 || w.y < -4 || w.x > R + 4 || w.y > R + 4) continue; ring(c, w.x, w.y, 2.6, 0); c.strokeStyle = `rgba(255,255,255,${0.9 * o})`; c.lineWidth = 1.1; c.stroke(); }
    c.save(); quad(c, 0, 0, R, R, 0); c.clip();
    c.setLineDash([4, 3]); c.lineWidth = 1.2;
    for (const r of [16, 64]) { ring(c, v.x, v.y, r, 0); c.strokeStyle = `rgba(255,255,255,${0.85 * o})`; c.stroke(); }
    c.setLineDash([]); c.restore();
  }
}
const lvCache = [];
function blitLevel(c, k, s) {                        // the plane itself is cached per level and step; it only slides and fades
  const key = `${s}|${s === 4 ? st.place : 0}|${W}|${H}|${dpr}|${G.gap}`;
  let e = lvCache[k];
  if (!e || e.key !== key) {
    const oc = e && e.cv.width === cv.width && e.cv.height === cv.height ? e.cv : Object.assign(document.createElement("canvas"), { width: Math.max(1, cv.width), height: Math.max(1, cv.height) });
    const g = oc.getContext("2d"); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, oc.width, oc.height); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.lineJoin = "round";
    const keep = vis[k]; vis[k] = 1;
    if (s === 5) drawStudyLevel(g, k); else drawLevel(g, k, s);
    vis[k] = keep;
    e = lvCache[k] = { key, cv: oc };
  }
  const dy = (1 - vis[k]) * G.gap * 0.55 * dpr;
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(e.cv, 0, Math.round(dy)); c.restore();
}
function drawLevel(c, k, s) {
  const L = A.levels[k - 1], n = L.n, um = L.um, col = LV[k - 1];
  const tint = s === 3 ? 0.9 : s === 4 ? 0.0 : 1;
  quad(c, 0, 0, R, R, k); c.fillStyle = s === 4 ? "rgba(8,9,12,0.55)" : "rgb(30,31,37)"; c.fill();
  if (tint > 0) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const qd = j * n + i; if (!L.count[qd]) continue;
    quad(c, i * um, j * um, (i + 1) * um, (j + 1) * um, k);
    c.fillStyle = soft(L.RGB[3 * qd], L.RGB[3 * qd + 1], L.RGB[3 * qd + 2], tint); c.fill();
  }
  // grid: dark seams between tinted tiles, level-coloured hairlines on the outline-only stage
  const off = s === 4 ? PLACE8[st.place].map(v => v % um) : [0, 0];
  c.save(); quad(c, 0, 0, R, R, k); c.clip();
  c.beginPath();
  for (let t = off[0] - um; t <= R + um; t += um) { const p0 = P(t, -um, k), p1 = P(t, R + um, k); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); }
  for (let t = off[1] - um; t <= R + um; t += um) { const p0 = P(-um, t, k), p1 = P(R + um, t, k); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]); }
  c.strokeStyle = s === 4 ? rgba(col, 0.55) : tint > 0.5 ? "rgba(6,7,9,0.7)" : rgba(col, 0.32); c.lineWidth = s === 4 ? 0.8 : 0.9; c.stroke();
  c.restore();
  quad(c, 0, 0, R, R, k); c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 1; c.stroke();
}
function levelMarks(c, k, s, mx, my) {               // what depends on the chosen molecule: drawn live
  const L = A.levels[k - 1], n = L.n, um = L.um, col = LV[k - 1];
  const ix = Math.min(n - 1, Math.floor(mx / um)), iy = Math.min(n - 1, Math.floor(my / um)), o = overlay;
  if (s === 2 && k === st.lev + 1) {                  // 3 x 3 neighbourhood of the molecule's square
    c.strokeStyle = rgba(col, 0.95 * o); c.lineWidth = 1.1; c.setLineDash([3, 2.5]);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      if (!(a || b)) continue; const x = ix + a, y = iy + b; if (x < 0 || y < 0 || x >= n || y >= n) continue;
      quad(c, x * um, y * um, (x + 1) * um, (y + 1) * um, k); c.stroke();
    }
    c.setLineDash([]);
  }
  if (s === 3 && k <= 4) {                            // readout: 2 x 2 nearest, bilinear weights
    for (const [x, y, w] of stencil(mx, my, um)) {
      if (x < 0 || y < 0 || x >= n || y >= n) continue;
      quad(c, x * um, y * um, (x + 1) * um, (y + 1) * um, k);
      c.fillStyle = `rgba(255,255,255,${0.32 * w * o})`; c.fill();
      c.strokeStyle = rgba(col, (0.45 + 0.55 * w) * o); c.lineWidth = 0.8 + 2.6 * w; c.stroke();
    }
  } else if (s <= 2 && vis[k] > 0.5) {
    quad(c, ix * um, iy * um, (ix + 1) * um, (iy + 1) * um, k);
    c.strokeStyle = "#fff"; c.lineWidth = 1.7; c.stroke();
  }
}

// step 6: the 16 µm plane becomes the study's own 16 µm patches (bands.bins of this square: inner 400 µm, the 50 µm edge
// strip is left out), coloured by band; the larger planes stay as quiet outlines
function drawStudyLevel(c, k) {
  quad(c, 0, 0, R, R, k); c.fillStyle = k === 1 ? "rgba(10,11,15,0.9)" : "rgba(10,11,15,0.35)"; c.fill();
  if (k === 1) {
    const [ox, oy] = A.raw.bands.origin, [rx, ry] = A.origin;
    c.save(); quad(c, 0, 0, R, R, k); c.clip();
    for (const b of A.bins16) {
      const x0 = ox + b.ix * 16 - rx, y0 = oy + b.iy * 16 - ry; if (x0 >= R || y0 >= R || x0 + 16 <= 0 || y0 + 16 <= 0) continue;
      const g = b.band === 0 ? 0 : b.band <= 2 ? 1 : 2;
      quad(c, x0, y0, x0 + 16, y0 + 16, k); c.fillStyle = rgba(BC[g], g === 2 ? 0.55 : 0.82); c.fill();
      c.strokeStyle = "rgba(6,7,9,0.75)"; c.lineWidth = 0.8; c.stroke();
    }
    c.restore();
  }
  quad(c, 0, 0, R, R, k); c.strokeStyle = k === 1 ? "rgba(255,255,255,0.85)" : "rgba(255,255,255,0.22)"; c.lineWidth = 1; c.stroke();
}
function studyMarks(c, k) {                          // where the analysis stops: the edge strip (fades in with the step)
  if (k !== 1) return;
  const ey = A.raw.bands.origin[1] - A.origin[1]; if (ey <= 0) return;
  c.setLineDash([3, 3]); const p0 = P(0, ey, k), p1 = P(R, ey, k); c.beginPath(); c.moveTo(p0[0], p0[1]); c.lineTo(p1[0], p1[1]);
  c.strokeStyle = `rgba(255,255,255,${0.5 * overlay})`; c.lineWidth = 1; c.stroke(); c.setLineDash([]);
}
// the column through the planes above the molecule, the readout lines, and the molecule itself
function drawColumn(c, s, i0, mx, my) {
  const [ax, ay] = P(mx, my, 0), o = overlay;
  let top = 0; for (let k = 1; k < 5; k++) if (vis[k] > 0.5) top = k;
  if (s === 5) top = 1;
  if (s === 3) {
    for (let k = 4; k >= 1; k--) {
      const L = A.levels[k - 1], um = L.um;
      for (const [x, y, w] of stencil(mx, my, um)) {
        if (x < 0 || y < 0 || x >= L.n || y >= L.n) continue;
        const p = P((x + 0.5) * um, (y + 0.5) * um, k);
        c.strokeStyle = rgba(LV[k - 1], (0.3 + 0.65 * w) * o); c.lineWidth = 0.6 + 2.2 * w;
        c.beginPath(); c.moveTo(p[0], p[1]); c.lineTo(ax, ay); c.stroke();
        c.fillStyle = rgba(LV[k - 1], o); c.beginPath(); c.arc(p[0], p[1], 1.6 + 1.6 * w, 0, 7); c.fill();
      }
    }
  } else if (top > 0 && s !== 4) {
    const pt = P(mx, my, top);
    c.strokeStyle = `rgba(255,255,255,${0.8 * o})`; c.lineWidth = 1; c.setLineDash(s === 5 ? [2, 3] : []);
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(pt[0], pt[1]); c.stroke(); c.setLineDash([]);
    for (let k = 1; k <= top; k++) { const p = P(mx, my, k); c.fillStyle = "#fff"; c.beginPath(); c.arc(p[0], p[1], 2.2, 0, 7); c.fill(); }
  }
  const col = s === 5 ? BC[M.BAND[i0]] : [M.RGB[3 * i0], M.RGB[3 * i0 + 1], M.RGB[3 * i0 + 2]];
  const rr = s === 4 ? 6.5 : 4.6;
  c.fillStyle = rgba(col); c.strokeStyle = "#fff"; c.lineWidth = 2;
  c.beginPath(); c.ellipse(ax, ay, rr, rr * 0.62, 0, 0, 7); c.fill(); c.stroke();
}

// ------------------------------------------------------------------ data helpers
let BIN = null, NB = 0;
function buildBins() {
  NB = Math.ceil(R / 8); BIN = Array.from({ length: NB * NB }, () => []);
  for (let i = 0; i < M.n; i++) BIN[cl(Math.floor(M.Y[i] / 8), 0, NB - 1) * NB + cl(Math.floor(M.X[i] / 8), 0, NB - 1)].push(i);
}
function within(i, r) {                             // as explainers.js x2(): same bins, same order, so the same 8 picks
  const out = [], bx = Math.floor(M.X[i] / 8), by = Math.floor(M.Y[i] / 8), k = Math.ceil(r / 8);
  for (let y = Math.max(0, by - k); y <= Math.min(NB - 1, by + k); y++) for (let x = Math.max(0, bx - k); x <= Math.min(NB - 1, bx + k); x++)
    for (const j of BIN[y * NB + x]) if (j !== i && (M.X[j] - M.X[i]) ** 2 + (M.Y[j] - M.Y[i]) ** 2 <= r * r) out.push(j);
  return out;
}
function pick8(i, nb) {
  const rnd = mulberry(i + 1), p = nb.slice();
  for (let a = p.length - 1; a > 0; a--) { const b = Math.floor(rnd() * (a + 1)); [p[a], p[b]] = [p[b], p[a]]; }
  return p.slice(0, 8);
}
function nearest(x, y, maxd = Infinity) {
  if (isFinite(maxd)) {
    let b = -1, bd = maxd * maxd; const k = Math.ceil(maxd / 8), bx = Math.floor(x / 8), by = Math.floor(y / 8);
    for (let yy = Math.max(0, by - k); yy <= Math.min(NB - 1, by + k); yy++) for (let xx = Math.max(0, bx - k); xx <= Math.min(NB - 1, bx + k); xx++)
      for (const i of BIN[yy * NB + xx]) { const d = (M.X[i] - x) ** 2 + (M.Y[i] - y) ** 2; if (d < bd) { bd = d; b = i; } }
    return b;
  }
  let b = -1, bd = Infinity;
  for (let i = 0; i < M.n; i++) { const d = (M.X[i] - x) ** 2 + (M.Y[i] - y) ** 2; if (d < bd) { bd = d; b = i; } }
  return b;
}
const nearestVessel = (x, y) => A.vessels.reduce((b, v) => ((v.x - x) ** 2 + (v.y - y) ** 2 < (b.x - x) ** 2 + (b.y - y) ** 2 ? v : b));

// ------------------------------------------------------------------ the loupe (flat close-up) and the readout
function side() {
  if (!A) return;
  const i0 = st.hover >= 0 ? st.hover : st.mol, mx = M.X[i0], my = M.Y[i0], s = st.step;
  if (!lcv.offsetWidth) { lkey.textContent = ""; readout(i0, mx, my); return; }   // loupe hidden (A-dual: the flat view replaces it)
  const c = lctx, S = lcv.width, o = 1;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S);
  c.save(); c.beginPath(); c.arc(S / 2, S / 2, S / 2 - 1, 0, 7); c.clip();
  c.fillStyle = "#050608"; c.fillRect(0, 0, S, S);
  let span = [40, 50, 150, 150, 36, 170][s], cx = mx, cy = my;
  if (s === 1) { cx = (Math.floor(mx / 16) + 0.5) * 16; cy = (Math.floor(my / 16) + 0.5) * 16; }
  let vx = null;
  if (s === 5) { vx = nearestVessel(mx, my); cx = vx.x; cy = vx.y; }
  const k = S / span, T = (x, y) => [S / 2 + (x - cx) * k, S / 2 + (y - cy) * k];
  const dot = cl(k * 0.26, 1.3 * S / 300, 4.2 * S / 300);
  const molAlpha = s === 1 ? 0.7 : s === 2 || s === 3 ? 0.45 : 0.95;
  if (s === 1 || s === 2) {                           // tinted 16 µm squares under the molecules
    const L = s === 1 ? A.levels[0] : null;
    if (L) for (let j = 0; j < L.n; j++) for (let i = 0; i < L.n; i++) {
      const qd = j * L.n + i; if (!L.count[qd]) continue; const [x, y] = T(i * 16, j * 16);
      c.fillStyle = `rgba(${L.RGB[3 * qd]},${L.RGB[3 * qd + 1]},${L.RGB[3 * qd + 2]},0.5)`; c.fillRect(x, y, 16 * k, 16 * k);
    }
  }
  for (let i = 0; i < M.n; i++) {
    const x = M.X[i], y = M.Y[i]; if (Math.abs(x - cx) > span / 1.9 || Math.abs(y - cy) > span / 1.9) continue;
    const [px, py] = T(x, y);
    c.fillStyle = s === 5 ? rgba(BC[M.BAND[i]], 0.9) : `rgba(${M.RGB[3 * i]},${M.RGB[3 * i + 1]},${M.RGB[3 * i + 2]},${molAlpha})`;
    c.beginPath(); c.arc(px, py, dot, 0, 7); c.fill();
  }
  const lw = S / 300, u = S / (lcv.getBoundingClientRect().width || 300), [ax, ay] = T(mx, my);
  const label = (t, x, y, px, col = "rgba(255,255,255,0.92)", it) => { c.font = it ? `italic ${Math.round(px * u)}px Cambria, Georgia, serif` : `${Math.round(px * u)}px "IBM Plex Mono", Consolas, monospace`; c.lineJoin = "round"; c.lineWidth = 3.5 * u; c.strokeStyle = "rgba(5,6,8,0.9)"; c.strokeText(t, x, y); c.fillStyle = col; c.fillText(t, x, y); };
  c.lineWidth = lw;
  const sq = (x0, y0, w, col, a, width = 1, dash) => { const [x, y] = T(x0, y0); c.setLineDash(dash || []); c.strokeStyle = rgba(col, a); c.lineWidth = width * lw; c.strokeRect(x, y, w * k, w * k); c.setLineDash([]); };
  const font = px => `${Math.round(px * lw)}px "IBM Plex Mono", Consolas, monospace`;
  if (s === 0) {
    const nb = within(i0, 15), take = pick8(i0, nb);
    c.setLineDash([4 * lw, 4 * lw]); c.strokeStyle = "rgba(255,255,255,0.8)"; c.beginPath(); c.arc(ax, ay, 15 * k, 0, 7); c.stroke(); c.setLineDash([]);
    for (const j of take) { const [x, y] = T(M.X[j], M.Y[j]); c.strokeStyle = rgba(LV[0], 0.9); c.lineWidth = 1.4 * lw; c.beginPath(); c.moveTo(x, y); c.lineTo(ax, ay); c.stroke(); c.fillStyle = rgba(LV[0]); c.beginPath(); c.arc(x, y, 3.2 * lw, 0, 7); c.fill(); }
    c.textAlign = "center"; label("r₀ = 15 µm", ax, Math.max(18 * u, ay - 15 * k - 8 * lw), 13, undefined, true);
  } else if (s === 1) {
    const x0 = Math.floor(mx / 16) * 16, y0 = Math.floor(my / 16) * 16;
    c.strokeStyle = "rgba(5,6,8,0.8)"; c.lineWidth = 1.2 * lw;
    for (let t = -64; t <= 64; t += 16) { const [px] = T(x0 + t, 0), [, py] = T(0, y0 + t); c.beginPath(); c.moveTo(px, 0); c.lineTo(px, S); c.stroke(); c.beginPath(); c.moveTo(0, py); c.lineTo(S, py); c.stroke(); }
    sq(x0, y0, 16, [255, 255, 255], 1, 2);
    const [tx, ty] = T(x0, y0), ts = 16 * k / 5;               // the 4 summaries, drawn as tokens
    for (let t = 0; t < 4; t++) { c.fillStyle = rgba(LV[0]); c.fillRect(tx + ts * 0.55 + t * ts * 1.1, ty + 16 * k + 9 * lw, ts * 0.85, ts * 0.85); }
    c.textAlign = "left"; label("K = 4", tx + ts * 0.55 + 4 * ts * 1.1 + 4 * lw, ty + 16 * k + 9 * lw + ts * 0.75, 11);
  } else if (s === 2) {
    for (let l = 0; l < 4; l++) {
      const um = SIZES[l], ix = Math.floor(mx / um), iy = Math.floor(my / um), lit = l <= st.lev;
      if (l === st.lev) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if (a || b) sq((ix + a) * um, (iy + b) * um, um, LV[l], 0.55, 1, [3 * lw, 3 * lw]);
      sq(ix * um, iy * um, um, LV[l], lit ? 1 : 0.22, lit ? 1.8 : 1);
    }
  } else if (s === 3) {
    for (let l = 3; l >= 0; l--) for (const [x, y, w] of stencil(mx, my, SIZES[l])) {
      const um = SIZES[l], [px, py] = T(x * um, y * um);
      c.fillStyle = rgba(LV[l], 0.05 + 0.25 * w); c.fillRect(px, py, um * k, um * k);
      sq(x * um, y * um, um, LV[l], 0.4 + 0.6 * w, 0.8 + 2.2 * w);
      const [qx, qy] = T((x + 0.5) * um, (y + 0.5) * um);
      c.strokeStyle = rgba(LV[l], 0.35 + 0.6 * w); c.lineWidth = (0.7 + 2.2 * w) * lw; c.beginPath(); c.moveTo(qx, qy); c.lineTo(ax, ay); c.stroke();
    }
  } else if (s === 5) {
    const [vx0, vy0] = T(vx.x, vx.y);
    c.setLineDash([5 * lw, 4 * lw]); c.lineWidth = 1.4 * lw; c.strokeStyle = "rgba(255,255,255,0.9)";
    for (const r of [16, 64]) { c.beginPath(); c.arc(vx0, vy0, r * k, 0, 7); c.stroke(); }
    c.setLineDash([]);
    for (const w of A.vessels) { const [x, y] = T(w.x, w.y); c.strokeStyle = "#fff"; c.lineWidth = 1.6 * lw; c.beginPath(); c.arc(x, y, 3.4 * lw, 0, 7); c.stroke(); }
    c.textAlign = "left"; label("16 µm", vx0 + 16 * k * 0.72 + 3 * lw, vy0 - 16 * k * 0.72, 11); label("64 µm", vx0 + 64 * k * 0.71 + 3 * lw, vy0 - 64 * k * 0.71 + 12 * lw, 11);
  }
  // the molecule
  const col = s === 5 ? BC[M.BAND[i0]] : [M.RGB[3 * i0], M.RGB[3 * i0 + 1], M.RGB[3 * i0 + 2]];
  if (s !== 5) { c.fillStyle = rgba(col); c.strokeStyle = "#fff"; c.lineWidth = 2.2 * lw; c.beginPath(); c.arc(ax, ay, (s === 4 ? 9 : 5.5) * lw, 0, 7); c.fill(); c.stroke(); }
  // scale bar
  const sb = [10, 10, 50, 50, 10, 50][s];
  c.restore();
  c.fillStyle = "rgba(5,6,8,0.75)"; c.fillRect(S / 2 - sb * k / 2 - 6 * u, S - 30 * lw - 15 * u, sb * k + 12 * u, 15 * u + 8 * lw);
  c.fillStyle = "rgba(255,255,255,0.85)"; c.fillRect(S / 2 - sb * k / 2, S - 26 * lw, sb * k, 2 * lw);
  c.textAlign = "center"; label(`${sb} µm`, S / 2, S - 31 * lw, 11, "rgba(233,235,241,0.85)");
  lkey.textContent = ["close-up · 40 µm across", "one 16 µm square", "nested squares · 3 × 3", "2 × 2 nearest at each size", "close-up · its colour", "the study's bands"][s];
  readout(i0, mx, my);
}
function readout(i0, mx, my) {
  const s = st.step; let h = "";
  if (s === 0) {
    const nb = within(i0, 15);
    h = `<p class="fa-k">This molecule</p><p class="fa-big">${nf(nb.length)}</p><p class="fa-row">molecules within 15 µm</p><p class="fa-row"><span class="fa-bar"><span style="width:${Math.min(100, 800 / Math.max(8, nb.length))}%;background:${rgba(LV[0])}"></span></span><b>8</b> picked at random</p>`;
  } else if (s === 1) {
    const ix = Math.floor(mx / 16), iy = Math.floor(my / 16), L = A.levels[0], cnt = L.count[iy * L.n + ix] || 0, occ = L.count.filter(Boolean).length;
    h = `<p class="fa-k">Its 16 µm square</p><p class="fa-big">${nf(cnt)}</p><p class="fa-row">molecules, condensed into <b>4</b> summaries</p><p class="fa-row">${occ} of ${L.n * L.n} squares in this region hold molecules</p>`;
  } else if (s === 2) {
    const lv = [16, 32, 64, 128, 256, 512, 1024];
    h = `<p class="fa-k">Square sizes</p>` + lv.map((u, l) => `<p class="fa-row"><span class="fa-bar"><span style="width:${(l + 1) / 7 * 100}%;background:${l < 4 ? rgba(LV[l], l <= st.lev ? 1 : 0.25) : "rgba(255,255,255,0.18)"}"></span></span><b style="${l <= st.lev ? "" : "color:var(--dim)"}">${nf(u)} µm</b></p>`).join("") + `<p class="fa-row">256 µm and up: wider than this picture</p>`;
  } else if (s === 3) {
    h = `<p class="fa-k">What it reads · weight of the 4 nearest</p>` + SIZES.map((u, l) => {
      const ws = stencil(mx, my, u).map(t => t[2]).sort((a, b) => b - a);
      return `<p class="fa-row"><b style="width:52px">${u} µm</b><span class="fa-bar" style="display:flex;gap:2px;background:none">${ws.map(w => `<span style="width:${w * 100}%;background:${rgba(LV[l], 0.3 + 0.7 * w)}"></span>`).join("")}</span>${ws[0].toFixed(2)}</p>`;
    }).join("") + `<p class="fa-row">bars: the four weights, largest first; they sum to 1</p>`;
  } else if (s === 4) {
    const col = [M.RGB[3 * i0], M.RGB[3 * i0 + 1], M.RGB[3 * i0 + 2]], p = PLACE8[st.place];
    h = `<p class="fa-k">Its arrow</p><p class="fa-row" style="gap:14px"><span class="fa-sw" style="background:${rgba(col)}"></span>its colour: one fixed rule turns every arrow into a colour</p><p class="fa-row" style="margin-top:12px">placement <b>${st.place + 1}</b> of 8 · grid shifted ${p[0] % 128}, ${p[1] % 128} µm</p>`;
  } else {
    const d = M.D[i0], b = M.BAND[i0], cnt = [0, 0, 0]; for (let i = 0; i < M.n; i++) cnt[M.BAND[i]]++;
    const nm = ["vessel, 0–16 µm", "ring, 16–64 µm", "far, ≥ 64 µm"];
    h = `<p class="fa-k">This molecule</p><p class="fa-big">${d.toFixed(1)} µm</p><p class="fa-row">from the nearest vessel cell: <b style="color:${rgba(BC[b])}">${nm[b].split(",")[0]}</b></p>` +
      nm.map((t, k) => `<p class="fa-row"><span class="fa-bar"><span style="width:${cnt[k] / M.n * 100}%;background:${rgba(BC[k])}"></span></span>${t}</p>`).join("") + `<p class="fa-row">bars: share of this region's ${nf(M.n)} molecules</p>`;
  }
  if (read.innerHTML !== h) read.innerHTML = h;
}

// ------------------------------------------------------------------ steps, play, input
function go(i, user) {
  st.step = i; st.t = 0; st.place = 0; st.lev = user || !st.playing ? 3 : 0;
  if (user) setPlaying(false);
  tabs.forEach((b, k) => { b.setAttribute("aria-selected", String(k === i)); b.tabIndex = k === i ? 0 : -1; const p = $("i", b); if (p) p.style.setProperty("--p", k === i ? (st.playing ? "0%" : "100%") : "0%"); });
  panes.forEach(p => { p.hidden = p.dataset.for !== String(i); });
  overlay = RM ? 1 : 0; targets(); side(); kick();
  emit("step", { i, lev: st.lev, place: 0 });
}
function setPlaying(on) {
  st.playing = on; playB?.setAttribute("aria-pressed", String(on));
  $("#a1-text").setAttribute("aria-live", on ? "off" : "polite");
  $(".fa-i-pause", playB).style.display = on ? "" : "none"; $(".fa-i-play", playB).style.display = on ? "none" : "";
  if (on && st.step === 2) { st.lev = 0; targets(); emit("lev", { lev: 0 }); }
  const p = $("i", tabs[st.step]); if (p) p.style.setProperty("--p", on ? "0%" : "100%");
  st.t = 0; kick();
}
function pickAt(e) {
  const r = stage.getBoundingClientRect(), [x, y] = unP(e.clientX - r.left, e.clientY - r.top);
  if (x < -6 || y < -6 || x > R + 6 || y > R + 6) return -1;
  return nearest(x, y, 10);
}
function setMol(i, pin, quiet) {
  if (i < 0) return;
  if (pin) { st.mol = i; st.pinned = i !== st.home; st.hover = -1; resetB.hidden = i === st.home; }
  else st.hover = i;
  side(); draw();
  if (!quiet) emit("mol", { i, pin: !!pin });
}
function clearHover(quiet) { if (st.hover >= 0) { st.hover = -1; side(); draw(); if (!quiet) emit("mol", { i: -1, pin: false }); } }
if (BUS) {
  BUS.addEventListener("mol", e => { const d = e.detail; if (d.src === "a1" || !M) return; if (d.i < 0) clearHover(true); else setMol(d.i, d.pin, true); });
}
function bind() {
  tabs.forEach((b, k) => b.addEventListener("click", () => go(k, true)));
  $("#a1-tabs").addEventListener("keydown", e => {
    const d = { ArrowLeft: -1, ArrowRight: 1, Home: -99, End: 99 }[e.key]; if (d == null) return; e.preventDefault();
    const n = d === -99 ? 0 : d === 99 ? 5 : (st.step + d + 6) % 6; go(n, true); tabs[n].focus();
  });
  playB?.addEventListener("click", () => setPlaying(!st.playing));
  resetB?.addEventListener("click", () => setMol(st.home, true));
  let pm = null;
  stage.addEventListener("pointermove", e => {
    if (e.pointerType === "touch") return;
    st.held = !st.pinned || st.mol === st.home;
    if (st.pinned && st.mol !== st.home) return;
    if (!pm) requestAnimationFrame(() => { const i = pickAt(pm); pm = null; if (i >= 0 && i !== st.hover) setMol(i, false); });
    pm = e;
  });
  stage.addEventListener("pointerleave", () => { st.held = false; clearHover(); kick(); });
  stage.addEventListener("click", e => { const i = pickAt(e); if (i >= 0) setMol(i, true); });
  let kx = 0, ky = 0;
  stage.addEventListener("focus", () => { kx = M.X[st.mol]; ky = M.Y[st.mol]; });
  stage.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    // arrows move on screen: turn the screen direction into tissue steps (view turned 180°, isometric)
    if (v) { e.preventDefault(); const sp = e.shiftKey ? 12 : 4, du = (v[0] / G.a + v[1] / G.b) / 2, dv = (v[1] / G.b - v[0] / G.a) / 2, nrm = Math.hypot(du, dv) || 1;
      kx = cl(kx - du / nrm * sp, 0, R); ky = cl(ky - dv / nrm * sp, 0, R); setMol(nearest(kx, ky, 24), true); }
    else if (e.key === "Enter") { e.preventDefault(); setMol(nearest(kx, ky, 24), true); }
    else if (e.key === "Escape") { setMol(st.home, true); kx = M.X[st.home]; ky = M.Y[st.home]; }
  });
  new ResizeObserver(() => { layout(); side(); }).observe(stage);
  new IntersectionObserver(es => { st.visible = es.some(e => e.isIntersecting); kick(); }, { threshold: 0.25 }).observe(stage);
  document.addEventListener("visibilitychange", kick);
}

loadAData().then(d => {
  A = d; R = d.rs; M = d.mol; st.home = st.mol = d.home.i; buildBins();
  bind(); layout(); setPlaying(st.playing && HOOK.wantPlay); go(st.step, false);
  HOOK.api = { pause: () => setPlaying(false), resume: () => { if (!RM) setPlaying(true); }, go: i => go(cl(i | 0, 0, 5), true) };
  for (let k = 0; k < 5; k++) vis[k] = tgt[k];                   // first paint: no entrance animation
  placeLabels(); draw();
  const idle = window.requestIdleCallback || (f => setTimeout(f, 200));
  idle(() => { for (const m of ["full", "dim", "band"]) molLayer(m); });   // so a step change never waits on 14,586 molecules
}).catch(err => { console.error(err); stage.insertAdjacentHTML("afterend", `<p class="fa-note">This figure could not be drawn.</p>`); });
})(root);
    // ---------------------------------------------------------------- the flat zoom (follows the stack)
// A2 "flat zoom": Laminar's encoder told on one flat view of real tissue. The camera zooms out from one molecule
// (15 µm neighbours -> 16 µm square -> 32 / 64 / 128 µm squares), comes back down (2 x 2 readout), shows the arrow,
// then switches to the study's distance bands. A log-scale "zoom ladder" beside the view tracks the camera's width.
(root => {
  "use strict";
  const $ = (s, r = root) => r.querySelector(s);
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TOUCH = matchMedia("(hover: none)").matches;
  const QS = new URLSearchParams("");
  const qLevel = QS.has("level") ? Math.max(0, Math.min(3, parseInt(QS.get("level"), 10) || 0)) : 3;
  const qStep = QS.has("step") ? Math.max(0, Math.min(5, parseInt(QS.get("step"), 10) || 0)) : -1;
  const rootCS = getComputedStyle(document.documentElement);
  const hex = (v, d) => { const h = (v || "").trim().replace("#", "") || d; return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
  const LC = ["--lv0", "--lv1", "--lv2", "--lv3"].map((v, i) => hex(rootCS.getPropertyValue(v), ["8fd8ff", "9fe0c0", "ffd27a", "ff9ac8"][i]));
  const BC = ["--b0", "--b1", "--b2"].map((v, i) => hex(rootCS.getPropertyValue(v), ["ff8fc4", "8fd8ff", "4a5470"][i]));
  const rgba = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${+a.toFixed(3)})`;
  const LV = [16, 32, 64, 128];
  const RUNGS = [16, 32, 64, 128, 256, 512, 1024];
  // the 8 placements a field is averaged over (laminar.inference.placements(8)), as in explainers.js x2()
  const PLACE8 = Array.from({ length: 8 }, (_, k) => [8 * 2 * k, 8 * ((3 * 2 * k) % 16)]);
  const DUR = [8500, 8000, 10500, 9500, 9000, 11500];       // ms per step while playing
  const LVL_MS = 2300;                                       // building up: one level every 2.3 s
  const cl = (v, a, b) => (v < a ? a : v > b ? b : v);
  const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const fmt = n => n.toLocaleString("en-US");
  function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // the readout stencil: the 2 x 2 tiles whose centres surround the molecule, bilinear "hat" weights (laminar.readout)
  const stencil = (x, y, s, o) => {
    const ix = Math.floor((x - o[0]) / s), iy = Math.floor((y - o[1]) / s);
    const dx = (x - o[0]) / s - ix - 0.5, dy = (y - o[1]) / s - iy - 0.5, sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1, ax = Math.abs(dx), ay = Math.abs(dy);
    return [[ix, iy, (1 - ax) * (1 - ay)], [ix + sx, iy, ax * (1 - ay)], [ix, iy + sy, (1 - ax) * ay], [ix + sx, iy + sy, ax * ay]];
  };

  const view = $(".z2-view"), cv = $("canvas", view), ctx = cv.getContext("2d"), labsEl = $(".z2-labs"), loadEl = $(".z2-load");
  const ladW = $(".z2-ladw"), svg = $(".z2-lad"), keyEl = $(".z2-key"), hintEl = $(".z2-hint");
  const tabs = [...root.querySelectorAll(".z2-stp [role=tab]")], panel = $(".z2-text"), panes = [...panel.querySelectorAll("[data-for]")];
  const playB = $(".z2-stp .fa-play");
  const BUS = ABus;                 // A-dual.html: A1 owns the clock; A2 follows its step, level, placement and molecule
  const emit = (type, detail) => { if (BUS) BUS.dispatchEvent(new CustomEvent(type, { detail: { ...detail, src: "a2" } })); };

  let D = null, M = null, N = 0, RS = 256, colStr = null, bins = null, NB = 0, home = 0, bandPct = [0, 0, 0];
  const S = { step: 0, mol: 0, hover: -1, pinned: false, level: 3, place: 0, playing: false, t: 0, onscreen: true, cur: [0, 0] };
  let W = 0, H = 0, dpr = 1, cam = { x: 128, y: 128, s: 40 }, camA = null, camB = null, camT0 = 0, dirty = true, raf = 0, last = 0;
  const A = {};
  let lad = null;

  // ---------------------------------------------------------------- data helpers
  const nearestWithin = (x, y, R) => {
    let b = -1, bd = R * R;
    const bx = Math.floor(x / 8), by = Math.floor(y / 8), kk = Math.ceil(R / 8);
    for (let j = Math.max(0, by - kk); j <= Math.min(NB - 1, by + kk); j++) for (let i = Math.max(0, bx - kk); i <= Math.min(NB - 1, bx + kk); i++)
      for (const m of bins[j * NB + i]) { const d = (M.X[m] - x) ** 2 + (M.Y[m] - y) ** 2; if (d < bd) { bd = d; b = m; } }
    return b;
  };
  const nearest = (x, y) => { let b = nearestWithin(x, y, 12); if (b >= 0) return b; let bd = Infinity; for (let i = 0; i < N; i++) { const d = (M.X[i] - x) ** 2 + (M.Y[i] - y) ** 2; if (d < bd) { bd = d; b = i; } } return b; };
  const nbCache = new Map();
  const neigh = i => {          // molecules within 15 µm and the random draw of up to 8 (same draw as the live page)
    if (nbCache.has(i)) return nbCache.get(i);
    const nb = [], x = M.X[i], y = M.Y[i], bx = Math.floor(x / 8), by = Math.floor(y / 8);
    for (let j = Math.max(0, by - 2); j <= Math.min(NB - 1, by + 2); j++) for (let q = Math.max(0, bx - 2); q <= Math.min(NB - 1, bx + 2); q++)
      for (const m of bins[j * NB + q]) if (m !== i && (M.X[m] - x) ** 2 + (M.Y[m] - y) ** 2 <= 225) nb.push(m);
    nb.sort((a, b) => a - b);
    const rnd = mulberry(i + 1), pick = nb.slice();
    for (let a = pick.length - 1; a > 0; a--) { const b = Math.floor(rnd() * (a + 1)); [pick[a], pick[b]] = [pick[b], pick[a]]; }
    const r = { nb, take: pick.slice(0, 8) };
    nbCache.set(i, r); return r;
  };
  const nearVessel = i => { let b = null, bd = Infinity; for (const v of D.vessels) { const d = (M.X[i] - v.x) ** 2 + (M.Y[i] - v.y) ** 2; if (d < bd) { bd = d; b = v; } } return b; };
  const shown = () => (S.hover >= 0 && !S.pinned ? S.hover : S.mol);
  const molRGB = i => [M.RGB[3 * i], M.RGB[3 * i + 1], M.RGB[3 * i + 2]];

  // ---------------------------------------------------------------- camera + per-layer opacity targets
  function camTarget() {
    const i = S.mol, mx = M.X[i], my = M.Y[i];
    switch (S.step) {
      case 0: return clampIn({ x: mx, y: my, s: 40 });
      case 1: return clampIn({ x: mx, y: my, s: 58 });
      case 2: { const s = LV[S.level]; return { x: (Math.floor(mx / s) + 0.5) * s, y: (Math.floor(my / s) + 0.5) * s, s: Math.max(68, 3.38 * s) }; }
      case 3: {   // all four 2 x 2 stencils (the 128 µm one bounds the rest): centred on the molecule if that fits, else on the box
        const st = stencil(mx, my, 128, [0, 0]), x0 = Math.min(...st.map(t => t[0])) * 128, y0 = Math.min(...st.map(t => t[1])) * 128;
        return fitBox([x0, y0, x0 + 256, y0 + 256], [mx, my], 1.12);
      }
      case 4: return clampIn({ x: mx, y: my, s: 150 });
      default: {  // the whole sample plus the 64 µm ring around the vessel cell nearest the chosen molecule
        const v = nearVessel(i);
        return fitBox([Math.min(0, v.x - 64), Math.min(0, v.y - 64), Math.max(RS, v.x + 64), Math.max(RS, v.y + 64)], null, 1.05);
      }
    }
  }
  // keep a close view inside the sample so no empty margin shows (only when it fits)
  function clampIn(t) {
    if (!W || !H) return t;
    const k = Math.min(W, H) / t.s, hw = W / k / 2, hh = H / k / 2;
    if (hw * 2 < RS) t.x = cl(t.x, hw, RS - hw);
    if (hh * 2 < RS) t.y = cl(t.y, hh, RS - hh);
    return t;
  }
  // camera that shows box [x0, y0, x1, y1] with a margin; centred on c when that costs < 25 % more zoom-out
  function fitBox(b, c, m) {
    const w = W || 1, h = H || 1, sFor = (hx, hy) => (Math.min(w, h) * Math.max((2 * hx) / w, (2 * hy) / h)) * m;
    const bc = { x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2, s: sFor((b[2] - b[0]) / 2, (b[3] - b[1]) / 2) };
    if (!c) return bc;
    const s = sFor(Math.max(c[0] - b[0], b[2] - c[0]), Math.max(c[1] - b[1], b[3] - c[1]));
    return s <= bc.s * 1.25 ? { x: c[0], y: c[1], s } : bc;
  }
  function retarget(snap) {
    const t = camTarget();
    if (snap || RM) { cam = t; camB = null; }
    else { camA = { ...cam }; camB = t; camT0 = performance.now(); }
    dirty = true; kick();
  }
  function targets() {
    const s = S.step, L = S.level, t = {
      col: s <= 1 ? 0.5 : s <= 3 ? 0.36 : s === 4 ? 0.95 : 0, band: s === 5 ? 1 : 0,
      nb: s === 0 ? 1 : 0, tok: s === 1 ? 1 : 0, sten: s === 3 ? 1 : 0, shift: s === 4 ? 1 : 0, ves: s === 5 ? 1 : 0, edge: s === 2 || s === 3 ? 1 : 0,
    };
    for (let l = 0; l < 4; l++) {
      t["f" + l] = (s === 1 && l === 0) || (s === 2 && l === L) ? 1 : 0;   // tile fills of level l
      t["n" + l] = (s === 1 && l === 0) || (s === 2 && l <= L) ? 1 : 0;   // the molecule's own square at level l
      t["h" + l] = s === 2 && l === L ? 1 : 0;                             // its 3 x 3 neighbourhood
    }
    return t;
  }

  // ---------------------------------------------------------------- frame loop
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function frame(now) {
    raf = 0;
    const dt = last ? Math.min(64, now - last) : 16; last = now;
    let busy = false;
    if (S.playing && M) {
      busy = true;
      if (S.onscreen && !document.hidden && !S.inside && !S.kfocus) {
        S.t += dt;
        if (S.step === 2) { const L = Math.min(3, Math.floor(S.t / LVL_MS)); if (L !== S.level) { S.level = L; retarget(); buildLadder(); setKey(); } }
        if (S.step === 4) { const p = Math.floor(S.t / 1050) % 8; if (p !== S.place) { S.place = p; dirty = true; setKey(); } }
        if (S.t >= DUR[S.step]) go((S.step + 1) % 6);
      }
    }
    if (camB) {
      const u = Math.min(1, (now - camT0) / 430), e = ease(u);
      cam = { x: camA.x + (camB.x - camA.x) * e, y: camA.y + (camB.y - camA.y) * e, s: Math.exp(Math.log(camA.s) + (Math.log(camB.s) - Math.log(camA.s)) * e) };
      if (u >= 1) camB = null; else busy = true;
      dirty = true;
    }
    const tg = targets(), f = RM ? 1 : 1 - Math.exp(-dt / 85);
    for (const k in tg) {
      const a = k in A ? A[k] : tg[k];
      let v = a + (tg[k] - a) * f; if (Math.abs(v - tg[k]) < 0.004) v = tg[k];
      if (v !== A[k]) { A[k] = v; dirty = true; }
      if (v !== tg[k]) busy = true;
    }
    if (dirty && M) { draw(); dirty = false; }
    progress(); camMarker();
    if (busy) kick(); else last = 0;
  }

  // ---------------------------------------------------------------- drawing
  const want = [];
  const lab = (key, x, y, html, o = {}) => want.push({ key, x, y, html, ax: o.ax ?? 0, ay: o.ay ?? -1, a: o.a ?? 1, cls: o.cls || "", color: o.color || "" });
  const sprites = new Map();
  function molSprite(q) {                          // every molecule in its own colour, world space at q px per µm
    const key = q + "|" + dpr; if (sprites.has(key)) return sprites.get(key);
    const sc = document.createElement("canvas"); sc.width = sc.height = Math.max(1, Math.ceil(RS * q));
    const g = sc.getContext("2d"), side = Math.max(1.1 * dpr, 0.44 * q);
    for (let i = 0; i < N; i++) { g.fillStyle = colStr[i]; g.fillRect(M.X[i] * q - side / 2, M.Y[i] * q - side / 2, side, side); }
    if (sprites.size > 2) sprites.delete(sprites.keys().next().value);
    sprites.set(key, sc); return sc;
  }
  const distTxt = i => { const d = M.D[i], b = M.BAND[i]; return `${d.toFixed(d < 10 ? 1 : 0)} µm from a vessel cell · <b style="color:${rgba(b === 2 ? [142, 154, 184] : BC[b])}">${["vessel", "ring", "far"][b]}</b>`; };
  function draw() {
    if (!W || !H || !cv.width || !cv.height) return;   // not laid out yet: resize() redraws
    const c = ctx; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.fillStyle = "#050608"; c.fillRect(0, 0, W, H);
    want.length = 0;
    const k = Math.min(W, H) / cam.s, ox = W / 2 - cam.x * k, oy = H / 2 - cam.y * k;
    const X = x => ox + x * k, Y = y => oy + y * k;
    const vx0 = -ox / k, vx1 = (W - ox) / k, vy0 = -oy / k, vy1 = (H - oy) / k;
    const sn = (v, lw) => { const d = Math.round(lw * dpr) % 2 ? 0.5 : 0; return (Math.round(v * dpr - d) + d) / dpr; };
    const srect = (x, y, w, h, lw) => { const x0 = sn(x, lw), y0 = sn(y, lw); c.strokeRect(x0, y0, sn(x + w, lw) - x0, sn(y + h, lw) - y0); };
    const hatch = (x, y, w, h, col, a) => {   // tiles beyond the 256 µm sample: hatched, not empty
      c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip(); c.strokeStyle = rgba(col, 0.15 * a); c.lineWidth = 1; c.beginPath();
      for (let t = -h; t < w; t += 7) { c.moveTo(x + t, y + h); c.lineTo(x + t + h, y); }
      c.stroke(); c.restore();
    };
    const i0 = shown(), mx = M.X[i0], my = M.Y[i0], MX = X(mx), MY = Y(my);
    const inData = (l, ix, iy) => ix >= 0 && iy >= 0 && ix < D.levels[l].n && iy < D.levels[l].n;

    // the sample's edge (the tissue continues beyond this 256 µm window)
    c.strokeStyle = `rgba(233,235,241,${0.1 + 0.2 * (A.edge || 0)})`; c.lineWidth = 1; c.setLineDash([2, 4]); srect(X(0), Y(0), RS * k, RS * k, 1); c.setLineDash([]);

    // tile fills: each square tinted by the summed arrows of its real molecules, with white hairline edges
    for (let l = 0; l < 4; l++) {
      const a = A["f" + l]; if (!(a > 0.01)) continue;
      const Lv = D.levels[l], s = Lv.um, n = Lv.n;
      const ix0 = Math.max(0, Math.floor(vx0 / s)), ix1 = Math.min(n - 1, Math.floor(vx1 / s)), iy0 = Math.max(0, Math.floor(vy0 / s)), iy1 = Math.min(n - 1, Math.floor(vy1 / s));
      for (let iy = iy0; iy <= iy1; iy++) for (let ix = ix0; ix <= ix1; ix++) {
        const q = iy * n + ix; if (!Lv.count[q]) continue;
        const x0 = Math.round(X(ix * s) * dpr) / dpr, y0 = Math.round(Y(iy * s) * dpr) / dpr, x1 = Math.round(X((ix + 1) * s) * dpr) / dpr, y1 = Math.round(Y((iy + 1) * s) * dpr) / dpr;
        c.fillStyle = rgba([Lv.RGB[3 * q], Lv.RGB[3 * q + 1], Lv.RGB[3 * q + 2]], 0.3 * a); c.fillRect(x0, y0, x1 - x0, y1 - y0);
      }
      c.strokeStyle = `rgba(255,255,255,${0.16 * a})`; c.lineWidth = 1; c.beginPath();
      const gy0 = Y(Math.max(0, vy0)), gy1 = Y(Math.min(RS, vy1)), gx0 = X(Math.max(0, vx0)), gx1 = X(Math.min(RS, vx1));
      for (let ix = ix0; ix <= ix1 + 1; ix++) { const x = sn(X(ix * s), 1); c.moveTo(x, gy0); c.lineTo(x, gy1); }
      for (let iy = iy0; iy <= iy1 + 1; iy++) { const y = sn(Y(iy * s), 1); c.moveTo(gx0, y); c.lineTo(gx1, y); }
      c.stroke();
    }

    // the molecules
    const rad = cl(0.22 * k, 0.55, 2.3), round = rad > 1.2;
    const dots = (idx, test) => {
      c.beginPath();
      for (const i of idx) { if (test && !test(i)) continue; const x = X(M.X[i]), y = Y(M.Y[i]); if (round) { c.moveTo(x + rad, y); c.arc(x, y, rad, 0, 6.2832); } else c.rect(x - rad, y - rad, 2 * rad, 2 * rad); }
      c.fill();
    };
    const vis = [];
    for (let i = 0; i < N; i++) { const x = M.X[i], y = M.Y[i]; if (x >= vx0 - 2 && x <= vx1 + 2 && y >= vy0 - 2 && y <= vy1 + 2) vis.push(i); }
    const kd = k * dpr;
    if (A.col > 0.01 && !round && kd <= 8) {        // zoomed out: blit a cached sprite instead of 14,586 fills a frame
      const q = kd <= 1 ? 1 : kd <= 2 ? 2 : kd <= 4 ? 4 : 8;
      c.save(); c.globalAlpha = A.col; c.imageSmoothingEnabled = true; c.drawImage(molSprite(q), X(0), Y(0), RS * k, RS * k); c.restore();
    } else if (A.col > 0.01) {
      c.globalAlpha = A.col;
      for (const i of vis) { c.fillStyle = colStr[i]; const x = X(M.X[i]), y = Y(M.Y[i]); if (round) { c.beginPath(); c.arc(x, y, rad * 1.08, 0, 6.2832); c.fill(); } else c.fillRect(x - rad, y - rad, 2 * rad, 2 * rad); }
      c.globalAlpha = 1;
    }
    if (A.band > 0.01) for (let b = 2; b >= 0; b--) { c.fillStyle = rgba(BC[b], A.band); dots(vis, i => M.BAND[i] === b); }

    // 1 · neighbours: the 15 µm reach and the random draw of up to 8
    if (A.nb > 0.01) {
      const a = A.nb, { nb, take } = neigh(i0);
      c.globalAlpha = a; for (const j of nb) { c.fillStyle = colStr[j]; c.beginPath(); c.arc(X(M.X[j]), Y(M.Y[j]), rad, 0, 6.2832); c.fill(); } c.globalAlpha = 1;
      c.setLineDash([3, 4]); c.strokeStyle = `rgba(255,255,255,${0.6 * a})`; c.lineWidth = 1; c.beginPath(); c.arc(MX, MY, 15 * k, 0, 6.2832); c.stroke(); c.setLineDash([]);
      c.strokeStyle = rgba(LC[0], 0.85 * a); c.lineWidth = 1.25; c.beginPath();
      for (const j of take) { c.moveTo(X(M.X[j]), Y(M.Y[j])); c.lineTo(MX, MY); }
      c.stroke();
      for (const j of take) { c.fillStyle = rgba(LC[0], a); c.strokeStyle = `rgba(5,6,8,${a})`; c.lineWidth = 1.5; c.beginPath(); c.arc(X(M.X[j]), Y(M.Y[j]), rad + 2.4, 0, 6.2832); c.fill(); c.stroke(); }
      const ang = -0.72, lx = MX + Math.cos(ang) * 15 * k, ly = MY + Math.sin(ang) * 15 * k;
      lab("r15", lx + 7, ly - 4, `<i class="fa-m">r</i> = 15 µm`, { a, ay: -1 });
      lab("k8", MX - Math.cos(ang) * 15 * k - 7, MY + Math.sin(-ang) * 15 * k + 6, `<i class="fa-m">k</i> ≤ 8`, { a, ax: -1, ay: 0, color: rgba(LC[0]) });
    }

    // 2 · 16 µm squares: 4 summaries each
    if (A.tok > 0.01) {
      const a = A.tok, s = 16, Lv = D.levels[0], n = Lv.n, ts = cl(s * k * 0.085, 2, 5.5), g = ts * 0.55, cix = Math.floor(mx / s), ciy = Math.floor(my / s);
      for (let iy = Math.max(0, Math.floor(vy0 / s)); iy <= Math.min(n - 1, Math.floor(vy1 / s)); iy++) for (let ix = Math.max(0, Math.floor(vx0 / s)); ix <= Math.min(n - 1, Math.floor(vx1 / s)); ix++) {
        if (!Lv.count[iy * n + ix]) continue;
        const me = ix === cix && iy === ciy, cx = X((ix + 0.5) * s), cy = Y((iy + 0.5) * s);
        c.fillStyle = me ? rgba(LC[0], a) : `rgba(255,255,255,${0.26 * a})`;
        for (let t = 0; t < 4; t++) c.fillRect(Math.round((cx - ts - g / 2 + (t % 2) * (ts + g)) * dpr) / dpr, Math.round((cy - ts - g / 2 + (t >> 1) * (ts + g)) * dpr) / dpr, ts, ts);
      }
      lab("tok", X((cix + 1) * s) + 8, Y((ciy + 0.5) * s), "4 summaries", { a, ay: -0.5, color: rgba(LC[0]) });
    }

    // 3 · building up: the molecule's nested squares, the current level's 3 x 3 neighbourhood
    for (let l = 0; l < 4; l++) {
      const s = LV[l], ix = Math.floor(mx / s), iy = Math.floor(my / s), an = A["n" + l], ah = A["h" + l];
      if (ah > 0.01) {
        c.lineWidth = 1;
        for (let a2 = -1; a2 <= 1; a2++) for (let b2 = -1; b2 <= 1; b2++) {
          if (!a2 && !b2) continue;
          const inside = inData(l, ix + a2, iy + b2);
          if (!inside) hatch(X((ix + a2) * s), Y((iy + b2) * s), s * k, s * k, LC[l], ah);
          c.strokeStyle = rgba(LC[l], (inside ? 0.85 : 0.5) * ah); c.setLineDash(inside ? [] : [4, 4]);
          srect(X((ix + a2) * s) + 1, Y((iy + b2) * s) + 1, s * k - 2, s * k - 2, 1);
        }
        c.setLineDash([]);
        lab("h3", Math.min(W - 6, X((ix + 2) * s)), Math.max(18, Y((iy - 1) * s) - 5), `<i class="fa-m">3 × 3</i>`, { a: ah, ax: -1, color: rgba(LC[l]) });
      }
      if (an > 0.01) {
        const cur = (S.step === 2 && l === S.level) || (S.step === 1 && l === 0);
        c.strokeStyle = cur ? `rgba(255,255,255,${an})` : rgba(LC[l], 0.95 * an); c.lineWidth = cur ? 1.75 : 1.25;
        srect(X(ix * s), Y(iy * s), s * k, s * k, c.lineWidth);
        if (cur) lab("lv", Math.max(6, X(ix * s)), Math.max(18, Y(iy * s) - 6), `${s} µm<i class="fa-m fa-g">ℓ</i> = ${l}`, { a: an, color: rgba(LC[l]) });
      }
    }

    // 4 · back down: the 2 x 2 nearest squares at 16 to 128 µm, bilinear weights, lines converging on the molecule
    if (A.sten > 0.01) {
      const a = A.sten, all = [];
      for (let l = 3; l >= 0; l--) {
        const s = LV[l];
        for (const [ix, iy, w] of stencil(mx, my, s, [0, 0])) {
          const inside = inData(l, ix, iy); all.push([l, ix, iy, w]);
          if (inside) { c.fillStyle = rgba(LC[l], (0.035 + 0.2 * w) * a); c.fillRect(X(ix * s), Y(iy * s), s * k, s * k); } else hatch(X(ix * s), Y(iy * s), s * k, s * k, LC[l], a * 0.8);
          c.strokeStyle = rgba(LC[l], (0.3 + 0.65 * w) * a); c.lineWidth = 0.8 + 1.6 * w; c.setLineDash(inside ? [] : [4, 4]);
          srect(X(ix * s) + 1, Y(iy * s) + 1, s * k - 2, s * k - 2, c.lineWidth);
        }
      }
      c.setLineDash([]);
      for (const [l, ix, iy, w] of all) {
        const s = LV[l], cx = X((ix + 0.5) * s), cy = Y((iy + 0.5) * s);
        c.strokeStyle = rgba(LC[l], (0.25 + 0.7 * w) * a); c.lineWidth = 0.6 + 2.4 * w; c.beginPath(); c.moveTo(cx, cy); c.lineTo(MX, MY); c.stroke();
        c.fillStyle = rgba(LC[l], a); c.beginPath(); c.arc(cx, cy, 1.6 + 1.6 * w, 0, 6.2832); c.fill();
      }
    }

    // 5 · one arrow: grids at one of 8 placements
    if (A.shift > 0.01) {
      const a = A.shift, o = PLACE8[S.place].map(v => v % 128);
      [[32, 0.1, 1], [64, 0.16, 1], [128, 0.34, 1.25]].forEach(([s, al, lw]) => {
        c.strokeStyle = `rgba(233,235,241,${al * a})`; c.lineWidth = lw; c.beginPath();
        const gy0 = Y(Math.max(0, vy0)), gy1 = Y(Math.min(RS, vy1)), gx0 = X(Math.max(0, vx0)), gx1 = X(Math.min(RS, vx1));
        for (let v = o[0] % s; v <= RS; v += s) if (v >= vx0 && v <= vx1) { const x = sn(X(v), lw); c.moveTo(x, gy0); c.lineTo(x, gy1); }
        for (let v = o[1] % s; v <= RS; v += s) if (v >= vy0 && v <= vy1) { const y = sn(Y(v), lw); c.moveTo(gx0, y); c.lineTo(gx1, y); }
        c.stroke();
      });
      // callout to the chosen molecule's colour
      const lx = MX + 26, ly = MY - 26;
      c.strokeStyle = `rgba(255,255,255,${0.75 * a})`; c.lineWidth = 1; c.beginPath(); c.moveTo(MX + 8, MY - 8); c.lineTo(lx, ly); c.lineTo(lx + 12, ly); c.stroke();
      lab("arrow", lx + 16, ly, `<i class="fa-sw" style="background:${colStr[i0]}"></i>its arrow, as a colour`, { a, ay: -0.5 });
    }

    // 6 · in our study: vessel cells, the 16 and 64 µm distances around the nearest one
    if (A.ves > 0.01) {
      const a = A.ves, v = nearVessel(i0), vx = X(v.x), vy = Y(v.y);
      [[16, 0.7], [64, 0.5]].forEach(([r, al]) => { c.setLineDash([3, 4]); c.strokeStyle = `rgba(255,255,255,${al * a})`; c.lineWidth = 1; c.beginPath(); c.arc(vx, vy, r * k, 0, 6.2832); c.stroke(); });
      c.setLineDash([]);
      lab("d16", vx + 16 * k + 6, vy, "16 µm", { a, ay: -0.5 });
      lab("d64", vx + 64 * k + 6, vy, "64 µm", { a, ay: -0.5 });
      for (const p of D.vessels) {
        if (p.x < -4 || p.y < -4 || p.x > RS + 4 || p.y > RS + 4) continue;
        const x = X(p.x), y = Y(p.y); if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
        c.fillStyle = `rgba(5,6,8,${0.7 * a})`; c.beginPath(); c.arc(x, y, 5.5, 0, 6.2832); c.fill();
        c.strokeStyle = `rgba(255,255,255,${a})`; c.lineWidth = 1.5; c.beginPath(); c.arc(x, y, 5, 0, 6.2832); c.stroke();
      }
      const d = M.D[i0], b = M.BAND[i0];
      if (d > 6) { c.strokeStyle = `rgba(255,255,255,${0.85 * a})`; c.lineWidth = 1; c.beginPath(); c.moveTo(MX, MY); c.lineTo(vx, vy); c.stroke(); }
      if (W >= 560) lab("dist", MX - 10, MY - 10, `${d.toFixed(d < 10 ? 1 : 0)} µm from a vessel cell · <b style="color:${rgba(BC[b] && b === 2 ? [142, 154, 184] : BC[b])}">${["vessel", "ring", "far"][b]}</b>`, { a, ax: -1 });
    }

    // the edge label when the camera sees past the sample
    if (A.edge > 0.01 && Y(0) > 26) lab("edge", Math.min(W - 6, X(RS)), Y(0) - 6, "edge of the 256 µm sample", { a: A.edge, cls: "fa-dim", ax: -1 });

    // the chosen molecule
    const big = S.step >= 4 ? 6.5 : 5.5;
    c.fillStyle = A.shift > 0.5 ? colStr[i0] : A.band > 0.5 ? rgba(BC[M.BAND[i0]]) : "#fff";
    c.strokeStyle = "#050608"; c.lineWidth = 3; c.beginPath(); c.arc(MX, MY, big, 0, 6.2832); c.stroke();
    c.beginPath(); c.arc(MX, MY, big - 2.2, 0, 6.2832); c.fill();
    c.strokeStyle = "#fff"; c.lineWidth = 1.5; c.beginPath(); c.arc(MX, MY, big, 0, 6.2832); c.stroke();

    // scale bar, bottom right
    const um = [1, 2, 5, 10, 20, 50, 100].find(u => u * k >= Math.min(96, W * 0.16)) || 100, bw = um * k, bx = W - 16 - bw, by = H - 16;
    c.fillStyle = "rgba(5,6,8,0.78)"; c.fillRect(Math.round(bx) - 8, by - 22, Math.round(bw) + 16, 30);
    c.fillStyle = "rgba(255,255,255,0.9)"; c.fillRect(Math.round(bx), Math.round(by), Math.round(bw), 1.5);
    lab("sb", bx + bw / 2, by - 5, `${um} µm`, { ax: -0.5 });
    syncLabels();
  }
  const labEls = new Map();
  function syncLabels() {
    const seen = new Set(), placed = [];
    for (const w of want) {
      seen.add(w.key);
      let el = labEls.get(w.key);
      if (!el) { el = document.createElement("span"); el.className = "z2-l"; labsEl.appendChild(el); labEls.set(w.key, el); }
      if (el._h !== w.html) { el.innerHTML = w.html; el._h = w.html; el._w = 0; el._hh = 0; }
      const cls = "z2-l " + w.cls; if (el.className !== cls) el.className = cls;
      el.style.color = w.color;
      // keep labels inside the view; a label that would touch an earlier one is hidden (earlier calls win)
      const bw = el._w || (el._w = el.offsetWidth), bh = el._hh || (el._hh = el.offsetHeight), x = cl(w.x + w.ax * bw, 4, W - bw - 4), y = w.y + w.ay * bh;
      const box = [x - 12, y - 2, x + bw + 12, y + bh + 2], hit = w.a > 0.05 && placed.some(q => box[0] < q[2] && box[2] > q[0] && box[1] < q[3] && box[3] > q[1]);
      if (!hit && w.a > 0.05) placed.push(box);
      el.style.opacity = hit ? "0" : w.a.toFixed(3);
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
    }
    for (const [k, el] of labEls) if (!seen.has(k)) { el.remove(); labEls.delete(k); }
  }

  // ---------------------------------------------------------------- the zoom ladder (log scale, µm)
  const L0 = Math.log2(8), L1 = Math.log2(1024);
  function buildLadder() {
    if (!M) return;
    const r = ladW.getBoundingClientRect(), w = r.width, h = r.height; if (!w || !h) return;
    const vert = h > w * 1.2;
    let P;
    if (vert) { const ax = Math.max(64, w - 124), t = 34, b = h - 46; P = (um, n = 0) => [ax + n, b - ((Math.log2(um) - L0) / (L1 - L0)) * (b - t)]; }
    else { const ay = 44, l = 18, rr = w - 20; P = (um, n = 0) => [l + ((Math.log2(um) - L0) / (L1 - L0)) * (rr - l), ay + n]; }
    lad = { P, vert, w, h };
    const s = S.step, i0 = shown(), out = [];
    const T = (um, n, txt, o = {}) => { const [x, y] = P(um, n), dx = (vert ? 0 : o.dx || 0), dy = (vert ? 4 + (o.dy || 0) : o.dy || 0); out.push(`<text x="${(x + (vert ? o.dx || 0 : dx)).toFixed(1)}" y="${(y + dy).toFixed(1)}" text-anchor="${o.anchor || (vert ? (n < 0 ? "end" : "start") : "middle")}" class="${o.cls || ""}" ${o.fill ? `fill="${o.fill}"` : ""} ${o.op != null ? `opacity="${o.op}"` : ""}>${txt}</text>`); };
    const line = (p, q, st) => out.push(`<line x1="${p[0].toFixed(1)}" y1="${p[1].toFixed(1)}" x2="${q[0].toFixed(1)}" y2="${q[1].toFixed(1)}" ${st}/>`);
    const tick = (um, n0, n1) => [P(um, n0), P(um, n1)];
    if (vert) out.push(`<text x="0" y="11" class="fa-k fa-t-dim">Scale<tspan class="fa-u" dx="8">µm, log</tspan></text>`);
    // axis
    line(P(8), P(1024), `stroke="rgba(255,255,255,0.26)" stroke-width="1"`);
    // study bands on the axis (step 6)
    if (s === 5) {
      [[8, 16, 0], [16, 64, 1], [64, 1024, 2]].forEach(([a, b, k]) => line(P(a), P(b), `stroke="${rgba(BC[k])}" stroke-width="4"`));
      if (vert) {
        T(11.3, -10, "vessel", { fill: rgba(BC[0]), dy: -7 }); T(11.3, -10, "0–16 µm", { cls: "fa-t-dim", dy: 8 });
        T(32, -10, "ring", { fill: rgba(BC[1]), dy: -7 }); T(32, -10, "16–64 µm", { cls: "fa-t-dim", dy: 8 });
        T(108, -10, "far", { fill: "#8e9ab8", dy: -7 }); T(108, -10, "≥ 64 µm", { cls: "fa-t-dim", dy: 8 });
      } else {
        T(11.3, 0, "vessel", { fill: rgba(BC[0]), dy: 42 }); T(32, 0, "ring 16–64", { fill: rgba(BC[1]), dy: 42 }); T(200, 0, "far ≥ 64", { fill: "#8e9ab8", dy: 42 });
      }
    }
    // rungs: Laminar's square sizes
    RUNGS.forEach((um, l) => {
      const col = l < 4 ? LC[l] : [233, 235, 241];
      const lit = s === 1 ? l === 0 : s === 2 ? l <= S.level : s === 3 || s === 4 ? l < 4 : s === 5 ? l < 3 : false;
      const built = s === 2 && l >= 4;
      const op = lit ? 1 : built ? 0.55 : 0.32;
      const [p, q] = vert ? tick(um, 0, lit ? 14 : 9) : tick(um, 0, lit ? 8 : 5);
      line(p, q, `stroke="${rgba(col, op)}" stroke-width="${lit ? 2 : 1}"`);
      const name = vert ? `${fmt(um)} µm` : fmt(um);
      if (!(s === 0 && um === 16)) T(um, vert ? 22 : 20, name, { fill: lit ? rgba(col) : "#8a8a92", op: 1, dy: vert ? 0 : 0 });
      if (vert && l < 4 && s !== 3 && !(s === 0 && l === 0)) T(um, 78, `ℓ = ${l}`, { cls: "fa-m", fill: lit ? "#e9ebf1" : "#8a8a92", op: 1 });
    });
    if (!vert) T(8, 20, "µm", { cls: "fa-t-dim" });
    // step 1: the 15 µm reach sits just below the 16 µm square
    if (s === 0) {
      const [p, q] = vert ? tick(15, 0, 14) : tick(15, 0, 8);
      line(p, q, `stroke="#fff" stroke-width="1.5" stroke-dasharray="2 2"`);
      T(15, vert ? 22 : 20, vert ? "15 µm reach" : "15", { fill: "#fff" });
      if (vert) T(15, 22, "≤ 8 neighbours", { cls: "fa-t-dim", dy: 15 });
    }
    // step 4: this molecule's 2 x 2 weights at each level, laid out as the squares sit around it
    if (s === 3) {
      const mx = M.X[i0], my = M.Y[i0];
      LV.forEach((sz, l) => {
        const st = stencil(mx, my, sz, [0, 0]), minx = Math.min(...st.map(t => t[0])), miny = Math.min(...st.map(t => t[1]));
        const cs = vert ? 10 : 8, g = 2, [gx, gy] = vert ? P(sz, 70) : P(sz, 46);
        const ox = vert ? gx : gx - cs - g / 2, oy = gy - cs - g / 2;
        for (const [ix, iy, w] of st) out.push(`<rect x="${(ox + (ix - minx) * (cs + g)).toFixed(1)}" y="${(oy + (iy - miny) * (cs + g)).toFixed(1)}" width="${cs}" height="${cs}" fill="${rgba(LC[l], 0.1 + 0.9 * Math.min(1, w * 1.6))}" stroke="${rgba(LC[l], 0.7)}" stroke-width="0.75"/>`);
        if (vert) { const best = Math.max(...st.map(t => t[2])); T(sz, 70 + 2 * cs + g + 5, best.toFixed(2), { fill: rgba(LC[l]) }); }
      });
      if (vert) T(8, 22, "2 × 2 weights", { cls: "fa-t-dim", dy: 16 });
    }
    // step 5: the four levels and the molecule's own signal become one arrow
    if (s === 4) {
      const col = colStr[i0];
      if (vert) {
        const ax = P(8)[0], ys = P(8)[1] + 26, xs = ax - 40;
        LV.forEach((sz, l) => { const [, y] = P(sz); const x = xs + 3 * l - 4.5; out.push(`<path d="M${ax - 3} ${y.toFixed(1)} H${(x + 10).toFixed(1)} Q${x.toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${(y + 10).toFixed(1)} V${(ys - 9).toFixed(1)}" fill="none" stroke="${rgba(LC[l], 0.85)}" stroke-width="1.25"/>`); });
        out.push(`<circle cx="${xs}" cy="${ys}" r="7" fill="${col}" stroke="#fff" stroke-width="1.5"/>`);
        out.push(`<text x="${xs + 14}" y="${ys + 4}" class="fa-t-hd">its arrow</text>`);
      } else {
        const [x, y] = P(8, 44); out.push(`<circle cx="${x + 4}" cy="${y - 4}" r="6" fill="${col}" stroke="#fff" stroke-width="1.5"/><text x="${x + 16}" y="${y}" class="fa-t-hd">16–128 µm + own signal → its arrow</text>`);
      }
    }
    // the camera: how wide the view is, on the same axis
    out.push(`<g class="fa-cam">${vert
      ? `<path d="M-15 -4.5 L-3 0 L-15 4.5 Z" fill="#fff"/><text x="-20" y="-3" text-anchor="end" class="fa-t-cam">view</text><text x="-20" y="11" text-anchor="end" class="fa-t-hd" data-v></text>`
      : `<path d="M-4.5 -14 L0 -4 L4.5 -14 Z" fill="#fff"/><text x="0" y="-20" text-anchor="middle" class="fa-t-hd" data-v></text>`}</g>`);
    svg.innerHTML = out.join("");
    lad.g = svg.querySelector(".fa-cam"); lad.v = svg.querySelector("[data-v]"); lad.last = "";
    camMarker(true);
  }
  function camMarker(force) {
    if (!lad || !lad.g) return;
    const um = cl(cam.s, 8, 1024), [x, y] = lad.P(um);
    lad.g.setAttribute("transform", `translate(${x.toFixed(1)},${y.toFixed(1)})`);
    const t = `${Math.round(cam.s)} µm`;
    if (force || t !== lad.last) { lad.v.textContent = lad.vert ? t : `view ${t}`; lad.last = t; }
    // in step 6 the camera label would sit on the band labels: tuck it to the other side
  }

  // ---------------------------------------------------------------- key line under the view
  function setKey() {
    if (!M) return;
    const i0 = shown(), sep = `<span class="fa-sep" aria-hidden="true">·</span>`;
    let h = "";
    switch (S.step) {
      case 0: { const { nb, take } = neigh(i0); h = `<i class="fa-sw" style="background:${rgba(LC[0])}"></i>${take.length} of the ${nb.length} molecules within 15 µm, picked at random${sep}<i class="fa-ring"></i>15 µm reach`; break; }
      case 1: h = `squares tinted by the summed arrows of their molecules${sep}<i class="fa-tk"></i>4 summaries per square`; break;
      case 2: { const sz = LV[S.level]; h = `white: the molecule's <b style="color:${rgba(LC[S.level])}">${sz} µm</b> square${sep}outlines: its 8 neighbours${sep}smaller squares nest inside${sep}dashed: beyond this 256 µm sample`; break; }
      case 3: h = `line width and shading: how much each square counts (bilinear weights)${sep}dashed: beyond this sample`; break;
      case 4: { const o = PLACE8[S.place].map(v => v % 128); h = `every molecule in its own colour: one colour per arrow${sep}grid placement ${S.place + 1} of 8, shifted ${o[0]}, ${o[1]} µm`; break; }
      default: h = [0, 1, 2].map(b => `<i class="fa-sw" style="background:${rgba(BC[b])}"></i>${["vessel 0–16 µm", "ring 16–64 µm", "far ≥ 64 µm"][b]} <b>${bandPct[b]}%</b>`).join(sep) + ` of this region's molecules${sep}<i class="fa-vc"></i>SEA-AD vessel cells` + (W < 560 ? `<br>chosen molecule: ${distTxt(i0)}` : "");
    }
    if (keyEl._h !== h) { keyEl.innerHTML = h; keyEl._h = h; }
  }

  // ---------------------------------------------------------------- steps, play, progress
  function go(i, user) {
    S.step = i; S.t = 0; S.level = S.playing ? 0 : qLevel; S.place = 0;
    tabs.forEach((b, j) => { b.setAttribute("aria-selected", String(j === i)); b.tabIndex = j === i ? 0 : -1; });
    panes.forEach(p => { p.hidden = +p.dataset.for !== i; });
    if (tabs[i]) panel?.setAttribute("aria-labelledby", tabs[i].id);
    if (user) panel?.setAttribute("aria-live", "polite");
    retarget(); buildLadder(); setKey(); dirty = true; kick();
  }
  function progress() {
    const el = tabs[S.step] && tabs[S.step].querySelector("i"); if (!el) return;
    const p = S.playing ? `${Math.min(100, (S.t / DUR[S.step]) * 100).toFixed(1)}%` : "100%";
    if (el._p !== p) { el.style.setProperty("--p", p); el._p = p; }
    for (const b of tabs) if (b !== tabs[S.step]) { const e = b.querySelector("i"); if (e._p !== "0%") { e.style.setProperty("--p", "0%"); e._p = "0%"; } }
  }
  function setPlaying(on) {
    S.playing = on;
    playB?.setAttribute("aria-pressed", String(on));
    panel?.setAttribute("aria-live", on ? "off" : "polite");
    if (on && S.step === 2) S.t = S.level * LVL_MS;
    dirty = true; kick();
  }
  playB?.addEventListener("click", () => setPlaying(!S.playing));
  tabs.forEach((b, j) => b.addEventListener("click", () => go(j, true)));
  $(".z2-stp .fa-tabs")?.addEventListener("keydown", e => {
    const j = tabs.indexOf(document.activeElement); if (j < 0) return;
    const to = { ArrowRight: (j + 1) % 6, ArrowLeft: (j + 5) % 6, Home: 0, End: 5 }[e.key];
    if (to == null) return;
    e.preventDefault(); tabs[to].focus(); go(to, true);
  });

  // ---------------------------------------------------------------- pointer + keyboard on the view
  const toWorld = (px, py) => { const k = Math.min(W, H) / cam.s; return [cam.x + (px - W / 2) / k, cam.y + (py - H / 2) / k, k]; };
  const pickPx = (e, R) => { const r = view.getBoundingClientRect(), [x, y, k] = toWorld(e.clientX - r.left, e.clientY - r.top); return nearestWithin(x, y, Math.max(0.6, R / k)); };
  function hint() {
    hintEl.textContent = S.pinned ? (TOUCH ? "kept · tap empty space to release" : "kept · Esc or click empty space to release") : TOUCH ? "tap a molecule to keep it" : "point at a molecule · click to keep";
  }
  function pin(i, quiet) {
    S.mol = i; S.pinned = i !== home; S.hover = -1; S.cur = [M.X[i], M.Y[i]];
    retarget(); buildLadder(); setKey(); hint();
    if (!quiet) emit("mol", { i, pin: true });
  }
  function unpin(quiet) { S.pinned = false; S.mol = home; S.hover = -1; S.cur = [M.X[home], M.Y[home]]; retarget(); buildLadder(); setKey(); hint(); if (!quiet) emit("mol", { i: home, pin: true }); }
  function hover(i, quiet) { if (i === S.hover) return; S.hover = i; dirty = true; buildLadder(); setKey(); kick(); if (!quiet) emit("mol", { i, pin: false }); }
  if (BUS) {
    BUS.addEventListener("mol", e => { const d = e.detail; if (d.src === "a2" || !M) return; if (d.pin) { if (d.i === home) unpin(true); else pin(d.i, true); } else if (!S.pinned) hover(d.i, true); });
    BUS.addEventListener("step", e => { const d = e.detail; if (!M) { S.pendingStep = d; return; } follow(d); });
    BUS.addEventListener("lev", e => { if (!M || S.level === e.detail.lev) return; S.level = e.detail.lev; retarget(); buildLadder(); setKey(); });
    BUS.addEventListener("place", e => { if (!M) return; S.place = e.detail.place; dirty = true; setKey(); kick(); });
  }
  function follow(d) {
    S.step = d.i; S.t = 0; S.level = d.lev; S.place = d.place || 0;
    tabs.forEach((b, j) => { b.setAttribute("aria-selected", String(j === d.i)); b.tabIndex = j === d.i ? 0 : -1; });
    panes.forEach(p => { p.hidden = +p.dataset.for !== d.i; });
    retarget(); buildLadder(); setKey(); dirty = true; kick();
  }
  view.addEventListener("pointermove", e => {
    if (e.pointerType !== "mouse" || !M || S.pinned) return;
    hover(pickPx(e, 14));
  });
  view.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") { S.inside = true; if (BUS) BUS.held = true; } });
  view.addEventListener("pointerleave", () => { S.inside = false; if (BUS) BUS.held = false; });
  const fig = root;
  fig.addEventListener("focusin", e => { S.kfocus = (e.target === view || e.target.closest(".z2-stp")) && e.target.matches(":focus-visible"); });
  fig.addEventListener("focusout", e => { if (!e.relatedTarget || !fig.contains(e.relatedTarget)) S.kfocus = false; });
  view.addEventListener("pointerleave", () => { if (S.hover >= 0) hover(-1); });
  let down = null;
  view.addEventListener("pointerdown", e => { down = [e.clientX, e.clientY]; });
  view.addEventListener("pointerup", e => {
    if (!down || !M) return;
    const moved = Math.hypot(e.clientX - down[0], e.clientY - down[1]); down = null;
    if (moved > 10) return;
    const i = pickPx(e, e.pointerType === "mouse" ? 16 : 26);
    if (i >= 0) pin(i); else if (S.pinned) unpin();
  });
  view.addEventListener("keydown", e => {
    if (!M) return;
    const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (v) {
      e.preventDefault();
      const stp = Math.max(1.5, cam.s / 24) * (e.shiftKey ? 4 : 1);
      S.cur = [cl(S.cur[0] + v[0] * stp, 0, RS), cl(S.cur[1] + v[1] * stp, 0, RS)];
      pin(nearest(S.cur[0], S.cur[1]));
    } else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pin(nearest(S.cur[0], S.cur[1])); }
    else if (e.key === "Escape" && S.pinned) { e.preventDefault(); unpin(); }
  });

  // ---------------------------------------------------------------- sizing, visibility, start
  function resize() {
    const r = view.getBoundingClientRect(); if (!r.width || !r.height) return;   // hidden: keep the last size
    W = r.width; H = r.height; dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    for (const el of labEls.values()) { el._w = 0; el._hh = 0; }
    buildLadder(); setKey(); dirty = true; kick();
  }
  new ResizeObserver(resize).observe(view);
  new ResizeObserver(() => buildLadder()).observe(ladW);
  if ("IntersectionObserver" in window) new IntersectionObserver(es => { S.onscreen = es[0].isIntersecting; if (S.onscreen) kick(); }, { threshold: 0.25 }).observe(view);
  document.addEventListener("visibilitychange", () => { last = 0; kick(); });

  setPlaying(S.playing); hint();
  loadAData().then(d => {
    D = d; M = d.mol; N = M.n; RS = d.rs;
    colStr = Array.from({ length: N }, (_, i) => `rgb(${M.RGB[3 * i]},${M.RGB[3 * i + 1]},${M.RGB[3 * i + 2]})`);
    NB = Math.ceil(RS / 8); bins = Array.from({ length: NB * NB }, () => []);
    for (let i = 0; i < N; i++) bins[cl(Math.floor(M.Y[i] / 8), 0, NB - 1) * NB + cl(Math.floor(M.X[i] / 8), 0, NB - 1)].push(i);
    home = d.home.i; S.mol = home; S.cur = [M.X[home], M.Y[home]];
    const bc = [0, 0, 0]; for (let i = 0; i < N; i++) bc[M.BAND[i]]++;
    bandPct = bc.map(v => ((100 * v) / N).toFixed(1));
    loadEl.hidden = true;
    if (S.pendingStep) follow(S.pendingStep); else go(qStep >= 0 ? qStep : 0);
    retarget(true);
  }).catch(err => { loadEl.textContent = "Could not load the molecules (" + err.message + ")"; console.error(err); });
})(root);
    loadAData().then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))).then(() => {
      root.classList.add("fa-ready");
      const q = HOOK.queued.splice(0); for (const [n, a] of q) if (HOOK.api) HOOK.api[n](...a);
      readyRes();
    }, () => {});
  }
  let booted = false;
  const start = () => { if (!booted) { booted = true; boot(); } };
  if ("IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: "600px 0px" });
    io.observe(root);
  } else start();
})();
