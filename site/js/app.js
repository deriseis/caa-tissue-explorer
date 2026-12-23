// CAA Tissue Explorer v1: two linked WebGL panels (one donor each), every RNA molecule drawn as a point.
// Each panel shows one depth-matched 0.5 x 0.5 mm tile; an Upper / Deep switch swaps the tile in both panels.
// Data comes from data/meta.json + data/<donor>-<depth>.bin (built by build_data.py; layout documented there).
"use strict";

const NONE_CELL = 65535;
const N_GROUPS = 10;          // must match the array sizes in the vertex shader
const BASE_UM = 1.8;          // drawn size of one molecule in micrometres (clamped in pixels)
const GRID_UM = 8;            // bin size of the hover lookup grid
const state = { cx: 0, cy: 0, z: 1, emph: "vessels", hidden: new Set(), gene: -1, depth: "upper" };
let META = null, SIZE = 500, panels = [], fitScale = 1, dirty = true, activeStage = null, realGenes = [];
const tiles = {};
// touch screens get touch wording (tap, pinch) instead of hover / wheel / Esc
const TOUCH = matchMedia("(hover: none), (pointer: coarse)").matches;             // key -> { win, bytes, n, x, y, cell, gene, grp, grid, vesselCells }

const $ = (s, r = document) => r.querySelector(s);
const fmt = n => n.toLocaleString("en-US");
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const pct = (a, b) => (b ? Math.round(100 * a / b) : 0);

// ---------- WebGL ----------
const VS = `
precision highp float;
attribute float a_x, a_y, a_cell, a_gene, a_grp;
uniform vec2 u_c, u_half; uniform float u_s, u_pt, u_dpr, u_mode, u_gene, u_cellSel;
uniform float u_alpha[10], u_big[10]; uniform vec3 u_col[10];
varying vec4 v_col; varying float v_round;
void main() {
  float a = 0.0, big = 1.0; vec3 c = vec3(0.0);
  for (int i = 0; i < 10; i++) { if (float(i) == a_grp) { a = u_alpha[i]; c = u_col[i]; big = u_big[i]; } }
  float size = u_pt * big;
  if (u_mode < 0.5) {
    if (u_gene >= 0.0) { c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.3) * 0.75; a *= 0.2; }
  } else if (u_mode < 1.5) {
    if (abs(a_gene - u_gene) > 0.5 || a <= 0.0) a = 0.0; else a = 1.0;
    c = mix(c, vec3(1.0), 0.4); size = max(u_pt * 1.9, 3.2 * u_dpr);
  } else {
    if (abs(a_cell - u_cellSel) > 0.5 || a <= 0.0) a = 0.0; else a = 1.0;
    c = mix(c, vec3(1.0), 0.65); size = max(u_pt * 1.5, 2.6 * u_dpr);
  }
  if (a <= 0.001) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; v_col = vec4(0.0); v_round = 0.0; return; }
  vec2 p = (vec2(a_x, a_y) - u_c) * u_s / u_half;
  gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
  gl_PointSize = size; v_col = vec4(c, a); v_round = size > 3.0 ? 1.0 : 0.0;
}`;
const FS = `
precision mediump float;
varying vec4 v_col; varying float v_round;
void main() {
  float a = v_col.a;
  if (v_round > 0.5) { float r = length(gl_PointCoord - 0.5); a *= 1.0 - smoothstep(0.36, 0.5, r); }
  if (a <= 0.003) discard;
  gl_FragColor = vec4(v_col.rgb * a, a);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function initGL(p) {
  const gl = p.gl || p.canvas.getContext("webgl", { antialias: false, alpha: false, premultipliedAlpha: true });
  if (!gl) throw new Error("WebGL is not available in this browser.");
  const prog = gl.createProgram();
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const u = {}; for (const k of ["u_c", "u_half", "u_s", "u_pt", "u_dpr", "u_mode", "u_gene", "u_cellSel", "u_alpha", "u_big", "u_col"]) u[k] = gl.getUniformLocation(prog, k);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  p.gl = gl; p.u = u; p.prog = prog; p.buf = gl.createBuffer(); p.uploaded = null;
}
// (Re)upload the current tile's molecules; attribute offsets depend on n, so re-point them each time.
function upload(p) {
  const { gl, prog, t } = p;
  if (p.uploaded === t.win.key) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, p.buf); gl.bufferData(gl.ARRAY_BUFFER, t.bytes, gl.STATIC_DRAW);
  const n = t.n, attr = (name, type, off) => { const l = gl.getAttribLocation(prog, name); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 1, type, false, 0, off); };
  attr("a_x", gl.FLOAT, 0); attr("a_y", gl.FLOAT, 4 * n); attr("a_cell", gl.UNSIGNED_SHORT, 8 * n);
  attr("a_gene", gl.UNSIGNED_BYTE, 10 * n); attr("a_grp", gl.UNSIGNED_BYTE, 11 * n);
  p.uploaded = t.win.key;
}
function bindContextLoss(p) {
  p.canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); p.lost = true; });
  p.canvas.addEventListener("webglcontextrestored", () => {
    try { initGL(p); upload(p); p.lost = false; dirty = true; } catch (err) { console.error(err); }
  });
}

function groupAlpha() {
  return META.groups.map(g => {
    if (state.hidden.has(g.key)) return 0;
    if (state.emph === "vessels") return g.vessel ? 1 : g.key === "none" ? 0.3 : 0.4;
    return g.key === "none" ? 0.45 : 0.85;
  });
}
function groupBig() { return META.groups.map(g => (state.emph === "vessels" && g.vessel ? 1.75 : 1)); }
// "Highlight vessels" also greys the other cell colours part way, so the four vessel colours stand out
function groupColors() {
  return META.groups.flatMap(g => {
    const c = hex(g.color);
    if (state.emph !== "vessels" || g.vessel) return c;
    const l = 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    return c.map(v => v * 0.55 + l * 0.45);
  });
}

function draw(p) {
  if (p.lost) return;
  const { gl, u } = p, dpr = window.devicePixelRatio || 1, n = p.t.n;
  const s = fitScale * state.z;
  gl.viewport(0, 0, p.canvas.width, p.canvas.height);
  gl.clearColor(0.02, 0.024, 0.031, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.uniform2f(u.u_c, state.cx, state.cy); gl.uniform2f(u.u_half, p.w / 2, p.h / 2); gl.uniform1f(u.u_s, s);
  gl.uniform1f(u.u_pt, Math.min(Math.max(BASE_UM * s, 1.15), 9) * dpr); gl.uniform1f(u.u_dpr, dpr);
  gl.uniform1fv(u.u_alpha, groupAlpha()); gl.uniform1fv(u.u_big, groupBig()); gl.uniform3fv(u.u_col, groupColors());
  gl.uniform1f(u.u_gene, state.gene); gl.uniform1f(u.u_cellSel, p.hoverCell);
  gl.uniform1f(u.u_mode, 0); gl.drawArrays(gl.POINTS, 0, n);
  if (state.gene >= 0) { gl.uniform1f(u.u_mode, 1); gl.drawArrays(gl.POINTS, 0, n); }
  if (p.hoverCell >= 0) { gl.uniform1f(u.u_mode, 2); gl.drawArrays(gl.POINTS, 0, n); }
}

// ---------- overlays ----------
const NICE = [10, 20, 50, 100, 200, 250, 500];
function overlays(p) {
  const s = fitScale * state.z;
  const toPx = (x, y) => [(x - state.cx) * s + p.w / 2, (y - state.cy) * s + p.h / 2];
  const [bx, by] = toPx(0, 0), [bw, bh] = p.t.win.size_um.map(v => v * s);
  const r = $(".bounds", p.svg);
  r.setAttribute("x", bx); r.setAttribute("y", by); r.setAttribute("width", bw); r.setAttribute("height", bh);
  const um = NICE.reduce((best, v) => (v * s <= p.w * 0.22 ? v : best), NICE[0]);
  $(".scalebar .bar", p.el).style.width = `${um * s}px`;
  $(".scalebar .lbl", p.el).textContent = `${um} µm`;
  vrings(p, s, toPx);
}
function frame() {
  if (dirty) { dirty = false; for (const p of panels) { draw(p); overlays(p); } }
  requestAnimationFrame(frame);
}
const redraw = () => { dirty = true; saveHash(); };

// ---------- hover lookup ----------
function buildGrid(t) {
  const nb = Math.ceil((SIZE + 2) / GRID_UM), nbin = nb * nb, n = t.n, start = new Uint32Array(nbin + 1), idx = new Uint32Array(n);
  const bin = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const bx = Math.min(nb - 1, Math.max(0, (t.x[i] / GRID_UM) | 0)), by = Math.min(nb - 1, Math.max(0, (t.y[i] / GRID_UM) | 0));
    bin[i] = by * nb + bx; start[bin[i] + 1]++;
  }
  for (let b = 0; b < nbin; b++) start[b + 1] += start[b];
  const fill = start.slice(0, nbin);
  for (let i = 0; i < n; i++) idx[fill[bin[i]]++] = i;
  t.grid = { nb, start, idx };
}
function nearest(t, x, y, rUm) {
  const { nb, start, idx } = t.grid, alpha = groupAlpha();
  const rb = Math.ceil(rUm / GRID_UM), cx = (x / GRID_UM) | 0, cy = (y / GRID_UM) | 0;
  let best = -1, bd = rUm * rUm;
  for (let by = Math.max(0, cy - rb); by <= Math.min(nb - 1, cy + rb); by++)
    for (let bx = Math.max(0, cx - rb); bx <= Math.min(nb - 1, cx + rb); bx++) {
      const b = by * nb + bx;
      for (let k = start[b]; k < start[b + 1]; k++) {
        const i = idx[k];
        if (alpha[t.grp[i]] === 0 || (state.gene >= 0 && t.gene[i] !== state.gene)) continue;
        const dx = t.x[i] - x, dy = t.y[i] - y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      }
    }
  return best;
}
function readout(p, x, y, i) {
  const ro = p.readoutEl, t = p.t, win = t.win;
  const pos = `<span class="dim">x</span> ${x.toFixed(0)} µm  <span class="dim">y</span> ${y.toFixed(0)} µm`;
  if (i < 0) { ro.innerHTML = `${pos}<br><span class="dim">No visible molecule under the cursor.</span>`; return; }
  const gname = META.genes[t.gene[i]], c = t.cell[i];
  let where;
  if (c === NONE_CELL) where = `<span class="dim">outside any cell</span>`;
  else {
    const cell = win.cells[c], g = META.groups[cell[0]];
    if (cell[1] < 0) where = `<span class="dim">in a cell without a SEA-AD label</span>`;
    else {
      const layer = cell[2] >= 0 && win.layers[cell[2]] ? ` · layer ${win.layers[cell[2]]}` : "";
      const depth = cell[3] != null ? ` · ${fmt(cell[3])} µm below the pia` : "";
      where = `<span class="sw" style="background:${g.color}"></span>${g.label} <span class="dim">(${win.supertypes[cell[1]]})</span>${layer}${depth}`;
    }
  }
  ro.innerHTML = `${pos}<br><span class="g">${gname}</span> molecule, ${where}`;
}

// ---------- interaction ----------
function clampView() {
  if (!Number.isFinite(state.z)) state.z = 1;
  if (!Number.isFinite(state.cx)) state.cx = SIZE / 2;
  if (!Number.isFinite(state.cy)) state.cy = SIZE / 2;
  state.z = Math.min(Math.max(state.z, 0.6), 60);
  const lo = -0.1 * SIZE, hi = 1.1 * SIZE;
  state.cx = Math.min(Math.max(state.cx, lo), hi); state.cy = Math.min(Math.max(state.cy, lo), hi);
}
function resetView() {
  stopFly(); state.cx = SIZE / 2; state.cy = SIZE / 2; state.z = 1; redraw();
  if (spotIdx >= 0) { spotIdx = -1; $("#vessel-status").textContent = VESSEL_HINT; }   // the next press starts at group 1
  closeFinder(false);
}
function zoomAt(p, mx, my, f) {
  const s = fitScale * state.z, wx = state.cx + (mx - p.w / 2) / s, wy = state.cy + (my - p.h / 2) / s;
  state.z *= f; clampView();
  const s2 = fitScale * state.z; state.cx = wx - (mx - p.w / 2) / s2; state.cy = wy - (my - p.h / 2) / s2; clampView();
  redraw();
}
function toWorld(p, mx, my) { const s = fitScale * state.z; return [state.cx + (mx - p.w / 2) / s, state.cy + (my - p.h / 2) / s]; }

function hover(p, mx, my) {
  const [x, y] = toWorld(p, mx, my), s = fitScale * state.z;
  const i = nearest(p.t, x, y, Math.max(1.5, 9 / s));
  readout(p, x, y, i);
  const cell = i >= 0 && p.t.cell[i] !== NONE_CELL ? p.t.cell[i] : -1;
  if (cell !== p.hoverCell) { p.hoverCell = cell; dirty = true; }
  for (const o of panels) {
    if (o === p) { o.svg.classList.remove("show-ghost"); continue; }
    o.svg.classList.add("show-ghost");
    for (const el of o.svg.querySelectorAll("circle")) { el.setAttribute("cx", mx); el.setAttribute("cy", my); }
    if (o.hoverCell !== -1) { o.hoverCell = -1; dirty = true; }
  }
}
function leave(p) {
  for (const o of panels) { o.svg.classList.remove("show-ghost"); if (o.hoverCell !== -1) { o.hoverCell = -1; dirty = true; } }
  p.readoutEl.innerHTML = `<span class="dim">${TOUCH ? "Tap" : "Hover"} the tissue to read a molecule.</span>`;
}

// Scroll-wheel zoom is opt-in so the page still scrolls past the panels: hold Ctrl/⌘, or click a panel first
// (released by Escape, by the mouse leaving the panel, or by clicking/tapping elsewhere).
function setActive(p) {
  if (activeStage === p) return;
  if (activeStage) activeStage.stage.classList.remove("active");
  activeStage = p;
  if (p) { p.stage.classList.add("active"); hint(p, TOUCH ? "Pinch to zoom · drag to move" : "Scroll zooms here · Esc to release"); }
}
function hint(p, text) {
  const h = $(".stage-hint", p.el);
  h.textContent = text; h.classList.add("show");
  clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove("show"), 1600);
}

function bindStage(p) {
  const st = p.stage, pts = new Map();
  let last = null, pinch = null;
  const rel = e => { const r = st.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  st.addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey || activeStage === p)) { hint(p, "Click the tissue or hold Ctrl to zoom with the wheel"); return; }
    e.preventDefault(); stopFly(); const [mx, my] = rel(e); zoomAt(p, mx, my, Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0016))); hover(p, mx, my);
  }, { passive: false });
  // two-finger gestures belong to the explorer; one finger still scrolls the page vertically until the panel is tapped
  st.addEventListener("touchstart", e => { if (e.touches.length >= 2) e.preventDefault(); }, { passive: false });
  st.addEventListener("touchmove", e => { if (e.touches.length >= 2) e.preventDefault(); }, { passive: false });
  st.addEventListener("pointerdown", e => {
    stopFly(); setActive(p);
    try { st.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    pts.set(e.pointerId, rel(e)); last = rel(e); st.classList.add("dragging");
    if (e.pointerType !== "mouse") hover(p, last[0], last[1]);   // a tap reads the molecule under the finger
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); }
  });
  st.addEventListener("pointermove", e => {
    const m = rel(e);
    if (pts.has(e.pointerId)) {
      pts.set(e.pointerId, m);
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        zoomAt(p, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, d / pinch); pinch = d;
      } else if (pts.size === 1 && last) {
        const s = fitScale * state.z; state.cx -= (m[0] - last[0]) / s; state.cy -= (m[1] - last[1]) / s; clampView(); redraw();
      }
      last = m;
    }
    hover(p, m[0], m[1]);
  });
  const up = e => { pts.delete(e.pointerId); pinch = null; last = pts.size ? [...pts.values()][0] : null; if (!pts.size) st.classList.remove("dragging"); };
  st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up);
  st.addEventListener("pointerleave", e => {
    if (pts.size || e.pointerType !== "mouse") return;   // touch: keep the tapped readout until the next tap
    leave(p);
    if (e.pointerType === "mouse" && activeStage === p) setActive(null);
  });
  st.addEventListener("dblclick", e => { const [mx, my] = rel(e); zoomAt(p, mx, my, e.shiftKey ? 0.5 : 2); });
  // keyboard: arrow keys pan while the panel has focus
  st.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = (p.w * 0.1) / (fitScale * state.z), d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault(); stopFly(); state.cx += d[0] * step; state.cy += d[1] * step; clampView(); redraw();
  });
}

function resize() {
  const dpr = window.devicePixelRatio || 1;
  for (const p of panels) {
    const r = p.stage.getBoundingClientRect();
    p.w = r.width; p.h = r.height;
    p.canvas.width = Math.round(r.width * dpr); p.canvas.height = Math.round(r.height * dpr);
    p.svg.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`);
  }
  if (panels.length) fitScale = Math.min(panels[0].w, panels[0].h) / SIZE * 0.94;
  dirty = true;
}
function watchDpr() {  // browser zoom or moving to another monitor changes devicePixelRatio without a resize
  matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener("change", () => { resize(); watchDpr(); }, { once: true });
}

// ---------- "Show me the vessels": fly both linked squares to spots with vessel cells ----------
// Spots are found once per depth from vessel-cell centres (mean position of each vessel cell's molecules).
// A spot scores the vessel cells within SPOT_R of it in both squares; spots with vessel cells in both squares
// come first (the squares are linked, so both show the same coordinates), then by count. Spots don't overlap.
const SPOT_R = 45, SPOT_VIEW_UM = 170, N_SPOTS = 3;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)");
const spots = {};
let spotIdx = -1, spotDepth = null, flyId = 0;
const VESSEL_HINT = $("#vessel-status") ? $("#vessel-status").textContent : "";
function vesselCentres(t) {
  const acc = new Map();
  for (let i = 0; i < t.n; i++) {
    const c = t.cell[i];
    if (c === NONE_CELL || !META.groups[t.grp[i]].vessel) continue;
    const a = acc.get(c) || [0, 0, 0]; a[0] += t.x[i]; a[1] += t.y[i]; a[2]++; acc.set(c, a);
  }
  return [...acc.values()].filter(a => a[2] >= 5).map(a => [a[0] / a[2], a[1] / a[2]]);
}
function findSpots(depth) {
  const sets = panels.map(p => vesselCentres(tiles[`${p.el.dataset.key}-${depth}`]));
  const near = (set, x, y) => set.filter(([a, b]) => (a - x) ** 2 + (b - y) ** 2 <= SPOT_R * SPOT_R);
  const cands = sets.flat().map(([x, y]) => {
    const hits = sets.map(set => near(set, x, y)), all = hits.flat();
    const cx = all.reduce((s, h) => s + h[0], 0) / all.length, cy = all.reduce((s, h) => s + h[1], 0) / all.length;
    return { x: cx, y: cy, both: hits.every(h => h.length > 0), n: all.length, left: hits[0].length, right: hits[1].length, cells: hits };
  }).sort((a, b) => (b.both - a.both) || (b.n - a.n) || (b.left - a.left));
  const out = [];
  for (const c of cands) {
    if (out.length >= N_SPOTS) break;
    if (out.every(o => Math.hypot(o.x - c.x, o.y - c.y) > 2 * SPOT_R)) out.push(c);
  }
  return out;
}
function stopFly() { flyId++; }
// the found vessel cells, ringed in the square(s) that hold them (drawn with the other overlays, so they follow pan/zoom)
function vrings(p, s, toPx) {
  let g = p.svg.querySelector(".vrings");
  if (!g) { g = document.createElementNS("http://www.w3.org/2000/svg", "g"); g.setAttribute("class", "vrings"); p.svg.append(g); }
  const sp = $("#vbar") && !$("#vbar").hidden && spotDepth === state.depth && spots[state.depth] ? spots[state.depth][spotIdx] : null;
  const cells = sp ? sp.cells[panels.indexOf(p)] : [];
  const r = Math.max(9, 7 * s);
  g.innerHTML = cells.map(([x, y]) => { const [px, py] = toPx(x, y); return `<circle class="vring-h" cx="${px}" cy="${py}" r="${r}"/><circle class="vring" cx="${px}" cy="${py}" r="${r}"/>`; }).join("");
}
function closeFinder(refocus) {
  const bar = $("#vbar");
  if (!bar || bar.hidden) return;
  const had = bar.contains(document.activeElement);
  bar.hidden = true; dirty = true;
  if (refocus || had) panels[0].stage.focus({ preventScroll: true });
}
function flyTo(x, y, z) {
  const id = ++flyId, a = { x: state.cx, y: state.cy, z: state.z };
  if (REDUCED.matches) { state.cx = x; state.cy = y; state.z = z; clampView(); redraw(); return; }
  const t0 = performance.now(), dur = 650, ease = k => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
  const step = now => {
    if (id !== flyId) return;
    const k = ease(Math.min(1, (now - t0) / dur));
    state.cx = a.x + (x - a.x) * k; state.cy = a.y + (y - a.y) * k; state.z = Math.exp(Math.log(a.z) + (Math.log(z) - Math.log(a.z)) * k);
    clampView(); redraw();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function showVessels() {
  // make sure the vessel cells are what stands out: vessel emphasis, vessel types visible, no gene highlight
  state.emph = "vessels";
  for (const g of META.groups) if (g.vessel) state.hidden.delete(g.key);
  if (state.gene >= 0) setGene(-1); else syncControls();
  if (!spots[state.depth]) spots[state.depth] = findSpots(state.depth);
  const list = spots[state.depth], status = $("#vessel-status"), dl = META.depths.find(d => d.key === state.depth).label.toLowerCase();
  if (!list.length) { status.textContent = "No vessel cells were found in these squares."; return; }
  if (spotDepth !== state.depth) { spotDepth = state.depth; spotIdx = -1; }
  spotIdx = (spotIdx + 1) % list.length;
  const s = list[spotIdx], z = SIZE / (0.94 * SPOT_VIEW_UM), sc = fitScale * z;
  // keep the view inside the square (a group near an edge sits off-centre rather than next to empty space)
  const fit = (v, half) => (2 * half >= SIZE ? SIZE / 2 : Math.min(Math.max(v, half), SIZE - half));
  flyTo(fit(s.x, panels[0].w / 2 / sc), fit(s.y, panels[0].h / 2 / sc), z);
  const where = s.both ? "found in both squares" : `found in the ${s.left ? "no-CAA" : "CAA"} square; the other square shows the same spot`;
  status.textContent = `Vessel group ${spotIdx + 1} of ${list.length} (${dl}), ${where}.` + (list.length > 1 ? " Press again for the next." : "");
  // the bar under the squares (sticky while they are on screen) repeats this and offers the next group
  const bar = $("#vbar"), next = $("#vbar-next");
  $("#vbar-t").innerHTML = `<b>Vessels ${spotIdx + 1} of ${list.length}</b><span class="vbar-d">${dl} · </span>` +
    (s.both ? "found in both squares, ringed." : `ringed in the ${s.left ? "no-CAA" : "CAA"} square; the ${s.left ? "CAA" : "no-CAA"} square shows the same spot.`);
  next.hidden = list.length < 2;
  bar.hidden = false; dirty = true;
  // the callout button sits below both squares: bring the first square into view, and keep keyboard focus with the squares
  const r = panels[0].stage.getBoundingClientRect();
  if (r.top < 56 || r.bottom > innerHeight) {
    panels[0].el.scrollIntoView({ block: "start", behavior: REDUCED.matches ? "auto" : "smooth" });
    if (document.activeElement === $("#btn-find-vessels")) (list.length > 1 ? next : $("#vbar-x")).focus({ preventScroll: true });
  }
}

// ---------- controls ----------
const tip = () => $("#tip");
function placeTip(x, y) {
  const t = tip(), w = t.offsetWidth, h = t.offsetHeight;
  t.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  t.style.top = `${Math.max(8, Math.min(y, innerHeight - h - 8))}px`;
}
function showTip(el, textFn) {
  const open = () => { tip().textContent = textFn(); tip().hidden = false; };
  el.addEventListener("mouseenter", open);
  el.addEventListener("mousemove", e => placeTip(e.clientX + 14, e.clientY + 16));
  el.addEventListener("mouseleave", () => { if (document.activeElement !== el) tip().hidden = true; });
  el.addEventListener("focus", () => { open(); el.setAttribute("aria-describedby", "tip"); const r = el.getBoundingClientRect(); placeTip(r.left, r.bottom + 8); });
  el.addEventListener("blur", () => { tip().hidden = true; el.removeAttribute("aria-describedby"); });
}
const groupCells = gi => panels.map(p => p.t.win.group_cells[gi]);

function buildControls() {
  META.groups.forEach((g, gi) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.dataset.key = g.key; b.style.setProperty("--c", g.color);
    b.innerHTML = `<span class="sw"></span>${g.label}${g.key === "none" ? "" : `<span class="n"></span>`}`;
    b.addEventListener("click", () => { state.hidden.has(g.key) ? state.hidden.delete(g.key) : state.hidden.add(g.key); syncControls(); redraw(); });
    showTip(b, () => (g.key === "none" ? g.note : `${g.note}. Labelled cells in each square (no CAA · CAA): ${groupCells(gi).join(" · ")}.`));
    $(g.vessel ? "#chips-vessel" : "#chips-other").append(b);
  });
  for (const b of document.querySelectorAll("[data-emph]")) b.addEventListener("click", () => { state.emph = b.dataset.emph; syncControls(); redraw(); });
  for (const b of document.querySelectorAll("[data-depth]")) b.addEventListener("click", () => setDepth(b.dataset.depth));
  $("#btn-vessels-only").addEventListener("click", () => { state.hidden = new Set(META.groups.filter(g => !g.vessel).map(g => g.key)); syncControls(); redraw(); });
  $("#btn-show-all").addEventListener("click", () => { state.hidden.clear(); syncControls(); redraw(); });
  $("#btn-reset").addEventListener("click", resetView);
  $("#btn-find-vessels").addEventListener("click", showVessels);
  $("#vbar-next").addEventListener("click", showVessels);
  $("#vbar-x").addEventListener("click", () => closeFinder(true));
  $("#cw-dots").innerHTML = META.groups.filter(g => g.vessel).map(g => `<i style="--c:${g.color}"></i>`).join("");

  // gene search: real panel genes only (build_data.py already drops Blank-* control barcodes)
  realGenes = META.genes.map((g, i) => [g, i]).filter(([g]) => !/^blank/i.test(g));
  const allT = Object.values(tiles);
  const tot = i => allT.reduce((a, t) => a + t.win.gene_counts[i], 0);
  $("#gene-list").innerHTML = realGenes.map(([g, i]) => `<option value="${g}">${fmt(tot(i))} molecules in the four squares</option>`).join("");
  const inp = $("#gene");
  inp.addEventListener("input", () => {
    const v = inp.value.trim().toUpperCase(), hit = realGenes.find(([g]) => g.toUpperCase() === v);
    if (hit || v === "") setGene(hit ? hit[1] : -1);
  });
  inp.addEventListener("keydown", e => { if (e.key === "Escape") setGene(-1); });
  $("#gene-clear").addEventListener("click", () => setGene(-1));

  // vessel-enriched picks, computed from the four squares (both donors, both depths)
  const inV = new Float64Array(META.genes.length), all = new Float64Array(META.genes.length);
  for (const t of allT) for (let i = 0; i < t.n; i++) { all[t.gene[i]]++; if (META.groups[t.grp[i]].vessel) inV[t.gene[i]]++; }
  const picks = realGenes.filter(([, i]) => all[i] >= 150).map(([g, i]) => [g, i, inV[i] / all[i]]).sort((a, b) => b[2] - a[2]).slice(0, 6);
  for (const [g, i, f] of picks) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "chip"; b.dataset.gene = i;
    b.innerHTML = `${g}<span class="n">${Math.round(f * 100)}%</span>`;
    b.addEventListener("click", () => setGene(state.gene === i ? -1 : i));
    showTip(b, () => `${Math.round(f * 100)}% of the ${fmt(all[i])} ${g} molecules in the four squares sit inside vessel cells.`);
    $("#gene-picks").append(b);
  }
  $("[data-ngenes]").textContent = realGenes.length;
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && activeStage) { setActive(null); return; }
    if (e.target.tagName === "INPUT" || e.ctrlKey || e.metaKey || e.altKey) return;
    const p = panels[0];
    if (e.key === "+" || e.key === "=") zoomAt(p, p.w / 2, p.h / 2, 1.4);
    else if (e.key === "-" || e.key === "_") zoomAt(p, p.w / 2, p.h / 2, 1 / 1.4);
    else if (e.key === "0") resetView();
  });
  document.addEventListener("pointerdown", e => { if (activeStage && !activeStage.stage.contains(e.target)) setActive(null); });
}
function setGene(i) {
  state.gene = realGenes.some(([, j]) => j === i) ? i : -1;
  const inp = $("#gene");
  if (state.gene >= 0 && inp.value.toUpperCase() !== META.genes[state.gene].toUpperCase()) inp.value = META.genes[state.gene];
  if (state.gene < 0) inp.value = "";
  syncControls(); redraw();
}
function setDepth(d) {
  if (!META.depths.some(x => x.key === d)) d = META.depths[0].key;
  state.depth = d;
  for (const p of panels) {
    p.t = tiles[`${p.el.dataset.key}-${d}`];
    p.hoverCell = -1;
    if (!p.lost) upload(p);
    $("[data-tilelabel]", p.el).textContent = `${p.t.win.depth_label.toLowerCase()} square`;
  }
  if (spotDepth && spotDepth !== d) { spotDepth = null; spotIdx = -1; $("#vessel-status").textContent = VESSEL_HINT; closeFinder(false); }
  const lbl = META.depths.find(x => x.key === d).label;
  for (const p of panels) $("canvas", p.el).setAttribute("aria-label",
    `${p.t.win.title} donor, ${lbl.toLowerCase()} square, 0.5 by 0.5 mm, every RNA molecule drawn as a dot coloured by cell type`);
  syncControls(); redraw();
}
function syncControls() {
  for (const b of document.querySelectorAll(".chip[data-key]")) {
    b.setAttribute("aria-pressed", String(!state.hidden.has(b.dataset.key)));
    const n = $(".n", b), gi = META.groups.findIndex(g => g.key === b.dataset.key);
    if (n) n.textContent = groupCells(gi).join(" · ");
  }
  for (const b of document.querySelectorAll("[data-emph]")) b.setAttribute("aria-pressed", String(b.dataset.emph === state.emph));
  for (const b of document.querySelectorAll("[data-depth]")) b.setAttribute("aria-pressed", String(b.dataset.depth === state.depth));
  for (const b of document.querySelectorAll(".chip[data-gene]")) b.setAttribute("aria-pressed", String(+b.dataset.gene === state.gene));
  $("#gene-clear").hidden = state.gene < 0;
  for (const p of panels) {
    const w = p.t.win;
    const base = `<span><b>${fmt(p.t.n)}</b> molecules</span><span><b>${fmt(w.labelled_cells)}</b> labelled cells</span>` +
      `<span><b>${p.t.vesselCells}</b> vessel cells</span>` +
      `<span><b>${pct(w.labelled_cells_min_molecules, w.cells_min_molecules)}%</b> labelled, of cells with ${META.min_molecules}+ molecules</span>`;
    p.statsEl.innerHTML = state.gene >= 0 ? `${base}<span><b class="g">${fmt(w.gene_counts[state.gene])}</b> ${META.genes[state.gene]}</span>` : base;
  }
  const li = $("#caveat-labels");
  if (li) li.textContent = `Among cells with ${META.min_molecules} or more molecules in the square, SEA-AD kept labels for ` +
    `${panels.map(p => `${pct(p.t.win.labelled_cells_min_molecules, p.t.win.cells_min_molecules)}%`).join(" (no CAA) and ")} (CAA) at this depth. ` +
    `Unlabelled cells are drawn grey. Across the whole sections SEA-AD labelled ${panels.map(p => fmt(p.t.win.labelled_cells_whole_section)).join(" and ")} cells.`;
}

// ---------- URL hash (shareable view) ----------
// The address bar is only rewritten after the visitor has acted (pan, zoom, reset, a control), so a fresh visit
// keeps a clean URL; the redraws during boot do not count.
let hashTimer = 0, userActed = false;
for (const t of ["pointerdown", "keydown", "wheel", "input"]) document.addEventListener(t, () => { userActed = true; }, { capture: true, passive: true });
function saveHash() {
  if (!userActed) return;
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    const h = new URLSearchParams({ x: state.cx.toFixed(0), y: state.cy.toFixed(0), z: state.z.toFixed(2) });
    if (state.depth !== META.depths[0].key) h.set("depth", state.depth);
    if (state.emph !== "vessels") h.set("emph", state.emph);
    if (state.hidden.size) h.set("hide", [...state.hidden].join(","));
    if (state.gene >= 0) h.set("gene", META.genes[state.gene]);
    history.replaceState(null, "", `#${h}`);
  }, 250);
}
function loadHash() {
  const h = new URLSearchParams(location.hash.slice(1)), num = k => (h.has(k) ? Number(h.get(k)) : NaN);
  state.cx = Number.isFinite(num("x")) ? num("x") : SIZE / 2;
  state.cy = Number.isFinite(num("y")) ? num("y") : SIZE / 2;
  state.z = Number.isFinite(num("z")) && num("z") > 0 ? num("z") : 1;
  if (h.get("emph") === "even") state.emph = "even";
  if (h.has("depth")) state.depth = h.get("depth");
  if (h.has("hide")) state.hidden = new Set(h.get("hide").split(",").filter(k => META.groups.some(g => g.key === k)));
  if (h.has("gene")) state.gene = META.genes.indexOf(h.get("gene"));
  clampView();
}

// ---------- boot ----------
async function getOk(url, kind) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} returned ${r.status}`);
  return kind === "json" ? r.json() : r.arrayBuffer();
}
function donorFacts(w) {
  const d = w.donor, rows = [["CAA score", d["Overall CAA Score"]], ["Age", d["Age at Death"]], ["Sex", d.Sex],
    ["Alzheimer's change", d["Overall AD neuropathological Change"]], ["Braak", (d.Braak || "").replace("Braak ", "")],
    ["Thal", (d.Thal || "").replace("Thal ", "")], ["Cognition", d["Cognitive Status"]]];
  return rows.filter(r => r[1] != null).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
}
async function boot() {
  META = await getOk("data/meta.json", "json");
  if (META.groups.length !== N_GROUPS) throw new Error(`expected ${N_GROUPS} cell groups, meta.json has ${META.groups.length}`);
  SIZE = META.tile_um;
  await Promise.all(META.windows.map(async win => {
    const bytes = await getOk(`data/${win.key}.bin`), n = win.molecules;
    if (bytes.byteLength !== 12 * n) throw new Error(`data/${win.key}.bin has ${bytes.byteLength} bytes, expected ${12 * n}`);
    const t = { win, bytes, n, x: new Float32Array(bytes, 0, n), y: new Float32Array(bytes, 4 * n, n), cell: new Uint16Array(bytes, 8 * n, n),
      gene: new Uint8Array(bytes, 10 * n, n), grp: new Uint8Array(bytes, 11 * n, n) };
    t.vesselCells = META.groups.reduce((a, g, i) => a + (g.vessel ? win.group_cells[i] : 0), 0);
    buildGrid(t); tiles[win.key] = t;
  }));
  for (const el of document.querySelectorAll(".panel")) {
    const first = META.windows.find(w => w.donor_key === el.dataset.key);
    const p = { el, t: tiles[first.key], stage: $("[data-stage]", el), canvas: $("canvas", el), svg: $("svg.overlay", el),
      readoutEl: $("[data-readout]", el), statsEl: $("[data-stats]", el), hoverCell: -1, lost: false };
    $("[data-facts]", el).innerHTML = donorFacts(first);
    panels.push(p);
  }
  resize();
  for (const p of panels) { initGL(p); bindContextLoss(p); bindStage(p); $(".loading", p.el).hidden = true; }
  buildControls(); loadHash(); setDepth(state.depth); setGene(state.gene);
  new ResizeObserver(resize).observe($("#panels")); watchDpr();
  dirty = true; requestAnimationFrame(frame);
  document.body.dataset.ready = "1";
}
boot().catch(err => {
  console.error(err);
  const gl = /WebGL/.test(String(err && err.message));
  for (const el of document.querySelectorAll(".loading")) {
    el.classList.add("err");
    el.innerHTML = gl ? "Your browser could not start the 3-D view (WebGL). Try another browser or device."
      : 'This square could not be loaded. Check your connection and try again. <button type="button" class="ghost">Retry</button>';
    const r = el.querySelector("button"); if (r) r.addEventListener("click", () => location.reload());
  }
});
