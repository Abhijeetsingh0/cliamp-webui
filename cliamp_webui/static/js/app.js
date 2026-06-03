/* cliamp Web UI — application logic.
 * All DOM wiring lives here; rendering of the visualizer is delegated to
 * visualizer.js. No inline event handlers are used (cleaner + CSP-friendly).
 */
(function () {
  "use strict";

  // ---- Tunables -------------------------------------------------------------
  const STATUS_INTERVAL_MS = 2000; // how often to poll transport status
  const BANDS_INTERVAL_MS = 50;    // how often to poll spectrum bands (~20fps)

  // ---- Shared state ---------------------------------------------------------
  const st = {
    bands: new Array(10).fill(0),
    visMode: "bars",
    playing: false, paused: false,
    pos: 0, dur: 0, vol: 0, speed: 1,
    shuffle: false, repeat: "off", mono: false,
    title: "", artist: "",
  };
  let fsOpen = false, fsId = null, rvTimer = null;

  // ---- Tiny helpers ---------------------------------------------------------
  const $ = (id) => document.getElementById(id);
  const fmt = (s) => {
    const m = Math.floor(s / 60), ss = Math.floor(s % 60);
    return m + ":" + (ss < 10 ? "0" : "") + ss;
  };
  const esc = (s) => { const d = document.createElement("div"); d.textContent = s == null ? "" : s; return d.innerHTML; };

  async function get(p) {
    try { return await (await fetch(p)).json(); }
    catch (e) { return { ok: false, error: String(e) }; }
  }
  async function post(p, b) {
    try {
      return await (await fetch(p, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(b || {}),
      })).json();
    } catch (e) { return { ok: false, error: String(e) }; }
  }
  async function del(p) {
    try { return await (await fetch(p, { method: "DELETE" })).json(); }
    catch (e) { return { ok: false, error: String(e) }; }
  }

  // ---- Palettes -------------------------------------------------------------
  const PAL = [
    { n: "Neon", a: "#00ff88", a2: "#ff6ec7", bg: "#0a0a0f", p: "#12121a" },
    { n: "Synth", a: "#ff6ec7", a2: "#00cfff", bg: "#0d0015", p: "#18001f" },
    { n: "Amber", a: "#ffb300", a2: "#ff5500", bg: "#0c0800", p: "#1a1200" },
    { n: "Ice", a: "#00cfff", a2: "#7c4dff", bg: "#00080f", p: "#001018" },
    { n: "Dracula", a: "#bd93f9", a2: "#ff79c6", bg: "#282a36", p: "#1e2029" },
    { n: "Ember", a: "#ff5500", a2: "#ffcc00", bg: "#0f0600", p: "#1a0b00" },
    { n: "Matrix", a: "#00ff00", a2: "#33ff33", bg: "#000500", p: "#001000" },
    { n: "Rose", a: "#ff9eb5", a2: "#c9a227", bg: "#110810", p: "#1a1018" },
    { n: "Teal", a: "#00ffd5", a2: "#ff4081", bg: "#00080a", p: "#001214" },
    { n: "CGA", a: "#ff55ff", a2: "#55ffff", bg: "#000055", p: "#000088" },
  ];
  function hexToRgba(hex, alpha) {
    const h = hex.replace("#", "");
    const r = parseInt(h.substring(0, 2), 16);
    const g = parseInt(h.substring(2, 4), 16);
    const b = parseInt(h.substring(4, 6), 16);
    return `rgba(${r},${g},${b},${alpha})`;
  }
  function applyPalette(t) {
    const r = document.documentElement.style;
    r.setProperty("--accent", t.a);
    r.setProperty("--accent2", t.a2);
    r.setProperty("--bg", t.bg);
    r.setProperty("--panel", t.p);
    r.setProperty("--accent-soft", hexToRgba(t.a, 0.27));
    r.setProperty("--accent-faint", hexToRgba(t.a, 0.13));
  }
  function buildPalette() {
    const c = $("pal");
    PAL.forEach((t) => {
      const b = document.createElement("button");
      b.className = "sm"; b.textContent = t.n;
      b.style.borderColor = t.a; b.style.color = t.a;
      b.addEventListener("click", () => applyPalette(t));
      c.appendChild(b);
    });
  }

  // ---- Visualizer dropdown --------------------------------------------------
  function buildVisSelect() {
    const sel = $("vis-sel");
    const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
    [...Visualizer.MODES, "none"].forEach((m) => {
      const o = document.createElement("option");
      o.value = m; o.textContent = cap(m);
      sel.appendChild(o);
    });
  }

  // ---- EQ band sliders ------------------------------------------------------
  function buildEqBands() {
    const labels = ["32Hz", "64Hz", "125Hz", "250Hz", "500Hz", "1kHz", "2kHz", "4kHz", "8kHz", "16kHz"];
    const g = $("eq-grid");
    labels.forEach((l, i) => {
      const d = document.createElement("div");
      d.className = "eq-b";
      d.innerHTML = `<label>${l}</label>` +
        `<input type="range" min="-12" max="12" step="0.5" value="0" id="eq${i}">` +
        `<span id="eqv${i}">0</span>`;
      g.appendChild(d);
      d.querySelector("input").addEventListener("input", (e) => setBand(i, e.target.value));
    });
  }
  async function setBand(i, v) {
    $("eqv" + i).textContent = (+v > 0 ? "+" : "") + parseFloat(v).toFixed(1);
    await post("/api/eq", { band: i, db: +v });
  }

  // ---- Transport ------------------------------------------------------------
  async function ipc(name) {
    if (name === "shuffle") await post("/api/shuffle", { mode: "toggle" });
    else if (name === "repeat") await post("/api/repeat", { mode: "cycle" });
    else if (name === "mono") await post("/api/mono", {});
    else await post("/api/" + name, {});
    refresh();
  }
  async function setVol(v) { $("vol-v").textContent = (+v).toFixed(1) + " dB"; await post("/api/volume", { value: +v }); }
  async function setSpd(v) { $("spd-v").textContent = (+v).toFixed(2) + "×"; await post("/api/speed", { value: +v }); }

  // ---- Visualizer control ---------------------------------------------------
  async function setVis(name) { $("vis-label").textContent = name; st.visMode = name; await post("/api/vis", { name }); }
  async function cycleVis() {
    const r = await post("/api/vis", { name: "next" });
    if (r.visualizer) {
      const v = r.visualizer.toLowerCase().replace(/\s+/g, "");
      st.visMode = v; $("vis-sel").value = v; $("vis-label").textContent = r.visualizer;
    }
  }
  function randVis() {
    const name = Visualizer.MODES[Math.floor(Math.random() * Visualizer.MODES.length)];
    $("vis-sel").value = name; setVis(name);
  }
  function startRV() {
    if (rvTimer) { clearInterval(rvTimer); rvTimer = null; }
    const s = +$("rv-int").value;
    if (s > 0) rvTimer = setInterval(randVis, s * 1000);
  }

  // ---- Tabs -----------------------------------------------------------------
  function setupTabs() {
    document.querySelectorAll(".tab").forEach((tab) => {
      tab.addEventListener("click", () => {
        const name = tab.dataset.tab;
        document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t === tab));
        document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("on", p.id === "pane-" + name));
      });
    });
  }

  // ---- Status refresh -------------------------------------------------------
  async function refresh() {
    const d = await get("/api/status");
    if (!d || !d.ok) return;
    st.playing = d.state === "playing"; st.paused = d.state === "paused";
    st.pos = d.position || 0; st.dur = d.duration || 0;
    st.vol = d.volume || 0; st.speed = d.speed || 1;
    st.repeat = d.repeat || "off";
    st.title = (d.track && d.track.title) || "No track";
    st.artist = (d.track && d.track.artist) || "";
    if (d.shuffle != null) st.shuffle = d.shuffle;

    const dot = $("dot");
    dot.className = "dot" + (st.playing ? " playing" : st.paused ? " paused" : "");
    $("state-lbl").textContent = d.state || "stopped";
    $("track-title").textContent = st.title;
    $("track-artist").textContent = st.artist;
    $("btn-play").textContent = st.playing ? "⏸ Pause" : "▶ Play";
    $("btn-shuf").className = st.shuffle ? "active" : "";
    $("btn-rep").textContent = "↺ " + st.repeat;
    $("btn-rep").className = st.repeat !== "off" ? "active" : "";
    if (d.mono != null) $("btn-mono").className = d.mono ? "active" : "";
    if (d.eq_preset) $("eq-badge").textContent = "EQ: " + d.eq_preset;

    if (st.dur > 0) $("prog-fill").style.width = (st.pos / st.dur * 100) + "%";
    $("t-pos").textContent = fmt(st.pos);
    $("t-dur").textContent = fmt(st.dur);

    const vs = $("vol-sl");
    if (document.activeElement !== vs) { vs.value = st.vol; $("vol-v").textContent = st.vol.toFixed(1) + " dB"; }
    const sp = $("spd-sl");
    if (document.activeElement !== sp) { sp.value = st.speed; $("spd-v").textContent = st.speed.toFixed(2) + "×"; }

    if (d.visualizer) {
      const v = d.visualizer.toLowerCase().replace(/\s+/g, "");
      st.visMode = v; $("vis-sel").value = v; $("vis-label").textContent = d.visualizer;
    }
    if (fsOpen) $("fs-info").textContent = st.title + (st.artist ? " — " + st.artist : "");
  }

  async function pollBands() {
    const d = await get("/api/bands");
    if (d && d.ok && d.bands) {
      st.bands = d.bands;
      if (d.visualizer) {
        const v = d.visualizer.toLowerCase().replace(/\s+/g, "");
        st.visMode = v; $("vis-label").textContent = d.visualizer;
      }
    }
  }

  // ---- Search + queue -------------------------------------------------------
  async function spSearch() {
    const q = $("sp-q").value.trim(); if (!q) return;
    $("sp-status").textContent = "Searching…";
    $("search-results").innerHTML = "";
    const r = await get("/api/search?q=" + encodeURIComponent(q) + "&source=spotify");
    if (!r.ok) { $("sp-status").textContent = "Error: " + r.error; return; }
    $("sp-status").textContent = r.tracks.length + " results";
    renderResults(r.tracks, "search-results");
  }
  async function spQueueURI() {
    const u = $("sp-uri").value.trim(); if (!u) return;
    const r = await post("/api/queue", { path: u, label: u, source: "spotify" });
    $("sp-uri").value = "";
    $("sp-status").textContent = r.ok ? "Queued!" : "Error: " + r.error;
  }
  async function locSearch() {
    const q = $("loc-q").value.trim(); if (!q) return;
    $("loc-results").innerHTML = '<span class="muted">Searching…</span>';
    const r = await get("/api/search?q=" + encodeURIComponent(q) + "&source=local");
    if (!r.ok) { $("loc-results").innerHTML = '<span style="color:#f44">' + esc(r.error) + "</span>"; return; }
    renderResults(r.tracks, "loc-results");
  }
  async function queuePath() {
    const p = $("file-path").value.trim();
    if (p) { await post("/api/queue", { path: p, label: p.split("/").pop(), source: "local" }); $("file-path").value = ""; }
  }
  async function loadPL() { const n = $("pl-name").value.trim(); if (n) await post("/api/load", { playlist: n }); }

  function renderResults(tracks, containerId) {
    const c = $(containerId);
    if (!tracks.length) { c.innerHTML = '<span class="muted">No results</span>'; return; }
    c.innerHTML = "";
    tracks.forEach((t) => {
      const ms = t.duration_ms || 0;
      const dur = ms ? Math.floor(ms / 60000) + ":" + ("" + (Math.floor(ms / 1000) % 60)).padStart(2, "0") : "";
      const d = document.createElement("div");
      d.className = "sr-item";
      d.innerHTML =
        (t.image ? `<img class="sr-thumb" src="${esc(t.image)}" loading="lazy">` : `<div class="sr-thumb"></div>`) +
        `<div class="sr-info"><div class="sr-title">${esc(t.title)}</div>` +
        `<div class="sr-sub">${esc(t.artist || "")}${t.album ? " · " + esc(t.album) : ""}${dur ? " · " + dur : ""}</div></div>`;
      const btn = document.createElement("button");
      btn.className = "sm sr-btn"; btn.textContent = "+ Queue";
      btn.addEventListener("click", () => queueTrack(t));
      d.appendChild(btn);
      c.appendChild(d);
    });
  }
  async function queueTrack(t) {
    const path = t.uri || t.path || "";
    const label = (t.title || "") + (t.artist ? " — " + t.artist : "");
    if (!path) return;
    await post("/api/queue", { path, label, source: t.source || "spotify" });
  }

  // ---- Queue manager --------------------------------------------------------
  async function loadQueue() { renderQueue((await get("/api/queue")).items || []); }
  async function clearQueue() { renderQueue((await post("/api/queue/clear", {})).items || []); }
  async function removeQItem(id) { renderQueue((await del("/api/queue/" + id)).items || []); }
  function renderQueue(items) {
    const c = $("queue-list");
    if (!items.length) { c.innerHTML = '<span class="muted">Queue is empty</span>'; return; }
    c.innerHTML = "";
    items.forEach((it) => {
      const d = document.createElement("div");
      d.className = "q-item";
      d.innerHTML =
        `<span class="q-src">${esc(it.source || "")}</span>` +
        `<span class="q-label" title="${esc(it.path)}">${esc(it.label || it.path)}</span>`;
      const btn = document.createElement("button");
      btn.className = "sm danger"; btn.textContent = "✕";
      btn.addEventListener("click", () => removeQItem(it.id));
      d.appendChild(btn);
      c.appendChild(d);
    });
  }

  // ---- Radio / Remote -------------------------------------------------------
  async function queueRadio() {
    const u = $("radio-url").value.trim();
    if (u) { await post("/api/queue", { path: u, label: u, source: "radio" }); $("radio-url").value = ""; }
  }
  function playR(u) { $("radio-url").value = u; queueRadio(); }
  async function queueRemote() {
    const u = $("rem-url").value.trim();
    if (u) { await post("/api/queue", { path: u, label: u, source: "remote" }); $("rem-url").value = ""; }
  }
  async function queueProv() {
    const prov = $("prov-sel").value;
    const q = $("prov-q").value.trim();
    if (q) await post("/api/queue", { path: prov + "://search/" + encodeURIComponent(q), label: prov + ": " + q, source: prov });
  }

  // ---- EQ / Device / Theme --------------------------------------------------
  async function applyEQ() {
    const p = $("eq-pre").value;
    const r = await post("/api/eq", { preset: p });
    if (r.eq_preset) $("eq-badge").textContent = "EQ: " + r.eq_preset;
  }
  async function switchDev() {
    const n = $("dev-name").value.trim();
    const r = await post("/api/device", { name: n || "list" });
    $("dev-out").textContent = r.output || r.device || r.error || "OK";
  }
  async function listDevs() {
    const r = await post("/api/device", { name: "list" });
    $("dev-out").textContent = r.output || r.device || r.error || "(none)";
  }
  async function applyTUITheme() { const n = $("tui-theme").value.trim(); if (n) await post("/api/theme", { name: n }); }

  // ---- Canvas animation -----------------------------------------------------
  function prep(canvas) {
    const dpr = window.devicePixelRatio || 1;
    const r = canvas.getBoundingClientRect();
    const nw = Math.round(r.width * dpr), nh = Math.round(r.height * dpr);
    if (canvas.width !== nw || canvas.height !== nh) { canvas.width = nw; canvas.height = nh; }
    return dpr;
  }
  function tick() {
    const c = $("vis-canvas");
    const dpr = prep(c);
    const ctx = c.getContext("2d");
    ctx.save(); ctx.scale(dpr, dpr);
    Visualizer.draw(c, st.bands, st.visMode);
    ctx.restore();
    requestAnimationFrame(tick);
  }
  function fsTick() {
    const c = $("fs-canvas");
    const dpr = window.devicePixelRatio || 1;
    c.width = window.innerWidth * dpr; c.height = window.innerHeight * dpr;
    const ctx = c.getContext("2d");
    ctx.save(); ctx.scale(dpr, dpr);
    Visualizer.draw(c, st.bands, st.visMode);
    ctx.restore();
    if (fsOpen) fsId = requestAnimationFrame(fsTick);
  }

  // ---- Fullscreen -----------------------------------------------------------
  function openFS() {
    fsOpen = true;
    $("fs-ov").classList.add("open");
    $("fs-info").textContent = st.title + (st.artist ? " — " + st.artist : "");
    fsTick();
    const el = $("fs-ov");
    if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
  }
  function closeFS() {
    fsOpen = false;
    $("fs-ov").classList.remove("open");
    if (document.fullscreenElement) document.exitFullscreen();
    if (fsId) { cancelAnimationFrame(fsId); fsId = null; }
  }

  // ---- Wiring ---------------------------------------------------------------
  function wire() {
    document.querySelectorAll("[data-cmd]").forEach((b) => b.addEventListener("click", () => ipc(b.dataset.cmd)));
    $("vol-sl").addEventListener("input", (e) => setVol(e.target.value));
    $("spd-sl").addEventListener("input", (e) => setSpd(e.target.value));
    $("vis-sel").addEventListener("change", (e) => setVis(e.target.value));
    $("vis-cycle").addEventListener("click", cycleVis);
    $("vis-now").addEventListener("click", randVis);
    $("rv-int").addEventListener("change", startRV);
    $("vis-fs").addEventListener("click", openFS);
    $("fs-exit").addEventListener("click", closeFS);

    $("prog-bar").addEventListener("click", async (e) => {
      const f = e.offsetX / e.currentTarget.offsetWidth;
      await post("/api/seek", { value: f * st.dur - st.pos });
    });

    $("sp-search").addEventListener("click", spSearch);
    $("sp-q").addEventListener("keydown", (e) => { if (e.key === "Enter") spSearch(); });
    $("sp-queue-uri").addEventListener("click", spQueueURI);
    $("loc-search").addEventListener("click", locSearch);
    $("loc-q").addEventListener("keydown", (e) => { if (e.key === "Enter") locSearch(); });
    $("pl-load").addEventListener("click", loadPL);
    $("file-queue").addEventListener("click", queuePath);

    $("q-refresh").addEventListener("click", loadQueue);
    $("q-clear").addEventListener("click", clearQueue);

    $("radio-play").addEventListener("click", queueRadio);
    document.querySelectorAll("#radio-presets [data-url]").forEach((b) => b.addEventListener("click", () => playR(b.dataset.url)));
    $("rem-queue").addEventListener("click", queueRemote);
    $("prov-queue").addEventListener("click", queueProv);

    $("eq-apply").addEventListener("click", applyEQ);
    $("dev-switch").addEventListener("click", switchDev);
    $("dev-list").addEventListener("click", listDevs);
    $("tui-apply").addEventListener("click", applyTUITheme);

    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && fsOpen) closeFS(); });
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && fsOpen) closeFS(); });
  }

  // ---- Boot -----------------------------------------------------------------
  function boot() {
    buildPalette();
    buildVisSelect();
    buildEqBands();
    setupTabs();
    wire();
    tick();
    refresh();
    setInterval(refresh, STATUS_INTERVAL_MS);
    setInterval(pollBands, BANDS_INTERVAL_MS);
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
