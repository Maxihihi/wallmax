'use strict';
// Prüft Einstellungen aus einer .wallmax-Datei. Nur bekannte Felder mit gültigen Werten kommen durch,
// alles andere wird verworfen (die Datei kann von Fremden stammen).
const num = (v, min, max) => {
  const n = Number(v);
  return typeof v !== 'object' && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
};
const bool = (v) => (typeof v === 'boolean' ? v : undefined);
const oneOf = (v, list) => (list.includes(v) ? v : undefined);
const color = (v) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : undefined);
const font = (v) => (typeof v === 'string' && /^[\w\- ]{1,60}$/.test(v) ? v : undefined);

function pick(src, spec) {
  const out = {};
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  for (const [key, fn] of Object.entries(spec)) {
    if (!Object.prototype.hasOwnProperty.call(src, key)) continue;
    const v = fn(src[key]);
    if (v !== undefined) out[key] = v;
  }
  return out;
}
const nonEmpty = (o) => (Object.keys(o).length ? o : undefined);

function sanitizeLook(look) {
  const out = {};
  if (!look || typeof look !== 'object' || Array.isArray(look)) return out;
  Object.assign(out, pick(look, {
    fit: (v) => oneOf(v, ['cover', 'contain', 'fill']),
    loop: bool,
    volume: (v) => num(v, 0, 100)
  }));
  const filters = nonEmpty(pick(look.filters, {
    gray: bool, blur: (v) => num(v, 0, 20), brightness: (v) => num(v, 30, 150), contrast: (v) => num(v, 50, 150), vignette: (v) => num(v, 0, 100)
  }));
  if (filters) out.filters = filters;
  const clock = nonEmpty(pick(look.clock, {
    enabled: bool, show: (v) => oneOf(v, ['both', 'time', 'date']), font, weight: (v) => num(v, 100, 900), size: (v) => num(v, 30, 400),
    color, opacity: (v) => num(v, 10, 100), shadow: bool, x: (v) => num(v, 0, 100), y: (v) => num(v, 0, 100),
    h24: bool, seconds: bool, dateFormat: (v) => oneOf(v, ['long', 'short']), lang: (v) => oneOf(v, ['de', 'en'])
  }));
  if (clock) out.clock = clock;
  const fx = nonEmpty(pick(look.fx, {
    rain: bool, snow: bool, stars: bool, grain: bool, scanlines: bool, glitch: bool, intensity: (v) => num(v, 10, 100)
  }));
  if (fx) out.fx = fx;
  const mouse = nonEmpty(pick(look.mouse, { parallax: bool, strength: (v) => num(v, 5, 100), html: bool }));
  if (mouse) out.mouse = mouse;
  return out;
}

module.exports = { sanitizeLook };
