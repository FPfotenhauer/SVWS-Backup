'use strict';

/**
 * Liest genau eine Sicherung aus einem ZIP-Archiv, als Stream und ohne sie im Speicher zu halten (ADR 0013).
 * Unterstützt gespeicherte und mit Deflate gepackte Einträge, auch ZIP64; keine verschlüsselten Archive.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const VERZEICHNIS_MAX = 16 * 1024 * 1024;
const ENDE_MAX = 22 + 0xffff;

/** Der Code beginnt mit `Z_` wie bei zlib: So gilt der Fehler überall als „beschädigte Datei“. */
const beschaedigt = (text) => Object.assign(new Error(text), { code: 'Z_ZIP' });

async function liesBytes(handle, position, laenge) {
  const puffer = Buffer.alloc(laenge);
  const { bytesRead } = await handle.read(puffer, 0, laenge, position);
  if (bytesRead !== laenge) throw beschaedigt('Das ZIP-Archiv ist unvollständig.');
  return puffer;
}

/** Größen und Position aus dem ZIP64-Zusatzfeld (nur für Werte, die im normalen Feld keinen Platz haben). */
function mitZip64(eintrag, zusatz) {
  for (let i = 0; i + 4 <= zusatz.length; ) {
    const laenge = zusatz.readUInt16LE(i + 2);
    if (zusatz.readUInt16LE(i) === 1) {
      let p = i + 4;
      for (const feld of ['bytes', 'gepackt', 'position']) {
        if (eintrag[feld] === 0xffffffff && p + 8 <= i + 4 + laenge) {
          eintrag[feld] = Number(zusatz.readBigUInt64LE(p));
          p += 8;
        }
      }
    }
    i += 4 + laenge;
  }
  return eintrag;
}

/** Alle Einträge aus dem Verzeichnis am Ende des Archivs. */
async function leseEintraege(handle) {
  const { size } = await handle.stat();
  const laenge = Math.min(size, ENDE_MAX);
  const ende = await liesBytes(handle, size - laenge, laenge);
  const i = ende.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (i < 0 || i + 22 > ende.length) throw beschaedigt('Die Datei ist kein vollständiges ZIP-Archiv.');
  let bytes = ende.readUInt32LE(i + 12);
  let position = ende.readUInt32LE(i + 16);
  if ((bytes === 0xffffffff || position === 0xffffffff || ende.readUInt16LE(i + 10) === 0xffff) && i >= 20 && ende.readUInt32LE(i - 20) === 0x07064b50) {
    const ende64 = await liesBytes(handle, Number(ende.readBigUInt64LE(i - 12)), 56);
    if (ende64.readUInt32LE(0) !== 0x06064b50) throw beschaedigt('Das ZIP-Verzeichnis ist beschädigt.');
    bytes = Number(ende64.readBigUInt64LE(40));
    position = Number(ende64.readBigUInt64LE(48));
  }
  if (bytes > VERZEICHNIS_MAX) throw beschaedigt('Das ZIP-Archiv enthält zu viele Dateien.');
  const verzeichnis = await liesBytes(handle, position, bytes);
  const eintraege = [];
  for (let p = 0; p + 46 <= verzeichnis.length && verzeichnis.readUInt32LE(p) === 0x02014b50; ) {
    const name = verzeichnis.readUInt16LE(p + 28);
    const zusatz = verzeichnis.readUInt16LE(p + 30);
    const kommentar = verzeichnis.readUInt16LE(p + 32);
    eintraege.push(
      mitZip64(
        {
          name: verzeichnis.toString('utf8', p + 46, p + 46 + name),
          verschluesselt: (verzeichnis.readUInt16LE(p + 8) & 1) === 1,
          verfahren: verzeichnis.readUInt16LE(p + 10),
          crc: verzeichnis.readUInt32LE(p + 16),
          gepackt: verzeichnis.readUInt32LE(p + 20),
          bytes: verzeichnis.readUInt32LE(p + 24),
          position: verzeichnis.readUInt32LE(p + 42),
        },
        verzeichnis.subarray(p + 46 + name, p + 46 + name + zusatz),
      ),
    );
    p += 46 + name + zusatz + kommentar;
  }
  return eintraege;
}

/**
 * Findet die eine Sicherung im Archiv.
 * @returns {Promise<{ok: true, daten: {art: 'sql' | 'sqlite', eintrag: object, anzahl: number}} | {ok: false, fehler: string}>}
 */
async function findeSicherung(pfad) {
  const fehler = (text) => ({ ok: false, fehler: text });
  let handle;
  try {
    handle = await fsp.open(pfad, 'r');
    const dateien = (await leseEintraege(handle)).filter((e) => !e.name.endsWith('/'));
    const treffer = dateien.filter((e) => !/(^|\/)(__MACOSX\/|\.)/.test(e.name) && /\.(sql|sql\.gz|sqlite3?|db)$/i.test(e.name));
    if (treffer.length === 0) return fehler('Das ZIP-Archiv enthält keine Sicherung (.sql, .sql.gz, .sqlite, .sqlite3 oder .db).');
    if (treffer.length > 1) return fehler(`Das ZIP-Archiv enthält mehrere Sicherungen (${treffer.slice(0, 3).map((e) => e.name).join(', ')}${treffer.length > 3 ? ', …' : ''}). Es darf nur eine sein.`);
    const [eintrag] = treffer;
    if (eintrag.verschluesselt) return fehler('Das ZIP-Archiv ist mit einem Kennwort geschützt. Bitte vorher entpacken.');
    if (eintrag.verfahren !== 0 && eintrag.verfahren !== 8) return fehler('Das ZIP-Archiv nutzt ein nicht unterstütztes Packverfahren. Bitte vorher entpacken.');
    if (eintrag.gepackt === 0) return fehler(`Die Datei „${eintrag.name}“ im ZIP-Archiv ist leer.`);
    return { ok: true, daten: { art: /\.sql(\.gz)?$/i.test(eintrag.name) ? 'sql' : 'sqlite', eintrag, anzahl: dateien.length } };
  } catch (e) {
    return fehler(e.code === 'Z_ZIP' ? e.message : `Das ZIP-Archiv kann nicht gelesen werden: ${e.message}`);
  } finally {
    await handle?.close();
  }
}

/** Prüft Größe und Prüfsumme des entpackten Inhalts; bricht ab, sobald mehr kommt als angegeben. */
function erzeugePruefer(eintrag) {
  let crc = 0;
  let bytes = 0;
  return new Transform({
    transform(chunk, _kodierung, weiter) {
      bytes += chunk.length;
      crc = zlib.crc32(chunk, crc);
      weiter(bytes > eintrag.bytes ? beschaedigt('Der Inhalt des ZIP-Archivs ist größer als angegeben.') : null, chunk);
    },
    flush(weiter) {
      weiter(bytes === eintrag.bytes && crc === eintrag.crc ? null : beschaedigt('Der Inhalt des ZIP-Archivs ist beschädigt.'));
    },
  });
}

/** Öffnet einen Eintrag: Strom der gepackten Bytes und die Stufen zum Entpacken (für `pipeline`). */
async function oeffneEintrag(pfad, eintrag) {
  const handle = await fsp.open(pfad, 'r');
  try {
    const kopf = await liesBytes(handle, eintrag.position, 30);
    if (kopf.readUInt32LE(0) !== 0x04034b50) throw beschaedigt('Das ZIP-Archiv ist beschädigt.');
    const start = eintrag.position + 30 + kopf.readUInt16LE(26) + kopf.readUInt16LE(28);
    return {
      strom: fs.createReadStream(pfad, { start, end: start + eintrag.gepackt - 1 }),
      stufen: [...(eintrag.verfahren === 8 ? [zlib.createInflateRaw()] : []), erzeugePruefer(eintrag)],
    };
  } finally {
    await handle.close();
  }
}

/** Entpackt einen Eintrag in ein eigenes, nur für den Benutzer lesbares Verzeichnis. `loeschen` räumt es weg. */
async function entpacke(pfad, eintrag, { name = 'sicherung', signal, tempVerzeichnis = os.tmpdir() } = {}) {
  const ordner = await fsp.mkdtemp(path.join(tempVerzeichnis, 'svws-backup-zip-'));
  const loeschen = () => fsp.rm(ordner, { recursive: true, force: true });
  try {
    const ziel = path.join(ordner, name);
    const { strom, stufen } = await oeffneEintrag(pfad, eintrag);
    await pipeline(strom, ...stufen, fs.createWriteStream(ziel, { mode: 0o600 }), { signal });
    return { pfad: ziel, loeschen };
  } catch (e) {
    await loeschen();
    throw e;
  }
}

module.exports = { findeSicherung, oeffneEintrag, entpacke };
