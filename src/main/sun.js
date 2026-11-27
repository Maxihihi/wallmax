'use strict';
// Sonnenaufgang und -untergang, komplett lokal berechnet (kein Internet, keine Standortfreigabe nötig).
// Verfahren: "Sunrise equation" (NOAA/Almanac), Genauigkeit etwa ±2 Minuten.
const RAD = Math.PI / 180;
const J1970 = 2440587.5;
const J2000 = 2451545;

const toJulian = (ms) => ms / 86400000 + J1970;
const fromJulian = (j) => new Date((j - J1970) * 86400000);

// Liefert { sunrise: Date|null, sunset: Date|null, polar: 'day'|'night'|null } für den Kalendertag von `date`.
function sunTimes(date, lat, lon) {
  const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  const n = Math.ceil(toJulian(noon.getTime()) - J2000 + 0.0008);
  const jStar = n - lon / 360;
  const M = (357.5291 + 0.98560028 * jStar) % 360;
  const C = 1.9148 * Math.sin(M * RAD) + 0.02 * Math.sin(2 * M * RAD) + 0.0003 * Math.sin(3 * M * RAD);
  const lambda = (M + C + 180 + 102.9372) % 360;
  const jTransit = J2000 + jStar + 0.0053 * Math.sin(M * RAD) - 0.0069 * Math.sin(2 * lambda * RAD);
  const sinDec = Math.sin(lambda * RAD) * Math.sin(23.4397 * RAD);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(lat * RAD) * sinDec) / (Math.cos(lat * RAD) * cosDec);
  if (cosH > 1) return { sunrise: null, sunset: null, polar: 'night' };
  if (cosH < -1) return { sunrise: null, sunset: null, polar: 'day' };
  const h = Math.acos(cosH) / RAD;
  return { sunrise: fromJulian(jTransit - h / 360), sunset: fromJulian(jTransit + h / 360), polar: null };
}

// Ist es gerade Tag? Gibt zusätzlich die Zeiten für die Anzeige zurück.
function dayInfo(now, lat, lon) {
  const t = sunTimes(now, lat, lon);
  if (t.polar) return { day: t.polar === 'day', sunrise: null, sunset: null };
  return { day: now >= t.sunrise && now < t.sunset, sunrise: t.sunrise, sunset: t.sunset };
}

module.exports = { sunTimes, dayInfo };
