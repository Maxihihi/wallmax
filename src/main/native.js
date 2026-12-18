'use strict';
// Alle Windows-spezifischen Aufrufe laufen hier über koffi (keine eigene Kompilierung nötig).
// Wenn etwas fehlschlägt, geben die Funktionen einen Fehler zurück statt abzustürzen.
//
// So arbeiten Wallpaper Engine, Lively & Co.: Windows bekommt die Nachricht 0x052C geschickt,
// danach gibt es eine Ebene hinter den Desktop-Symbolen, in die das eigene Fenster als Kind
// eingehängt wird. Der Aufbau dieser Ebene unterscheidet sich:
//   - klassisch (Windows 10, Windows 11 bis 23H2): Die Symbole liegen in einem eigenen
//     Top-Level-WorkerW, das Hintergrund-WorkerW ist sein Nachbar. Unser Fenster wird dort Kind.
//   - "Raised Desktop" (Windows 11 24H2 und neuer): Die Symbole (SHELLDLL_DefView) und das
//     Hintergrund-WorkerW sind beide Kinder von Progman. Ein normales Kindfenster wird dort nie
//     gezeichnet. Es muss ein WS_EX_LAYERED-Kind von Progman sein (Alpha 255), direkt UNTER
//     SHELLDLL_DefView und ÜBER dem WorkerW.
const os = require('os');
const { execFile } = require('child_process');

let api = null;
let loadError = null;

const WS_POPUP = 0x80000000;
const WS_CHILD = 0x40000000;
const WS_VISIBLE = 0x10000000;
const WS_CAPTION = 0x00C00000;
const WS_THICKFRAME = 0x00040000;
const WS_SYSMENU = 0x00080000;
const WS_MINIMIZEBOX = 0x00020000;
const WS_MAXIMIZEBOX = 0x00010000;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_LAYERED = 0x00080000;
const WS_EX_NOREDIRECTIONBITMAP = 0x00200000;
const WS_EX_NOACTIVATE = 0x08000000;
const GWL_STYLE = -16;
const GWL_EXSTYLE = -20;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOACTIVATE = 0x0010;
const SWP_FRAMECHANGED = 0x0020;
const SWP_SHOWWINDOW = 0x0040;
const HWND_BOTTOM = 1;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const u32 = (v) => Number(BigInt.asUintN(32, BigInt(v)));
const hex = (v) => '0x' + Number(v).toString(16).toUpperCase();

function load() {
  if (api || loadError) return api;
  if (process.platform !== 'win32') {
    loadError = new Error('Nur unter Windows verfügbar');
    return null;
  }
  try {
    const k = require('koffi');
    const user32 = k.load('user32.dll');
    const shell32 = k.load('shell32.dll');
    k.proto('bool __stdcall WmEnumProc(intptr hwnd, intptr lparam)');
    k.struct('WmCompAttr', { attrib: 'int', data: 'void *', size: 'size_t' });
    api = {
      SetWindowCompositionAttribute: user32.func('int __stdcall SetWindowCompositionAttribute(intptr hwnd, WmCompAttr *data)'),
      FindWindowW: user32.func('intptr __stdcall FindWindowW(str16 cls, str16 name)'),
      FindWindowExW: user32.func('intptr __stdcall FindWindowExW(intptr parent, intptr after, str16 cls, str16 name)'),
      SendMessageTimeoutW: user32.func('intptr __stdcall SendMessageTimeoutW(intptr hwnd, uint msg, uintptr wparam, intptr lparam, uint flags, uint timeout, void *result)'),
      EnumWindows: user32.func('bool __stdcall EnumWindows(WmEnumProc *cb, intptr lparam)'),
      EnumChildWindows: user32.func('bool __stdcall EnumChildWindows(intptr parent, WmEnumProc *cb, intptr lparam)'),
      SetParent: user32.func('intptr __stdcall SetParent(intptr child, intptr parent)'),
      GetParent: user32.func('intptr __stdcall GetParent(intptr hwnd)'),
      GetWindow: user32.func('intptr __stdcall GetWindow(intptr hwnd, uint cmd)'),
      IsWindow: user32.func('bool __stdcall IsWindow(intptr hwnd)'),
      SetWindowPos: user32.func('bool __stdcall SetWindowPos(intptr hwnd, intptr after, int x, int y, int cx, int cy, uint flags)'),
      ScreenToClient: user32.func('bool __stdcall ScreenToClient(intptr hwnd, void *pt)'),
      GetWindowLongPtrW: user32.func('intptr __stdcall GetWindowLongPtrW(intptr hwnd, int idx)'),
      SetWindowLongPtrW: user32.func('intptr __stdcall SetWindowLongPtrW(intptr hwnd, int idx, intptr value)'),
      SetLayeredWindowAttributes: user32.func('bool __stdcall SetLayeredWindowAttributes(intptr hwnd, uint key, uint8 alpha, uint flags)'),
      GetForegroundWindow: user32.func('intptr __stdcall GetForegroundWindow()'),
      IsZoomed: user32.func('bool __stdcall IsZoomed(intptr hwnd)'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(intptr hwnd, void *buf, int max)'),
      SystemParametersInfoW: user32.func('bool __stdcall SystemParametersInfoW(uint action, uint param, str16 value, uint flags)'),
      LoadCursorFromFileW: user32.func('intptr __stdcall LoadCursorFromFileW(str16 path)'),
      SetSystemCursor: user32.func('bool __stdcall SetSystemCursor(intptr cursor, uint id)'),
      GetAsyncKeyState: user32.func('short __stdcall GetAsyncKeyState(int vk)'),
      SHQueryUserNotificationState: shell32.func('int __stdcall SHQueryUserNotificationState(void *state)')
    };
  } catch (e) {
    loadError = e;
    api = null;
  }
  return api;
}

function lastError() {
  return loadError ? String(loadError.message || loadError) : '';
}

function className(a, hwnd) {
  const buf = Buffer.alloc(512);
  a.GetClassNameW(hwnd, buf, 256);
  return buf.toString('utf16le').split('\0')[0];
}

function handleOf(buf) {
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
}

// ---------------------------------------------------------------------------
// Aufbau des Desktops erkennen
// ---------------------------------------------------------------------------
function deepFind(a, parent, cls) {
  let found = 0;
  a.EnumChildWindows(parent, (hwnd) => {
    if (className(a, hwnd) === cls) { found = Number(hwnd); return false; }
    return true;
  }, 0);
  return found;
}

function detectLayout(a) {
  const progman = Number(a.FindWindowW('Progman', null));
  if (!progman) return null;
  const exstyle = u32(a.GetWindowLongPtrW(progman, GWL_EXSTYLE));

  let defInProgman = Number(a.FindWindowExW(progman, 0, 'SHELLDLL_DefView', null));
  if (!defInProgman) defInProgman = deepFind(a, progman, 'SHELLDLL_DefView');
  const workerChild = Number(a.FindWindowExW(progman, 0, 'WorkerW', null));

  // Klassisch: Ein Top-Level-Fenster (kein Progman) enthält SHELLDLL_DefView, sein Nachbar ist das WorkerW.
  let holder = 0;
  a.EnumWindows((hwnd) => {
    if (Number(a.FindWindowExW(hwnd, 0, 'SHELLDLL_DefView', null))) { holder = Number(hwnd); return false; }
    return true;
  }, 0);
  const classicWorker = holder && holder !== progman ? Number(a.FindWindowExW(0, holder, 'WorkerW', null)) : 0;

  let layout = 'unknown';
  if (defInProgman) layout = 'raised';
  else if (classicWorker) layout = 'classic';
  return {
    progman, exstyle, noRedirection: (exstyle & WS_EX_NOREDIRECTIONBITMAP) !== 0,
    defInProgman, workerChild, holder, classicWorker, layout
  };
}

function sendSpawn(a, progman, wparam, lparam) {
  a.SendMessageTimeoutW(progman, 0x052C, wparam, lparam, 0, 1000, Buffer.alloc(8));
}

async function waitForLayout(a) {
  const ready = (l) => !!l && (l.layout === 'classic' || (l.layout === 'raised' && !!l.workerChild));
  let lay = detectLayout(a);
  if (!lay) return null;
  if (ready(lay)) return lay;
  // Das Hintergrund-WorkerW wird erst durch diese Nachricht (oder nach dem Systemstart etwas später) erzeugt.
  sendSpawn(a, lay.progman, 0xD, 0x1);
  for (let i = 0; i < 25; i++) {
    await sleep(100);
    lay = detectLayout(a) || lay;
    if (ready(lay)) return lay;
  }
  // Notlösung: die ältere Form der Nachricht
  sendSpawn(a, lay.progman, 0, 0);
  for (let i = 0; i < 10; i++) {
    await sleep(100);
    lay = detectLayout(a) || lay;
    if (ready(lay)) return lay;
  }
  return lay;
}

// ---------------------------------------------------------------------------
// Fenster einhängen
// ---------------------------------------------------------------------------
function toChildStyle(a, hwnd) {
  let st = u32(a.GetWindowLongPtrW(hwnd, GWL_STYLE));
  st = (((st & ~(WS_POPUP | WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX)) | WS_CHILD | WS_VISIBLE) >>> 0);
  a.SetWindowLongPtrW(hwnd, GWL_STYLE, st);
}

function clientPos(a, parent, rect) {
  const pt = Buffer.alloc(8);
  pt.writeInt32LE(rect.x, 0);
  pt.writeInt32LE(rect.y, 4);
  a.ScreenToClient(parent, pt);
  return { x: pt.readInt32LE(0), y: pt.readInt32LE(4) };
}

async function attachToDesktop(hwndBuf, rect, preferred, injected) {
  const a = injected || load();
  if (!a) return { ok: false, mode: '', parent: 0, error: 'Windows-Schnittstelle nicht verfügbar: ' + lastError() };
  try {
    const hwnd = handleOf(hwndBuf);
    const lay = await waitForLayout(a);
    if (!lay) return { ok: false, mode: '', parent: 0, error: 'Desktop-Fenster (Progman) nicht gefunden' };

    let mode = preferred === 'workerw' ? 'classic' : preferred === 'raised' || preferred === 'progman' ? 'raised' : lay.layout;
    if (mode === 'unknown') mode = lay.noRedirection ? 'raised' : '';
    if (!mode) return { ok: false, mode: '', parent: 0, error: 'Aufbau des Desktops nicht erkannt (Layout: ' + lay.layout + ')' };
    if (mode === 'classic' && !lay.classicWorker) {
      return { ok: false, mode: 'classic', parent: 0, error: 'Kein klassisches WorkerW-Fenster gefunden. Neuere Windows-11-Versionen nutzen die Methode "Raised Desktop".' };
    }

    if (mode === 'classic') {
      const parent = lay.classicWorker;
      const ex = u32(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
      a.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (ex | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) >>> 0);
      a.SetParent(hwnd, parent);
      toChildStyle(a, hwnd);
      const p = clientPos(a, parent, rect);
      a.SetWindowPos(hwnd, 0, p.x, p.y, rect.width, rect.height, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED);
      const ok = Number(a.GetParent(hwnd)) === parent;
      return { ok, mode, parent, error: ok ? '' : 'Das Fenster konnte nicht in das WorkerW eingehängt werden' };
    }

    // Raised Desktop (Windows 11 24H2 und neuer): geschichtetes Kindfenster von Progman, direkt unter den Symbolen.
    const parent = lay.progman;
    const ex = u32(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
    a.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (ex | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) >>> 0);
    a.SetLayeredWindowAttributes(hwnd, 0, 255, 2); // LWA_ALPHA, vor SetParent
    a.SetParent(hwnd, parent);
    toChildStyle(a, hwnd);
    const p = clientPos(a, parent, rect);
    const defView = lay.defInProgman || 0;
    a.SetWindowPos(hwnd, defView, p.x, p.y, rect.width, rect.height, SWP_NOACTIVATE | SWP_SHOWWINDOW | SWP_FRAMECHANGED);
    if (lay.workerChild) a.SetWindowPos(lay.workerChild, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    const ok = Number(a.GetParent(hwnd)) === parent;
    return { ok, mode, parent, error: ok ? '' : 'Das Fenster konnte nicht in Progman eingehängt werden' };
  } catch (e) {
    return { ok: false, mode: '', parent: 0, error: String((e && e.message) || e) };
  }
}

// Prüft, ob das Fenster noch am Desktop hängt (Explorer-Neustart, Anzeigewechsel usw.)
function isAttached(hwnd, parent) {
  const a = load();
  if (!a || !hwnd || !parent) return true;
  try {
    return !!a.IsWindow(parent) && Number(a.GetParent(hwnd)) === parent;
  } catch (e) { return true; }
}

// ---------------------------------------------------------------------------
// Vollbild-/Spiel-Erkennung
// ---------------------------------------------------------------------------
// 2 = Vollbild-App, 3 = Direct3D-Vollbild (Spiel), 4 = Präsentationsmodus
function notificationState() {
  const a = load();
  if (!a) return 0;
  try {
    const b = Buffer.alloc(4);
    const hr = a.SHQueryUserNotificationState(b);
    return hr === 0 ? b.readInt32LE(0) : 0;
  } catch (e) { return 0; }
}

const SHELL_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'XamlExplorerHostIslandWindow']);

function foreground(ownHandles) {
  const a = load();
  if (!a) return { maximizedApp: false };
  try {
    const hwnd = Number(a.GetForegroundWindow());
    if (!hwnd || (ownHandles && ownHandles.includes(hwnd))) return { maximizedApp: false };
    if (SHELL_CLASSES.has(className(a, hwnd))) return { maximizedApp: false };
    return { maximizedApp: !!a.IsZoomed(hwnd) };
  } catch (e) { return { maximizedApp: false }; }
}

// ---------------------------------------------------------------------------
// Mauszeiger ersetzen und Maustasten abfragen
// ---------------------------------------------------------------------------
// Stellt alle Mauszeiger auf das zurück, was in der Windows-Mauszeiger-Einstellung steht (SPI_SETCURSORS)
function restoreCursors() {
  const a = load();
  if (!a) return false;
  return !!a.SystemParametersInfoW(0x0057, 0, null, 0x02);
}

// Ersetzt einen Windows-Mauszeiger (.cur oder .ani) für diese Windows-Sitzung
function setSystemCursor(file, id) {
  const a = load();
  if (!a) throw new Error('Windows-Schnittstelle nicht verfügbar: ' + lastError());
  const h = a.LoadCursorFromFileW(file);
  if (!h) throw new Error('Der Mauszeiger konnte nicht geladen werden');
  if (!a.SetSystemCursor(h, id)) throw new Error('Windows hat den Mauszeiger nicht übernommen');
}

// Bit 1 = linke, 2 = rechte, 4 = mittlere Maustaste gedrückt
function mouseButtons() {
  const a = load();
  if (!a) return 0;
  try {
    let m = 0;
    if (a.GetAsyncKeyState(0x01) & 0x8000) m |= 1;
    if (a.GetAsyncKeyState(0x02) & 0x8000) m |= 2;
    if (a.GetAsyncKeyState(0x04) & 0x8000) m |= 4;
    return m;
  } catch (e) { return 0; }
}

// ---------------------------------------------------------------------------
// Normales Windows-Hintergrundbild setzen (für statische Bilder: fast kein RAM)
// ---------------------------------------------------------------------------
function regSet(name, val) {
  return new Promise((resolve) => {
    execFile('reg', ['add', 'HKCU\\Control Panel\\Desktop', '/v', name, '/t', 'REG_SZ', '/d', val, '/f'],
      { windowsHide: true }, () => resolve());
  });
}

async function setWindowsWallpaper(file, fit) {
  const a = load();
  if (!a) throw new Error('Windows-Schnittstelle nicht verfügbar: ' + lastError());
  const style = fit === 'contain' ? '6' : fit === 'fill' ? '2' : '10';
  await regSet('WallpaperStyle', style);
  await regSet('TileWallpaper', '0');
  // SPI_SETDESKWALLPAPER, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE
  if (!a.SystemParametersInfoW(0x0014, 0, file, 0x01 | 0x02)) throw new Error('SystemParametersInfo ist fehlgeschlagen');
}

// ---------------------------------------------------------------------------
// Sperrbildschirm-Bild (statisch) über Windows PowerShell + WinRT
// ---------------------------------------------------------------------------
function setLockScreen(imagePath) {
  const script = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    '[void][Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]',
    '[void][Windows.System.UserProfile.LockScreen,Windows.System.UserProfile,ContentType=WindowsRuntime]',
    "$m = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
    '$g = $m.MakeGenericMethod([Windows.Storage.StorageFile])',
    '$op = [Windows.Storage.StorageFile]::GetFileFromPathAsync($env:WM_LOCK_IMG)',
    '$t = $g.Invoke($null, @($op))',
    '$t.Wait(-1) | Out-Null',
    '$file = $t.Result',
    '$act = [Windows.System.UserProfile.LockScreen]::SetImageFileAsync($file)',
    '$t2 = [System.WindowsRuntimeSystemExtensions]::AsTask($act)',
    '$t2.Wait(-1) | Out-Null',
    "Write-Output 'OK'"
  ].join('\n');
  const encoded = Buffer.from(script, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ ok: false, message: 'Nur unter Windows verfügbar.' });
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
      { windowsHide: true, timeout: 30000, env: Object.assign({}, process.env, { WM_LOCK_IMG: imagePath }) },
      (err, stdout, stderr) => {
        if (!err && String(stdout).includes('OK')) return resolve({ ok: true, message: 'Sperrbildschirm-Bild wurde gesetzt.' });
        const detail = String(stderr || (err && err.message) || '').split('\n')[0].slice(0, 200);
        resolve({ ok: false, message: 'Windows hat das Sperrbildschirm-Bild nicht übernommen. ' + detail });
      });
  });
}

// ---------------------------------------------------------------------------
// Diagnose: schreibt den Fensterbaum des Desktops als Text (für Fehlersuche)
// ---------------------------------------------------------------------------
function diagnose() {
  const lines = [];
  lines.push('Windows: ' + os.release() + ' (' + os.version() + ')');
  lines.push('Prozessor-Architektur: ' + process.arch);
  const a = load();
  if (!a) {
    lines.push('Windows-Schnittstelle (koffi): FEHLER - ' + lastError());
    return lines.join('\n');
  }
  lines.push('Windows-Schnittstelle (koffi): ok');
  try {
    const lay = detectLayout(a);
    if (!lay) { lines.push('Progman: nicht gefunden'); return lines.join('\n'); }
    lines.push('Progman: ' + hex(lay.progman) + ', ExStyle ' + hex(lay.exstyle) + ', NOREDIRECTIONBITMAP: ' + (lay.noRedirection ? 'ja' : 'nein'));
    lines.push('Erkannter Aufbau: ' + (lay.layout === 'raised' ? 'Raised Desktop (Windows 11 24H2 und neuer)' : lay.layout === 'classic' ? 'klassisch (WorkerW)' : 'unbekannt / noch nicht aufgeteilt'));
    lines.push('SHELLDLL_DefView in Progman: ' + (lay.defInProgman ? hex(lay.defInProgman) : 'nein'));
    lines.push('WorkerW als Kind von Progman: ' + (lay.workerChild ? hex(lay.workerChild) : 'nein'));
    lines.push('Fenster mit SHELLDLL_DefView (Top-Level): ' + (lay.holder ? hex(lay.holder) + (lay.holder === lay.progman ? ' (= Progman)' : '') : 'keines'));
    lines.push('Klassisches WorkerW (Nachbar): ' + (lay.classicWorker ? hex(lay.classicWorker) : 'keines'));
    lines.push('Kinder von Progman, oben nach unten:');
    let h = Number(a.GetWindow(lay.progman, 5)); // GW_CHILD
    let n = 0;
    while (h && n < 20) {
      lines.push('  ' + hex(h) + '  ' + className(a, h) + '  ExStyle ' + hex(u32(a.GetWindowLongPtrW(h, GWL_EXSTYLE))));
      h = Number(a.GetWindow(h, 2)); // GW_HWNDNEXT
      n++;
    }
    if (!n) lines.push('  (keine)');
  } catch (e) {
    lines.push('Diagnose-Fehler: ' + String((e && e.message) || e));
  }
  return lines.join('\n');
}

// Taskleisten-Stil (wie bei TranslucentTB): inoffizielle Windows-Funktion SetWindowCompositionAttribute mit einer
// ACCENT_POLICY. Zustände: 0 aus (Windows-Standard), 2 Farbverlauf (durchsichtig/abgedunkelt), 3 Unschärfe, 4 Acryl.
function accentFor(style, opacity, tint) {
  const pct = Math.min(100, Math.max(0, Number.isFinite(Number(opacity)) ? Number(opacity) : 60));
  const alpha = Math.round(pct * 2.55);
  const m = /^#([0-9a-fA-F]{2})([0-9a-fA-F]{2})([0-9a-fA-F]{2})$/.exec(String(tint || ''));
  const [r, g, b] = m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 0, 0];
  const color = (al) => (((al & 0xff) << 24) | (b << 16) | (g << 8) | r) >>> 0;     // ABGR: Tönung mit Deckkraft
  switch (style) {
    case 'clear': return { state: 2, flags: 2, color: 0 };
    case 'dim': return { state: 2, flags: 2, color: color(Math.max(1, alpha)) };
    case 'blur': return { state: 3, flags: 2, color: color(Math.max(1, alpha)) };
    case 'acrylic': return { state: 4, flags: 2, color: color(Math.max(1, alpha)) };
    default: return { state: 0, flags: 0, color: 0 };      // aus: Windows-Standard
  }
}

function setTaskbar(style, opacity, tint) {
  const a = load();
  if (!a) return { ok: false, error: loadError ? loadError.message : 'Nur unter Windows verfügbar' };
  try {
    const wins = [];
    const main = a.FindWindowW('Shell_TrayWnd', null);
    if (main) wins.push(main);
    let h = 0;
    for (let i = 0; i < 16; i++) {                         // Taskleisten weiterer Monitore
      h = a.FindWindowExW(0, h, 'Shell_SecondaryTrayWnd', null);
      if (!h) break;
      wins.push(h);
    }
    if (!wins.length) return { ok: false, error: 'Taskleiste nicht gefunden', count: 0 };
    const ac = accentFor(style, opacity, tint);
    let bad = 0;
    for (const w of wins) {
      const buf = Buffer.alloc(16);
      buf.writeInt32LE(ac.state, 0);
      buf.writeInt32LE(ac.flags, 4);
      buf.writeUInt32LE(ac.color, 8);
      buf.writeInt32LE(0, 12);
      if (!a.SetWindowCompositionAttribute(w, { attrib: 19, data: buf, size: 16 })) bad++;
    }
    return bad ? { ok: false, error: 'Der Taskleisten-Stil konnte nicht gesetzt werden', count: wins.length } : { ok: true, count: wins.length };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

module.exports = {
  setTaskbar, accentFor,
  attachToDesktop, isAttached, notificationState, foreground, setWindowsWallpaper, setLockScreen,
  restoreCursors, setSystemCursor, mouseButtons,
  diagnose, lastError, load, detectLayout
};
