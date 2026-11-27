'use strict';
// Zeichnet die Effekte um den Mauszeiger (Spur, Leuchten, Ring, Klick-Welle, Funken).
// Wird vom Overlay-Fenster auf dem Desktop und von der Vorschau in Wallmax benutzt.
(function (root) {
  const TAU = Math.PI * 2;
  const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + Math.max(0, Math.min(1, a)).toFixed(3) + ')';

  function hexToRgb(h) {
    const m = /^#?([0-9a-f]{6})$/i.exec(h || '');
    if (!m) return [255, 255, 255];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function hueToRgb(h) {
    const f = (n) => { const k = (n + h / 60) % 6; return Math.round(255 * (0.5 - 0.5 * Math.max(-1, Math.min(k, 4 - k, 1)))); };
    return [f(5), f(3), f(1)];
  }

  function create(canvas, getOpts, clock) {
    const ctx = canvas.getContext('2d');
    const now = clock || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now()));
    const raf = (f) => (root.requestAnimationFrame ? root.requestAnimationFrame(f) : setTimeout(() => f(now()), 16));
    const caf = (id) => (root.cancelAnimationFrame ? root.cancelAnimationFrame(id) : clearTimeout(id));
    const trail = [];
    const parts = [];
    const ripples = [];
    let pos = null;
    let last = null;
    let id = 0;
    let lastT = 0;

    const color = (o, t) => (o.color === 'rainbow' ? hueToRgb((t / 12) % 360) : o.color === 'custom' ? hexToRgb(o.customColor) : [255, 255, 255]);

    function frame(t) {
      id = 0;
      const o = getOpts();
      if (!o) return;
      const dt = Math.min(0.05, Math.max(0, (t - lastT) / 1000));
      lastT = t;
      const W = canvas.width;
      const H = canvas.height;
      ctx.clearRect(0, 0, W, H);
      const c = color(o, t);

      // Spur
      const life = 150 + (o.trailLength || 50) * 12;
      while (trail.length && t - trail[0].t > life) trail.shift();
      if (o.trail === 'none') trail.length = 0;
      if (o.trail !== 'none' && trail.length > 1) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 1; i < trail.length; i++) {
          const a = 1 - (t - trail[i].t) / life;
          if (o.trail === 'dots') {
            ctx.fillStyle = rgba(c, a * 0.85);
            ctx.beginPath();
            ctx.arc(trail[i].x, trail[i].y, 1.5 + 3.5 * a, 0, TAU);
            ctx.fill();
          } else {
            ctx.strokeStyle = rgba(c, a * 0.9);
            ctx.lineWidth = o.trail === 'comet' ? 1 + 9 * (i / trail.length) : 1 + 4 * a;
            ctx.beginPath();
            ctx.moveTo(trail[i - 1].x, trail[i - 1].y);
            ctx.lineTo(trail[i].x, trail[i].y);
            ctx.stroke();
          }
        }
      }

      // Klick-Wellen
      for (let i = ripples.length - 1; i >= 0; i--) {
        const k = (t - ripples[i].t) / 600;
        if (k >= 1) { ripples.splice(i, 1); continue; }
        ctx.strokeStyle = rgba(c, 1 - k);
        ctx.lineWidth = 3 - 2 * k;
        ctx.beginPath();
        ctx.arc(ripples[i].x, ripples[i].y, 8 + k * 70, 0, TAU);
        ctx.stroke();
      }

      // Funken
      for (let i = parts.length - 1; i >= 0; i--) {
        const p = parts[i];
        const k = (t - p.t) / p.life;
        if (k >= 1) { parts.splice(i, 1); continue; }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        ctx.fillStyle = rgba(c, 1 - k);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - k * 0.5), 0, TAU);
        ctx.fill();
      }

      // Leuchten und Ring am Mauszeiger
      if (pos) {
        if (o.glow) {
          const R = o.glowSize || 60;
          if (pos.x > -R && pos.y > -R && pos.x < W + R && pos.y < H + R) {
            const g = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, R);
            g.addColorStop(0, rgba(c, (o.glowStrength || 40) / 100 * 0.6));
            g.addColorStop(1, rgba(c, 0));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.arc(pos.x, pos.y, R, 0, TAU);
            ctx.fill();
          }
        }
        if (o.ring) {
          const R = (o.ringSize || 28) * (o.ringPulse ? 1 + 0.12 * Math.sin(t / 250) : 1);
          ctx.strokeStyle = rgba(c, 0.85);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, R, 0, TAU);
          ctx.stroke();
        }
      }

      if (trail.length > 1 || parts.length || ripples.length || (pos && o.ring && o.ringPulse)) id = raf(frame);
    }

    const start = () => { if (!id) id = raf(frame); };

    return {
      move(x, y) {
        const o = getOpts();
        if (!o) return;
        const t = now();
        pos = { x, y };
        const l = trail[trail.length - 1];
        if (!l || Math.hypot(x - l.x, y - l.y) >= 4) { trail.push({ x, y, t }); if (trail.length > 240) trail.shift(); }
        if (o.sparkles && last) {
          const dist = Math.hypot(x - last.x, y - last.y);
          const n = Math.min(5, Math.ceil(dist / 14 * (o.sparkleAmount || 40) / 50));
          for (let i = 0; i < n && parts.length < 160; i++) {
            parts.push({ x: x + (Math.random() - 0.5) * 6, y: y + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 90, vy: (Math.random() - 0.5) * 90 - 10, t, life: 500 + Math.random() * 400, size: 1 + Math.random() * 2 });
          }
        }
        last = { x, y };
        start();
      },
      click(x, y) { ripples.push({ x, y, t: now() }); start(); },
      resize(w, h) { canvas.width = w; canvas.height = h; start(); },
      clear() {
        trail.length = 0; parts.length = 0; ripples.length = 0; pos = null; last = null;
        if (id) { caf(id); id = 0; }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      },
      stop() { if (id) { caf(id); id = 0; } },
      redraw: start
    };
  }

  root.CursorFx = { create, hexToRgb, hueToRgb };
})(typeof window !== 'undefined' ? window : globalThis);
