'use strict';
// Das .wallmax-Format: Kopfzeile "WALLMAX1" (8 Bytes), Länge der Beschreibung (4 Bytes), Beschreibung (JSON),
// danach die unveränderte Mediendatei. Es wird alles als Datenstrom gelesen und geschrieben, damit auch
// große Videos kaum Arbeitsspeicher brauchen.
const fs = require('fs');
const { pipeline } = require('stream/promises');

const MAGIC = Buffer.from('WALLMAX1', 'ascii');
const MAX_JSON = 1024 * 1024;

async function write(srcPath, manifest, target) {
  const size = fs.statSync(srcPath).size;
  if (!size) throw new Error('Die Datei ist leer.');
  const json = Buffer.from(JSON.stringify(Object.assign({}, manifest, { format: 1, size })), 'utf8');
  const head = Buffer.alloc(12);
  MAGIC.copy(head, 0);
  head.writeUInt32LE(json.length, 8);
  const out = fs.createWriteStream(target);
  try {
    out.write(head);
    out.write(json);
    await pipeline(fs.createReadStream(srcPath), out);
    if (out.bytesWritten !== 12 + json.length + size) throw new Error('Die Datei hat sich während des Exports verändert.');
  } catch (e) {
    try { fs.unlinkSync(target); } catch (x) { /* ignorieren */ }
    throw e;
  }
}

async function read(file) {
  const fd = await fs.promises.open(file, 'r');
  try {
    const fileSize = (await fd.stat()).size;
    if (fileSize < 14) throw new Error('Das ist keine gültige .wallmax-Datei.');
    const head = Buffer.alloc(12);
    await fd.read(head, 0, 12, 0);
    if (!head.subarray(0, 8).equals(MAGIC)) throw new Error('Das ist keine gültige .wallmax-Datei.');
    const jl = head.readUInt32LE(8);
    if (jl < 2 || jl > MAX_JSON || 12 + jl >= fileSize) throw new Error('Die .wallmax-Datei ist beschädigt.');
    const jb = Buffer.alloc(jl);
    await fd.read(jb, 0, jl, 12);
    let m;
    try { m = JSON.parse(jb.toString('utf8')); } catch (e) { throw new Error('Die .wallmax-Datei ist beschädigt.'); }
    const dataStart = 12 + jl;
    if (!m || m.format !== 1 || typeof m.fileName !== 'string' || !m.fileName || typeof m.type !== 'string' ||
        !Number.isInteger(m.size) || m.size <= 0) throw new Error('Die .wallmax-Datei ist beschädigt.');
    if (m.size !== fileSize - dataStart) throw new Error('Die .wallmax-Datei ist unvollständig oder beschädigt.');
    return { manifest: m, dataStart };
  } finally {
    await fd.close();
  }
}

async function extract(file, dataStart, size, dest) {
  await pipeline(fs.createReadStream(file, { start: dataStart, end: dataStart + size - 1 }), fs.createWriteStream(dest));
}

module.exports = { write, read, extract };
