'use strict';
// Liest die feste Konfiguration aus config.json (im Hauptordner von Wallmax).
// Nutzer können davon nichts ändern, nur du als Entwickler. Fehlende Werte bekommen sichere Standardwerte.
const fs = require('fs');
const path = require('path');

const defaults = {
  workerUrl: '', authRequired: true, heartbeatSeconds: 120, offlineGraceDays: 7,
  discordClientId: '', discordInvite: '', discordDownloadUrl: '', discordLargeImage: 'wallmax_logo',
  discordSmallPlay: 'play', discordSmallPause: 'pause', defaultAdminId: '', legalContact: ''
};

let json = {};
try {
  json = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'config.json'), 'utf8'));
} catch (e) { /* ohne config.json laufen die Standardwerte */ }

const c = Object.assign({}, defaults, json);

module.exports = {
  raw: c,
  workerUrl: String(c.workerUrl || '').replace(/\/+$/, ''),
  authRequired: c.authRequired !== false && !process.env.WALLMAX_NO_AUTH,
  heartbeatSeconds: Math.max(30, Number(c.heartbeatSeconds) || 120),
  offlineGraceDays: Math.max(0, Number(c.offlineGraceDays) || 7),
  legalContact: String(c.legalContact || ''),
  defaultAdminId: String(c.defaultAdminId || ''),
  // Namen, die der Rest des Programms schon kennt
  DISCORD_CLIENT_ID: String(c.discordClientId || ''),
  DISCORD_INVITE: String(c.discordInvite || ''),
  DISCORD_DOWNLOAD_URL: String(c.discordDownloadUrl || ''),
  DISCORD_LARGE_IMAGE: String(c.discordLargeImage || ''),
  DISCORD_SMALL_PLAY: String(c.discordSmallPlay || ''),
  DISCORD_SMALL_PAUSE: String(c.discordSmallPause || '')
};
