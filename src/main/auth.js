'use strict';
// Anmeldung über Discord (über den Wallmax-Worker), Sitzung, Heartbeat und Konto-Aufrufe.
// Die App kennt kein Secret: Der Login läuft über den Worker mit PKCE (Verifier bleibt auf diesem PC).
const crypto = require('crypto');

const b64url = (buf) => Buffer.from(buf).toString('base64url');
const sha256b64 = (s) => b64url(crypto.createHash('sha256').update(s).digest());

// Zustände, in denen die App benutzt werden darf
const ALLOWED = new Set(['disabled', 'ok', 'offline']);

function createAuth(opts) {
  const { config, openExternal, storage, device, onChange } = opts;
  const doFetch = opts.fetch || ((...a) => globalThis.fetch(...a));
  const safe = opts.safeStorage || null;
  const enabled = !!config.workerUrl && config.authRequired !== false;
  const graceMs = () => config.offlineGraceDays * 86400000;

  const state = {
    status: enabled ? 'checking' : 'disabled',
    user: null, admin: false, hidden: false, reason: '', error: '', lastOk: 0, home: null, methods: null
  };
  let token = '';
  let hbTimer = null;
  let loginTimer = null;
  let loginId = 0;

  const emit = () => { try { if (onChange) onChange(); } catch (e) { /* ignorieren */ } };
  const set = (patch) => { Object.assign(state, patch); emit(); };

  // ---- Sitzung speichern (Token wenn möglich mit Windows verschlüsselt)
  function persist() {
    if (!token) { storage.save(null); return; }
    let enc = false;
    let value = token;
    try {
      if (safe && safe.isEncryptionAvailable()) { value = safe.encryptString(token).toString('base64'); enc = true; }
    } catch (e) { /* ohne Verschlüsselung speichern */ }
    storage.save({ token: value, enc, user: state.user, admin: state.admin, lastOk: state.lastOk });
  }

  function restore() {
    const s = storage.load();
    if (!s || !s.token) return false;
    try {
      token = s.enc ? safe.decryptString(Buffer.from(s.token, 'base64')) : s.token;
    } catch (e) { token = ''; return false; }
    state.user = s.user || null;
    state.admin = !!s.admin;
    state.lastOk = Number(s.lastOk) || 0;
    if (state.user && state.user.mustChange) state.lastOk = 0;   // muss erst ein neues Passwort setzen
    return !!token;
  }

  function clearSession(patch) {
    token = '';
    persist();
    set(Object.assign({ user: null, admin: false, hidden: false, home: null, lastOk: 0 }, patch || {}));
  }

  async function request(method, route, body, withToken) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (withToken && token) headers.Authorization = 'Bearer ' + token;
    const res = await doFetch(config.workerUrl + route, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000) });
    let json = {};
    try { json = await res.json(); } catch (e) { /* leere Antwort */ }
    return { status: res.status, json };
  }

  // ---- Heartbeat
  async function heartbeat() {
    if (!enabled || !token) return;
    let r;
    try {
      r = await request('POST', '/api/heartbeat', { device: device() }, true);
    } catch (e) {
      if (state.lastOk && Date.now() - state.lastOk <= graceMs()) set({ status: 'offline' });
      else clearSession({ status: 'loggedOut', error: 'offline_too_long' });
      return;
    }
    if (r.status === 200) {
      const j = r.json;
      state.lastOk = Date.now();
      state.user = j.user;
      state.admin = !!j.admin;
      persist();
      set({ status: j.user && j.user.mustChange ? 'mustchange' : 'ok', hidden: !!j.hidden, reason: '', error: '', home: { announcements: j.announcements, online: j.online, onlineCount: j.onlineCount, settings: j.settings, serverTime: j.serverTime, entitlements: j.entitlements || null } });
    } else if (r.status === 403 && r.json.error === 'banned') {
      clearSession({ status: 'banned', reason: r.json.reason || '' });
    } else if (r.status === 401) {
      clearSession({ status: 'loggedOut', error: 'session_expired' });
    } else if (state.lastOk && Date.now() - state.lastOk <= graceMs()) {
      set({ status: 'offline' });   // Server-Fehler oder Begrenzung: Sitzung behalten
    }
  }

  function startTimer() {
    clearInterval(hbTimer);
    hbTimer = setInterval(heartbeat, config.heartbeatSeconds * 1000);
  }

  // ---- Anmelden
  async function startLogin() {
    if (!enabled) return { ok: false, error: 'disabled' };
    cancelLogin(true);
    const id = ++loginId;
    const verifier = b64url(crypto.randomBytes(32));
    const challenge = sha256b64(verifier);
    const st = b64url(crypto.randomBytes(24));
    set({ status: 'waiting', error: '', reason: '' });
    try {
      await openExternal(`${config.workerUrl}/auth/start?state=${st}&challenge=${challenge}`);
    } catch (e) { set({ status: 'loggedOut', error: 'browser_failed' }); return { ok: false, error: 'browser_failed' }; }
    const started = Date.now();
    const tick = async () => {
      if (id !== loginId) return;
      if (Date.now() - started > 5 * 60 * 1000) { set({ status: 'loggedOut', error: 'login_timeout' }); return; }
      try {
        const r = await request('POST', '/auth/poll', { state: st, verifier, device: device() }, false);
        if (id !== loginId) return;
        if (r.status === 200) {
          token = r.json.token;
          state.user = r.json.user;
          state.admin = !!r.json.admin;
          state.lastOk = Date.now();
          persist();
          set({ status: 'ok' });
          startTimer();
          heartbeat();
          return;
        }
        if (r.status === 403 && r.json.error === 'banned') { set({ status: 'banned', reason: r.json.reason || '' }); return; }
        // 404 heißt anfangs nur "der Browser hat die Seite noch nicht geöffnet": zwei Minuten lang weiter warten
        if (r.status === 410 || (r.status === 404 && Date.now() - started > 120000)) { set({ status: 'loggedOut', error: 'login_expired' }); return; }
      } catch (e) { /* kurzzeitig offline: weiter versuchen */ }
      loginTimer = setTimeout(tick, opts.pollMs || 2000);
    };
    loginTimer = setTimeout(tick, opts.pollMs || 2000);
    return { ok: true };
  }

  function cancelLogin(silent) {
    loginId++;
    clearTimeout(loginTimer);
    if (!silent && state.status === 'waiting') set({ status: 'loggedOut', error: '' });
  }

  async function logout() {
    cancelLogin(true);
    if (token) { try { await request('POST', '/api/logout', {}, true); } catch (e) { /* offline: lokal trotzdem abmelden */ } }
    clearInterval(hbTimer);
    clearSession({ status: 'loggedOut', error: '', reason: '' });
  }

  // Welche Anmeldearten der Server erlaubt (öffentlich abrufbar, ohne Anmeldung)
  async function loadMethods() {
    if (!enabled) return;
    try {
      const r = await request('GET', '/auth/methods', undefined, false);
      if (r.status === 200 && r.json && typeof r.json === 'object') {
        set({ methods: { discord: !!r.json.discord, password: !!r.json.password, registration: !!r.json.registration, rules: r.json.rules || null, colors: Array.isArray(r.json.colors) ? r.json.colors : [] } });
      }
    } catch (e) { /* offline: die Oberfläche zeigt dann beide Möglichkeiten */ }
  }

  // Anmelden oder Registrieren mit Benutzername und Passwort. Das Passwort wird nur dafür benutzt und nie gespeichert.
  // Bei einem Fehler ändert sich der Zustand nicht (die eingetippten Werte bleiben im Fenster stehen).
  async function passwordAuth(kind, username, password, displayName) {
    if (!enabled) return { ok: false, error: 'disabled' };
    cancelLogin(true);
    const route = kind === 'register' ? '/auth/register' : '/auth/login';
    const body = { username: String(username).slice(0, 40), password: String(password).slice(0, 200), device: device() };
    if (kind === 'register' && displayName) body.displayName = String(displayName).slice(0, 40);
    let r;
    try { r = await request('POST', route, body, false); } catch (e) { return { ok: false, error: 'unreachable' }; }
    if (r.status === 200 && r.json && r.json.token) {
      token = r.json.token;
      state.user = Object.assign({}, r.json.user, { mustChange: !!r.json.mustChange });
      state.admin = !!r.json.admin;
      state.lastOk = r.json.mustChange ? 0 : Date.now();
      persist();
      set({ status: r.json.mustChange ? 'mustchange' : 'ok', error: '', reason: '' });
      startTimer();
      heartbeat();
      return { ok: true, mustChange: !!r.json.mustChange };
    }
    if (r.status === 403 && r.json.error === 'banned') { set({ status: 'banned', reason: r.json.reason || '' }); return { ok: false, error: 'banned', reason: r.json.reason || '' }; }
    return { ok: false, error: (r.json && r.json.error) || 'error', reason: r.json && r.json.reason, retryIn: r.json && r.json.retryIn };
  }

  async function init() {
    if (!enabled) { emit(); return; }
    loadMethods();
    if (restore()) { set({ status: 'checking' }); startTimer(); await heartbeat(); }
    else set({ status: 'loggedOut' });
  }

  // Aufrufe der Oberfläche (Konto, Verwaltung): nur /api/... mit dem eigenen Token
  async function apiCall(method, route, body) {
    if (!enabled || !token) return { status: 401, json: { error: 'unauthorized' } };
    const badPath = !/^\/api\/[A-Za-z0-9_\-/?=&%.]*$/.test(route) || /\.\.|\/\/|%2e|%2f|%5c/i.test(route);
    if (badPath || !['GET', 'POST', 'PUT', 'DELETE'].includes(method)) return { status: 400, json: { error: 'bad_request' } };
    try {
      const r = await request(method, route, body, true);
      if (r.status === 401) clearSession({ status: 'loggedOut', error: 'session_expired' });
      else if (r.status === 403 && r.json.error === 'banned') clearSession({ status: 'banned', reason: r.json.reason || '' });
      return r;
    } catch (e) { return { status: 0, json: { error: 'unreachable' } }; }
  }

  function stop() { clearInterval(hbTimer); clearTimeout(loginTimer); loginId++; }

  return {
    state, enabled, init, loadMethods, passwordAuth, startLogin, cancelLogin, logout, heartbeat, apiCall, stop,
    // "checking" mit frischer Sitzung gilt schon als erlaubt (kein Flackern beim Start)
    allowed: () => ALLOWED.has(state.status) || (state.status === 'checking' && !!state.lastOk && Date.now() - state.lastOk <= graceMs()),
    isAdmin: () => state.admin && state.status === 'ok'
  };
}

module.exports = { createAuth, ALLOWED };
