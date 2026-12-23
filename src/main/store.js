'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  meta: { lastSeenVersion: '' },
  auth: null,
  profiles: null,
  library: [],
  current: { default: null, monitors: {} },
  settings: {
    lang: 'de',                 // de | en (Sprache der Oberfläche, pro Profil)
    ui: { blur: true, motion: true, weather: { effects: true, unit: 'c', interval: 30 } },
    taskbar: { style: 'off', opacity: 60, color: '#000000' },
    autostart: false,
    startHidden: true,
    gameMode: 'pause',          // pause | mute | off
    pauseOnBattery: false,
    pauseOnMaximized: false,
    pauseOnLock: true,
    saver: false,
    volume: 30,
    muted: false,
    loop: true,
    fit: 'cover',               // cover | contain | fill
    perMonitor: false,
    attachMode: 'auto',         // auto | workerw | raised
    compatMode: false,          // Grafikbeschleunigung aus (Notlösung)
    filters: { gray: false, blur: 0, brightness: 100, contrast: 100, vignette: 0 },
    clock: {
      enabled: false, show: 'both', monitor: 'all', font: 'Segoe UI', weight: 300, size: 120,
      color: '#ffffff', opacity: 92, shadow: true, x: 50, y: 50,
      h24: true, seconds: false, dateFormat: 'long', lang: 'de'
    },
    slideshow: { enabled: false, minutes: 10, shuffle: false, source: 'all' },
    schedule: { enabled: false, rules: [] },
    hotkeys: { enabled: true, next: 'Control+Alt+Right', prev: 'Control+Alt+Left', pause: 'Control+Alt+P', mute: 'Control+Alt+M' },
    discord: { enabled: false, showName: true, showButtons: true },
    fonts: [],
    fx: { rain: false, snow: false, stars: false, grain: false, scanlines: false, glitch: false, intensity: 50 },
    mouse: { parallax: false, strength: 40, html: true },
    location: { city: 'berlin', name: '', lat: 52.52, lon: 13.405 },
    daynight: { enabled: false, mode: 'theme', dayId: '', nightId: '' },
    widgets: [],
    widgetStyle: { font: 'Segoe UI', weight: 400, color: '#ffffff', opacity: 90, shadow: true },
    panorama: false,
    cursor: {
      fx: {
        enabled: false, color: 'white', customColor: '#ffffff', trail: 'line', trailLength: 50,
        glow: false, glowSize: 60, glowStrength: 40, ring: false, ringSize: 28, ringPulse: true,
        ripple: true, sparkles: false, sparkleAmount: 40
      },
      pointer: { enabled: false, slots: { normal: null, hand: null, text: null, busy: null } }
    }
  }
};

let file = '';
let data = null;
let timer = null;
let beforeSave = null;

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

function deepMerge(target, src) {
  for (const k of Object.keys(src || {})) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
    if (isObj(src[k]) && isObj(target[k])) deepMerge(target[k], src[k]);
    else target[k] = src[k];
  }
  return target;
}

function load() {
  file = path.join(app.getPath('userData'), 'wallmax-data.json');
  data = JSON.parse(JSON.stringify(DEFAULTS));
  try {
    deepMerge(data, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) { /* erste Nutzung oder kaputte Datei: Standardwerte */ }
  if (!Array.isArray(data.library)) data.library = [];
  return data;
}

function save(now) {
  clearTimeout(timer);
  const write = () => {
    try {
      if (beforeSave) beforeSave(data);
      fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 1));
      fs.renameSync(file + '.tmp', file);
    } catch (e) { /* nicht kritisch */ }
  };
  if (now) write(); else timer = setTimeout(write, 300);
}

const setBeforeSave = (fn) => { beforeSave = fn; };

module.exports = { load, save, deepMerge, setBeforeSave, DEFAULTS };
