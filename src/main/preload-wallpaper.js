'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wm', {
  onState: (cb) => ipcRenderer.on('wp:state', (_e, s) => cb(s)),
  onMouse: (cb) => ipcRenderer.on('wp:mouse', (_e, m) => cb(m)),
  onData: (cb) => ipcRenderer.on('wp:data', (_e, d) => cb(d)),
  ready: () => ipcRenderer.send('wp:ready')
});
