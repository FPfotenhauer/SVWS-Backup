'use strict';

/**
 * Verbindung zur MariaDB im Hauptprozess (ADR 0004).
 *
 * Die Zugangsdaten bleiben in diesem Modul. Nach außen gehen nur Ergebnisobjekte ohne Kennwort. Backup und
 * Anmeldung lesen ausschließlich (`SELECT`); jede Operation öffnet eine eigene Verbindung und schließt sie wieder.
 */

/** Schemas der MariaDB selbst; sie werden nie angeboten. */
/** Meldet, wie lange ein Abruf dauerte (zur Fehlersuche bei langsamem Programmstart). */
function zeitLog(was, start, zusatz = '') {
  console.info(`[Zeit] ${was}: ${Math.round(performance.now() - start)} ms ${zusatz}`.trim());
}

const SYSTEMSCHEMAS = ['information_schema', 'mysql', 'performance_schema', 'sys'];

/** Erlaubte Schemanamen: kein führender Bindestrich (kein Optionsargument), keine Sonderzeichen. */
const SCHEMA_MUSTER = /^[A-Za-z0-9_][A-Za-z0-9_$-]{0,63}$/;

const VERBINDUNGS_TIMEOUT_MS = 10_000;

/** `true`, wenn der Name als Ziel eines Restores zulässig ist: gültig und kein Systemschema. */
function istErlaubtesZielschema(name) {
  return typeof name === 'string' && SCHEMA_MUSTER.test(name) && !SYSTEMSCHEMAS.includes(name.toLowerCase());
}

/** Schemaname für SQL. Wirft bei unzulässigen Namen, bevor etwas ausgeführt wird. */
function bezeichner(name) {
  if (!istErlaubtesZielschema(name)) throw new Error('Ungültiger oder gesperrter Schemaname.');
  return `\`${name}\``;
}

/** Adressen des eigenen Rechners: hier ist eine unverschlüsselte Verbindung unbedenklich. */
function istLokal(host) {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host.toLowerCase());
}

/**
 * Prüft und normalisiert die Eingabe der Anmeldemaske.
 *
 * @returns {{ok: true, daten: object} | {ok: false, fehler: string}}
 */
function pruefeAnmeldedaten(eingabe) {
  if (eingabe === null || typeof eingabe !== 'object') return { ok: false, fehler: 'Ungültige Eingabe.' };
  const host = typeof eingabe.host === 'string' ? eingabe.host.trim() : '';
  if (host === '' || host.length > 255 || /\s/.test(host)) return { ok: false, fehler: 'Bitte einen gültigen Host angeben.' };
  const port = Number(eingabe.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, fehler: 'Der Port muss zwischen 1 und 65535 liegen.' };
  const benutzer = typeof eingabe.benutzer === 'string' ? eingabe.benutzer.trim() : '';
  if (benutzer === '' || benutzer.length > 80) return { ok: false, fehler: 'Bitte einen Benutzer angeben.' };
  const kennwort = typeof eingabe.kennwort === 'string' ? eingabe.kennwort : '';
  // Ohne ausdrückliche Angabe: lokal unverschlüsselt, jeder andere Host mit TLS und Prüfung des Zertifikats.
  const tls = typeof eingabe.tls === 'boolean' ? eingabe.tls : !istLokal(host);
  const zertifikatVertrauen = tls && eingabe.zertifikatVertrauen === true;
  return { ok: true, daten: { host, port, benutzer, kennwort, tls, zertifikatVertrauen } };
}

/**
 * Prüft und normalisiert die Adresse der MariaDB aus den Einstellungen. Neben dem reinen Hostnamen wird auch eine
 * eingefügte URL angenommen (`mariadb://host:3307/schema`, `jdbc:mariadb://…`, `host:3307`); ein Port darin geht vor.
 * Zugangsdaten in der URL werden abgelehnt, damit sie nie in der Einstellungsdatei landen (ADR 0004).
 *
 * @returns {{ok: true, daten: {host: string, port: number}} | {ok: false, fehler: string}}
 */
function pruefeDatenbankServer(eingabe) {
  const text = typeof eingabe?.host === 'string' ? eingabe.host.trim() : '';
  if (text.includes('@')) return { ok: false, fehler: 'Bitte nur die Adresse angeben, ohne Benutzer und Kennwort.' };
  let host = text.replace(/^(jdbc:)?(mariadb|mysql):\/\//i, '').replace(/[/?].*$/, '');
  let port = Number(eingabe?.port);
  // Nur genau ein Doppelpunkt trennt einen Port ab; mehrere gehören zu einer IPv6-Adresse (Port dann nur mit Klammern).
  const mitPort = /^([^:]+|\[[^\]]+\]):(\d+)$/.exec(host);
  if (mitPort) {
    host = mitPort[1];
    port = Number(mitPort[2]);
  }
  if (/:\/\//.test(text) && !/^(jdbc:)?(mariadb|mysql):\/\//i.test(text)) {
    return { ok: false, fehler: 'Bitte die Adresse der MariaDB angeben, z. B. db.example.de (nicht die des SVWS-Servers).' };
  }
  if (host === '' || host.length > 255 || !/^([A-Za-z0-9._-]+|\[?[0-9A-Fa-f:.]+\]?)$/.test(host)) {
    return { ok: false, fehler: 'Bitte eine gültige Adresse der MariaDB angeben, z. B. localhost oder db.example.de.' };
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) return { ok: false, fehler: 'Der Port muss zwischen 1 und 65535 liegen.' };
  return { ok: true, daten: { host, port } };
}

/** Entfernt das Kennwort aus einem Text (Fehlermeldungen des Treibers können Verbindungsdaten enthalten). */
function bereinige(text, kennwort) {
  let ergebnis = String(text);
  if (kennwort) ergebnis = ergebnis.split(kennwort).join('***');
  return ergebnis;
}

/** Übersetzt einen Treiberfehler in eine verständliche Meldung ohne Zugangsdaten. */
function uebersetzeFehler(fehler, kennwort) {
  const errno = fehler?.errno;
  const code = fehler?.code ?? fehler?.cause?.code;
  const text = String(fehler?.message ?? '');
  if (errno === 1045 || code === 'ER_ACCESS_DENIED_ERROR') return 'Benutzer oder Kennwort sind falsch.';
  if (errno === 1044 || errno === 1142 || errno === 1227) return 'Dem Benutzer fehlen Rechte für diese Aktion.';
  if (code === 'ECONNREFUSED') return 'Verbindung abgelehnt. Läuft die MariaDB auf diesem Host und Port?';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'Der Host wurde nicht gefunden.';
  if (code === 'ER_CONNECTION_TIMEOUT' || code === 'ETIMEDOUT') return 'Zeitüberschreitung beim Verbinden.';
  if (/self[- ]signed|certificate|SSL|TLS/i.test(text)) {
    return 'Das TLS-Zertifikat des Servers wird nicht akzeptiert. Bei einem selbst signierten Zertifikat kann es in den Einstellungen (TLS) freigegeben werden.';
  }
  return `Verbindung fehlgeschlagen: ${bereinige(text, kennwort).split('\n')[0]}`;
}

/** Baut die Verbindungsoptionen des Treibers aus geprüften Anmeldedaten. */
function verbindungsOptionen(daten) {
  return {
    host: daten.host,
    port: daten.port,
    user: daten.benutzer,
    password: daten.kennwort,
    connectTimeout: VERBINDUNGS_TIMEOUT_MS,
    bigIntAsNumber: true,
    decimalAsNumber: true,
    insertIdAsNumber: true,
    ...(daten.tls ? { ssl: { rejectUnauthorized: !daten.zertifikatVertrauen } } : {}),
  };
}

/**
 * Erzeugt den Verbindungsdienst. Der Treiber ist austauschbar (Tests).
 *
 * @param {{driver: {createConnection: (optionen: object) => Promise<{query: Function, end: Function}>}}} abhaengigkeiten
 */
function erzeugeVerbindungsdienst({ driver }) {
  /** @type {object | null} Die angemeldeten Zugangsdaten; verlassen dieses Modul nie über die IPC-Grenze. */
  let sitzung = null;

  async function mitVerbindung(daten, arbeit) {
    const verbindung = await driver.createConnection(verbindungsOptionen(daten));
    try {
      return await arbeit(verbindung);
    } finally {
      await verbindung.end().catch(() => undefined);
    }
  }

  /** Verbindungstest; bei Erfolg wird die Sitzung gemerkt. */
  async function verbinden(eingabe) {
    const geprueft = pruefeAnmeldedaten(eingabe);
    if (!geprueft.ok) return geprueft;
    const daten = geprueft.daten;
    try {
      const serverVersion = await mitVerbindung(daten, async (verbindung) => {
        const zeilen = await verbindung.query('SELECT VERSION() AS version');
        return String(zeilen[0]?.version ?? '');
      });
      sitzung = daten;
      return {
        ok: true,
        daten: {
          host: daten.host,
          port: daten.port,
          benutzer: daten.benutzer,
          serverVersion,
          // Das Kennwort geht unverschlüsselt über die Leitung (ADR 0004).
          unverschluesselt: !daten.tls && !istLokal(daten.host),
        },
      };
    } catch (fehler) {
      return { ok: false, fehler: uebersetzeFehler(fehler, daten.kennwort) };
    }
  }

  /** Schemas, auf die der Benutzer zugreifen kann, ohne Systemschemas; nur Name und Sortierung (schnell). */
  async function schemata() {
    if (sitzung === null) return { ok: false, fehler: 'Nicht angemeldet.' };
    const daten = sitzung;
    const start = performance.now();
    try {
      const zeilen = await mitVerbindung(daten, (verbindung) =>
        verbindung.query(
          `SELECT SCHEMA_NAME AS name, DEFAULT_COLLATION_NAME AS kollation
             FROM information_schema.SCHEMATA
            WHERE SCHEMA_NAME NOT IN (${SYSTEMSCHEMAS.map(() => '?').join(', ')})
            ORDER BY SCHEMA_NAME`,
          SYSTEMSCHEMAS,
        ),
      );
      zeitLog('Schemaliste', start, `${zeilen.length} Schemas`);
      return {
        ok: true,
        daten: Array.from(zeilen, (zeile) => ({
          name: String(zeile.name),
          kollation: zeile.kollation ? String(zeile.kollation) : null,
        })),
      };
    } catch (fehler) {
      return { ok: false, fehler: uebersetzeFehler(fehler, daten.kennwort) };
    }
  }

  /** Größe und letzte Änderung je Schema; langsam, weil die MariaDB dafür jede Tabelle befragt. */
  async function schemaGroessen() {
    if (sitzung === null) return { ok: false, fehler: 'Nicht angemeldet.' };
    const daten = sitzung;
    const start = performance.now();
    try {
      const zeilen = await mitVerbindung(daten, (verbindung) =>
        verbindung.query(
          `SELECT TABLE_SCHEMA AS name,
                  CAST(COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS UNSIGNED) AS bytes,
                  MAX(UPDATE_TIME) AS geaendert
             FROM information_schema.TABLES
            WHERE TABLE_SCHEMA NOT IN (${SYSTEMSCHEMAS.map(() => '?').join(', ')})
            GROUP BY TABLE_SCHEMA`,
          SYSTEMSCHEMAS,
        ),
      );
      zeitLog('Schemagrößen', start, `${zeilen.length} Schemas`);
      return {
        ok: true,
        daten: Array.from(zeilen, (zeile) => ({
          name: String(zeile.name),
          bytes: Number(zeile.bytes),
          // Die MariaDB vergisst den Zeitpunkt bei einem Neustart; dann ist er unbekannt.
          geaendert: zeile.geaendert instanceof Date ? zeile.geaendert.toISOString() : null,
        })),
      };
    } catch (fehler) {
      return { ok: false, fehler: uebersetzeFehler(fehler, daten.kennwort) };
    }
  }

  async function mitSitzung(arbeit) {
    if (sitzung === null) return { ok: false, fehler: 'Nicht angemeldet.' };
    const daten = sitzung;
    try {
      return { ok: true, daten: await mitVerbindung(daten, arbeit) };
    } catch (fehler) {
      return { ok: false, fehler: uebersetzeFehler(fehler, daten.kennwort) };
    }
  }

  /** Gibt es das Schema, und wie groß ist es? (Nur lesend.) */
  function schemaInfo(name) {
    if (!istErlaubtesZielschema(name)) return Promise.resolve({ ok: false, fehler: 'Ungültiger oder gesperrter Schemaname.' });
    return mitSitzung(async (verbindung) => {
      const vorhanden = await verbindung.query('SELECT COUNT(*) AS n FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?', [name]);
      if (Number(vorhanden[0]?.n) === 0) return { existiert: false, tabellen: 0, bytes: 0, geaendert: null };
      const zeilen = await verbindung.query(
        `SELECT COUNT(*) AS tabellen,
                CAST(COALESCE(SUM(DATA_LENGTH + INDEX_LENGTH), 0) AS UNSIGNED) AS bytes,
                MAX(UPDATE_TIME) AS geaendert
           FROM information_schema.TABLES WHERE TABLE_SCHEMA = ?`,
        [name],
      );
      const z = zeilen[0] ?? {};
      return {
        existiert: true,
        tabellen: Number(z.tabellen ?? 0),
        bytes: Number(z.bytes ?? 0),
        geaendert: z.geaendert instanceof Date ? z.geaendert.toISOString() : null,
      };
    });
  }

  /**
   * Revision eines SVWS-Schemas aus seiner Tabelle `Schema_Status`. `revision` ist `null`, wenn es kein SVWS-Schema ist.
   */
  function schemaRevision(name) {
    if (!istErlaubtesZielschema(name)) return Promise.resolve({ ok: false, fehler: 'Ungültiger oder gesperrter Schemaname.' });
    return mitSitzung(async (verbindung) => {
      // Die Schreibweise des Tabellennamens hängt von `lower_case_table_names` ab.
      const tabelle = await verbindung.query(
        "SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND LOWER(TABLE_NAME) = 'schema_status'",
        [name],
      );
      if (tabelle.length === 0) return { revision: null, verdorben: false };
      const zeilen = await verbindung.query(`SELECT Revision AS revision, IsTainted AS verdorben FROM ${bezeichner(name)}.\`${tabelle[0].name}\` LIMIT 1`);
      const revision = Number(zeilen[0]?.revision ?? Number.NaN);
      return { revision: Number.isInteger(revision) && revision >= 0 ? revision : null, verdorben: Number(zeilen[0]?.verdorben) === 1 };
    });
  }

  /** Legt ein neues, leeres Schema an. Schlägt fehl, wenn es das Schema schon gibt. (Schreibend, nur Restore.) */
  function schemaAnlegen(name) {
    return mitSitzung(async (verbindung) => {
      await verbindung.query(`CREATE DATABASE ${bezeichner(name)} CHARACTER SET utf8mb4`);
    });
  }

  /** Löscht ein Schema samt Inhalt und legt es leer neu an. (Schreibend, zerstörend, nur Restore.) */
  function schemaLeeren(name) {
    return mitSitzung(async (verbindung) => {
      await verbindung.query(`DROP DATABASE ${bezeichner(name)}`);
      await verbindung.query(`CREATE DATABASE ${bezeichner(name)} CHARACTER SET utf8mb4`);
    });
  }

  /** Löscht ein Schema samt Inhalt. (Schreibend, zerstörend; nur für ein selbst angelegtes Schema.) */
  function schemaLoeschen(name) {
    return mitSitzung(async (verbindung) => {
      await verbindung.query(`DROP DATABASE ${bezeichner(name)}`);
    });
  }

  /** Verwirft die Zugangsdaten. */
  function abmelden() {
    sitzung = null;
  }

  /**
   * Die Zugangsdaten für Vorgänge im Hauptprozess (Dump, Restore). Wird nicht als IPC-Operation angeboten.
   * @returns {object | null}
   */
  function aktuelleSitzung() {
    return sitzung;
  }

  return { verbinden, schemata, schemaGroessen, schemaInfo, schemaRevision, schemaAnlegen, schemaLeeren, schemaLoeschen, abmelden, aktuelleSitzung };
}

module.exports = { SYSTEMSCHEMAS, SCHEMA_MUSTER, istErlaubtesZielschema, bezeichner, istLokal, pruefeAnmeldedaten, pruefeDatenbankServer, uebersetzeFehler, erzeugeVerbindungsdienst };
