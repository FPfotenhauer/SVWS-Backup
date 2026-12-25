'use strict';

/**
 * Adapterschicht zur API des SVWS-Servers (ADR 0006). Hier stehen die Pfade und die Übersetzung der Antworten;
 * der Rest der App kennt die Endpunkte nicht.
 *
 * Läuft ausschließlich im Hauptprozess. Das Kennwort geht nur als Basic-Auth-Kopfzeile über die Leitung und
 * taucht in keiner Fehlermeldung auf.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { SCHEMA_MUSTER, istLokal, istErlaubtesZielschema } = require('./verbindung.cjs');
const ablage = require('./ablage.cjs');
const { freierName, legeAb } = require('./dump.cjs');

/** Export großer Schemas dauert; solange der Server nichts sendet, wird so lange gewartet. */
const LEERLAUF_MS = 15 * 60 * 1000;
const FORTSCHRITT_INTERVALL_MS = 250;
/** Nach dem Hochladen arbeitet der Server (Schema neu anlegen, Daten übernehmen) und sendet lange nichts. */
const IMPORT_LEERLAUF_MS = 60 * 60 * 1000;
const ANTWORT_MAX = 1024 * 1024;
const SQLITE_KOPF = Buffer.from('SQLite format 3\0', 'latin1');
const FEHLERTEXT_MAX = 2048;

/** Pfad der Liste der SVWS-Schemas (root-Rechte). */
const SCHEMALISTE_PFAD = '/api/schema/liste/svws';
const SCHEMALISTE_MAX = 4 * 1024 * 1024;
const SCHEMALISTE_ZEITLIMIT_MS = 30 * 1000;
/** Kurzes Zeitlimit für die Revisionsabfrage vor einer Sicherung (best effort). */
const REVISION_ZEITLIMIT_MS = 5 * 1000;

/**
 * Wandelt die Antwort der Schemaliste in `[{name, revision, verdorben, inKonfiguration, deaktiviert}]`.
 * Einträge ohne Namen oder Revision werden verworfen.
 */
function leseSchemaliste(text) {
  let roh;
  try {
    roh = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(roh)) return null;
  return roh
    .filter((e) => e && typeof e.name === 'string' && e.name !== '' && e.isSVWS !== false)
    .map((e) => ({
      name: e.name,
      revision: Number.isFinite(e.revision) && e.revision >= 0 ? Number(e.revision) : null,
      verdorben: e.isTainted === true,
      inKonfiguration: e.isInConfig === true,
      deaktiviert: e.isDeactivated === true,
    }));
}

/** Pfad des Exports eines Schemas: SQLite-Datei oder ZIP mit der SQLite-Datei. */
function exportPfad(schema, zip = false) {
  return `/api/schema/export/${encodeURIComponent(schema)}/${zip ? 'zip' : 'sqlite'}`;
}

/**
 * Prüft die Serveradresse: nur `http(s)`, kein Benutzer, kein Parameter, kein Fragment.
 * @returns {{ok: true, daten: {url: string, origin: string, unverschluesselt: boolean}} | {ok: false, fehler: string}}
 */
function pruefeServerUrl(eingabe) {
  const text = typeof eingabe === 'string' ? eingabe.trim() : '';
  if (text === '') return { ok: false, fehler: 'Bitte die Adresse des SVWS-Servers angeben.' };
  let url;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, fehler: 'Die Serveradresse ist ungültig (Beispiel: https://svws.example.de:8443).' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return { ok: false, fehler: 'Die Serveradresse muss mit https:// oder http:// beginnen.' };
  if (url.username || url.password) return { ok: false, fehler: 'Die Serveradresse darf keine Zugangsdaten enthalten.' };
  if (url.search || url.hash) return { ok: false, fehler: 'Die Serveradresse darf keine Parameter oder Anker enthalten.' };
  const pfad = url.pathname.replace(/\/+$/, '');
  return {
    ok: true,
    daten: {
      url: `${url.origin}${pfad}`,
      origin: url.origin,
      unverschluesselt: url.protocol === 'http:' && !istLokal(url.hostname),
    },
  };
}

/** Entfernt das Kennwort aus Text und kürzt auf eine Zeile. */
function bereinige(text, kennwort) {
  let ergebnis = String(text);
  if (kennwort) ergebnis = ergebnis.split(kennwort).join('***');
  return ergebnis.replace(/\s+/g, ' ').trim().slice(0, 200);
}

/** Verständliche Meldung zu einem HTTP-Statuscode (ADR 0006). */
function uebersetzeHttpFehler(status, text, kennwort) {
  const detail = bereinige(text ?? '', kennwort);
  const zusatz = detail !== '' && !detail.startsWith('<') ? ` (${detail})` : '';
  if (status === 401) return 'Der SVWS-Server hat die Anmeldung abgelehnt. Benutzer oder Kennwort stimmen für den Server nicht.';
  if (status === 403) {
    return 'Dem Benutzer fehlt die Berechtigung für die Sicherung dieses Schemas. Erforderlich sind MariaDB-Rechte mit Lese- und Schreibzugriff auf das Schema.';
  }
  if (status === 404) return `Der Server kennt das Schema oder die Sicherungsfunktion nicht (404). Ist die Serveradresse richtig und der Server aktuell genug?${zusatz}`;
  if (status >= 300 && status < 400) return `Der Server leitet weiter (${status}). Weiterleitungen werden nicht befolgt, damit keine Zugangsdaten woandershin gehen. Bitte die endgültige Adresse eintragen.`;
  if (status >= 500) return `Der SVWS-Server meldet einen Fehler (${status}).${zusatz}`;
  return `Unerwartete Antwort des SVWS-Servers (${status}).${zusatz}`;
}

const ZERTIFIKAT_CODES = new Set([
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'CERT_HAS_EXPIRED',
  'CERT_NOT_YET_VALID',
  'ERR_TLS_CERT_ALTNAME_INVALID',
]);

/** Verständliche Meldung zu einem Netzfehler. */
function uebersetzeNetzfehler(fehler, kennwort) {
  const code = fehler?.code;
  if (ZERTIFIKAT_CODES.has(code)) {
    return 'Dem Zertifikat des SVWS-Servers wird nicht vertraut. Bei einem selbst signierten Zertifikat kann es in den Einstellungen für diesen Server freigegeben werden.';
  }
  if (code === 'ECONNREFUSED') return 'Der SVWS-Server ist unter dieser Adresse nicht erreichbar (Verbindung abgelehnt).';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Der Servername wurde nicht gefunden.';
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') return 'Zeitüberschreitung bei der Verbindung zum SVWS-Server.';
  if (code === 'ECONNRESET') return 'Die Verbindung zum SVWS-Server wurde unterbrochen.';
  if (code === 'EPROTO' || code === 'ERR_SSL_WRONG_VERSION_NUMBER') return 'Die Verbindung kam nicht zustande. Passt http:// bzw. https:// zur Adresse des Servers?';
  return `Verbindung zum SVWS-Server fehlgeschlagen: ${bereinige(fehler?.message ?? fehler, kennwort)}`;
}

/** Datei beginnt mit der SQLite-Kennung. */
function istSqliteKopf(kopf) {
  return Buffer.isBuffer(kopf) && kopf.length >= SQLITE_KOPF.length && kopf.subarray(0, SQLITE_KOPF.length).equals(SQLITE_KOPF);
}

/** `<schema>_<JJJJ-MM-TT>_<HHMMSS>.sqlite` (bzw. `.zip`) in lokaler Zeit. */
function sqliteDateiname(schema, zeitpunkt, zip = false) {
  const z = (n) => String(n).padStart(2, '0');
  const datum = `${zeitpunkt.getFullYear()}-${z(zeitpunkt.getMonth() + 1)}-${z(zeitpunkt.getDate())}`;
  const zeit = `${z(zeitpunkt.getHours())}${z(zeitpunkt.getMinutes())}${z(zeitpunkt.getSeconds())}`;
  return `${schema}_${datum}_${zeit}.${zip ? 'zip' : 'sqlite'}`;
}

/** Sendet die Anfrage und liefert die Antwort (Stream) oder wirft den Netzfehler. */
function sendeAnfrage({ url, kennwortKopf, selbstsigniert, leerlaufMs, signal, accept = 'application/vnd.sqlite3' }) {
  return new Promise((aufloesen, ablehnen) => {
    const ziel = new URL(url);
    const modul = ziel.protocol === 'https:' ? https : http;
    const optionen = {
      method: 'GET',
      headers: { Authorization: kennwortKopf, Accept: accept, 'Accept-Encoding': 'identity' },
      signal,
    };
    if (ziel.protocol === 'https:' && selbstsigniert) optionen.rejectUnauthorized = false;
    const anfrage = modul.request(ziel, optionen, aufloesen);
    anfrage.setTimeout(leerlaufMs, () => anfrage.destroy(Object.assign(new Error('Zeitüberschreitung'), { code: 'ETIMEDOUT' })));
    anfrage.once('error', ablehnen);
    anfrage.end();
  });
}

/** Liest höchstens `max` Bytes des Antworttextes (für die Fehlermeldung). */
async function leseKurz(antwort, max) {
  const teile = [];
  let summe = 0;
  try {
    for await (const teil of antwort) {
      teile.push(teil);
      summe += teil.length;
      if (summe >= max) break;
    }
  } catch {
    // Der Text ist nur Zusatzinformation.
  }
  antwort.destroy();
  return Buffer.concat(teile).subarray(0, max).toString('utf8');
}


const ZIP_KOPF = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
/** Importpfad (root-Rechte, ersetzt ein vorhandenes Schema). */
function importPfad(schema) {
  return `/api/schema/root/import/sqlite/${encodeURIComponent(schema)}`;
}

/** Dateien, die der Server importieren kann: SQLite-Datenbank oder ZIP mit genau einer SQLite-Datei. */
function istSqliteSicherung(name) {
  return /\.(sqlite3?|db|zip)$/i.test(name);
}

/** `svws_schule_2026-12-25_090507.sqlite` → `svws_schule` (sonst `null`). */
function schemaAusSqliteDateiname(name) {
  const treffer = /^(.+?)_\d{4}-\d{2}-\d{2}_\d{6}(?:-\d+)?\.(?:sqlite3?|db|zip)$/i.exec(name);
  return treffer ? treffer[1] : null;
}

/**
 * Prüft eine Datei für den SQLite-Import, ohne etwas zu verändern.
 * @returns {Promise<{ok: true, daten: {pfad: string, bytes: number, art: 'sqlite' | 'zip'}} | {ok: false, fehler: string}>}
 */
async function pruefeSqliteDatei(pfad) {
  if (typeof pfad !== 'string' || pfad === '') return { ok: false, fehler: 'Keine Datei angegeben.' };
  if (!istSqliteSicherung(pfad)) return { ok: false, fehler: 'Unbekanntes Dateiformat (erwartet: .sqlite, .sqlite3, .db oder .zip).' };
  let handle;
  try {
    handle = await fsp.open(pfad, 'r');
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size === 0) return { ok: false, fehler: 'Die Datei ist leer oder keine normale Datei.' };
    const kopf = Buffer.alloc(SQLITE_KOPF.length);
    await handle.read(kopf, 0, kopf.length, 0);
    if (istSqliteKopf(kopf)) return { ok: true, daten: { pfad, bytes: stat.size, art: 'sqlite' } };
    if (kopf.subarray(0, ZIP_KOPF.length).equals(ZIP_KOPF)) return { ok: true, daten: { pfad, bytes: stat.size, art: 'zip' } };
    return { ok: false, fehler: 'Die Datei ist keine SQLite-Datenbank (und kein ZIP-Archiv).' };
  } catch (e) {
    return { ok: false, fehler: `Die Datei kann nicht gelesen werden: ${e.message}` };
  } finally {
    await handle?.close();
  }
}

/** Zulässiger Administrator-Benutzer des Schemas (der Server legt ihn an; `root` lehnt er ab). */
function pruefeSchemaBenutzer(name, kennwort) {
  const benutzer = typeof name === 'string' ? name.trim() : '';
  if (!/^[A-Za-z0-9_][A-Za-z0-9_.@-]{0,31}$/.test(benutzer)) {
    return { ok: false, fehler: 'Bitte einen gültigen Benutzernamen für den Administrator des Schemas angeben (Buchstaben, Ziffern, _ . @ -).' };
  }
  if (benutzer.toLowerCase() === 'root') return { ok: false, fehler: 'Der Benutzer „root“ ist als Administrator des Schemas nicht zulässig.' };
  if (typeof kennwort !== 'string' || kennwort === '') return { ok: false, fehler: 'Bitte ein Kennwort für den Administrator des Schemas angeben.' };
  // eslint-disable-next-line no-control-regex
  if (kennwort.length > 200 || /[\u0000-\u001f]/.test(kennwort)) return { ok: false, fehler: 'Das Kennwort ist ungültig (zu lang oder mit Steuerzeichen).' };
  return { ok: true, daten: { benutzer, kennwort } };
}

/** Teile des multipart/form-data-Körpers: Anfang, (Datei), Ende. */
function baueMultipart(boundary, dateiname, benutzer, kennwort) {
  const text = (name, wert) => `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${wert}\r\n`;
  const sicherName = dateiname.replace(/[^A-Za-z0-9._-]/g, '_');
  const kopf = Buffer.from(
    text('schemaUsername', benutzer) +
      text('schemaUserPassword', kennwort) +
      `--${boundary}\r\nContent-Disposition: form-data; name="database"; filename="${sicherName}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
    'utf8',
  );
  const fuss = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');
  return { kopf, fuss };
}

/** Liest die Antwort des Imports (`{success, log[]}`); tolerant gegenüber Nicht-JSON. */
function leseImportAntwort(text) {
  try {
    const roh = JSON.parse(text);
    return { erfolg: roh?.success === true, log: Array.isArray(roh?.log) ? roh.log.map(String) : [] };
  } catch {
    return { erfolg: null, log: [] };
  }
}

/** Fehlertext aus dem Serverlog („-> Import fehlgeschlagen! (…)“), sonst die letzte Zeile. */
function fehlerAusLog(log, kennwort, benutzerKennwort) {
  const zeilen = log.map((z) => z.trim()).filter(Boolean);
  const treffer = [...zeilen].reverse().find((z) => /fehlgeschlagen|Fehler|ungültig|gesperrt/i.test(z)) ?? zeilen.at(-1) ?? '';
  let text = treffer;
  for (const geheim of [kennwort, benutzerKennwort]) if (geheim) text = text.split(geheim).join('***');
  return text.replace(/\s+/g, ' ').slice(0, 300);
}

/** Meldung zu einer Importantwort mit Status ≠ 200. */
function uebersetzeImportFehler(status, antwort, kennwort, benutzerKennwort) {
  const detail = fehlerAusLog(antwort.log, kennwort, benutzerKennwort);
  if (status === 400) return `Der Server lehnt den Schemanamen ab (reserviert oder ungültig). Es wurde nichts verändert.${detail ? ` (${detail})` : ''}`;
  if (status === 401) return 'Der SVWS-Server hat die Anmeldung abgelehnt. Benutzer oder Kennwort stimmen für den Server nicht.';
  if (status === 403) return 'Der Benutzer darf auf dem SVWS-Server keine Schemas importieren. Erforderlich sind MariaDB-Administratorrechte (root-Rechte).';
  if (status === 404) return 'Der Server kennt die Importfunktion nicht (404). Ist die Serveradresse richtig und der Server aktuell genug?';
  if (status === 413) return 'Der Server nimmt die Datei wegen ihrer Größe nicht an (413).';
  if (status >= 300 && status < 400) return `Der Server leitet weiter (${status}). Weiterleitungen werden nicht befolgt. Bitte die endgültige Adresse eintragen.`;
  if (status === 500) return `Der Import auf dem SVWS-Server ist fehlgeschlagen${detail ? `: ${detail}` : '.'}`;
  return `Unerwartete Antwort des SVWS-Servers (${status})${detail ? `: ${detail}` : '.'}`;
}

/**
 * Erzeugt den SQLite-Sicherungsdienst.
 *
 * @param {object} abhaengigkeiten
 * @param {() => object | null} abhaengigkeiten.sitzung Zugangsdaten der Anmeldung
 * @param {() => string | null} abhaengigkeiten.zielordner
 * @param {() => {url: string | null, selbstsigniert: boolean}} abhaengigkeiten.server Adresse und Zertifikatsfreigabe
 * @param {() => Date} [abhaengigkeiten.jetzt]
 * @param {number} [abhaengigkeiten.leerlaufMs]
 */
function erzeugeSqlitedienst({
  sitzung,
  zielordner,
  server,
  verbindung = null,
  jetzt = () => new Date(),
  leerlaufMs = LEERLAUF_MS,
  importLeerlaufMs = IMPORT_LEERLAUF_MS,
  appVersion = null,
}) {
  /** Revisionen der SVWS-Schemas aus der letzten Abfrage (kleingeschriebener Name → Revision). */
  const revisionen = new Map();
  /** Schemas, die der Server für einen Import neu angelegt hat und die nicht fertig wurden (dürfen gelöscht werden). */
  const angelegt = new Set();
  /** @type {{abbrechen: () => void} | null} */
  let laufend = null;
  const fehler = (text, extra = {}) => ({ ok: false, fehler: text, ...extra });

  /**
   * Lädt die Sicherung eines Schemas in dessen Ordner und schreibt die Metadaten (ADR 0012). Sperre und Prüfungen
   * macht der Aufrufer; `ordner` ist der Sicherungsordner.
   */
  async function exportiere(parameter) {
    const { schema, zugang, adresse, ordner, zip = false, art = 'sicherung' } = parameter;
    const zeitpunkt = jetzt();
    let ordnerSchema;
    try {
      ordnerSchema = await ablage.legeSchemaOrdnerAn(ordner, schema);
    } catch (e) {
      return fehler(`Der Ordner für das Schema konnte nicht angelegt werden: ${e.message}`);
    }
    const r = await ladeExport({ ...parameter, ordner: ordnerSchema, zeitpunkt });
    if (!r.ok) {
      await ablage.raeumeAuf(ordnerSchema);
      return r;
    }
    try {
      const revision = await revisionFuer(schema);
      await ablage.schreibeMetadaten(
        r.daten.datei,
        ablage.baueMetadaten({
          schema,
          zeitpunkt,
          format: zip ? 'zip' : 'sqlite',
          art,
          revision,
          benutzer: zugang.benutzer,
          datenbank: `${zugang.host}:${zugang.port}`,
          server: adresse.daten.url,
          bytes: r.daten.bytes,
          sha256: r.daten.sha256,
          app: appVersion,
        }),
      );
    } catch (e) {
      return { ...r, daten: { ...r.daten, warnung: `Die Metadaten konnten nicht gespeichert werden: ${e.message}` } };
    }
    return r;
  }

  /** Revision laut SVWS-Server: fragt kurz neu ab, sonst gilt die letzte bekannte (oder `null`). */
  async function revisionFuer(schema) {
    await svwsSchemata({ zeitlimitMs: REVISION_ZEITLIMIT_MS }).catch(() => undefined);
    return revisionen.get(schema.toLowerCase()) ?? null;
  }

  /** Lädt die Datei herunter (ohne Metadaten); `ordner` ist hier schon der Ordner des Schemas. */
  async function ladeExport({ schema, zugang, adresse, ordner, zeitpunkt, onFortschritt, steuerung, istAbgebrochen, zip = false }) {
    const beginn = Date.now();
    let teil = null;
    try {
      const url = `${adresse.daten.url}${exportPfad(schema, zip)}`;
      const kopf = `Basic ${Buffer.from(`${zugang.benutzer}:${zugang.kennwort}`, 'utf8').toString('base64')}`;
      let antwort;
      try {
        antwort = await sendeAnfrage({
          url,
          accept: zip ? 'application/zip' : 'application/vnd.sqlite3',
          kennwortKopf: kopf,
          selbstsigniert: server().selbstsigniert,
          leerlaufMs,
          signal: steuerung.signal,
        });
      } catch (e) {
        if (istAbgebrochen()) return fehler('Abgebrochen.', { abgebrochen: true });
        return fehler(uebersetzeNetzfehler(e, zugang.kennwort));
      }

      if (antwort.statusCode !== 200) {
        const text = await leseKurz(antwort, FEHLERTEXT_MAX);
        return fehler(uebersetzeHttpFehler(antwort.statusCode, text, zugang.kennwort));
      }

      const name = await freierName(ordner, sqliteDateiname(schema, zeitpunkt, zip));
      const ziel = path.join(ordner, name);
      teil = `${ziel}.part`;

      const erwartet = Number.parseInt(antwort.headers['content-length'] ?? '', 10);
      let geschrieben = 0;
      let anfang = Buffer.alloc(0);
      let letzteMeldung = 0;
      const hash = crypto.createHash('sha256');
      const meldeFortschritt = (erzwingen) => {
        const t = Date.now();
        if (!erzwingen && t - letzteMeldung < FORTSCHRITT_INTERVALL_MS) return;
        letzteMeldung = t;
        onFortschritt({ bytesGelesen: geschrieben, bytesGeschrieben: geschrieben, bytesGesamt: Number.isFinite(erwartet) ? erwartet : undefined, dauerMs: t - beginn });
      };
      const zaehler = new Transform({
        transform(chunk, _kodierung, weiter) {
          if (anfang.length < SQLITE_KOPF.length) anfang = Buffer.concat([anfang, chunk]).subarray(0, SQLITE_KOPF.length);
          geschrieben += chunk.length;
          hash.update(chunk);
          meldeFortschritt(false);
          weiter(null, chunk);
        },
      });

      try {
        await pipeline(antwort, zaehler, fs.createWriteStream(teil, { flags: 'wx', mode: 0o600 }), { signal: steuerung.signal });
      } catch (e) {
        await fsp.rm(teil, { force: true });
        if (istAbgebrochen()) return fehler('Abgebrochen.', { abgebrochen: true });
        if (e?.code === 'ERR_STREAM_PREMATURE_CLOSE' || e?.code === 'ECONNRESET' || e?.code === 'ETIMEDOUT') {
          return fehler('Die Übertragung wurde unterbrochen; die unvollständige Datei wurde verworfen.');
        }
        return fehler(`Schreiben der Sicherung fehlgeschlagen: ${bereinige(e?.message ?? e, zugang.kennwort)}`);
      }
      meldeFortschritt(true);

      if (!antwort.complete || (Number.isFinite(erwartet) && geschrieben !== erwartet)) {
        await fsp.rm(teil, { force: true });
        return fehler('Die Übertragung war unvollständig; die Datei wurde verworfen.');
      }
      const kopfOk = zip ? anfang.subarray(0, ZIP_KOPF.length).equals(ZIP_KOPF) : istSqliteKopf(anfang);
      if (!kopfOk) {
        await fsp.rm(teil, { force: true });
        return fehler(`Die Antwort des Servers ist ${zip ? 'kein ZIP-Archiv' : 'keine SQLite-Datenbank'} und wurde verworfen.`);
      }
      try {
        await legeAb(teil, ziel);
      } catch (e) {
        await fsp.rm(teil, { force: true });
        return fehler(`Die Datei konnte nicht abgelegt werden: ${e.message}`);
      }
      return {
        ok: true,
        daten: { datei: ziel, bytes: geschrieben, sha256: hash.digest('hex'), dauerMs: Date.now() - beginn },
      };
    } catch (e) {
      if (teil) await fsp.rm(teil, { force: true }).catch(() => undefined);
      return fehler(`Die Sicherung ist fehlgeschlagen: ${bereinige(e?.message ?? e, zugang.kennwort)}`);
    }
  }

  async function starten({ schema, zip = false, onFortschritt = () => undefined }) {
    if (laufend !== null) return fehler('Es läuft bereits ein Vorgang.');
    const zugang = sitzung();
    if (zugang === null) return fehler('Nicht angemeldet.');
    if (typeof schema !== 'string' || !SCHEMA_MUSTER.test(schema)) return fehler('Ungültiger Schemaname.');
    const adresse = pruefeServerUrl(server().url);
    if (!adresse.ok) return fehler(`${adresse.fehler} Sie wird in den Einstellungen eingetragen.`);
    const ordner = zielordner();
    if (!ordner) return fehler('Bitte zuerst einen Sicherungsordner wählen.');
    try {
      await fsp.access(ordner, fs.constants.W_OK);
    } catch {
      return fehler('Der Sicherungsordner ist nicht beschreibbar oder existiert nicht mehr.');
    }

    const steuerung = new AbortController();
    let abgebrochen = false;
    laufend = {
      abbrechen: () => {
        abgebrochen = true;
        steuerung.abort();
      },
    };

    try {
      return await exportiere({ schema, zugang, adresse, ordner, onFortschritt, steuerung, istAbgebrochen: () => abgebrochen, zip: zip === true });
    } finally {
      laufend = null;
    }
  }


  /** Sendet den multipart-Upload und liefert `{status, text, hochgeladen}`; wirft bei Netzfehlern (mit `hochgeladen`). */
  function sendeUpload({ url, kopfzeile, selbstsigniert, quelle, groesse, kopf, fuss, boundary, signal, onBytes }) {
    return new Promise((aufloesen, ablehnen) => {
      const ziel = new URL(url);
      const modul = ziel.protocol === 'https:' ? https : http;
      const laenge = kopf.length + groesse + fuss.length;
      let gesendet = 0;
      let vollstaendig = false;
      const optionen = {
        method: 'POST',
        headers: {
          Authorization: kopfzeile,
          Accept: 'application/json',
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': laenge,
        },
        signal,
      };
      if (ziel.protocol === 'https:' && selbstsigniert) optionen.rejectUnauthorized = false;
      const anfrage = modul.request(ziel, optionen, (antwort) => {
        const teile = [];
        let summe = 0;
        antwort.on('data', (t) => {
          if (summe < ANTWORT_MAX) teile.push(t);
          summe += t.length;
        });
        antwort.once('end', () => aufloesen({ status: antwort.statusCode, text: Buffer.concat(teile).toString('utf8'), vollstaendig }));
        antwort.once('error', (e) => ablehnen(Object.assign(e, { vollstaendig })));
      });
      anfrage.setTimeout(importLeerlaufMs, () => anfrage.destroy(Object.assign(new Error('Zeitüberschreitung'), { code: 'ETIMEDOUT' })));
      anfrage.once('error', (e) => ablehnen(Object.assign(e, { vollstaendig })));
      anfrage.write(kopf);
      const datei = fs.createReadStream(quelle);
      datei.on('data', (chunk) => {
        gesendet += chunk.length;
        onBytes(gesendet);
      });
      datei.once('error', (e) => anfrage.destroy(e));
      datei.once('end', () => {
        anfrage.write(fuss);
        vollstaendig = true;
        anfrage.end();
      });
      datei.pipe(anfrage, { end: false });
    });
  }

  /**
   * Spielt eine SQLite-Sicherung über die API des SVWS-Servers ein (ADR 0008).
   * Der Server legt Schema und Administrator-Benutzer neu an und ersetzt dabei ein vorhandenes Schema.
   */
  async function importieren({ quelle, art, schema, bestaetigung, sicherheitssicherung = true, schemaBenutzer, schemaKennwort, onFortschritt = () => undefined }) {
    if (laufend !== null) return fehler('Es läuft bereits ein Vorgang.');
    const zugang = sitzung();
    if (zugang === null) return fehler('Nicht angemeldet.');
    if (verbindung === null) return fehler('Interner Fehler: keine Verbindung für Schemaabfragen.');
    if (art !== 'neu' && art !== 'ersetzen') return fehler('Unbekannte Art der Wiederherstellung.');
    if (!istErlaubtesZielschema(schema)) return fehler('Ungültiger oder gesperrter Schemaname.');
    if (art === 'ersetzen' && bestaetigung !== schema) return fehler('Zum Ersetzen muss der Name des Schemas zur Bestätigung eingegeben werden.');
    const benutzer = pruefeSchemaBenutzer(schemaBenutzer, schemaKennwort);
    if (!benutzer.ok) return fehler(benutzer.fehler);
    const adresse = pruefeServerUrl(server().url);
    if (!adresse.ok) return fehler(`${adresse.fehler} Sie wird in den Einstellungen eingetragen.`);

    const steuerung = new AbortController();
    let abgebrochen = false;
    laufend = {
      abbrechen: () => {
        abgebrochen = true;
        steuerung.abort();
      },
    };
    const beginn = Date.now();
    const melde = (phase, extra = {}) => onFortschritt({ phase, dauerMs: Date.now() - beginn, ...extra });
    let sicherung = null;
    const geheim = [zugang.kennwort, benutzer.daten.kennwort];
    const sauber = (text) => geheim.reduce((t, g) => (g ? t.split(g).join('***') : t), String(text));
    try {
      melde('pruefen');
      const datei = await pruefeSqliteDatei(quelle);
      if (!datei.ok) return fehler(datei.fehler);

      const info = await verbindung.schemaInfo(schema);
      if (!info.ok) return fehler(info.fehler);
      if (art === 'neu' && info.daten.existiert) {
        return fehler(`Das Schema „${schema}“ existiert bereits. Der Server würde es ersetzen; dafür bitte „Vorhandenes Schema ersetzen“ wählen.`);
      }
      if (art === 'ersetzen' && !info.daten.existiert) return fehler(`Das Schema „${schema}“ existiert nicht.`);

      if (art === 'ersetzen' && sicherheitssicherung) {
        melde('sicherheitssicherung');
        const ordner = zielordner();
        if (!ordner) return fehler('Für die Sicherheitssicherung wird ein Sicherungsordner gebraucht (Einstellungen). Es wurde nichts verändert.');
        try {
          await fsp.access(ordner, fs.constants.W_OK);
        } catch {
          return fehler('Der Sicherungsordner ist nicht beschreibbar. Es wurde nichts verändert.');
        }
        const e = await exportiere({
          schema,
          zugang,
          adresse,
          ordner,
          onFortschritt: (f) => onFortschritt({ phase: 'sicherheitssicherung', ...f }),
          art: 'sicherheitssicherung',
          steuerung,
          istAbgebrochen: () => abgebrochen,
        });
        if (!e.ok) {
          return fehler(`Die Sicherheitssicherung ist fehlgeschlagen, es wurde nichts verändert: ${e.fehler}`, e.abgebrochen ? { abgebrochen: true } : {});
        }
        sicherung = e.daten.datei;
      }

      if (abgebrochen) return fehler('Abgebrochen.', { abgebrochen: true, sicherung });

      const boundary = `----svwsbackup${crypto.randomBytes(12).toString('hex')}`;
      const { kopf, fuss } = baueMultipart(boundary, path.basename(quelle), benutzer.daten.benutzer, benutzer.daten.kennwort);
      let letzte = 0;
      const url = `${adresse.daten.url}${importPfad(schema)}`;
      const kopfzeile = `Basic ${Buffer.from(`${zugang.benutzer}:${zugang.kennwort}`, 'utf8').toString('base64')}`;
      melde('einspielen', { bytesGelesen: 0, bytesGesamt: datei.daten.bytes });

      let antwort;
      try {
        antwort = await sendeUpload({
          url,
          kopfzeile,
          selbstsigniert: server().selbstsigniert,
          quelle,
          groesse: datei.daten.bytes,
          kopf,
          fuss,
          boundary,
          signal: steuerung.signal,
          onBytes: (n) => {
            const t = Date.now();
            if (n < datei.daten.bytes && t - letzte < FORTSCHRITT_INTERVALL_MS) return;
            letzte = t;
            melde(n >= datei.daten.bytes ? 'serverImport' : 'einspielen', { bytesGelesen: n, bytesGesamt: datei.daten.bytes });
          },
        });
      } catch (e) {
        // Wurde der Körper nicht vollständig gesendet, hat der Server nichts begonnen.
        const unvollstaendig = e?.vollstaendig === true;
        const extra = unvollstaendig ? { schemaUnvollstaendig: true, schema, neuAngelegt: art === 'neu', sicherung } : { sicherung };
        if (unvollstaendig && art === 'neu') angelegt.add(schema);
        if (abgebrochen) {
          return fehler(
            unvollstaendig
              ? 'Abgebrochen. Der Server kann den Import trotzdem zu Ende führen; der Zustand des Schemas ist unklar.'
              : 'Abgebrochen. Es wurde nichts verändert.',
            { abgebrochen: true, ...extra },
          );
        }
        const meldung = unvollstaendig
          ? `${uebersetzeNetzfehler(e, zugang.kennwort)} Der Server hat die Datei erhalten; der Zustand des Schemas ist unklar.`
          : `${uebersetzeNetzfehler(e, zugang.kennwort)} Es wurde nichts verändert.`;
        return fehler(sauber(meldung), extra);
      }

      const log = leseImportAntwort(antwort.text);
      if (antwort.status === 200 && log.erfolg !== false) {
        angelegt.delete(schema);
        return { ok: true, daten: { schema, art, bytes: datei.daten.bytes, dauerMs: Date.now() - beginn, sicherung } };
      }
      // Fehler nach vollständigem Upload: der Server kann das Schema schon gelöscht oder halb angelegt haben.
      const vorher = antwort.status === 400 || antwort.status === 401 || antwort.status === 403;
      const text = sauber(uebersetzeImportFehler(antwort.status, log, zugang.kennwort, benutzer.daten.kennwort));
      if (vorher) return fehler(text, { sicherung });
      if (art === 'neu') angelegt.add(schema);
      return fehler(text, { schemaUnvollstaendig: true, schema, neuAngelegt: art === 'neu', sicherung });
    } catch (e) {
      return fehler(`Die Wiederherstellung ist fehlgeschlagen: ${sauber(e?.message ?? e)}`, { sicherung });
    } finally {
      laufend = null;
    }
  }

  /**
   * Fragt die Liste der SVWS-Schemas samt Revision ab (nur lesend, braucht keine Sperre). Schemas, die nicht in der
   * Liste stehen, sind keine SVWS-Schemas.
   */
  async function svwsSchemata({ zeitlimitMs = SCHEMALISTE_ZEITLIMIT_MS } = {}) {
    const zugang = sitzung();
    if (zugang === null) return fehler('Nicht angemeldet.');
    const adresse = pruefeServerUrl(server().url);
    if (!adresse.ok) return fehler(`${adresse.fehler} Sie wird in den Einstellungen eingetragen.`, { keineAdresse: true });
    const steuerung = new AbortController();
    const zeitgeber = setTimeout(() => steuerung.abort(), zeitlimitMs);
    try {
      const kopf = `Basic ${Buffer.from(`${zugang.benutzer}:${zugang.kennwort}`, 'utf8').toString('base64')}`;
      let antwort;
      try {
        antwort = await sendeAnfrage({
          url: `${adresse.daten.url}${SCHEMALISTE_PFAD}`,
          accept: 'application/json',
          kennwortKopf: kopf,
          selbstsigniert: server().selbstsigniert,
          leerlaufMs: zeitlimitMs,
          signal: steuerung.signal,
        });
      } catch (e) {
        if (steuerung.signal.aborted) return fehler('Zeitüberschreitung beim Abfragen der SVWS-Schemas.');
        return fehler(uebersetzeNetzfehler(e, zugang.kennwort));
      }
      const text = await leseKurz(antwort, SCHEMALISTE_MAX);
      if (antwort.statusCode !== 200) {
        const meldung =
          antwort.statusCode === 403
            ? 'Der Benutzer darf die SVWS-Schemas nicht abfragen (root-Rechte nötig).'
            : uebersetzeHttpFehler(antwort.statusCode, text, zugang.kennwort);
        return fehler(meldung);
      }
      const liste = leseSchemaliste(text);
      if (liste === null) return fehler('Die Antwort des SVWS-Servers ist keine Schemaliste.');
      revisionen.clear();
      for (const e of liste) if (e.revision !== null) revisionen.set(e.name.toLowerCase(), e.revision);
      return { ok: true, daten: liste };
    } catch (e) {
      return fehler(`Abfrage der SVWS-Schemas fehlgeschlagen: ${bereinige(e?.message ?? e, zugang.kennwort)}`);
    } finally {
      clearTimeout(zeitgeber);
    }
  }

  /** Löscht ein Schema, das ein fehlgeschlagener Import neu angelegt hat. Sonst nichts. */
  async function loescheAngelegtesSchema(schema) {
    if (typeof schema !== 'string' || !angelegt.has(schema)) {
      return fehler('Dieses Schema wurde nicht von diesem Vorgang angelegt und wird deshalb nicht gelöscht.');
    }
    if (laufend !== null) return fehler('Es läuft bereits ein Vorgang.');
    const r = await verbindung.schemaLoeschen(schema);
    if (r.ok) angelegt.delete(schema);
    return r;
  }

  return {
    starten,
    importieren,
    svwsSchemata,
    revisionFuer,
    loescheAngelegtesSchema,
    abbrechen: () => laufend?.abbrechen(),
    istBeschaeftigt: () => laufend !== null,
  };
}

module.exports = {
  leseSchemaliste,
  exportPfad,
  pruefeServerUrl,
  uebersetzeHttpFehler,
  uebersetzeNetzfehler,
  istSqliteKopf,
  sqliteDateiname,
  erzeugeSqlitedienst,
  importPfad,
  istSqliteSicherung,
  schemaAusSqliteDateiname,
  pruefeSqliteDatei,
  pruefeSchemaBenutzer,
  baueMultipart,
  uebersetzeImportFehler,
};
