'use strict';
// Wetter-Effekte hinter der Oberfläche. Bewusst sparsam: höchstens 30 Bilder pro Sekunde, wenige Teilchen,
// Pause bei verstecktem Fenster, ein einziges Zeichnen pro Bild (gesammelte Pfade).
const WeatherFx = (() => {
  // Wetter-Code (WMO) -> Art des Effekts
  function kind(code, isDay) {
    const c = Number(code);
    const day = isDay !== false;
    if (c === 0 || c === 1) return { type: 'clear', intensity: 1, day };
    if (c === 2 || c === 3) return { type: 'cloud', intensity: c === 3 ? 2 : 1, day };
    if (c === 45 || c === 48) return { type: 'fog', intensity: 1, day };
    const rain = { 51: 1, 53: 2, 55: 3, 56: 2, 57: 3, 61: 1, 63: 2, 65: 3, 66: 2, 67: 3, 80: 1, 81: 2, 82: 3 };
    if (rain[c]) return { type: 'rain', intensity: rain[c], day };
    const snow = { 71: 1, 73: 2, 75: 3, 77: 1, 85: 2, 86: 3 };
    if (snow[c]) return { type: 'snow', intensity: snow[c], day };
    if (c === 95 || c === 96 || c === 99) return { type: 'storm', intensity: c === 95 ? 2 : 3, day };
    return { type: 'cloud', intensity: 1, day };
  }

  // Für die Vorschau-Knöpfe in den Einstellungen
  const PREVIEWS = {
    rain: { type: 'rain', intensity: 2, day: true }, snow: { type: 'snow', intensity: 2, day: true }, storm: { type: 'storm', intensity: 3, day: true },
    sun: { type: 'clear', intensity: 1, day: true }, night: { type: 'clear', intensity: 1, day: false },
    cloud: { type: 'cloud', intensity: 2, day: true }, fog: { type: 'fog', intensity: 1, day: true }
  };

  const BASE = { rain: [0, 70, 120, 180], snow: [0, 60, 110, 170] };
  const rnd = (a, b) => a + Math.random() * (b - a);

  function create(canvas) {
    const ctx = canvas.getContext('2d');
    let w = 1, h = 1, dpr = 1;
    let state = { type: 'none', intensity: 1, day: true };
    let parts = [];
    let raf = 0;
    let last = 0;
    let enabled = true;
    let flash = { next: 0, until: 0, bolt: null };
    let time = 0;
    const reduce = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const area = () => Math.min(2.2, Math.max(0.4, (w * h) / (1280 * 720)));

    function seed() {
      parts = [];
      const a = area();
      const n = (arr) => Math.round(arr[Math.min(3, state.intensity)] * a);
      if (state.type === 'rain' || state.type === 'storm') {
        const count = state.type === 'storm' ? Math.round(BASE.rain[3] * a) : n(BASE.rain);
        for (let i = 0; i < count; i++) parts.push({ x: rnd(-50, w + 50), y: rnd(0, h), len: rnd(10, 22), v: rnd(650, 1000), a: rnd(0.12, 0.3) });
      } else if (state.type === 'snow') {
        const count = n(BASE.snow);
        for (let i = 0; i < count; i++) parts.push({ x: rnd(0, w), y: rnd(0, h), r: rnd(1, 3.2), v: rnd(28, 80), ph: rnd(0, 6.28), sw: rnd(10, 30) });
      } else if (state.type === 'clear' && !state.day) {
        for (let i = 0; i < Math.round(70 * a); i++) parts.push({ x: rnd(0, w), y: rnd(0, h * 0.8), r: rnd(0.6, 1.8), ph: rnd(0, 6.28), sp: rnd(0.5, 1.6) });
      } else if (state.type === 'cloud') {
        const count = state.intensity > 1 ? 7 : 4;
        for (let i = 0; i < count; i++) parts.push({ x: rnd(-200, w + 200), y: rnd(h * 0.02, h * 0.55), rx: rnd(220, 420), ry: rnd(60, 120), v: rnd(6, 16), a: state.intensity > 1 ? rnd(0.07, 0.13) : rnd(0.04, 0.08) });
      } else if (state.type === 'fog') {
        for (let i = 0; i < 5; i++) parts.push({ x: rnd(-200, w + 200), y: rnd(h * 0.35, h * 0.95), rx: rnd(380, 640), ry: rnd(60, 110), v: rnd(4, 10), a: rnd(0.05, 0.1) });
      }
      flash = { next: 3 + Math.random() * 4, until: 0, bolt: null };
    }

    function resize() {
      const r = canvas.getBoundingClientRect();
      dpr = Math.min(1.5, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      w = Math.max(1, Math.round(r.width || 1));
      h = Math.max(1, Math.round(r.height || 1));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
      if (!raf) draw();
    }

    function step(dt) {
      time += dt;
      if (state.type === 'rain' || state.type === 'storm') {
        for (const p of parts) {
          p.y += p.v * dt; p.x -= p.v * dt * 0.18;
          if (p.y > h + 20 || p.x < -60) { p.y = rnd(-40, -5); p.x = rnd(0, w + 120); }
        }
        if (state.type === 'storm' && time >= flash.next) {
          flash.until = time + 0.38;
          flash.next = time + rnd(4, 9);
          const bx = rnd(w * 0.15, w * 0.85); const pts = [[bx, 0]]; let y = 0; let x = bx;
          while (y < h * 0.62) { y += rnd(30, 60); x += rnd(-34, 34); pts.push([x, y]); }
          flash.bolt = pts;
        }
      } else if (state.type === 'snow') {
        for (const p of parts) {
          p.y += p.v * dt; p.ph += dt;
          if (p.y > h + 6) { p.y = -6; p.x = rnd(0, w); }
        }
      } else if (state.type === 'cloud' || state.type === 'fog') {
        for (const p of parts) { p.x += p.v * dt; if (p.x - p.rx > w + 40) p.x = -p.rx - 40; }
      }
    }

    function blob(x, y, rx, ry, alpha) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
      g.addColorStop(0, 'rgba(255,255,255,' + alpha + ')');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, rx, 0, 6.2832); ctx.fill();
      ctx.restore();
    }

    function draw() {
      ctx.clearRect(0, 0, w, h);
      const t = state.type;
      if (t === 'rain' || t === 'storm') {
        ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 1; ctx.beginPath();
        for (const p of parts) { ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + p.len * 0.18, p.y - p.len); }
        ctx.stroke();
        if (t === 'storm' && time < flash.until) {
          const k = Math.max(0, (flash.until - time) / 0.38);
          const flick = k > 0.55 ? 1 : (k > 0.4 ? 0.25 : 0.8);
          ctx.fillStyle = 'rgba(255,255,255,' + (0.16 * k * flick).toFixed(3) + ')';
          ctx.fillRect(0, 0, w, h);
          if (flash.bolt && k > 0.3) {
            ctx.strokeStyle = 'rgba(255,255,255,' + (0.85 * k).toFixed(3) + ')'; ctx.lineWidth = 2; ctx.beginPath();
            flash.bolt.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
            ctx.stroke();
          }
        }
      } else if (t === 'snow') {
        ctx.fillStyle = 'rgba(255,255,255,0.72)'; ctx.beginPath();
        for (const p of parts) { const x = p.x + Math.sin(p.ph) * p.sw; ctx.moveTo(x + p.r, p.y); ctx.arc(x, p.y, p.r, 0, 6.2832); }
        ctx.fill();
      } else if (t === 'clear' && state.day) {
        const cx = w * 0.84; const cy = h * 0.14; const R = Math.max(150, Math.min(w, h) * 0.3);
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
        g.addColorStop(0, 'rgba(255,255,255,0.30)'); g.addColorStop(0.35, 'rgba(255,255,255,0.10)'); g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 6.2832); ctx.fill();
        ctx.save(); ctx.translate(cx, cy); ctx.rotate(time * 0.035);
        ctx.fillStyle = 'rgba(255,255,255,0.045)';
        for (let i = 0; i < 12; i++) {
          ctx.rotate(6.2832 / 12);
          ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(R * 2.6, -R * 0.07); ctx.lineTo(R * 2.6, R * 0.07); ctx.closePath(); ctx.fill();
        }
        ctx.restore();
      } else if (t === 'clear') {
        ctx.fillStyle = '#fff';
        for (const p of parts) { ctx.globalAlpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * p.sp + p.ph)); ctx.fillRect(p.x, p.y, p.r, p.r); }
        ctx.globalAlpha = 1;
      } else if (t === 'cloud' || t === 'fog') {
        for (const p of parts) blob(p.x, p.y, p.rx, p.ry, p.a);
      }
    }

    function frame(ts) {
      raf = requestAnimationFrame(frame);
      const fast = state.type === 'rain' || state.type === 'storm' || state.type === 'snow';
      const gap = 1000 / (fast ? 30 : 20) - 3;
      if (ts - last < gap) return;
      const dt = Math.min(0.1, last ? (ts - last) / 1000 : 0.033);
      last = ts;
      step(dt);
      draw();
    }

    function start() {
      if (raf || !enabled || state.type === 'none') return;
      if (typeof document !== 'undefined' && document.hidden) return;
      if (reduce) { draw(); return; }                       // bei "weniger Bewegung" nur ein Standbild
      last = 0;
      raf = requestAnimationFrame(frame);
    }
    function pause() { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    function stop() { pause(); ctx.clearRect(0, 0, w, h); }

    function set(next) {
      const n = next && next.type ? next : { type: 'none', intensity: 1, day: true };
      if (n.type === state.type && n.intensity === state.intensity && n.day === state.day) return;
      state = { type: n.type, intensity: n.intensity || 1, day: n.day !== false };
      seed();
      pause();
      if (state.type === 'none' || !enabled) { ctx.clearRect(0, 0, w, h); return; }
      start();
    }
    function setEnabled(b) { enabled = !!b; if (!enabled) stop(); else if (!raf) start(); }

    if (typeof window !== 'undefined' && window.addEventListener) {
      let rt = 0;
      window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(resize, 150); });
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); else start(); });
    }
    resize();
    return { set, setEnabled, resize, stats: () => ({ type: state.type, intensity: state.intensity, day: state.day, count: parts.length, running: !!raf, enabled }) };
  }

  return { kind, create, PREVIEWS };
})();
