'use strict';
// Zugriff auf die Wallhaven-API (ohne Konto und ohne Key).
// Sicherheitsregeln, die hier fest eingebaut sind und von der Oberfläche nicht geändert werden können:
//  - Es werden nur jugendfreie Bilder (SFW) angefragt und zusätzlich jedes Ergebnis geprüft.
//  - Bilder und Vorschaubilder werden nur von den Wallhaven-Servern (https) akzeptiert.
//  - Höchstens 40 API-Aufrufe pro Minute (Wallhaven erlaubt 45), Ergebnisse werden zwischengespeichert.
const fs = require('fs');
const { pipeline } = require('stream/promises');
const { Readable, Transform } = require('stream');

const API = 'https://wallhaven.cc/api/v1';
const SORTS = ['toplist', 'date_added', 'relevance', 'random', 'views', 'favorites'];
const RANGES = ['1d', '3d', '1w', '1M', '3M', '6M', '1y'];
const MAX_PER_MINUTE = 40;
const CACHE_MS = 10 * 60 * 1000;
const CACHE_MAX = 60;
const KNOWN_MAX = 500;
const ID_RE = /^[a-z0-9]{4,10}$/i;

class WallhavenError extends Error {
  constructor(code, message, extra) {
    super(message);
    this.code = code;
    Object.assign(this, extra || {});
  }
}

function hostOk(url, hosts) {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && hosts.includes(u.hostname);
  } catch (e) { return false; }
}

function clean(p) {
  p = p || {};
  const cats = /^[01]{3}$/.test(String(p.cats)) && p.cats !== '000' ? String(p.cats) : '111';
  const atleast = /^\d{3,5}x\d{3,5}$/.test(String(p.atleast || '')) ? String(p.atleast) : '';
  return {
    q: String(p.q || '').trim().slice(0, 100),
    categories: cats,
    sorting: SORTS.includes(p.sort) ? p.sort : 'toplist',
    range: RANGES.includes(p.range) ? p.range : '1M',
    atleast,
    page: Math.min(1000, Math.max(1, parseInt(p.page, 10) || 1)),
    seed: /^[A-Za-z0-9]{6}$/.test(String(p.seed || '')) ? String(p.seed) : ''
  };
}

// Nimmt nur die Felder, die Wallmax braucht, und verwirft alles Unpassende.
function slim(d) {
  if (!d || typeof d.id !== 'string' || !ID_RE.test(d.id)) return null;
  if (d.purity !== 'sfw') return null;
  if (!hostOk(d.path, ['w.wallhaven.cc'])) return null;
  const th = d.thumbs || {};
  const thumb = hostOk(th.large, ['th.wallhaven.cc']) ? th.large : null;
  if (!thumb) return null;
  return {
    id: d.id,
    thumb,
    preview: hostOk(th.original, ['th.wallhaven.cc']) ? th.original : thumb,
    path: d.path,
    w: Number(d.dimension_x) || 0,
    h: Number(d.dimension_y) || 0,
    res: String(d.resolution || '').slice(0, 20),
    views: Number(d.views) || 0,
    favorites: Number(d.favorites) || 0,
    size: Number(d.file_size) || 0,
    category: String(d.category || '').slice(0, 20),
    url: 'https://wallhaven.cc/w/' + d.id
  };
}

const publicItem = (i) => ({
  id: i.id, thumb: i.thumb, preview: i.preview, w: i.w, h: i.h, res: i.res,
  views: i.views, favorites: i.favorites, size: i.size, category: i.category, url: i.url
});

function createClient(opts) {
  opts = opts || {};
  const doFetch = opts.fetch || ((...a) => globalThis.fetch(...a));
  const now = opts.now || (() => Date.now());
  const calls = [];
  const cache = new Map();
  const known = new Map();

  function limit() {
    const t = now();
    while (calls.length && t - calls[0] > 60000) calls.shift();
    if (calls.length >= MAX_PER_MINUTE) {
      throw new WallhavenError('rate', 'Zu viele Anfragen.', { retryIn: Math.max(1, Math.ceil((60000 - (t - calls[0])) / 1000)) });
    }
    calls.push(t);
  }

  async function api(pathAndQuery) {
    limit();
    let res;
    try {
      res = await doFetch(API + pathAndQuery, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    } catch (e) {
      throw new WallhavenError('network', 'Keine Verbindung zu Wallhaven. Prüfe dein Internet.');
    }
    if (res.status === 429) throw new WallhavenError('rate', 'Zu viele Anfragen.', { retryIn: 60 });
    if (res.status === 404) throw new WallhavenError('notfound', 'Dieses Wallpaper gibt es nicht mehr.');
    if (!res.ok) throw new WallhavenError('http', 'Wallhaven antwortet mit Fehler ' + res.status + '.');
    try { return await res.json(); } catch (e) { throw new WallhavenError('format', 'Unerwartete Antwort von Wallhaven.'); }
  }

  function remember(item) {
    known.set(item.id, item);
    if (known.size > KNOWN_MAX) known.delete(known.keys().next().value);
  }

  async function search(raw) {
    const p = clean(raw);
    const qs = new URLSearchParams();
    if (p.q) qs.set('q', p.q);
    qs.set('categories', p.categories);
    qs.set('purity', '100');                   // nur SFW, nicht änderbar
    qs.set('sorting', p.sorting);
    qs.set('order', 'desc');
    if (p.sorting === 'toplist') qs.set('topRange', p.range);
    if (p.atleast) qs.set('atleast', p.atleast);
    if (p.sorting === 'random' && p.seed) qs.set('seed', p.seed);
    qs.set('page', String(p.page));
    const key = qs.toString();

    const hit = cache.get(key);
    if (hit && now() - hit.t < CACHE_MS) return Object.assign({}, hit.value, { cached: true });

    const json = await api('/search?' + key);
    const items = (Array.isArray(json && json.data) ? json.data : []).map(slim).filter(Boolean);
    items.forEach(remember);
    const m = (json && json.meta) || {};
    const value = {
      items: items.map(publicItem),
      meta: { page: Number(m.current_page) || p.page, last: Math.max(1, Number(m.last_page) || 1), total: Number(m.total) || 0 }
    };
    cache.set(key, { t: now(), value });
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return value;
  }

  async function resolve(id) {
    id = String(id || '');
    if (!ID_RE.test(id)) throw new WallhavenError('notfound', 'Ungültige Wallpaper-ID.');
    if (known.has(id)) return known.get(id);
    const json = await api('/w/' + id);
    const item = slim(json && json.data);
    if (!item) throw new WallhavenError('notfound', 'Dieses Wallpaper ist nicht verfügbar.');
    remember(item);
    return item;
  }

  async function download(item, dest, maxBytes) {
    maxBytes = maxBytes || 150 * 1024 * 1024;
    if (!hostOk(item.path, ['w.wallhaven.cc'])) throw new WallhavenError('format', 'Ungültige Bildadresse.');
    let res;
    try {
      res = await doFetch(item.path, { signal: AbortSignal.timeout(120000) });
    } catch (e) {
      throw new WallhavenError('network', 'Das Bild konnte nicht geladen werden. Prüfe dein Internet.');
    }
    if (!res.ok || !res.body) throw new WallhavenError('http', 'Das Bild konnte nicht geladen werden (Fehler ' + res.status + ').');
    if (!/^image\//i.test(String(res.headers.get('content-type') || ''))) throw new WallhavenError('format', 'Wallhaven hat kein Bild geliefert.');
    if (Number(res.headers.get('content-length') || 0) > maxBytes) throw new WallhavenError('size', 'Das Bild ist zu groß.');
    let n = 0;
    const counter = new Transform({
      transform(chunk, _enc, cb) {
        n += chunk.length;
        if (n > maxBytes) return cb(new WallhavenError('size', 'Das Bild ist zu groß.'));
        cb(null, chunk);
      }
    });
    await pipeline(Readable.fromWeb(res.body), counter, fs.createWriteStream(dest));
    if (!n) throw new WallhavenError('format', 'Das Bild ist leer.');
    return n;
  }

  return { search, resolve, download };
}

module.exports = { createClient, WallhavenError, clean, slim };
