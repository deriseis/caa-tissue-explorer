/* v3 page glue (index-v3.html): nav, the explorer's first view and its annotations, the donor matrix, the accordion
   and tabs, glossary tooltips, citation copy and the square locator.
   Loads before explore.js (it sets the explorer's opening view); explorer-dependent parts wait for it to be ready. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const SIZE = 500;                                        // square side in µm (squares.json size_um)
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
  // one shared JSON loader (window.__get / __take): defined by the head script in tools/build_page.py, keyed by the
  // resolved URL, so every JSON file is fetched once however many scripts ask. This fallback only runs without it.
  if (!window.__get) {
    const cache = new Map(), key = u => new URL(u, location.href).href;
    window.__take = url => { const P = window.__pre, k = key(url), p = P && P[k]; if (p) delete P[k]; return p || null; };
    window.__get = url => {
      const k = key(url);
      if (!cache.has(k)) cache.set(k, (window.__take(url) || fetch(url)).then(r => { if (!r.ok) throw new Error(`${url} returned ${r.status}`); return r.json(); })
        .catch(err => { cache.delete(k); throw err; }));
      return cache.get(k);
    };
  }

  // ---------------------------------------------------------------- nav: mobile menu, progress line, current section
  const nav = $(".nav"), menu = $("#nav-menu");
  const closeMenu = () => { nav.classList.remove("open"); menu.setAttribute("aria-expanded", "false"); menu.textContent = "Menu"; };
  if (menu) {
    menu.addEventListener("click", () => { const o = !nav.classList.contains("open"); nav.classList.toggle("open", o); menu.setAttribute("aria-expanded", String(o)); menu.textContent = o ? "Close" : "Menu"; });
    for (const a of $$(".nav-links a")) a.addEventListener("click", closeMenu);
    addEventListener("keydown", e => { if (e.key === "Escape" && nav.classList.contains("open")) { closeMenu(); menu.focus(); } });
  }
  const bar = $("#nav-bar");
  let pending = false;
  const progress = () => { pending = false; const max = document.documentElement.scrollHeight - innerHeight; if (bar) bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`; };
  addEventListener("scroll", () => { if (!pending) { pending = true; requestAnimationFrame(progress); } }, { passive: true });
  progress();
  const spy = $$('.nav-links a[href^="#"]').map(a => [a, document.getElementById(a.getAttribute("href").slice(1))]).filter(p => p[1]);
  if (spy.length && "IntersectionObserver" in window) {
    const seen = new Map();
    const io = new IntersectionObserver(es => {
      for (const e of es) seen.set(e.target, e.isIntersecting);
      const cur = spy.find(([, s]) => seen.get(s));
      for (const [a] of spy) a.toggleAttribute("aria-current", !!cur && a === cur[0]);
      if (cur) cur[0].setAttribute("aria-current", "true");
      const here = $("#nav-here"); if (here) here.textContent = cur ? cur[0].textContent : "";   // phones: where am I
    }, { rootMargin: "-45% 0px -50% 0px" });
    for (const [, s] of spy) io.observe(s);
  }

  // ---------------------------------------------------------------- the explorer's opening view (hand-picked square)
  // data-hero="name x y z fx fy": open `name` at zoom z with the point (x, y) µm placed at fraction (fx, fy) of the stage
  const ex = $("#explore"), stage = $("#stage");
  let hero = null;
  if (ex && stage && ex.dataset.hero) {
    const [name, x, y, z, fx, fy] = ex.dataset.hero.split(/\s+/), H = { name, x: +x, y: +y, z: +z, fx: +fx, fy: +fy };
    const r = stage.getBoundingClientRect(), fit = Math.min(r.width, r.height) / SIZE * 0.94;
    if (r.width && fit) {
      // zoom in at least far enough that the square fills the stage, keep the view inside the square,
      // and put the divider through the vessel so it shows both sides
      const zz = Math.max(H.z, r.width / (fit * SIZE), r.height / (fit * SIZE)), vw = r.width / (fit * zz), vh = r.height / (fit * zz);
      H.cx = clamp(H.x - (H.fx - 0.5) * vw, vw / 2, SIZE - vw / 2); H.cy = clamp(H.y - (H.fy - 0.5) * vh, vh / 2, SIZE - vh / 2);
      const tl = $("#tag-left"), tr = $("#tag-right"), lo = tl ? (tl.offsetWidth + 28) / r.width : 0.25, hi = tr ? 1 - (tr.offsetWidth + 28) / r.width : 0.75;
      const split = clamp(clamp(0.5 + (H.x - H.cx) / vw, 0.25, 0.75), lo, hi);
      ex.dataset.start = `sq=${name}&x=${H.cx.toFixed(1)}&y=${H.cy.toFixed(1)}&z=${zz.toFixed(2)}&split=${split.toFixed(3)}`;
      hero = H;
      const dv = $("#divider"); if (dv) dv.style.left = `${(split * 100).toFixed(1)}%`;   // where explore.js will put it: no jump
    }
  }
  // the scale buttons are drawn as placeholders in the HTML; take them out in the same frame explore.js adds the real ones
  const scales = $("#scales");
  if (scales && scales.querySelector(".ph")) new MutationObserver((ms, mo) => {
    if (scales.querySelector("button:not(.ph)")) { for (const b of $$(".ph", scales)) b.replaceWith(); mo.disconnect(); }
  }).observe(scales, { childList: true });
  const E = () => window.__explore;
  const ready = () => document.body.dataset.ready === "1" && E();

  // annotations: a callout on the vessel and "drag to compare" on the divider, gone after the first interaction
  const call = stage && $(".callout", stage), hint = $(".drag-hint");
  const chip = call && $(".chip", call), lead = call && $(".lead", call);
  let calloutOff = !hero, hintOff = false, first = null;
  if (stage) {
    const off = () => { calloutOff = true; };
    stage.addEventListener("pointerdown", e => { if (!e.target.closest("#divider")) off(); });
    stage.addEventListener("wheel", off, { passive: true });
    stage.addEventListener("keydown", off);
    for (const id of ["z-in", "z-out", "z-fit", "query"]) { const b = document.getElementById(id); if (b) b.addEventListener("click", off); }
    const dv = $("#divider");
    if (dv) { const h = () => { hintOff = true; }; dv.addEventListener("pointerdown", h); dv.addEventListener("keydown", h); }
  }
  function annotate() {
    const st = E().state;
    if (!first) first = { cx: st.cx, cy: st.cy, z: st.z, split: st.split };
    const moved = Math.abs(st.cx - first.cx) > 0.5 || Math.abs(st.cy - first.cy) > 0.5 || Math.abs(st.z - first.z) > 0.01;
    if (moved || (hero && st.sq !== hero.name)) calloutOff = true;
    if (Math.abs(st.split - first.split) > 0.01) hintOff = true;
    if (hint) hint.classList.toggle("gone", hintOff);
    if (!call) return;
    if (calloutOff) { call.classList.remove("on"); return; }
    const W = stage.clientWidth, Hh = stage.clientHeight, s = Math.min(W, Hh) / SIZE * 0.94 * st.z;
    const sx = W / 2 + (hero.x - st.cx) * s, sy = Hh / 2 + (hero.y - st.cy) * s;
    const rr = clamp(2 * 40 * s, 64, 150), k = rr * 0.354;
    call.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px)`;
    call.style.setProperty("--r", `${rr.toFixed(0)}px`);
    call.classList.toggle("compact", W < 560);
    // the note goes on the side with room and is kept inside the picture (below the side tags); the leader line
    // runs from the ring to the nearest edge of the note
    const cw = chip.offsetWidth, ch = chip.offsetHeight, gap = 26, m = 8;
    let right = sx + k + gap + cw <= W - m;
    if (!right && sx - k - gap - cw < m) right = W - sx > sx;
    const left = clamp(right ? sx + k + gap : sx - k - gap - cw, m, W - cw - m);
    const top = clamp(sy - k - gap - ch * 0.6, 52, Hh - ch - m);
    chip.style.transform = `translate(${(left - sx).toFixed(1)}px, ${(top - sy).toFixed(1)}px)`;
    const ax = right ? k : -k, ay = -k;
    const bx = clamp(ax, left - sx, left - sx + cw), by = clamp(ay, top - sy, top - sy + ch);
    const ex2 = right ? Math.max(bx, left - sx) : Math.min(bx, left - sx + cw);
    const dx = ex2 - ax, dy = by - ay, len = Math.hypot(dx, dy);
    lead.style.width = `${len.toFixed(1)}px`;
    lead.style.transform = `translate(${ax.toFixed(1)}px, ${ay.toFixed(1)}px) rotate(${Math.atan2(dy, dx).toFixed(3)}rad)`;
    lead.style.opacity = len > 6 && !(left - sx < k && left - sx + cw > -k && top - sy < k && top - sy + ch > -k) ? "" : "0";
    call.classList.toggle("on", sx > 0 && sx < W && sy > 40 && sy < Hh);
  }

  // ---------------------------------------------------------------- donor matrix picker
  const mxp = $("#mxp");
  let order = [], byName = {}, tiles = [], cols = 0, lastSq = null;
  const ROWS = ["upper-1", "upper-2", "deep-1", "deep-2"];
  const tileText = t => `${t.startsWith("upper") ? "upper" : "deep"} square ${t.split("-")[1]}`;
  const scoreText = s => s.caa_group === "CAA" ? `CAA, ${s.caa_score.toLowerCase()}` : "no CAA";
  const short = d => d.replace(/^H(\d\d)\.33\./, "$1.");
  async function buildMatrix() {
    const idx = await window.__get("data/squares/squares.json");
    const facts = {};
    let factsP = null, shown = null;
    const wantFacts = () => factsP || (factsP = window.__get("data/explainers/v3.json").then(v3 => {
      for (const s of v3.where.sections) facts[s.donor] = s.facts;
      if (shown && card.classList.contains("show")) show(shown);
    }).catch(err => console.error(err)));
    const donors = new Map();
    for (const s of idx.squares) { byName[s.name] = s; if (!donors.has(s.donor)) donors.set(s.donor, { id: s.donor, group: s.caa_group, score: s.caa_score, sq: {} }); donors.get(s.donor).sq[s.tile] = s; }
    const rank = { "Not identified": 0, Mild: 1, Moderate: 2, Severe: 3 };
    const groups = [["No CAA", "ctrl"], ["CAA", "caa"]].map(([g, c]) => ({ g, c, list: [...donors.values()].filter(d => d.group === g).sort((a, b) => (rank[a.score] - rank[b.score]) || a.id.localeCompare(b.id)) }));
    let html = "", ci = 0;
    groups.forEach((G, gi) => {
      html += `<div class="mx-block"><div class="mx-h ${G.c}">${G.g}<span>${G.list.length} donors</span></div><div class="mx-cols">`;
      html += `<div class="mx-rl${gi ? " rl2" : ""}" aria-hidden="true">${ROWS.map(t => `<span>${t.replace("-", " ")}</span>`).join("")}<span></span></div>`;
      for (const d of G.list) {
        html += `<div class="mx-col">`;
        ROWS.forEach((t, ri) => {
          const s = d.sq[t];
          if (!s) { html += `<span class="mx-gap" title="No ${tileText(t)} in this donor's slice"></span>`; return; }
          order.push(s.name);
          html += `<button type="button" class="mx-t ${G.c} ${t.split("-")[0]}" data-sq="${s.name}" data-c="${ci}" data-r="${ri}" tabindex="-1" aria-label="Donor ${d.id}, ${tileText(t)}, ${scoreText(s)}"></button>`;
        });
        html += `<span class="mx-d" data-d="${d.id}" aria-hidden="true">${short(d.id)}</span></div>`;
        ci++;
      }
      html += `</div></div>`;
    });
    cols = ci;
    const grid = $(".mx", mxp); grid.innerHTML = html;
    tiles = $$(".mx-t", grid);
    if (tiles[0]) tiles[0].tabIndex = 0;
    // narrow screens: two selects plus previous / next
    const dSel = $(".mx-donor", mxp), sSel = $(".mx-sq", mxp);
    dSel.innerHTML = groups.map(G => `<optgroup label="${G.g}">${G.list.map(d => `<option value="${d.id}">${d.id}${G.g === "CAA" ? ` · ${d.score.toLowerCase()}` : ""}</option>`).join("")}</optgroup>`).join("");
    const fillSq = (id, keep) => {
      const d = donors.get(id); sSel.innerHTML = ROWS.filter(t => d.sq[t]).map(t => `<option value="${d.sq[t].name}">${t[0].toUpperCase() + t.slice(1).replace("-", " ")}</option>`).join("");
      if (keep) sSel.value = keep;
    };
    dSel.addEventListener("change", () => { fillSq(dSel.value); open(sSel.value); });
    sSel.addEventListener("change", () => open(sSel.value));
    $(".mx-prev", mxp).addEventListener("click", () => stepSq(-1));
    $(".mx-next", mxp).addEventListener("click", () => stepSq(1));
    mxp._sync = name => { const s = byName[name]; if (!s) return; dSel.value = s.donor; fillSq(s.donor, name); };
    buildLibrary(groups);
    // hover / focus card: placed below the matrix (or above it when there is no room), lined up with the column,
    // so it never covers the tiles
    const card = $(".mx-tipcard", mxp);
    const show = b => {
      shown = b; wantFacts();
      const s = byName[b.dataset.sq], f = facts[s.donor] || {}, c = s.caa_group === "CAA" ? "caa" : "ctrl";
      card.innerHTML = `<img src="data/squares/thumbs/${s.name}.webp" alt="" width="84" height="84"><div><b>Donor ${s.donor}</b><span class="tg ${c}">${scoreText(s)} · ${tileText(s.tile)}</span>
        <dl><dt>Age</dt><dd>${s.age || f["Age at Death"] || "–"}</dd><dt>Sex</dt><dd>${s.sex || f.Sex || "–"}</dd><dt>Alzheimer's change</dt><dd>${f["Overall AD neuropathological Change"] || (factsP && !Object.keys(facts).length ? "…" : "–")}</dd></dl></div>`;
      const pr = mxp.getBoundingClientRect(), gr = grid.getBoundingClientRect(), br = b.getBoundingClientRect(), chh = card.offsetHeight;
      const left = clamp(br.left - pr.left + br.width / 2 - card.offsetWidth / 2, 0, pr.width - card.offsetWidth);
      const below = gr.bottom + 10 + chh < innerHeight || gr.top - 10 - chh < 64;
      card.style.left = `${left}px`;
      card.style.top = `${below ? gr.bottom - pr.top + 10 : gr.top - pr.top - 10 - chh}px`;
      card.classList.add("show");
    };
    const hide = () => card.classList.remove("show");
    for (const b of tiles) {
      b.addEventListener("pointerenter", () => show(b)); b.addEventListener("pointerleave", hide);
      b.addEventListener("focus", () => show(b)); b.addEventListener("blur", hide);
      b.addEventListener("click", () => open(b.dataset.sq));
    }
    // arrow keys move across the grid (gaps are skipped), Home / End jump to the ends
    grid.addEventListener("keydown", e => {
      const b = e.target.closest(".mx-t"); if (!b) return;
      const c = +b.dataset.c, r = +b.dataset.r;
      let t = null;
      const at = (c2, r2) => tiles.find(x => +x.dataset.c === c2 && +x.dataset.r === r2);
      const walk = (dc, dr) => { for (let k = 1; k < 20; k++) { const c2 = c + dc * k, r2 = r + dr * k; if (c2 < 0 || c2 >= cols || r2 < 0 || r2 > 3) return null; const x = at(c2, r2); if (x) return x; } return null; };
      if (e.key === "ArrowRight") t = walk(1, 0); else if (e.key === "ArrowLeft") t = walk(-1, 0);
      else if (e.key === "ArrowDown") t = walk(0, 1); else if (e.key === "ArrowUp") t = walk(0, -1);
      else if (e.key === "Home") t = tiles[0]; else if (e.key === "End") t = tiles[tiles.length - 1];
      else if (e.key === "Escape") { hide(); return; }
      else return;
      e.preventDefault(); if (t) { b.tabIndex = -1; t.tabIndex = 0; t.focus(); }
    });
  }
  // previous / next: the selects, list and counter follow at once, the square loads when the clicks pause (150 ms)
  let stepTo = null, stepT = 0;
  function stepSq(k) {
    if (!order.length || !E()) return;
    const i = stepTo ?? order.indexOf(E().state.sq); stepTo = (i + k + order.length) % order.length;
    syncPick(order[stepTo]); clearTimeout(stepT);
    stepT = setTimeout(() => { const n = order[stepTo]; stepTo = null; E().selectSquare(n); }, 150);
  }
  // everything that shows the current square, without loading it (used while stepping, and once a load starts)
  function syncPick(name) {
    if (mxp && mxp._sync) mxp._sync(name);
    for (const b of tiles) { const on = b.dataset.sq === name; b.setAttribute("aria-current", String(on)); if (on) b.tabIndex = 0; else if (b !== document.activeElement) b.tabIndex = -1; }
    const s = byName[name];
    if (mxp) for (const d of $$(".mx-d", mxp)) d.classList.toggle("on", !!s && d.dataset.d === s.donor);
    const cnt = $("#sq-count"), i = order.indexOf(name);
    if (cnt && i >= 0) cnt.innerHTML = `<b>${i + 1}</b> of ${order.length}`;
    libMark(name);
  }

  // ---------------------------------------------------------------- square library inside the viewer
  // >= 1280 px: a list docked on the left of the picture (collapsible; remembered). 641-1279: a drawer over the
  // picture. <= 640: a bottom sheet. One element; CSS places it, JS only opens and closes it.
  const lib = $("#lib"), libList = $("#lib-list"), libBtn = $("#lib-btn"), libRail = $("#lib-rail"), libBg = $("#lib-bg");
  const docked = matchMedia("(min-width: 1280px)");
  let libCells = [], libFilter = { depth: "all", grp: "all" };
  function buildLibrary(groups) {
    if (!lib) return;
    let html = "";
    for (const G of groups) {
      html += `<div class="lib-g" data-grp="${G.g}" role="rowgroup"><p class="lib-gh ${G.c}" role="row"><span role="columnheader">${G.g}</span><span>${G.list.length} donors</span></p>`;
      for (const d of G.list) {
        html += `<div class="lib-d" role="row" data-grp="${G.g}"><p class="lib-dn" role="rowheader"><b>${d.id}</b><span>${G.g === "CAA" ? d.score.toLowerCase() : "no CAA"}</span></p><div class="lib-row">`;
        for (const t of ROWS) {
          const s = d.sq[t];
          if (!s) { html += `<span class="lib-gap" aria-hidden="true"></span>`; continue; }
          html += `<button type="button" role="gridcell" class="lib-t ${G.c}" data-sq="${s.name}" data-depth="${t.split("-")[0]}" tabindex="-1" aria-label="Donor ${d.id}, ${tileText(t)}, ${scoreText(s)}"><img data-src="data/squares/thumbs/${s.name}.webp" alt="" decoding="async" width="56" height="56"><span>${t[0].toUpperCase()}${t.split("-")[1]}</span></button>`;
        }
        html += `</div></div>`;
      }
      html += `</div>`;
    }
    libList.innerHTML = html;
    libCells = $$(".lib-t", libList);
    // thumbnails wait until the first square has rendered, then the ones in the list's own view load at low
    // priority when the browser is idle; the rest load as the list scrolls (native lazy loading measures from the
    // page, so it would fetch most of the 69 at once while the docked list sits on screen)
    const thumbIO = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { const im = e.target; im.fetchPriority = "low"; im.src = im.dataset.src; thumbIO.unobserve(im); } },
      { root: libList, rootMargin: "80px 0px" });
    const thumbsGo = () => { const go = () => { for (const im of $$("img[data-src]", libList)) thumbIO.observe(im); };
      requestAnimationFrame(() => requestAnimationFrame(() => "requestIdleCallback" in window ? requestIdleCallback(go, { timeout: 2500 }) : setTimeout(go, 300))); };
    if (document.body.dataset.ready) thumbsGo();
    else { const mo = new MutationObserver(() => { if (document.body.dataset.ready) { mo.disconnect(); thumbsGo(); } }); mo.observe(document.body, { attributes: true, attributeFilter: ["data-ready"] }); }
    if (libCells[0]) libCells[0].tabIndex = 0;
    libList.addEventListener("click", e => {
      const b = e.target.closest(".lib-t"); if (!b) return;
      clearTimeout(stepT); stepTo = null;
      E() && E().selectSquare(b.dataset.sq);
      if (!docked.matches) libOpen(false);
    });
    libList.addEventListener("keydown", e => {
      const b = e.target.closest(".lib-t"); if (!b) return;
      const vis = libCells.filter(x => x.offsetParent), i = vis.indexOf(b);
      let t = null;
      if (e.key === "ArrowRight") t = vis[i + 1]; else if (e.key === "ArrowLeft") t = vis[i - 1];
      else if (e.key === "Home") t = vis[0]; else if (e.key === "End") t = vis[vis.length - 1];
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {          // same column in the next / previous donor row
        const rows = [...new Set(vis.map(x => x.closest(".lib-d")))], r = rows.indexOf(b.closest(".lib-d"));
        const row = rows[r + (e.key === "ArrowDown" ? 1 : -1)];
        if (row) { const cand = vis.filter(x => x.closest(".lib-d") === row), bx = b.getBoundingClientRect().left; t = cand.reduce((a, c) => Math.abs(c.getBoundingClientRect().left - bx) < Math.abs(a.getBoundingClientRect().left - bx) ? c : a, cand[0]); }
      } else return;
      e.preventDefault();
      if (t) { b.tabIndex = -1; t.tabIndex = 0; t.focus({ preventScroll: true }); libScroll(t); }
    });
    for (const c of $$(".lib-chips button", lib)) c.addEventListener("click", () => {
      libFilter[c.dataset.f] = c.dataset.v;
      for (const o of $$(`[data-f="${c.dataset.f}"]`, lib)) o.setAttribute("aria-pressed", String(o === c));
      let n = 0;
      for (const b of libCells) { const s = byName[b.dataset.sq], on = (libFilter.depth === "all" || b.dataset.depth === libFilter.depth) && (libFilter.grp === "all" || s.caa_group === libFilter.grp); b.hidden = !on; n += on; }
      for (const d of $$(".lib-d", libList)) d.hidden = !$$(".lib-t", d).some(b => !b.hidden);
      for (const g of $$(".lib-g", libList)) g.hidden = !$$(".lib-d", g).some(d => !d.hidden);
      $("#lib-n").textContent = n === libCells.length ? n : `${n} shown`;
    });
    if (E() && E().state.sq) syncPick(E().state.sq);
  }
  // scroll the list (never the page) so a cell is in view
  function libScroll(b, center) {
    const lr = libList.getBoundingClientRect(), br = b.getBoundingClientRect();
    if (center) libList.scrollTop += br.top - lr.top - (lr.height - br.height) / 2;
    else if (br.top < lr.top + 8) libList.scrollTop += br.top - lr.top - 8;
    else if (br.bottom > lr.bottom - 8) libList.scrollTop += br.bottom - lr.bottom + 8;
  }
  function libMark(name) {
    let cur = null;
    for (const b of libCells) { const on = b.dataset.sq === name; b.setAttribute("aria-selected", String(on)); if (on) { cur = b; b.tabIndex = 0; } else if (b !== document.activeElement) b.tabIndex = -1; }
    if (cur && libShown() && !cur.hidden) libScroll(cur, true);
  }
  const libShown = () => !!lib && (docked.matches ? !document.documentElement.classList.contains("lib-off") : lib.classList.contains("open"));
  function libDock(on) {                              // >= 1280: expanded or collapsed to the slim rail
    document.documentElement.classList.toggle("lib-off", !on);
    try { localStorage.setItem("caa-lib", on ? "1" : "0"); } catch (e) {}
    libSync();
    if (on) { const c = libCells.find(b => b.getAttribute("aria-selected") === "true"); if (c) libScroll(c, true); }
  }
  let libReturn = null;
  function libOpen(o) {                               // below 1280: drawer (641-1279) or bottom sheet (<= 640)
    if (!lib || o === lib.classList.contains("open")) return;
    lib.classList.toggle("open", o); document.body.classList.toggle("lib-open", o);
    if (o) {
      libReturn = document.activeElement;
      libBg.hidden = false; requestAnimationFrame(() => libBg.classList.add("show"));
      lib.setAttribute("role", "dialog"); lib.setAttribute("aria-modal", "true");
      const c = libCells.find(b => b.getAttribute("aria-selected") === "true" && !b.hidden) || libCells.find(b => !b.hidden);
      requestAnimationFrame(() => { if (c) { libScroll(c, true); c.focus({ preventScroll: true }); } });
    } else {
      libBg.classList.remove("show");
      const end = () => { libBg.hidden = true; }; if (RM) end(); else setTimeout(end, 260);
      lib.removeAttribute("role"); lib.removeAttribute("aria-modal");
      if (libReturn && libReturn.isConnected && libReturn !== document.body) libReturn.focus({ preventScroll: true });
    }
    libSync();
  }
  function libSync() {
    const on = libShown();
    if (libBtn) libBtn.setAttribute("aria-expanded", String(on));
    if (libRail) libRail.setAttribute("aria-expanded", String(on));
  }
  function libToggle() { if (docked.matches) libDock(document.documentElement.classList.contains("lib-off")); else libOpen(!lib.classList.contains("open")); }
  if (lib) {
    libBtn.addEventListener("click", libToggle);
    libRail.addEventListener("click", () => { libDock(true); const c = libCells.find(b => b.tabIndex === 0); if (c) c.focus({ preventScroll: true }); });
    $("#lib-x").addEventListener("click", () => { if (docked.matches) { libDock(false); libRail.focus({ preventScroll: true }); } else libOpen(false); });
    libBg.addEventListener("click", () => libOpen(false));
    lib.addEventListener("keydown", e => {
      if (e.key === "Escape" && lib.classList.contains("open")) { e.stopPropagation(); libOpen(false); return; }
      if (e.key !== "Tab" || !lib.classList.contains("open")) return;          // keep Tab inside the open drawer / sheet
      const f = $$("button", lib).filter(b => b.offsetParent && (b.tabIndex >= 0)), a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    docked.addEventListener("change", () => { libOpen(false); libSync(); });
    $("#sq-prev").addEventListener("click", () => stepSq(-1));
    $("#sq-next").addEventListener("click", () => stepSq(1));
    addEventListener("keydown", e => {
      if ((e.key !== "[" && e.key !== "]") || e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
      if (document.body.dataset.ready !== "1") return;
      e.preventDefault(); stepSq(e.key === "[" ? -1 : 1);
    });
    libSync();
  }
  // the "Every square" note further down: back to the explorer with the list open, focus on the current square
  const browse = $("#sq-browse");
  if (browse) browse.addEventListener("click", () => {
    ex.scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "start" });
    const go = () => {
      if (docked.matches) { libDock(true); const c = libCells.find(b => b.tabIndex === 0); if (c) c.focus({ preventScroll: true }); }
      else libOpen(true);
    };
    if (RM) go(); else setTimeout(go, 420);
  });

  function open(name) {
    if (!name || !E()) return;
    E().selectSquare(name);
    const r = stage.getBoundingClientRect();
    if (r.bottom < innerHeight * 0.35 || r.top > innerHeight * 0.65) {
      ex.scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "start" });
      // a brief ring on the picture says "your square opened here" after the jump
      const fr = stage.closest(".ex-frame"); if (fr && !RM) { fr.classList.remove("arrive"); void fr.offsetWidth; fr.classList.add("arrive"); setTimeout(() => fr.classList.remove("arrive"), 1600); }
    }
  }
  function syncMatrix(name) { if (stepTo === null) syncPick(name); }
  if (mxp) buildMatrix().catch(err => console.error(err));

  // ---------------------------------------------------------------- accordion (eased height), tabs, deep links
  function selectTab(tab, focus) {
    const list = tab.closest('[role="tablist"]');
    for (const t of $$('[role="tab"]', list)) {
      const on = t === tab, p = document.getElementById(t.getAttribute("aria-controls"));
      t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
      if (p) p.hidden = !on;
    }
    if (focus) tab.focus();
    window.dispatchEvent(new Event("resize"));
  }
  for (const list of $$("[data-tabs]")) {
    const tabs = $$('[role="tab"]', list);
    list.addEventListener("click", e => { const t = e.target.closest('[role="tab"]'); if (t) selectTab(t); });
    list.addEventListener("keydown", e => {
      const i = tabs.indexOf(document.activeElement); if (i < 0) return;
      const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
      if (j === undefined) return;
      e.preventDefault(); selectTab(tabs[(j + tabs.length) % tabs.length], true);
    });
  }

  // the explainer slides advance on their own: a thin bar fills inside the active tab for as long as the slide's
  // plain text takes to read (words / 3.5 per second, 9-16 s). Runs while at least half of the visible slide is on
  // screen and the page is visible; pauses only while the pointer is over a figure or a control in the slides has
  // focus; stops for good once the visitor clicks, taps or presses a key there. None under reduced motion.
  (function autoplay() {
    const list = $("[data-autoplay]"); if (!list || RM) return;
    const tabs = $$('[role="tab"]', list), btn = $("#auto-btn"), row = list.closest(".tabs-row"), stack = row && row.nextElementSibling;
    const panels = tabs.map(t => document.getElementById(t.getAttribute("aria-controls")));
    const dwell = i => {
      const p = panels[i]; if (!p) return 12;
      const words = [...p.querySelectorAll(".xp-text p, .xp-text h4, .xp-h h3, figcaption")].filter(e => !e.closest(".xn, [hidden], .xp-how")).reduce((n, e) => n + e.textContent.trim().split(/\s+/).length, 0);
      return clamp(words / 3.5, 9, 16);
    };
    let stopped = false, paused = false, inView = false, overFig = false, focusIn = false, t0 = 0, left = 0, cur = -1, raf = 0;
    for (const t of tabs) t.insertAdjacentHTML("beforeend", '<i class="tab-prog" aria-hidden="true"></i>');
    const bar = i => $(".tab-prog", tabs[i]);
    const running = () => !stopped && !paused && !overFig && !focusIn && inView && !aOwn && !document.hidden;
    // fig-a ("From close-up to wide view", its own block under the slides) has its own step clock. One autoplay at a
    // time: whichever is more in view owns it. While fig-a is at least half in view (and more than the slide) the
    // slides wait and fig-a plays; otherwise fig-a is paused.
    const figA = $("#fig-a");
    let aOwn = null;
    const frac = el => { const r = el.getBoundingClientRect(), vis = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); return Math.max(0, vis) / Math.max(1, Math.min(r.height, innerHeight)); };
    function own_(on) { aOwn = on; const A = window.FigA; if (A) { if (on) A.resume(); else A.pause(); } }
    // keep the active tab inside the horizontally scrolling strip on phones (moves the strip only, never the page)
    const follow = i => { const t = tabs[i], r = t.getBoundingClientRect(), L = list.getBoundingClientRect();
      if (r.left < L.left || r.right > L.right) list.scrollTo({ left: list.scrollLeft + r.left - L.left - (L.width - r.width) / 2, behavior: "smooth" }); };
    function start(i) { cur = i; left = dwell(i) * 1000; t0 = performance.now(); for (const t of tabs) $(".tab-prog", t).style.transform = "scaleX(0)"; }
    function frame(now) {
      raf = 0; if (stopped) return;
      const i = tabs.findIndex(t => t.getAttribute("aria-selected") === "true");
      if (i !== cur) start(i);
      if (running()) {
        const total = dwell(cur) * 1000, done = total - left + (now - t0);
        bar(cur).style.transform = `scaleX(${Math.min(1, done / total)})`;
        if (done >= total) { const n = (cur + 1) % tabs.length; selectTab(tabs[n]); start(n); follow(n); measure(); }
        raf = requestAnimationFrame(frame);
      }
    }
    let wasRunning = false;
    function check() {
      const r = running();
      if (r && !wasRunning) t0 = performance.now();
      if (!r && wasRunning) left -= performance.now() - t0;
      wasRunning = r;
      if (btn) { btn.setAttribute("aria-pressed", String(paused || stopped)); btn.setAttribute("aria-label", paused || stopped ? "Play the slides" : "Pause the slides"); btn.classList.toggle("off", paused || stopped); }
      if (r && !raf) raf = requestAnimationFrame(frame);
    }
    function stop() {
      if (stopped) return; stopped = true; cancelAnimationFrame(raf); raf = 0;
      for (const t of tabs) $(".tab-prog", t).style.transform = "scaleX(0)";
      check();
    }
    // half of the visible slide on screen (the slide, not the whole stack; a slide taller than the window counts
    // as in view once half the window is filled by it)
    function measure() {
      const p = panels[cur < 0 ? 0 : cur]; if (!p) return;
      const f = frac(p), was = inView, wasOwn = aOwn; inView = f >= 0.5;
      const fa = figA ? frac(figA) : 0, on = fa >= 0.5 && fa >= f;
      if (on !== wasOwn) own_(on);
      if (inView !== was || on !== wasOwn) check();
    }
    addEventListener("scroll", measure, { passive: true }); addEventListener("resize", measure);
    // a real pick (click, tap or key) on the tabs or inside the slides: the visitor has taken over
    const own = e => { if (e.isTrusted && !e.target.closest("#auto-btn")) stop(); };
    for (const el of [list, stack]) if (el) {
      el.addEventListener("pointerdown", e => { if (e.target.closest('[role="tab"], button, [role="radio"], canvas, input, select, a, .xp-canvas, .tl')) own(e); });
      el.addEventListener("keydown", e => { if (/^(Enter| |Arrow|Home|End)/.test(e.key)) own(e); });
      el.addEventListener("focusin", e => { focusIn = !e.target.closest("#auto-btn") && e.target.matches(":focus-visible"); check(); });
      el.addEventListener("focusout", () => { focusIn = false; check(); });
    }
    // pause while the pointer rests on a figure (mouse only; a touch is a pick and stops it anyway)
    for (const f of $$(".tabpanel .xp-fig", stack || document)) {
      f.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") { overFig = true; check(); } });
      f.addEventListener("pointerleave", () => { overFig = false; check(); });
    }
    if (btn) {
      btn.hidden = false;
      btn.addEventListener("click", () => {
        if (stopped) { stopped = false; paused = false; start(cur < 0 ? 0 : cur); wasRunning = false; check(); return; }
        paused = !paused; check();
      });
    }
    document.addEventListener("visibilitychange", check);
    if (figA && !window.FigA) addEventListener("load", () => own_(!!aOwn), { once: true });   // fig-a.js is deferred
    start(0); measure(); check();
  })();

  // scroll to whatever a link points into (opening its tab first). Figures further up fill in as they load, which can
  // move the target while the page is scrolling, so once the scroll ends the target is put back in place (unless the
  // visitor has scrolled on their own meanwhile).
  let userScrolled = false;
  for (const t of ["wheel", "touchstart", "keydown"]) addEventListener(t, () => { userScrolled = true; }, { passive: true });
  function settle(el) {
    userScrolled = false;
    let n = 0;
    const fix = () => {
      if (userScrolled || n++ > 6) return;
      const m = parseFloat(getComputedStyle(el).scrollMarginTop) || 0, top = el.getBoundingClientRect().top;
      if (Math.abs(top - m) > 6 && scrollY + innerHeight < document.documentElement.scrollHeight - 2) el.scrollIntoView({ behavior: "instant", block: "start" });
      setTimeout(fix, 350);
    };
    if ("onscrollend" in window && !RM) addEventListener("scrollend", () => setTimeout(fix, 60), { once: true }); else setTimeout(fix, RM ? 60 : 700);
  }
  function reveal(id, scroll) {
    const el = id && document.getElementById(id);
    if (!el || el.closest(".ex")) return false;
    const panel = el.closest(".tabpanel");
    if (panel) { const tab = document.querySelector(`[role="tab"][aria-controls="${panel.id}"]`); if (tab) selectTab(tab); }
    if (scroll) requestAnimationFrame(() => { el.scrollIntoView({ behavior: RM || scroll === "instant" ? "instant" : "smooth", block: "start" }); settle(el); });
    return true;
  }
  const fromHash = () => { const h = location.hash.slice(1); if (h && !/(^|&)sq=/.test(h)) reveal(h, "instant"); };
  document.addEventListener("click", e => {
    const a = e.target.closest('a[href^="#"]'); if (!a || a.classList.contains("skip")) return;
    const id = a.getAttribute("href").slice(1);
    if (reveal(id, true)) { e.preventDefault(); history.pushState(null, "", `#${id}`); }
  });
  addEventListener("hashchange", fromHash);
  fromHash();

  // ---------------------------------------------------------------- glossary: one shared tooltip (hover, focus, tap; Esc closes)
  const GLOSSARY = {
    laminar: ["Laminar", "An AI model, developed in the Gerstung and Stegle labs at DKFZ, that describes every spot of tissue by the molecules around it."],
    amyloid: ["Amyloid-beta", "A small protein fragment that can clump into deposits. In CAA it collects in the walls of small blood vessels."],
    merfish: ["MERFISH", "A microscope method that finds single RNA molecules of chosen genes exactly where they lie in a slice of tissue."],
    rna: ["RNA molecule", "A working copy of a gene. Which RNAs sit where shows which genes each cell is using."],
    layers: ["Cortex, upper and deep", "The cortex is the brain's outer grey matter, about 3 mm thick and built in layers. Upper squares sit near the surface, deep squares just above the white matter."],
    arrow: ["Arrow (embedding)", "Laminar's description of a spot: a long list of numbers, pictured as an arrow. Arrows pointing the same way mean similar neighbourhoods."],
    perm: ["Permutation test", "Shuffle which donors are called CAA thousands of times to see how big a difference chance alone produces, then compare the real one."],
    p: ["p-value", "How often a difference at least this big turns up by chance when there is no real effect. 0.74 means about three times in four."],
    apoe4: ["APOE4", "A common gene variant that raises the risk of Alzheimer's disease and is the strongest known genetic risk factor for CAA."],
    wm: ["White matter", "The brain's wiring: bundles of nerve fibres that lie under the cortex and connect its regions."],
    panel: ["Gene panel", "The set of genes a method measures. Here 140 genes, chosen mainly to tell cell types apart."],
    niche: ["The ring around a vessel", "Tissue 16 to 64 µm from a vessel cell, about one to four cells out, where a reaction to the vessel would show."],
  };
  const gtip = $("#gtip");
  let gcur = null;
  function gPlace() {
    const r = gcur.getBoundingClientRect(), w = gtip.offsetWidth, h = gtip.offsetHeight;
    const left = clamp(r.left + r.width / 2 - w / 2, 8, innerWidth - w - 8);
    const top = r.bottom + 10 + h < innerHeight - 8 ? r.bottom + 10 : Math.max(64, r.top - h - 10);   // below, so the heading above stays readable
    gtip.style.left = `${left}px`; gtip.style.top = `${top}px`;
  }
  function gShow(el) {
    const d = GLOSSARY[el.dataset.g]; if (!d || !gtip) return;
    if (gcur && gcur !== el) gcur.removeAttribute("aria-describedby");
    gcur = el;
    gtip.innerHTML = `<b>${d[0]}</b>${d[1]}`; gtip.hidden = false;
    el.setAttribute("aria-describedby", "gtip");
    gPlace();
    requestAnimationFrame(() => gtip.classList.add("show"));
  }
  function gHide() {
    if (!gcur) return;
    gcur.removeAttribute("aria-describedby"); gcur = null;
    gtip.classList.remove("show"); gtip.hidden = true;
  }
  for (const el of $$(".gl")) {
    el.setAttribute("role", "button"); el.setAttribute("aria-label", `${el.textContent.trim()}: show definition`);
    el.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") gShow(el); });
    el.addEventListener("pointerleave", e => { if (e.pointerType === "mouse") gHide(); });
    el.addEventListener("focus", () => gShow(el));
    el.addEventListener("blur", gHide);
    el.addEventListener("pointerdown", () => { el._was = gcur === el; });   // a tap focuses (and shows) before it clicks
    el.addEventListener("click", e => { e.preventDefault(); if (e.pointerType && e.pointerType !== "mouse" && el._was) gHide(); else gShow(el); });
    el.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); gcur === el ? gHide() : gShow(el); } });
  }
  addEventListener("keydown", e => { if (e.key === "Escape") gHide(); });
  addEventListener("scroll", () => {
    if (!gcur) return;
    const r = gcur.getBoundingClientRect();
    if (gcur === document.activeElement && r.bottom > 56 && r.top < innerHeight) gPlace(); else gHide();
  }, { passive: true });
  document.addEventListener("pointerdown", e => { if (gcur && !e.target.closest(".gl")) gHide(); });

  // ---------------------------------------------------------------- copy the citation / BibTeX
  for (const b of $$("[data-copy]")) b.addEventListener("click", async () => {
    const src = document.getElementById(b.dataset.copy), ok = $("#cite-ok");
    const text = src.textContent.replace(/\s+\n/g, "\n").trim();
    let done = false;
    try { await navigator.clipboard.writeText(text); done = true; } catch {
      const r = document.createRange(); r.selectNodeContents(src); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
      try { done = document.execCommand("copy"); } catch { /* selection stays so it can be copied by hand */ }
    }
    if (ok) { ok.textContent = done ? "Copied" : "Selected: press Ctrl+C to copy"; clearTimeout(b._t); b._t = setTimeout(() => { ok.textContent = ""; }, 2400); }
  });

  // ---------------------------------------------------------------- the square's place in its donor's slice
  // Drawn as soon as the explorer and the slice outlines are both in (v3.json is fetched once the first square is
  // ready, or earlier when this panel comes near); until then a quiet skeleton in the stage colour. Each square on
  // the map is a button: click, tap or Enter opens it, like picking it from the list.
  const loc = $("#loc-sec"), locCap = $("#loc-cap"), more = $("#sq-more"), locMap = $("#loc-map"), locTip = $("#loc-tip");
  let locFor = null, locW = 0, locTiles = [];
  function drawLocator(force) {
    if (!loc || !window.__where || !window.__where.ready() || !ready()) return;
    const sq = E().state.sq, w = loc.getBoundingClientRect().width;
    if (!force && sq === locFor && w === locW) return;
    const cap = window.__where.draw(loc, sq);
    if (!cap) return;
    locFor = sq; locW = w; locCap.textContent = `${cap} ${matchMedia("(hover: none)").matches ? "Tap" : "Click"} another square to open it.`;
    if (locMap) { locMap.classList.remove("loc-wait"); locButtons(sq); }
  }
  const locLabel = t => `Donor ${t.donor}, ${t.depth} square ${t.n}`;
  function locButtons(sq) {
    const had = document.activeElement && document.activeElement.classList.contains("loc-b") ? document.activeElement.dataset.sq : null;
    for (const b of $$(".loc-b", locMap)) locMap.removeChild(b);
    locTiles = window.__where.tiles(loc, sq);
    for (const t of locTiles) {
      const b = document.createElement("button"), cur = t.name === sq;
      b.type = "button"; b.className = "loc-b"; b.dataset.sq = t.name;
      b.style.left = `${t.cx}px`; b.style.top = `${t.cy}px`; b.style.setProperty("--ds", `${Math.max(6, t.s)}px`);
      b.setAttribute("aria-label", cur ? `${locLabel(t)}, open now` : `Open ${locLabel(t)}`);
      if (cur) b.setAttribute("aria-current", "true");
      t.b = b; locMap.insertBefore(b, locTip);
    }
    if (had) { const t = locTiles.find(x => x.name === had); if (t) t.b.focus({ preventScroll: true }); }
  }
  function locNear(e) {                 // the nearest square whose hit box (40 px or more) holds the pointer; boxes can overlap
    const r = locMap.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    let best = null, bd = Infinity;
    for (const t of locTiles) {
      const dx = Math.abs(x - t.cx), dy = Math.abs(y - t.cy), h = Math.max(20, t.s / 2);
      if (dx <= h && dy <= h && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = t; }
    }
    return best;
  }
  function locShow(t) {
    for (const x of locTiles) x.b.classList.toggle("hot", x === t);
    if (!t) { locTip.hidden = true; return; }
    locTip.textContent = `${t.donor} · ${t.depth} ${t.n}${t.name === locFor ? " · open now" : ""}`;
    locTip.hidden = false;
    const mr = locMap.getBoundingClientRect(), tw = locTip.offsetWidth, th = locTip.offsetHeight, m = 8;
    locTip.style.left = `${Math.min(Math.max(t.cx, m - mr.left + tw / 2), innerWidth - m - mr.left - tw / 2)}px`;
    const above = mr.top + t.cy - t.s / 2 - th - 12 > 64;   // keep clear of the fixed nav
    locTip.style.top = above ? `${t.cy - t.s / 2}px` : `${t.cy + t.s / 2 + th + 20}px`;
  }
  if (locMap) {
    locMap.addEventListener("pointermove", e => { const t = locNear(e); locShow(t); locMap.style.cursor = t && t.name !== locFor ? "pointer" : ""; });
    locMap.addEventListener("pointerleave", () => locShow(locTiles.find(t => t.b === document.activeElement) || null));
    locMap.addEventListener("focusin", e => { const t = locTiles.find(x => x.b === e.target); if (t) locShow(t); });
    locMap.addEventListener("focusout", () => locShow(null));
    locMap.addEventListener("click", e => {
      const t = e.detail === 0 ? locTiles.find(x => x.b === e.target.closest(".loc-b")) : locNear(e);
      if (!t || t.name === locFor) return;
      clearTimeout(stepT); stepTo = null;
      open(t.name);
    });
    if ("ResizeObserver" in window) new ResizeObserver(() => drawLocator()).observe(locMap);
  }
  let locAsked = false;
  const locLoad = () => {
    if (locAsked) return;
    if (!window.__where) { addEventListener("load", locLoad, { once: true }); return; }   // explainers.js not run yet
    locAsked = true; window.__where.load().then(() => drawLocator(true)).catch(err => console.error(err)); };
  if (more && "IntersectionObserver" in window) {
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); locLoad(); } }, { rootMargin: "300px 0px" });
    io.observe(more);
  }
  if (document.body.dataset.ready) locLoad();
  else { const mo = new MutationObserver(() => { if (document.body.dataset.ready) { mo.disconnect(); locLoad(); } }); mo.observe(document.body, { attributes: true, attributeFilter: ["data-ready"] }); }

  // ---------------------------------------------------------------- phones: one row under the picture
  const ssel = $("#scale-sel"), optsBtn = $("#opts-btn"), sheet = $("#view-sheet"), sheetBg = $("#sheet-bg"), frame = $(".ex-frame");
  if (ssel) ssel.addEventListener("change", () => { const b = document.querySelector(`#scales [data-scale="${ssel.value}"]`); if (b) b.click(); });
  function sheetOpen(o) {
    if (!sheet || o === !sheet.hidden) return;
    optsBtn.setAttribute("aria-expanded", String(o)); document.body.classList.toggle("sheet-open", o);
    if (o) {
      sheet.hidden = sheetBg.hidden = false; syncSheet();
      requestAnimationFrame(() => { sheet.classList.add("show"); sheetBg.classList.add("show"); });
      $(".sheet-row", sheet).focus({ preventScroll: true });
    } else {
      sheet.classList.remove("show"); sheetBg.classList.remove("show");
      const end = () => { sheet.hidden = sheetBg.hidden = true; };
      if (RM) end(); else setTimeout(end, 260);
      optsBtn.focus({ preventScroll: true });
    }
  }
  function fullScreen(o) {
    if (!frame || o === frame.classList.contains("full")) return;
    frame.classList.toggle("full", o); document.body.classList.toggle("fs-open", o);
    window.dispatchEvent(new Event("resize"));
    if (E() && E().activate) E().activate(o);         // in full screen one finger moves the tissue at once
    if (o) $("#fs-close").focus({ preventScroll: true, focusVisible: false }); else if (stage) stage.focus({ preventScroll: true });
  }
  function syncSheet() {
    if (!sheet) return;
    const q = $("#query"), v = $("#vessels");
    for (const r of $$("[data-proxy]", sheet)) {
      const src = document.getElementById(r.dataset.proxy); if (!src) continue;
      r.disabled = src.disabled;
      if (r.hasAttribute("aria-pressed")) r.setAttribute("aria-pressed", src.getAttribute("aria-pressed"));
      if (r.hasAttribute("aria-checked")) r.setAttribute("aria-checked", src.getAttribute("aria-checked"));
      const st = $(".st", r); if (st) st.textContent = (r.getAttribute("aria-pressed") || r.getAttribute("aria-checked")) === "true" ? "On" : "Off";
    }
    const fr = $('[data-act="full"]', sheet), on = frame && frame.classList.contains("full");
    if (fr) { fr.setAttribute("aria-pressed", String(on)); $(".st", fr).textContent = on ? "On" : "Off"; }
    if (optsBtn) optsBtn.classList.toggle("on", !!q && q.getAttribute("aria-pressed") === "true");
    if (ssel && ready()) { const sc = E().state.scale; if (ssel.value !== sc) ssel.value = sc; }
  }
  if (sheet) {
    optsBtn.addEventListener("click", () => sheetOpen(sheet.hidden));
    sheetBg.addEventListener("click", () => sheetOpen(false));
    $("#sheet-done").addEventListener("click", () => sheetOpen(false));
    sheet.addEventListener("click", e => {
      const r = e.target.closest("[data-proxy], [data-act]"); if (!r) return;
      if (r.dataset.act === "full") { sheetOpen(false); fullScreen(true); return; }
      const src = document.getElementById(r.dataset.proxy); if (src) src.click();
      syncSheet();
      if (r.dataset.proxy === "query") sheetOpen(false);           // show the Find similar panel straight away
    });
    sheet.addEventListener("keydown", e => {                          // keep Tab inside the open sheet
      if (e.key !== "Tab") return;
      const f = $$("button:not(:disabled)", sheet), a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    });
    matchMedia("(min-width: 641px)").addEventListener("change", m => { if (m.matches) sheetOpen(false); });
  }
  const fsc = $("#fs-close"); if (fsc) fsc.addEventListener("click", () => fullScreen(false));
  addEventListener("keydown", e => { if (e.key !== "Escape") return; if (lib && lib.classList.contains("open")) libOpen(false); else if (sheet && !sheet.hidden) sheetOpen(false); else if (frame && frame.classList.contains("full")) fullScreen(false); });

  // ---------------------------------------------------------------- the readout strip inside the viewer
  // The strip sits on the stage's bottom edge; the scale bar and zoom sit just above it (--stb). On wide screens the
  // cell-type legend joins the strip so the picture explains itself without scrolling.
  (function stageBar() {
    const bar = $("#st-bar"), fr = $(".ex-frame"), lg = $("#legend"), under = lg && lg.parentElement, mark = lg && document.createComment("legend");
    if (!bar || !fr) return;
    new ResizeObserver(() => fr.style.setProperty("--stb", bar.offsetHeight + "px")).observe(bar);
    if (!lg) return;
    under.insertBefore(mark, lg);
    const wideMq = matchMedia("(min-width: 1280px) and (hover: hover)");
    const place = () => { if (wideMq.matches) { if (lg.parentElement !== bar) bar.prepend(lg); } else if (lg.parentElement === bar) mark.after(lg); };
    place(); wideMq.addEventListener("change", place);
  })();

  // ---------------------------------------------------------------- one cheap loop: annotations + current square
  let n = 0;
  function tick() {
    if (ready()) {
      if (stage) annotate();
      const sq = E().state.sq;
      if (sq && sq !== lastSq && tiles.length) { lastSq = sq; syncMatrix(sq); drawLocator(); }
      if ((n++ & 7) === 0) { syncSheet(); if (locFor !== sq) drawLocator(); }   // catches any load-order race
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
})();
