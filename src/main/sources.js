'use strict';
// Datenquellen für die Widgets: Systemauslastung, Netzwerk, Wetter (Open-Meteo, ohne Key) und "wird gerade gespielt".
const os = require('os');

function cpuSample() {
  let idle = 0;
  let total = 0;
  for (const c of os.cpus()) {
    for (const v of Object.values(c.times)) total += v;
    idle += c.times.idle;
  }
  return { idle, total };
}

function cpuPercent(prev, cur) {
  if (!prev) return 0;
  const dt = cur.total - prev.total;
  const di = cur.idle - prev.idle;
  return dt > 0 ? Math.min(100, Math.max(0, Math.round((1 - di / dt) * 100))) : 0;
}

// "netstat -e": Zeile "Bytes  <empfangen>  <gesendet>" (deutsch und englisch gleich)
function parseNetstat(text) {
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.trim().match(/^Bytes?\s+(\d+)\s+(\d+)/i);
    if (m) return { rx: Number(m[1]), tx: Number(m[2]) };
  }
  return null;
}

function netRate(prev, cur, seconds) {
  if (!prev || !cur || seconds <= 0) return { down: 0, up: 0 };
  return {
    down: Math.max(0, (cur.rx - prev.rx) / seconds),
    up: Math.max(0, (cur.tx - prev.tx) / seconds)
  };
}

const WMO = {
  0: 'Klar', 1: 'Überwiegend klar', 2: 'Teils bewölkt', 3: 'Bedeckt', 45: 'Nebel', 48: 'Reifnebel',
  51: 'Leichter Nieselregen', 53: 'Nieselregen', 55: 'Starker Nieselregen', 56: 'Gefrierender Nieselregen', 57: 'Gefrierender Nieselregen',
  61: 'Leichter Regen', 63: 'Regen', 65: 'Starker Regen', 66: 'Gefrierender Regen', 67: 'Gefrierender Regen',
  71: 'Leichter Schneefall', 73: 'Schneefall', 75: 'Starker Schneefall', 77: 'Schneegriesel',
  80: 'Leichte Schauer', 81: 'Schauer', 82: 'Starke Schauer', 85: 'Schneeschauer', 86: 'Starke Schneeschauer',
  95: 'Gewitter', 96: 'Gewitter mit Hagel', 99: 'Gewitter mit Hagel'
};
const weatherText = (code) => WMO[code] || 'Unbekannt';

async function fetchWeather(lat, lon, doFetch) {
  const f = doFetch || ((...a) => globalThis.fetch(...a));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Ungültiger Standort');
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat.toFixed(3) + '&longitude=' + lon.toFixed(3) +
    '&current=temperature_2m,weather_code,is_day&timezone=auto';
  const res = await f(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('Wetterdienst antwortet mit Fehler ' + res.status);
  const j = await res.json();
  const c = j && j.current;
  if (!c || !Number.isFinite(Number(c.temperature_2m))) throw new Error('Unerwartete Antwort des Wetterdienstes');
  const code = Number(c.weather_code);
  return { temp: Math.round(Number(c.temperature_2m)), code, text: weatherText(code), isDay: c.is_day === undefined ? true : Number(c.is_day) === 1 };
}

// Ortssuche über die Geocoding-Schnittstelle von Open-Meteo (Suchbegriff geht an open-meteo.com)
async function geocode(query, lang, doFetch) {
  const f = doFetch || ((...a) => globalThis.fetch(...a));
  const q = String(query == null ? '' : query).replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (q.length < 2 || q.length > 60) throw new Error('Bitte gib mindestens zwei Buchstaben ein.');
  const url = 'https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(q) + '&count=6&format=json&language=' + (lang === 'en' ? 'en' : 'de');
  const res = await f(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('Ortssuche antwortet mit Fehler ' + res.status);
  const j = await res.json();
  const list = Array.isArray(j && j.results) ? j.results : [];
  return list
    .filter((r) => r && Number.isFinite(Number(r.latitude)) && Number.isFinite(Number(r.longitude)) && r.name)
    .map((r) => ({
      name: String(r.name).slice(0, 60), region: String(r.admin1 || '').slice(0, 60), country: String(r.country || '').slice(0, 60),
      lat: Math.round(Number(r.latitude) * 1000) / 1000, lon: Math.round(Number(r.longitude) * 1000) / 1000
    }));
}

// Skript, das dauerhaft läuft und alle 3 Sekunden den aktuellen Medientitel von Windows ausgibt.
function nowPlayingScript() {
  return [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
    '[void][Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime]',
    "$m = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
    'function Wait-Op($op, $type) { $t = $m.MakeGenericMethod($type).Invoke($null, @($op)); $t.Wait(-1) | Out-Null; return $t.Result }',
    '$mgr = Wait-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])',
    'while ($true) {',
    '  try {',
    '    $s = $mgr.GetCurrentSession()',
    '    if ($s) {',
    '      $p = Wait-Op ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])',
    '      $st = $s.GetPlaybackInfo().PlaybackStatus.ToString()',
    '      [Console]::Out.WriteLine((@{ title = $p.Title; artist = $p.Artist; status = $st } | ConvertTo-Json -Compress))',
    '    } else { [Console]::Out.WriteLine(\'{"title":"","artist":"","status":"None"}\') }',
    '  } catch { [Console]::Out.WriteLine(\'{"error":1}\') }',
    '  Start-Sleep -Seconds 3',
    '}'
  ].join('\n');
}

function parseNowPlaying(line) {
  try {
    const j = JSON.parse(String(line).trim());
    if (j.error) return { title: '', artist: '', playing: false };
    return {
      title: String(j.title || '').slice(0, 120),
      artist: String(j.artist || '').slice(0, 120),
      playing: j.status === 'Playing'
    };
  } catch (e) { return null; }
}

module.exports = { cpuSample, cpuPercent, parseNetstat, netRate, weatherText, fetchWeather, geocode, nowPlayingScript, parseNowPlaying };
