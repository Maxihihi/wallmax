'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const inv = (ch, ...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('wm', {
  state: () => inv('app:state'),
  setSettings: (p) => inv('settings:set', p),
  libPick: () => inv('lib:pick'),
  libRemove: (id) => inv('lib:remove', id),
  whSearch: (p) => inv('wh:search', p),
  whDownload: (id, apply) => inv('wh:download', id, apply),
  whOpen: (id) => inv('wh:open', id),
  libExport: (id) => inv('lib:export', id),
  libRename: (id, name) => inv('lib:rename', id, name),
  libFav: (id) => inv('lib:fav', id),
  libThumb: (id, dataUrl) => inv('lib:thumb', id, dataUrl),
  apply: (id, displayId) => inv('wp:apply', id, displayId),
  reinitializeMonitor: (displayId) => inv('wp:reinitialize-monitor', displayId),
  next: () => inv('ctl:next'),
  prev: () => inv('ctl:prev'),
  togglePause: () => inv('ctl:pause'),
  toggleMute: () => inv('ctl:mute'),
  lockScreen: () => inv('lock:set'),
  fontAdd: () => inv('font:add'),
  fontRemove: (name) => inv('font:remove', name),
  openUrl: (url) => inv('shell:open', url),
  openDiscord: () => inv('discord:open'),
  showLog: () => inv('shell:log'),
  retryAttach: () => inv('attach:retry'),
  diag: () => inv('diag:run'),
  ram: () => inv('ram:get'),
  cursorRestore: () => inv('cursor:restore'),
  profCreate: (name, mode) => inv('prof:create', name, mode),
  profRename: (id, name) => inv('prof:rename', id, name),
  profDelete: (id) => inv('prof:delete', id),
  profSwitch: (id) => inv('prof:switch', id),
  weatherGet: (force) => inv('weather:get', force),
  geoSearch: (q) => inv('geo:search', q),
  authLogin: () => inv('auth:login'),
  authPassword: (kind, username, password, displayName) => inv('auth:password', kind, username, password, displayName),
  authCancel: () => inv('auth:cancel'),
  authLogout: () => inv('auth:logout'),
  authRefresh: () => inv('auth:refresh'),
  api: (method, route, body) => inv('api:call', method, route, body),
  changelog: () => inv('app:changelog'),
  ackNews: () => inv('app:ack-news'),
  restart: () => inv('app:restart'),
  copy: (t) => inv('clip:write', t),
  checkUpdate: () => inv('update:check'),
  installUpdate: () => inv('update:install'),
  win: (action) => inv('win:' + action),
  on: (cb) => ipcRenderer.on('ui:event', (_e, ev) => cb(ev))
});

// Drag & Drop: Dateipfade lassen sich nur hier im Preload auslesen.
window.addEventListener('dragover', (e) => e.preventDefault(), true);
window.addEventListener('drop', async (e) => {
  e.preventDefault();
  try {
    const paths = Array.from(e.dataTransfer.files).map((f) => webUtils.getPathForFile(f)).filter(Boolean);
    if (!paths.length) return;
    const res = await inv('lib:add', paths);
    window.dispatchEvent(new CustomEvent('wm-dropped', { detail: res }));
  } catch (err) {
    window.dispatchEvent(new CustomEvent('wm-dropped', { detail: { added: 0, skipped: 0, error: String(err && err.message || err) } }));
  }
}, true);
