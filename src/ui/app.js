'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let S = null;                // Zustand vom Hauptprozess
let page = 'home';
let filter = 'all';
let query = '';
let pending = {};
let pendingTimer = null;

// ------------------------------------------------------------------ Icons
const fl = (d) => `<svg viewBox="0 0 24 24" class="fl"><path d="${d}"/></svg>`;
const ln = (d) => `<svg viewBox="0 0 24 24" class="ln">${d}</svg>`;
const ICON = {
  prev: fl('M7 6h2v12H7zM20 6v12L10 12z'),
  next: fl('M15 6h2v12h-2zM4 6l10 6L4 18z'),
  play: fl('M7 5v14l12-7z'),
  pause: fl('M7 5h4v14H7zM13 5h4v14h-4z'),
  vol: fl('M4 9v6h4l5 4V5L8 9zM16 9.5a4 4 0 010 5M18.5 7a7.5 7.5 0 010 10'),
  mute: ln('<path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/>'),
  star: fl('M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z'),
  edit: ln('<path d="M4 20h4L19 9l-4-4L4 16z"/>'),
  share: ln('<path d="M12 15V4M8 8l4-4 4 4"/><path d="M5 14v5h14v-5"/>'),
  cursor: ln('<path d="M5 3l14 8-6 2-3 6z"/>'),
  home: ln('<path d="M4 11l8-7 8 7v9a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1z"/>'),
  widget: ln('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="4" rx="1.5"/><rect x="13" y="11" width="7" height="9" rx="1.5"/><rect x="4" y="14" width="7" height="6" rx="1.5"/>'),
  search: ln('<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>'),
  down: ln('<path d="M12 4v11M8 11l4 4 4-4"/><path d="M5 19h14"/>'),
  link: ln('<path d="M14 5h5v5M19 5l-8 8"/><path d="M17 14v4a1 1 0 01-1 1H6a1 1 0 01-1-1V8a1 1 0 011-1h4"/>'),
  check: ln('<path d="M5 12l5 5 9-10"/>'),
  trash: ln('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'),
  grid: ln('<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>'),
  look: ln('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>'),
  auto: ln('<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>'),
  profile: ln('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.4-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 14.8c1.8.8 3 2.6 3.5 5.2"/>'),
  gear: ln('<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/>'),
  image: ln('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.8"/><path d="M4 18l5-5 4 4 3-3 4 4"/>'),
  video: ln('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5v5l4.5-2.5z"/>'),
  audio: ln('<path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2.2"/><circle cx="17" cy="16" r="2.2"/>'),
  html: ln('<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>')
};
const TYPE_LABEL = { image: 'Bild', gif: 'GIF', video: 'Video', audio: 'Audio', html: 'HTML' };
const TYPE_ICON = { image: 'image', gif: 'image', video: 'video', audio: 'audio', html: 'html' };
const TIER_LABEL = { free: 'Free', go: 'Go', go_plus: 'Go Plus', ultimate: 'Ultimate' };
const capText = (n) => n < 0 ? 'unbegrenzt' : String(n);
const BUILTIN_FONTS = ['Segoe UI', 'Bahnschrift', 'Cascadia Mono', 'Consolas', 'Arial Black', 'Impact', 'Georgia', 'Trebuchet MS', 'Verdana', 'Courier New', 'Times New Roman'];

// ---------------------------------------------------------------- Helfer
function getPath(o, p) { return p.split('.').reduce((a, k) => (a == null ? a : a[k]), o); }
function setPath(o, p, v) {
  const keys = p.split('.');
  const last = keys.pop();
  const t = keys.reduce((a, k) => a[k], o);
  t[last] = v;
}
function nested(p, v) {
  const keys = p.split('.');
  const out = {};
  let cur = out;
  keys.forEach((k, i) => { if (i === keys.length - 1) cur[k] = v; else { cur[k] = {}; cur = cur[k]; } });
  return out;
}
function mergeInto(t, s) {
  for (const k of Object.keys(s)) {
    if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k]) && t[k] && typeof t[k] === 'object') mergeInto(t[k], s[k]);
    else t[k] = s[k];
  }
}
function queue(patch) {
  mergeInto(pending, patch);
  clearTimeout(pendingTimer);
  pendingTimer = setTimeout(() => {
    const p = pending;
    pending = {};
    pendingTimer = null;
    window.wm.setSettings(p);
  }, 120);
}
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('show'), 2600);
}
function askDialog(message, value, withInput) {
  return new Promise((resolve) => {
    const dlg = $('#dlg');
    const input = $('#dlg-input');
    $('#dlg-msg').textContent = message;
    input.style.display = withInput ? '' : 'none';
    input.value = value || '';
    const done = (v) => { dlg.close(); $('#dlg-ok').onclick = null; $('#dlg-cancel').onclick = null; resolve(v); };
    $('#dlg-ok').onclick = () => done(withInput ? input.value.trim() : true);
    $('#dlg-cancel').onclick = () => done(null);
    dlg.oncancel = () => resolve(null);
    dlg.showModal();
    if (withInput) { input.focus(); input.select(); }
  });
}

// ------------------------------------------------------- Bausteine für Seiten
const sw = (path, label, hint, rerender) => `
  <div class="row"><div class="lbl">${label}${hint ? `<div class="hint">${hint}</div>` : ''}</div>
  <label class="switch"><input type="checkbox" data-set="${path}" data-kind="bool"${rerender ? ' data-rerender="1"' : ''} ${getPath(S.settings, path) ? 'checked' : ''}><span></span></label></div>`;

const rng = (path, label, min, max, step, unit, hint) => {
  const v = getPath(S.settings, path);
  return `<div class="row"><div class="lbl">${label}${hint ? `<div class="hint">${hint}</div>` : ''}</div>
  <div class="ctl"><input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-set="${path}" data-kind="num" data-unit="${unit}">
  <span class="val" id="out-${path.replace(/\./g, '-')}">${v}${unit}</span></div></div>`;
};

const sel = (path, label, options, hint, rerender) => {
  const v = getPath(S.settings, path);
  return `<div class="row"><div class="lbl">${label}${hint ? `<div class="hint">${hint}</div>` : ''}</div>
  <select data-set="${path}" data-kind="str"${rerender ? ' data-rerender="1"' : ''}>${options.map(([val, text]) => `<option value="${esc(val)}"${String(v) === String(val) ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select></div>`;
};

const txt = (path, label, hint, ph, cls) => `
  <div class="row"><div class="lbl">${label}${hint ? `<div class="hint">${hint}</div>` : ''}</div>
  <input type="text" class="${cls || 'wide'}" data-set="${path}" data-kind="str" value="${esc(getPath(S.settings, path))}" placeholder="${esc(ph || '')}" spellcheck="false"></div>`;

const seg = (action, items, current) => `<div class="seg">${items.map(([v, t]) => `<button data-act="${action}" data-v="${v}" class="${current === v ? 'on' : ''}">${t}</button>`).join('')}</div>`;

// ----------------------------------------------------------------- Seiten
function pageLibrary() {
  const filters = [['all', 'Alle'], ['image', 'Bilder'], ['video', 'Videos'], ['gif', 'GIFs'], ['html', 'HTML'], ['audio', 'Audio'], ['fav', 'Favoriten']];
  const list = S.library.filter((i) => (filter === 'all' || (filter === 'fav' ? i.fav : i.type === filter)) && i.name.toLowerCase().includes(query.toLowerCase()));
  let body;
  if (!S.library.length) {
    body = `<div class="empty"><b>Noch keine Wallpaper</b>Zieh Bilder, Videos, GIFs, HTML-Seiten, MP3s oder .wallmax-Dateien in dieses Fenster, oder klick auf „Hinzufügen“.</div>`;
  } else if (!list.length) {
    body = `<div class="empty"><b>Nichts gefunden</b>Passe den Filter oder die Suche an.</div>`;
  } else {
    body = `<div class="grid">${list.map((i) => {
      const src = i.thumb || (i.type === 'image' || i.type === 'gif' ? i.url : null);
      const thumb = src ? `<img src="${esc(src)}" alt="" loading="lazy" data-thumb="${i.id}">` : ICON[TYPE_ICON[i.type]];
      return `<div class="card${S.current.default === i.id ? ' on' : ''}${i.missing ? ' missing' : ''}" data-act="apply" data-id="${i.id}" tabindex="0">
        <div class="thumb" data-tid="${i.id}">${thumb}</div>
        ${i.fav ? `<div class="favdot">${ICON.star}</div>` : ''}
        <div class="cardbtns">
          <button class="fav${i.fav ? ' on' : ''}" data-act="fav" data-id="${i.id}" aria-label="Favorit">${ICON.star}</button>
          ${i.wh ? `<button data-act="whopen" data-wid="${i.wh}" aria-label="Auf Wallhaven ansehen">${ICON.link}</button>` : `<button data-act="export" data-id="${i.id}" aria-label="Exportieren"${i.missing ? ' disabled' : ''}>${ICON.share}</button>`}
          <button data-act="rename" data-id="${i.id}" aria-label="Umbenennen">${ICON.edit}</button>
          <button data-act="remove" data-id="${i.id}" aria-label="Entfernen">${ICON.trash}</button>
        </div>
        <div class="meta"><span class="name" title="${esc(i.name)}">${esc(i.name)}</span><span class="type">${i.missing ? 'fehlt' : (i.wh ? 'Wallhaven' : TYPE_LABEL[i.type])}</span></div>
      </div>`;
    }).join('')}</div>`;
  }
  const wallpaperLimit = S.entitlements && S.entitlements.limits ? S.entitlements.limits.wallpapers : 10;
  return `<h1>Bibliothek</h1><p class="sub">${S.library.length} von ${capText(wallpaperLimit)} Wallpapern in deiner Bibliothek · ${esc(TIER_LABEL[S.entitlements && S.entitlements.tier] || 'Free')}. Klick auf ein Wallpaper, um es zu aktivieren. Mit dem Pfeil-Symbol exportierst du es als <code>.wallmax</code>-Datei, solche Dateien kannst du über „Hinzufügen“ oder per Drag &amp; Drop importieren.</p>
  <div class="toolbar">
    <button class="btn primary" data-act="add">Hinzufügen</button>
    <div class="chips">${filters.map(([v, t]) => `<button class="chip${filter === v ? ' on' : ''}" data-act="filter" data-v="${v}">${t}</button>`).join('')}</div>
    <span class="grow"></span>
    <input type="search" id="search" placeholder="Suchen" value="${esc(query)}" style="width:180px">
  </div>${body}`;
}

function pageLook() {
  const s = S.settings;
  const c = s.clock;
  const posBtns = Object.entries(CLOCK_PRESETS).map(([p, [px, py]]) => `<button data-act="clockpos" data-v="${p}" class="${Math.round(c.x) === px && Math.round(c.y) === py ? 'on' : ''}" aria-label="Position ${p}"></button>`).join('');
  const prim = S.displays.find((d) => d.primary) || S.displays[0];
  const aspect = prim ? `${prim.w} / ${prim.h}` : '16 / 9';
  const curItem = S.library.find((i) => i.id === S.current.default);
  const bgSrc = curItem && (curItem.thumb || (curItem.type === 'image' || curItem.type === 'gif' ? curItem.url : null));
  const fontOpts = [...BUILTIN_FONTS, ...S.fonts.map((f) => f.name)].map((n) => [n, n]);
  const customFonts = S.fonts.length
    ? S.fonts.map((f) => `<div class="row"><div class="lbl">${esc(f.name)}</div><button class="btn small danger" data-act="fontRemove" data-name="${esc(f.name)}">Entfernen</button></div>`).join('')
    : '';
  const monOpts = [['all', 'Auf allen Monitoren'], ['primary', 'Nur auf dem Hauptmonitor'], ...S.displays.map((d, n) => [String(d.id), 'Nur auf Monitor ' + (n + 1)])];
  const clockRows = c.enabled ? `
    <div class="row"><div class="lbl">Anzeige</div>${seg('clockshow', [['both', 'Uhrzeit und Datum'], ['time', 'Nur Uhrzeit'], ['date', 'Nur Datum']], c.show)}</div>
    ${S.displays.length > 1 ? sel('clock.monitor', 'Monitore', monOpts, 'Auf welchem Bildschirm Uhrzeit und Datum erscheinen.') : ''}
    ${sel('clock.lang', 'Sprache', [['de', 'Deutsch'], ['en', 'English']])}
    ${sw('clock.h24', '24-Stunden-Format')}
    ${sw('clock.seconds', 'Sekunden anzeigen', 'Im Sparmodus werden Sekunden ausgeblendet.')}
    ${sel('clock.dateFormat', 'Datumsformat', [['long', 'Ausgeschrieben (Samstag, 14. November 2026)'], ['short', 'Kurz (14.11.2026)']])}
    <div class="row"><div class="lbl">Position<div class="hint">Zieh die Uhr in der Vorschau an die gewünschte Stelle. Mit den Pfeiltasten verschiebst du sie fein, mit Umschalt grob.</div></div><div class="posgrid">${posBtns}</div></div>
    <div class="stagewrap"><div class="stage" id="clockstage" style="aspect-ratio:${aspect}">
      ${bgSrc ? `<div class="stagebg" style="background-image:url('${esc(bgSrc)}')"></div>` : ''}
      <div class="clockprev" id="clockprev" tabindex="0" role="group" aria-label="Uhr, verschiebbar"><div class="t"></div><div class="d"></div></div>
    </div></div>
    <div class="row"><div class="lbl">Schriftart</div><div class="ctl">
      <select data-set="clock.font" data-kind="str">${fontOpts.map(([v, t]) => `<option value="${esc(v)}"${c.font === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <button class="btn" data-act="fontAdd">Eigene hinzufügen</button></div></div>
    ${sel('clock.weight', 'Schriftstärke', [['200', 'Dünn'], ['300', 'Leicht'], ['400', 'Normal'], ['600', 'Halbfett'], ['800', 'Fett']])}
    ${rng('clock.size', 'Größe', 30, 400, 2, '')}
    <div class="row"><div class="lbl">Farbe</div><input type="color" data-set="clock.color" data-kind="str" value="${esc(c.color)}"></div>
    ${rng('clock.opacity', 'Deckkraft', 10, 100, 1, '%')}
    ${sw('clock.shadow', 'Schatten', 'Macht die Schrift auf hellen Hintergründen lesbarer.')}
    ` : '';
  return `<h1>Anzeige</h1><p class="sub">So sieht dein Wallpaper aus.</p>
  <h2>Ton</h2><div class="panel">
    ${rng('volume', 'Lautstärke', 0, 100, 1, '%', 'Gilt für Video- und Audio-Wallpaper. HTML-Wallpaper steuern ihren Ton selbst.')}
    ${sw('muted', 'Stumm')}
    ${sw('loop', 'Wiederholen', 'Video und Audio starten am Ende von vorn.')}
  </div>
  <h2>Bildanpassung</h2><div class="panel"><div class="row"><div class="lbl">Bild und Video einpassen</div>${seg('fit', [['cover', 'Füllen'], ['contain', 'Anpassen'], ['fill', 'Strecken']], s.fit)}</div></div>
  <h2>Filter</h2><div class="panel">
    ${sw('filters.gray', 'Schwarz-Weiß')}
    ${rng('filters.blur', 'Unschärfe', 0, 20, 1, ' px')}
    ${rng('filters.brightness', 'Helligkeit', 30, 150, 1, '%')}
    ${rng('filters.contrast', 'Kontrast', 50, 150, 1, '%')}
    ${rng('filters.vignette', 'Vignette', 0, 100, 1, '%', 'Dunkelt die Ränder ab.')}
  </div>
  <p class="sub" style="margin-top:8px">Mit Filtern, Effekten, Uhr oder Widgets läuft ein Bild als Wallpaper-Fenster statt als normales Windows-Hintergrundbild und braucht dadurch etwas mehr Speicher.</p>
  <h2>Effekte</h2><div class="panel">
    ${sw('fx.rain', 'Regen')}
    ${sw('fx.snow', 'Schnee')}
    ${sw('fx.stars', 'Sterne')}
    ${sw('fx.grain', 'Filmkorn')}
    ${sw('fx.scanlines', 'Scanlines')}
    ${sw('fx.glitch', 'Glitch', 'Kurze Bildstörungen in zufälligen Abständen.')}
    ${rng('fx.intensity', 'Stärke', 10, 100, 1, '%', 'Mehr Teilchen und häufigerer Glitch.')}
  </div>
  <p class="sub" style="margin-top:8px">Effekte brauchen etwas Grafikleistung und pausieren wie das Wallpaper. Im Sparmodus sind Regen, Schnee, Sterne und Glitch aus.</p>
  <h2>Maus</h2><div class="panel">
    ${sw('mouse.parallax', 'Parallax: Das Wallpaper bewegt sich leicht mit der Maus', 'Für Bilder, GIFs und Videos.')}
    ${rng('mouse.strength', 'Stärke', 5, 100, 1, '%')}
    ${sw('mouse.html', 'Mausposition an HTML-Wallpaper senden', 'Die Seite bekommt Nachrichten der Form { wallmax: "mouse", x, y, w, h } (x und y von 0 bis 1) über window.addEventListener("message", ...).')}
  </div>
  <h2>Uhrzeit und Datum</h2><div class="panel">
    ${sw('clock.enabled', 'Auf dem Wallpaper anzeigen', '', true)}${clockRows}
    ${customFonts}
  </div>`;
}

const CITIES = [['berlin', 'Berlin', 52.52, 13.405], ['hamburg', 'Hamburg', 53.551, 9.994], ['muenchen', 'München', 48.137, 11.575], ['koeln', 'Köln', 50.938, 6.96],
  ['frankfurt', 'Frankfurt am Main', 50.11, 8.682], ['stuttgart', 'Stuttgart', 48.776, 9.183], ['duesseldorf', 'Düsseldorf', 51.228, 6.774], ['leipzig', 'Leipzig', 51.34, 12.375],
  ['dresden', 'Dresden', 51.05, 13.738], ['hannover', 'Hannover', 52.376, 9.732], ['bremen', 'Bremen', 53.079, 8.802], ['nuernberg', 'Nürnberg', 49.452, 11.077],
  ['dortmund', 'Dortmund', 51.514, 7.468], ['essen', 'Essen', 51.456, 7.012], ['wolfsburg', 'Wolfsburg', 52.423, 10.787], ['wien', 'Wien', 48.208, 16.373], ['zuerich', 'Zürich', 47.377, 8.541]];

const wallSelect = (path, label) => {
  const v = getPath(S.settings, path);
  return `<div class="row"><div class="lbl">${label}</div><select data-set="${path}" data-kind="str"><option value="">Kein Wallpaper</option>${S.library.map((i) => `<option value="${i.id}"${v === i.id ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select></div>`;
};

function pageAuto() {
  const s = S.settings;
  const items = S.library.map((i) => [i.id, i.name]);
  const rules = s.schedule.rules.map((r, n) => `
    <div class="rule">
      <span>Von</span><input type="time" data-rule="${n}:from" value="${esc(r.from)}">
      <span>bis</span><input type="time" data-rule="${n}:to" value="${esc(r.to)}">
      <select data-rule="${n}:wallpaperId">${items.map(([v, t]) => `<option value="${v}"${r.wallpaperId === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>
      <button class="btn small danger" data-act="ruleDel" data-n="${n}">Entfernen</button>
    </div>`).join('');
  return `<h1>Automatik</h1><p class="sub">Wallpaper wechseln lassen.</p>
  <h2>Slideshow</h2><div class="panel">
    ${sw('slideshow.enabled', 'Wallpaper automatisch wechseln')}
    ${rng('slideshow.minutes', 'Wechsel alle', 1, 120, 1, ' min')}
    ${sw('slideshow.shuffle', 'Zufällige Reihenfolge')}
    ${sel('slideshow.source', 'Aus', [['all', 'Der ganzen Bibliothek'], ['favs', 'Nur Favoriten']])}
  </div>
  <h2>Zeitplan</h2><div class="panel">
    ${sw('schedule.enabled', 'Zeitplan verwenden', 'Während eine Regel passt, wechselt die Slideshow nicht.')}
    ${rules || ''}
    <div class="row"><div class="lbl">${S.library.length ? 'Neue Regel' : 'Füge zuerst Wallpaper zur Bibliothek hinzu.'}</div>
      <button class="btn" data-act="ruleAdd"${S.library.length ? '' : ' disabled'}>Regel hinzufügen</button></div>
  </div>
  <h2>Tag und Nacht</h2><div class="panel">
    ${sw('daynight.enabled', 'Wallpaper nach Tageszeit wechseln', 'Ein aktiver Zeitplan hat Vorrang, die Slideshow pausiert dabei.', true)}
    ${s.daynight.enabled ? `
      ${sel('daynight.mode', 'Wechsel nach', [['theme', 'Windows-Design (hell oder dunkel)'], ['sun', 'Sonnenaufgang und Sonnenuntergang']], '', true)}
      ${wallSelect('daynight.dayId', 'Am Tag (helles Design)')}
      ${wallSelect('daynight.nightId', 'In der Nacht (dunkles Design)')}
      <div class="row"><div class="lbl">Jetzt<div class="hint">${s.daynight.mode === 'sun'
        ? `Sonnenaufgang ${S.sun.sunrise || 'keiner'}, Sonnenuntergang ${S.sun.sunset || 'keiner'}. Gerade ist es ${S.sun.day ? 'Tag' : 'Nacht'}.`
        : `Windows ist gerade im ${S.themeDark ? 'dunklen' : 'hellen'} Design.`}</div></div></div>` : ''}
  </div>
  <h2>Standort</h2><div class="panel">
    <div class="row"><div class="lbl">Ort<div class="hint">Für die Sonnenzeiten (werden auf deinem PC berechnet) und das Wetter-Widget. Nur beim Wetter-Widget gehen die Koordinaten, auf drei Stellen gerundet, an open-meteo.com.</div></div>
      <select data-city="1">${CITIES.map(([id, name]) => `<option value="${id}"${s.location.city === id ? ' selected' : ''}>${name}</option>`).join('')}<option value="custom"${s.location.city === 'custom' ? ' selected' : ''}>Eigene Koordinaten</option></select></div>
    ${s.location.city === 'custom' ? `<div class="row"><div class="lbl">Breitengrad und Längengrad</div><div class="ctl">
      <input type="number" step="0.001" min="-90" max="90" data-set="location.lat" data-kind="num" value="${s.location.lat}">
      <input type="number" step="0.001" min="-180" max="180" data-set="location.lon" data-kind="num" value="${s.location.lon}"></div></div>` : ''}
  </div>`;
}

const UPDATE_TEXT = {
  idle: 'Noch nicht geprüft', checking: 'Suche nach Updates …', none: 'Du hast die neueste Version',
  dev: 'Updates laufen nur in der installierten Version', ready: 'Update bereit'
};

function pageSettings() {
  const s = S.settings;
  const mons = s.perMonitor ? S.displays.map((d) => `
    <div class="row"><div class="lbl">${esc(d.label)}<div class="hint">${(S.current.monitors[d.id] || S.current.default) ? 'Wallpaper zugewiesen' : 'Kein Wallpaper aktiv'}</div></div><div class="ctl">
    <select data-mon="${d.id}"><option value="">Kein Wallpaper</option>${S.library.map((i) => `<option value="${i.id}"${(S.current.monitors[d.id] || S.current.default) === i.id ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select>
    <button class="btn small" data-act="reinitializeMonitor" data-id="${d.id}">Neu initialisieren</button></div></div>`).join('') : '';
  const hk = S.hotkeyErrors.length ? `<div class="row"><div class="lbl" style="color:#ff8a3d">Diese Kürzel konnten nicht registriert werden: ${S.hotkeyErrors.map((k) => ({ next: 'Weiter', prev: 'Zurück', pause: 'Pause', mute: 'Stumm' }[k])).join(', ')}.</div></div>` : '';
  const dStat = { off: 'Aus', connecting: 'Verbindet …', connected: 'Verbunden', error: 'Nicht verbunden (Discord läuft nicht oder die ID stimmt nicht)' }[S.discord];
  let upd = UPDATE_TEXT[S.update.state] || '';
  if (S.update.state === 'downloading') upd = `Lade Version ${esc(S.update.version || '')} (${S.update.percent || 0} %)`;
  if (S.update.state === 'ready') upd = `Version ${esc(S.update.version || '')} ist bereit`;
  if (S.update.state === 'error') upd = 'Prüfung fehlgeschlagen: ' + esc(S.update.message || '');
  return `<h1>Einstellungen</h1><p class="sub">Wallmax ${esc(S.version)}</p>
  <h2>Oberfläche</h2><div class="panel">
    <div class="row"><div class="lbl">Sprache<div class="hint">Gilt für die ganze App und wird im Profil gespeichert.</div></div><div class="seg" data-nt><button class="${s.lang !== 'en' ? 'on' : ''}" data-act="lang" data-l="de">Deutsch</button><button class="${s.lang === 'en' ? 'on' : ''}" data-act="lang" data-l="en">English</button></div></div>
    ${sw('ui.blur', 'Glas-Effekt', 'Unschärfe hinter den Flächen. Auf einem schwachen PC kannst du sie abschalten.')}
    ${sw('ui.motion', 'Bewegter Hintergrund', 'Langsam wandernde Lichtflecken hinter der Oberfläche.')}</div>
  <h2>Wetter</h2><div class="panel">
    ${sw('ui.weather.effects', 'Wetter-Effekte in der App', 'Zeigt Regen, Schnee, Gewitter, Sonne, Wolken, Nebel oder Sterne hinter der Oberfläche, passend zum echten Wetter an deinem Ort. Sparsam und jederzeit abschaltbar.')}
    <div class="row"><div class="lbl">Ort<div class="hint" id="wxplace">${esc(placeName())}</div></div><div class="ctl"><input type="text" id="wx-q" placeholder="Stadt suchen" maxlength="60" spellcheck="false"><button class="btn" data-act="geoSearch">Suchen</button></div></div>
    <div class="wxres" id="wxres">${wxResultsHtml()}</div>
    ${sel('ui.weather.unit', 'Temperatur', [['c', '°C (Celsius)'], ['f', '°F (Fahrenheit)']])}
    ${sel('ui.weather.interval', 'Aktualisieren alle', [['10', '10 Minuten'], ['30', '30 Minuten'], ['60', '1 Stunde'], ['120', '2 Stunden']])}
    <div class="row"><div class="lbl">Aktuell<div class="hint" id="wxnow">${esc(weatherNowText())}</div></div><button class="btn" data-act="wxRefresh">Jetzt aktualisieren</button></div>
    <div class="row"><div class="lbl">Effekte ausprobieren<div class="hint">Zeigt den Effekt, ohne dein echtes Wetter zu ändern. Beim Wechsel der Seite ist wieder das echte Wetter aktiv.</div></div>
      <div class="chips">${[['', 'Echtes Wetter'], ['rain', 'Regen'], ['snow', 'Schnee'], ['storm', 'Gewitter'], ['sun', 'Sonne'], ['night', 'Nacht'], ['cloud', 'Wolken'], ['fog', 'Nebel']].map(([v, t]) => `<button class="chip${wxs.preview === v ? ' on' : ''}" data-act="wxPreview" data-v="${v}">${t}</button>`).join('')}</div></div>
    <div class="row"><div class="lbl hint">Die Ortssuche und das Wetter kommen von Open-Meteo.com. Dabei geht nur der Suchbegriff oder der auf drei Stellen gerundete Standort dorthin.</div></div>
  </div>
  <h2>Spiele und Sparen</h2><div class="panel">
    ${sel('gameMode', 'Bei Vollbild-Apps und Spielen', [['pause', 'Wallpaper pausieren'], ['mute', 'Nur Ton stummschalten'], ['off', 'Nichts tun']])}
    ${sw('pauseOnMaximized', 'Pausieren, wenn ein Fenster maximiert ist', 'Spart Leistung, solange du den Desktop nicht siehst.')}
    ${sw('pauseOnBattery', 'Im Akkubetrieb pausieren')}
    ${sw('pauseOnLock', 'Bei gesperrtem PC pausieren')}
    ${sw('saver', 'Sparmodus', 'Pausiert bei maximierten Fenstern, schaltet den Audio-Visualizer aus und blendet Sekunden aus.')}
  </div>
  <h2>Start</h2><div class="panel">
    ${sw('autostart', 'Mit Windows starten', S.packaged ? '' : 'Funktioniert nur in der installierten Version.')}
    ${sw('startHidden', 'Beim Start im Tray bleiben', 'Das Fenster öffnet sich dann nicht von selbst.')}
  </div>
  <h2>Monitore</h2><div class="panel">
    ${sw('perMonitor', 'Pro Monitor ein eigenes Wallpaper', '', true)}${S.displays.length > 1 ? sw('panorama', 'Ein Wallpaper über alle Monitore (Panorama)', 'Das Bild wird über alle Bildschirme gespannt. Bei Videos können die Monitore leicht auseinanderlaufen.', true) : ''}${mons}
  </div>
  <h2>Taskleiste</h2><div class="panel">
    ${S.win32 ? '' : '<div class="row"><div class="lbl">Nur unter Windows verfügbar.</div></div>'}
    ${S.win32 && S.winBuild >= 22621 ? `<div class="row"><div class="lbl" style="color:#ff8a3d">Dein Windows (Build ${S.winBuild}) zeichnet die Taskleiste selbst. Diese Methode hat dort meistens keine sichtbare Wirkung, auch wenn Wallmax keinen Fehler meldet.<div class="hint">Für Windows 11 ab 22H2 empfehle ich das kostenlose Programm TranslucentTB. Es läuft problemlos neben Wallmax.</div></div><button class="btn" data-act="openUrl" data-url="https://github.com/TranslucentTB/TranslucentTB/releases/latest">TranslucentTB öffnen</button></div>` : ''}
    ${sel('taskbar.style', 'Stil der Taskleiste', [['off', 'Aus (Windows-Standard)'], ['clear', 'Durchsichtig'], ['blur', 'Unschärfe'], ['acrylic', 'Acryl (Milchglas)'], ['dim', 'Abgedunkelt']])}
    ${rng('taskbar.opacity', 'Stärke', 0, 100, 1, '%', 'Wie stark die Taskleiste getönt oder abgedunkelt wird.')}
    <div class="row"><div class="lbl">Farbe der Tönung<div class="hint">Gilt für Unschärfe, Acryl und Abgedunkelt.</div></div><input type="color" data-set="taskbar.color" data-kind="str" value="${esc((S.settings.taskbar && S.settings.taskbar.color) || '#000000')}"></div>
    ${S.taskbarStatus && !S.taskbarStatus.ok ? `<div class="row"><div class="lbl" style="color:#ff8a3d">Die Taskleiste konnte nicht angepasst werden: ${esc(S.taskbarStatus.message)}</div></div>` : ''}
    <div class="row"><div class="lbl"><div class="hint">Experimentell: Wallmax nutzt dafür eine nicht offizielle Windows-Funktion. Windows kann den Stil kurz zurücksetzen, zum Beispiel beim Öffnen des Startmenüs, Wallmax setzt ihn dann wieder. Auf neueren Windows-11-Versionen kann die Wirkung schwächer ausfallen oder fehlen. Beim Beenden stellt Wallmax den Windows-Standard wieder her.</div></div></div></div>
  <h2>Sperrbildschirm</h2><div class="panel"><div class="row"><div class="lbl">Aktuelles Wallpaper als Sperrbildschirm</div>
    <button class="btn" data-act="lock">Übernehmen</button></div>
    <div class="row"><div class="hint">Windows erlaubt dort nur ein Standbild. Bei Videos oder Animationen wird der aktuelle Bildausschnitt verwendet.</div></div></div>
  <h2>Tastenkürzel</h2><div class="panel">
    ${sw('hotkeys.enabled', 'Globale Tastenkürzel verwenden')}
    ${txt('hotkeys.next', 'Nächstes Wallpaper', '', 'Control+Alt+Right', 'wide')}
    ${txt('hotkeys.prev', 'Vorheriges Wallpaper', '', 'Control+Alt+Left', 'wide')}
    ${txt('hotkeys.pause', 'Pause und Fortsetzen', '', 'Control+Alt+P', 'wide')}
    ${txt('hotkeys.mute', 'Stumm', 'Schreibweise zum Beispiel Control+Shift+M', 'Control+Alt+M', 'wide')}
    ${hk}
  </div>
  <h2>Discord</h2><div class="panel">
    ${S.discordAvailable
      ? sw('discord.enabled', 'Wallpaper als Discord-Status anzeigen', 'Status: ' + dStat) +
        (s.discord.enabled ? `${sw('discord.showName', 'Namen des Wallpapers anzeigen', 'Aus: Es steht nur die Art, zum Beispiel „Video-Wallpaper“.')}
          ${sw('discord.showButtons', 'Buttons „Wallmax herunterladen“ und „Discord-Server“ anzeigen', 'Andere sehen die Buttons, dein eigener Discord-Client zeigt sie dir selbst nicht an.')}
          <div class="row"><div class="lbl">So sehen es andere<div class="hint">${esc(S.discordPreview.details)}<br>${esc(S.discordPreview.state)}${S.discordPreview.buttons.length ? '<br>Buttons: ' + esc(S.discordPreview.buttons.join(', ')) : ''}</div></div></div>` : '')
      : `<div class="row"><div class="lbl">Discord-Status<div class="hint">In dieser Version ist der Discord-Status nicht verfügbar.</div></div></div>`}
    <div class="row"><div class="lbl">Discord-Server öffnen</div><button class="btn" data-act="openDiscord">Öffnen</button></div>
  </div>
  <h2>Speicherverbrauch</h2><div class="panel" id="ram"><div class="row"><div class="lbl">Wird gemessen ...</div></div></div>
  <h2>Updates</h2><div class="panel">
    <div class="row"><div class="lbl">Was ist neu</div><button class="btn" data-act="news">Anzeigen</button></div>
    <div class="row"><div class="lbl">${upd}</div><div class="ctl">
      ${S.update.state === 'ready' ? '<button class="btn primary" data-act="installUpdate">Jetzt neu starten</button>' : '<button class="btn" data-act="checkUpdate">Nach Updates suchen</button>'}</div></div>
  </div>
  <h2>Erweitert</h2><div class="panel">
    ${sel('attachMode', 'Methode für den Desktop-Hintergrund', [['auto', 'Automatisch'], ['workerw', 'Klassisch (Windows 10 und Windows 11 bis 23H2)'], ['raised', 'Raised Desktop (Windows 11 24H2 und neuer)']], 'Ändere das nur, wenn das Wallpaper schwarz bleibt oder nicht erscheint.')}
    ${sw('compatMode', 'Kompatibilitätsmodus (Grafikbeschleunigung aus)', 'Hilft, wenn das Wallpaper trotz erfolgreichem Anhängen schwarz bleibt. Braucht einen Neustart von Wallmax und mehr CPU bei Videos.')}
    <div class="row"><div class="lbl">Wallmax neu starten</div><button class="btn" data-act="restart">Neu starten</button></div>
    <div class="row"><div class="lbl">Diagnose</div><button class="btn" data-act="diag">Anzeigen</button></div>
    <div class="row"><div class="lbl">Protokolldatei</div><button class="btn" data-act="showLog">Anzeigen</button></div>
  </div>`;
}

// ------------------------------------------------------- Entdecken (Wallhaven)
const SORT_OPTS = [['toplist', 'Toplist'], ['date_added', 'Neueste'], ['favorites', 'Beliebteste'], ['views', 'Meistgesehen'], ['relevance', 'Relevanz'], ['random', 'Zufällig']];
const RANGE_OPTS = [['1d', 'Letzte 24 Stunden'], ['3d', 'Letzte 3 Tage'], ['1w', 'Letzte Woche'], ['1M', 'Letzter Monat'], ['3M', 'Letzte 3 Monate'], ['6M', 'Letzte 6 Monate'], ['1y', 'Letztes Jahr']];
const RES_OPTS = [['monitor', 'Mindestens Monitorgröße'], ['any', 'Beliebige Größe'], ['1920x1080', 'Mindestens 1920x1080'], ['2560x1440', 'Mindestens 2560x1440'], ['3840x2160', 'Mindestens 3840x2160']];
const CAT_LABEL = { general: 'Allgemein', anime: 'Anime', people: 'Personen' };
const disc = { q: '', cats: '111', sort: 'toplist', range: '1M', res: 'monitor', seed: '', page: 1, items: [], meta: null, loading: false, error: '', loaded: false };
const whBusy = new Set();

const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
const newSeed = () => Array.from({ length: 6 }, () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 36)]).join('');

function pageDiscover() {
  const opts = (list, cur) => list.map(([v, t]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const cats = [['general', 0], ['anime', 1], ['people', 2]].map(([k, i]) => `<button class="chip${disc.cats[i] === '1' ? ' on' : ''}" data-act="discCat" data-i="${i}">${CAT_LABEL[k]}</button>`).join('');
  const have = new Set(S.library.filter((i) => i.wh).map((i) => i.wh));
  let body;
  if (disc.loading) {
    body = '<div class="empty"><b>Lade Wallpaper ...</b></div>';
  } else if (disc.error) {
    body = `<div class="note warn"><p>${esc(disc.error)}</p><div class="acts"><button class="btn small" data-act="discSearch">Erneut versuchen</button></div></div>`;
  } else if (!disc.items.length) {
    body = '<div class="empty"><b>Nichts gefunden</b>Probier ein anderes Stichwort oder lockere die Filter.</div>';
  } else {
    const m = disc.meta || { page: 1, last: 1 };
    const pager = m.last > 1 ? `<div class="pager"><button class="btn small" data-act="discPage" data-d="-1"${m.page <= 1 ? ' disabled' : ''}>Zurück</button><span>Seite ${m.page} von ${Math.min(m.last, 1000)}</span><button class="btn small" data-act="discPage" data-d="1"${m.page >= Math.min(m.last, 1000) ? ' disabled' : ''}>Weiter</button></div>` : '';
    body = `<div class="grid">${disc.items.map((i) => `
      <div class="card" data-act="whdetail" data-id="${esc(i.id)}" tabindex="0">
        <div class="thumb"><img src="${esc(i.thumb)}" alt="" loading="lazy"></div>
        ${have.has(i.id) ? `<div class="favdot" title="Schon in deiner Bibliothek">${ICON.check}</div>` : ''}
        <div class="cardbtns"><button data-act="whget" data-id="${esc(i.id)}" aria-label="Zur Bibliothek hinzufügen">${ICON.down}</button></div>
        <div class="meta"><span class="name">${esc(i.res)}</span><span class="type">${esc(CAT_LABEL[i.category] || '')}</span></div>
      </div>`).join('')}</div>${pager}`;
  }
  const ent = S.entitlements || { limits: { wallhavenPerDay: 5 }, wallhavenUsed: 0 };
  const whLimit = ent.limits ? ent.limits.wallhavenPerDay : 5;
  return `<h1>Entdecken</h1><p class="sub">Wallpaper von Wallhaven, nur jugendfreie Inhalte. Heute heruntergeladen (Rücksetzung um 00:00 UTC): ${whLimit < 0 ? `${ent.wallhavenUsed || 0} · unbegrenzt` : `${ent.wallhavenUsed || 0} von ${whLimit}`}.</p>
  <div class="toolbar">
    <input type="search" id="disc-q" data-disc="q" placeholder="Wallpaper suchen" value="${esc(disc.q)}" style="width:260px" spellcheck="false">
    <button class="btn primary" data-act="discSearch">Suchen</button>
    <div class="chips">${cats}</div>
  </div>
  <div class="toolbar">
    <select data-disc="sort" aria-label="Sortierung">${opts(SORT_OPTS, disc.sort)}</select>
    ${disc.sort === 'toplist' ? `<select data-disc="range" aria-label="Zeitraum">${opts(RANGE_OPTS, disc.range)}</select>` : ''}
    <select data-disc="res" aria-label="Auflösung">${opts(RES_OPTS, disc.res)}</select>
  </div>
  ${body}
  <p class="legal">Die Bilder stammen von Wallhaven. Die Rechte liegen bei den Urhebern, nutze sie nur privat. Bilder von Wallhaven lassen sich nicht als .wallmax exportieren.</p>`;
}

async function discSearch(pageNo) {
  disc.page = pageNo || 1;
  if (disc.sort === 'random' && (!disc.seed || disc.page === 1)) disc.seed = newSeed();
  disc.loading = true;
  disc.error = '';
  if (page === 'discover') renderPage();
  const r = await window.wm.whSearch({ q: disc.q, cats: disc.cats, sort: disc.sort, range: disc.range, res: disc.res, page: disc.page, seed: disc.seed });
  disc.loading = false;
  disc.loaded = true;
  if (r.ok) {
    disc.items = r.items;
    disc.meta = r.meta;
  } else {
    disc.items = [];
    disc.meta = null;
    disc.error = r.code === 'rate' ? `Zu viele Anfragen. Wallhaven erlaubt 45 pro Minute. Versuch es in etwa ${r.retryIn || 60} Sekunden noch einmal.` : r.message;
  }
  if (page === 'discover') { renderPage(); $('main').scrollTop = 0; }
}

async function whDownload(id, apply) {
  if (whBusy.has(id)) return;
  whBusy.add(id);
  toast('Lade das Bild herunter ...');
  const r = await window.wm.whDownload(id, apply);
  whBusy.delete(id);
  toast(r.ok ? r.message : (r.code === 'rate' ? 'Zu viele Anfragen, warte kurz.' : r.message));
  if (r.ok) renderPage();
  return r.ok;
}

function showWhDetail(id) {
  const i = disc.items.find((x) => x.id === id);
  if (!i) return;
  const dlg = $('#wh-detail');
  dlg.innerHTML = `<img class="whprev" src="${esc(i.preview)}" alt="">
    <div class="whinfo"><span>${esc(i.res)}</span><span>${esc(fmtSize(i.size))}</span><span>${i.views} Aufrufe</span><span>${i.favorites} Favoriten</span><span>${esc(CAT_LABEL[i.category] || '')}</span></div>
    <div class="dlg-btns wrap">
      <button class="btn" data-act="whopen" data-wid="${esc(i.id)}">Auf Wallhaven ansehen</button>
      <button class="btn" data-act="whclose">Schließen</button>
      <button class="btn" data-act="whget" data-id="${esc(i.id)}">Zur Bibliothek</button>
      <button class="btn primary" data-act="whset" data-id="${esc(i.id)}">Als Wallpaper setzen</button>
    </div>`;
  dlg.showModal();
}

// ------------------------------------------------------------------ Widgets
const WIDGET_TYPES = [['system', 'Systemauslastung'], ['countdown', 'Countdown'], ['text', 'Text'], ['weather', 'Wetter'], ['nowplaying', 'Wird gerade gespielt']];
const WIDGET_DEFAULTS = {
  system: { x: 85, y: 20, size: 70 },
  countdown: { x: 50, y: 20, size: 90, label: 'Mein Countdown', date: '' },
  text: { x: 50, y: 85, size: 90, text: 'Dein Text' },
  weather: { x: 15, y: 20, size: 80 },
  nowplaying: { x: 15, y: 85, size: 70 }
};

function widgetSample(w) {
  if (w.type === 'system') return 'CPU        23 %\nRAM   8,2 / 31,9 GB\nNetz  ↓ 1,2 MB/s   ↑ 90 KB/s';
  if (w.type === 'countdown') return (w.label ? w.label + '\n' : '') + (w.date ? 'Noch ... Tage' : 'Datum wählen');
  if (w.type === 'text') return w.text || '';
  if (w.type === 'weather') return '8°\nBedeckt';
  return 'Titel\nInterpret';
}

function widgetCard(w, i) {
  const label = Object.fromEntries(WIDGET_TYPES)[w.type];
  const f = (field, kind) => `data-w="${i}:${field}:${kind}"`;
  const monOpts = [['all', 'Auf allen Monitoren'], ['primary', 'Nur auf dem Hauptmonitor'], ...S.displays.map((d, n) => [String(d.id), 'Nur auf Monitor ' + (n + 1)])];
  const mon = S.displays.length > 1 ? `<div class="row"><div class="lbl">Monitore</div><select ${f('monitor', 'str')}>${monOpts.map(([v, t]) => `<option value="${esc(v)}"${(w.monitor || 'all') === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>` : '';
  let extra = '';
  if (w.type === 'countdown') {
    extra = `<div class="row"><div class="lbl">Beschriftung</div><input type="text" class="wide" ${f('label', 'str')} value="${esc(w.label || '')}" maxlength="40"></div>
      <div class="row"><div class="lbl">Datum</div><input type="date" ${f('date', 'str')} value="${esc(w.date || '')}"></div>`;
  } else if (w.type === 'text') {
    extra = `<div class="row"><div class="lbl">Text<div class="hint">Bis 200 Zeichen, mehrere Zeilen sind möglich.</div></div><textarea ${f('text', 'str')} maxlength="200" rows="3">${esc(w.text || '')}</textarea></div>`;
  } else if (w.type === 'weather') {
    extra = `<div class="row"><div class="hint">Der Ort steht unter Automatik, Standort. Wetterdaten von <a class="link" data-act="openUrl" data-url="https://open-meteo.com/">Open-Meteo.com</a>, kostenlos für nicht kommerzielle Nutzung.</div></div>`;
  } else if (w.type === 'nowplaying') {
    extra = `<div class="row"><div class="hint">Zeigt Titel und Interpret der Musik oder des Videos, das Windows gerade meldet (zum Beispiel Spotify oder der Browser). Solange das Widget an ist, läuft dafür ein kleiner PowerShell-Prozess im Hintergrund.</div></div>`;
  } else if (w.type === 'system') {
    extra = `<div class="row"><div class="hint">CPU, Arbeitsspeicher und Netzwerk, alle 2 Sekunden aktualisiert. Pausiert mit dem Wallpaper.</div></div>`;
  }
  return `<div class="panel wcard">
    <div class="row"><div class="lbl"><b>${label}</b></div><div class="ctl"><label class="switch"><input type="checkbox" ${f('enabled', 'bool')} ${w.enabled !== false ? 'checked' : ''}><span></span></label><button class="btn small danger" data-act="widgetDel" data-i="${i}">Entfernen</button></div></div>
    <div class="row"><div class="lbl">Größe</div><div class="ctl"><input type="range" min="30" max="200" step="1" value="${w.size}" ${f('size', 'num')}><span class="val" id="out-w-${i}-size">${w.size}</span></div></div>
    ${mon}${extra}</div>`;
}

function pageWidgets() {
  const ws = S.settings.widgetStyle;
  const list = S.settings.widgets;
  const prim = S.displays.find((d) => d.primary) || S.displays[0];
  const aspect = prim ? `${prim.w} / ${prim.h}` : '16 / 9';
  const curItem = S.library.find((i) => i.id === S.current.default);
  const bgSrc = curItem && (curItem.thumb || (curItem.type === 'image' || curItem.type === 'gif' ? curItem.url : null));
  const fontOpts = [...BUILTIN_FONTS, ...S.fonts.map((f) => f.name)];
  return `<h1>Widgets</h1><p class="sub">Infos direkt auf deinem Desktop. Zieh sie in der Vorschau an die gewünschte Stelle, mit den Pfeiltasten verschiebst du sie fein.</p>
  <div class="panel"><div class="stagewrap"><div class="stage" id="wstage" style="aspect-ratio:${aspect}">
    ${bgSrc ? `<div class="stagebg" style="background-image:url('${esc(bgSrc)}')"></div>` : ''}
    ${S.settings.clock.enabled ? '<div class="ghostclock" id="ghostclock">12:34</div>' : ''}
    ${list.map((w) => `<div class="wbox" data-wid="${esc(w.id)}" tabindex="0" role="group" aria-label="Widget, verschiebbar"></div>`).join('')}
  </div></div></div>
  <h2>Hinzufügen</h2><div class="panel"><div class="row"><div class="lbl">Neues Widget${list.length >= 8 ? '<div class="hint">Es sind höchstens 8 Widgets möglich.</div>' : ''}</div>
    <div class="ctl"><select id="wtype">${WIDGET_TYPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('')}</select><button class="btn primary" data-act="widgetAdd"${list.length >= 8 ? ' disabled' : ''}>Hinzufügen</button></div></div></div>
  ${list.map(widgetCard).join('')}
  <h2>Stil für alle Widgets</h2><div class="panel">
    <div class="row"><div class="lbl">Schriftart</div><select data-set="widgetStyle.font" data-kind="str">${fontOpts.map((n) => `<option value="${esc(n)}"${ws.font === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
    ${sel('widgetStyle.weight', 'Schriftstärke', [['300', 'Leicht'], ['400', 'Normal'], ['600', 'Halbfett'], ['800', 'Fett']])}
    <div class="row"><div class="lbl">Farbe</div><input type="color" data-set="widgetStyle.color" data-kind="str" value="${esc(ws.color)}"></div>
    ${rng('widgetStyle.opacity', 'Deckkraft', 10, 100, 1, '%')}
    ${sw('widgetStyle.shadow', 'Schatten')}
  </div>`;
}

function paintWidgetStage() {
  const stage = $('#wstage');
  if (!stage) return;
  const W = stage.clientWidth;
  const H = stage.clientHeight;
  if (!W || !H) return;
  const ws = S.settings.widgetStyle;
  const c = S.settings.clock;
  const g = $('#ghostclock');
  if (g) {
    g.style.fontFamily = `"${c.font}", "Segoe UI", sans-serif`;
    g.style.fontWeight = String(c.weight);
    g.style.fontSize = (c.size / 10.8 * H / 100) + 'px';
    g.textContent = '12:34';
    const b = clockBox(W, H, g.offsetWidth, g.offsetHeight, c.x, c.y);
    g.style.left = b.left + 'px';
    g.style.top = b.top + 'px';
  }
  stage.querySelectorAll('.wbox').forEach((box) => {
    const w = S.settings.widgets.find((x) => x.id === box.dataset.wid);
    if (!w) return;
    box.classList.toggle('off', w.enabled === false);
    box.style.fontFamily = `"${ws.font}", "Segoe UI", sans-serif`;
    box.style.fontWeight = String(ws.weight);
    box.style.color = ws.color;
    box.style.opacity = String(ws.opacity / 100);
    box.style.textShadow = ws.shadow ? '0 2px 14px rgba(0,0,0,.7)' : 'none';
    box.style.fontSize = (w.size / 10.8 * 0.4 * H / 100) + 'px';
    box.textContent = widgetSample(w);
    const b = clockBox(W, H, box.offsetWidth, box.offsetHeight, w.x, w.y);
    box.style.left = b.left + 'px';
    box.style.top = b.top + 'px';
  });
}

function setWidgetPos(id, x, y) {
  const w = S.settings.widgets.find((v) => v.id === id);
  if (!w) return;
  const r = (v) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
  w.x = r(x);
  w.y = r(y);
  queue({ widgets: S.settings.widgets });
  paintWidgetStage();
}

let wDrag = null;
document.addEventListener('pointerdown', (e) => {
  const box = e.target.closest && e.target.closest('.wbox');
  if (!box) return;
  const r = box.getBoundingClientRect();
  wDrag = { id: box.dataset.wid, dx: e.clientX - r.left, dy: e.clientY - r.top };
  try { box.setPointerCapture(e.pointerId); } catch (x) { /* ignorieren */ }
  box.focus();
  e.preventDefault();
});
document.addEventListener('pointermove', (e) => {
  if (!wDrag) return;
  const stage = $('#wstage');
  const box = stage && stage.querySelector(`.wbox[data-wid="${wDrag.id}"]`);
  if (!box) return;
  const sr = stage.getBoundingClientRect();
  const left = e.clientX - sr.left - wDrag.dx;
  const top = e.clientY - sr.top - wDrag.dy;
  setWidgetPos(wDrag.id, (left + box.offsetWidth / 2) / sr.width * 100, (top + box.offsetHeight / 2) / sr.height * 100);
});
const endWDrag = () => { wDrag = null; };
document.addEventListener('pointerup', endWDrag);
document.addEventListener('pointercancel', endWDrag);
document.addEventListener('keydown', (e) => {
  const box = e.target.closest && e.target.closest('.wbox');
  if (!box) return;
  const step = e.shiftKey ? 5 : 1;
  const w = S.settings.widgets.find((x) => x.id === box.dataset.wid);
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (!w || !moves[e.key]) return;
  e.preventDefault();
  setWidgetPos(w.id, w.x + moves[e.key][0], w.y + moves[e.key][1]);
});
window.addEventListener('resize', paintWidgetStage);

// ------------------------------------------------------ Speicherverbrauch
let ramTimer = null;
function stopRam() { clearInterval(ramTimer); ramTimer = null; }
async function paintRam() {
  if (!$('#ram')) { stopRam(); return; }
  const r = await window.wm.ram();
  const box = $('#ram');
  if (!box) return;
  box.innerHTML = `<div class="row"><div class="lbl"><b>Wallmax gesamt</b></div><div class="val">${r.total} MB</div></div>` +
    r.rows.map(([name, mb]) => `<div class="row"><div class="lbl">${esc(name)}</div><div class="val">${mb} MB</div></div>`).join('') +
    `<div class="row"><div class="hint">Ungefähre Werte, der Task-Manager kann abweichen.${r.mediaHelper ? ' Der kleine PowerShell-Prozess des Medien-Widgets ist hier nicht mitgezählt.' : ''}</div></div>`;
}
function startRam() { paintRam(); ramTimer = setInterval(paintRam, 2000); }

// ---------------------------------------------------------- Was ist neu
function showNews(entries, ack) {
  const dlg = $('#news');
  dlg.innerHTML = `<p><b>${ack ? 'Was ist neu' : 'Änderungsverlauf'}</b></p><div class="newslist">${entries.map((e) => `<h3>Version ${esc(e.version)}</h3><ul>${e.items.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>`).join('')}</div><div class="dlg-btns"><button class="btn primary" id="news-close">Schließen</button></div>`;
  $('#news-close').onclick = () => dlg.close();
  dlg.onclose = ack ? () => window.wm.ackNews() : null;
  dlg.showModal();
}

// ----------------------------------------------------------------- Cursor
const CUR_SLOTS = [['normal', 'Pfeil'], ['hand', 'Link (Hand)'], ['text', 'Text (I-Balken)'], ['busy', 'Warten']];
const CUR_SIZES = [16, 24, 32, 48, 64];
const SWATCHES = ['#000000', '#ffffff', '#9a9a9a', '#ff3b30', '#34c759', '#0a84ff', '#ffd60a', '#bf5af2'];
const CUR_PRESETS = [['arrow-black', 'Pfeil schwarz mit weißem Rand'], ['arrow-white', 'Pfeil weiß mit schwarzem Rand'], ['dot', 'Punkt'], ['ring', 'Ring'], ['cross', 'Fadenkreuz'], ['spinner', 'Ladekreis (animiert)'], ['pulse', 'Pulsierender Punkt (animiert)']];
const ed = { slot: 'normal', frame: 0, tool: 'pencil', color: '#ffffff', mirror: false, onion: true, undo: [], redo: [], pix: null, last: null, drawing: false, saveTimers: {}, prevTimer: null, prevIdx: 0, fx: null };

const edSlots = () => S.settings.cursor.pointer.slots;
const edSlot = () => edSlots()[ed.slot];
const edPending = () => Object.keys(ed.saveTimers).length > 0;

function edEnsure() {
  const slots = edSlots();
  if (!slots[ed.slot]) slots[ed.slot] = { size: 32, hx: 0, hy: 0, speed: 120, frames: [Pixel.b64enc(Pixel.blank(32))] };
  return slots[ed.slot];
}

function edLoad() {
  const s = edSlot();
  if (!s) { ed.pix = null; return; }
  ed.frame = Math.max(0, Math.min(ed.frame, s.frames.length - 1));
  ed.pix = Pixel.b64dec(s.frames[ed.frame]);
  ed.undo = [];
  ed.redo = [];
}

function edSave(key) {
  key = key || ed.slot;
  clearTimeout(ed.saveTimers[key]);
  ed.saveTimers[key] = setTimeout(() => {
    delete ed.saveTimers[key];
    const s = edSlots()[key];
    window.wm.setSettings({ cursor: { pointer: { slots: { [key]: s ? JSON.parse(JSON.stringify(s)) : null } } } });
  }, 500);
}

function edCommit() {
  const s = edSlot();
  if (!s || !ed.pix) return;
  s.frames[ed.frame] = Pixel.b64enc(ed.pix);
  edSave();
}

function edPush() {
  ed.undo.push(ed.pix.slice());
  if (ed.undo.length > 40) ed.undo.shift();
  ed.redo = [];
}

function edRepaintAll() { paintEditor(); paintFrames(); paintEdPreview(); }

function paintEditor() {
  const cv = $('#edcanvas');
  const s = edSlot();
  if (!cv || !s || !ed.pix) return;
  const N = s.size;
  const cell = Math.max(4, Math.floor(400 / N));
  cv.width = N * cell;
  cv.height = N * cell;
  const g = cv.getContext('2d');
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    g.fillStyle = ((x + y) & 1) ? '#1b1b1b' : '#252525';
    g.fillRect(x * cell, y * cell, cell, cell);
  }
  const drawPix = (d, alpha) => {
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = d[(y * N + x) * 4 + 3];
      if (!a) continue;
      const i = (y * N + x) * 4;
      g.fillStyle = `rgba(${d[i]},${d[i + 1]},${d[i + 2]},${(a / 255 * alpha).toFixed(3)})`;
      g.fillRect(x * cell, y * cell, cell, cell);
    }
  };
  if (ed.onion && ed.frame > 0 && s.frames[ed.frame - 1]) drawPix(Pixel.b64dec(s.frames[ed.frame - 1]), 0.3);
  drawPix(ed.pix, 1);
  if (cell >= 8) {
    g.strokeStyle = 'rgba(255,255,255,0.07)';
    g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i <= N; i++) { g.moveTo(i * cell + 0.5, 0); g.lineTo(i * cell + 0.5, N * cell); g.moveTo(0, i * cell + 0.5); g.lineTo(N * cell, i * cell + 0.5); }
    g.stroke();
  }
  const hx = (s.hx + 0.5) * cell;
  const hy = (s.hy + 0.5) * cell;
  g.strokeStyle = '#ff3b30';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(hx, hy, Math.max(3, cell * 0.45), 0, Math.PI * 2);
  g.moveTo(hx - cell, hy); g.lineTo(hx + cell, hy); g.moveTo(hx, hy - cell); g.lineTo(hx, hy + cell);
  g.stroke();
}

function paintFrames() {
  const s = edSlot();
  if (!s) return;
  document.querySelectorAll('.fth').forEach((cv) => {
    const i = Number(cv.dataset.i);
    const d = i === ed.frame ? ed.pix : Pixel.b64dec(s.frames[i]);
    const N = s.size;
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    const t = document.createElement('canvas');
    t.width = N; t.height = N;
    t.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d), N, N), 0, 0);
    g.imageSmoothingEnabled = false;
    g.drawImage(t, 0, 0, cv.width, cv.height);
  });
}

function paintEdPreview() {
  const cv = $('#edprev');
  const s = edSlot();
  if (!cv || !s) return;
  const i = Math.min(ed.prevIdx, s.frames.length - 1);
  const d = i === ed.frame && ed.pix ? ed.pix : Pixel.b64dec(s.frames[i]);
  const N = s.size;
  const t = document.createElement('canvas');
  t.width = N; t.height = N;
  t.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(d), N, N), 0, 0);
  const g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  g.imageSmoothingEnabled = false;
  const sc = Math.max(1, Math.floor(64 / N));
  g.drawImage(t, 0, 0, N * sc, N * sc);
}

function startEdPreview() {
  stopEdPreview();
  const s = edSlot();
  if (!s) return;
  ed.prevTimer = setInterval(() => {
    const sl = edSlot();
    if (!sl) return;
    ed.prevIdx = (ed.prevIdx + 1) % sl.frames.length;
    paintEdPreview();
  }, Math.max(60, Math.min(1000, s.speed)));
}
function stopEdPreview() { clearInterval(ed.prevTimer); ed.prevTimer = null; }
function stopFxPreview() { if (ed.fx) ed.fx.stop(); ed.fx = null; }

function initFxPreview() {
  const cv = $('#fxprev');
  if (!cv || typeof CursorFx === 'undefined') return;
  cv.width = cv.clientWidth || 600;
  cv.height = cv.clientHeight || 220;
  ed.fx = CursorFx.create(cv, () => S.settings.cursor.fx);
  const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  cv.addEventListener('pointermove', (e) => ed.fx.move(...pos(e)));
  cv.addEventListener('pointerdown', (e) => { if (S.settings.cursor.fx.ripple) ed.fx.click(...pos(e)); });
}

function initCursorPage() {
  edLoad();
  edRepaintAll();
  startEdPreview();
  initFxPreview();
}

function edCell(e) {
  const cv = $('#edcanvas');
  const r = cv.getBoundingClientRect();
  const N = edSlot().size;
  return [Math.floor((e.clientX - r.left) / r.width * N), Math.floor((e.clientY - r.top) / r.height * N)];
}

function edPaintAt(x, y) {
  const N = edSlot().size;
  const c = ed.tool === 'eraser' ? [0, 0, 0, 0] : [...Pixel.hexToRgb(ed.color), 255];
  Pixel.set(ed.pix, N, x, y, c);
  if (ed.mirror) Pixel.set(ed.pix, N, N - 1 - x, y, c);
}

document.addEventListener('pointerdown', (e) => {
  if (!e.target || e.target.id !== 'edcanvas' || !ed.pix) return;
  const s = edSlot();
  const [x, y] = edCell(e);
  const N = s.size;
  if (x < 0 || y < 0 || x >= N || y >= N) return;
  e.preventDefault();
  if (ed.tool === 'fill') { edPush(); Pixel.fill(ed.pix, N, x, y, [...Pixel.hexToRgb(ed.color), 255]); edCommit(); edRepaintAll(); return; }
  if (ed.tool === 'picker') {
    const c = Pixel.get(ed.pix, N, x, y);
    if (c[3]) { ed.color = Pixel.rgbToHex(c); const ci = $('#edcolor'); if (ci) ci.value = ed.color; ed.tool = 'pencil'; renderPage(); }
    return;
  }
  if (ed.tool === 'hotspot') { s.hx = x; s.hy = y; edSave(); paintEditor(); return; }
  edPush();
  ed.drawing = true;
  ed.last = [x, y];
  try { e.target.setPointerCapture(e.pointerId); } catch (err) { /* ignorieren */ }
  edPaintAt(x, y);
  paintEditor();
});
document.addEventListener('pointermove', (e) => {
  if (!ed.drawing || !ed.pix) return;
  const [x, y] = edCell(e);
  Pixel.line(ed.last[0], ed.last[1], x, y, edPaintAt);
  ed.last = [x, y];
  paintEditor();
});
const edEnd = () => { if (!ed.drawing) return; ed.drawing = false; edCommit(); paintFrames(); paintEdPreview(); };
document.addEventListener('pointerup', edEnd);
document.addEventListener('pointercancel', edEnd);

document.addEventListener('keydown', (e) => {
  if (page !== 'cursor' || !(e.ctrlKey || e.metaKey) || /INPUT|TEXTAREA|SELECT/.test((e.target.tagName || ''))) return;
  if (e.key === 'z') { e.preventDefault(); ACTIONS.edundo(); }
  if (e.key === 'y') { e.preventDefault(); ACTIONS.edredo(); }
});

function edReplaceFrame(d) { edPush(); ed.pix = d; edCommit(); edRepaintAll(); }

function edImport(file) {
  const rd = new FileReader();
  rd.onload = () => {
    const img = new Image();
    img.onload = () => {
      const s = edEnsure();
      const N = s.size;
      const c = document.createElement('canvas');
      c.width = N; c.height = N;
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      const sc = Math.min(N / img.width, N / img.height);
      const w = Math.max(1, Math.round(img.width * sc));
      const h = Math.max(1, Math.round(img.height * sc));
      g.drawImage(img, (N - w) >> 1, (N - h) >> 1, w, h);
      if (!ed.pix) edLoad();
      edReplaceFrame(new Uint8ClampedArray(g.getImageData(0, 0, N, N).data));
    };
    img.src = rd.result;
  };
  rd.readAsDataURL(file);
}
document.addEventListener('change', (e) => {
  if (e.target && e.target.id === 'edfile' && e.target.files && e.target.files[0]) { edImport(e.target.files[0]); e.target.value = ''; }
});

function pageCursor() {
  const c = S.settings.cursor;
  const slot = c.pointer.slots[ed.slot];
  const fx = c.fx;
  const slotChips = CUR_SLOTS.map(([k, t]) => `<button class="chip${ed.slot === k ? ' on' : ''}" data-act="edslot" data-k="${k}">${t}${c.pointer.slots[k] ? ' ●' : ''}</button>`).join('');
  const tools = [['pencil', 'Stift'], ['eraser', 'Radierer'], ['fill', 'Füllen'], ['picker', 'Pipette'], ['hotspot', 'Hotspot']].map(([k, t]) => `<button class="chip${ed.tool === k ? ' on' : ''}" data-act="edtool" data-t="${k}">${t}</button>`).join('');
  let editor = '';
  if (!slot) {
    editor = `<div class="empty"><b>Hier ist noch nichts gezeichnet</b>Für diesen Zeiger bleibt der Windows-Standard aktiv. Starte mit einer Vorlage oder einem leeren Bild.
      <div style="margin-top:14px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap">
        <select id="edpreset">${CUR_PRESETS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
        <button class="btn primary" data-act="edpreset">Vorlage einsetzen</button>
        <button class="btn" data-act="edstart">Leeres Bild</button></div></div>`;
  } else {
    editor = `<div class="edwrap">
      <canvas id="edcanvas" width="400" height="400" aria-label="Zeichenfläche"></canvas>
      <div class="edtools">
        <div class="edrow"><span class="lab">Werkzeug</span>${tools}</div>
        <div class="edrow"><span class="lab">Farbe</span><input type="color" id="edcolor" data-ed="color" value="${esc(ed.color)}">${SWATCHES.map((col) => `<button class="swatch" style="background:${col}" data-act="edswatch" data-c="${col}" aria-label="${col}"></button>`).join('')}</div>
        <div class="edrow"><span class="lab">Ansicht</span>
          <button class="chip${ed.mirror ? ' on' : ''}" data-act="edmirror">Spiegel-Zeichnen</button>
          <button class="chip${ed.onion ? ' on' : ''}" data-act="edonion">Vorheriges Bild zeigen</button></div>
        <div class="edrow"><span class="lab">Bearbeiten</span>
          <button class="btn small" data-act="edundo">Rückgängig</button><button class="btn small" data-act="edredo">Wiederholen</button>
          <button class="btn small" data-act="edflipH">Spiegeln ↔</button><button class="btn small" data-act="edflipV">Spiegeln ↕</button>
          <button class="btn small" data-act="edrot">Drehen</button>
          <button class="btn small" data-act="edshift" data-d="-1,0">←</button><button class="btn small" data-act="edshift" data-d="1,0">→</button>
          <button class="btn small" data-act="edshift" data-d="0,-1">↑</button><button class="btn small" data-act="edshift" data-d="0,1">↓</button>
          <button class="btn small danger" data-act="edclear">Leeren</button></div>
        <div class="edrow"><span class="lab">Größe</span>
          <select data-ed="size">${CUR_SIZES.map((n) => `<option value="${n}"${slot.size === n ? ' selected' : ''}>${n} x ${n}</option>`).join('')}</select>
          <span class="lab" style="margin-left:10px">Tempo</span>
          <input type="range" min="30" max="1000" step="10" value="${slot.speed}" data-ed="speed" style="width:130px"><span class="val" id="edspeed">${slot.speed} ms</span></div>
        <div class="edrow"><span class="lab">Bilder</span>
          ${slot.frames.map((f, i) => `<canvas class="fth${i === ed.frame ? ' on' : ''}" data-act="edframe" data-i="${i}" width="40" height="40"></canvas>`).join('')}
          <button class="btn small" data-act="edaddframe"${slot.frames.length >= 12 ? ' disabled' : ''}>+ Bild</button>
          <button class="btn small danger" data-act="edrmframe"${slot.frames.length <= 1 ? ' disabled' : ''}>Bild löschen</button></div>
        <div class="edrow"><span class="lab">Vorschau</span><div class="prevbox"><canvas id="edprev" width="64" height="64"></canvas></div>
          <span class="hint" style="color:var(--muted);font-size:12.5px;max-width:260px">Der rote Kreis ist der Hotspot, also die Stelle, die beim Klicken zählt.</span></div>
        <div class="edrow"><span class="lab">Vorlage</span>
          <select id="edpreset">${CUR_PRESETS.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select>
          <button class="btn small" data-act="edpreset">Einsetzen</button>
          <button class="btn small" data-act="edimport">Bild importieren</button><input type="file" id="edfile" accept="image/*" hidden></div>
        <div class="edrow"><button class="btn small danger" data-act="edreset">Diesen Zeiger auf Windows-Standard zurücksetzen</button></div>
      </div></div>`;
  }
  return `<h1>Cursor</h1><p class="sub">Effekte für deine Maus und eigene Mauszeiger.</p>
  <h2>Effekte um den Mauszeiger</h2><div class="panel">
    ${sw('cursor.fx.enabled', 'Effekte auf dem ganzen Desktop anzeigen', 'Ein unsichtbares Fenster liegt über allen Programmen, ohne Klicks abzufangen. Bei Vollbild-Spielen und gesperrtem PC sind die Effekte aus.')}
    ${sel('cursor.fx.color', 'Farbe', [['white', 'Weiß'], ['custom', 'Eigene Farbe'], ['rainbow', 'Regenbogen']], '', true)}
    ${fx.color === 'custom' ? '<div class="row"><div class="lbl">Eigene Farbe</div><input type="color" data-set="cursor.fx.customColor" data-kind="str" value="' + esc(fx.customColor) + '"></div>' : ''}
    ${sel('cursor.fx.trail', 'Spur', [['none', 'Keine'], ['line', 'Linie'], ['dots', 'Punkte'], ['comet', 'Komet']])}
    ${rng('cursor.fx.trailLength', 'Länge der Spur', 0, 100, 1, '%')}
    ${sw('cursor.fx.glow', 'Leuchten um den Zeiger')}
    ${rng('cursor.fx.glowSize', 'Größe des Leuchtens', 20, 200, 1, ' px')}
    ${rng('cursor.fx.glowStrength', 'Stärke des Leuchtens', 5, 100, 1, '%')}
    ${sw('cursor.fx.ring', 'Ring um den Zeiger')}
    ${rng('cursor.fx.ringSize', 'Größe des Rings', 10, 120, 1, ' px')}
    ${sw('cursor.fx.ringPulse', 'Ring pulsiert', 'Läuft dauerhaft und braucht dadurch etwas mehr Grafikleistung.')}
    ${sw('cursor.fx.ripple', 'Welle bei jedem Klick')}
    ${sw('cursor.fx.sparkles', 'Funken beim Bewegen')}
    ${rng('cursor.fx.sparkleAmount', 'Menge der Funken', 5, 100, 1, '%')}
    <div class="fxstage" id="fxstage"><canvas id="fxprev"></canvas><div class="tip">Bewege die Maus hier, um die Effekte zu sehen. Ein Klick zeigt die Welle.</div></div>
  </div>
  <h2>Eigener Mauszeiger</h2><div class="panel">
    ${S.win32 ? '' : '<div class="row"><div class="hint" style="color:#ff8a3d">Eigene Mauszeiger funktionieren nur unter Windows.</div></div>'}
    ${sw('cursor.pointer.enabled', 'Meine gezeichneten Mauszeiger verwenden', 'Gilt für ganz Windows, solange Wallmax läuft. Beim Beenden stellt Wallmax den Windows-Standard wieder her.')}
    <div class="row"><div class="lbl">Status<div class="hint" style="${S.cursorStatus.ok ? '' : 'color:#ff8a3d'}">${esc(S.cursorStatus.message || (c.pointer.enabled ? 'Wird angewendet ...' : 'Aus'))}</div></div>
      <button class="btn" data-act="cursorRestore">Windows-Standard sofort wiederherstellen</button></div>
    <div class="row"><div class="lbl">Welcher Zeiger?</div><div class="chips">${slotChips}</div></div>
    ${editor}
  </div>`;
}

// --------------------------------------------- Anmeldung, Startseite, Konto, Verwaltung
const ERR_TEXT = {
  session_expired: 'Deine Sitzung ist abgelaufen. Bitte melde dich neu an.',
  offline_too_long: 'Wallmax konnte den Server zu lange nicht erreichen. Verbinde dich mit dem Internet und melde dich an.',
  login_timeout: 'Die Anmeldung hat zu lange gedauert. Bitte versuche es noch einmal.',
  login_expired: 'Der Anmelde-Link ist abgelaufen. Bitte versuche es noch einmal.',
  browser_failed: 'Der Browser konnte nicht geöffnet werden.'
};
const API_ERR = {
  forbidden: 'Dafür fehlt die Berechtigung.', cannot_ban_admin: 'Admins können nicht gesperrt werden.', bad_id: 'Das ist keine gültige Discord-ID.',
  title_required: 'Bitte gib einen Titel ein.', invite_must_be_https: 'Der Link muss mit https:// beginnen.', unreachable: 'Der Server ist nicht erreichbar.',
  cannot_remove_super_admin: 'Dieser Haupt-Admin kann nicht entfernt werden.', too_large: 'Der Text ist zu lang.', rate_limited: 'Zu viele Anfragen, bitte kurz warten.'
};
Object.assign(API_ERR, {
  cannot_reset_admin: 'Bei Admins geht das nicht.', not_found: 'Nicht gefunden.', name_required: 'Bitte gib einen Namen ein.', bad_color: 'Diese Farbe gibt es nicht.',
  not_password_account: 'Dieses Konto hat kein Passwort.', same_password: 'Das neue Passwort muss sich vom alten unterscheiden.', invalid_credentials: 'Das aktuelle Passwort stimmt nicht.'
});
const apiMsg = (r) => (r.json && r.json.error === 'weak_password' ? (WEAK[r.json.reason] || 'Das Passwort ist zu schwach.') : null) || API_ERR[r.json && r.json.error] || ('Fehler: ' + ((r.json && r.json.error) || r.status));
const PW_ERR = {
  invalid_credentials: 'Benutzername oder Passwort stimmt nicht.',
  bad_username: 'Der Benutzername braucht 3 bis 20 Zeichen (Buchstaben, Zahlen, Unterstrich).',
  username_reserved: 'Dieser Benutzername ist reserviert.', username_taken: 'Dieser Benutzername ist schon vergeben.',
  registration_disabled: 'Neue Konten sind gerade nicht möglich.', registration_closed: 'Es werden gerade keine neuen Konten angenommen.',
  method_disabled: 'Diese Anmeldeart ist nicht verfügbar.', rate_limited: 'Zu viele Versuche. Bitte warte einen Moment.', unreachable: 'Der Server ist nicht erreichbar.',
  same_password: 'Das neue Passwort muss sich vom alten unterscheiden.'
};
const WEAK = {
  too_short: 'Das Passwort braucht mindestens 8 Zeichen.', too_long: 'Das Passwort ist zu lang (höchstens 128 Zeichen).', common: 'Dieses Passwort ist zu einfach.',
  repetitive: 'Das Passwort darf nicht nur aus einem Zeichen bestehen.', contains_username: 'Das Passwort darf deinen Benutzernamen nicht enthalten.'
};
function authErrText(r) {
  if (r.error === 'weak_password') return WEAK[r.reason] || 'Das Passwort ist zu schwach.';
  if (r.error === 'locked') { const m = Math.max(1, Math.ceil((r.retryIn || 60) / 60)); return `Zu viele Fehlversuche. Bitte warte ${m} Minute${m === 1 ? '' : 'n'}.`; }
  return PW_ERR[r.error] || ('Fehler: ' + (r.error || 'unbekannt'));
}

const PALETTE = ['#ffffff', '#ff3b30', '#34c759', '#0a84ff', '#ffd60a', '#bf5af2', '#ff9f0a', '#64d2ff'];
const colorOf = (u) => (u && PALETTE.includes(u.color) ? u.color : '#ffffff');
const darkText = (c) => ['#ffffff', '#ffd60a', '#34c759', '#64d2ff', '#ff9f0a'].includes(c);
const avatarUrl = (u, size) => (u && u.avatar && u.provider !== 'password' && /^\d{5,25}$/.test(String(u.id)) ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=${size || 64}` : null);
const nameOf = (u) => (u && (u.globalName || u.username)) || '?';
function avatarHtml(u, cls) {
  const url = avatarUrl(u);
  if (url) return `<img class="av ${cls || ''}" src="${esc(url)}" alt="">`;
  const c = colorOf(u);
  return `<span class="av ph ${cls || ''}" style="background:${c};color:${darkText(c) ? '#000' : '#fff'};border-color:${c}">${esc(Array.from(nameOf(u))[0].toUpperCase())}</span>`;
}
const fmtDate = (sec) => (sec ? new Date(sec * 1000).toLocaleString(I18N.locale(), { dateStyle: 'medium', timeStyle: 'short' }) : 'nie');
function ago(sec) {
  if (!sec) return 'nie';
  const d = Math.max(0, Math.floor(Date.now() / 1000) - sec);
  if (d < 90) return 'gerade eben';
  if (d < 5400) return `vor ${Math.round(d / 60)} Min.`;
  if (d < 129600) return `vor ${Math.round(d / 3600)} Std.`;
  return `vor ${Math.round(d / 86400)} Tagen`;
}

function navItems() { return S.auth && S.auth.admin ? [...NAV, ['admin', 'Verwaltung', 'gear']] : NAV; }

const LEGAL = {
  license: {
    title: 'Lizenz',
    parts: [
      ['Nutzung', 'Wallmax ist kostenlos für die private, nicht kommerzielle Nutzung. Du darfst die App installieren und auf deinen eigenen Geräten verwenden.'],
      ['Nicht erlaubt', 'Wallmax darf nicht verkauft, nicht als eigenes Produkt weitergegeben und nicht mit entfernten Hinweisen veröffentlicht werden. Veränderte Versionen dürfen nicht unter dem Namen Wallmax verbreitet werden. Die Anmeldung und Sperren dürfen nicht umgangen werden.'],
      ['Inhalte von Dritten', 'Wallpaper von Wallhaven und Wetterdaten von Open-Meteo.com gehören den jeweiligen Urhebern und unterliegen deren Bedingungen. Nutze heruntergeladene Bilder nur privat. Deine eigenen Dateien bleiben deine.'],
      ['Haftung', 'Wallmax wird ohne Garantie bereitgestellt, so wie es ist. Für Schäden oder Datenverlust durch die Nutzung wird, soweit gesetzlich zulässig, nicht gehaftet.'],
      ['Sperren', 'Bei Verstößen gegen die Regeln kann dein Zugang zu Wallmax gesperrt werden.'],
      ['Bausteine', 'Wallmax nutzt unter anderem Electron (MIT-Lizenz), koffi und weitere Open-Source-Bausteine unter ihren jeweiligen Lizenzen.']
    ]
  },
  privacy: {
    title: 'Datenschutz',
    parts: [
      ['Verantwortlich', 'Kontakt für Fragen zum Datenschutz: {contact}'],
      ['Was gespeichert wird', 'Bei der Anmeldung über Discord speichert Wallmax auf seinem Server nur deine Discord-ID, deinen Benutzernamen, deinen Anzeigenamen und die Kennung deines Profilbilds. Pro angemeldetem Gerät kommen dazu: der Gerätename (Computername), das Betriebssystem, die Wallmax-Version, der Zeitpunkt der Anmeldung und der letzten Aktivität. Bei einer Sperre wird der Grund gespeichert.'],
      ['Konten mit Benutzername und Passwort', 'Wer sich so anmeldet, hat Benutzername, Anzeigename, Profil (Kurztext und Farbe) und einen Passwort-Hash auf dem Server. Das Passwort selbst wird nie gespeichert. Es gibt keine E-Mail-Adresse und deshalb keine automatische Wiederherstellung: Bei Problemen kann ein Admin ein Einmal-Passwort vergeben.'],
      ['Was nicht gespeichert wird', 'Es wird keine E-Mail-Adresse abgefragt oder gespeichert (Wallmax fragt bei Discord nur die Berechtigung „identify“ an). Es gibt kein Passwort. Wallmax speichert selbst keine IP-Adressen. Beim technischen Betrieb des Servers verarbeitet der Hosting-Anbieter Cloudflare Verbindungsdaten.'],
      ['Wofür', 'Für die Anmeldung, die Geräteübersicht in deinem Konto, die Liste der Nutzer, die gerade online sind, Ankündigungen und das Sperren bei Regelverstößen.'],
      ['Online-Liste', 'Andere Nutzer sehen deinen Namen und dein Profilbild in der Online-Liste und können dort dein Profil (Name, Kurztext) öffnen, solange du die App geöffnet hast. Mit dem Schalter „In der Online-Liste nicht anzeigen“ in „Mein Account“ blendest du dich aus.'],
      ['Deine Rechte', 'In „Mein Account“ kannst du fremde Geräte abmelden und mit „Konto und Daten löschen“ alles löschen, was zu deinem Konto gespeichert ist. Gesperrte Konten bleiben als Eintrag bestehen, damit die Sperre nicht durch Löschen umgangen wird. Für Auskunft oder Berichtigung wende dich an den Kontakt oben.'],
      ['Auf deinem PC', 'Bibliothek, Einstellungen, Profile und deine Zeichnungen bleiben auf deinem Computer und werden nicht übertragen.'],
      ['Dienste', 'Discord (Anmeldung), Cloudflare (Server), optional Wallhaven (Wallpaper-Suche) und Open-Meteo (Wetter). Bei Wallhaven und Open-Meteo werden nur deine Suchbegriffe beziehungsweise der gerundete Standort übertragen.']
    ]
  }
};

function showLegal(key) {
  const L = LEGAL[key];
  const dlg = $('#legal');
  dlg.innerHTML = `<p><b>${L.title}</b></p><div class="newslist">${L.parts.map(([h, t]) => `<h3>${esc(h)}</h3><p style="margin:0;color:var(--muted)">${esc(t.replace('{contact}', (S.appConfig && S.appConfig.legalContact) || 'siehe Discord-Server'))}</p>`).join('')}</div><div class="dlg-btns"><button class="btn primary" id="legal-close">Schließen</button></div>`;
  $('#legal-close').onclick = () => dlg.close();
  dlg.showModal();
}

const lg = { tab: '', mode: 'login', sig: '' };
function loginMethods() {
  const m = S.auth.methods;
  return m ? { discord: !!m.discord, password: !!m.password, registration: !!m.registration } : { discord: true, password: true, registration: true };
}

function renderLogin() {
  const el = $('#login');
  const a = S.auth;
  const show = a.enabled && !a.allowed;
  el.hidden = !show;
  if (!show) { el.innerHTML = ''; lg.sig = ''; return; }
  const m = loginMethods();
  if (!lg.tab || (lg.tab === 'discord' && !m.discord) || (lg.tab === 'password' && !m.password)) lg.tab = m.discord ? 'discord' : 'password';
  if (lg.mode === 'register' && !m.registration) lg.mode = 'login';
  const sig = [a.status, a.error, a.reason, lg.tab, lg.mode, m.discord, m.password, m.registration, S.settings.lang].join('|');
  if (sig === lg.sig && el.innerHTML) return;          // nichts hat sich geändert: eingetippte Werte nicht wegwerfen
  lg.sig = sig;
  const head = '<img class="loginlogo" src="../../assets/logo.png" alt="">';
  const legal = '<div class="legalrow"><button class="btn small" data-act="legal" data-k="license">Lizenz</button><button class="btn small" data-act="legal" data-k="privacy">Datenschutz</button></div>';
  let body;
  if (a.status === 'mustchange') {
    body = `<h1>Neues Passwort wählen</h1><p class="sub">Ein Admin hat dein Passwort zurückgesetzt. Gib das Einmal-Passwort ein und wähle ein eigenes.</p>
      <label class="fld"><span>Einmal-Passwort</span><input id="mc-cur" type="password" autocomplete="current-password"></label>
      <label class="fld"><span>Neues Passwort</span><input id="mc-new" type="password" autocomplete="new-password"></label>
      <label class="fld"><span>Neues Passwort wiederholen</span><input id="mc-new2" type="password" autocomplete="new-password"></label>
      <div class="note warn" id="mc-err" hidden></div>
      <button class="btn primary big" data-act="mcSubmit">Passwort speichern</button><br><button class="btn small" data-act="accLogout">Abmelden</button>`;
  } else {
    const tabs = m.discord && m.password ? `<div class="seg"><button class="btn small${lg.tab === 'discord' ? ' on' : ''}" data-act="loginTab" data-tab="discord">Discord</button><button class="btn small${lg.tab === 'password' ? ' on' : ''}" data-act="loginTab" data-tab="password">Benutzername und Passwort</button></div>` : '';
    let panel;
    if (lg.tab === 'discord') {
      panel = a.status === 'waiting' ? '<p class="sub">Warte auf Discord ... Melde dich im Browser an und komm danach hierher zurück.</p><button class="btn" data-act="loginCancel">Abbrechen</button>'
        : a.status === 'checking' ? '<p class="sub">Anmeldung wird geprüft ...</p>'
          : '<p class="sub">Wallmax erhält von Discord nur deinen Benutzernamen, deine Discord-ID und dein Profilbild, keine E-Mail-Adresse.</p><button class="btn primary big" data-act="login">Mit Discord anmelden</button>';
    } else if (a.status === 'checking') {
      panel = '<p class="sub">Anmeldung wird geprüft ...</p>';
    } else {
      const reg = lg.mode === 'register';
      panel = `${m.registration ? `<div class="seg"><button class="btn small${!reg ? ' on' : ''}" data-act="loginMode" data-mode="login">Anmelden</button><button class="btn small${reg ? ' on' : ''}" data-act="loginMode" data-mode="register">Konto erstellen</button></div>` : ''}
        <label class="fld"><span>Benutzername</span><input id="pw-user" type="text" maxlength="20" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
        ${reg ? '<label class="fld"><span>Anzeigename (optional)</span><input id="pw-name" type="text" maxlength="32" autocomplete="nickname"></label>' : ''}
        <label class="fld"><span>Passwort</span><span class="pwrow"><input id="pw-pass" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}"><button class="btn small" type="button" data-act="pwToggle">Anzeigen</button></span></label>
        ${reg ? '<label class="fld"><span>Passwort wiederholen</span><input id="pw-pass2" type="password" autocomplete="new-password"></label>' : ''}
        <div class="note warn" id="pw-err" hidden></div>
        <button class="btn primary big" data-act="pwSubmit">${reg ? 'Konto erstellen' : 'Anmelden'}</button>
        <p class="fine">${reg ? 'Mindestens 8 Zzeichen. Es wird keine E-Mail-Adresse gebraucht.'.replace('Zzeichen', 'Zeichen') : 'Kein E-Mail-Postfach nötig. Passwort vergessen? Ein Admin kann es zurücksetzen.'}</p>`;
    }
    body = `<h1>Willkommen bei Wallmax</h1><p class="sub">Melde dich an, um Wallmax zu nutzen.</p>
      ${a.status === 'banned' ? `<div class="note warn"><p><b>Dein Konto ist gesperrt.</b><br>${esc(a.reason || 'Es wurde kein Grund angegeben.')}</p></div>` : ''}
      ${a.error && ERR_TEXT[a.error] ? `<div class="note warn"><p>${esc(ERR_TEXT[a.error])}</p></div>` : ''}
      ${a.status === 'banned' ? '' : tabs + panel}`;
  }
  const langSw = `<div class="langsw"><button class="${S.settings.lang !== 'en' ? 'on' : ''}" data-act="lang" data-l="de">DE</button><button class="${S.settings.lang === 'en' ? 'on' : ''}" data-act="lang" data-l="en">EN</button></div>`;
  el.innerHTML = `<div class="loginbox">${langSw}${head}${body}${legal}</div>`;
}

function renderAcctButton() {
  const a = S.auth;
  const box = $('#acctbtn');
  if (!a.enabled || !a.user) { box.innerHTML = ''; return; }
  box.innerHTML = `<button class="acct${page === 'account' ? ' on' : ''}" data-act="nav" data-page="account">${avatarHtml(a.user)}<span class="nm"><b>${esc(nameOf(a.user))}</b><span>Mein Account</span></span></button>`;
}

function wxResultsHtml() {
  return wxs.results.map((r, i) => `<button data-act="geoPick" data-i="${i}">${esc(r.name)}<small>${esc([r.region, r.country].filter(Boolean).join(', '))}</small></button>`).join('');
}

function pageHome() {
  const h = S.home;
  const a = S.auth;
  const current = S.library.find((i) => i.id === S.current.default);
  const preview = current && (current.thumb || ((current.type === 'image' || current.type === 'gif') ? current.url : ''));
  const profile = (S.profiles && S.profiles.list || []).find((x) => x.id === (S.profiles && S.profiles.active));
  const invite = (h && h.settings && h.settings.discordInvite) || (S.appConfig && S.appConfig.discordInvite) || '';
  const info = (h && h.settings && h.settings.appInfo) || 'Wallmax zeigt Videos, Bilder, GIFs und eigene Seiten als Live-Wallpaper hinter deinen Desktop-Symbolen. Dazu gibt es Widgets, Mauszeiger-Effekte und vieles mehr.';
  const anns = h && h.announcements ? h.announcements : [];
  const online = h && h.online ? h.online : [];
  const count = h ? h.onlineCount : 0;
  const shown = online.slice(0, 10);
  const annHtml = anns.length
    ? anns.map((x) => `<div class="annc"><h3>${esc(x.title)}</h3>${x.body ? `<p>${esc(x.body)}</p>` : ''}<div class="meta2"><span>${esc(x.author || 'Team')} · ${esc(fmtDate(x.createdAt))}</span></div></div>`).join('')
    : '<div class="empty"><b>Keine Ankündigungen</b>Sobald es Neuigkeiten gibt, stehen sie hier.</div>';
  return `<div class="homehead"><div><div class="eyebrow">DEIN DESKTOP · DEIN STYLE</div><h1>Startseite</h1><p class="sub">${a.user ? 'Schön, dass du da bist, ' + esc(nameOf(a.user)) + '.' : 'Willkommen bei Wallmax.'}${a.status === 'offline' ? ' Gerade ohne Verbindung zum Server, es werden die letzten bekannten Daten gezeigt.' : ''}</p></div><button class="btn primary" data-act="add"><span class="add-mark">+</span><span>Wallpaper hinzufügen</span></button></div>
  <section class="homehero" aria-label="Aktuelles Wallpaper">
    ${preview ? `<img class="homehero-bg" src="${esc(preview)}" alt="">` : '<div class="homehero-empty">' + ICON.image + '</div>'}
    <div class="homehero-shade"></div><div class="homehero-content"><span class="hero-tag">${current ? 'JETZT AKTIV' : 'LOS GEHT’S'}</span>
      <h2>${esc(current ? current.name : 'Mach deinen Desktop zu deinem.')}</h2>
      <p>${current ? `${TYPE_LABEL[current.type] || 'Wallpaper'} · ${S.paused ? 'Pausiert' : 'Wird angezeigt'}` : 'Füge ein Wallpaper hinzu oder entdecke neue Motive.'}</p>
      <div class="hero-actions"><button class="btn primary" data-act="nav" data-page="${current ? 'library' : 'discover'}">${current ? 'Bibliothek öffnen' : 'Wallpapers entdecken'}</button>${current ? `<button class="btn hero-quiet" data-act="pause">${S.paused ? 'Fortsetzen' : 'Pausieren'}</button>` : ''}</div>
    </div>
  </section>
  <div class="home-stats"><button class="stat" data-act="nav" data-page="library"><span class="stat-icon">${ICON.grid}</span><span><b>${S.library.length}</b><small>Wallpaper in Bibliothek</small></span>${ICON.link}</button>
    <button class="stat" data-act="nav" data-page="profiles"><span class="stat-icon">${ICON.profile}</span><span><b>${esc(profile && profile.name || 'Standard')}</b><small>Aktives Profil</small></span>${ICON.link}</button>
    <button class="stat" data-act="nav" data-page="auto"><span class="stat-icon">${ICON.auto}</span><span><b>${S.settings.schedule && S.settings.schedule.enabled ? 'Automatik an' : 'Automatik aus'}</b><small>Wallpaper-Zeitplan</small></span>${ICON.link}</button></div>
  <div class="homegrid"><div>
    <div id="wxchip" class="wxchip"${S.weather ? '' : ' hidden'}>${weatherChipHtml()}</div>
    <div class="panel pad"><b>Über Wallmax</b><p class="infotext">${esc(info)}</p>
      ${invite ? `<button class="btn" data-act="openUrl" data-url="${esc(invite)}">Discord-Server beitreten</button>` : ''}<span class="verbadge">Version ${esc((S.appConfig && S.appConfig.version) || S.version)}</span></div>
    <h2>Ankündigungen</h2>${annHtml}
  </div>
  <aside class="onlinebox" aria-label="Online"><header><span>Online</span><span class="cnt">${count}</span></header>
    ${shown.length ? shown.map((u) => `<button class="onl" data-act="profile" data-id="${esc(u.id)}">${avatarHtml(u, 'sm')}<span class="n">${esc(nameOf(u))}</span></button>`).join('') : '<div class="more">Gerade niemand zu sehen.</div>'}
    ${count > shown.length ? `<div class="more">+ ${count - shown.length} weitere</div>` : ''}</aside></div>`;
}

const acc = { me: null, error: '', stale: false };
const prof = { color: null };
async function loadAccount() {
  acc.stale = false;
  if (!S.auth.enabled || !S.auth.user) return;
  const r = await window.wm.api('GET', '/api/me');
  if (r.status === 200) { acc.me = r.json; acc.error = ''; } else { acc.error = apiMsg(r); }
  if (page === 'account') renderPage();
}

function pageAccount() {
  const a = S.auth;
  if (!a.user) return '<h1>Mein Account</h1><p class="sub">Du bist nicht angemeldet.</p>';
  const sessions = acc.me ? acc.me.sessions : [];
  const devs = sessions.length
    ? sessions.map((s) => `<div class="dev"><div><b>${esc(s.device || 'Unbekanntes Gerät')}</b>${s.current ? '<span class="tag">Dieses Gerät</span>' : ''}<small>${esc(s.os || '')}${s.appVersion ? ' · Wallmax ' + esc(s.appVersion) : ''} · zuletzt aktiv ${esc(ago(s.lastSeen))}</small></div>${s.current ? '' : `<button class="btn small" data-act="accRevoke" data-id="${esc(s.id)}">Abmelden</button>`}</div>`).join('')
    : `<div class="dev"><small>${esc(acc.error || 'Geräte werden geladen ...')}</small></div>`;
  return `<h1>Mein Account</h1><p class="sub">Dein Konto in Wallmax.</p>
  <h2>Dein Open-Beta-Abo</h2><div class="panel pad subscription-summary"><b>${esc(TIER_LABEL[a.user.tier] || 'Free')}</b><span>Deine Wallmax-Limits gelten auf diesem Konto.</span></div>
  <div class="panel"><div class="accrow">${avatarHtml(a.user, 'big')}<div class="who"><b>${esc(nameOf(a.user))}</b><span>@${esc(a.user.username)}</span><br><span>${a.user.provider === 'password' ? 'Konto-ID' : 'Discord-ID'} ${esc(a.user.id)}</span></div>
    <button class="btn small" data-act="accCopy" style="margin-left:auto">ID kopieren</button></div></div>
  <h2>Profil</h2><div class="panel pad">
    <label class="fld"><span>Anzeigename</span><input id="prof-name" type="text" maxlength="32" value="${esc(nameOf(a.user))}"></label>
    <label class="fld"><span>Kurztext (für andere sichtbar, wenn sie dein Profil öffnen)</span><textarea id="prof-bio" maxlength="160" rows="3">${esc(a.user.bio || '')}</textarea></label>
    ${a.user.provider === 'password' ? `<div class="fld"><span>Farbe</span><div class="swatches">${PALETTE.map((c) => `<button class="sw${(prof.color || colorOf(a.user)) === c ? ' on' : ''}" data-act="accColor" data-c="${c}" style="background:${c}" aria-label="Farbe ${c}"></button>`).join('')}</div></div>` : ''}
    <div><button class="btn primary" data-act="accSaveProfile">Profil speichern</button></div></div>
  ${a.user.provider === 'password' ? `<h2>Passwort</h2><div class="panel pad">
    <label class="fld"><span>Aktuelles Passwort</span><input id="pwc-cur" type="password" autocomplete="current-password"></label>
    <label class="fld"><span>Neues Passwort</span><input id="pwc-new" type="password" autocomplete="new-password"></label>
    <label class="fld"><span>Neues Passwort wiederholen</span><input id="pwc-new2" type="password" autocomplete="new-password"></label>
    <div><button class="btn primary" data-act="accChangePw">Passwort ändern</button></div><p class="fine">Dabei werden alle anderen Geräte abgemeldet.</p></div>` : ''}
  <h2>Privatsphäre</h2><div class="panel"><div class="row"><div class="lbl">In der Online-Liste nicht anzeigen<div class="hint">Dann sehen andere nicht, dass du Wallmax gerade geöffnet hast.</div></div>
    <label class="switch"><input type="checkbox" data-acc="hidden" ${a.hidden ? 'checked' : ''}><span></span></label></div></div>
  <h2>Angemeldete Geräte</h2><div class="panel">${devs}</div>
  <h2>Konto</h2><div class="panel">
    <div class="row"><div class="lbl">Rechtliches</div><div class="ctl"><button class="btn" data-act="legal" data-k="license">Lizenz</button><button class="btn" data-act="legal" data-k="privacy">Datenschutz</button></div></div>
    <div class="row"><div class="lbl">Auf diesem Gerät abmelden</div><button class="btn" data-act="accLogout">Abmelden</button></div>
    <div class="row"><div class="lbl">Konto und Daten löschen<div class="hint">Löscht alles, was zu deinem Konto auf dem Server gespeichert ist, und meldet alle Geräte ab.</div></div><button class="btn danger" data-act="accDelete">Löschen</button></div></div>`;
}

const adm = { q: '', users: [], total: 0, settings: null, error: '', stale: false, subUser: '' };
async function loadAdmin(append) {
  adm.stale = false;
  if (!S.auth.admin) return;
  const offset = append ? adm.users.length : 0;
  const [u, st] = await Promise.all([
    window.wm.api('GET', `/api/admin/users?limit=50&offset=${offset}&q=${encodeURIComponent(adm.q)}`),
    window.wm.api('GET', '/api/admin/settings')
  ]);
  if (u.status === 200) { adm.users = append ? adm.users.concat(u.json.users) : u.json.users; adm.total = u.json.total; adm.error = ''; if (!adm.users.some((x) => x.id === adm.subUser)) adm.subUser = (adm.users[0] && adm.users[0].id) || ''; } else adm.error = apiMsg(u);
  if (st.status === 200) adm.settings = st.json;
  if (page === 'admin') renderPage();
}

function pageAdmin() {
  if (!S.auth.admin) return '<h1>Verwaltung</h1><p class="sub">Dafür fehlt dir die Berechtigung.</p>';
  const anns = (S.home && S.home.announcements) || [];
  const st = adm.settings;
  const subUser = adm.users.find((u) => u.id === adm.subUser) || adm.users[0];
  const users = adm.users.map((u) => `<div class="urow">${avatarHtml(u, 'sm')}<div style="min-width:0"><b>${esc(nameOf(u))}</b> <span class="dot${u.online ? ' on' : ''}" title="${u.online ? 'Online' : 'Offline'}"></span>
      <small>${u.provider === 'password' ? 'Passwort · @' + esc(u.username) : 'Discord'} · ${esc(u.id)} · ${u.devices} Gerät${u.devices === 1 ? '' : 'e'} · ${esc(TIER_LABEL[u.tier] || 'Free')} · zuletzt ${esc(ago(u.lastSeen))}${u.hidden ? ' · versteckt' : ''}</small>${u.banned ? `<small class="banned">Gesperrt: ${esc(u.banReason || 'ohne Grund')}</small>` : ''}</div>
      ${u.banned ? `<button class="btn small" data-act="admUnban" data-id="${esc(u.id)}">Entsperren</button>` : `<button class="btn small danger" data-act="admBan" data-id="${esc(u.id)}" data-name="${esc(nameOf(u))}">Sperren</button>`}${u.provider === 'password' ? `<button class="btn small" data-act="admReset" data-id="${esc(u.id)}" data-name="${esc(nameOf(u))}">Passwort</button>` : '<span></span>'}</div>`).join('');
  return `<h1>Verwaltung</h1><p class="sub">Ankündigungen, Nutzer und Einstellungen von Wallmax.${adm.error ? ' <span style="color:#ff8a3d">' + esc(adm.error) + '</span>' : ''}</p>
  <h2>Ankündigung veröffentlichen</h2><div class="panel"><div class="annform">
    <input type="text" id="admtitle" maxlength="120" placeholder="Titel">
    <textarea id="admbody" maxlength="2000" rows="4" placeholder="Text (optional)"></textarea>
    <div><button class="btn primary" data-act="admAnnounce">Veröffentlichen</button></div></div></div>
  ${anns.length ? '<h2>Aktuelle Ankündigungen</h2>' + anns.map((x) => `<div class="annc"><h3>${esc(x.title)}</h3>${x.body ? `<p>${esc(x.body)}</p>` : ''}<div class="meta2"><span>${esc(x.author || '')} · ${esc(fmtDate(x.createdAt))}</span><button class="btn small danger" data-act="admDelAnn" data-id="${x.id}">Löschen</button></div></div>`).join('') : ''}
  <h2>Nutzer (${adm.total})</h2><div class="panel"><div class="row"><input type="search" id="admq" placeholder="Name oder Discord-ID suchen" value="${esc(adm.q)}" style="width:280px"><button class="btn" data-act="admSearch">Suchen</button></div>
    ${users || '<div class="dev"><small>Keine Nutzer gefunden.</small></div>'}
    ${adm.users.length < adm.total ? '<div class="row"><button class="btn" data-act="admMore">Mehr laden</button></div>' : ''}</div>
  <h2>Abos · Open Beta</h2><div class="panel"><div class="row"><div class="lbl">Nutzer auswählen<div class="hint">Nutzer über die Suche oben finden. Die Zuteilung wird direkt im Worker-Konto gespeichert.</div></div><select id="admsubuser"${adm.users.length ? '' : ' disabled'}>${adm.users.map((u) => `<option value="${esc(u.id)}" data-tier="${esc(u.tier || 'free')}"${u.id === (subUser && subUser.id) ? ' selected' : ''}>${esc(nameOf(u))} · ${esc(u.id)} · ${esc(TIER_LABEL[u.tier] || 'Free')}</option>`).join('')}</select></div>
    <div class="row"><div class="lbl">Stufe vergeben</div><select id="admsubtier"><option value="free"${!subUser || subUser.tier === 'free' ? ' selected' : ''}>Free</option><option value="go"${subUser && subUser.tier === 'go' ? ' selected' : ''}>Go</option><option value="go_plus"${subUser && subUser.tier === 'go_plus' ? ' selected' : ''}>Go Plus</option><option value="ultimate"${subUser && subUser.tier === 'ultimate' ? ' selected' : ''}>Ultimate</option></select><button class="btn primary" data-act="admSaveSubscription"${adm.users.length ? '' : ' disabled'}>Speichern</button></div></div>
  <h2>Einstellungen</h2><div class="panel">
    ${st ? `<div class="row"><div class="lbl">Discord-Einladungslink</div><input type="text" class="wide" id="admsinvite" value="${esc(st.discordInvite)}" placeholder="https://..."></div>
    <div class="row"><div class="lbl">Info-Text der Startseite</div><textarea id="admsinfo" rows="3" maxlength="1500">${esc(st.appInfo)}</textarea></div>
    <div class="row"><div class="lbl"></div><button class="btn primary" data-act="admSaveSettings">Speichern</button></div>` : '<div class="dev"><small>Wird geladen ...</small></div>'}</div>
  ${st ? `<h2>Admins</h2><div class="panel">${st.admins.map((x) => `<div class="dev"><div><b>${esc(x.id)}</b>${x.super ? '<span class="tag">Haupt-Admin</span>' : ''}</div>${x.super ? '' : `<button class="btn small danger" data-act="admRmAdmin" data-id="${esc(x.id)}">Entfernen</button>`}</div>`).join('')}
    <div class="row"><input type="text" id="admnewadmin" placeholder="Discord-ID eines neuen Admins" style="width:280px"><button class="btn" data-act="admAddAdmin">Hinzufügen</button></div></div>` : ''}`;
}

// --------------------------------------------- Profile (lokal)
const PROF_ERR = {
  name_taken: 'Dieser Name ist schon vergeben.', name_required: 'Bitte gib einen Namen ein.', too_many: 'Dein Profil-Limit für diese Abo-Stufe ist erreicht.',
  cannot_delete_default: 'Das Standard-Profil lässt sich nicht löschen.', not_found: 'Dieses Profil gibt es nicht mehr.'
};

function pageProfiles() {
  const p = S.profiles || { active: 'default', list: [] };
  const profileLimit = S.entitlements && S.entitlements.limits ? S.entitlements.limits.profiles : 5;
  const cards = p.list.map((x) => {
    const act = x.id === p.active;
    return `<div class="profcard${act ? ' on' : ''}"><div class="pfhead"><b>${esc(x.name || 'Standard')}</b>${act ? '<span class="tag">Aktiv</span>' : ''}</div>
      <small>${x.wallpaper ? 'Wallpaper: ' + esc(x.wallpaper) : 'Kein Wallpaper gewählt'}</small>
      <div class="pfbtns">${act ? '' : `<button class="btn small primary" data-act="profSwitch" data-id="${esc(x.id)}">Aktivieren</button>`}
        <button class="btn small" data-act="profRename" data-id="${esc(x.id)}" data-name="${esc(x.name || 'Standard')}">Umbenennen</button>
        ${x.id === 'default' ? '' : `<button class="btn small danger" data-act="profDelete" data-id="${esc(x.id)}" data-name="${esc(x.name)}">Löschen</button>`}</div></div>`;
  }).join('');
  return `<h1>Profile</h1><p class="sub">${p.list.length} von ${capText(profileLimit)} Profilen · ${esc(TIER_LABEL[S.entitlements && S.entitlements.tier] || 'Free')}. Ein Profil merkt sich alle Einstellungen und das aktive Wallpaper. Wechsle zum Beispiel zwischen „Arbeit“, „Zocken“ und „Entspannen“.</p>
  <div class="pfactions"><button class="btn primary" data-act="profCreate"${profileLimit >= 0 && p.list.length >= profileLimit ? ' disabled' : ''}>Profil erstellen</button></div>
  <div class="profgrid">${cards}</div>
  <div class="note"><p>Im Profil gespeichert: Wallpaper, Filter, Effekte, Uhr, Widgets, Wetter-Ort, Slideshow, Zeitplan, Tag/Nacht, Tastenkürzel, Discord-Anzeige, Cursor und alle weiteren Einstellungen. Nicht im Profil: Autostart, eigene Schriften und deine Bibliothek. Alles bleibt auf deinem PC.</p></div>`;
}

function profileDialog() {
  return new Promise((resolve) => {
    const dlg = $('#legal');
    dlg.innerHTML = `<p><b>Profil erstellen</b></p>
      <label class="fld"><span>Name</span><input id="pf-name" type="text" maxlength="40" placeholder="zum Beispiel Zocken"></label>
      <div class="fld"><span>Startwerte</span>
        <label class="radio"><input type="radio" name="pfmode" value="copy" checked> Kopie des aktuellen Profils</label>
        <label class="radio"><input type="radio" name="pfmode" value="empty"> Leer, mit den Standardwerten</label></div>
      <div class="dlg-btns"><button class="btn" id="pf-cancel">Abbrechen</button><button class="btn primary" id="pf-ok">Erstellen</button></div>`;
    const done = (v) => { dlg.close(); resolve(v); };
    $('#pf-cancel').onclick = () => done(null);
    $('#pf-ok').onclick = () => {
      const mode = $('input[name="pfmode"]:checked');
      done({ name: $('#pf-name').value.trim(), mode: mode && mode.value === 'empty' ? 'empty' : 'copy' });
    };
    dlg.oncancel = () => resolve(null);
    dlg.showModal();
    $('#pf-name').focus();
  });
}

const PAGES = { profiles: pageProfiles, home: pageHome, account: pageAccount, admin: pageAdmin, library: pageLibrary, discover: pageDiscover, look: pageLook, widgets: pageWidgets, cursor: pageCursor, auto: pageAuto, settings: pageSettings };
const NAV = [['home', 'Startseite', 'home'], ['library', 'Bibliothek', 'grid'], ['discover', 'Entdecken', 'search'], ['look', 'Anzeige', 'look'], ['widgets', 'Widgets', 'widget'], ['cursor', 'Cursor', 'cursor'], ['auto', 'Automatik', 'auto'], ['profiles', 'Profile', 'profile'], ['settings', 'Einstellungen', 'gear']];

// ------------------------------------------------------------- Rendern
function renderPage() {
  const el = $('#page');
  const top = $('main').scrollTop;
  el.innerHTML = PAGES[page]();
  $('main').scrollTop = top;
  if (page === 'library') ensureThumbs();
  stopRam();
  if (page === 'account' && acc.stale) loadAccount();
  if (page === 'admin' && adm.stale) loadAdmin();
  stopEdPreview();
  stopFxPreview();
  if (page === 'cursor') initCursorPage();
  if (page === 'look') paintClockPreview();
  if (page === 'widgets') paintWidgetStage();
  if (page === 'settings') startRam();
}

const REASON = { manual: 'Pausiert', game: 'Pausiert (Vollbild-App)', battery: 'Pausiert (Akku)', lock: 'Pausiert (gesperrt)', maximized: 'Pausiert (Fenster maximiert)' };

function renderChrome() {
  $('#navlist').innerHTML = navItems().map(([id, t, ic]) => `<button class="navitem${page === id ? ' on' : ''}" data-act="nav" data-page="${id}">${ICON[ic]}<span>${t}</span></button>`).join('');
  const cur = S.library.find((i) => i.id === S.current.default);
  const status = S.paused ? (REASON[S.pauseReasons[0]] || 'Pausiert') : (cur ? 'Läuft' : 'Kein Wallpaper aktiv');
  $('#transport').innerHTML = `<div class="now"><b>${esc(cur ? cur.name : 'Wallmax')}</b>${esc(status)}</div>
    <div class="tbtns">
      <button data-act="prev" aria-label="Zurück">${ICON.prev}</button>
      <button class="main" data-act="pause" aria-label="${S.paused ? 'Fortsetzen' : 'Pausieren'}">${S.pauseReasons.includes('manual') || S.paused ? ICON.play : ICON.pause}</button>
      <button data-act="next" aria-label="Weiter">${ICON.next}</button>
      <button data-act="mute" aria-label="Stumm">${S.muted ? ICON.mute : ICON.vol}</button>
    </div>`;
  renderLogin();
  renderAcctButton();
  const notes = [];
  if (S.attachFailed) {
    notes.push(`<div class="note warn"><p>Das Wallpaper konnte nicht hinter die Desktop-Symbole gesetzt werden.<br><span style="color:var(--muted)">${esc(S.attach.error || 'Unbekannter Fehler')}</span></p>
      <div class="acts"><button class="btn small" data-act="retryAttach">Erneut versuchen</button><button class="btn small" data-act="diag">Diagnose</button></div></div>`);
  }
  if (S.update.state === 'ready') {
    notes.push(`<div class="note"><p>Version ${esc(S.update.version || '')} ist bereit.</p><div class="acts"><button class="btn small primary" data-act="installUpdate">Jetzt neu starten</button></div></div>`);
  }
  $('#banner').innerHTML = notes.join('');
}

// ------------------------------------------------------------ Vorschaubilder
const thumbTried = new Set();
let thumbBusy = false;

function drawThumb(source, w, h) {
  const c = document.createElement('canvas');
  c.width = 320; c.height = 180;
  const g = c.getContext('2d');
  g.fillStyle = '#000';
  g.fillRect(0, 0, 320, 180);
  const r = Math.max(320 / w, 180 / h);
  g.drawImage(source, (320 - w * r) / 2, (180 - h * r) / 2, w * r, h * r);
  return c.toDataURL('image/jpeg', 0.8);
}

function makeThumb(item) {
  return new Promise((resolve) => {
    const fin = (v) => resolve(v);
    if (item.type === 'video') {
      const v = document.createElement('video');
      v.muted = true; v.preload = 'auto';
      v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 10); };
      v.onseeked = () => { try { fin(drawThumb(v, v.videoWidth, v.videoHeight)); } catch (e) { fin(null); } v.removeAttribute('src'); v.load(); };
      v.onerror = () => fin(null);
      v.src = item.url;
      setTimeout(() => fin(null), 8000);
    } else {
      const img = new Image();
      img.onload = () => { try { fin(drawThumb(img, img.naturalWidth, img.naturalHeight)); } catch (e) { fin(null); } };
      img.onerror = () => fin(null);
      img.src = item.url;
      setTimeout(() => fin(null), 8000);
    }
  });
}

async function ensureThumbs() {
  if (thumbBusy) return;
  thumbBusy = true;
  try {
    for (const i of S.library) {
      if (i.thumb || thumbTried.has(i.id) || i.missing || !['image', 'gif', 'video'].includes(i.type)) continue;
      thumbTried.add(i.id);
      const item = i;
      if (i.type === 'video') {
        if (!i.url) continue;
      }
      const data = await makeThumb(item);
      if (data) await window.wm.libThumb(i.id, data);
    }
  } finally { thumbBusy = false; }
}

function patchThumb(id) {
  const i = S.library.find((x) => x.id === id);
  const box = document.querySelector(`[data-tid="${id}"]`);
  if (i && i.thumb && box) box.innerHTML = `<img src="${esc(i.thumb)}" alt="" data-thumb="${id}">`;
}

// ------------------------------------------------------------- Schriften
const uiFonts = new Set();
function applyFonts() {
  for (const f of S.fonts) {
    if (uiFonts.has(f.name)) continue;
    uiFonts.add(f.name);
    new FontFace(f.name, `url("${f.url}")`).load().then((ff) => { document.fonts.add(ff); paintClockPreview(); }).catch(() => {});
  }
}

const CLOCK_PRESETS = { tl: [15, 14], tc: [50, 14], tr: [85, 14], ml: [15, 50], center: [50, 50], mr: [85, 50], bl: [15, 86], bc: [50, 86], br: [85, 86] };

// Gleiche Rechnung wie im Wallpaper-Fenster, damit die Vorschau genau zeigt, wo die Uhr landet.
function clockBox(W, H, w, h, xPct, yPct) {
  const padX = W * 0.05;
  const padY = H * 0.05;
  const cx = (Number.isFinite(xPct) ? xPct : 50) / 100 * W;
  const cy = (Number.isFinite(yPct) ? yPct : 50) / 100 * H;
  return {
    left: Math.min(Math.max(cx - w / 2, padX), Math.max(padX, W - padX - w)),
    top: Math.min(Math.max(cy - h / 2, padY), Math.max(padY, H - padY - h))
  };
}

function paintClockPreview() {
  const box = $('#clockprev');
  const stage = $('#clockstage');
  if (!box || !stage) return;
  const W = stage.clientWidth;
  const H = stage.clientHeight;
  if (!W || !H) return;
  const c = S.settings.clock;
  const loc = c.lang === 'en' ? 'en-US' : 'de-DE';
  const now = new Date();
  const t = box.children[0];
  const d = box.children[1];
  box.style.fontFamily = `"${c.font}", "Segoe UI", sans-serif`;
  box.style.fontWeight = String(c.weight);
  box.style.color = c.color;
  box.style.opacity = String(c.opacity / 100);
  box.style.textShadow = c.shadow ? '0 2px 14px rgba(0,0,0,.7)' : 'none';
  t.style.fontSize = (c.size / 10.8 * H / 100) + 'px';
  d.style.fontSize = ((c.show === 'date' ? c.size * 0.5 : c.size * 0.28) / 10.8 * H / 100) + 'px';
  t.style.display = c.show === 'date' ? 'none' : '';
  d.style.display = c.show === 'time' ? 'none' : '';
  t.textContent = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit', second: c.seconds ? '2-digit' : undefined, hour12: !c.h24 }).format(now);
  d.textContent = new Intl.DateTimeFormat(loc, c.dateFormat === 'long' ? { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' } : { day: '2-digit', month: '2-digit', year: 'numeric' }).format(now);
  const b = clockBox(W, H, box.offsetWidth, box.offsetHeight, c.x, c.y);
  box.style.left = b.left + 'px';
  box.style.top = b.top + 'px';
}

function setClockPos(x, y) {
  const r = (v) => Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
  const nx = r(x);
  const ny = r(y);
  S.settings.clock.x = nx;
  S.settings.clock.y = ny;
  queue({ clock: { x: nx, y: ny } });
  paintClockPreview();
  document.querySelectorAll('.posgrid button').forEach((b) => {
    const p = CLOCK_PRESETS[b.dataset.v];
    b.classList.toggle('on', !!p && Math.round(nx) === p[0] && Math.round(ny) === p[1]);
  });
}

// Uhr in der Vorschau ziehen
let clockDrag = null;
document.addEventListener('pointerdown', (e) => {
  const box = e.target.closest && e.target.closest('#clockprev');
  if (!box) return;
  const r = box.getBoundingClientRect();
  clockDrag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
  try { box.setPointerCapture(e.pointerId); } catch (x) { /* ignorieren */ }
  box.focus();
  e.preventDefault();
});
document.addEventListener('pointermove', (e) => {
  if (!clockDrag) return;
  const stage = $('#clockstage');
  const box = $('#clockprev');
  if (!stage || !box) return;
  const sr = stage.getBoundingClientRect();
  const left = e.clientX - sr.left - clockDrag.dx;
  const top = e.clientY - sr.top - clockDrag.dy;
  setClockPos((left + box.offsetWidth / 2) / sr.width * 100, (top + box.offsetHeight / 2) / sr.height * 100);
});
const endDrag = () => { clockDrag = null; };
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', endDrag);
document.addEventListener('keydown', (e) => {
  if (!e.target.closest || !e.target.closest('#clockprev')) return;
  const step = e.shiftKey ? 5 : 1;
  const c = S.settings.clock;
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  if (!moves[e.key]) return;
  e.preventDefault();
  setClockPos(c.x + moves[e.key][0], c.y + moves[e.key][1]);
});
window.addEventListener('resize', paintClockPreview);

// ------------------------------------------------------------- Aktionen
const ACTIONS = {
  nav: (el) => {
    page = el.dataset.page;
    if (wxs.preview) { wxs.preview = ''; updateWeatherKind(); }
    if (page === 'account') acc.stale = true;
    if (page === 'admin') adm.stale = true;
    renderPage();
    renderChrome();
    if (page === 'discover' && !disc.loaded && !disc.loading) discSearch(1);
  },
  apply: (el) => window.wm.apply(el.dataset.id),
  fav: (el) => window.wm.libFav(el.dataset.id),
  export: async (el) => {
    const r = await window.wm.libExport(el.dataset.id);
    if (r && !r.canceled) toast(r.message);
  },
  rename: async (el) => {
    const it = S.library.find((i) => i.id === el.dataset.id);
    const v = it && await askDialog('Neuer Name', it.name, true);
    if (v) window.wm.libRename(it.id, v);
  },
  remove: async (el) => {
    const it = S.library.find((i) => i.id === el.dataset.id);
    if (it && await askDialog(`„${it.name}“ aus der Bibliothek entfernen? Die Datei selbst bleibt erhalten.`, '', false)) window.wm.libRemove(it.id);
  },
  add: async () => { const r = await window.wm.libPick(); if (r) toastAdded(r); },
  filter: (el) => { filter = el.dataset.v; renderPage(); },
  widgetAdd: () => {
    const list = S.settings.widgets;
    if (list.length >= 8) return toast('Es sind höchstens 8 Widgets möglich.');
    const type = $('#wtype').value;
    if (!WIDGET_DEFAULTS[type]) return;
    list.push(Object.assign({ id: crypto.randomUUID(), type, enabled: true, monitor: 'all' }, WIDGET_DEFAULTS[type]));
    queue({ widgets: list });
    renderPage();
  },
  widgetDel: (el) => {
    S.settings.widgets.splice(Number(el.dataset.i), 1);
    queue({ widgets: S.settings.widgets });
    renderPage();
  },
  news: async () => showNews((await window.wm.changelog()).slice(0, 6), false),
  openUrl: (el) => window.wm.openUrl(el.dataset.url),
  edslot: (el) => { ed.slot = el.dataset.k; ed.frame = 0; ed.prevIdx = 0; renderPage(); },
  edtool: (el) => { ed.tool = el.dataset.t; renderPage(); },
  edswatch: (el) => { ed.color = el.dataset.c; if (ed.tool === 'eraser' || ed.tool === 'picker' || ed.tool === 'hotspot') ed.tool = 'pencil'; renderPage(); },
  edmirror: () => { ed.mirror = !ed.mirror; renderPage(); },
  edonion: () => { ed.onion = !ed.onion; renderPage(); },
  edundo: () => { if (!ed.pix || !ed.undo.length) return; ed.redo.push(ed.pix.slice()); ed.pix = ed.undo.pop(); edCommit(); edRepaintAll(); },
  edredo: () => { if (!ed.pix || !ed.redo.length) return; ed.undo.push(ed.pix.slice()); ed.pix = ed.redo.pop(); edCommit(); edRepaintAll(); },
  edflipH: () => ed.pix && edReplaceFrame(Pixel.flipH(ed.pix, edSlot().size)),
  edflipV: () => ed.pix && edReplaceFrame(Pixel.flipV(ed.pix, edSlot().size)),
  edrot: () => ed.pix && edReplaceFrame(Pixel.rot90(ed.pix, edSlot().size)),
  edshift: (el) => { if (!ed.pix) return; const [dx, dy] = el.dataset.d.split(',').map(Number); edReplaceFrame(Pixel.shift(ed.pix, edSlot().size, dx, dy)); },
  edclear: () => ed.pix && edReplaceFrame(Pixel.blank(edSlot().size)),
  edframe: (el) => { ed.frame = Number(el.dataset.i); ed.prevIdx = ed.frame; edLoad(); renderPage(); },
  edaddframe: () => {
    const s = edSlot();
    if (!s || s.frames.length >= 12) return;
    s.frames.splice(ed.frame + 1, 0, s.frames[ed.frame]);
    ed.frame += 1;
    edSave();
    edLoad();
    renderPage();
  },
  edrmframe: () => {
    const s = edSlot();
    if (!s || s.frames.length <= 1) return;
    s.frames.splice(ed.frame, 1);
    ed.frame = Math.max(0, ed.frame - 1);
    edSave();
    edLoad();
    renderPage();
  },
  edstart: () => { edEnsure(); ed.frame = 0; edSave(); edLoad(); renderPage(); },
  edpreset: () => {
    const kind = $('#edpreset').value;
    const s = edSlot() || edEnsure();
    const p = Pixel.preset(kind, s.size);
    s.frames = p.frames.map((f) => Pixel.b64enc(f));
    s.hx = Math.max(0, Math.min(s.size - 1, p.hx));
    s.hy = Math.max(0, Math.min(s.size - 1, p.hy));
    s.speed = p.frames.length > 1 ? 80 : s.speed;
    ed.frame = 0;
    edSave();
    edLoad();
    renderPage();
  },
  edimport: () => { const f = $('#edfile'); if (f) f.click(); },
  edreset: () => { edSlots()[ed.slot] = null; edSave(); ed.pix = null; ed.frame = 0; renderPage(); },
  cursorRestore: async () => {
    S.settings.cursor.pointer.enabled = false;
    queue({ cursor: { pointer: { enabled: false } } });
    await window.wm.cursorRestore();
    toast('Windows-Mauszeiger wiederhergestellt');
    renderPage();
  },
  login: async () => { const r = await window.wm.authLogin(); if (r && r.ok === false) toast('Anmeldung nicht möglich.'); },
  loginCancel: () => window.wm.authCancel(),
  legal: (el) => showLegal(el.dataset.k),
  accCopy: async () => { await window.wm.copy(S.auth.user.id); toast('Discord-ID kopiert'); },
  accLogout: async () => { await window.wm.authLogout(); },
  accRevoke: async (el) => {
    const r = await window.wm.api('POST', '/api/me/sessions/revoke', { id: el.dataset.id });
    toast(r.status === 200 ? 'Gerät abgemeldet' : apiMsg(r));
    loadAccount();
  },
  accDelete: async () => {
    if (!(await askDialog('Konto und alle gespeicherten Daten auf dem Server wirklich löschen? Das lässt sich nicht rückgängig machen.', '', false))) return;
    const r = await window.wm.api('POST', '/api/me/delete', {});
    if (r.status === 200) { toast('Konto gelöscht'); await window.wm.authLogout(); } else toast(apiMsg(r));
  },
  admAnnounce: async () => {
    const title = $('#admtitle').value.trim();
    if (!title) return toast('Bitte gib einen Titel ein.');
    const r = await window.wm.api('POST', '/api/admin/announcements', { title, body: $('#admbody').value });
    if (r.status === 200) { toast('Ankündigung veröffentlicht'); await window.wm.authRefresh(); } else toast(apiMsg(r));
  },
  admDelAnn: async (el) => {
    const r = await window.wm.api('DELETE', '/api/admin/announcements/' + el.dataset.id);
    if (r.status === 200) { toast('Ankündigung gelöscht'); await window.wm.authRefresh(); renderPage(); } else toast(apiMsg(r));
  },
  admSearch: () => { adm.q = $('#admq').value.trim(); loadAdmin(false); },
  admMore: () => loadAdmin(true),
  admBan: async (el) => {
    const reason = await askDialog(`Grund für die Sperre von ${el.dataset.name}:`, '', true);
    if (reason === null) return;
    const r = await window.wm.api('POST', '/api/admin/ban', { id: el.dataset.id, reason });
    toast(r.status === 200 ? 'Nutzer gesperrt' : apiMsg(r));
    loadAdmin(false);
  },
  admUnban: async (el) => {
    const r = await window.wm.api('POST', '/api/admin/unban', { id: el.dataset.id });
    toast(r.status === 200 ? 'Sperre aufgehoben' : apiMsg(r));
    loadAdmin(false);
  },
  admSaveSubscription: async () => {
    const userId = $('#admsubuser') && $('#admsubuser').value;
    const tier = $('#admsubtier') && $('#admsubtier').value;
    if (!userId || !tier) return toast('Bitte zuerst einen Nutzer auswählen.');
    const r = await window.wm.api('POST', '/api/admin/subscription', { id: userId, tier });
    if (r.status === 200) { toast(`Abo auf ${TIER_LABEL[tier]} gesetzt`); adm.subUser = userId; await window.wm.authRefresh(); await loadAdmin(false); }
    else toast(apiMsg(r));
  },
  admSaveSettings: async () => {
    const r = await window.wm.api('PUT', '/api/admin/settings', { discordInvite: $('#admsinvite').value.trim(), appInfo: $('#admsinfo').value });
    if (r.status === 200) { adm.settings = r.json; toast('Gespeichert'); await window.wm.authRefresh(); } else toast(apiMsg(r));
  },
  admAddAdmin: async () => {
    const r = await window.wm.api('POST', '/api/admin/admins', { id: $('#admnewadmin').value.trim() });
    if (r.status === 200) { adm.settings = r.json; toast('Admin hinzugefügt'); renderPage(); } else toast(apiMsg(r));
  },
  admRmAdmin: async (el) => {
    const r = await window.wm.api('DELETE', '/api/admin/admins/' + el.dataset.id);
    if (r.status === 200) { adm.settings = r.json; toast('Admin entfernt'); renderPage(); } else toast(apiMsg(r));
  },
  loginTab: (el) => { lg.tab = el.dataset.tab; lg.sig = ''; renderLogin(); },
  loginMode: (el) => { lg.mode = el.dataset.mode; lg.sig = ''; renderLogin(); },
  pwToggle: (el) => {
    const ids = ['#pw-pass', '#pw-pass2'];
    const show = el.textContent !== 'Verbergen';
    ids.forEach((id) => { const i = $(id); if (i) i.type = show ? 'text' : 'password'; });
    el.textContent = show ? 'Verbergen' : 'Anzeigen';
  },
  pwSubmit: async () => {
    const err = (t) => { const e = $('#pw-err'); e.hidden = false; e.textContent = t; };
    const mode = lg.mode;
    const user = $('#pw-user').value.trim();
    const pass = $('#pw-pass').value;
    if (!/^[A-Za-z0-9_]{3,20}$/.test(user)) return err(PW_ERR.bad_username);
    if (mode === 'register') {
      if (pass.length < 8) return err(WEAK.too_short);
      if (pass !== $('#pw-pass2').value) return err('Die beiden Passwörter sind verschieden.');
    } else if (!pass) return err('Bitte gib dein Passwort ein.');
    const r = await window.wm.authPassword(mode, user, pass, mode === 'register' ? $('#pw-name').value.trim() : '');
    if (!r || !r.ok) { if (r && r.error === 'banned') return; err(authErrText(r || { error: 'error' })); }
  },
  mcSubmit: async () => {
    const err = (t) => { const e = $('#mc-err'); e.hidden = false; e.textContent = t; };
    const cur = $('#mc-cur').value;
    const next = $('#mc-new').value;
    if (!cur) return err('Bitte gib das Einmal-Passwort ein.');
    if (next.length < 8) return err(WEAK.too_short);
    if (next !== $('#mc-new2').value) return err('Die beiden Passwörter sind verschieden.');
    const r = await window.wm.api('POST', '/api/me/password', { current: cur, next });
    if (r.status !== 200) return err(r.json && r.json.error === 'invalid_credentials' ? 'Das Einmal-Passwort stimmt nicht.' : apiMsg(r));
    await window.wm.authRefresh();
  },
  accColor: (el) => {
    prof.color = el.dataset.c;
    document.querySelectorAll('.sw').forEach((b) => b.classList.toggle('on', b.dataset.c === prof.color));
  },
  accSaveProfile: async () => {
    const body = { displayName: $('#prof-name').value.trim(), bio: $('#prof-bio').value.trim() };
    if (S.auth.user.provider === 'password' && prof.color) body.color = prof.color;
    if (!body.displayName) return toast('Bitte gib einen Namen ein.');
    const r = await window.wm.api('POST', '/api/me/profile', body);
    if (r.status === 200) { toast('Profil gespeichert'); await window.wm.authRefresh(); } else toast(apiMsg(r));
  },
  accChangePw: async () => {
    const cur = $('#pwc-cur').value;
    const next = $('#pwc-new').value;
    if (!cur) return toast('Bitte gib dein aktuelles Passwort ein.');
    if (next.length < 8) return toast(WEAK.too_short);
    if (next !== $('#pwc-new2').value) return toast('Die beiden Passwörter sind verschieden.');
    const r = await window.wm.api('POST', '/api/me/password', { current: cur, next });
    if (r.status === 200) { toast('Passwort geändert'); ['#pwc-cur', '#pwc-new', '#pwc-new2'].forEach((id) => { $(id).value = ''; }); loadAccount(); } else toast(apiMsg(r));
  },
  profile: async (el) => {
    const r = await window.wm.api('GET', '/api/users/' + encodeURIComponent(el.dataset.id));
    if (r.status !== 200) return toast('Dieses Profil ist nicht verfügbar.');
    const u = r.json.user;
    const dlg = $('#legal');
    dlg.innerHTML = `<div class="pcard">${avatarHtml(u, 'big')}<h3>${esc(nameOf(u))}</h3>${u.provider === 'password' ? `<p class="sub">@${esc(u.username)}</p>` : ''}
      <p class="pbio">${u.bio ? esc(u.bio) : '<span style="color:var(--faint)">Noch kein Kurztext.</span>'}</p>
      <p class="fine">${r.json.online ? 'Gerade online' : 'Offline'} · Dabei seit ${esc(fmtDate(r.json.memberSince))}</p></div>
      <div class="dlg-btns"><button class="btn primary" id="legal-close">Schließen</button></div>`;
    $('#legal-close').onclick = () => dlg.close();
    dlg.showModal();
  },
  admReset: async (el) => {
    if (!(await askDialog(`Passwort von ${el.dataset.name} zurücksetzen? Alle seine Geräte werden abgemeldet und er muss ein neues Passwort wählen.`, '', false))) return;
    const r = await window.wm.api('POST', '/api/admin/reset-password', { id: el.dataset.id });
    if (r.status !== 200) return toast(apiMsg(r));
    const dlg = $('#legal');
    dlg.innerHTML = `<p><b>Einmal-Passwort für ${esc(el.dataset.name)}</b></p><p class="tmp">${esc(r.json.tempPassword)}</p>
      <p class="fine">Gib es nur diesem Nutzer weiter. Es wird nicht noch einmal angezeigt. Nach der Anmeldung muss er ein neues Passwort wählen.</p>
      <div class="dlg-btns"><button class="btn" id="tmp-copy">Kopieren</button><button class="btn primary" id="legal-close">Schließen</button></div>`;
    $('#tmp-copy').onclick = async () => { await window.wm.copy(r.json.tempPassword); toast('Kopiert'); };
    $('#legal-close').onclick = () => dlg.close();
    dlg.showModal();
  },
  profCreate: async () => {
    const v = await profileDialog();
    if (!v) return;
    const r = await window.wm.profCreate(v.name, v.mode);
    toast(r.ok ? 'Profil erstellt' : (PROF_ERR[r.error] || 'Das hat nicht geklappt.'));
  },
  profSwitch: async (el) => {
    const r = await window.wm.profSwitch(el.dataset.id);
    toast(r.ok ? 'Profil aktiviert' : (PROF_ERR[r.error] || 'Das hat nicht geklappt.'));
  },
  profRename: async (el) => {
    const name = await askDialog('Neuer Name für das Profil:', el.dataset.name, true);
    if (name === null) return;
    const r = await window.wm.profRename(el.dataset.id, name);
    toast(r.ok ? 'Umbenannt' : (PROF_ERR[r.error] || 'Das hat nicht geklappt.'));
  },
  profDelete: async (el) => {
    if (!(await askDialog(`Profil „${el.dataset.name}“ wirklich löschen? Seine Einstellungen gehen verloren.`, '', false))) return;
    const r = await window.wm.profDelete(el.dataset.id);
    toast(r.ok ? 'Profil gelöscht' : (PROF_ERR[r.error] || 'Das hat nicht geklappt.'));
  },
  lang: (el) => {
    const l = el.dataset.l === 'en' ? 'en' : 'de';
    if (S.settings.lang === l) return;
    S.settings.lang = l;
    I18N.setLang(l);
    window.wm.setSettings({ lang: l });
    if (page === 'settings') renderPage();
    lg.sig = '';
    if (!S.auth.allowed) renderLogin();
  },
  geoSearch: async () => {
    const q = ($('#wx-q').value || '').trim();
    if (q.length < 2) return toast('Bitte gib mindestens zwei Buchstaben ein.');
    const r = await window.wm.geoSearch(q);
    if (!r || !r.ok) return toast((r && r.error) || 'Die Suche hat nicht geklappt.');
    wxs.results = r.results;
    $('#wxres').innerHTML = r.results.length ? wxResultsHtml() : '<span class="hint" style="padding:8px 4px">Keinen Ort gefunden.</span>';
  },
  geoPick: async (el) => {
    const r = wxs.results[Number(el.dataset.i)];
    if (!r) return;
    const loc = { city: 'custom', name: r.name, lat: r.lat, lon: r.lon };
    Object.assign(S.settings.location, loc);
    window.wm.setSettings({ location: loc });
    wxs.results = [];
    $('#wxres').innerHTML = '';
    $('#wx-q').value = '';
    toast('Ort gesetzt: ' + r.name);
    await refreshWeatherUi(true);
  },
  wxRefresh: async () => { await refreshWeatherUi(true); toast(wxs.error ? 'Das Wetter konnte nicht geladen werden.' : 'Wetter aktualisiert'); },
  wxPreview: (el) => {
    wxs.preview = el.dataset.v || '';
    document.querySelectorAll('[data-act="wxPreview"]').forEach((b) => b.classList.toggle('on', (b.dataset.v || '') === wxs.preview));
    updateWeatherKind();
  },
  discSearch: () => discSearch(1),
  discPage: (el) => discSearch((disc.meta ? disc.meta.page : 1) + Number(el.dataset.d)),
  discCat: (el) => {
    const i = Number(el.dataset.i);
    const arr = disc.cats.split('');
    arr[i] = arr[i] === '1' ? '0' : '1';
    if (!arr.includes('1')) return;
    disc.cats = arr.join('');
    discSearch(1);
  },
  whdetail: (el) => showWhDetail(el.dataset.id),
  whget: (el) => whDownload(el.dataset.id, false),
  whset: async (el) => { if (await whDownload(el.dataset.id, true)) $('#wh-detail').close(); },
  whopen: (el) => window.wm.whOpen(el.dataset.wid),
  whclose: () => $('#wh-detail').close(),
  fit: (el) => { S.settings.fit = el.dataset.v; queue({ fit: el.dataset.v }); renderPage(); },
  clockshow: (el) => { S.settings.clock.show = el.dataset.v; queue({ clock: { show: el.dataset.v } }); renderPage(); },
  clockpos: (el) => { const p = CLOCK_PRESETS[el.dataset.v]; if (p) setClockPos(p[0], p[1]); },
  fontAdd: () => window.wm.fontAdd(),
  fontRemove: (el) => window.wm.fontRemove(el.dataset.name),
  ruleAdd: () => {
    const rules = S.settings.schedule.rules;
    rules.push({ id: crypto.randomUUID(), from: '08:00', to: '18:00', wallpaperId: S.library[0].id });
    queue({ schedule: { rules } });
    renderPage();
  },
  ruleDel: (el) => {
    const rules = S.settings.schedule.rules;
    rules.splice(Number(el.dataset.n), 1);
    queue({ schedule: { rules } });
    renderPage();
  },
  lock: async (el) => {
    el.disabled = true;
    const r = await window.wm.lockScreen();
    el.disabled = false;
    toast(r.message);
  },
  prev: () => window.wm.prev(),
  next: () => window.wm.next(),
  pause: () => window.wm.togglePause(),
  mute: () => window.wm.toggleMute(),
  openDiscord: () => window.wm.openDiscord(),
  retryAttach: () => window.wm.retryAttach(),
  reinitializeMonitor: async (el) => {
    el.disabled = true;
    const r = await window.wm.reinitializeMonitor(Number(el.dataset.id));
    el.disabled = false;
    if (!r.ok) toast(r.error || 'Monitor konnte nicht initialisiert werden.');
    else toast('Wallpaper auf dem Monitor wird neu initialisiert.');
  },
  showLog: () => window.wm.showLog(),
  restart: () => window.wm.restart(),
  diag: async () => {
    const dlg = $('#diag');
    $('#diag-text').textContent = 'Wird erstellt ...';
    dlg.showModal();
    const text = await window.wm.diag();
    $('#diag-text').textContent = text;
    $('#diag-copy').onclick = async () => { await window.wm.copy(text); toast('Diagnose kopiert'); };
    $('#diag-close').onclick = () => dlg.close();
  },
  checkUpdate: () => window.wm.checkUpdate(),
  installUpdate: () => window.wm.installUpdate(),
  'win-min': () => window.wm.win('min'),
  'win-max': () => window.wm.win('max'),
  'win-close': () => window.wm.win('close')
};

function toastAdded(r) {
  if (r.limitReached && !r.added) return toast(`Bibliothekslimit erreicht (${r.limit}). Mit einem höheren Beta-Abo kannst du mehr Wallpaper hinzufügen.`);
  if (r.error) return toast('Fehler: ' + r.error);
  if (r.errors && r.errors.length && !r.added) return toast('Fehler: ' + r.errors[0]);
  if (r.added) toast(`${r.added} hinzugefügt${r.skipped ? `, ${r.skipped} übersprungen` : ''}${r.limitReached ? ` · Limit ${r.limit} erreicht` : ''}${r.errors && r.errors.length ? `, ${r.errors.length} fehlgeschlagen` : ''}`);
  else toast('Nichts hinzugefügt. Dateityp nicht unterstützt oder schon vorhanden.');
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !ACTIONS[el.dataset.act]) return;
  ACTIONS[el.dataset.act](el);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'disc-q') { e.preventDefault(); discSearch(1); return; }
  if (e.key === 'Enter' && e.target.id === 'wx-q') { e.preventDefault(); ACTIONS.geoSearch(); return; }
  if (e.key === 'Enter' && e.target.id === 'admq') { e.preventDefault(); ACTIONS.admSearch(); return; }
  if (e.key === 'Enter' && /^pw-/.test(e.target.id || '')) { e.preventDefault(); ACTIONS.pwSubmit(); return; }
  if (e.key === 'Enter' && /^mc-/.test(e.target.id || '')) { e.preventDefault(); ACTIONS.mcSubmit(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('card')) {
    e.preventDefault();
    ACTIONS.apply(e.target);
  }
});

// Glas-Effekt und bewegter Hintergrund lassen sich abschalten (hilft auf schwachen PCs)
// ----------------------------------------------------------------- Wetter in der Oberfläche
const wxs = { preview: '', timer: 0, interval: 0, error: '', results: [], fx: null };
const WX_SVG = {
  clear: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  night: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
  cloud: '<path d="M7 18a4 4 0 010-8 5.5 5.5 0 0110.6 1.2A3.4 3.4 0 0117 18z"/>',
  fog: '<path d="M4 9h16M3 13h14M6 17h14"/>',
  rain: '<path d="M7 14a4 4 0 010-8 5.5 5.5 0 0110.6 1.2A3.4 3.4 0 0117 14z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  snow: '<path d="M7 13a4 4 0 010-8 5.5 5.5 0 0110.6 1.2A3.4 3.4 0 0117 13z"/><path d="M8 17h.01M12 19h.01M16 17h.01M10 21h.01M14 21h.01"/>',
  storm: '<path d="M7 13a4 4 0 010-8 5.5 5.5 0 0110.6 1.2A3.4 3.4 0 0117 13z"/><path d="M12 13l-2.5 4h3L11 21"/>'
};
const wxIconKey = (k) => (k.type === 'clear' ? (k.day ? 'clear' : 'night') : k.type);
const fmtTemp = (c) => (S.settings.ui.weather.unit === 'f' ? Math.round(c * 9 / 5 + 32) + ' °F' : Math.round(c) + ' °C');
function placeName() {
  const L = S.settings.location;
  const c = L.city !== 'custom' ? CITIES.find((x) => x[0] === L.city) : null;
  return c ? c[1] : (L.name || `${Number(L.lat).toFixed(2)}, ${Number(L.lon).toFixed(2)}`);
}
function weatherKindNow() {
  if (wxs.preview) return WeatherFx.PREVIEWS[wxs.preview];
  return S.weather ? WeatherFx.kind(S.weather.code, S.weather.isDay) : null;
}
function weatherChipHtml() {
  if (!S.weather) return '';
  const k = WeatherFx.kind(S.weather.code, S.weather.isDay);
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${WX_SVG[wxIconKey(k)]}</svg><div><b>${esc(fmtTemp(S.weather.temp))}</b><span>${esc(S.weather.text)}</span></div><small>${esc(placeName())}</small>`;
}
function weatherNowText() {
  if (wxs.error) return 'Wetter konnte nicht geladen werden: ' + wxs.error;
  return S.weather ? `${fmtTemp(S.weather.temp)} · ${S.weather.text}` : 'Noch nicht geladen';
}
function renderWeatherBits() {
  const chip = $('#wxchip');
  if (chip) { const h = weatherChipHtml(); chip.innerHTML = h; chip.hidden = !h; }
  const now = $('#wxnow'); if (now) now.textContent = weatherNowText();
  const place = $('#wxplace'); if (place) place.textContent = placeName();
}
function updateWeatherKind() { if (wxs.fx) wxs.fx.set(weatherKindNow()); }
async function refreshWeatherUi(force) {
  const r = await window.wm.weatherGet(!!force);
  if (r && r.ok) { S.weather = r.weather; wxs.error = ''; } else wxs.error = (r && r.error) || 'Unbekannter Fehler';
  updateWeatherKind();
  renderWeatherBits();
}
function scheduleWeather(cfg) {
  const mins = [10, 30, 60, 120].includes(Number(cfg.interval)) ? Number(cfg.interval) : 30;
  if (cfg.effects === false) { clearInterval(wxs.timer); wxs.timer = 0; wxs.interval = 0; return; }
  if (wxs.timer && wxs.interval === mins) return;
  clearInterval(wxs.timer);
  wxs.interval = mins;
  wxs.timer = setInterval(() => refreshWeatherUi(false), mins * 60000);
  refreshWeatherUi(false);
}
function applyWeather() {
  const cfg = (S && S.settings && S.settings.ui && S.settings.ui.weather) || {};
  document.body.classList.toggle('nowx', cfg.effects === false);
  if (wxs.fx) { wxs.fx.setEnabled(cfg.effects !== false); updateWeatherKind(); }
  scheduleWeather(cfg);
  renderWeatherBits();
}
function initWeather() {
  const c = $('#wx');
  if (!c || typeof WeatherFx === 'undefined' || !c.getContext) return;
  try { wxs.fx = WeatherFx.create(c); } catch (e) { wxs.fx = null; }
  applyWeather();
}

function applyLang() {
  const l = (S && S.settings && S.settings.lang) === 'en' ? 'en' : 'de';
  if (I18N.lang() !== l) I18N.setLang(l);
}

function applyUiFlags() {
  const ui = (S && S.settings && S.settings.ui) || {};
  document.body.classList.toggle('noblur', ui.blur === false);
  document.body.classList.toggle('nomotion', ui.motion === false);
  applyLang();
  applyWeather();
}

function onField(e) {
  const t = e.target;
  if (t.dataset && t.dataset.acc === 'hidden') {
    if (e.type !== 'change') return;
    S.auth.hidden = t.checked;
    window.wm.api('POST', '/api/me/privacy', { hidden: t.checked }).then((r) => { if (r.status !== 200) toast(apiMsg(r)); window.wm.authRefresh(); });
    return;
  }
  if (t.dataset && t.dataset.ed) {
    const s = edSlot();
    if (t.dataset.ed === 'color') { ed.color = t.value; return; }
    if (!s) return;
    if (t.dataset.ed === 'speed') {
      s.speed = Number(t.value);
      const o = $('#edspeed');
      if (o) o.textContent = s.speed + ' ms';
      edSave();
      if (e.type === 'change') startEdPreview();
      return;
    }
    if (t.dataset.ed === 'size' && e.type === 'change') {
      const to = Number(t.value);
      if (!CUR_SIZES.includes(to) || to === s.size) return;
      edCommit();
      s.frames = s.frames.map((f) => Pixel.b64enc(Pixel.resample(Pixel.b64dec(f), s.size, to)));
      s.hx = Math.min(to - 1, Math.round(s.hx * to / s.size));
      s.hy = Math.min(to - 1, Math.round(s.hy * to / s.size));
      s.size = to;
      edSave();
      edLoad();
      renderPage();
    }
    return;
  }
  if (t.dataset && t.dataset.w) {
    if (e.type === 'input' && (t.type === 'checkbox' || t.tagName === 'SELECT')) return;
    const [i, field, kind] = t.dataset.w.split(':');
    const w = S.settings.widgets[Number(i)];
    if (!w) return;
    if (kind === 'num' && (t.value === '' || !Number.isFinite(Number(t.value)))) return;
    w[field] = kind === 'bool' ? t.checked : kind === 'num' ? Number(t.value) : t.value;
    queue({ widgets: S.settings.widgets });
    const out = document.getElementById(`out-w-${i}-${field}`);
    if (out) out.textContent = w[field];
    paintWidgetStage();
    return;
  }
  if (t.dataset && t.dataset.city) {
    if (e.type !== 'change') return;
    const c = CITIES.find((x) => x[0] === t.value);
    const loc = c ? { city: c[0], lat: c[2], lon: c[3] } : { city: 'custom' };
    Object.assign(S.settings.location, loc);
    queue({ location: loc });
    renderPage();
    return;
  }
  if (t.dataset && t.dataset.disc) {
    disc[t.dataset.disc] = t.value;
    if (e.type === 'change' && t.tagName === 'SELECT') discSearch(1);
    return;
  }
  if (t.id === 'search') { query = t.value; const pos = t.selectionStart; renderPage(); const s = $('#search'); s.focus(); s.setSelectionRange(pos, pos); return; }
  if (t.dataset.mon !== undefined) {
    if (e.type === 'change' && t.value) window.wm.apply(t.value, Number(t.dataset.mon));
    return;
  }
  if (t.dataset.rule) {
    if (e.type !== 'change') return;
    const [n, field] = t.dataset.rule.split(':');
    S.settings.schedule.rules[Number(n)][field] = t.value;
    queue({ schedule: { rules: S.settings.schedule.rules } });
    return;
  }
  if (!t.dataset.set) return;
  if (e.type === 'input' && (t.type === 'checkbox' || t.tagName === 'SELECT')) return;
  const kind = t.dataset.kind;
  let v = kind === 'bool' ? t.checked : kind === 'num' ? Number(t.value) : t.value;
  if (kind === 'num' && (t.value === '' || !Number.isFinite(v))) return;
  if (/\.weight$/.test(t.dataset.set)) v = Number(v);
  if (t.dataset.set === 'location.lat') v = Math.max(-90, Math.min(90, v));
  if (t.dataset.set === 'location.lon') v = Math.max(-180, Math.min(180, v));
  if (t.dataset.set.startsWith('location.') && Number.isFinite(v) && S.settings.location.city !== 'custom') {
    S.settings.location.city = 'custom';
    queue({ location: { city: 'custom' } });
  }
  if (t.dataset.set === 'panorama' && v) { S.settings.perMonitor = false; queue({ perMonitor: false }); }
  if (t.dataset.set === 'perMonitor' && v) { S.settings.panorama = false; queue({ panorama: false }); }
  setPath(S.settings, t.dataset.set, v);
  if (t.dataset.set.startsWith('ui.')) applyUiFlags();
  queue(nested(t.dataset.set, v));
  const out = document.getElementById('out-' + t.dataset.set.replace(/\./g, '-'));
  if (out) out.textContent = v + (t.dataset.unit || '');
  if (t.dataset.set.startsWith('clock.')) paintClockPreview();
  if (t.dataset.rerender && e.type === 'change') renderPage();
}
document.addEventListener('input', onField);
document.addEventListener('change', onField);
document.addEventListener('change', (e) => {
  if (e.target.id !== 'admsubuser') return;
  const tier = e.target.selectedOptions[0] && e.target.selectedOptions[0].dataset.tier;
  if (tier && $('#admsubtier')) $('#admsubtier').value = tier;
  adm.subUser = e.target.value;
});

// Drag & Drop (die Dateipfade liest das Preload-Skript)
let dragDepth = 0;
document.addEventListener('dragenter', () => { dragDepth++; $('#drop').classList.add('show'); });
document.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#drop').classList.remove('show'); });
document.addEventListener('drop', () => { dragDepth = 0; $('#drop').classList.remove('show'); });
window.addEventListener('wm-dropped', (e) => toastAdded(e.detail || {}));

// ---------------------------------------------------------------- Start
let lastAuthKey = '';
function onEvent(ev) {
  const keep = (pendingTimer || edPending()) ? S.settings : null;
  S = ev.state;
  if (keep) S.settings = keep;
  applyFonts();
  applyUiFlags();
  if (ev.reason === 'weather') { updateWeatherKind(); renderWeatherBits(); return; }
  if (ev.reason === 'thumb') { patchThumb(ev.id); return; }
  if (ev.reason === 'auth') {
    const key = [S.auth.status, S.auth.allowed, S.auth.admin, S.auth.user && S.auth.user.id].join('|');
    if (key !== lastAuthKey) { lastAuthKey = key; if (!navItems().some((n) => n[0] === page) && page !== 'account') page = 'home'; renderPage(); }
    else if (page === 'home') renderPage();
    renderChrome();
    return;
  }
  if (['library', 'current', 'fonts', 'profile'].includes(ev.reason) || (ev.reason === 'update' && page === 'settings') || (ev.reason === 'status' && page === 'settings' && !document.activeElement.matches('input,select'))) renderPage();
  renderChrome();
}

(async function boot() {
  S = await window.wm.state();
  applyLang();
  window.wm.on(onEvent);
  applyFonts();
  initWeather();
  applyUiFlags();
  renderChrome();
  renderPage();
  if (S.whatsNew && S.whatsNew.length) showNews(S.whatsNew, true);
})();
