'use strict';
const {
  app, BrowserWindow, Tray, Menu, ipcMain, dialog, screen, shell,
  nativeImage, powerMonitor, globalShortcut, clipboard, nativeTheme, safeStorage
} = require('electron');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');

const native = require('./native');
const store = require('./store');
const config = require('./config');
const container = require('./container');
const wallhaven = require('./wallhaven');
const wh = wallhaven.createClient();
const PLAN_LIMITS = { free: { wallpapers: 10, wallhavenPerDay: 5, profiles: 5 }, go: { wallpapers: 20, wallhavenPerDay: 15, profiles: 15 }, go_plus: { wallpapers: 50, wallhavenPerDay: 40, profiles: 30 }, ultimate: { wallpapers: -1, wallhavenPerDay: -1, profiles: -1 } };
const planTier = () => auth && auth.state.user && PLAN_LIMITS[auth.state.user.tier] ? auth.state.user.tier : 'free';
const planLimits = () => PLAN_LIMITS[planTier()];
const sunlib = require('./sun');
const looklib = require('./look');
const sources = require('./sources');
const changelog = require('./changelog');
const cursorfile = require('./cursorfile');
const { createAuth } = require('./auth');
const profiles = require('./profiles');

// Wallpaper-Fenster hinter den Icons gelten für Chromium sonst als "verdeckt" und frieren ein.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setAppUserModelId('de.maxi.wallmax');

const wallmaxArgs = (argv) => argv.slice(1).filter((a) => typeof a === 'string' && a.toLowerCase().endsWith('.wallmax') && fs.existsSync(a));

// Kompatibilitätsmodus: schaltet die Grafikbeschleunigung aus (muss vor dem App-Start passieren).
try {
  const early = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'wallmax-data.json'), 'utf8'));
  if (early && early.settings && early.settings.compatMode) app.disableHardwareAcceleration();
} catch (e) { /* noch keine Einstellungen */ }

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();

const ASSETS = path.join(__dirname, '..', '..', 'assets');
const UI_FILE = path.join(__dirname, '..', 'ui', 'index.html');
const WP_FILE = path.join(__dirname, '..', 'wallpaper', 'wallpaper.html');
const CUR_FILE = path.join(__dirname, '..', 'cursor', 'overlay.html');

const MEDIA_TYPES = {
  image: ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.avif'],
  gif: ['.gif'],
  video: ['.mp4', '.webm', '.mov', '.mkv', '.m4v', '.ogv'],
  audio: ['.mp3', '.wav', '.ogg', '.flac', '.m4a', '.aac'],
  html: ['.html', '.htm']
};
const NATIVE_IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.bmp'];

// ---------------------------------------------------------------------------
// Zustand
// ---------------------------------------------------------------------------
let data = null;
let logFile = '';
let thumbsDir = '';
let fontsDir = '';
let cursorsDir = '';
let wallpapersDir = '';
let tray = null;
let uiWin = null;
const wpWins = new Map();            // displayId -> BrowserWindow
const wpMeta = new Map();            // BrowserWindow -> { hwnd, parent, mode }
let reattachLog = [];
let attachFailed = false;
let attachInfo = { ok: null, mode: '', error: '' };
let gameActive = false;
const reasons = new Set();           // manual | battery | lock | maximized
let hotkeyErrors = [];
let discordStatus = 'off';           // off | connecting | connected | error
let update = { state: 'idle' };
let updater = null;
let lastNativeKey = '';
let lastRuleId = null;
let slideTimer = null;
let schedTimer = null;
let pollTimer = null;
let lastPauseKey = '';
const liveData = { cpu: 0, ram: { used: 0, total: 0 }, net: { down: 0, up: 0 }, weather: null, playing: null };
let sysTimer = null;
let weatherTimer = null;
let npProc = null;
let npBuf = '';
let lastCpu = null;
let lastNet = null;
let lastNetT = 0;
let cursorTimer = null;
let lastCursor = { x: -1, y: -1 };
let lastDayState = null;
let dayTimer = null;
let whatsNew = null;
let auth = null;
let lastAllowed = null;
const curWins = new Map();           // displayId -> Overlay-Fenster für die Mauszeiger-Effekte
let curTimer = null;
let curLast = { x: -1, y: -1 };
let curBtn = 0;
let ptrTimer = null;
let ptrStatus = { ok: true, message: '' };

const S = () => data.settings;
const authAllowed = () => !auth || auth.allowed();
// Übersetzt Texte des Hauptprozesses (Tray, Dialoge, Discord-Status), wenn Englisch eingestellt ist
const I18N_EN = require('../shared/i18n-en.js');
const tm = (s) => (S().lang === 'en' ? I18N_EN.tr(s) : s);
const timeLocale = () => (S().lang === 'en' ? 'en-US' : 'de-DE');

function deviceInfo() {
  const rel = parseInt(String(os.release()).split('.')[2], 10) || 0;
  return {
    name: String(os.hostname() || 'PC').slice(0, 60),
    os: process.platform === 'win32' ? 'Windows ' + (rel >= 22000 ? '11' : '10') : String(os.type()).slice(0, 60),
    appVersion: app.getVersion()
  };
}

function log(...args) {
  try {
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${args.join(' ')}\n`);
  } catch (e) { /* ignorieren */ }
}

process.on('uncaughtException', (e) => log('Fehler:', (e && e.stack) || e));
process.on('unhandledRejection', (e) => log('Promise-Fehler:', (e && e.stack) || e));

function typeOf(file) {
  const ext = path.extname(file).toLowerCase();
  for (const [t, list] of Object.entries(MEDIA_TYPES)) if (list.includes(ext)) return t;
  return null;
}

function filtersActive(f) {
  return !!(f.gray || f.blur > 0 || f.brightness !== 100 || f.contrast !== 100 || f.vignette > 0);
}

function itemFor(displayId) {
  const id = (S().perMonitor && displayId != null && data.current.monitors[displayId]) || data.current.default;
  return data.library.find((i) => i.id === id) || null;
}

const isPaused = () => reasons.size > 0 || (gameActive && S().gameMode === 'pause');
const isMuted = () => S().muted || (gameActive && S().gameMode === 'mute');

function fontList() {
  return S().fonts.map((f) => ({ name: f.name, url: pathToFileURL(path.join(fontsDir, f.file)).href }));
}

function clockFor(displayId) {
  const c = Object.assign({}, S().clock);
  if (!c.enabled || !c.monitor || c.monitor === 'all') return c;
  const ids = screen.getAllDisplays().map((d) => d.id);
  let target = c.monitor === 'primary' ? screen.getPrimaryDisplay().id : Number(c.monitor);
  if (!ids.includes(target)) target = screen.getPrimaryDisplay().id;
  if (displayId !== target) c.enabled = false;
  return c;
}

function monitorOk(setting, displayId) {
  if (!setting || setting === 'all') return true;
  const ids = screen.getAllDisplays().map((d) => d.id);
  let target = setting === 'primary' ? screen.getPrimaryDisplay().id : Number(setting);
  if (!ids.includes(target)) target = screen.getPrimaryDisplay().id;
  return displayId === target;
}

function panoramaActive() {
  return !!S().panorama && !S().perMonitor && screen.getAllDisplays().length > 1;
}

function unionBounds() {
  const ds = screen.getAllDisplays();
  const x = Math.min(...ds.map((d) => d.bounds.x));
  const y = Math.min(...ds.map((d) => d.bounds.y));
  const r = Math.max(...ds.map((d) => d.bounds.x + d.bounds.width));
  const b = Math.max(...ds.map((d) => d.bounds.y + d.bounds.height));
  return { x, y, width: r - x, height: b - y };
}

function spanFor(displayId) {
  if (!panoramaActive()) return null;
  const u = unionBounds();
  const d = screen.getAllDisplays().find((x) => x.id === displayId);
  if (!d) return null;
  return { ux: u.x, uy: u.y, uw: u.width, uh: u.height, dx: d.bounds.x, dy: d.bounds.y, dw: d.bounds.width, dh: d.bounds.height };
}

const widgetsFor = (displayId) => (S().widgets || []).filter((w) => w.enabled !== false && monitorOk(w.monitor, displayId));

function payloadFor(displayId) {
  const s = S();
  const it = itemFor(displayId);
  return {
    item: it ? { type: it.type, name: it.name, url: pathToFileURL(it.path).href, exists: fs.existsSync(it.path) } : null,
    lang: s.lang === 'en' ? 'en' : 'de', unit: s.ui.weather.unit === 'f' ? 'f' : 'c', fit: s.fit, loop: s.loop, volume: s.volume, muted: isMuted(), paused: isPaused(), saver: s.saver,
    filters: s.filters, clock: clockFor(displayId), fonts: fontList(),
    fx: s.fx, mouse: s.mouse, widgets: widgetsFor(displayId), widgetStyle: s.widgetStyle, span: spanFor(displayId), data: liveData
  };
}

function pushWallpapers() {
  for (const [id, win] of wpWins) {
    if (!win.isDestroyed()) win.webContents.send('wp:state', payloadFor(id));
  }
}

// ---------------------------------------------------------------------------
// Wallpaper-Fenster
// ---------------------------------------------------------------------------
function hookLogs(win, name) {
  const wc = win.webContents;
  wc.on('console-message', (...args) => {
    const ev = args[0] || {};
    const level = typeof args[1] === 'number' ? args[1] : ev.level;
    const message = typeof args[2] === 'string' ? args[2] : ev.message;
    if (level === 2 || level === 3 || level === 'warning' || level === 'error') log(`[${name}] Konsole:`, String(message).slice(0, 300));
  });
  wc.on('render-process-gone', (_e, d) => log(`[${name}] Render-Prozess beendet:`, d && d.reason));
  wc.on('did-fail-load', (_e, code, desc, url) => log(`[${name}] Laden fehlgeschlagen:`, code, desc, url));
  wc.on('unresponsive', () => log(`[${name}] reagiert nicht`));
}

function closeAllWallpaperWindows() {
  for (const [, win] of wpWins) if (!win.isDestroyed()) win.destroy();
  wpWins.clear();
  wpMeta.clear();
}

function createWallpaperWindow(display) {
  const win = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
    show: false, frame: false, transparent: false, backgroundColor: '#000000',
    skipTaskbar: true, focusable: false, resizable: false, movable: false,
    minimizable: false, maximizable: false, fullscreenable: false, hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-wallpaper.js'),
      contextIsolation: true, nodeIntegration: false,
      backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required', spellcheck: false
    }
  });
  wpWins.set(display.id, win);
  hookLogs(win, 'Wallpaper');
  win.on('closed', () => {
    wpMeta.delete(win);
    if (wpWins.get(display.id) === win) wpWins.delete(display.id);
  });

  win.once('ready-to-show', async () => {
    if (win.isDestroyed()) return;
    // Erst anzeigen, damit Chromium das Fenster als sichtbar kennt und Videos/Animationen läuft.
    win.showInactive();
    let res;
    try {
      const rect = screen.dipToScreenRect(win, display.bounds);
      res = await native.attachToDesktop(win.getNativeWindowHandle(), rect, S().attachMode);
    } catch (e) {
      res = { ok: false, mode: '', parent: 0, error: String((e && e.message) || e) };
    }
    if (win.isDestroyed()) return;
    attachInfo = res;
    if (res.ok) {
      const b = win.getNativeWindowHandle();
      wpMeta.set(win, { hwnd: b.length >= 8 ? Number(b.readBigUInt64LE(0)) : b.readUInt32LE(0), parent: res.parent, mode: res.mode });
      log('Wallpaper-Fenster angehängt, Modus:', res.mode, 'Monitor', display.id);
      win.webContents.send('wp:state', payloadFor(display.id));
    } else {
      log('Anhängen fehlgeschlagen:', res.error);
      attachFailed = true;
      closeAllWallpaperWindows();
      syncWindows();
    }
    broadcast('status');
  });
  win.loadFile(WP_FILE);
}

function syncWindowsInner() {
  if (!authAllowed()) { closeAllWallpaperWindows(); return; }
  const s = S();
  const displays = screen.getAllDisplays();
  const def = itemFor(null);

  const nativeOk = !!def && def.type === 'image' && !s.perMonitor &&
    NATIVE_IMAGE_EXT.includes(path.extname(def.path).toLowerCase()) &&
    fs.existsSync(def.path) && process.platform === 'win32';
  // Normales Windows-Hintergrundbild, wenn keine Effekte nötig sind (oder als Notlösung, falls das Anhängen scheitert)
  const noEffects = !s.clock.enabled && !filtersActive(s.filters) && !anyFx(s.fx) && !(s.widgets || []).some((w) => w.enabled !== false);
  const useNative = nativeOk && !panoramaActive() && (noEffects || attachFailed);

  if (useNative) {
    closeAllWallpaperWindows();
    const key = def.path + '|' + s.fit;
    if (key !== lastNativeKey) {
      lastNativeKey = key;
      native.setWindowsWallpaper(def.path, s.fit).catch((e) => {
        lastNativeKey = '';
        log('Windows-Hintergrund setzen fehlgeschlagen:', e.message);
      });
    }
    return;
  }
  lastNativeKey = '';

  if (attachFailed || !displays.some((d) => itemFor(d.id))) {
    closeAllWallpaperWindows();
    return;
  }

  const ids = new Set(displays.map((d) => d.id));
  for (const [id, win] of [...wpWins]) {
    if (!ids.has(id) || !itemFor(id)) {
      if (!win.isDestroyed()) win.destroy();
      wpWins.delete(id);
    }
  }
  for (const d of displays) {
    if (itemFor(d.id) && !wpWins.has(d.id)) createWallpaperWindow(d);
  }
  pushWallpapers();
}

const anyFx = (fx) => !!(fx && (fx.rain || fx.snow || fx.stars || fx.grain || fx.scanlines || fx.glitch));

function syncWindows() {
  syncWindowsInner();
  setupCursor();
  setupData();
}

// ---- Maus (Parallax und HTML-Wallpaper)
function setupCursor() {
  const m = S().mouse;
  const types = [...wpWins.keys()].map((id) => itemFor(id)).filter(Boolean).map((i) => i.type);
  const want = !isPaused() && ((m.parallax && types.some((t) => ['image', 'gif', 'video'].includes(t))) || (m.html && types.includes('html')));
  if (want && !cursorTimer) cursorTimer = setInterval(cursorTick, 33);
  if (!want && cursorTimer) { clearInterval(cursorTimer); cursorTimer = null; }
}

function cursorTick() {
  const pt = screen.getCursorScreenPoint();
  if (pt.x === lastCursor.x && pt.y === lastCursor.y) return;
  lastCursor = pt;
  const displays = screen.getAllDisplays();
  const span = panoramaActive() ? unionBounds() : null;
  for (const [id, win] of wpWins) {
    if (win.isDestroyed()) continue;
    const d = displays.find((x) => x.id === id);
    if (!d) continue;
    const b = span || d.bounds;
    win.webContents.send('wp:mouse', {
      x: Math.min(1, Math.max(0, (pt.x - b.x) / b.width)),
      y: Math.min(1, Math.max(0, (pt.y - b.y) / b.height))
    });
  }
}

// ---- Daten für Widgets (Auslastung, Netzwerk, Wetter, Medien)
const widgetTypes = () => new Set((S().widgets || []).filter((w) => w.enabled !== false).map((w) => w.type));

function pushData() {
  for (const win of wpWins.values()) if (!win.isDestroyed()) win.webContents.send('wp:data', liveData);
}

function sampleSystem() {
  const cur = sources.cpuSample();
  liveData.cpu = sources.cpuPercent(lastCpu, cur);
  lastCpu = cur;
  const total = os.totalmem();
  liveData.ram = { used: total - os.freemem(), total };
  if (process.platform !== 'win32') { pushData(); return; }
  execFile('netstat', ['-e'], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
    if (!err) {
      const n = sources.parseNetstat(stdout);
      const t = Date.now();
      if (n && lastNet) liveData.net = sources.netRate(lastNet, n, (t - lastNetT) / 1000);
      if (n) { lastNet = n; lastNetT = t; }
    }
    pushData();
  });
}

let wxStamp = { t: 0, key: '' };
const weatherMinutes = () => [10, 30, 60, 120].includes(Number(S().ui.weather.interval)) ? Number(S().ui.weather.interval) : 30;

// Holt das Wetter (für das Widget und die Oberfläche). Ohne "force" kommt es aus dem Zwischenspeicher, solange er frisch ist.
async function getWeather(force) {
  const L = S().location;
  const key = Number(L.lat).toFixed(3) + ',' + Number(L.lon).toFixed(3);
  if (!force && liveData.weather && wxStamp.key === key && Date.now() - wxStamp.t < weatherMinutes() * 60000) return liveData.weather;
  const w = await sources.fetchWeather(Number(L.lat), Number(L.lon));
  liveData.weather = w;
  wxStamp = { t: Date.now(), key };
  pushData();
  broadcast('weather');
  return w;
}

async function refreshWeather() {
  try { await getWeather(true); } catch (e) { log('Wetter:', (e && e.message) || e); pushData(); }
}

// einfache Begrenzung der Ortssuche
const geoHits = [];

function startNowPlaying() {
  if (npProc || process.platform !== 'win32') return;
  const enc = Buffer.from(sources.nowPlayingScript(), 'utf16le').toString('base64');
  const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  npProc = p;
  npBuf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (chunk) => {
    npBuf += chunk;
    let i;
    while ((i = npBuf.indexOf('\n')) >= 0) {
      const line = npBuf.slice(0, i);
      npBuf = npBuf.slice(i + 1);
      const r = sources.parseNowPlaying(line);
      if (r) { liveData.playing = r; pushData(); }
    }
    if (npBuf.length > 10000) npBuf = '';
  });
  p.on('exit', () => { if (npProc === p) npProc = null; });
  p.on('error', (e) => { log('Medien-Widget:', e.message); if (npProc === p) npProc = null; });
}

function stopNowPlaying() {
  if (!npProc) return;
  const p = npProc;
  npProc = null;
  liveData.playing = null;
  try { p.kill(); } catch (e) { /* ignorieren */ }
}

function setupData() {
  const types = widgetTypes();
  const shown = wpWins.size > 0;
  const active = shown && !isPaused();
  const needSys = active && types.has('system');
  const needWeather = shown && types.has('weather');
  const needNp = active && types.has('nowplaying');
  if (needSys && !sysTimer) { lastCpu = null; lastNet = null; sampleSystem(); sysTimer = setInterval(sampleSystem, 2000); }
  if (!needSys && sysTimer) { clearInterval(sysTimer); sysTimer = null; }
  if (needWeather && !weatherTimer) { refreshWeather(); weatherTimer = setInterval(refreshWeather, weatherMinutes() * 60 * 1000); }
  if (!needWeather && weatherTimer) { clearInterval(weatherTimer); weatherTimer = null; }
  if (needNp) startNowPlaying(); else stopNowPlaying();
}

// ---- Tag und Nacht
function dayNightNow() {
  if (S().daynight.mode === 'sun') {
    const L = S().location;
    return sunlib.dayInfo(new Date(), Number(L.lat), Number(L.lon)).day ? 'day' : 'night';
  }
  return nativeTheme.shouldUseDarkColors ? 'night' : 'day';
}

function checkDayNight(force) {
  const d = S().daynight;
  if (!d.enabled) { lastDayState = null; return; }
  const st = dayNightNow();
  if (!force && st === lastDayState) return;
  lastDayState = st;
  if (activeRule()) return; // Der Zeitplan hat Vorrang
  const id = st === 'day' ? d.dayId : d.nightId;
  if (id && data.library.some((i) => i.id === id) && data.current.default !== id) applyWallpaper(id);
}

function setupDayNight() {
  clearInterval(dayTimer);
  dayTimer = null;
  lastDayState = null;
  if (S().daynight.enabled) {
    dayTimer = setInterval(() => checkDayNight(false), 60000);
    checkDayNight(true);
  }
}

// ---- Mauszeiger: Effekte (Overlay-Fenster) und eigene Mauszeiger
function cursorFxWanted() {
  return !!S().cursor.fx.enabled && !gameActive && !reasons.has('lock') && authAllowed();
}

function pushCursorState() {
  for (const w of curWins.values()) if (!w.isDestroyed()) w.webContents.send('cur:state', S().cursor.fx);
}

function closeCursorWindows() {
  for (const w of curWins.values()) if (!w.isDestroyed()) w.destroy();
  curWins.clear();
}

function createCursorWindow(display) {
  const win = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y, width: display.bounds.width, height: display.bounds.height,
    show: false, frame: false, transparent: true, backgroundColor: '#00000000', skipTaskbar: true,
    focusable: false, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    hasShadow: false, alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload-cursor.js'),
      contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false
    }
  });
  curWins.set(display.id, win);
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.on('closed', () => { if (curWins.get(display.id) === win) curWins.delete(display.id); });
  win.once('ready-to-show', () => { if (!win.isDestroyed()) { win.showInactive(); win.webContents.send('cur:state', S().cursor.fx); } });
  win.loadFile(CUR_FILE);
}

function cursorFxTick() {
  const pt = screen.getCursorScreenPoint();
  const moved = pt.x !== curLast.x || pt.y !== curLast.y;
  curLast = pt;
  const b = native.mouseButtons();
  const down = b & ~curBtn;
  curBtn = b;
  if (!moved && !down) return;
  for (const [id, win] of curWins) {
    if (win.isDestroyed()) continue;
    const d = screen.getAllDisplays().find((x) => x.id === id);
    if (!d) continue;
    const x = pt.x - d.bounds.x;
    const y = pt.y - d.bounds.y;
    if (moved) win.webContents.send('cur:pos', { x, y });
    if (down && x >= 0 && y >= 0 && x < d.bounds.width && y < d.bounds.height) win.webContents.send('cur:click', { x, y, b: down });
  }
}

function setupCursorFx() {
  if (!cursorFxWanted()) {
    closeCursorWindows();
    if (curTimer) { clearInterval(curTimer); curTimer = null; }
    return;
  }
  const displays = screen.getAllDisplays();
  for (const [id, w] of [...curWins]) if (!displays.some((d) => d.id === id)) { if (!w.isDestroyed()) w.destroy(); curWins.delete(id); }
  for (const d of displays) if (!curWins.has(d.id)) createCursorWindow(d);
  pushCursorState();
  if (!curTimer) curTimer = setInterval(cursorFxTick, 16);
}

function applyPointers() {
  const p = S().cursor.pointer;
  try {
    native.restoreCursors();
    if (!p.enabled || !authAllowed()) { ptrStatus = { ok: true, message: '' }; broadcast('status'); return; }
    let n = 0;
    for (const slot of cursorfile.SLOTS) {
      const enc = cursorfile.encode(p.slots[slot.key]);
      if (!enc) continue;
      const file = path.join(cursorsDir, slot.key + enc.ext);
      fs.writeFileSync(file, enc.buffer);
      native.setSystemCursor(file, slot.id);
      n++;
    }
    ptrStatus = { ok: true, message: n ? n + ' Mauszeiger angewendet' : 'Noch kein eigener Mauszeiger gezeichnet' };
  } catch (e) {
    log('Mauszeiger:', (e && e.message) || e);
    ptrStatus = { ok: false, message: String((e && e.message) || e).slice(0, 160) };
  }
  broadcast('status');
}

function applyPointersSoon() {
  clearTimeout(ptrTimer);
  ptrTimer = setTimeout(applyPointers, 600);
}

// ---- Taskleisten-Stil
let tbApplied = false;
let tbStatus = { ok: true, message: '' };
function applyTaskbar() {
  const t = S().taskbar || { style: 'off', opacity: 60, color: '#000000' };
  const want = !!t.style && t.style !== 'off' && authAllowed();
  if (!want) {
    if (tbApplied) { native.setTaskbar('off', 0); tbApplied = false; }
    if (!tbStatus.ok) { tbStatus = { ok: true, message: '' }; broadcast('status'); }
    return;
  }
  const r = native.setTaskbar(t.style, t.opacity, t.color);
  tbApplied = true;
  const next = r.ok ? { ok: true, message: '' } : { ok: false, message: r.error || 'Unbekannter Fehler' };
  if (next.ok !== tbStatus.ok || next.message !== tbStatus.message) { tbStatus = next; broadcast('status'); }
}

function onAuthChanged() {
  const allowed = authAllowed();
  if (allowed !== lastAllowed) {
    lastAllowed = allowed;
    syncWindows();
    setupCursorFx();
    if (S().cursor.pointer.enabled) applyPointersSoon();
    discordSync(true);
    rebuildTray();
    applyTaskbar();
    if (!allowed) openUI();
  }
  broadcast('auth');
}

function resetWallpaperWindows() {
  closeAllWallpaperWindows();
  attachFailed = false;
  syncWindows();
}

function reinitializeMonitor(displayId) {
  const display = screen.getAllDisplays().find((d) => d.id === Number(displayId));
  if (!display) return { ok: false, error: 'Monitor nicht gefunden.' };
  if (!itemFor(display.id)) return { ok: false, error: 'Für diesen Monitor ist kein Wallpaper ausgewählt.' };
  const win = wpWins.get(display.id);
  if (win && !win.isDestroyed()) win.destroy();
  wpWins.delete(display.id);
  attachFailed = false;
  syncWindows();
  broadcast('status');
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Wallpaper wechseln, Slideshow, Zeitplan
// ---------------------------------------------------------------------------
function applyWallpaper(id, displayId) {
  if (!data.library.some((i) => i.id === id)) return;
  if (displayId != null && S().perMonitor) {
    data.current.monitors[displayId] = id;
  } else {
    data.current.default = id;
    for (const d of screen.getAllDisplays()) data.current.monitors[d.id] = id;
  }
  store.save();
  syncWindows();
  onWallpaperChanged();
}

function onWallpaperChanged() {
  if (data.current.default !== rpcWall) { rpcWall = data.current.default; rpcSince = Date.now(); }
  discordUpdate();
  rebuildTray();
  broadcast('current');
}

function nextWallpaper(dir) {
  const s = S();
  let pool = data.library.filter((i) => fs.existsSync(i.path));
  if (s.slideshow.source === 'favs') {
    const favs = pool.filter((i) => i.fav);
    if (favs.length) pool = favs;
  }
  if (!pool.length) return;
  const idx = pool.findIndex((i) => i.id === data.current.default);
  let n;
  if (s.slideshow.shuffle && pool.length > 1) {
    do { n = Math.floor(Math.random() * pool.length); } while (n === idx);
  } else {
    n = (((idx < 0 ? 0 : idx + dir) % pool.length) + pool.length) % pool.length;
  }
  applyWallpaper(pool[n].id);
}

const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };

function activeRule() {
  const sc = S().schedule;
  if (!sc.enabled) return null;
  const now = new Date();
  const m = now.getHours() * 60 + now.getMinutes();
  for (const r of sc.rules) {
    const a = toMin(r.from);
    const b = toMin(r.to);
    const inside = a <= b ? (m >= a && m < b) : (m >= a || m < b);
    if (inside) return r;
  }
  return null;
}

function checkSchedule() {
  const r = activeRule();
  const id = r ? r.id : null;
  if (id !== lastRuleId) {
    lastRuleId = id;
    if (r && data.library.some((i) => i.id === r.wallpaperId)) applyWallpaper(r.wallpaperId);
    if (!r) checkDayNight(true);
  }
}

function setupTimers() {
  clearInterval(slideTimer);
  clearInterval(schedTimer);
  slideTimer = null;
  schedTimer = null;
  const s = S();
  if (s.slideshow.enabled) {
    const ms = Math.max(1, Number(s.slideshow.minutes) || 10) * 60000;
    slideTimer = setInterval(() => { if (!activeRule() && !S().daynight.enabled) nextWallpaper(1); }, ms);
  }
  if (s.schedule.enabled && s.schedule.rules.length) {
    schedTimer = setInterval(checkSchedule, 30000);
    checkSchedule();
  } else {
    lastRuleId = null;
  }
}

// ---------------------------------------------------------------------------
// Pause-Logik (Spiele, Akku, maximierte Fenster, gesperrter PC)
// ---------------------------------------------------------------------------
function setReason(name, on) {
  if (on && !reasons.has(name)) { reasons.add(name); return true; }
  if (!on && reasons.has(name)) { reasons.delete(name); return true; }
  return false;
}

function afterPauseChange() {
  pushWallpapers();
  setupCursorFx();
  setupCursor();
  setupData();
  discordUpdate();
  rebuildTray();
  broadcast('status');
}

function checkAttachments() {
  let bad = false;
  for (const win of wpWins.values()) {
    const m = wpMeta.get(win);
    if (m && !native.isAttached(m.hwnd, m.parent)) bad = true;
  }
  if (!bad) return;
  const now = Date.now();
  reattachLog = reattachLog.filter((t) => now - t < 60000);
  if (reattachLog.length >= 4) return;
  reattachLog.push(now);
  log('Desktop wurde neu aufgebaut (z. B. Explorer-Neustart), hänge das Wallpaper neu an');
  resetWallpaperWindows();
}

function poll() {
  const s = S();
  let changed = false;
  checkAttachments();
  applyTaskbar();                       // Windows setzt den Stil manchmal zurück, daher regelmäßig erneuern

  const q = s.gameMode === 'off' ? 0 : native.notificationState();
  const g = q === 2 || q === 3 || q === 4;
  if (g !== gameActive) { gameActive = g; changed = true; }

  if (s.pauseOnMaximized || s.saver) {
    const own = [];
    for (const w of [uiWin, ...wpWins.values()]) {
      if (w && !w.isDestroyed()) {
        const b = w.getNativeWindowHandle();
        own.push(b.length >= 8 ? Number(b.readBigUInt64LE(0)) : b.readUInt32LE(0));
      }
    }
    changed = setReason('maximized', native.foreground(own).maximizedApp) || changed;
  } else {
    changed = setReason('maximized', false) || changed;
  }

  changed = setReason('battery', s.pauseOnBattery && powerMonitor.isOnBatteryPower()) || changed;

  const key = [...reasons].join(',') + '|' + gameActive + '|' + s.gameMode;
  if (changed || key !== lastPauseKey) {
    lastPauseKey = key;
    afterPauseChange();
  }
}

function togglePause() {
  setReason('manual', !reasons.has('manual'));
  afterPauseChange();
}

function toggleMute() {
  S().muted = !S().muted;
  store.save();
  pushWallpapers();
  rebuildTray();
  broadcast('status');
}

// ---------------------------------------------------------------------------
// Tastenkürzel, Autostart
// ---------------------------------------------------------------------------
function registerHotkeys() {
  globalShortcut.unregisterAll();
  hotkeyErrors = [];
  const h = S().hotkeys;
  if (!h.enabled) return;
  const map = { next: () => nextWallpaper(1), prev: () => nextWallpaper(-1), pause: togglePause, mute: toggleMute };
  for (const key of Object.keys(map)) {
    try {
      if (!h[key] || !globalShortcut.register(h[key], map[key])) hotkeyErrors.push(key);
    } catch (e) { hotkeyErrors.push(key); }
  }
}

function applyAutostart() {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({ openAtLogin: !!S().autostart, args: S().startHidden ? ['--hidden'] : [] });
  } catch (e) { log('Autostart:', e.message); }
}

// ---------------------------------------------------------------------------
// Discord Rich Presence (ohne Login)
// ---------------------------------------------------------------------------
let rpc = null;
let rpcReady = false;
let rpcRetry = null;
let rpcRetryN = 0;
let rpcTimer = null;
let rpcSince = Date.now();
let rpcWall = null;
let rpcLastKey = '';
let rpcLastSent = 0;
// Discord begrenzt Status-Änderungen, deshalb höchstens eine Änderung alle 15 Sekunden
const RPC_MIN_GAP = Number(process.env.WALLMAX_RPC_GAP) || 15000;
const RPC_RETRY = [5000, 10000, 20000, 30000, 60000];
const TYPE_LABEL = { image: 'Bild', gif: 'GIF', video: 'Video', audio: 'Audio', html: 'HTML' };
const REASON_TEXT = { manual: 'Pausiert', game: 'Pausiert (Vollbild-App)', battery: 'Pausiert (Akku)', lock: 'Pausiert (gesperrt)', maximized: 'Pausiert (Fenster maximiert)' };

function discordStop() {
  clearTimeout(rpcRetry);
  clearTimeout(rpcTimer);
  rpcRetry = null;
  rpcTimer = null;
  rpcReady = false;
  rpcLastKey = '';
  rpcLastSent = 0;
  if (rpc) {
    const c = rpc;
    rpc = null;
    try { c.clearActivity().catch(() => {}); c.destroy().catch(() => {}); } catch (e) { /* ignorieren */ }
  }
  discordStatus = 'off';
}

function discordScheduleRetry() {
  if (rpcRetry || !S().discord.enabled) return;
  const delay = RPC_RETRY[Math.min(rpcRetryN, RPC_RETRY.length - 1)];
  rpcRetryN++;
  rpcRetry = setTimeout(() => { rpcRetry = null; discordSync(); }, delay);
}

// Der Status, den andere sehen (auch für die Vorschau in den Einstellungen)
function buildActivity() {
  const d = S().discord;
  const it = itemFor(null);
  const paused = isPaused();
  const reasonList = [...reasons];
  if (gameActive && S().gameMode === 'pause') reasonList.push('game');
  const en = S().lang === 'en';
  const kind = it ? (it.source ? 'Wallhaven' : tm(TYPE_LABEL[it.type] || 'Wallpaper')) : '';
  const details = !it ? 'Wallmax' : d.showName ? 'Wallpaper: ' + it.name : (en ? kind + ' wallpaper' : kind + '-Wallpaper');
  const state = !it ? tm('Bereit') : paused ? tm(REASON_TEXT[reasonList[0]] || 'Pausiert') : kind + ' · ' + tm('Läuft');
  const act = {
    details: details.slice(0, 120),
    state: state.slice(0, 120),
    assets: { large_text: 'Wallmax ' + app.getVersion(), small_text: paused ? tm('Pausiert') : tm('Läuft') },
    instance: false
  };
  if (config.DISCORD_LARGE_IMAGE) act.assets.large_image = config.DISCORD_LARGE_IMAGE;
  const small = paused ? config.DISCORD_SMALL_PAUSE : config.DISCORD_SMALL_PLAY;
  if (small) act.assets.small_image = small;
  if (it && !paused) act.timestamps = { start: rpcSince };
  if (d.showButtons) {
    const ok = (u) => typeof u === 'string' && /^https:\/\//i.test(u) && u.length <= 512;
    const buttons = [];
    if (ok(config.DISCORD_DOWNLOAD_URL)) buttons.push({ label: tm('Wallmax herunterladen'), url: config.DISCORD_DOWNLOAD_URL });
    if (ok(config.DISCORD_INVITE)) buttons.push({ label: tm('Discord-Server'), url: config.DISCORD_INVITE });
    if (buttons.length) act.buttons = buttons;
  }
  return act;
}

function discordSync(force) {
  const d = S().discord;
  const clientId = String(config.DISCORD_CLIENT_ID || '').trim();
  if (force) discordStop();
  if (!d.enabled || !authAllowed() || !/^\d{15,25}$/.test(clientId)) {
    discordStop();
    broadcast('status');
    return;
  }
  if (rpc) { discordUpdate(); return; }
  let RPC;
  try { RPC = require('discord-rpc'); } catch (e) { discordStatus = 'error'; log('discord-rpc fehlt:', e.message); return; }
  discordStatus = 'connecting';
  const client = new RPC.Client({ transport: 'ipc' });
  rpc = client;
  client.on('error', () => {});
  client.on('ready', () => {
    if (rpc !== client) return;
    rpcReady = true;
    rpcRetryN = 0;
    discordStatus = 'connected';
    rpcLastKey = '';
    rpcLastSent = 0;
    discordUpdate();
    broadcast('status');
  });
  client.on('disconnected', () => {
    if (rpc !== client) return;
    rpc = null; rpcReady = false; discordStatus = 'error';
    broadcast('status');
    discordScheduleRetry();
  });
  client.login({ clientId }).catch(() => {
    if (rpc === client) { rpc = null; rpcReady = false; discordStatus = 'error'; broadcast('status'); discordScheduleRetry(); }
  });
}

function discordUpdate() {
  if (!rpc || !rpcReady) return;
  const wait = RPC_MIN_GAP - (Date.now() - rpcLastSent);
  if (wait > 0) {
    if (!rpcTimer) rpcTimer = setTimeout(() => { rpcTimer = null; discordUpdate(); }, wait + 50);
    return;
  }
  const act = buildActivity();
  const key = JSON.stringify(act, (k, v) => (k === 'start' ? undefined : v));
  if (key === rpcLastKey) return;
  rpcLastKey = key;
  rpcLastSent = Date.now();
  try {
    const p = typeof rpc.request === 'function'
      ? rpc.request('SET_ACTIVITY', { pid: process.pid, activity: act })
      : rpc.setActivity({ details: act.details, state: act.state, startTimestamp: act.timestamps ? new Date(act.timestamps.start) : undefined, instance: false });
    if (p && p.catch) p.catch((e) => log('Discord-Status:', (e && e.message) || e));
  } catch (e) { /* ignorieren */ }
}

// ---------------------------------------------------------------------------
// Updates über GitHub Releases
// ---------------------------------------------------------------------------
function setUpdate(patch) {
  update = Object.assign({}, update, patch);
  rebuildTray();
  broadcast('update');
}

function checkUpdates() {
  if (!updater || update.state === 'ready' || update.state === 'downloading') return;
  updater.checkForUpdates().catch(() => {});
}

function installUpdate() {
  if (updater && update.state === 'ready') updater.quitAndInstall(false, true);
}

function initUpdater() {
  if (!app.isPackaged) { update = { state: 'dev' }; return; }
  try {
    updater = require('electron-updater').autoUpdater;
  } catch (e) { log('electron-updater fehlt:', e.message); return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.logger = null;
  updater.on('checking-for-update', () => setUpdate({ state: 'checking' }));
  updater.on('update-available', (i) => setUpdate({ state: 'downloading', version: i.version, percent: 0 }));
  updater.on('update-not-available', () => setUpdate({ state: 'none' }));
  updater.on('download-progress', (p) => setUpdate({ state: 'downloading', percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => setUpdate({ state: 'ready', version: i.version }));
  updater.on('error', (e) => {
    log('Updater:', e && e.message);
    setUpdate({ state: 'error', message: String((e && e.message) || e).slice(0, 200) });
  });
  setTimeout(checkUpdates, 5000);
  setInterval(checkUpdates, 4 * 3600 * 1000);
}

// ---------------------------------------------------------------------------
// Tray und Oberfläche
// ---------------------------------------------------------------------------
function rebuildTray() {
  if (!data) return;
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'tray.png')));
    tray.setToolTip('Wallmax');
    tray.on('double-click', openUI);
  }
  if (!authAllowed()) {
    tray.setContextMenu(Menu.buildFromTemplate([{ label: tm('Anmelden'), click: openUI }, { type: 'separator' }, { label: tm('Beenden'), click: () => app.quit() }]));
    return;
  }
  const favs = data.library.filter((i) => i.fav).slice(0, 10);
  const tpl = [
    { label: tm('Wallmax öffnen'), click: openUI },
    { type: 'separator' },
    { label: tm('Nächstes Wallpaper'), click: () => nextWallpaper(1) },
    { label: tm('Vorheriges Wallpaper'), click: () => nextWallpaper(-1) },
    { label: tm(reasons.has('manual') ? 'Fortsetzen' : 'Pausieren'), click: togglePause },
    { label: tm(S().muted ? 'Ton an' : 'Stumm'), click: toggleMute }
  ];
  if (favs.length) {
    tpl.push({ type: 'separator' }, {
      label: tm('Favoriten'),
      submenu: favs.map((i) => ({
        label: i.name, type: 'radio', checked: i.id === data.current.default, click: () => applyWallpaper(i.id)
      }))
    });
  }
  if (update.state === 'ready') {
    tpl.push({ type: 'separator' }, { label: tm('Update installieren und neu starten'), click: installUpdate });
  }
  tpl.push({ type: 'separator' }, { label: tm('Beenden'), click: () => app.quit() });
  tray.setContextMenu(Menu.buildFromTemplate(tpl));
}

function openUI() {
  if (uiWin && !uiWin.isDestroyed()) {
    if (uiWin.isMinimized()) uiWin.restore();
    uiWin.show();
    uiWin.focus();
    return;
  }
  uiWin = new BrowserWindow({
    width: 1080, height: 720, minWidth: 860, minHeight: 580,
    frame: false, backgroundColor: '#000000', show: false, title: 'Wallmax',
    icon: path.join(ASSETS, 'logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload-ui.js'),
      contextIsolation: true, nodeIntegration: false, spellcheck: false
    }
  });
  hookLogs(uiWin, 'Oberfläche');
  uiWin.removeMenu();
  uiWin.once('ready-to-show', () => uiWin.show());
  // Fenster wird beim Schließen komplett zerstört, das spart Arbeitsspeicher.
  uiWin.on('closed', () => { uiWin = null; });
  uiWin.loadFile(UI_FILE);
}

function uiState() {
  const primary = screen.getPrimaryDisplay().id;
  const reasonList = [...reasons];
  if (gameActive && S().gameMode === 'pause') reasonList.push('game');
  const tier = planTier();
  const today = new Date().toISOString().slice(0, 10);
  const localWh = data.meta && data.meta.wallhavenDownloads;
  return {
    version: app.getVersion(),
    packaged: app.isPackaged,
    library: data.library.map((i) => ({
      id: i.id, name: i.name, type: i.type, fav: !!i.fav,
      missing: !fs.existsSync(i.path),
      thumb: i.thumb && fs.existsSync(i.thumb) ? pathToFileURL(i.thumb).href : null,
      url: ['image', 'gif', 'video'].includes(i.type) ? pathToFileURL(i.path).href : null,
      wh: i.source && i.source.site === 'wallhaven' ? i.source.id : null
    })),
    current: data.current,
    settings: data.settings,
    displays: screen.getAllDisplays().map((d, n) => ({
      id: d.id,
      w: d.size.width,
      h: d.size.height,
      primary: d.id === primary,
      label: `Monitor ${n + 1} (${d.size.width}x${d.size.height})${d.id === primary ? ', Hauptmonitor' : ''}`
    })),
    paused: isPaused(),
    pauseReasons: reasonList,
    muted: isMuted(),
    attach: attachInfo,
    attachFailed,
    hotkeyErrors,
    sun: (() => {
      const L = S().location;
      const di = sunlib.dayInfo(new Date(), Number(L.lat), Number(L.lon));
      const hm = (d) => (d ? d.toLocaleTimeString(timeLocale(), { hour: '2-digit', minute: '2-digit' }) : null);
      return { sunrise: hm(di.sunrise), sunset: hm(di.sunset), day: di.day };
    })(),
    themeDark: nativeTheme.shouldUseDarkColors,
    whatsNew,
    auth: auth ? {
      enabled: auth.enabled, status: auth.state.status, allowed: auth.allowed(), user: auth.state.user,
      admin: auth.isAdmin(), hidden: auth.state.hidden, reason: auth.state.reason, error: auth.state.error, methods: auth.state.methods
    } : { enabled: false, status: 'disabled', allowed: true, user: null, admin: false, hidden: false, reason: '', error: '', methods: null },
    entitlements: auth && auth.state.home && auth.state.home.entitlements || { tier, limits: planLimits(), wallhavenUsed: localWh && localWh.day === today ? localWh.count : 0 },
    home: auth ? auth.state.home : null,
    appConfig: { legalContact: config.legalContact, discordInvite: config.DISCORD_INVITE, version: app.getVersion() },
    profiles: profileList(),
    weather: liveData.weather,
    taskbarStatus: tbStatus,
    cursorStatus: ptrStatus,
    win32: process.platform === 'win32',
    winBuild: process.platform === 'win32' ? (parseInt(String(os.release()).split('.')[2], 10) || 0) : 0,
    discord: discordStatus,
    discordPreview: (() => { const a = buildActivity(); return { details: a.details, state: a.state, buttons: (a.buttons || []).map((b) => b.label) }; })(),
    discordAvailable: /^\d{15,25}$/.test(String(config.DISCORD_CLIENT_ID || '').trim()),
    update,
    fonts: fontList()
  };
}

function broadcast(reason, extra) {
  if (uiWin && !uiWin.isDestroyed()) {
    uiWin.webContents.send('ui:event', Object.assign({ reason, state: uiState() }, extra || {}));
  }
}

// ---------------------------------------------------------------------------
// Bibliothek
// ---------------------------------------------------------------------------
const safeName = (n, fallback) => String(n || '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/^\.+/, '').trim().slice(0, 120) || fallback;

async function importWallmax(file) {
  const { manifest: m, dataStart } = await container.read(file);
  const fileName = safeName(path.basename(String(m.fileName)), '');
  const type = typeOf(fileName);
  if (!fileName || !type || type !== m.type) throw new Error('Dieser Wallpaper-Typ wird nicht unterstützt.');
  if (type === 'html') {
    const r = await dialog.showMessageBox(uiWin && !uiWin.isDestroyed() ? uiWin : undefined, {
      type: 'warning', buttons: [tm('Importieren'), tm('Abbrechen')], defaultId: 1, cancelId: 1,
      message: tm('HTML-Wallpaper importieren?'),
      detail: tm('Dieses Wallpaper ist eine Webseite und kann Skripte ausführen. Importiere es nur, wenn du dem Absender vertraust.')
    });
    if (r.response !== 0) return null;
  }
  const id = crypto.randomUUID();
  const dir = path.join(wallpapersDir, id);
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, fileName);
  try {
    await container.extract(file, dataStart, m.size, dest);
  } catch (e) {
    fs.rmSync(dir, { recursive: true, force: true });
    throw e;
  }
  data.library.push({
    id, name: safeName(m.name, path.basename(fileName, path.extname(fileName))).slice(0, 80), type,
    path: dest, fav: false, thumb: null, addedAt: Date.now()
  });
  // Mitgelieferte Einstellungen nur nach Rückfrage und nur geprüfte Felder übernehmen
  const look = looklib.sanitizeLook(m.look);
  if (Object.keys(look).length) {
    const r = await dialog.showMessageBox(uiWin && !uiWin.isDestroyed() ? uiWin : undefined, {
      type: 'question', buttons: [tm('Einstellungen übernehmen'), tm('Nur das Wallpaper')], defaultId: 1, cancelId: 1,
      message: tm('Diese Datei enthält Einstellungen'),
      detail: tm('Sie ändern Bildanpassung, Filter, Uhr, Effekte und Maus-Einstellungen. Deine aktuellen Werte werden dabei überschrieben.')
    });
    if (r.response === 0) {
      store.deepMerge(S(), look);
      store.save();
      onSettingsChanged(look);
    }
  }
  return true;
}

async function addFiles(paths) {
  let added = 0;
  let skipped = 0;
  let limitReached = false;
  const errors = [];
  const wallpaperLimit = planLimits().wallpapers;
  for (const p of paths) {
    try {
      if (wallpaperLimit >= 0 && data.library.length >= wallpaperLimit) { skipped++; limitReached = true; continue; }
      if (path.extname(p).toLowerCase() === '.wallmax') {
        const r = await importWallmax(p);
        if (r) added++; else skipped++;
        continue;
      }
      const t = typeOf(p);
      if (!t || !fs.existsSync(p) || data.library.some((i) => i.path === p)) { skipped++; continue; }
      data.library.push({
        id: crypto.randomUUID(), name: path.basename(p, path.extname(p)), type: t,
        path: p, fav: false, thumb: null, addedAt: Date.now()
      });
      added++;
    } catch (e) {
      log('Hinzufügen fehlgeschlagen:', p, (e && e.message) || e);
      errors.push(String((e && e.message) || e));
    }
  }
  store.save();
  rebuildTray();
  broadcast('library');
  return { added, skipped, errors, limitReached, limit: wallpaperLimit, tier: planTier() };
}

const currentLook = () => {
  const s = S();
  const clock = Object.assign({}, s.clock);
  delete clock.monitor;
  return JSON.parse(JSON.stringify({ fit: s.fit, loop: s.loop, volume: s.volume, filters: s.filters, clock, fx: s.fx, mouse: s.mouse }));
};

async function exportItem(it, target, withLook) {
  const manifest = { name: it.name, type: it.type, fileName: path.basename(it.path), app: app.getVersion() };
  if (withLook) manifest.look = currentLook();
  await container.write(it.path, manifest, target);
}

function removeItem(id) {
  const it = data.library.find((i) => i.id === id);
  if (!it) return;
  if (it.thumb) { try { fs.unlinkSync(it.thumb); } catch (e) { /* ignorieren */ } }
  // Importierte Wallpaper liegen in Wallmaxs eigenem Ordner und werden mit entfernt.
  if (path.dirname(path.dirname(it.path)) === wallpapersDir) {
    try { fs.rmSync(path.dirname(it.path), { recursive: true, force: true }); } catch (e) { /* ignorieren */ }
  }
  data.library = data.library.filter((i) => i.id !== id);
  if (data.current.default === id) data.current.default = null;
  for (const k of Object.keys(data.current.monitors)) if (data.current.monitors[k] === id) delete data.current.monitors[k];
  S().schedule.rules = S().schedule.rules.filter((r) => r.wallpaperId !== id);
  if (S().daynight.dayId === id) S().daynight.dayId = '';
  if (S().daynight.nightId === id) S().daynight.nightId = '';
  store.save();
  syncWindows();
  onWallpaperChanged();
  broadcast('library');
}

// ---------------------------------------------------------------------------
// Sperrbildschirm
// ---------------------------------------------------------------------------
async function setLockScreenFromCurrent() {
  const it = itemFor(null);
  if (!it) return { ok: false, message: 'Es ist kein Wallpaper aktiv.' };
  let img = null;
  const win = [...wpWins.values()].find((w) => !w.isDestroyed());
  if (win) {
    try {
      const shot = await win.webContents.capturePage();
      if (!shot.isEmpty()) {
        img = path.join(app.getPath('userData'), 'lockscreen.png');
        fs.writeFileSync(img, shot.toPNG());
      }
    } catch (e) { img = null; }
  }
  if (!img && (it.type === 'image') && fs.existsSync(it.path)) img = it.path;
  if (!img) return { ok: false, message: 'Von diesem Wallpaper konnte kein Standbild erstellt werden.' };
  const res = await native.setLockScreen(img);
  log('Sperrbildschirm:', res.ok ? 'ok' : res.message);
  return res;
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
function onSettingsChanged(patch) {
  if (patch.taskbar) applyTaskbar();
  // Schnellweg: Nur die Uhr wird verschoben (beim Ziehen kommen viele kleine Änderungen)
  const keys = Object.keys(patch);
  if (keys.length === 1 && patch.clock && Object.keys(patch.clock).every((k) => k === 'x' || k === 'y')) {
    pushWallpapers();
    return;
  }
  if (patch.cursor && keys.length === 1) {
    if (patch.cursor.pointer) applyPointersSoon();
    if (patch.cursor.fx) setupCursorFx();
    return;
  }
  if (keys.length === 1 && (patch.widgets || patch.widgetStyle)) {
    setupData();
    pushWallpapers();
    return;
  }
  if ('autostart' in patch || 'startHidden' in patch) applyAutostart();
  if (patch.daynight || patch.location) setupDayNight();
  if (patch.location && weatherTimer) refreshWeather();
  if (patch.ui && patch.ui.weather && patch.ui.weather.interval !== undefined && weatherTimer) { clearInterval(weatherTimer); weatherTimer = null; setupData(); }
  if (patch.hotkeys) registerHotkeys();
  if (patch.lang !== undefined) { rebuildTray(); discordUpdate(); }
  if (patch.cursor) {
    if (patch.cursor.pointer) applyPointersSoon();
    if (patch.cursor.fx) setupCursorFx();
  }
  if (patch.discord) {
    if ('enabled' in patch.discord) discordSync(true);
    else { rpcLastKey = ''; discordUpdate(); }
  }
  if (patch.slideshow || patch.schedule) setupTimers();
  if (patch.attachMode) { resetWallpaperWindows(); } else { syncWindows(); }
  pushWallpapers();
  poll();
  rebuildTray();
  discordUpdate();
}

// Nach einem Profilwechsel alles neu einlesen, was von den Einstellungen abhängt
function afterProfileApplied() {
  setupData();
  onSettingsChanged(JSON.parse(JSON.stringify(S())));
}

function profileList() {
  const p = profiles.ensure(data);
  const nameOf = (id) => { const it = data.library.find((i) => i.id === id); return it ? it.name : ''; };
  return {
    active: p.active,
    list: Object.entries(p.list).map(([id, v]) => {
      const cur = id === p.active ? data.current : (v.snap && v.snap.current);
      return { id, name: v.name || '', wallpaper: nameOf(cur && cur.default) };
    })
  };
}

function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, (e, ...a) => fn(...a, e));

  h('app:state', () => uiState());

  h('settings:set', (patch) => {
    if (!patch || typeof patch !== 'object') return false;
    store.deepMerge(data.settings, patch);
    store.save();
    onSettingsChanged(patch);
    return true;
  });

  h('lib:pick', async () => {
    const exts = Object.values(MEDIA_TYPES).flat().map((e) => e.slice(1)).concat('wallmax');
    const r = await dialog.showOpenDialog(uiWin && !uiWin.isDestroyed() ? uiWin : undefined, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: tm('Wallpaper und .wallmax-Dateien'), extensions: exts }]
    });
    return r.canceled ? null : addFiles(r.filePaths);
  });
  h('lib:add', (paths) => addFiles(Array.isArray(paths) ? paths : []));
  h('lib:export', async (id) => {
    const it = data.library.find((i) => i.id === id);
    if (!it || !fs.existsSync(it.path)) return { ok: false, message: 'Die Datei dieses Wallpapers fehlt.' };
    if (it.source) return { ok: false, message: 'Bilder von Wallhaven lassen sich nicht exportieren, die Rechte liegen bei den Urhebern.' };
    const parent = uiWin && !uiWin.isDestroyed() ? uiWin : undefined;
    const q = await dialog.showMessageBox(parent, {
      type: 'question', buttons: [tm('Fortfahren'), tm('Abbrechen')], defaultId: 0, cancelId: 1,
      message: tm('Wallpaper exportieren'),
      detail: tm('Auf Wunsch nimmt die Datei deine aktuellen Einstellungen mit (Bildanpassung, Filter, Uhr, Effekte, Maus). Wer die Datei importiert, entscheidet selbst, ob er sie übernimmt.'),
      checkboxLabel: tm('Einstellungen mitnehmen'), checkboxChecked: false
    });
    if (q.response !== 0) return { ok: false, canceled: true };
    const withLook = q.checkboxChecked;
    const r = await dialog.showSaveDialog(parent, {
      defaultPath: path.join(app.getPath('documents'), safeName(it.name, 'wallpaper') + '.wallmax'),
      filters: [{ name: 'Wallmax Wallpaper', extensions: ['wallmax'] }]
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const target = r.filePath.toLowerCase().endsWith('.wallmax') ? r.filePath : r.filePath + '.wallmax';
    try {
      await exportItem(it, target, withLook);
      log('Exportiert:', it.name, '->', target);
      return {
        ok: true,
        message: 'Exportiert: ' + path.basename(target) + (withLook ? ' (mit Einstellungen)' : '') + (it.type === 'html' ? '. Weitere Dateien der Webseite werden nicht mitgenommen.' : '')
      };
    } catch (e) {
      log('Export fehlgeschlagen:', (e && e.message) || e);
      return { ok: false, message: 'Export fehlgeschlagen: ' + String((e && e.message) || e).slice(0, 160) };
    }
  });
  // ---- Entdecken (Wallhaven)
  const whError = (e) => {
    if (!(e instanceof wallhaven.WallhavenError)) log('Wallhaven-Fehler:', (e && e.stack) || e);
    return { ok: false, code: (e && e.code) || 'error', message: (e instanceof wallhaven.WallhavenError ? e.message : 'Unbekannter Fehler bei Wallhaven.'), retryIn: e && e.retryIn };
  };
  h('weather:get', async (force) => {
    try { return { ok: true, weather: await getWeather(!!force) }; } catch (e) { return { ok: false, error: (e && e.message) || 'Unbekannter Fehler' }; }
  });
  h('geo:search', async (query) => {
    const t = Date.now();
    while (geoHits.length && t - geoHits[0] > 60000) geoHits.shift();
    if (geoHits.length >= 20) return { ok: false, error: 'Zu viele Anfragen.' };
    geoHits.push(t);
    try { return { ok: true, results: await sources.geocode(query, S().lang) }; } catch (e) { return { ok: false, error: (e && e.message) || 'Unbekannter Fehler' }; }
  });
  h('wh:search', async (params) => {
    const p = Object.assign({}, params);
    if (p.res === 'monitor') {
      const d = screen.getPrimaryDisplay();
      p.atleast = Math.round(d.size.width * d.scaleFactor) + 'x' + Math.round(d.size.height * d.scaleFactor);
    } else {
      p.atleast = /^\d{3,5}x\d{3,5}$/.test(String(p.res)) ? p.res : '';
    }
    try { return Object.assign({ ok: true }, await wh.search(p)); } catch (e) { return whError(e); }
  });
  h('wh:download', async (id, apply) => {
    try {
      id = String(id || '');
      const have = data.library.find((i) => i.source && i.source.site === 'wallhaven' && i.source.id === id);
      if (have) {
        if (apply) applyWallpaper(have.id);
        return { ok: true, message: apply ? 'Wallpaper gesetzt.' : 'Das Bild ist schon in deiner Bibliothek.' };
      }
      const wallpaperLimit = planLimits().wallpapers;
      if (wallpaperLimit >= 0 && data.library.length >= wallpaperLimit) return { ok: false, code: 'library_limit', message: `Deine Bibliothek ist voll (${wallpaperLimit} Wallpaper).` };
      const localDay = new Date().toISOString().slice(0, 10);
      const localQuota = data.meta && data.meta.wallhavenDownloads;
      if ((!auth || !auth.enabled) && planLimits().wallhavenPerDay >= 0 && localQuota && localQuota.day === localDay && localQuota.count >= planLimits().wallhavenPerDay) {
        return { ok: false, code: 'quota', message: `Tageslimit erreicht (${localQuota.count}/${planLimits().wallhavenPerDay}).` };
      }
      const item = await wh.resolve(id);
      const ext = ['.jpg', '.jpeg', '.png', '.webp'].find((x) => item.path.toLowerCase().endsWith(x)) || '.jpg';
      const lid = crypto.randomUUID();
      const dir = path.join(wallpapersDir, lid);
      fs.mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, 'wallhaven-' + item.id + ext);
      try {
        await wh.download(item, dest);
      } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
      }
      if (auth && auth.enabled) {
        const quota = await auth.apiCall('POST', '/api/wallhaven/download', { wallhavenId: id });
        if (quota.status !== 200) {
          fs.rmSync(dir, { recursive: true, force: true });
          return { ok: false, code: quota.json && quota.json.error === 'wallhaven_daily_limit' ? 'quota' : 'account', message: quota.json && quota.json.error === 'wallhaven_daily_limit' ? `Tageslimit erreicht (${quota.json.used}/${quota.json.limit}).` : 'Das Wallhaven-Limit konnte nicht geprüft werden. Bitte Verbindung prüfen und erneut versuchen.' };
        }
        if (auth.state.home) auth.state.home.entitlements = quota.json;
      } else if (planLimits().wallhavenPerDay >= 0) {
        data.meta = data.meta || {};
        const q = data.meta.wallhavenDownloads && data.meta.wallhavenDownloads.day === localDay ? data.meta.wallhavenDownloads : { day: localDay, count: 0 };
        q.count++;
        data.meta.wallhavenDownloads = q;
      }
      data.library.push({
        id: lid, name: 'Wallhaven ' + item.id, type: 'image', path: dest, fav: false, thumb: null,
        addedAt: Date.now(), source: { site: 'wallhaven', id: item.id, url: item.url }
      });
      store.save();
      broadcast('entitlements');
      rebuildTray();
      broadcast('library');
      log('Von Wallhaven geladen:', item.id);
      if (apply) applyWallpaper(lid);
      return { ok: true, message: apply ? 'Heruntergeladen und als Wallpaper gesetzt.' : 'Zur Bibliothek hinzugefügt.' };
    } catch (e) { return whError(e); }
  });
  h('wh:open', (id) => {
    if (/^[a-z0-9]{4,10}$/i.test(String(id))) shell.openExternal('https://wallhaven.cc/w/' + id);
    return true;
  });
  h('lib:remove', (id) => { removeItem(id); return true; });
  h('lib:rename', (id, name) => {
    const it = data.library.find((i) => i.id === id);
    const n = String(name || '').trim().slice(0, 80);
    if (it && n) { it.name = n; store.save(); rebuildTray(); discordUpdate(); broadcast('library'); }
    return true;
  });
  h('lib:fav', (id) => {
    const it = data.library.find((i) => i.id === id);
    if (it) { it.fav = !it.fav; store.save(); rebuildTray(); broadcast('library'); }
    return true;
  });
  h('lib:thumb', (id, dataUrl) => {
    const it = data.library.find((i) => i.id === id);
    if (!it || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/jpeg;base64,')) return false;
    const f = path.join(thumbsDir, id + '.jpg');
    fs.writeFileSync(f, Buffer.from(dataUrl.split(',')[1], 'base64'));
    it.thumb = f;
    store.save();
    broadcast('thumb', { id });
    return true;
  });

  h('wp:apply', (id, displayId) => { applyWallpaper(id, displayId); return true; });
  h('wp:reinitialize-monitor', (displayId) => reinitializeMonitor(displayId));
  h('ctl:next', () => { nextWallpaper(1); return true; });
  h('ctl:prev', () => { nextWallpaper(-1); return true; });
  h('ctl:pause', () => { togglePause(); return true; });
  h('ctl:mute', () => { toggleMute(); return true; });
  h('lock:set', () => setLockScreenFromCurrent());

  h('font:add', async () => {
    const r = await dialog.showOpenDialog(uiWin && !uiWin.isDestroyed() ? uiWin : undefined, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: tm('Schriftarten'), extensions: ['ttf', 'otf', 'woff', 'woff2'] }]
    });
    if (r.canceled) return false;
    for (const p of r.filePaths) {
      const base = path.basename(p);
      const name = path.basename(p, path.extname(p)).replace(/[^\w\- ]/g, '').trim() || 'Schrift';
      if (S().fonts.some((f) => f.name === name)) continue;
      fs.copyFileSync(p, path.join(fontsDir, base));
      S().fonts.push({ name, file: base });
    }
    store.save();
    pushWallpapers();
    broadcast('fonts');
    return true;
  });
  h('font:remove', (name) => {
    const f = S().fonts.find((x) => x.name === name);
    if (!f) return false;
    try { fs.unlinkSync(path.join(fontsDir, f.file)); } catch (e) { /* ignorieren */ }
    S().fonts = S().fonts.filter((x) => x.name !== name);
    if (S().clock.font === name) S().clock.font = 'Segoe UI';
    store.save();
    pushWallpapers();
    broadcast('fonts');
    return true;
  });

  h('shell:open', (url) => { if (typeof url === 'string' && /^https:\/\//i.test(url)) shell.openExternal(url); return true; });
  h('shell:log', () => { shell.showItemInFolder(logFile); return true; });
  h('attach:retry', () => { resetWallpaperWindows(); broadcast('status'); return true; });
  h('ram:get', () => {
    const mb = (m) => Math.round(((m.memory && (m.memory.privateBytes || m.memory.workingSetSize)) || 0) / 1024);
    const uiPid = uiWin && !uiWin.isDestroyed() ? uiWin.webContents.getOSProcessId() : -1;
    const wpPids = new Set([...wpWins.values()].filter((w) => !w.isDestroyed()).map((w) => w.webContents.getOSProcessId()));
    const g = { main: 0, ui: 0, wp: 0, gpu: 0, other: 0 };
    for (const m of app.getAppMetrics()) {
      const v = mb(m);
      if (m.type === 'Browser') g.main += v;
      else if (m.pid === uiPid) g.ui += v;
      else if (wpPids.has(m.pid)) g.wp += v;
      else if (m.type === 'GPU') g.gpu += v;
      else g.other += v;
    }
    return {
      total: g.main + g.ui + g.wp + g.gpu + g.other,
      rows: [['Hauptprozess', g.main], ['Oberfläche', g.ui], ['Wallpaper-Fenster', g.wp], ['Grafikprozess', g.gpu], ['Sonstige', g.other]],
      mediaHelper: !!npProc
    };
  });
  h('prof:create', (name, mode) => {
    const r = profiles.create(data, name, mode === 'empty' ? 'empty' : 'copy', store.DEFAULTS, undefined, planLimits().profiles);
    if (r.ok) { store.save(); broadcast('profile'); }
    return r;
  });
  h('prof:rename', (id, name) => {
    const r = profiles.rename(data, String(id), name);
    if (r.ok) { store.save(); broadcast('profile'); }
    return r;
  });
  h('prof:delete', (id) => {
    const r = profiles.remove(data, String(id), store.DEFAULTS, store.deepMerge);
    if (r.ok) { if (r.changed) afterProfileApplied(); store.save(); broadcast('profile'); }
    return r;
  });
  h('prof:switch', (id) => {
    const r = profiles.switchTo(data, String(id), store.DEFAULTS, store.deepMerge);
    if (r.ok && r.changed) { afterProfileApplied(); store.save(); broadcast('profile'); }
    return r;
  });
  h('auth:login', () => (auth ? auth.startLogin() : { ok: false }));
  h('auth:password', (kind, username, password, displayName) => (auth ? auth.passwordAuth(String(kind), String(username || ''), String(password || ''), String(displayName || '')) : { ok: false }));
  h('auth:cancel', () => { if (auth) auth.cancelLogin(); return true; });
  h('auth:logout', async () => { if (auth) await auth.logout(); return true; });
  h('auth:refresh', async () => { if (auth) await auth.heartbeat(); return true; });
  ipcMain.handle('api:call', (_e, method, route, body) => (auth ? auth.apiCall(String(method), String(route), body && typeof body === 'object' ? body : undefined) : { status: 401, json: { error: 'unauthorized' } }));
  h('cursor:restore', () => { try { return native.restoreCursors(); } catch (e) { return false; } });
  h('app:changelog', () => changelog);
  h('app:ack-news', () => {
    whatsNew = null;
    data.meta.lastSeenVersion = app.getVersion();
    store.save();
    return true;
  });
  h('diag:run', () => {
    let gpu = '';
    try { gpu = JSON.stringify(app.getGPUFeatureStatus()); } catch (e) { gpu = 'nicht verfügbar'; }
    const text = [
      'Wallmax ' + app.getVersion() + ' (Electron ' + process.versions.electron + ', installiert: ' + app.isPackaged + ')',
      'Methode (Einstellung): ' + S().attachMode + ', Kompatibilitätsmodus: ' + (S().compatMode ? 'an' : 'aus'),
      'Zuletzt: ' + (attachInfo.ok === null ? 'noch nicht versucht' : attachInfo.ok ? 'angehängt (' + attachInfo.mode + ')' : 'Fehler: ' + attachInfo.error),
      'Wallpaper-Fenster aktiv: ' + wpWins.size,
      'Grafik: ' + gpu,
      '',
      native.diagnose()
    ].join('\n');
    log('Diagnose:\n' + text);
    return text;
  });
  h('app:restart', () => { app.relaunch(); app.exit(0); return true; });
  h('clip:write', (text) => { clipboard.writeText(String(text || '')); return true; });
  h('discord:open', () => { shell.openExternal(config.DISCORD_INVITE); return true; });
  h('update:check', () => { checkUpdates(); return true; });
  h('update:install', () => { installUpdate(); return true; });

  h('win:min', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.minimize(); return true; });
  h('win:max', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    return true;
  });
  h('win:close', (e) => { const w = BrowserWindow.fromWebContents(e.sender); if (w) w.close(); return true; });

  ipcMain.on('cur:ready', (e) => { e.sender.send('cur:state', S().cursor.fx); });
  ipcMain.on('wp:ready', (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    for (const [id, w] of wpWins) if (w === win) win.webContents.send('wp:state', payloadFor(id));
  });
}

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
function init() {
  const ud = app.getPath('userData');
  logFile = path.join(ud, 'wallmax.log');
  thumbsDir = path.join(ud, 'thumbs');
  fontsDir = path.join(ud, 'fonts');
  wallpapersDir = path.join(ud, 'wallpapers');
  cursorsDir = path.join(ud, 'cursors');
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(fontsDir, { recursive: true });
  fs.mkdirSync(wallpapersDir, { recursive: true });
  fs.mkdirSync(cursorsDir, { recursive: true });
  try { if (fs.statSync(logFile).size > 200000) fs.writeFileSync(logFile, ''); } catch (e) { /* neu */ }

  data = store.load();
  profiles.ensure(data);
  if (!data.meta.langInit) {                           // erster Start: Englisch, wenn Windows nicht auf Deutsch steht
    data.meta.langInit = true;
    try { if (!/^de/i.test(app.getLocale() || 'de')) data.settings.lang = 'en'; } catch (e) { /* bleibt Deutsch */ }
  }
  store.setBeforeSave(() => profiles.syncActive(data));
  if (data.settings.attachMode === 'progman') data.settings.attachMode = 'raised';
  // Alte Uhr-Position (9 feste Plätze) in die neue freie Position umrechnen
  const oldClock = data.settings.clock;
  if (oldClock.pos) {
    const P = { tl: [15, 14], tc: [50, 14], tr: [85, 14], ml: [15, 50], center: [50, 50], mr: [85, 50], bl: [15, 86], bc: [50, 86], br: [85, 86] };
    if (P[oldClock.pos]) { oldClock.x = P[oldClock.pos][0]; oldClock.y = P[oldClock.pos][1]; }
    delete oldClock.pos;
  }
  delete data.settings.discord.clientId;
  delete data.settings.discord.invite;
  // "Was ist neu": nur nach einem Update anzeigen (bei der ersten Installation nichts)
  const cmpVer = (a, b) => {
    const x = String(a).split('.').map(Number);
    const y = String(b).split('.').map(Number);
    for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
    return 0;
  };
  const seen = data.meta.lastSeenVersion;
  if (!seen) {
    data.meta.lastSeenVersion = app.getVersion();
  } else if (cmpVer(app.getVersion(), seen) > 0) {
    const entries = changelog.filter((e) => cmpVer(e.version, seen) > 0 && cmpVer(e.version, app.getVersion()) <= 0);
    if (entries.length) whatsNew = entries;
    else data.meta.lastSeenVersion = app.getVersion();
  }
  log('Start Wallmax', app.getVersion(), 'Electron', process.versions.electron, process.platform, require('os').release());

  registerIpc();
  rebuildTray();
  applyAutostart();
  registerHotkeys();
  setupTimers();
  auth = createAuth({
    config: { workerUrl: config.workerUrl, authRequired: config.authRequired, heartbeatSeconds: config.heartbeatSeconds, offlineGraceDays: config.offlineGraceDays },
    openExternal: (u) => shell.openExternal(u),
    storage: { load: () => data.auth, save: (v) => { data.auth = v; store.save(); } },
    safeStorage, device: deviceInfo, onChange: onAuthChanged
  });
  lastAllowed = auth.allowed();
  auth.init().then(() => { if (!authAllowed()) openUI(); });
  setupDayNight();
  if (S().cursor.pointer.enabled) applyPointers();
  setupCursorFx();
  nativeTheme.on('updated', () => checkDayNight(false));

  let screenTimer = null;
  const onScreen = () => {
    clearTimeout(screenTimer);
    screenTimer = setTimeout(() => { resetWallpaperWindows(); closeCursorWindows(); setupCursorFx(); broadcast('status'); }, 800);
  };
  screen.on('display-added', onScreen);
  screen.on('display-removed', onScreen);
  screen.on('display-metrics-changed', onScreen);

  powerMonitor.on('lock-screen', () => { if (S().pauseOnLock && setReason('lock', true)) afterPauseChange(); });
  powerMonitor.on('unlock-screen', () => { if (S().cursor.pointer.enabled) applyPointersSoon(); if (setReason('lock', false)) afterPauseChange(); });
  powerMonitor.on('suspend', () => { if (setReason('lock', true)) afterPauseChange(); });
  powerMonitor.on('resume', () => { if (S().cursor.pointer.enabled) applyPointersSoon(); if (setReason('lock', false)) afterPauseChange(); });

  syncWindows();
  poll();
  pollTimer = setInterval(poll, 2000);
  discordSync();
  initUpdater();

  const startFiles = wallmaxArgs(process.argv);
  if (startFiles.length) addFiles(startFiles).then((r) => log('Beim Start importiert:', JSON.stringify(r)));
  if (!process.argv.includes('--hidden') || !data.library.length || startFiles.length || !authAllowed()) openUI();
}

if (gotLock) {
  app.on('second-instance', (_e, argv) => {
    if (!data) return;
    const files = wallmaxArgs(argv);
    if (files.length) addFiles(files);
    openUI();
  });
  app.on('window-all-closed', () => { /* App läuft im Tray weiter */ });
  app.on('before-quit', () => {
    clearInterval(pollTimer);
    if (tbApplied) { native.setTaskbar('off', 0); tbApplied = false; }
    clearInterval(slideTimer);
    clearInterval(schedTimer);
    clearInterval(dayTimer);
    clearInterval(cursorTimer);
    clearInterval(sysTimer);
    clearInterval(weatherTimer);
    clearInterval(curTimer);
    if (auth) auth.stop();
    stopNowPlaying();
    if (data && S().cursor.pointer.enabled) { try { native.restoreCursors(); } catch (e) { /* ignorieren */ } }
    if (data) store.save(true);
  });
  app.on('will-quit', () => globalShortcut.unregisterAll());
  app.whenReady().then(init);
}
