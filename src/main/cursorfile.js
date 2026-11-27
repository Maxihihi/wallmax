'use strict';
// Schreibt Windows-Mauszeiger: .cur (ein Bild) und .ani (animiert).
// Die Zeichnungen kommen als Base64-RGBA-Bilder aus den Einstellungen und werden hier streng geprüft.
const SIZES = [16, 24, 32, 48, 64];
const MAX_FRAMES = 12;

// Die Windows-Mauszeiger, die Wallmax ersetzen kann (OCR_*-Nummern der Windows-Schnittstelle)
const SLOTS = [
  { key: 'normal', id: 32512, label: 'Pfeil' },
  { key: 'hand', id: 32649, label: 'Link (Hand)' },
  { key: 'text', id: 32513, label: 'Text (I-Balken)' },
  { key: 'busy', id: 32514, label: 'Warten' }
];

const int = (v, min, max, fallback) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

// Gibt null zurück, wenn die Zeichnung unbrauchbar ist.
function cleanSlot(slot) {
  if (!slot || typeof slot !== 'object' || !Array.isArray(slot.frames) || !slot.frames.length) return null;
  const size = SIZES.includes(slot.size) ? slot.size : null;
  if (!size) return null;
  const frames = [];
  for (const f of slot.frames.slice(0, MAX_FRAMES)) {
    if (typeof f !== 'string' || f.length > size * size * 4 * 2) return null;
    const b = Buffer.from(f, 'base64');
    if (b.length !== size * size * 4) return null;
    frames.push(b);
  }
  return {
    size,
    hx: int(slot.hx, 0, size - 1, 0),
    hy: int(slot.hy, 0, size - 1, 0),
    speed: int(slot.speed, 30, 1000, 120),
    frames
  };
}

// Ein einzelner Mauszeiger (.cur) mit 32-Bit-Farben und Transparenz
function buildCur(rgba, size, hx, hy) {
  const maskRow = ((size + 31) >> 5) * 4;
  const maskSize = maskRow * size;
  const imgSize = 40 + size * size * 4 + maskSize;
  const buf = Buffer.alloc(22 + imgSize);
  buf.writeUInt16LE(0, 0);
  buf.writeUInt16LE(2, 2);                 // Typ 2 = Mauszeiger
  buf.writeUInt16LE(1, 4);
  buf[6] = size; buf[7] = size; buf[8] = 0; buf[9] = 0;
  buf.writeUInt16LE(hx, 10);               // Hotspot X
  buf.writeUInt16LE(hy, 12);               // Hotspot Y
  buf.writeUInt32LE(imgSize, 14);
  buf.writeUInt32LE(22, 18);
  const o = 22;
  buf.writeUInt32LE(40, o);
  buf.writeInt32LE(size, o + 4);
  buf.writeInt32LE(size * 2, o + 8);       // Höhe doppelt (Farbbild + Maske)
  buf.writeUInt16LE(1, o + 12);
  buf.writeUInt16LE(32, o + 14);
  buf.writeUInt32LE(size * size * 4 + maskSize, o + 20);
  let p = o + 40;
  for (let y = size - 1; y >= 0; y--) {    // Zeilen von unten nach oben, BGRA
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      buf[p++] = rgba[i + 2]; buf[p++] = rgba[i + 1]; buf[p++] = rgba[i]; buf[p++] = rgba[i + 3];
    }
  }
  for (let y = size - 1; y >= 0; y--) {    // Maske: 1 = durchsichtig
    for (let x = 0; x < size; x++) {
      if (rgba[(y * size + x) * 4 + 3] === 0) buf[p + (x >> 3)] |= 0x80 >> (x & 7);
    }
    p += maskRow;
  }
  return buf;
}

const chunk = (id, data) => {
  const h = Buffer.alloc(8);
  h.write(id, 0, 'ascii');
  h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data, Buffer.alloc(data.length % 2)]);
};

// Animierter Mauszeiger (.ani, RIFF-Format)
function buildAni(curFiles, size, speedMs) {
  const n = curFiles.length;
  const anih = Buffer.alloc(36);
  anih.writeUInt32LE(36, 0);
  anih.writeUInt32LE(n, 4);                // Anzahl Bilder
  anih.writeUInt32LE(n, 8);                // Anzahl Schritte
  anih.writeUInt32LE(size, 12);
  anih.writeUInt32LE(size, 16);
  anih.writeUInt32LE(32, 20);
  anih.writeUInt32LE(1, 24);
  anih.writeUInt32LE(Math.max(1, Math.round(speedMs / 16.667)), 28); // Dauer in 1/60 Sekunde
  anih.writeUInt32LE(1, 32);               // Bilder sind .cur-Daten
  const frames = Buffer.concat([Buffer.from('fram', 'ascii'), ...curFiles.map((c) => chunk('icon', c))]);
  const body = Buffer.concat([Buffer.from('ACON', 'ascii'), chunk('anih', anih), chunk('LIST', frames)]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'ascii');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}

// Liefert { ext, buffer } oder null
function encode(slot) {
  const s = cleanSlot(slot);
  if (!s) return null;
  const curs = s.frames.map((f) => buildCur(f, s.size, s.hx, s.hy));
  if (curs.length === 1) return { ext: '.cur', buffer: curs[0] };
  return { ext: '.ani', buffer: buildAni(curs, s.size, s.speed) };
}

module.exports = { SLOTS, SIZES, MAX_FRAMES, cleanSlot, buildCur, buildAni, encode };
