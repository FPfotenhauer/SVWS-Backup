'use strict';

/**
 * Ablage der Sicherungen (ADR 0012): je Schema ein Ordner `<Sicherungsordner>/<Schema>/`, daneben je Sicherung eine
 * Metadatendatei `<Sicherung>.meta.json` (Zeitstempel, Revision, Benutzer, Prüfsumme …).
 *
 * Die Metadaten enthalten nie Zugangsdaten. Fehlt die Metadatendatei (ältere oder fremde Sicherungen), ist die
 * Sicherung trotzdem nutzbar.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { SCHEMA_MUSTER } = require('./verbindung.cjs');

const META_ENDUNG = '.meta.json';
const META_VERSION = 1;
const TEXT_MAX = 300;

/** Dateiendungen, die als Sicherung gelten, und ihr Format. */
function formatAusName(name) {
  if (/\.sql\.gz$/i.test(name)) return 'sql.gz';
  if (/\.sql$/i.test(name)) return 'sql';
  if (/\.zip$/i.test(name)) return 'zip';
  if (/\.(sqlite3?|db)$/i.test(name)) return 'sqlite';
  return null;
}

/** `true` für SQLite-Datenbanken und ZIP-Archive (Weg über die API des SVWS-Servers). */
function istSqliteFormat(format) {
  return format === 'sqlite' || format === 'zip';
}

/** Ordner eines Schemas im Sicherungsordner. Der Name muss ein gültiger Schemaname sein. */
function schemaOrdner(basis, schema) {
  if (typeof schema !== 'string' || !SCHEMA_MUSTER.test(schema)) throw new Error('Ungültiger Schemaname.');
  return path.join(basis, schema);
}

/** Legt den Ordner des Schemas an (nur für den Benutzer lesbar). */
async function legeSchemaOrdnerAn(basis, schema) {
  const ordner = schemaOrdner(basis, schema);
  await fsp.mkdir(ordner, { recursive: true, mode: 0o700 });
  return ordner;
}

/** Entfernt den Schemaordner wieder, wenn er leer ist (nach fehlgeschlagenen Sicherungen). */
async function raeumeAuf(ordner) {
  try {
    await fsp.rmdir(ordner);
  } catch {
    // nicht leer oder nicht vorhanden: nichts zu tun
  }
}

function text(wert) {
  return typeof wert === 'string' ? wert.slice(0, TEXT_MAX) : null;
}

/**
 * Baut die Metadaten einer Sicherung.
 *
 * @param {object} eingabe
 * @param {string} eingabe.schema
 * @param {Date} eingabe.zeitpunkt
 * @param {string} eingabe.format `sql`, `sql.gz`, `sqlite` oder `zip`
 * @param {'sicherung' | 'sicherheitssicherung'} [eingabe.art]
 * @param {number | null} [eingabe.revision] Revision des SVWS-Schemas, falls bekannt
 * @param {string} eingabe.benutzer Datenbankbenutzer, mit dem gesichert wurde
 * @param {string | null} [eingabe.datenbank] `host:port` der MariaDB
 * @param {string | null} [eingabe.server] Adresse des SVWS-Servers (SQLite-Sicherung)
 * @param {number} eingabe.bytes
 * @param {string} eingabe.sha256
 * @param {string | null} [eingabe.app] Version dieser App
 */
function baueMetadaten(eingabe) {
  return {
    version: META_VERSION,
    schema: eingabe.schema,
    zeitpunkt: eingabe.zeitpunkt.toISOString(),
    format: eingabe.format,
    art: eingabe.art === 'sicherheitssicherung' ? 'sicherheitssicherung' : 'sicherung',
    revision: Number.isInteger(eingabe.revision) && eingabe.revision >= 0 ? eingabe.revision : null,
    benutzer: eingabe.benutzer,
    datenbank: eingabe.datenbank ?? null,
    server: eingabe.server ?? null,
    bytes: eingabe.bytes,
    sha256: eingabe.sha256,
    app: eingabe.app ?? null,
  };
}

/** Pfad der Metadatendatei zu einer Sicherung. */
function metaPfad(datei) {
  return `${datei}${META_ENDUNG}`;
}

/** Schreibt die Metadaten (0600) über eine Teildatei, damit nie eine halbe Datei liegt. */
async function schreibeMetadaten(datei, meta) {
  const ziel = metaPfad(datei);
  const teil = `${ziel}.part`;
  await fsp.writeFile(teil, `${JSON.stringify(meta, null, 2)}\n`, { flag: 'w', mode: 0o600 });
  await fsp.rename(teil, ziel);
}

/** Prüft und bereinigt gelesene Metadaten; `null`, wenn sie unbrauchbar sind. */
function bereinigeMetadaten(roh) {
  if (roh === null || typeof roh !== 'object' || Array.isArray(roh)) return null;
  const zeit = typeof roh.zeitpunkt === 'string' && !Number.isNaN(Date.parse(roh.zeitpunkt)) ? new Date(roh.zeitpunkt).toISOString() : null;
  if (zeit === null) return null;
  return {
    version: Number.isInteger(roh.version) ? roh.version : 1,
    schema: typeof roh.schema === 'string' && SCHEMA_MUSTER.test(roh.schema) ? roh.schema : null,
    zeitpunkt: zeit,
    format: ['sql', 'sql.gz', 'sqlite', 'zip'].includes(roh.format) ? roh.format : null,
    art: roh.art === 'sicherheitssicherung' ? 'sicherheitssicherung' : 'sicherung',
    revision: Number.isInteger(roh.revision) && roh.revision >= 0 ? roh.revision : null,
    benutzer: text(roh.benutzer),
    datenbank: text(roh.datenbank),
    server: text(roh.server),
    bytes: Number.isFinite(roh.bytes) && roh.bytes >= 0 ? roh.bytes : null,
    sha256: typeof roh.sha256 === 'string' && /^[0-9a-f]{64}$/i.test(roh.sha256) ? roh.sha256.toLowerCase() : null,
    app: text(roh.app),
  };
}

/** Liest die Metadaten einer Sicherung; `null`, wenn es keine (gültigen) gibt. */
async function leseMetadaten(datei) {
  try {
    return bereinigeMetadaten(JSON.parse(await fsp.readFile(metaPfad(datei), 'utf8')));
  } catch {
    return null;
  }
}

/** SHA-256 einer Datei, gestreamt. */
function sha256Datei(pfad) {
  return new Promise((aufloesen, ablehnen) => {
    const hash = crypto.createHash('sha256');
    const strom = fs.createReadStream(pfad);
    strom.on('data', (t) => hash.update(t));
    strom.once('error', ablehnen);
    strom.once('end', () => aufloesen(hash.digest('hex')));
  });
}

/**
 * Prüft die Datei gegen die Prüfsumme aus den Metadaten.
 * @returns {Promise<'ok' | 'abweichend' | 'unbekannt'>}
 */
async function pruefePruefsumme(datei) {
  const meta = await leseMetadaten(datei);
  if (meta === null || meta.sha256 === null) return 'unbekannt';
  return (await sha256Datei(datei)) === meta.sha256 ? 'ok' : 'abweichend';
}

async function beschreibe(pfad, name, ordnerSchema) {
  const format = formatAusName(name);
  if (format === null) return null;
  let stat;
  try {
    stat = await fsp.stat(pfad);
  } catch {
    return null;
  }
  if (!stat.isFile()) return null;
  const meta = await leseMetadaten(pfad);
  const ausName = /^(.+?)_\d{4}-\d{2}-\d{2}_\d{6}(?:-\d+)?\.(?:sql(?:\.gz)?|sqlite3?|db|zip)$/i.exec(name)?.[1] ?? null;
  return {
    name,
    pfad,
    bytes: stat.size,
    geaendert: stat.mtimeMs,
    format,
    schema: meta?.schema ?? ordnerSchema ?? (ausName && SCHEMA_MUSTER.test(ausName) ? ausName : null),
    meta,
  };
}

/**
 * Listet die Sicherungen: im Ordner jedes Schemas (eine Ebene tiefer) und lose im Sicherungsordner (ältere Ablage).
 * Neueste zuerst; maßgeblich ist der Zeitpunkt aus den Metadaten, sonst die Änderungszeit der Datei.
 */
async function listeSicherungen(basis) {
  if (!basis) return [];
  let eintraege;
  try {
    eintraege = await fsp.readdir(basis, { withFileTypes: true });
  } catch {
    return [];
  }
  const ergebnis = [];
  for (const e of eintraege) {
    const pfad = path.join(basis, e.name);
    if (e.isFile()) {
      const d = await beschreibe(pfad, e.name, null);
      if (d) ergebnis.push(d);
    } else if (e.isDirectory() && SCHEMA_MUSTER.test(e.name)) {
      let inhalt = [];
      try {
        inhalt = await fsp.readdir(pfad, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const f of inhalt) {
        if (!f.isFile()) continue;
        const d = await beschreibe(path.join(pfad, f.name), f.name, e.name);
        if (d) ergebnis.push(d);
      }
    }
  }
  const zeit = (d) => (d.meta ? Date.parse(d.meta.zeitpunkt) : d.geaendert);
  return ergebnis.sort((a, b) => zeit(b) - zeit(a));
}

/**
 * Löscht eine Sicherung samt Metadatendatei. Erlaubt ist nur eine Sicherungsdatei direkt im Sicherungsordner oder
 * in einem Schemaordner darin; alles andere wird abgelehnt.
 *
 * @returns {Promise<{ok: true} | {ok: false, fehler: string}>}
 */
async function loescheSicherung(basis, pfad) {
  if (!basis || typeof pfad !== 'string') return { ok: false, fehler: 'Ungültige Angabe.' };
  const aufgeloest = path.resolve(pfad);
  const wurzel = path.resolve(basis);
  const ordner = path.dirname(aufgeloest);
  const imBasisordner = ordner === wurzel;
  const imSchemaordner = path.dirname(ordner) === wurzel && SCHEMA_MUSTER.test(path.basename(ordner));
  if (!(imBasisordner || imSchemaordner) || formatAusName(path.basename(aufgeloest)) === null) {
    return { ok: false, fehler: 'Diese Datei liegt nicht in der Ablage und wird nicht gelöscht.' };
  }
  try {
    const stat = await fsp.lstat(aufgeloest);
    if (!stat.isFile()) return { ok: false, fehler: 'Das ist keine normale Datei.' };
    await fsp.rm(aufgeloest);
    await fsp.rm(metaPfad(aufgeloest), { force: true });
    if (imSchemaordner) await raeumeAuf(ordner);
    return { ok: true };
  } catch (e) {
    return { ok: false, fehler: `Die Sicherung konnte nicht gelöscht werden: ${e.message}` };
  }
}

module.exports = {
  META_ENDUNG,
  formatAusName,
  istSqliteFormat,
  schemaOrdner,
  legeSchemaOrdnerAn,
  raeumeAuf,
  baueMetadaten,
  metaPfad,
  schreibeMetadaten,
  leseMetadaten,
  sha256Datei,
  pruefePruefsumme,
  listeSicherungen,
  loescheSicherung,
};
