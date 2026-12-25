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
const { SCHEMA_MUSTER, istLokal } = require('./verbindung.cjs');
const { freierName, legeAb } = require('./dump.cjs');

/** Export großer Schemas dauert; solange der Server nichts sendet, wird so lange gewartet. */
const LEERLAUF_MS = 15 * 60 * 1000;
const FORTSCHRITT_INTERVALL_MS = 250;
const SQLITE_KOPF = Buffer.from('SQLite format 3\0', 'latin1');
const FEHLERTEXT_MAX = 2048;

/** Pfad des SQLite-Exports eines Schemas. */
function exportPfad(schema) {
  return `/api/schema/export/${encodeURIComponent(schema)}/sqlite`;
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

/** `<schema>_<JJJJ-MM-TT>_<HHMMSS>.sqlite` in lokaler Zeit. */
function sqliteDateiname(schema, zeitpunkt) {
  const z = (n) => String(n).padStart(2, '0');
  const datum = `${zeitpunkt.getFullYear()}-${z(zeitpunkt.getMonth() + 1)}-${z(zeitpunkt.getDate())}`;
  const zeit = `${z(zeitpunkt.getHours())}${z(zeitpunkt.getMinutes())}${z(zeitpunkt.getSeconds())}`;
  return `${schema}_${datum}_${zeit}.sqlite`;
}

/** Sendet die Anfrage und liefert die Antwort (Stream) oder wirft den Netzfehler. */
function sendeAnfrage({ url, kennwortKopf, selbstsigniert, leerlaufMs, signal }) {
  return new Promise((aufloesen, ablehnen) => {
    const ziel = new URL(url);
    const modul = ziel.protocol === 'https:' ? https : http;
    const optionen = {
      method: 'GET',
      headers: { Authorization: kennwortKopf, Accept: 'application/vnd.sqlite3', 'Accept-Encoding': 'identity' },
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
function erzeugeSqlitedienst({ sitzung, zielordner, server, jetzt = () => new Date(), leerlaufMs = LEERLAUF_MS }) {
  /** @type {{abbrechen: () => void} | null} */
  let laufend = null;
  const fehler = (text, extra = {}) => ({ ok: false, fehler: text, ...extra });

  async function starten({ schema, onFortschritt = () => undefined }) {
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

    const beginn = Date.now();
    let teil = null;
    try {
      const url = `${adresse.daten.url}${exportPfad(schema)}`;
      const kopf = `Basic ${Buffer.from(`${zugang.benutzer}:${zugang.kennwort}`, 'utf8').toString('base64')}`;
      let antwort;
      try {
        antwort = await sendeAnfrage({
          url,
          kennwortKopf: kopf,
          selbstsigniert: server().selbstsigniert,
          leerlaufMs,
          signal: steuerung.signal,
        });
      } catch (e) {
        if (abgebrochen) return fehler('Abgebrochen.', { abgebrochen: true });
        return fehler(uebersetzeNetzfehler(e, zugang.kennwort));
      }

      if (antwort.statusCode !== 200) {
        const text = await leseKurz(antwort, FEHLERTEXT_MAX);
        return fehler(uebersetzeHttpFehler(antwort.statusCode, text, zugang.kennwort));
      }

      const name = await freierName(ordner, sqliteDateiname(schema, jetzt()));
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
        if (abgebrochen) return fehler('Abgebrochen.', { abgebrochen: true });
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
      if (!istSqliteKopf(anfang)) {
        await fsp.rm(teil, { force: true });
        return fehler('Die Antwort des Servers ist keine SQLite-Datenbank und wurde verworfen.');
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
    } finally {
      laufend = null;
    }
  }

  return {
    starten,
    abbrechen: () => laufend?.abbrechen(),
    istBeschaeftigt: () => laufend !== null,
  };
}

module.exports = {
  exportPfad,
  pruefeServerUrl,
  uebersetzeHttpFehler,
  uebersetzeNetzfehler,
  istSqliteKopf,
  sqliteDateiname,
  erzeugeSqlitedienst,
};
