'use strict';
// Hilfsfunktionen für den Pixel-Editor der Mauszeiger (Bilder als RGBA-Bytes, Größe N mal N).
(function (root) {
  const blank = (N) => new Uint8ClampedArray(N * N * 4);
  const get = (d, N, x, y) => { const i = (y * N + x) * 4; return [d[i], d[i + 1], d[i + 2], d[i + 3]]; };
  const set = (d, N, x, y, c) => {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const i = (y * N + x) * 4;
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c[3];
  };
  const same = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3];

  function fill(d, N, x, y, c) {
    if (x < 0 || y < 0 || x >= N || y >= N) return;
    const target = get(d, N, x, y);
    if (same(target, c)) return;
    const stack = [[x, y]];
    while (stack.length) {
      const [px, py] = stack.pop();
      if (px < 0 || py < 0 || px >= N || py >= N || !same(get(d, N, px, py), target)) continue;
      set(d, N, px, py, c);
      stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
    }
  }

  function line(x0, y0, x1, y1, cb) {
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      cb(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function map(d, N, fn) {
    const out = blank(N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const [sx, sy] = fn(x, y);
      if (sx >= 0 && sy >= 0 && sx < N && sy < N) set(out, N, x, y, get(d, N, sx, sy));
    }
    return out;
  }
  const flipH = (d, N) => map(d, N, (x, y) => [N - 1 - x, y]);
  const flipV = (d, N) => map(d, N, (x, y) => [x, N - 1 - y]);
  const rot90 = (d, N) => map(d, N, (x, y) => [y, N - 1 - x]);
  const shift = (d, N, dx, dy) => map(d, N, (x, y) => [x - dx, y - dy]);

  function resample(d, from, to) {
    const out = blank(to);
    for (let y = 0; y < to; y++) for (let x = 0; x < to; x++) {
      set(out, to, x, y, get(d, from, Math.min(from - 1, Math.floor(x * from / to)), Math.min(from - 1, Math.floor(y * from / to))));
    }
    return out;
  }

  const hexToRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); const n = m ? parseInt(m[1], 16) : 0xffffff; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbToHex = (c) => '#' + [c[0], c[1], c[2]].map((v) => v.toString(16).padStart(2, '0')).join('');

  function b64enc(u8) {
    let s = '';
    for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function b64dec(str) {
    const bin = atob(str);
    const u = new Uint8ClampedArray(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }

  // ---------------------------------------------------------------- Vorlagen
  // Bilder werden mit 3x3 Unterpunkten pro Pixel gezeichnet (weiche Kanten).
  function raster(N, fn) {
    const d = blank(N);
    const ss = 3;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const c = fn((x + (sx + 0.5) / ss) / N, (y + (sy + 0.5) / ss) / N);
        if (c && c[3] > 0) { r += c[0] * c[3]; g += c[1] * c[3]; b += c[2] * c[3]; a += c[3]; }
      }
      if (a > 0) set(d, N, x, y, [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(a / (ss * ss))]);
    }
    return d;
  }

  const ARROW = [[1, 1], [1, 22], [6, 17.5], [10, 26], [13.5, 24.5], [9.5, 16.5], [16, 16.5]].map(([x, y]) => [x / 32, y / 32]);
  function inPoly(poly, x, y) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function distPoly(poly, x, y) {
    let best = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [ax, ay] = poly[j], [bx, by] = poly[i];
      const vx = bx - ax, vy = by - ay;
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
      best = Math.min(best, Math.hypot(x - (ax + t * vx), y - (ay + t * vy)));
    }
    return best;
  }

  function preset(kind, N) {
    const W = [255, 255, 255, 255], K = [0, 0, 0, 255];
    const one = (fn, hx, hy) => ({ frames: [raster(N, fn)], hx, hy });
    const c = Math.floor(N / 2);
    if (kind === 'arrow-black' || kind === 'arrow-white') {
      const fillC = kind === 'arrow-black' ? K : W;
      const edge = kind === 'arrow-black' ? W : K;
      return one((x, y) => (inPoly(ARROW, x, y) ? fillC : (distPoly(ARROW, x, y) * N <= 1.1 ? edge : null)), Math.round(N / 32), Math.round(N / 32));
    }
    if (kind === 'dot') return one((x, y) => { const r = Math.hypot(x - 0.5, y - 0.5); return r <= 0.1 ? W : (r <= 0.1 + 1.1 / N ? K : null); }, c, c);
    if (kind === 'ring') return one((x, y) => { const r = Math.hypot(x - 0.5, y - 0.5); return Math.abs(r - 0.34) <= 0.045 ? W : (Math.abs(r - 0.34) <= 0.045 + 1.1 / N ? K : null); }, c, c);
    if (kind === 'cross') return one((x, y) => {
      const dx = Math.abs(x - 0.5), dy = Math.abs(y - 0.5);
      const on = (dx <= 0.03 && dy >= 0.07 && dy <= 0.42) || (dy <= 0.03 && dx >= 0.07 && dx <= 0.42);
      const edge = (dx <= 0.03 + 1.1 / N && dy >= 0.07 - 1.1 / N && dy <= 0.42 + 1.1 / N) || (dy <= 0.03 + 1.1 / N && dx >= 0.07 - 1.1 / N && dx <= 0.42 + 1.1 / N);
      return on ? W : (edge ? K : null);
    }, c, c);
    if (kind === 'spinner') {
      const frames = [];
      for (let f = 0; f < 12; f++) {
        frames.push(raster(N, (x, y) => {
          for (let k = 0; k < 12; k++) {
            const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
            if (Math.hypot(x - (0.5 + 0.32 * Math.cos(a)), y - (0.5 + 0.32 * Math.sin(a))) <= 0.065) {
              return [255, 255, 255, Math.round(255 * (0.15 + 0.85 * (((12 + f - k) % 12) / 11)))];
            }
          }
          return null;
        }));
      }
      return { frames, hx: c, hy: c };
    }
    if (kind === 'pulse') {
      const frames = [];
      for (let f = 0; f < 6; f++) {
        const r = 0.1 + 0.14 * Math.sin(Math.PI * f / 5);
        frames.push(raster(N, (x, y) => (Math.hypot(x - 0.5, y - 0.5) <= r ? W : null)));
      }
      return { frames, hx: c, hy: c };
    }
    return one(() => null, 0, 0);
  }

  root.Pixel = { blank, get, set, fill, line, flipH, flipV, rot90, shift, resample, hexToRgb, rgbToHex, b64enc, b64dec, preset };
})(typeof window !== 'undefined' ? window : globalThis);
