'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('cur', {
  onState: (cb) => ipcRenderer.on('cur:state', (_e, s) => cb(s)),
  onPos: (cb) => ipcRenderer.on('cur:pos', (_e, p) => cb(p)),
  onClick: (cb) => ipcRenderer.on('cur:click', (_e, p) => cb(p)),
  ready: () => ipcRenderer.send('cur:ready')
});
