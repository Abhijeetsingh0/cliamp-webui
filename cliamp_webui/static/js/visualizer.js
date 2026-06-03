/* cliamp visualizer — all 28 canvas render modes.
 * Exposes a global `Visualizer` object so app.js can drive it.
 * Kept dependency-free and self-contained for easy extension: to add a mode,
 * append it to Visualizer.MODES and add a `case` in draw().
 */
(function (global) {
  "use strict";

  const MODES = [
    "bars", "barsdot", "rain", "barsoutline", "bricks", "columns", "classicpeak",
    "wave", "scatter", "flame", "retro", "pulse", "matrix", "binary", "sakura",
    "firework", "bubbles", "logo", "terrain", "scope", "heartbeat", "butterfly",
    "ascii", "firefly", "mosaic", "sand", "geyser", "classicled",
  ];

  function cssVar(name, fallback) {
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  }
  const ac = () => cssVar("--accent", "#00ff88");
  const ac2 = () => cssVar("--accent2", "#ff6ec7");

  function draw(canvas, bands, mode) {
    const ctx = canvas.getContext("2d");
    const W = canvas.width, H = canvas.height;
    ctx.fillStyle = "#060610";
    ctx.fillRect(0, 0, W, H);
    const b = bands.map((v) => Math.min(1, Math.max(0, v || 0)));
    const n = b.length || 1;
    const A = ac(), A2 = ac2();

    function bars(opts = {}) {
      const gap = Math.max(2, Math.floor(W * 0.007));
      const bw = (W - gap * (n - 1)) / n;
      for (let i = 0; i < n; i++) {
        const x = i * (bw + gap);
        const bh = Math.max(2, b[i] * H * 0.91);
        const hue = 140 - (i / n) * 110;
        if (opts.outline) {
          ctx.strokeStyle = `hsl(${hue},100%,60%)`;
          ctx.lineWidth = 2;
          ctx.strokeRect(x, H - bh, bw, bh);
        } else if (opts.bricks) {
          const brkH = Math.max(4, Math.floor(H * 0.042)), brkG = 2;
          for (let j = 0; j * (brkH + brkG) < bh; j++) {
            ctx.fillStyle = `hsl(${hue + j * 2},90%,${44 + j * 1.5}%)`;
            ctx.fillRect(x + 1, H - (j + 1) * (brkH + brkG), bw - 2, brkH);
          }
        } else {
          const g = ctx.createLinearGradient(0, H - bh, 0, H);
          g.addColorStop(0, `hsl(${hue},100%,${opts.led ? 52 : 63}%)`);
          g.addColorStop(1, `hsl(${hue},70%,${opts.led ? 23 : 28}%)`);
          ctx.fillStyle = g;
          if (opts.dot) {
            ctx.fillRect(x, H - bh, bw, bh);
            ctx.fillStyle = "#ffffff1a";
            for (let dy = 0; dy < bh; dy += 5)
              for (let dx = 0; dx < bw; dx += 5)
                if ((dx + dy) % 10 === 0) ctx.fillRect(x + dx, H - bh + dy, 2, 2);
          } else if (opts.col) {
            ctx.fillRect(x + bw * 0.12, H - bh, bw * 0.76, bh);
          } else {
            ctx.fillRect(x, H - bh, bw, bh);
            if (opts.peak) {
              ctx.fillStyle = "#ffffffbb";
              ctx.fillRect(x, H - bh - 3, bw, 2);
            }
          }
        }
      }
    }

    switch (mode) {
      case "bars": bars(); break;
      case "barsoutline": bars({ outline: true }); break;
      case "bricks": bars({ bricks: true }); break;
      case "barsdot": bars({ dot: true }); break;
      case "columns": bars({ col: true }); break;
      case "classicpeak": bars({ peak: true }); break;
      case "classicled": bars({ led: true, peak: true }); break;
      case "ascii": bars(); break;

      case "wave":
      case "scope": {
        const pts = [];
        for (let i = 0; i < n; i++) {
          const x = (i / (n - 1)) * W;
          const y = H / 2 - b[i] * (H * 0.41) * Math.sin((Math.PI * (i + 0.5)) / n);
          pts.push([x, y]);
        }
        const g = ctx.createLinearGradient(0, 0, W, 0);
        g.addColorStop(0, A); g.addColorStop(1, A2);
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        pts.forEach(([x, y]) => ctx.lineTo(x, y));
        ctx.strokeStyle = g; ctx.lineWidth = 2;
        ctx.shadowColor = A; ctx.shadowBlur = 8; ctx.stroke(); ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], H - pts[0][1] + H * 0.5);
        pts.forEach(([x, y]) => ctx.lineTo(x, H - y + H * 0.5));
        ctx.globalAlpha = 0.28; ctx.stroke(); ctx.globalAlpha = 1;
        break;
      }
      case "scatter":
      case "rain": {
        for (let i = 0; i < n; i++) {
          const cx = ((i + 0.5) / n) * W;
          const cnt = Math.floor(b[i] * 50) + 1;
          const hue = 140 - (i / n) * 110;
          ctx.fillStyle = `hsla(${hue},100%,65%,${0.28 + b[i] * 0.62})`;
          for (let j = 0; j < cnt; j++) {
            const px = cx + (Math.random() - 0.5) * (W / n) * 0.88;
            const py = mode === "rain" ? Math.random() * H : H - b[i] * H * Math.random();
            ctx.fillRect(px, py, 2, mode === "rain" ? 5 : 2);
          }
        }
        break;
      }
      case "flame":
      case "geyser": {
        for (let x = 0; x < W; x++) {
          const bi = Math.min(n - 1, Math.floor((x / W) * n));
          const lev = b[bi], nh = Math.floor(lev * H * 0.87);
          for (let y = H; y > H - nh; y--) {
            const fr = (H - y) / Math.max(1, nh);
            const hue = mode === "geyser" ? 190 + fr * 50 : 14 + fr * 18;
            ctx.fillStyle = `hsla(${hue},100%,${33 + fr * 30}%,${(1 - fr) * 0.68})`;
            ctx.fillRect(x, y, 1, 1);
          }
        }
        break;
      }
      case "pulse": {
        const cx = W / 2, cy = H / 2;
        const avg = b.reduce((a, v) => a + v, 0) / n;
        const mr = Math.min(W, H) * 0.41;
        for (let r = 4; r >= 0; r--) {
          ctx.beginPath();
          ctx.arc(cx, cy, mr * (avg * 0.54 + 0.12) * (1 - r * 0.17), 0, Math.PI * 2);
          ctx.strokeStyle = `hsla(${140 - r * 20},100%,60%,${0.1 + avg * 0.33})`;
          ctx.lineWidth = 2 + r;
          ctx.shadowColor = A; ctx.shadowBlur = 9; ctx.stroke(); ctx.shadowBlur = 0;
        }
        for (let i = 0; i < n; i++) {
          const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
          const r2 = mr * b[i] * 0.87;
          ctx.beginPath(); ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(angle) * r2, cy + Math.sin(angle) * r2);
          ctx.strokeStyle = `hsl(${140 - i * 14},100%,64%)`;
          ctx.lineWidth = 1.5; ctx.stroke();
        }
        break;
      }
      case "butterfly": {
        const cx = W / 2, cy = H / 2;
        for (let i = 0; i < n; i++) {
          const angle = (i / (n - 1)) * Math.PI;
          const r = b[i] * Math.min(W, H) * 0.42;
          const hue = 140 - i * 14;
          ctx.beginPath(); ctx.moveTo(cx, cy);
          ctx.lineTo(cx + Math.cos(angle) * r, cy - Math.sin(angle) * r);
          ctx.lineTo(cx - Math.cos(angle) * r, cy - Math.sin(angle) * r);
          ctx.closePath();
          ctx.strokeStyle = `hsl(${hue},100%,64%)`; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.fillStyle = `hsla(${hue},100%,64%,0.05)`; ctx.fill();
        }
        break;
      }
      case "heartbeat": {
        const avg = b.reduce((a, v) => a + v, 0) / n;
        ctx.beginPath();
        for (let x = 0; x < W; x++) {
          const t = x / W;
          let y = H / 2 - Math.exp(-Math.pow((t - 0.5) * 9, 2)) * H * 0.41 * avg;
          for (let i = 0; i < n; i++) y -= Math.sin(Math.PI * t * (i + 1) * 2) * b[i] * (H * 0.053);
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.strokeStyle = A; ctx.lineWidth = 2;
        ctx.shadowColor = A; ctx.shadowBlur = 9; ctx.stroke(); ctx.shadowBlur = 0;
        break;
      }
      case "matrix":
      case "binary": {
        const chars = mode === "binary" ? "01" : "アイウエオカキクケコ01";
        for (let i = 0; i < n; i++) {
          const cnt = Math.floor(b[i] * 8) + 1;
          for (let j = 0; j < cnt; j++) {
            const gx = Math.floor(Math.random() * (W / 10)) * 10;
            const gy = (Math.floor(Math.random() * (H / 14)) + 1) * 14;
            const al = 0.22 + b[i] * 0.75;
            ctx.fillStyle = mode === "binary" ? `rgba(0,255,88,${al})` : `rgba(0,220,68,${al})`;
            ctx.font = "12px monospace";
            ctx.fillText(chars[Math.floor(Math.random() * chars.length)], gx, gy);
          }
        }
        break;
      }
      case "retro":
      case "terrain": {
        ctx.strokeStyle = "#ff006620"; ctx.lineWidth = 1;
        for (let r = 0; r <= 8; r++) {
          const t = r / 8, y = W * 0.45 * 0.55 + (H - W * 0.45 * 0.55) * t;
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
        }
        for (let c = 0; c <= 16; c++) {
          ctx.beginPath(); ctx.moveTo(W / 2, H * 0.45); ctx.lineTo((W * c) / 16, H); ctx.stroke();
        }
        ctx.beginPath();
        for (let x = 0; x < W; x++) {
          const t = x / W;
          let y = H * 0.6;
          for (let i = 0; i < n; i++) y -= Math.sin(Math.PI * t * (i + 1)) * b[i] * (H * 0.1);
          x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        const g3 = ctx.createLinearGradient(0, 0, W, 0);
        g3.addColorStop(0, A); g3.addColorStop(1, A2);
        ctx.strokeStyle = g3; ctx.lineWidth = 2.5;
        ctx.shadowColor = A; ctx.shadowBlur = 9; ctx.stroke(); ctx.shadowBlur = 0;
        break;
      }
      case "sakura":
      case "firework":
      case "bubbles":
      case "firefly":
      case "mosaic":
      case "sand": {
        for (let i = 0; i < n; i++) {
          const cnt = Math.floor(b[i] * 14) + 1;
          const hue = mode === "firework" ? Math.random() * 360 : 140 - i * 14;
          for (let j = 0; j < cnt; j++) {
            const px = Math.random() * W;
            const py = mode === "sakura" || mode === "sand" ? Math.random() * H : (1 - Math.random() * b[i]) * H;
            const sz = mode === "bubbles" ? 6 + b[i] * 12 : mode === "mosaic" ? 12 + b[i] * 8 : 3 + b[i] * 4;
            if (mode === "bubbles") {
              ctx.beginPath(); ctx.arc(px, py, sz / 2, 0, Math.PI * 2);
              ctx.strokeStyle = `hsla(${hue},100%,65%,${0.38 + b[i] * 0.5})`;
              ctx.lineWidth = 1.5; ctx.stroke();
            } else if (mode === "mosaic") {
              const mx = Math.floor(px / sz) * sz, my = Math.floor(py / sz) * sz;
              ctx.fillStyle = `hsla(${hue},90%,55%,${0.38 + b[i] * 0.5})`;
              ctx.fillRect(mx, my, sz - 1, sz - 1);
            } else {
              ctx.fillStyle = `hsla(${hue},100%,65%,${0.32 + b[i] * 0.55})`;
              ctx.fillRect(px, py, 2, mode === "sand" ? 3 : sz);
            }
          }
        }
        break;
      }
      case "logo": {
        const avg = b.reduce((a, v) => a + v, 0) / n;
        ctx.font = `bold ${Math.floor(H * 0.26)}px 'Courier New',monospace`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const gl = ctx.createLinearGradient(0, H * 0.3, 0, H * 0.7);
        gl.addColorStop(0, A); gl.addColorStop(1, A2);
        ctx.fillStyle = gl; ctx.shadowColor = A; ctx.shadowBlur = 16 + avg * 26;
        ctx.fillText("CLIAMP", W / 2, H / 2);
        ctx.shadowBlur = 0; ctx.textAlign = "left";
        break;
      }
      case "none": break;
      default: bars(); break;
    }
  }

  global.Visualizer = { MODES, draw };
})(window);
