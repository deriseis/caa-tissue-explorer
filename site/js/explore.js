// CAA Tissue Explorer v2: "Explore a square". One WebGL canvas split by a draggable divider:
// left = every RNA molecule coloured by SEA-AD cell type (outlines when zoomed in), right = the Laminar neighbourhood
// field at a chosen scale (discs of 45/25/14 um, its own 8 um grid, cells, or molecules), darkened where there are few
// molecules, or, in "Find similar" mode, the similarity of the 14 um neighbourhood of every point to a chosen one.
// Both sides always show the same place.
// Data: data/squares/squares.json + <name>.json/.bin per square, built by build_fields.py (layout documented there).
"use strict";
(() => {
const NONE = 65535;
const N_GROUPS = 10;                 // must match the uniform arrays in the shaders
const BASE_UM = 1.8;                 // drawn size of one molecule (um), clamped in pixels
const HOVER_BIN = 8;                 // um, hover lookup grid
const BG = [0.02, 0.024, 0.031];     // stage background (matches the stage colour in CSS)
const SCALE_KEYS = ["auto", "45", "25", "14", "8", "cells", "transcripts"];
// Auto scale: the finest view whose detail is still visible. Thresholds in CSS pixels per um of tissue.
const AUTO = [[1.1, "45"], [2.2, "25"], [4.4, "14"], [9, "8"], [22, "cells"], [Infinity, "transcripts"]];
const DISC_KEYS = ["45", "25", "14"];  // scales drawn as discs (the hover ring shows the disc); "8" is the lattice itself
const FADE_MS = 240;                 // cross-fade between neighbourhood scales
const SIM_LO = 0, SIM_HI = 1;        // fixed similarity range of the colour ramp (same for every square and selection);
                                     // 0 or below = no more like the selection than the average neighbourhood of the fitted squares (darkest colour)
const KEEP_SQUARES = 6;              // loaded squares kept in memory
// similarity ramp: dark blue-violet -> teal -> warm yellow (perceptually ordered, readable on the dark stage)
const RAMP = [[0, [22, 20, 48]], [0.3, [47, 62, 140]], [0.55, [33, 145, 160]], [0.78, [120, 205, 120]], [1, [253, 236, 140]]];

const $ = (s, r = document) => r.querySelector(s);
const fmt = n => Number(n).toLocaleString("en-US");
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const isDisc = k => /^\d+$/.test(k);
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const TOUCH = matchMedia("(hover: none)").matches;
const IDLE = TOUCH ? "Tap the tissue to read a molecule and its neighbourhood." : "Hover the tissue to read a molecule and its neighbourhood.";

let INDEX = null, SIZE = 500, GROUPS = [];
const state = { sq: null, cx: 250, cy: 250, z: 1, scale: "auto", split: 0.5, vessels: true, hidden: new Set(), query: false };
const squares = new Map();           // name -> loaded square
let sq = null;                       // current square
let W = 0, H = 0, DPR = 1, fit = 1, dirty = true, anim = null, active = false, eff = "25", fade = null, hover = null;
let gl = null, P = {}, lost = false, ext32 = null;
let sel = null;                      // query selection: { src, shape: {kind: "point", x, y} | {kind: "region", pts}, dir, parts }
let lasso = null, spaceDown = false, kbd = null, splitAnim = null;

// ======================= WebGL =======================
const HEAD = `precision highp float;
uniform vec2 u_c, u_res; uniform float u_s;
vec4 place(vec2 um) { vec2 p = (um - u_c) * u_s / (u_res * 0.5); return vec4(p.x, -p.y, 0.0, 1.0); }`;

// molecules: mode 0 = cell-type colour, 1 = own RGBA (neighbourhood or cell colour), 2 = hovered cell only
const VS_PT = `${HEAD}
attribute float a_x, a_y, a_cell, a_grp; attribute vec4 a_rgb;
uniform float u_pt, u_mode, u_alpha, u_hover, u_dpr;
uniform float u_ga[10], u_gb[10]; uniform vec3 u_gc[10];
varying vec4 v_col; varying float v_soft;
void main() {
  float a = 0.0, big = 1.0; vec3 c = vec3(0.0);
  for (int i = 0; i < 10; i++) { if (float(i) == a_grp) { a = u_ga[i]; c = u_gc[i]; big = u_gb[i]; } }
  float size = u_pt * big;
  if (u_mode > 1.5) {
    a = (abs(a_cell - u_hover) < 0.5) ? 1.0 : 0.0; c = mix(c, vec3(1.0), 0.7); size = max(u_pt * 1.4, 2.4 * u_dpr);
  } else if (u_mode > 0.5) { a = a_rgb.a; c = a > 0.0 ? a_rgb.rgb / a : vec3(0.0); size = u_pt; }   // stored premultiplied
  a *= u_alpha;
  if (a <= 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; v_col = vec4(0.0); v_soft = 0.0; return; }
  gl_Position = place(vec2(a_x, a_y) / 128.0);
  gl_PointSize = size; v_col = vec4(c, a); v_soft = size > 2.5 ? 1.0 : 0.0;
}`;
const FS_PT = `precision mediump float;
varying vec4 v_col; varying float v_soft;
void main() {
  float a = v_col.a;
  if (v_soft > 0.5) { float r = length(gl_PointCoord - 0.5); a *= 1.0 - smoothstep(0.38, 0.5, r); }
  if (a <= 0.003) discard;
  gl_FragColor = vec4(v_col.rgb * a, a);
}`;

// neighbourhood grid: one quad over the box, the disc grid as a linearly filtered texture (premultiplied RGBA)
const VS_TEX = `${HEAD}
attribute vec2 a_p; uniform float u_size; varying vec2 v_uv;
void main() { v_uv = a_p; gl_Position = place(a_p * u_size); }`;
// u_floor < 1: multiply the colour by mix(u_floor, 1, molecule density), so the map shows where the tissue is.
// Both textures are read with a cubic B-spline (4 bilinear fetches): plain bilinear filtering leaves faint creases on
// every texel edge when zoomed in, and the product of two bilinear textures shows them as a grid.
const FS_TEX = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D u_tex, u_dens; uniform float u_alpha, u_floor, u_n, u_dn; varying vec2 v_uv;
vec4 cubic(sampler2D t, vec2 uv, float n) {
  vec2 p = uv * n - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (i - 0.5 + w1 / g0) / n, h1 = (i + 1.5 + w3 / g1) / n;
  return g0.y * (g0.x * texture2D(t, vec2(h0.x, h0.y)) + g1.x * texture2D(t, vec2(h1.x, h0.y)))
       + g1.y * (g0.x * texture2D(t, vec2(h0.x, h1.y)) + g1.x * texture2D(t, vec2(h1.x, h1.y)));
}
void main() {
  vec4 c = cubic(u_tex, v_uv, u_n);
  c.rgb *= mix(u_floor, 1.0, cubic(u_dens, v_uv, u_dn).r);
  gl_FragColor = c * u_alpha;
}`;

// cell outlines: fan fill (a_in = 0) + an inner ring of constant pixel width (a_in = 1 vertices move inwards)
// mode 0 fill by type, 1 ring by type, 2 fill by Laminar cell colour, 3 ring in background colour,
//      4 ring white for vessel cells only, 5 ring white for the hovered cell, 6 faint ring for every cell
const VS_POLY = `${HEAD}
attribute vec2 a_p, a_off; attribute float a_in, a_cell, a_grp; attribute vec4 a_ec;
uniform float u_mode, u_alpha, u_stroke, u_hover, u_fill, u_ring;
uniform float u_ga[10], u_gv[10]; uniform vec3 u_gc[10], u_bg;
varying vec4 v_col;
void main() {
  float a = 0.0, vessel = 0.0; vec3 c = vec3(0.0);
  for (int i = 0; i < 10; i++) { if (float(i) == a_grp) { a = u_ga[i]; c = u_gc[i]; vessel = u_gv[i]; } }
  if (u_mode < 0.5) { a *= u_fill * (vessel > 0.5 ? 1.8 : 1.0); }
  else if (u_mode < 1.5) { a *= u_ring; }
  else if (u_mode < 2.5) { c = a_ec.a > 0.0 ? a_ec.rgb : vec3(0.24, 0.24, 0.27); a = 1.0; }
  else if (u_mode < 3.5) { c = u_bg; a = 1.0; }
  else if (u_mode < 4.5) { c = vec3(1.0); a = vessel > 0.5 ? 0.92 : 0.0; }
  else if (u_mode < 5.5) { c = vec3(1.0); a = abs(a_cell - u_hover) < 0.5 ? 1.0 : 0.0; }
  else { c = vec3(1.0); a = 0.16; }
  a *= u_alpha;
  if (a <= 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); v_col = vec4(0.0); return; }
  gl_Position = place(a_p + a_off * a_in * u_stroke);
  v_col = vec4(c * a, a);
}`;
const FS_POLY = `precision mediump float; varying vec4 v_col; void main() { gl_FragColor = v_col; }`;

function compile(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
function program(vs, fs, uniforms) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; for (const k of uniforms) u[k] = gl.getUniformLocation(p, k);
  const a = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES) || 0;
  for (let i = 0; i < n; i++) { const info = gl.getActiveAttrib(p, i); a[info.name] = gl.getAttribLocation(p, info.name); }
  return { p, u, a };
}
const COMMON_U = ["u_c", "u_res", "u_s"];
function initGL(canvas) {
  gl = canvas.getContext("webgl", { antialias: true, alpha: false, premultipliedAlpha: true, preserveDrawingBuffer: false });
  if (!gl) throw new Error("WebGL is not available in this browser.");
  ext32 = gl.getExtension("OES_element_index_uint");
  P.pt = program(VS_PT, FS_PT, [...COMMON_U, "u_pt", "u_mode", "u_alpha", "u_hover", "u_dpr", "u_ga", "u_gb", "u_gc"]);
  P.tex = program(VS_TEX, FS_TEX, [...COMMON_U, "u_size", "u_tex", "u_dens", "u_alpha", "u_floor", "u_n", "u_dn"]);
  P.poly = program(VS_POLY, FS_POLY, [...COMMON_U, "u_mode", "u_alpha", "u_stroke", "u_hover", "u_fill", "u_ring", "u_ga", "u_gv", "u_gc", "u_bg"]);
  P.quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, P.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  P.simTex = null;
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  for (const pr of [P.pt, P.poly]) { gl.useProgram(pr.p); gl.uniform3fv(pr.u.u_gc, GROUPS.flatMap(g => hex(g.color))); }
  gl.useProgram(P.poly.p); gl.uniform1fv(P.poly.u.u_gv, GROUPS.map(g => (g.vessel ? 1 : 0))); gl.uniform3fv(P.poly.u.u_bg, BG);
}
function disableAttribs() { for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i); }
function makeTex(n, data, fmt) {
  fmt = fmt || gl.RGBA;
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, fmt, n, n, 0, fmt, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

// GPU copies of one square (rebuilt after a context loss)
function uploadSquare(s) {
  const g = {};
  g.mol = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, g.mol); gl.bufferData(gl.ARRAY_BUFFER, s.bytes, gl.STATIC_DRAW);
  g.mcol = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, g.mcol); gl.bufferData(gl.ARRAY_BUFFER, s.cellRgbPerMol, gl.STATIC_DRAW);
  g.tex = {};
  for (const f of s.info.laminar.scales) g.tex[f.r] = makeTex(f.n, s.fields[f.r]);
  g.dens = makeTex(s.info.laminar.density.n, s.dens, gl.LUMINANCE);
  g.poly = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, g.poly); gl.bufferData(gl.ARRAY_BUFFER, s.poly.verts, gl.STATIC_DRAW);
  g.idx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, s.poly.idx, gl.STATIC_DRAW);
  s.gpu = g;
}
function freeSquare(s) {
  if (!s.gpu || lost) { s.gpu = null; return; }
  const g = s.gpu;
  for (const b of [g.mol, g.mcol, g.poly, g.idx]) gl.deleteBuffer(b);
  for (const t of Object.values(g.tex)) gl.deleteTexture(t);
  gl.deleteTexture(g.dens);
  s.gpu = null;
}

function setView(pr) {
  gl.useProgram(pr.p);
  gl.uniform2f(pr.u.u_c, state.cx, state.cy); gl.uniform2f(pr.u.u_res, W * DPR, H * DPR); gl.uniform1f(pr.u.u_s, fit * state.z * DPR);
}
function groupAlpha(side) {
  return GROUPS.map(g => {
    if (side === "left" && state.hidden.has(g.key)) return 0;
    if (!state.vessels) return g.key === "none" ? 0.45 : 0.85;
    return g.vessel ? 1 : g.key === "none" ? 0.32 : 0.55;
  });
}
function drawMolecules(mode, alpha, side) {
  const pr = P.pt, s = sq, b = s.info.blocks, ppu = fit * state.z;
  setView(pr); disableAttribs();
  gl.bindBuffer(gl.ARRAY_BUFFER, s.gpu.mol);
  const at = (name, size, type, norm, off) => { const l = pr.a[name]; if (l === undefined || l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, type, norm, 0, off); };
  at("a_x", 1, gl.UNSIGNED_SHORT, false, b.mx); at("a_y", 1, gl.UNSIGNED_SHORT, false, b.my);
  at("a_cell", 1, gl.UNSIGNED_SHORT, false, b.mcell); at("a_grp", 1, gl.UNSIGNED_BYTE, false, b.mgrp);
  if (mode === "cell") { gl.bindBuffer(gl.ARRAY_BUFFER, s.gpu.mcol); at("a_rgb", 4, gl.UNSIGNED_BYTE, true, 0); }
  else at("a_rgb", 4, gl.UNSIGNED_BYTE, true, b.mrgb);
  gl.uniform1f(pr.u.u_pt, clamp(BASE_UM * ppu, 1.15, 9) * DPR); gl.uniform1f(pr.u.u_dpr, DPR);
  gl.uniform1fv(pr.u.u_ga, groupAlpha(side));
  gl.uniform1fv(pr.u.u_gb, GROUPS.map(g => (state.vessels && g.vessel && side === "left" ? 1.6 : 1)));
  gl.uniform1f(pr.u.u_alpha, alpha); gl.uniform1f(pr.u.u_hover, hover && hover.cell >= 0 ? hover.cell : -1);
  gl.uniform1f(pr.u.u_mode, mode === "type" ? 0 : mode === "hover" ? 2 : 1);
  gl.drawArrays(gl.POINTS, 0, s.n);
}
function drawTex(tex, n, alpha, dens) {
  const pr = P.tex; setView(pr); disableAttribs();
  gl.bindBuffer(gl.ARRAY_BUFFER, P.quad); gl.enableVertexAttribArray(pr.a.a_p); gl.vertexAttribPointer(pr.a.a_p, 2, gl.FLOAT, false, 0, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sq.gpu.dens);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.uniform1i(pr.u.u_tex, 0); gl.uniform1i(pr.u.u_dens, 1); gl.uniform1f(pr.u.u_size, SIZE); gl.uniform1f(pr.u.u_alpha, alpha);
  gl.uniform1f(pr.u.u_floor, dens ? sq.info.laminar.density.floor : 1);
  gl.uniform1f(pr.u.u_n, n); gl.uniform1f(pr.u.u_dn, sq.info.laminar.density.n);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}
// what: "fill" | "ring"; mode as in VS_POLY; px = ring width in CSS pixels
function drawPoly(what, mode, alpha, px = 1, extra = {}) {
  const pr = P.poly, s = sq, ST = 11 * 4; setView(pr); disableAttribs();
  gl.bindBuffer(gl.ARRAY_BUFFER, s.gpu.poly); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, s.gpu.idx);
  const at = (name, size, off) => { const l = pr.a[name]; if (l === undefined || l < 0) return; gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, ST, off * 4); };
  at("a_p", 2, 0); at("a_off", 2, 2); at("a_in", 1, 4); at("a_cell", 1, 5); at("a_grp", 1, 6); at("a_ec", 4, 7);
  gl.uniform1f(pr.u.u_mode, mode); gl.uniform1f(pr.u.u_alpha, alpha);
  gl.uniform1f(pr.u.u_stroke, px / (fit * state.z));
  gl.uniform1f(pr.u.u_hover, hover && hover.cell >= 0 ? hover.cell : -1);
  gl.uniform1f(pr.u.u_fill, extra.fill ?? 0.2); gl.uniform1f(pr.u.u_ring, extra.ring ?? 0.85);
  gl.uniform1fv(pr.u.u_ga, GROUPS.map(g => (state.hidden.has(g.key) && !extra.all ? 0 : 1)));
  const [off, cnt] = what === "fill" ? [0, s.poly.nFill] : [s.poly.nFill, s.poly.nRing];
  gl.drawElements(gl.TRIANGLES, cnt, s.poly.idxType, off * s.poly.idxBytes);
}

function scissor(x0, x1) {   // CSS px, full height
  const a = Math.round(x0 * DPR), b = Math.round(x1 * DPR);
  gl.scissor(a, 0, Math.max(0, b - a), gl.drawingBufferHeight);
}
function drawRight(key, alpha) {
  if (key === "sim") { if (P.simTex && sq.q) drawTex(P.simTex, sq.q.N, alpha, true); return; }
  if (key === "cells") {
    drawPoly("fill", 2, alpha, 1, { all: true }); drawMolecules("cell", alpha, "right"); drawPoly("ring", 3, alpha, 1, { all: true });
  } else if (key === "transcripts") {
    drawMolecules("rgb", alpha, "right");
    const ppu = fit * state.z;
    if (ppu > 6) drawPoly("ring", 6, alpha * smooth(6, 12, ppu), 1, { all: true });
  } else drawTex(sq.gpu.tex[+key], sq.info.laminar.scales.find(f => f.r === +key).n, alpha, true);
}
const rightKey = () => (state.query && sel ? "sim" : eff);
function render(now) {
  if (lost || !sq || !sq.gpu) return;
  const ppu = fit * state.z, splitX = Math.round(state.split * W);
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  gl.disable(gl.SCISSOR_TEST); gl.clearColor(BG[0], BG[1], BG[2], 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.SCISSOR_TEST);
  if (splitX > 0) {                    // left: cell types
    scissor(0, splitX);
    const o = smooth(2.6, 5.5, ppu);
    if (o > 0) drawPoly("fill", 0, o, 1, { fill: 0.16 });
    drawMolecules("type", 1, "left");
    if (o > 0) drawPoly("ring", 1, o, 1, { ring: 0.7 });
  }
  if (splitX < W) {                    // right: neighbourhoods (cross-fade when the scale changes)
    scissor(splitX, W);
    const key = rightKey();
    const t = fade ? clamp((now - fade.t0) / FADE_MS, 0, 1) : 1;
    if (t >= 1) { fade = null; drawRight(key, 1); }       // the last frame must not keep the old scale under see-through parts
    else { drawRight(fade.from, 1); drawRight(key, t); dirty = true; }
    if (state.vessels) drawPoly("ring", 4, 1, ppu > 4 ? 1.5 : 1.2, { all: true });
  }
  if (hover && hover.cell >= 0) {      // hovered cell, both sides
    scissor(0, W);
    if (sq.hasOutline[hover.cell]) drawPoly("ring", 5, 1, 1.6, { all: true });
    else drawMolecules("hover", 1, "left");
  }
  gl.disable(gl.SCISSOR_TEST);
}

// ======================= data =======================
async function getOk(url, kind, signal) {
  if (kind === "json" && !signal && window.__get) return window.__get(url);
  const pre = window.__take ? window.__take(url) : null;            // started by the head script (opening square)
  const r = await (pre || fetch(url, signal ? { signal } : undefined));
  if (!r.ok) throw new Error(`${url} returned ${r.status}`);
  return kind === "json" ? r.json() : r.arrayBuffer();
}
function chaikin(pts, times) {
  for (let k = 0; k < times; k++) {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      out.push([0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]], [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]]);
    }
    pts = out;
  }
  return pts;
}
// Outline geometry: per outline a centre, N rim vertices, N inset vertices (moved inwards by a_off * stroke in the shader)
function buildPolys(s) {
  const info = s.info, buf = s.bytes, b = info.blocks, m = info.outlines, q = info.outline_q;
  const start = new Uint32Array(buf, b.ostart, m + 1), owner = new Uint16Array(buf, b.ocell, m);
  const v = new Int16Array(buf, b.overt, 2 * start[m]);
  const polys = [];
  let nv = 0, nf = 0, nr = 0;
  for (let k = 0; k < m; k++) {
    const raw = []; for (let i = start[k]; i < start[k + 1]; i++) raw.push([v[2 * i] / q, v[2 * i + 1] / q]);
    if (raw.length < 3) continue;
    const pts = chaikin(raw, 2);
    polys.push([owner[k], pts]); nv += 1 + 2 * pts.length; nf += 3 * pts.length; nr += 6 * pts.length;
  }
  const verts = new Float32Array(nv * 11), big = nv > 65535;
  if (big && !ext32) throw new Error("this browser cannot draw this many cell outlines (no 32-bit indices)");
  const idx = big ? new Uint32Array(nf + nr) : new Uint16Array(nf + nr);
  let vi = 0, fi = 0, ri = nf;
  const put = (x, y, ox, oy, inn, c, grp, col) => { verts.set([x, y, ox, oy, inn, c, grp, col[0], col[1], col[2], col[3]], vi * 11); return vi++; };
  for (const [c, pts] of polys) {
    const grp = info.cell_table[c][0], col = [0, 1, 2, 3].map(k => s.crgb[4 * c + k] / 255);
    let mx = 0, my = 0; for (const p of pts) { mx += p[0]; my += p[1]; } mx /= pts.length; my /= pts.length;
    const n = pts.length, centre = put(mx, my, 0, 0, 0, c, grp, col), rim = vi;
    for (const p of pts) put(p[0], p[1], 0, 0, 0, c, grp, col);
    const inset = vi;
    for (let i = 0; i < n; i++) {     // inward miter: average of the two edge normals that point to the centre
      const a = pts[(i + n - 1) % n], p = pts[i], d = pts[(i + 1) % n];
      const nrm = (ex, ey) => { let nx = -ey, ny = ex; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l; if (nx * (mx - p[0]) + ny * (my - p[1]) < 0) { nx = -nx; ny = -ny; } return [nx, ny]; };
      const n0 = nrm(p[0] - a[0], p[1] - a[1]), n1 = nrm(d[0] - p[0], d[1] - p[1]);
      let ux = n0[0] + n1[0], uy = n0[1] + n1[1]; const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l;
      const k = 1 / Math.max(ux * n0[0] + uy * n0[1], 0.35);
      put(p[0], p[1], ux * k, uy * k, 1, c, grp, col);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      idx[fi++] = centre; idx[fi++] = rim + i; idx[fi++] = rim + j;
      idx[ri++] = rim + i; idx[ri++] = rim + j; idx[ri++] = inset + i;
      idx[ri++] = rim + j; idx[ri++] = inset + j; idx[ri++] = inset + i;
    }
  }
  s.poly = { verts, idx, nFill: nf, nRing: nr, idxType: big ? 0x1405 : 0x1403, idxBytes: big ? 4 : 2 };   // UNSIGNED_INT / SHORT
  s.hasOutline = new Uint8Array(info.cells); for (const [c] of polys) s.hasOutline[c] = 1;
}
function buildHoverGrid(s) {
  const nb = Math.ceil((SIZE + 2) / HOVER_BIN), nbin = nb * nb, n = s.n, start = new Uint32Array(nbin + 1), idx = new Uint32Array(n), bin = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const bx = Math.min(nb - 1, (s.mx[i] / 128 / HOVER_BIN) | 0), by = Math.min(nb - 1, (s.my[i] / 128 / HOVER_BIN) | 0);
    bin[i] = by * nb + bx; start[bin[i] + 1]++;
  }
  for (let k = 0; k < nbin; k++) start[k + 1] += start[k];
  const fill = start.slice(0, nbin);
  for (let i = 0; i < n; i++) idx[fill[bin[i]]++] = i;
  s.grid = { nb, start, idx };
}
// "Find similar": the field's 8 um lattice states, projected on a fixed 32-direction basis (additive). Every place is
// described by its 14 um neighbourhood (a disc; lattice bins weighted by the share of their area inside, as in the
// export), unit length, minus the average neighbourhood, unit length again; similarity = cosine of two such directions.
const MAP_STEP = 4, MAP_R = 14, SUB = 5;
function unitCentred(v, D, mean, out, o) {      // out[o..o+D) = unit(unit(v) - mean); false when v is empty
  let n2 = 0; for (let d = 0; d < D; d++) n2 += v[d] * v[d];
  if (n2 <= 1e-12) return false;
  const inv = 1 / Math.sqrt(n2); let m2 = 0;
  for (let d = 0; d < D; d++) { const x = v[d] * inv - mean[d]; out[o + d] = x; m2 += x * x; }
  const im = 1 / Math.sqrt(m2 || 1); for (let d = 0; d < D; d++) out[o + d] *= im;
  return true;
}
const SUBS = []; // sample offsets inside one lattice bin (fraction of a bin), filled on first use
function discState(q, px, py, acc) {            // projected state of the 14 um disc around (px, py) -> acc; returns molecules
  const { D, nx, ny, lat, ox, oy, lattice, qn } = q;
  if (!SUBS.length) for (let a = 0; a < SUB; a++) SUBS.push((a + 0.5) / SUB - 0.5);
  acc.fill(0);
  let n = 0;
  const cj = Math.round((px - ox) / lat), ci = Math.round((py - oy) / lat), reach = Math.ceil((MAP_R + lat) / lat), r2 = MAP_R * MAP_R;
  for (let i = Math.max(0, ci - reach); i <= Math.min(ny - 1, ci + reach); i++) for (let j = Math.max(0, cj - reach); j <= Math.min(nx - 1, cj + reach); j++) {
    const bx = ox + j * lat - px, by = oy + i * lat - py;      // bin centre relative to the point
    if (Math.hypot(bx, by) > MAP_R + lat * 0.7072) continue;
    let w = 0; for (const dy of SUBS) for (const dx of SUBS) if ((bx + dx * lat) ** 2 + (by + dy * lat) ** 2 <= r2) w++;
    if (!w) continue; w /= SUB * SUB;
    const b = i * nx + j; if (!qn[b]) continue;
    n += w * qn[b];
    const o = b * D; for (let d = 0; d < D; d++) acc[d] += w * lattice[o + d];
  }
  return n;
}
function findOk(s) { return s.info.query.basis_id === INDEX.query.basis_id && s.info.query.quality.ok; }
// built on first use of "Find similar" (about 0.3 s per square), kept with the square
function ensureQuery(s) {
  if (s.q) return s.q;
  const qi = s.info.query, D = qi.dims, nx = qi.nx, ny = qi.ny, [ox, oy] = qi.off_um;
  const i16 = new Int16Array(s.bytes, s.info.blocks.qlat, nx * ny * D), lattice = new Float32Array(nx * ny * D), k = qi.scale / 32767;
  for (let i = 0; i < i16.length; i++) lattice[i] = i16[i] * k;
  const q = { D, nx, ny, lat: qi.lattice_um, ox, oy, lattice, qn: new Uint16Array(s.bytes, s.info.blocks.qn, nx * ny) };
  const N = Math.round(SIZE / MAP_STEP), dir = new Float32Array(N * N * D), alpha = new Uint8Array(N * N), acc = new Float64Array(D);
  const lo = s.info.laminar.n_min, hi = s.info.laminar.n_full, mean = INDEX.query.mean;
  for (let gy = 0; gy < N; gy++) for (let gx = 0; gx < N; gx++) {
    const g = gy * N + gx, n = discState(q, (gx + 0.5) * MAP_STEP, (gy + 0.5) * MAP_STEP, acc);
    if (n >= lo && unitCentred(acc, D, mean, dir, g * D)) alpha[g] = Math.max(1, Math.round(255 * smooth(lo, hi, n)));
  }
  Object.assign(q, { N, dir, alpha });
  s.q = q;
  return q;
}
async function loadSquare(name, signal) {
  if (squares.has(name)) { const s = squares.get(name); squares.delete(name); squares.set(name, s); return s; }
  const [info, bytes] = await Promise.all([getOk(`data/squares/${name}.json`, "json", signal), getOk(`data/squares/${name}.bin`, "bin", signal)]);
  if (bytes.byteLength !== info.bytes) throw new Error(`${name}.bin has ${bytes.byteLength} bytes, expected ${info.bytes}`);
  const n = info.molecules, b = info.blocks;
  const s = { name, info, bytes, n,
    mx: new Uint16Array(bytes, b.mx, n), my: new Uint16Array(bytes, b.my, n), cell: new Uint16Array(bytes, b.mcell, n),
    gene: new Uint8Array(bytes, b.mgene, n), grp: new Uint8Array(bytes, b.mgrp, n), mrgb: new Uint8Array(bytes, b.mrgb, 4 * n),
    crgb: new Uint8Array(bytes, b.crgb, 4 * info.cells), fields: {}, dens: new Uint8Array(bytes, b.dens, info.laminar.density.n ** 2) };
  for (const f of info.laminar.scales) s.fields[f.r] = new Uint8Array(bytes, b[`f${f.r}`], f.n * f.n * 4);
  buildPolys(s); buildHoverGrid(s);
  // "cells" view: molecules of cells too small for an outline take their cell's colour; others are covered by outlines
  s.cellRgbPerMol = new Uint8Array(4 * n);
  for (let i = 0; i < n; i++) {
    const c = s.cell[i]; if (c === NONE || s.hasOutline[c]) continue;
    for (let k = 0; k < 4; k++) s.cellRgbPerMol[4 * i + k] = s.crgb[4 * c + k];
  }
  s.vesselCells = [];
  for (let c = 0; c < info.cells; c++) if (GROUPS[info.cell_table[c][0]].vessel && s.hasOutline[c]) s.vesselCells.push(c);
  s.vesselCells.sort((a, b2) => info.cell_table[b2][4] - info.cell_table[a][4]);
  squares.set(name, s);
  for (const [k, o] of squares) {                // keep the most recent few (never the one shown or the selection's source)
    if (squares.size <= KEEP_SQUARES) break;
    if (o === sq || o === s || (sel && sel.src === k)) continue;
    freeSquare(o); squares.delete(k);
  }
  return s;
}

// ======================= query a region =======================
function rampColor(t) {
  t = clamp(t, 0, 1);
  for (let i = 1; i < RAMP.length; i++) if (t <= RAMP[i][0]) {
    const [t0, a] = RAMP[i - 1], [t1, b] = RAMP[i], u = (t - t0) / (t1 - t0);
    return a.map((v, k) => Math.round(v + (b[k] - v) * u));
  }
  return RAMP[RAMP.length - 1][1];
}
function inPoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// A point (a click, a vessel cell, the keyboard crosshair) selects the 14 um neighbourhood there: the same description the
// map uses, so the selected place itself scores 1. A drawn region selects the average direction of the 14 um
// neighbourhoods of the map points inside it (one vote per place, not per molecule): a large region is a mixture.
function makeSelection(s, shape, label) {
  const q = ensureQuery(s), D = q.D, dir = new Float64Array(D), mean = INDEX.query.mean;
  let parts = 0;
  if (shape.kind === "point") {
    const acc = new Float64Array(D);
    if (discState(q, shape.x, shape.y, acc) < s.info.laminar.n_min || !unitCentred(acc, D, mean, dir, 0)) return null;
    parts = 1;
  } else {
    const xs = shape.pts.map(p => p[0]), ys = shape.pts.map(p => p[1]);
    const g0 = v => clamp(Math.floor(v / MAP_STEP), 0, q.N - 1);
    for (let gy = g0(Math.min(...ys)); gy <= g0(Math.max(...ys)); gy++) for (let gx = g0(Math.min(...xs)); gx <= g0(Math.max(...xs)); gx++) {
      const k = gy * q.N + gx;
      if (!q.alpha[k] || !inPoly(shape.pts, (gx + 0.5) * MAP_STEP, (gy + 0.5) * MAP_STEP)) continue;
      for (let d = 0; d < D; d++) dir[d] += q.dir[k * D + d];
      parts++;
    }
    if (!parts) {                                 // smaller than one map step: use its centre
      const c = [xs.reduce((a, b) => a + b) / xs.length, ys.reduce((a, b) => a + b) / ys.length];
      return makeSelection(s, { kind: "point", x: c[0], y: c[1] }, label);
    }
    let l = 0; for (let d = 0; d < D; d++) l += dir[d] * dir[d];
    if (l <= 1e-12) return null;
    l = Math.sqrt(l); for (let d = 0; d < D; d++) dir[d] /= l;
  }
  return { src: s.name, srcDonor: s.info.donor, srcTile: s.info.tile, shape, dir, parts, label };
}
function select(shape, label) {
  if (!sq || !findOk(sq)) { hint("Find similar is not available for this square"); return; }
  if (shape.kind === "point" && (shape.x < 0 || shape.y < 0 || shape.x > SIZE || shape.y > SIZE)) { hint("That is outside the square; pick a spot on the tissue"); return; }
  const made = makeSelection(sq, shape, label);
  if (!made) { hint("Too few molecules here; try another spot"); return; }
  sel = made; kbd = null;
  if (!state.query) setQuery(true); else { fade = reduceMotion ? null : { from: "sim", t0: performance.now() }; }
  computeSim(); revealSelection(); syncQueryUI(); dirty = true; saveHash();
  if (hover) readout();
}
// keep the selection on the similarity side: slide the divider left of it, or (near the left edge) move the view
function revealSelection() {
  if (!sel || sel.src !== sq.name) return;
  const pts = sel.shape.kind === "point" ? [[sel.shape.x - MAP_R, sel.shape.y], [sel.shape.x + MAP_R, sel.shape.y]] : sel.shape.pts;
  const v = anim ? anim.to : state, s = fit * v.z, left = Math.min(...pts.map(p => (p[0] - v.cx) * s + W / 2));
  if (left >= state.split * W + 12) return;
  const margin = Math.max(24, 0.08 * W), want = (left - margin) / W;
  if (want >= 0.3) { slideSplit(want); return; }
  // too close to the left edge: put the divider at 30% and move the view right just enough
  const shift = 0.3 * W + margin - left;
  animateTo({ cx: v.cx - shift / s, cy: v.cy, z: v.z }, null, 320);
  slideSplit(0.3);
}
function slideSplit(to) {
  to = clamp(to, 0, 1);
  if (reduceMotion) { state.split = to; dirty = true; overlays(); saveHash(); return; }
  splitAnim = { from: state.split, to, t0: performance.now() };
  dirty = true;
}
function computeSim() {
  if (!sel || !sq || lost) return;
  if (!findOk(sq)) { sq.sim = null; dirty = true; return; }
  const q = ensureQuery(sq), D = q.D, n = q.N * q.N, px = new Uint8Array(n * 4), sim = new Float32Array(n).fill(NaN);
  for (let k = 0; k < n; k++) {
    if (!q.alpha[k]) continue;
    let s = 0; for (let d = 0; d < D; d++) s += sel.dir[d] * q.dir[k * D + d];
    sim[k] = s;
    const c = rampColor((s - SIM_LO) / (SIM_HI - SIM_LO)), a = q.alpha[k] / 255;
    px[4 * k] = Math.round(c[0] * a); px[4 * k + 1] = Math.round(c[1] * a); px[4 * k + 2] = Math.round(c[2] * a); px[4 * k + 3] = q.alpha[k];
  }
  sq.sim = sim;
  if (P.simTex) gl.deleteTexture(P.simTex);
  P.simTex = makeTex(q.N, px);
  dirty = true;
}
function clearSelection() { sel = null; kbd = null; if (sq) sq.sim = null; fade = reduceMotion ? null : { from: "sim", t0: performance.now() }; syncQueryUI(); dirty = true; saveHash(); }
function setQuery(on) {
  if (on && sq && !findOk(sq)) { hint("Find similar is not available for this square"); return; }
  state.query = on; if (!on) kbd = null;
  $("#stage").classList.toggle("querying", on);
  if (!on) { if (sel) fade = reduceMotion ? null : { from: "sim", t0: performance.now() }; }
  else if (sel) { computeSim(); fade = reduceMotion ? null : { from: eff, t0: performance.now() }; }
  if (on && !sel) hint(TOUCH ? "Tap the tissue, or draw around a region" : "Click the tissue, draw around a region, or use the arrow keys and Enter");
  syncQueryUI(); syncScaleUI(); dirty = true; saveHash();
}
function nextVesselCell() {
  const v = sq.vesselCells;
  if (!v.length) { hint("No outlined vessel cell in this square"); return; }
  sq.vesselPick = ((sq.vesselPick ?? -1) + 1) % v.length;
  const c = v[sq.vesselPick], row = sq.info.cell_table[c], g = GROUPS[row[0]];
  const one = { endo: "endothelial cell", peri: "pericyte", smc: "smooth muscle cell", vlmc: "VLMC" }[g.key] || g.label;
  const [px, py] = toScreen(row[5], row[6]);
  if (state.z > 1 && (px < 0 || py < 0 || px > W || py > H)) animateTo({ cx: row[5], cy: row[6], z: state.z }, null, 380);   // only when zoomed in and the cell is off screen (review 10 M1)
  select({ kind: "point", x: row[5], y: row[6] }, `the ${MAP_R} µm neighbourhood of vessel cell ${sq.vesselPick + 1} of ${v.length} (${one})`);
}

// ======================= view =======================
function clampView() {
  if (!Number.isFinite(state.z) || state.z <= 0) state.z = 1;
  if (!Number.isFinite(state.cx)) state.cx = SIZE / 2;
  if (!Number.isFinite(state.cy)) state.cy = SIZE / 2;
  state.z = clamp(state.z, 0.7, 80);
  state.cx = clamp(state.cx, -0.05 * SIZE, 1.05 * SIZE); state.cy = clamp(state.cy, -0.05 * SIZE, 1.05 * SIZE);
  state.split = clamp(Number.isFinite(state.split) ? state.split : 0.5, 0, 1);
}
const toWorld = (mx, my) => { const s = fit * state.z; return [state.cx + (mx - W / 2) / s, state.cy + (my - H / 2) / s]; };
const toScreen = (x, y) => { const s = fit * state.z; return [(x - state.cx) * s + W / 2, (y - state.cy) * s + H / 2]; };
function animateTo(to, anchor, ms = 260) {
  if (reduceMotion) ms = 0;
  const from = { cx: state.cx, cy: state.cy, z: state.z };
  if (anchor) { anchor.wx = state.cx + (anchor.mx - W / 2) / (fit * state.z); anchor.wy = state.cy + (anchor.my - H / 2) / (fit * state.z); }
  anim = { from, to, anchor, t0: performance.now(), ms };
  dirty = true;
}
function stepAnim(now) {
  if (splitAnim) {
    const t = clamp((now - splitAnim.t0) / 300, 0, 1), e = 1 - Math.pow(1 - t, 3);
    state.split = splitAnim.from + (splitAnim.to - splitAnim.from) * e;
    if (t >= 1) { splitAnim = null; saveHash(); }
    dirty = true;
  }
  if (!anim) return;
  const t = anim.ms ? clamp((now - anim.t0) / anim.ms, 0, 1) : 1, e = 1 - Math.pow(1 - t, 3);
  state.z = Math.exp(Math.log(anim.from.z) + (Math.log(anim.to.z) - Math.log(anim.from.z)) * e);
  if (anim.anchor) {
    const a = anim.anchor, s = fit * state.z; state.cx = a.wx - (a.mx - W / 2) / s; state.cy = a.wy - (a.my - H / 2) / s;
  } else { state.cx = anim.from.cx + (anim.to.cx - anim.from.cx) * e; state.cy = anim.from.cy + (anim.to.cy - anim.from.cy) * e; }
  clampView();
  if (t >= 1) anim = null;
  dirty = true; saveHash();
}
function zoomBy(f, mx = W / 2, my = H / 2, ms = 260) {
  const base = anim ? anim.to.z : state.z, z = clamp(base * f, 0.7, 80);
  if (ms > 0) { animateTo({ z, cx: state.cx, cy: state.cy }, { mx, my }, ms); return; }
  // immediate (pinch): keep the point under (mx, my) fixed
  anim = null;
  const s0 = fit * state.z, wx = state.cx + (mx - W / 2) / s0, wy = state.cy + (my - H / 2) / s0;
  state.z = z; const s1 = fit * z; state.cx = wx - (mx - W / 2) / s1; state.cy = wy - (my - H / 2) / s1;
  clampView(); dirty = true; saveHash();
}
function fitView() { animateTo({ cx: SIZE / 2, cy: SIZE / 2, z: 1 }, null, 380); }
function panBy(dx, dy) { anim = null; const s = fit * state.z; state.cx -= dx / s; state.cy -= dy / s; clampView(); dirty = true; saveHash(); }

function effectiveScale() {
  if (state.scale !== "auto") return state.scale;
  const ppu = fit * state.z, pick = v => AUTO.find(([t]) => v < t)[1], now = pick(ppu);
  // hysteresis: stay on the current scale until 8% past its threshold, so the map does not flicker at a boundary
  if (now !== eff && SCALE_KEYS.includes(eff) && (pick(ppu * 1.08) === eff || pick(ppu / 1.08) === eff)) return eff;
  return now;
}
function updateScale(now) {
  const e = effectiveScale();
  if (e !== eff) { if (!(state.query && sel)) fade = reduceMotion ? null : { from: eff, t0: now }; eff = e; syncScaleUI(); }
}

// ======================= overlay, readout =======================
const NICE = [5, 10, 20, 25, 50, 100, 200, 250];
function overlays() {
  const s = fit * state.z;
  const um = NICE.reduce((best, v) => (v * s <= Math.min(150, W * 0.24) ? v : best), NICE[0]);
  $("#sb-bar").style.width = `${um * s}px`; $("#sb-lbl").textContent = `${um} µm`;
  const x = state.split * W;
  $("#divider").style.left = `${x}px`;
  $("#divider").setAttribute("aria-valuenow", Math.round(state.split * 100));
  $("#divider").setAttribute("aria-valuetext", `${Math.round(state.split * 100)}% cell types, ${100 - Math.round(state.split * 100)}% ${state.query && sel ? "similarity" : "neighbourhoods"}`);
  const tl = $("#tag-left"), tr = $("#tag-right");                 // a side tag hides only when its half is too narrow for it
  let L = 0, R = W;
  if (tl.dataset.hug !== undefined) {
    const m = W < 641 ? 10 : 16;
    L = clamp(toScreen(0, 0)[0] + m, m, W) - m; R = W - (clamp(W - toScreen(SIZE, SIZE)[0] + m, m, W) - m);
    tl.style.left = `${L + m}px`; tr.style.right = `${W - R + m}px`;
  }
  tl.classList.toggle("hide", x - L < (tl.offsetWidth || 122) + 24);
  tr.classList.toggle("hide", R - x < (tr.offsetWidth || 176) + 24);
  const disc = $("#ov-disc"), pin = $("#ov-pin");
  // the hover ring shows the disc a scale reads; in Find similar only a pin (keyboard: the 14 um disc Enter would select)
  const at = state.query && kbd ? kbd : hover && !lasso ? hover : null;
  const r = state.query ? (kbd ? MAP_R : 0) : DISC_KEYS.includes(eff) ? +eff : 0;
  if (at) { const [px, py] = toScreen(at.x, at.y); pin.setAttribute("cx", px); pin.setAttribute("cy", py); disc.setAttribute("cx", px); disc.setAttribute("cy", py); disc.setAttribute("r", r * s); }
  pin.classList.toggle("on", !!at && (state.query || r > 0));
  disc.classList.toggle("on", !!at && r > 0);
  // selection outline (only in the square it was drawn in) and the lasso being drawn
  const selEl = $("#ov-sel"), lassoEl = $("#ov-lasso");
  if (state.query && sel && sq && sel.src === sq.name) {
    if (sel.shape.kind === "point") {
      const [cx, cy] = toScreen(sel.shape.x, sel.shape.y), rr = MAP_R * s;
      selEl.setAttribute("d", `M${cx - rr},${cy}a${rr},${rr} 0 1,0 ${2 * rr},0a${rr},${rr} 0 1,0 ${-2 * rr},0Z`);
    } else selEl.setAttribute("d", `M${sel.shape.pts.map(p => toScreen(p[0], p[1]).map(v => v.toFixed(1)).join(",")).join("L")}Z`);
    selEl.classList.add("on");
  } else selEl.classList.remove("on");
  if (lasso) { lassoEl.setAttribute("d", `M${lasso.map(p => toScreen(p[0], p[1]).map(v => v.toFixed(1)).join(",")).join("L")}`); lassoEl.classList.add("on"); }
  else lassoEl.classList.remove("on");
}
function nearest(x, y, rUm) {
  const s = sq, { nb, start, idx } = s.grid, ga = groupAlpha("left");
  const rb = Math.ceil(rUm / HOVER_BIN), cx = (x / HOVER_BIN) | 0, cy = (y / HOVER_BIN) | 0;
  let best = -1, bd = rUm * rUm;
  for (let by = Math.max(0, cy - rb); by <= Math.min(nb - 1, cy + rb); by++)
    for (let bx = Math.max(0, cx - rb); bx <= Math.min(nb - 1, cx + rb); bx++) {
      const k0 = by * nb + bx;
      for (let k = start[k0]; k < start[k0 + 1]; k++) {
        const i = idx[k];
        if (ga[s.grp[i]] === 0) continue;
        const dx = s.mx[i] / 128 - x, dy = s.my[i] / 128 - y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = i; }
      }
    }
  return best;
}
function fieldColorAt(x, y) {                     // un-premultiplied colour of the current map under (x, y)
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || !isDisc(eff)) return null;
  const f = sq.info.laminar.scales.find(f => f.r === +eff), d = sq.fields[f.r];
  const i = Math.min(f.n - 1, (y / f.step) | 0), j = Math.min(f.n - 1, (x / f.step) | 0), o = 4 * (i * f.n + j), a = d[o + 3];
  return a ? [0, 1, 2].map(k => Math.min(255, Math.round(d[o + k] * 255 / a))) : null;
}
const rgbCss = c => `rgb(${c[0]},${c[1]},${c[2]})`;
function scaleLabel(k) {
  return k === "8" ? "8 µm grid" : isDisc(k) ? `${k} µm neighbourhood` : k === "cells" ? "the cell's own neighbourhood" : "8 µm grid at this molecule";
}
function readout() {
  const el = $("#readout"), info = sq.info;
  if (!hover) { el.innerHTML = `<span class="dim">${IDLE}</span>`; return; }
  const { x, y, i } = hover;
  const pos = `<span class="k">x</span>${x.toFixed(0)} <span class="k">y</span>${y.toFixed(0)} µm`;
  let mol = `<span class="dim">no molecule under the cursor</span>`, cellTxt = "", nb = null;
  if (i >= 0) {
    mol = `<span class="g">${info.genes[sq.gene[i]]}</span> molecule`;
    const c = sq.cell[i];
    if (c === NONE) cellTxt = `<span class="dim">outside any cell</span>`;
    else {
      const row = info.cell_table[c], g = GROUPS[row[0]];
      if (row[1] < 0) cellTxt = `<span class="sw" style="background:${g.color}"></span><span class="dim">cell without a SEA-AD label</span>`;
      else {
        const layer = row[2] >= 0 && info.layers[row[2]] ? ` · layer ${info.layers[row[2]]}` : "";
        const depth = row[3] != null ? ` · ${fmt(row[3])} µm below the pia` : "";
        cellTxt = `<span class="sw" style="background:${g.color}"></span>${g.label} <span class="dim">${info.supertypes[row[1]]}</span>${layer}${depth}`;
      }
      if (eff === "cells" && sq.crgb[4 * c + 3]) nb = [sq.crgb[4 * c], sq.crgb[4 * c + 1], sq.crgb[4 * c + 2]];
    }
    const ma = sq.mrgb[4 * i + 3];
    if (eff === "transcripts" && ma) nb = [0, 1, 2].map(k => Math.min(255, Math.round(sq.mrgb[4 * i + k] * 255 / ma)));
  }
  let nbTxt;
  if (state.query && sel && sq.sim) {
    const q = sq.q, k = clamp((y / MAP_STEP) | 0, 0, q.N - 1) * q.N + clamp((x / MAP_STEP) | 0, 0, q.N - 1), s = sq.sim[k];
    nbTxt = Number.isNaN(s) ? `<span class="dim">too few molecules here</span>`
      : `<span class="nbsw" style="background:${rgbCss(rampColor((s - SIM_LO) / (SIM_HI - SIM_LO)))}"></span>similarity to the selection <b>${s.toFixed(2)}</b>${s <= 0 ? ' <span class="dim">(no more alike than average)</span>' : ""}`;
  } else {
    if (isDisc(eff)) nb = fieldColorAt(x, y);
    nbTxt = `<span class="nbsw" style="background:${nb ? rgbCss(nb) : "transparent"}"></span>${scaleLabel(eff)}${nb ? "" : ` <span class="dim">(no colour here)</span>`}`;
  }
  el.innerHTML = `<span class="ro-a">${pos}</span><span class="ro-b">${mol}${cellTxt ? ` · ${cellTxt}` : ""}</span><span class="ro-c">${nbTxt}</span>`;
}
function setHover(mx, my, fromKey = false) {
  if (!sq) return;
  $("#readout").setAttribute("aria-live", fromKey ? "polite" : "off");
  const [x, y] = toWorld(mx, my), s = fit * state.z;
  if (x < -2 || y < -2 || x > SIZE + 2 || y > SIZE + 2) { clearHover(); return; }
  const i = nearest(x, y, Math.max(1.2, 8 / s));
  const cell = i >= 0 && sq.cell[i] !== NONE ? sq.cell[i] : -1;
  if (!hover || hover.cell !== cell) dirty = true;
  hover = { x, y, i, cell, mx, my };
  readout(); overlays();
}
function clearHover() { if (hover) { hover = null; dirty = true; readout(); overlays(); } }

// ======================= interaction =======================
function hint(text) {
  const h = $("#hint"); h.textContent = text; h.classList.add("show");
  clearTimeout(h._t); h._t = setTimeout(() => h.classList.remove("show"), 1800);
}
function setActive(on, quiet = false) {
  if (active === on) return;
  active = on; $("#stage").classList.toggle("active", on);
  if (on && !quiet && !state.query) hint(TOUCH ? "Drag to move · pinch to zoom" : "Scroll zooms here · Esc to release");
}
function bindStage() {
  const st = $("#stage"), pts = new Map();
  let last = null, pinch = null, pinchMid = null, dragSplit = false, downAt = null, moved = 0, mode = null;
  const rel = e => { const r = st.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  st.addEventListener("wheel", e => {
    if (!(e.ctrlKey || e.metaKey || active)) { hint("Click the tissue or hold Ctrl to zoom with the wheel"); return; }
    e.preventDefault();
    const [mx, my] = rel(e), dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1);
    zoomBy(Math.exp(-dy * 0.0022), mx, my, 150);
  }, { passive: false });
  st.addEventListener("touchstart", e => { if (e.touches.length >= 2 || state.query) e.preventDefault(); }, { passive: false });
  st.addEventListener("touchmove", e => { if (e.touches.length >= 2 || state.query) e.preventDefault(); }, { passive: false });
  const div = $("#divider");
  // a finger on the divider: a sideways drag moves it; an up/down swipe is left to the page (touch-action: pan-y
  // lets the browser scroll and cancel the drag), so the divider never traps the scroll on a phone
  let splitAt = null;
  div.addEventListener("pointerdown", e => {
    e.stopPropagation(); dragSplit = true; splitAt = e.pointerType === "touch" ? rel(e) : null;
    if (!splitAt) setActive(true, true);
    div.setPointerCapture(e.pointerId); div.classList.add("drag"); st.classList.add("splitting"); clearHover();
  });
  div.addEventListener("pointermove", e => {
    if (!dragSplit) return;
    const [mx, my] = rel(e);
    if (splitAt) { if (Math.abs(mx - splitAt[0]) < 6 || Math.abs(mx - splitAt[0]) < Math.abs(my - splitAt[1])) return; splitAt = null; setActive(true, true); }
    state.split = clamp(mx / W, 0, 1); dirty = true; overlays(); saveHash();
  });
  const endSplit = () => { dragSplit = false; div.classList.remove("drag"); st.classList.remove("splitting"); };
  div.addEventListener("pointerup", endSplit); div.addEventListener("pointercancel", endSplit);
  div.addEventListener("keydown", e => {
    const d = { ArrowLeft: -0.05, ArrowRight: 0.05, Home: -1, End: 1 }[e.key];
    if (d === undefined) return;
    e.preventDefault(); e.stopPropagation(); state.split = clamp(state.split + d, 0, 1); dirty = true; overlays(); saveHash();
  });
  div.addEventListener("dblclick", e => { e.stopPropagation(); state.split = 0.5; dirty = true; overlays(); saveHash(); });

  st.addEventListener("pointerdown", e => {
    if (e.button !== undefined && e.button > 1) return;
    if (e.target.closest(".zoom, .divider")) return;
    // touch, not yet active, not in Find similar: one finger belongs to the page (it scrolls); a tap activates
    if (e.pointerType === "touch" && !active && !state.query && !pts.size) {
      pts.set(e.pointerId, rel(e)); downAt = rel(e); last = null; moved = 0; mode = "wait"; setHover(...downAt); return;
    }
    setActive(true);
    try { st.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    pts.set(e.pointerId, rel(e)); last = rel(e); anim = null; downAt = rel(e); moved = 0;
    // in "Find similar" mode a one-finger / left-button drag draws a region; Space, middle button or two fingers pan
    mode = state.query && !spaceDown && e.button !== 1 && pts.size === 1 ? "lasso" : "pan";
    if (mode === "lasso") lasso = [toWorld(...downAt)]; else { lasso = null; st.classList.add("dragging"); }
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); pinchMid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; lasso = null; mode = "pan"; }
    if (e.pointerType === "touch") setHover(...downAt);
  });
  st.addEventListener("pointermove", e => {
    const m = rel(e);
    if (pts.has(e.pointerId)) {
      pts.set(e.pointerId, m); if (downAt) moved = Math.max(moved, Math.hypot(m[0] - downAt[0], m[1] - downAt[1]));
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        panBy(mid[0] - pinchMid[0], mid[1] - pinchMid[1]);            // two fingers move and zoom together
        zoomBy(d / pinch, mid[0], mid[1], 0); pinch = d; pinchMid = mid;
      } else if (mode === "wait") { /* the page is scrolling */
      } else if (mode === "lasso" && lasso) { const w = toWorld(...m), p = lasso[lasso.length - 1]; if (Math.hypot(w[0] - p[0], w[1] - p[1]) * fit * state.z > 3) lasso.push(w); overlays(); }
      else if (pts.size === 1 && last) panBy(m[0] - last[0], m[1] - last[1]);
      last = m;
    }
    if (!dragSplit) setHover(m[0], m[1]);
  });
  const up = e => {
    const had = pts.has(e.pointerId);
    pts.delete(e.pointerId); pinch = null; last = pts.size ? [...pts.values()][0] : null;
    if (!pts.size) st.classList.remove("dragging");
    if (!had || e.type === "pointercancel") { lasso = null; overlays(); if (!pts.size) mode = null; return; }
    if (mode === "wait") { mode = null; if (moved < 10) setActive(true); return; }
    if (state.query && mode === "lasso" && !pts.size) {
      if (moved < 5 || !lasso || lasso.length <= 4) {          // a click, or a drag too short to be a region
        const [x, y] = toWorld(...(moved < 5 ? rel(e) : downAt)); select({ kind: "point", x, y }, `the ${MAP_R} µm neighbourhood at the ${TOUCH ? "tap" : "click"}`);
      } else select({ kind: "region", pts: lasso }, "the region you drew");
      lasso = null; overlays();
    }
  };
  st.addEventListener("pointerup", up); st.addEventListener("pointercancel", up);
  // touch: keep the last reading (there is no hover to replace it); mouse: leaving clears it and releases the wheel
  st.addEventListener("pointerleave", e => { if (pts.size || dragSplit || e.pointerType === "touch") return; clearHover(); if (e.pointerType === "mouse") setActive(false); });
  addEventListener("blur", () => { spaceDown = false; st.classList.remove("space"); });
  st.addEventListener("dblclick", e => { if (state.query || e.target.closest(".zoom, .divider")) return; const [mx, my] = rel(e); zoomBy(e.shiftKey ? 0.5 : 2, mx, my); });
  st.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.target !== st) return;
    if (e.key === " ") { e.preventDefault(); spaceDown = true; st.classList.add("space"); return; }
    const d = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (state.query && (d || e.key === "Enter")) {   // keyboard Find similar: arrows move a crosshair, Enter selects there
      e.preventDefault();
      if (!kbd) kbd = { x: clamp(state.cx, 0, SIZE), y: clamp(state.cy, 0, SIZE) };
      if (d) {
        const step = (e.shiftKey ? 60 : 16) / (fit * state.z);
        kbd = { x: clamp(kbd.x - d[0] * step, 0, SIZE), y: clamp(kbd.y - d[1] * step, 0, SIZE) };
        const [mx, my] = toScreen(kbd.x, kbd.y);
        if (mx < 30 || mx > W - 30 || my < 30 || my > H - 30) panBy(W / 2 - mx, H / 2 - my);
        const [hx, hy] = toScreen(kbd.x, kbd.y); setHover(hx, hy, true); overlays();
      } else select({ kind: "point", x: kbd.x, y: kbd.y }, `the ${MAP_R} µm neighbourhood at the crosshair`);
      return;
    }
    if (!d) return;
    e.preventDefault(); panBy(d[0] * W * 0.1, d[1] * H * 0.1);
  });
  $("#z-in").addEventListener("click", () => zoomBy(1.6));
  $("#z-out").addEventListener("click", () => zoomBy(1 / 1.6));
  $("#z-fit").addEventListener("click", fitView);
  const DIV_KEYS = $("#explore").dataset.divKeys || "[]";            // v3 uses , and . (its [ and ] step through squares)
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { if (lasso) { lasso = null; overlays(); return; } if (kbd) { kbd = null; overlays(); return; } if (active) { setActive(false); return; } }
    // zoom and divider keys act only while the explorer has focus (or the tissue was clicked)
    if (!(active || $("#explore").contains(document.activeElement))) return;
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "+" || e.key === "=") zoomBy(1.5);
    else if (e.key === "-" || e.key === "_") zoomBy(1 / 1.5);
    else if (e.key === "0") fitView();
    else if (e.key === DIV_KEYS[0] || e.key === DIV_KEYS[1]) { state.split = clamp(state.split + (e.key === DIV_KEYS[0] ? -0.05 : 0.05), 0, 1); dirty = true; overlays(); saveHash(); }
  });
  document.addEventListener("keyup", e => { if (e.key === " ") { spaceDown = false; st.classList.remove("space"); } });
  document.addEventListener("pointerdown", e => { if (active && !st.contains(e.target)) setActive(false); });
  document.addEventListener("focusin", e => { if (active && !$("#explore").contains(e.target)) setActive(false); });
}

function resize() {
  const st = $("#stage"), r = st.getBoundingClientRect(), c = $("#gl");
  DPR = window.devicePixelRatio || 1; W = r.width; H = r.height;
  c.width = Math.max(1, Math.round(W * DPR)); c.height = Math.max(1, Math.round(H * DPR));
  $("#ov").setAttribute("viewBox", `0 0 ${W} ${H}`);
  fit = Math.min(W, H) / SIZE * 0.94;
  dirty = true; overlays();
}
function watchDpr() { matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`).addEventListener("change", () => { resize(); watchDpr(); }, { once: true }); }

// ======================= controls =======================
let tipN = 0;
function showTip(el, textFn) {
  const tip = $("#tip"), d = document.createElement("span");      // screen readers get the text as a description
  let box = $("#tip-descs");
  if (!box) { box = document.createElement("div"); box.id = "tip-descs"; box.className = "sr"; document.body.append(box); }
  d.id = `desc-${++tipN}`; d.textContent = textFn(); box.append(d); el.setAttribute("aria-describedby", d.id);
  el.addEventListener("focus", () => { d.textContent = textFn(); });
  const place = (x, y) => { tip.style.left = `${clamp(x, 8, innerWidth - tip.offsetWidth - 8)}px`; tip.style.top = `${clamp(y, 8, innerHeight - tip.offsetHeight - 8)}px`; };
  el.addEventListener("mouseenter", e => { tip.textContent = textFn(); tip.hidden = false; place(e.clientX + 14, e.clientY + 16); });
  el.addEventListener("mousemove", e => place(e.clientX + 14, e.clientY + 16));
  el.addEventListener("mouseleave", () => { if (document.activeElement !== el) tip.hidden = true; });
  el.addEventListener("focus", () => { tip.textContent = textFn(); tip.hidden = false; const r = el.getBoundingClientRect(); place(r.left, r.bottom + 8); });
  el.addEventListener("blur", () => { tip.hidden = true; });
}
const SCALE_TEXT = {
  auto: ["Auto", "Picks the scale from the zoom: wide discs when zoomed out, cells and single molecules when zoomed in."],
  45: ["45 µm", "Each point coloured by the 45 µm disc around it: broad tissue regions."],
  25: ["25 µm", "Each point coloured by the 25 µm disc around it."],
  14: ["14 µm", "Each point coloured by the 14 µm disc around it: about one cell and its immediate neighbours."],
  8: ["8 µm", "Laminar's finest grid (8 µm), smoothed between neighbouring grid cells (nothing finer is invented)."],
  cells: ["Cells", "Each cell (approximate outline) coloured by Laminar's description of the cell itself."],
  transcripts: ["Molecules", "Each molecule coloured by the 8 µm grid where it lies (no per-molecule vectors were kept)."],
};
function buildControls() {
  const box = $("#scales");
  for (const k of SCALE_KEYS) {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.scale = k; b.setAttribute("role", "radio");
    b.innerHTML = k === "auto" ? `Auto<span class="auto-now" id="auto-now"></span>` : SCALE_TEXT[k][0].replace(" µm", "<small> µm</small>");
    b.addEventListener("click", () => {
      state.scale = k; if (state.query) setQuery(false);
      updateScale(performance.now()); syncScaleUI(); dirty = true; saveHash(); if (hover) setHover(hover.mx, hover.my);
    });
    showTip(b, () => SCALE_TEXT[k][1]);
    box.append(b);
  }
  box.addEventListener("keydown", e => {
    const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (!d) return;
    e.preventDefault();
    const i = (SCALE_KEYS.indexOf(state.scale) + d + SCALE_KEYS.length) % SCALE_KEYS.length;
    const b = box.querySelector(`[data-scale="${SCALE_KEYS[i]}"]`); b.click(); b.focus();
  });
  $("#vessels").addEventListener("click", () => { state.vessels = !state.vessels; syncVessels(); dirty = true; saveHash(); });
  $("#query").addEventListener("click", () => setQuery(!state.query));
  $("#q-vessel").addEventListener("click", nextVesselCell);
  $("#q-clear").addEventListener("click", clearSelection);
  $("#q-close").addEventListener("click", () => setQuery(false));
  const lg = $("#legend");
  GROUPS.forEach((g, gi) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "lg"; b.dataset.key = g.key; b.style.setProperty("--c", g.color);
    b.innerHTML = `<span class="sw"></span><span class="lbl">${g.label}</span><span class="n"></span>`;
    b.addEventListener("click", () => { state.hidden.has(g.key) ? state.hidden.delete(g.key) : state.hidden.add(g.key); syncLegend(); dirty = true; saveHash(); });
    showTip(b, () => (g.key === "none" ? g.note : `${g.note}. Labelled cells in this square: ${sq ? sq.info.group_cells[gi] : "–"}.`));
    if (g.vessel && !lg.querySelector(".lg-sep")) { const s = document.createElement("div"); s.className = "lg-sep"; s.textContent = "Blood-vessel cells"; lg.append(s); }
    lg.append(b);
  });
  $("#q-ramp").style.background = `linear-gradient(90deg, ${RAMP.map(([t, c]) => `${rgbCss(c)} ${t * 100}%`).join(", ")})`;
  $("#q-lo").textContent = "≤ 0"; $("#q-hi").textContent = "1";
}
function syncScaleUI() {
  const q = state.query && sel;
  for (const b of document.querySelectorAll("[data-scale]")) {
    const on = !state.query && b.dataset.scale === state.scale;
    b.setAttribute("aria-checked", String(on)); b.tabIndex = b.dataset.scale === state.scale ? 0 : -1;
    b.classList.toggle("eff", !state.query && state.scale === "auto" && b.dataset.scale === eff);
  }
  const an = $("#auto-now"); if (an) an.textContent = state.scale === "auto" && !state.query ? ` · ${SCALE_TEXT[eff][0]}` : "";
  const tag = $("#tag-scale"), pre = tag.dataset.prefix ?? "Laminar · ";
  tag.textContent = q ? "similarity to selection" : pre + (isDisc(eff) ? `${eff} µm` : eff === "cells" ? "cells" : "molecules");
}
function syncVessels() { $("#vessels").setAttribute("aria-checked", String(state.vessels)); }
function syncLegend() {
  for (const b of document.querySelectorAll(".lg")) {
    const gi = GROUPS.findIndex(g => g.key === b.dataset.key);
    b.setAttribute("aria-pressed", String(!state.hidden.has(b.dataset.key)));
    $(".n", b).textContent = sq && b.dataset.key !== "none" ? fmt(sq.info.group_cells[gi]) : "";
  }
}
function syncQueryUI() {
  $("#query").setAttribute("aria-pressed", String(state.query));
  $("#qpanel").hidden = !state.query;
  const t = $("#q-text");
  if (!sel) t.innerHTML = `${TOUCH ? "Tap" : "Click"} the tissue to pick the ${MAP_R} µm neighbourhood there, or drag to draw around a region${TOUCH ? "" : " (keyboard: focus the tissue, arrows move a crosshair, Enter picks)"}. <b>Try a vessel cell</b>: where else does the tissue look like the space around a vessel?`;
  else {
    const here = sq && sel.src === sq.name;
    t.innerHTML = `Selected: ${sel.label}${here ? "" : `, in donor ${sel.srcDonor} (${sel.srcTile.replace("-", " ")})`}. ` +
      `Every point is coloured by how similar its ${MAP_R} µm neighbourhood is to the selection.` +
      (sel.shape.kind === "region" ? ` A drawn region is the average of the ${fmt(sel.parts)} neighbourhoods inside it, so a large region is a mixture.` : "") +
      (here ? "" : " The selection came from another square; the same fixed rule compares them.") +
      (sq && sq.info && sq.info.depth_band === "deep" ? " Deep cortex: two random places in a deep square score about 0.17 on average (0.12 in upper squares), so compare deep squares with deep squares." : "");
  }
  const off = sq && !findOk(sq);
  $("#query").disabled = !!off; $("#query").title = off ? "Not available for this square (its data was built with another basis or falls below the quality bar)" : "";
  $("#q-clear").hidden = !sel;
  syncScaleUI();
}

const BAND = { upper: "Upper cortex", deep: "Deep cortex" };
function tileLabel(t) { const [band, k] = t.split("-"); return `${BAND[band] || band} · square ${k}`; }
const scoreText = s => (s === "Not identified" ? "CAA not identified" : `CAA ${String(s).toLowerCase()}`);
function buildPicker() {
  const el = $("#picker"), done = INDEX.squares; if (!el) return;
  $("#picker-n").textContent = `${done.length} squares`;
  let html = "";
  for (const [grp, cls] of [["No CAA", "ctrl"], ["CAA", "caa"]]) {
    html += `<div class="pk-group"><div class="pk-gh"><span class="badge ${cls}">${grp}</span></div>`;
    for (const band of ["upper", "deep"]) {
      html += `<div class="pk-band"><div class="pk-bh">${BAND[band]}</div>`;
      for (const s of done.filter(x => x.caa_group === grp && x.depth_band === band)) {
        html += `<button type="button" class="pk" data-sq="${s.name}" aria-pressed="false">
          <span class="pk-top"><b>${s.donor}</b><span class="pk-score ${cls}">${scoreText(s.caa_score)}</span></span>
          <span class="pk-meta">square ${s.tile.split("-")[1]}${s.age ? ` · ${s.age} y` : ""}${s.sex ? ` · ${s.sex.toLowerCase()}` : ""}</span>
          <span class="pk-stats"><span>${fmt(s.molecules)} molecules</span><span>${s.vessel_cells} vessel cells</span></span>
        </button>`;
      }
      html += `</div>`;
    }
    html += `</div>`;
  }
  el.innerHTML = html;
  for (const b of el.querySelectorAll(".pk")) b.addEventListener("click", () => selectSquare(b.dataset.sq));
}
function buildStats() {
  const el = $("#stats"), t = INDEX.totals; if (!el || el.hidden) return;
  const cells = [[fmt(t.squares_mapped), "squares"], [fmt(t.donors_mapped), "donors"],
    [fmt(t.molecules_mapped), "RNA molecules"], [fmt(t.vessel_cells_mapped), "vessel cells"]];
  el.innerHTML = cells.map(([v, k]) => `<div><b>${v}</b><span>${k}</span></div>`).join("");
}
function buildGallery() {
  const el = $("#gallery"); if (!el) return;
  let html = "";
  for (const [grp, cls] of [["No CAA", "ctrl"], ["CAA", "caa"]]) {
    for (const band of ["upper", "deep"]) {
      const items = INDEX.squares.filter(s => s.caa_group === grp && s.depth_band === band);
      html += `<div class="gal-col"><div class="gal-h"><span class="badge ${cls}">${grp}</span><span>${BAND[band]}</span><span class="gal-n">${items.length} squares</span></div><div class="gal-grid">`;
      for (const s of items) html += `<button type="button" class="gal-card" data-sq="${s.name}"><img src="data/squares/thumbs/${s.name}.webp" alt="Donor ${s.donor}, ${BAND[band].toLowerCase()} square ${s.tile.split("-")[1]}: cell types left, neighbourhoods right" loading="lazy" width="360" height="360"><span class="gal-cap"><b>${s.donor} <small>#${s.tile.split("-")[1]}</small></b><span>${s.caa_score === "Not identified" ? "No CAA" : `CAA, ${String(s.caa_score).toLowerCase()}`}</span></span></button>`;
      html += `</div></div>`;
    }
  }
  el.innerHTML = html;
  for (const b of el.querySelectorAll(".gal-card")) b.addEventListener("click", () => { selectSquare(b.dataset.sq); $("#explore").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" }); });
}
function facts() {
  const i = sq.info, d = i.donor_facts;
  const rows = [
    ["CAA score", i.caa_score], ["Age · sex", [d["Age at Death"], d.Sex].filter(Boolean).join(" · ")],
    ["Alzheimer's change", d["Overall AD neuropathological Change"]], ["Braak · Thal", [d.Braak, d.Thal].filter(Boolean).map(s => s.replace(/^(Braak|Thal) /, "")).join(" · ")],
    ["Cognition", d["Cognitive Status"]], ["APOE4", d["APOE4 Status"] === "Y" ? "carrier" : d["APOE4 Status"] === "N" ? "non-carrier" : d["APOE4 Status"]],
    ["Arteriolosclerosis", d.Arteriolosclerosis],
    ["Molecules", fmt(i.molecules)], ["Cells", `${fmt(i.cells)}, ${i.vessel_cells} vessel`],
    ["Labelled", `${Math.round(100 * i.labels.labelled_share_of_cells_min_molecules)}% of cells with 20+ molecules`],
    ["Depth match", `profile distance ${i.profile_distance.toFixed(3)}`], ["Section", i.specimen],
  ];
  $("#facts").innerHTML = rows.filter(r => r[1] != null && r[1] !== "").map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  const badge = $("#sq-badge"); badge.textContent = i.caa_group; badge.className = `badge ${i.caa_group === "CAA" ? "caa" : "ctrl"}`;
  $("#sq-title").textContent = `Donor ${i.donor}`;
  $("#sq-sub").textContent = `${tileLabel(i.tile).toLowerCase()} · ${scoreText(i.caa_score)}`;
  // colour key: a sample of this square's own 25 um colours, ordered by hue (the colours are not a one-dimensional scale)
  const f = sq.fields[25], fi = i.laminar.scales.find(x => x.r === 25), cols = [];
  for (let k = 0; k < fi.n * fi.n; k += 37) if (f[4 * k + 3] === 255) cols.push([f[4 * k], f[4 * k + 1], f[4 * k + 2]]);
  const hue = ([r, g, b]) => Math.atan2(Math.sqrt(3) * (g - b), 2 * r - g - b);
  cols.sort((a, b) => hue(a) - hue(b));
  const pick = Array.from({ length: Math.min(28, cols.length) }, (_, k) => cols[Math.floor((k + 0.5) * cols.length / Math.min(28, cols.length))]);
  $("#ckey").innerHTML = pick.map(c => `<span style="background:${rgbCss(c)}"></span>`).join("");
  $("#gl").setAttribute("aria-label", `Donor ${i.donor}, ${tileLabel(i.tile).toLowerCase()}, 0.5 by 0.5 mm: cell types on the left, Laminar neighbourhood colours on the right`);
}
let loadSeq = 0, loadCtl = null;
async function selectSquare(name, user = true) {
  if (!INDEX.squares.some(s => s.name === name)) name = INDEX.squares[0].name;
  if (user) touched = true;
  const my = ++loadSeq;
  if (loadCtl) loadCtl.abort();
  const ctl = loadCtl = "AbortController" in window ? new AbortController() : null;
  const ld = $("#loading"); ld.hidden = false; ld.classList.remove("err"); $("#loading-t").textContent = "Loading square…";
  if (!sq) ld.style.setProperty("--poster", `url("${new URL(`data/squares/thumbs/${name}.webp`, location.href).href}")`);   // a calm still while the first square arrives
  const mark = n => { for (const b of document.querySelectorAll(".pk")) b.setAttribute("aria-pressed", String(b.dataset.sq === n)); };
  mark(name);
  try {
    const s = await loadSquare(name, ctl && ctl.signal);
    if (my !== loadSeq) return;
    loadCtl = null;
    if (sq && sq !== s) freeSquare(sq);
    sq = s; state.sq = name;
    if (!lost && !sq.gpu) uploadSquare(sq);
    hover = null; facts(); syncLegend(); readout();
    if (state.query && !findOk(sq)) setQuery(false);
    if (sel) computeSim();
    syncQueryUI(); saveHash();
    ld.hidden = true; dirty = true;
  } catch (err) {
    if (my !== loadSeq || (err && err.name === "AbortError")) return;
    console.error(err);
    mark(sq ? sq.name : "");
    ld.classList.add("err");
    if (!sq) $("#sq-title").textContent = "Square not loaded";
    $("#loading-t").innerHTML = `<span>${LOAD_ERR}${sq ? " Still showing the previous one." : ""}</span> <button type="button" class="ghost" id="retry">Retry</button>${sq ? ' <button type="button" class="ghost" id="ld-close">Close</button>' : ""}`;
    $("#retry").addEventListener("click", () => { squares.delete(name); selectSquare(name, user); });
    if (sq) $("#ld-close").addEventListener("click", () => { ld.hidden = true; ld.classList.remove("err"); });
  }
}

// ======================= URL hash =======================
// The address only changes after the visitor has done something in the explorer (never on load), and only by
// replacing the current entry, so a page link such as #results that someone arrived with stays put until then.
let hashTimer = 0, touched = false;
const LOAD_ERR = "This square could not be loaded. Check your connection and try again.";
function saveHash() {
  if (!touched) return;
  clearTimeout(hashTimer);
  hashTimer = setTimeout(() => {
    if (!state.sq) return;
    const h = new URLSearchParams({ sq: state.sq, x: state.cx.toFixed(0), y: state.cy.toFixed(0), z: state.z.toFixed(2) });
    if (state.scale !== "auto") h.set("scale", state.scale);
    if (Math.abs(state.split - 0.5) > 0.005) h.set("split", state.split.toFixed(2));
    if (!state.vessels) h.set("vessels", "off");
    if (state.hidden.size) h.set("hide", [...state.hidden].join(","));
    if (state.query) {
      if (!sel) h.set("find", "on");
      else {
        if (sel.shape.kind === "point") h.set("find", `${sel.shape.x.toFixed(1)},${sel.shape.y.toFixed(1)}`);
        else { const p = sel.shape.pts, k = Math.ceil(p.length / 40); h.set("find", "p:" + p.filter((_, i) => i % k === 0).map(v => `${v[0].toFixed(1)},${v[1].toFixed(1)}`).join(";")); }
        if (sel.src !== state.sq) h.set("from", sel.src);
      }
    }
    history.replaceState(null, "", `#${h}`);
  }, 250);
}
function loadHash(src = location.hash.slice(1)) {
  const h = new URLSearchParams(src);
  const num = (k, lo, hi, def) => { const v = h.has(k) ? Number(h.get(k)) : NaN; return Number.isFinite(v) && v >= lo && v <= hi ? v : def; };
  state.cx = num("x", -0.05 * SIZE, 1.05 * SIZE, SIZE / 2);           // out-of-range values fall back to the defaults
  state.cy = num("y", -0.05 * SIZE, 1.05 * SIZE, SIZE / 2);
  state.z = num("z", 0.7, 80, 1);
  state.split = num("split", 0, 1, 0.5);
  const sc = h.get("scale");
  state.scale = SCALE_KEYS.includes(sc) ? sc : "auto";
  state.vessels = h.get("vessels") !== "off";
  state.hidden = new Set(h.has("hide") ? h.get("hide").split(",").filter(k => GROUPS.some(g => g.key === k)) : []);
  clampView();
  return { sq: h.get("sq"), find: h.get("find"), from: h.get("from") };
}

// ======================= boot =======================
function frame(now) {
  stepAnim(now);
  if (sq) updateScale(now);
  if (dirty) { dirty = false; render(now); overlays(); if (hover && anim) readout(); }
  requestAnimationFrame(frame);
}
async function boot() {
  INDEX = await getOk("data/squares/squares.json", "json");
  if (INDEX.groups.length !== N_GROUPS) throw new Error(`expected ${N_GROUPS} cell groups, squares.json has ${INDEX.groups.length}`);
  if (!INDEX.squares.length) throw new Error("no square has been mapped yet");
  GROUPS = INDEX.groups; SIZE = INDEX.size_um;
  buildStats(); buildGallery();
  const ho = Object.values(INDEX.query.held_out || {});
  if (ho.length) $("#cav-basis").textContent = `${Math.min(...ho.map(h => h.r)).toFixed(3)} or better (${ho.length} squares)`;
  // pages whose how-to blocks carry .t-mouse/.t-touch choose them in CSS; older pages (index.html) hide one here
  const ht = $("#howto"), htt = $("#howto-touch");
  if (ht && htt && !ht.classList.contains("t-mouse")) { ht.hidden = TOUCH; htt.hidden = !TOUCH; }
  if (TOUCH && htt) $("#stage").setAttribute("aria-describedby", "howto-touch");
  const canvas = $("#gl"), ex = $("#explore");
  for (const ev of ["pointerdown", "keydown", "wheel"]) ex.addEventListener(ev, () => { touched = true; }, { capture: true, passive: true });
  try { initGL(canvas); } catch (err) { noGL(err); return; }
  canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); lost = true; for (const s of squares.values()) s.gpu = null; });
  canvas.addEventListener("webglcontextrestored", () => {
    try { initGL(canvas); lost = false; if (sq) { uploadSquare(sq); if (sel) computeSim(); } dirty = true; } catch (err) { console.error(err); }
  });
  buildControls(); buildPicker(); bindStage();
  // a page may name its opening view in data-start (same format as the hash); a link in the hash still wins
  const start = $("#explore").dataset.start, linked = /(^#|&)sq=/.test(location.hash);
  const want = !linked && start ? loadHash(start) : loadHash();
  if (linked) requestAnimationFrame(() => $("#explore").scrollIntoView({ behavior: "instant", block: "start" }));
  resize(); eff = effectiveScale(); syncScaleUI(); syncVessels(); syncLegend(); syncQueryUI();
  new ResizeObserver(resize).observe($("#stage")); watchDpr();
  await applyHash(want, false);
  // links and Back: only hashes that carry a view (the page's own section links like #explore are left alone)
  addEventListener("hashchange", () => { if (/(^#|&)sq=/.test(location.hash)) applyHash(loadHash(), false).catch(err => console.error(err)); });
  requestAnimationFrame(frame);
  document.body.dataset.ready = "1";
}
function parseFind(f) {
  const m = /^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/.exec(f || "");
  if (m) return { kind: "point", x: +m[1], y: +m[2] };
  if (/^p:/.test(f || "")) {
    const pts = f.slice(2).split(";").map(v => v.split(",").map(Number)).filter(v => v.length === 2 && v.every(Number.isFinite));
    if (pts.length >= 3) return { kind: "region", pts };
  }
  return null;
}
async function applyHash(want, user = true) {
  if (!want.sq || want.sq !== state.sq) await selectSquare(want.sq || (sq ? sq.name : INDEX.squares[0].name), user);
  if (!sq || (want.sq && sq.name !== want.sq)) return;          // the square did not load: its error says so
  syncScaleUI(); syncVessels(); syncLegend(); dirty = true;
  const shape = parseFind(want.find);
  if (shape) {
    const label = shape.kind === "point" ? `the ${MAP_R} µm neighbourhood at the linked point` : "the linked region";
    if (want.from && want.from !== state.sq && INDEX.squares.some(s => s.name === want.from)) {
      const src = await loadSquare(want.from), made = findOk(src) && findOk(sq) ? makeSelection(src, shape, label) : null;
      if (made) { sel = made; if (!state.query) setQuery(true); computeSim(); syncQueryUI(); }
    } else select(shape, label);
  } else if (want.find === "on") { if (!state.query) setQuery(true); }
  else if (state.query) setQuery(false);
}
// no WebGL: say so in the picture, show the opening square as a still, leave the rest of the page working
function noGL(err) {
  console.error(err);
  const ld = $("#loading"), want = loadHash($("#explore").dataset.start && !/(^#|&)sq=/.test(location.hash) ? $("#explore").dataset.start : undefined);
  const name = INDEX.squares.some(s => s.name === want.sq) ? want.sq : INDEX.squares[0].name;
  $("#stage").style.background = `#050608 url("data/squares/thumbs/${name}.webp") center / contain no-repeat`;
  ld.hidden = false; ld.classList.add("err");
  $("#loading-t").textContent = "Your browser could not start the 3-D view (WebGL). Try another browser or device.";
  $("#sq-title").textContent = "3-D view unavailable";
  for (const b of document.querySelectorAll("#explore button, #mxp button, #mxp select, #gallery button")) b.disabled = true;
  $("#explore").classList.add("nogl");
  document.body.dataset.ready = "nogl";
}
boot().catch(err => {
  console.error(err);
  const ld = $("#loading"); ld.hidden = false; ld.classList.add("err");
  $("#sq-title").textContent = "Square not loaded";
  $("#loading-t").innerHTML = `<span>${LOAD_ERR}</span> <button type="button" class="ghost" id="retry">Retry</button>`;
  $("#retry").addEventListener("click", () => location.reload());
});
// test hooks (used by the screenshot script; harmless)
// selfTest: the "Find similar" checks the screenshot script runs on every square (see README)
function selfTest() {
  const s = sq, q = ensureQuery(s), D = q.D, rows = s.info.cell_table, acc = new Float64Array(D), mean = INDEX.query.mean;
  const dirAt = (x, y) => { const v = new Float64Array(D); return discState(q, x, y, acc) >= s.info.laminar.n_min && unitCentred(acc, D, mean, v, 0) ? v : null; };
  const dot = (a, b) => { let t = 0; for (let d = 0; d < D; d++) t += a[d] * b[d]; return t; };
  const cells = [];
  for (let c = 0; c < s.info.cells; c++) {
    if (rows[c][1] < 0 || !s.hasOutline[c]) continue;                     // labelled, outlined cells
    const v = dirAt(rows[c][5], rows[c][6]); if (v) cells.push({ c, vessel: GROUPS[rows[c][0]].vessel, v });
  }
  const vess = s.vesselCells.filter(c => cells.some(o => o.c === c));
  const out = { square: s.name, vessel_selections: vess.length, own_map: [], other_vessel: [], non_vessel: [], region_other_vessel: [], region_non_vessel: [] };
  const keep = sel;
  for (const c of vess) {
    const [x, y] = [rows[c][5], rows[c][6]];
    sel = makeSelection(s, { kind: "point", x, y }, "test"); computeSim();
    out.own_map.push(s.sim[clamp((y / MAP_STEP) | 0, 0, q.N - 1) * q.N + clamp((x / MAP_STEP) | 0, 0, q.N - 1)]);
    const ov = cells.filter(o => o.vessel && o.c !== c), nv = cells.filter(o => !o.vessel);
    out.other_vessel.push(ov.reduce((a, o) => a + dot(sel.dir, o.v), 0) / Math.max(1, ov.length));
    out.non_vessel.push(nv.reduce((a, o) => a + dot(sel.dir, o.v), 0) / Math.max(1, nv.length));
    const ring = Array.from({ length: 24 }, (_, k) => [x + 50 * Math.cos(k * Math.PI / 12), y + 50 * Math.sin(k * Math.PI / 12)]);
    sel = makeSelection(s, { kind: "region", pts: ring }, "test");
    if (sel) {
      const far = cells.filter(o => o.vessel && Math.hypot(rows[o.c][5] - x, rows[o.c][6] - y) > 50);
      out.region_other_vessel.push(far.reduce((a, o) => a + dot(sel.dir, o.v), 0) / Math.max(1, far.length));
      out.region_non_vessel.push(nv.reduce((a, o) => a + dot(sel.dir, o.v), 0) / Math.max(1, nv.length));
    }
  }
  sel = keep; if (sel) computeSim(); else s.sim = null; dirty = true;
  const med = a => { const b = [...a].sort((p, r) => p - r); return b.length ? +b[b.length >> 1].toFixed(3) : null; };
  const avg = a => (a.length ? +(a.reduce((p, r) => p + r, 0) / a.length).toFixed(3) : null);
  return { square: out.square, vessel_selections: out.vessel_selections, own_map_median: med(out.own_map), own_map_min: out.own_map.length ? +Math.min(...out.own_map).toFixed(3) : null,
    other_vessel_mean: avg(out.other_vessel), non_vessel_mean: avg(out.non_vessel),
    vessel_selections_where_vessels_score_higher: out.other_vessel.filter((v, i) => v > out.non_vessel[i]).length,
    region_other_vessel_mean: avg(out.region_other_vessel), region_non_vessel_mean: avg(out.region_non_vessel) };
}
window.__explore = { state, select: (x, y) => select({ kind: "point", x, y }, `the ${MAP_R} µm neighbourhood at the click`), nextVesselCell, setQuery, selectSquare, selfTest,
  simShare: () => { const a = [...(sq.sim || [])].filter(v => !Number.isNaN(v)); return { n: a.length, below0: +(a.filter(v => v <= 0).length / a.length).toFixed(3), above05: +(a.filter(v => v > 0.5).length / a.length).toFixed(3) }; },
  redraw: () => { dirty = true; }, activate: on => setActive(on, true) };
window.rampColor = rampColor;     // explainers.js colours its similarity maps the same way
})();
