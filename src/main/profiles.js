'use strict';
// Lokale Profile: Jedes Profil merkt sich alle Einstellungen (Design, Wetter, Widgets, Cursor ...) und das aktive
// Wallpaper. Nichts davon verlässt den PC.
const crypto = require('crypto');

// Diese Dinge gehören zum Computer, nicht zum Profil
const EXCLUDE = ['autostart', 'startHidden', 'fonts'];
const MAX_PROFILES = 10000;
const clone = (o) => JSON.parse(JSON.stringify(o));

function ensure(data) {
  const p = data.profiles;
  if (!p || typeof p !== 'object' || !p.list || !p.list[p.active]) {
    data.profiles = { active: 'default', list: { default: { name: '', snap: null } } };
  }
  return data.profiles;
}

function snapshot(data) {
  const s = clone(data.settings);
  for (const k of EXCLUDE) delete s[k];
  return { settings: s, current: clone(data.current) };
}

// Das aktive Profil immer auf dem neuesten Stand halten (wird vor jedem Speichern aufgerufen)
function syncActive(data) {
  const p = ensure(data);
  p.list[p.active].snap = snapshot(data);
}

const cleanName = (n) => String(n == null ? '' : n).replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const shownName = (v) => v.name || 'Standard';
const taken = (p, name, exceptId) => Object.entries(p.list).some(([id, v]) => id !== exceptId && shownName(v).toLowerCase() === name.toLowerCase());

function applySnap(data, snap, defaults, deepMerge) {
  const fresh = clone(defaults.settings);
  if (snap && snap.settings) deepMerge(fresh, clone(snap.settings));
  for (const k of EXCLUDE) fresh[k] = data.settings[k];
  data.settings = fresh;
  data.current = snap && snap.current ? clone(snap.current) : { default: null, monitors: {} };
  if (!data.current.monitors || typeof data.current.monitors !== 'object') data.current.monitors = {};
}

function create(data, name, mode, defaults, genId, maxProfiles = 20) {
  const p = ensure(data);
  const n = cleanName(name);
  if (!n) return { ok: false, error: 'name_required' };
  if (taken(p, n)) return { ok: false, error: 'name_taken' };
  const limit = maxProfiles < 0 ? Infinity : Math.min(MAX_PROFILES, maxProfiles);
  if (Object.keys(p.list).length >= limit) return { ok: false, error: 'too_many', limit };
  const id = 'p' + (genId ? genId() : crypto.randomBytes(5).toString('hex'));
  let snap;
  if (mode === 'empty') {
    const s = clone(defaults.settings);
    for (const k of EXCLUDE) delete s[k];
    snap = { settings: s, current: { default: null, monitors: {} } };
  } else {
    snap = snapshot(data);
  }
  p.list[id] = { name: n, snap };
  return { ok: true, id };
}

function rename(data, id, name) {
  const p = ensure(data);
  const n = cleanName(name);
  if (!p.list[id]) return { ok: false, error: 'not_found' };
  if (!n) return { ok: false, error: 'name_required' };
  if (taken(p, n, id)) return { ok: false, error: 'name_taken' };
  p.list[id].name = n;
  return { ok: true };
}

function switchTo(data, id, defaults, deepMerge) {
  const p = ensure(data);
  if (!p.list[id]) return { ok: false, error: 'not_found' };
  if (id === p.active) return { ok: true, changed: false };
  syncActive(data);                         // aktuellen Stand im alten Profil sichern
  p.active = id;
  applySnap(data, p.list[id].snap, defaults, deepMerge);
  return { ok: true, changed: true };
}

function remove(data, id, defaults, deepMerge) {
  const p = ensure(data);
  if (id === 'default') return { ok: false, error: 'cannot_delete_default' };
  if (!p.list[id]) return { ok: false, error: 'not_found' };
  let changed = false;
  delete p.list[id];
  if (p.active === id) {                    // das aktive Profil wurde gelöscht: zurück zum Standard-Profil
    p.active = 'default';
    applySnap(data, p.list.default.snap, defaults, deepMerge);
    changed = true;
  }
  return { ok: true, changed };
}

module.exports = { ensure, snapshot, syncActive, create, rename, switchTo, remove, cleanName, shownName, EXCLUDE, MAX_PROFILES };
