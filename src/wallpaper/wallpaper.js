'use strict';
const stage = document.getElementById('stage');
const vig = document.getElementById('vig');
const clockEl = document.getElementById('clock');
const timeEl = document.getElementById('time');
const dateEl = document.getElementById('date');
const msg = document.getElementById('msg');
const fxc = document.getElementById('fxc');
const fctx = fxc.getContext('2d');
const grainEl = document.getElementById('grain');
const scanEl = document.getElementById('scan');
const glitchEl = document.getElementById('glitch');
const widgetsEl = document.getElementById('widgets');

let st = null;
let data = { cpu: 0, ram: { used: 0, total: 0 }, net: { down: 0, up: 0 }, weather: null, playing: null };
let mediaKey = '';
let media = { kind: '', node: null, play: null, url: '' };
let analyser = null;
let vizId = 0;
let clockTimer = null;
const loadedFonts = new Set();

// ---------------------------------------------------------------- Schriften
function loadFonts(list) {
  for (const f of list || []) {
    if (loadedFonts.has(f.name)) continue;
    loadedFonts.add(f.name);
    try {
      new FontFace(f.name, 'url("' + f.url + '")').load()
        .then((ff) => { document.fonts.add(ff); renderClock(); updateWidgets(); })
        .catch(() => {});
    } catch (e) { /* ignorieren */ }
  }
}

// -------------------------------------------------------------------- Medien
function stopViz() {
  if (vizId) cancelAnimationFrame(vizId);
  vizId = 0;
}

function buildMedia(item) {
  stopViz();
  stage.innerHTML = '';
  msg.textContent = '';
  msg.style.color = '#777';
  media = { kind: '', node: null, play: null, url: '' };
  analyser = null;
  if (!item) return;
  if (!item.exists) { msg.textContent = T('Datei nicht gefunden:') + ' ' + item.name; return; }

  if (item.type === 'image' || item.type === 'gif') {
    const img = document.createElement('img');
    img.draggable = false;
    img.src = item.url;
    stage.appendChild(img);
    media = { kind: 'image', node: img, play: null, url: item.url };
  } else if (item.type === 'video') {
    const v = document.createElement('video');
    v.playsInline = true;
    v.disablePictureInPicture = true;
    v.src = item.url;
    stage.appendChild(v);
    media = { kind: 'video', node: v, play: v, url: item.url };
  } else if (item.type === 'html') {
    const f = document.createElement('iframe');
    f.setAttribute('allow', 'autoplay');
    f.src = item.url;
    f.dataset.cur = item.url;
    f.addEventListener('load', () => { if (lastMouse) postMouse(lastMouse); });
    stage.appendChild(f);
    media = { kind: 'html', node: f, play: null, url: item.url };
  } else if (item.type === 'audio') {
    const canvas = document.createElement('canvas');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    stage.appendChild(canvas);
    const a = new Audio(item.url);
    try {
      const ac = new AudioContext();
      const src = ac.createMediaElementSource(a);
      analyser = ac.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      src.connect(analyser);
      analyser.connect(ac.destination);
      ac.resume().catch(() => {});
    } catch (e) { analyser = null; }
    msg.textContent = item.name;
    media = { kind: 'audio', node: canvas, play: a, url: item.url };
  }
}

function startViz() {
  if (vizId || !analyser || media.kind !== 'audio' || (st && st.saver)) return;
  const c = media.node;
  const g = c.getContext('2d');
  const bins = new Uint8Array(analyser.frequencyBinCount);
  const bars = 72;
  let last = 0;
  const loop = (t) => {
    vizId = requestAnimationFrame(loop);
    if (t - last < 33) return;
    last = t;
    analyser.getByteFrequencyData(bins);
    g.fillStyle = '#000';
    g.fillRect(0, 0, c.width, c.height);
    const gap = c.width * 0.004;
    const w = (c.width * 0.8) / bars - gap;
    const x0 = c.width * 0.1;
    const base = c.height * 0.62;
    for (let i = 0; i < bars; i++) {
      const v = bins[Math.floor((i * bins.length * 0.7) / bars)] / 255;
      const h = Math.max(2, v * c.height * 0.45);
      const x = x0 + i * (w + gap);
      g.fillStyle = 'rgba(255,255,255,' + (0.35 + v * 0.65).toFixed(2) + ')';
      g.fillRect(x, base - h, w, h);
      g.fillStyle = 'rgba(255,255,255,0.12)';
      g.fillRect(x, base + gap * 2, w, h * 0.35);
    }
  };
  vizId = requestAnimationFrame(loop);
}

// Ein Wallpaper über mehrere Monitore (Panorama): Das Medium ist so groß wie alle Monitore zusammen.
function applySpan() {
  const n = media.node;
  if (!n || media.kind === 'audio') return;
  const sp = st.span;
  if (sp) {
    n.style.inset = 'auto';
    n.style.left = (-(sp.dx - sp.ux)) + 'px';
    n.style.top = (-(sp.dy - sp.uy)) + 'px';
    n.style.width = sp.uw + 'px';
    n.style.height = sp.uh + 'px';
  } else {
    n.style.inset = '';
    n.style.left = '';
    n.style.top = '';
    n.style.width = '';
    n.style.height = '';
  }
}

// ------------------------------------------------------------ Maus / Parallax
let mouseTarget = { x: 0.5, y: 0.5 };
let mouseCur = { x: 0.5, y: 0.5 };
let lastMouse = null;
let parRaf = 0;

const parOn = () => !!st && st.mouse.parallax && !st.paused && (media.kind === 'image' || media.kind === 'video');

function paintPar() {
  if (!media.node) return;
  const k = st.mouse.strength / 100;
  const tx = -(mouseCur.x - 0.5) * 2 * 0.03 * window.innerWidth * k;
  const ty = -(mouseCur.y - 0.5) * 2 * 0.03 * window.innerHeight * k;
  media.node.style.transform = 'translate3d(' + tx.toFixed(1) + 'px,' + ty.toFixed(1) + 'px,0) scale(' + (1 + 0.06 * k).toFixed(4) + ')';
}

function resetPar() {
  if (media.node && (media.kind === 'image' || media.kind === 'video')) media.node.style.transform = '';
}

function parLoop() {
  parRaf = 0;
  if (!parOn()) { resetPar(); return; }
  mouseCur.x += (mouseTarget.x - mouseCur.x) * 0.1;
  mouseCur.y += (mouseTarget.y - mouseCur.y) * 0.1;
  paintPar();
  if (Math.abs(mouseTarget.x - mouseCur.x) > 0.0004 || Math.abs(mouseTarget.y - mouseCur.y) > 0.0004) parRaf = requestAnimationFrame(parLoop);
}

function postMouse(m) {
  try {
    media.node.contentWindow.postMessage({ wallmax: 'mouse', x: m.x, y: m.y, w: window.innerWidth, h: window.innerHeight }, '*');
  } catch (e) { /* Seite noch nicht bereit */ }
}

function applyParallax() {
  if (parOn()) { paintPar(); if (!parRaf) parRaf = requestAnimationFrame(parLoop); } else { resetPar(); }
}

// ------------------------------------------------------------------- Effekte
let parts = { rain: [], snow: [], stars: [] };
let seedKey = '';
let fxRaf = 0;
let fxLast = 0;
let grainReady = false;
let glitchOn = false;
let glitchTimer = 0;

function seedParts() {
  const k = st.fx.intensity / 100;
  const W = fxc.width;
  const H = fxc.height;
  const rnd = Math.random;
  parts.rain = Array.from({ length: Math.round(40 + k * 260) }, () => ({ x: rnd() * W * 1.2, y: rnd() * H, l: 10 + rnd() * 18, v: 700 + rnd() * 500 }));
  parts.snow = Array.from({ length: Math.round(30 + k * 170) }, () => ({ x: rnd() * W, y: rnd() * H, r: 1 + rnd() * 2.5, v: 30 + rnd() * 60, ph: rnd() * 6.28 }));
  parts.stars = Array.from({ length: Math.round(60 + k * 240) }, () => ({ x: rnd() * W, y: rnd() * H, r: rnd() * 1.4 + 0.3, ph: rnd() * 6.28, sp: 0.6 + rnd() * 1.8 }));
}

function sizeFx() {
  fxc.width = window.innerWidth;
  fxc.height = window.innerHeight;
  if (st) { seedParts(); seedKey = String(st.fx.intensity); }
}
window.addEventListener('resize', () => { sizeFx(); if (media.kind === 'audio') { media.node.width = window.innerWidth; media.node.height = window.innerHeight; } placeClock(); placeWidgets(); });

function fxLoop(t) {
  fxRaf = requestAnimationFrame(fxLoop);
  if (t - fxLast < 33) return;
  const dt = Math.min(0.06, (t - fxLast) / 1000);
  fxLast = t;
  const W = fxc.width;
  const H = fxc.height;
  const f = st.fx;
  fctx.clearRect(0, 0, W, H);
  if (f.stars) {
    fctx.fillStyle = '#fff';
    for (const s of parts.stars) {
      fctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(t / 1000 * s.sp + s.ph));
      fctx.beginPath();
      fctx.arc(s.x, s.y, s.r, 0, 6.283);
      fctx.fill();
    }
  }
  if (f.snow) {
    fctx.globalAlpha = 0.85;
    fctx.fillStyle = '#fff';
    for (const p of parts.snow) {
      p.y += p.v * dt;
      p.x += Math.sin(t / 1500 + p.ph) * 20 * dt;
      if (p.y > H + 5) { p.y = -5; p.x = Math.random() * W; }
      fctx.beginPath();
      fctx.arc(p.x, p.y, p.r, 0, 6.283);
      fctx.fill();
    }
  }
  if (f.rain) {
    fctx.globalAlpha = 0.35;
    fctx.strokeStyle = '#fff';
    fctx.lineWidth = 1;
    fctx.beginPath();
    for (const p of parts.rain) {
      p.y += p.v * dt;
      p.x -= p.v * 0.18 * dt;
      if (p.y > H) { p.y = -p.l; p.x = Math.random() * W * 1.2; }
      fctx.moveTo(p.x, p.y);
      fctx.lineTo(p.x + p.l * 0.18, p.y - p.l);
    }
    fctx.stroke();
  }
  fctx.globalAlpha = 1;
}

function stopFxLoop() {
  if (fxRaf) cancelAnimationFrame(fxRaf);
  fxRaf = 0;
  fctx.clearRect(0, 0, fxc.width, fxc.height);
}

function makeGrain() {
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const g = c.getContext('2d');
  const img = g.createImageData(160, 160);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  grainEl.style.backgroundImage = 'url(' + c.toDataURL('image/png') + ')';
  grainReady = true;
}

function glitchBurst() {
  if (!glitchOn) return;
  glitchEl.innerHTML = '';
  const n = 2 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const b = document.createElement('i');
    b.style.top = (Math.random() * 100) + '%';
    b.style.height = (1 + Math.random() * 7) + '%';
    b.style.transform = 'translateX(' + (Math.random() * 40 - 20) + 'px)';
    glitchEl.appendChild(b);
  }
  glitchEl.style.display = 'block';
  stage.style.translate = (Math.random() * 18 - 9) + 'px 0';
  setTimeout(() => {
    glitchEl.style.display = 'none';
    glitchEl.innerHTML = '';
    stage.style.translate = '';
    glitchWait();
  }, 90 + Math.random() * 130);
}

function glitchWait() {
  if (!glitchOn) return;
  const k = st ? st.fx.intensity / 100 : 0.5;
  glitchTimer = setTimeout(glitchBurst, 2500 + Math.random() * (9000 - 5500 * k));
}

function setGlitch(on) {
  if (on && !glitchOn) { glitchOn = true; glitchWait(); }
  if (!on && glitchOn) {
    glitchOn = false;
    clearTimeout(glitchTimer);
    glitchEl.style.display = 'none';
    glitchEl.innerHTML = '';
    stage.style.translate = '';
  }
}

function applyFx() {
  const f = st.fx;
  const particles = (f.rain || f.snow || f.stars) && !st.saver;
  fxc.style.display = particles ? 'block' : 'none';
  grainEl.style.display = f.grain ? 'block' : 'none';
  grainEl.style.animationPlayState = st.paused ? 'paused' : 'running';
  scanEl.style.display = f.scanlines ? 'block' : 'none';
  if (f.grain && !grainReady) makeGrain();
  if (String(f.intensity) !== seedKey) { seedKey = String(f.intensity); seedParts(); }
  if (particles && !st.paused) { if (!fxRaf) fxRaf = requestAnimationFrame(fxLoop); } else { stopFxLoop(); }
  setGlitch(!!f.glitch && !st.paused && !st.saver);
}

// ------------------------------------------------------------------ Darstellung
function applyLook() {
  const f = st.filters;
  stage.style.filter = 'grayscale(' + (f.gray ? 1 : 0) + ') blur(' + f.blur + 'px) brightness(' + f.brightness + '%) contrast(' + f.contrast + '%)';
  stage.style.transform = f.blur > 0 ? 'scale(1.06)' : '';
  vig.style.opacity = String(f.vignette / 100);
  document.documentElement.style.setProperty('--fit', st.fit);
}

function applyPlayback() {
  const paused = st.paused;
  if (media.play) {
    const m = media.play;
    m.loop = !!st.loop;
    m.volume = Math.min(1, Math.max(0, st.volume / 100));
    m.muted = !!st.muted;
    if (paused) m.pause(); else m.play().catch(() => {});
  }
  if (media.kind === 'audio') { if (paused) stopViz(); else startViz(); }
  if (media.kind === 'html') {
    const want = paused ? 'about:blank' : media.url;
    if (media.node.dataset.cur !== want) { media.node.src = want; media.node.dataset.cur = want; }
  }
  if (paused) { stopClock(); stopWidgetTimer(); } else { startClock(); startWidgetTimer(); }
}

// ------------------------------------------------------------------------ Uhr
// Die Uhr sitzt mit ihrer Mitte bei x/y (in Prozent des Bildschirms) und bleibt immer komplett sichtbar.
function clockBox(W, H, w, h, xPct, yPct) {
  const padX = W * 0.05;
  const padY = H * 0.05;
  const cx = (Number.isFinite(xPct) ? xPct : 50) / 100 * W;
  const cy = (Number.isFinite(yPct) ? yPct : 50) / 100 * H;
  return {
    left: Math.min(Math.max(cx - w / 2, padX), Math.max(padX, W - padX - w)),
    top: Math.min(Math.max(cy - h / 2, padY), Math.max(padY, H - padY - h))
  };
}

function placeClock() {
  if (!st || !st.clock.enabled) return;
  const b = clockBox(window.innerWidth, window.innerHeight, clockEl.offsetWidth, clockEl.offsetHeight, st.clock.x, st.clock.y);
  clockEl.style.left = b.left + 'px';
  clockEl.style.top = b.top + 'px';
}

function applyClockStyle() {
  const c = st.clock;
  if (!c.enabled) { clockEl.style.display = 'none'; return; }
  clockEl.style.display = 'block';
  clockEl.style.fontFamily = '"' + c.font + '", "Segoe UI", sans-serif';
  clockEl.style.fontWeight = String(c.weight);
  clockEl.style.color = c.color;
  clockEl.style.opacity = String(c.opacity / 100);
  clockEl.style.textShadow = c.shadow ? '0 2px 22px rgba(0,0,0,.65)' : 'none';
  timeEl.style.fontSize = (c.size / 10.8) + 'vh';
  dateEl.style.fontSize = ((c.show === 'date' ? c.size * 0.5 : c.size * 0.28) / 10.8) + 'vh';
  timeEl.style.display = c.show === 'date' ? 'none' : '';
  dateEl.style.display = c.show === 'time' ? 'none' : '';
  placeClock();
}

function renderClock() {
  if (!st || !st.clock.enabled) return;
  const c = st.clock;
  const loc = c.lang === 'en' ? 'en-US' : 'de-DE';
  const now = new Date();
  if (c.show !== 'date') {
    timeEl.textContent = new Intl.DateTimeFormat(loc, {
      hour: '2-digit', minute: '2-digit', second: c.seconds && !st.saver ? '2-digit' : undefined, hour12: !c.h24
    }).format(now);
  }
  if (c.show !== 'time') {
    dateEl.textContent = new Intl.DateTimeFormat(loc, c.dateFormat === 'long'
      ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }
      : { day: '2-digit', month: '2-digit', year: 'numeric' }).format(now);
  }
  placeClock();
}

function stopClock() {
  clearTimeout(clockTimer);
  clockTimer = null;
}

function startClock() {
  stopClock();
  if (!st || !st.clock.enabled) return;
  const tick = () => {
    renderClock();
    const step = st.clock.seconds && !st.saver ? 1000 : 60000;
    clockTimer = setTimeout(tick, step - (Date.now() % step) + 5);
  };
  tick();
}

// -------------------------------------------------------------------- Widgets
const wnodes = new Map();
let widgetTimer = null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

const fmtGb = (b) => (b / 1073741824).toFixed(1).replace('.', ',');
const fmtRate = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB/s' : Math.round(b / 1024) + ' KB/s');

function buildWidget(n, type) {
  n.textContent = '';
  n._r = {};
  if (type === 'system') {
    for (const [k, label, bar] of [['cpu', 'CPU', true], ['ram', 'RAM', true], ['net', EN() ? 'Net' : 'Netz', false]]) {
      const row = el('div', 'row');
      row.appendChild(el('span', '', label));
      n._r[k] = el('span', '', '');
      row.appendChild(n._r[k]);
      n.appendChild(row);
      if (bar) {
        const b = el('div', 'bar');
        n._r[k + 'Bar'] = el('i');
        b.appendChild(n._r[k + 'Bar']);
        n.appendChild(b);
      }
    }
  } else if (type === 'countdown') {
    n._r.label = n.appendChild(el('div', 'small'));
    n._r.big = n.appendChild(el('div', 'big'));
    n._r.unit = n.appendChild(el('div', 'small'));
  } else if (type === 'text') {
    n._r.text = n.appendChild(el('div', 'pre'));
  } else if (type === 'weather') {
    n._r.big = n.appendChild(el('div', 'big'));
    n._r.desc = n.appendChild(el('div', ''));
  } else if (type === 'nowplaying') {
    n._r.title = n.appendChild(el('div', ''));
    n._r.artist = n.appendChild(el('div', 'small'));
  }
}

function fillWidget(n, w) {
  const r = n._r;
  if (w.type === 'system') {
    r.cpu.textContent = data.cpu + ' %';
    r.cpuBar.style.width = data.cpu + '%';
    const pct = data.ram.total ? Math.round(data.ram.used / data.ram.total * 100) : 0;
    r.ram.textContent = fmtGb(data.ram.used) + ' / ' + fmtGb(data.ram.total) + ' GB';
    r.ramBar.style.width = pct + '%';
    r.net.textContent = '↓ ' + fmtRate(data.net.down) + '   ↑ ' + fmtRate(data.net.up);
  } else if (w.type === 'countdown') {
    r.label.textContent = w.label || '';
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(w.date || '');
    if (!m) { r.big.textContent = T('Datum wählen'); r.unit.textContent = ''; return; }
    const now = new Date();
    const days = Math.round((new Date(+m[1], +m[2] - 1, +m[3]) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    r.big.textContent = days > 0 ? String(days) : days === 0 ? (EN() ? 'Today' : 'Heute') : (EN() ? 'Over' : 'Vorbei');
    r.unit.textContent = days > 0 ? (EN() ? (days === 1 ? 'day' : 'days') : (days === 1 ? 'Tag' : 'Tage')) : '';
  } else if (w.type === 'text') {
    r.text.textContent = w.text || '';
  } else if (w.type === 'weather') {
    r.big.textContent = data.weather ? (UNIT === 'f' ? Math.round(data.weather.temp * 9 / 5 + 32) : data.weather.temp) + '°' : '...';
    r.desc.textContent = data.weather ? T(data.weather.text) : T('Wetter wird geladen');
  } else if (w.type === 'nowplaying') {
    const p = data.playing;
    const has = !!(p && p.title);
    n.style.display = has ? '' : 'none';
    if (has) {
      r.title.textContent = p.title;
      r.artist.textContent = p.artist || '';
      n.style.opacity = String(((st.widgetStyle.opacity || 90) / 100) * (p.playing ? 1 : 0.55));
    }
  }
}

function placeWidget(n, w) {
  const b = clockBox(window.innerWidth, window.innerHeight, n.offsetWidth, n.offsetHeight, w.x, w.y);
  n.style.left = b.left + 'px';
  n.style.top = b.top + 'px';
}

function placeWidgets() {
  if (!st) return;
  for (const w of st.widgets || []) { const n = wnodes.get(w.id); if (n) placeWidget(n, w); }
}

function updateWidgets() {
  if (!st) return;
  for (const w of st.widgets || []) {
    const n = wnodes.get(w.id);
    if (!n) continue;
    fillWidget(n, w);
    placeWidget(n, w);
  }
}

function renderWidgets() {
  const list = st.widgets || [];
  const ws = st.widgetStyle || {};
  const ids = new Set(list.map((w) => w.id));
  for (const [id, n] of wnodes) if (!ids.has(id)) { n.remove(); wnodes.delete(id); }
  for (const w of list) {
    let n = wnodes.get(w.id);
    if (!n) { n = el('div', 'wd'); widgetsEl.appendChild(n); wnodes.set(w.id, n); }
    if (n._type !== w.type) { n._type = w.type; buildWidget(n, w.type); }
    n.style.fontFamily = '"' + ws.font + '", "Segoe UI", sans-serif';
    n.style.fontWeight = String(ws.weight);
    n.style.color = ws.color;
    n.style.opacity = String((ws.opacity || 90) / 100);
    n.style.textShadow = ws.shadow ? '0 2px 18px rgba(0,0,0,.65)' : 'none';
    n.style.fontSize = (w.size / 10.8 * 0.4) + 'vh';
  }
  updateWidgets();
}

function stopWidgetTimer() { clearInterval(widgetTimer); widgetTimer = null; }
function startWidgetTimer() {
  stopWidgetTimer();
  if (!st || !(st.widgets || []).some((w) => w.type === 'countdown')) return;
  widgetTimer = setInterval(updateWidgets, 60000);
}

// --------------------------------------------------------------------- Zustand
function apply(s) {
  st = s;
  if (s.data) data = s.data;
  loadFonts(s.fonts);
  const key = s.item ? s.item.url + '|' + s.item.type + '|' + s.item.exists : '';
  if (key !== mediaKey) {
    mediaKey = key;
    buildMedia(s.item);
  }
  applyLook();
  applySpan();
  applyParallax();
  applyClockStyle();
  applyFx();
  renderWidgets();
  applyPlayback();
}

let LANG = 'de';
let UNIT = 'c';
const EN = () => LANG === 'en';
const T = (s) => (EN() && window.I18N_EN ? window.I18N_EN.tr(s) : s);
window.wm.onState((s) => { if (s && s.lang) LANG = s.lang; if (s && s.unit) UNIT = s.unit; apply(s); });
window.wm.onData((d) => { data = d; updateWidgets(); });
window.wm.onMouse((m) => {
  lastMouse = m;
  mouseTarget = m;
  if (!st) return;
  if (parOn() && !parRaf) parRaf = requestAnimationFrame(parLoop);
  if (media.kind === 'html' && st.mouse.html && !st.paused) postMouse(m);
});
sizeFx();
window.wm.ready();
