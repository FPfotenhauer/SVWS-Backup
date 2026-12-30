'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * Einstellungen in einer JSON-Datei im Benutzerverzeichnis der App (ADR 0011).
 * Enthalten nie Zugangsdaten (ADR 0004); der Sicherungsordner gilt für die gesamte App.
 *
 * Der Sicherungsordner wird ausschließlich im Hauptprozess gesetzt (Ordnerdialog). Die Oberfläche kann ihn lesen,
 * aber keinen beliebigen Pfad vorgeben. Ohne gespeicherte Wahl gilt die Voreinstellung (in der Entwicklung aus
 * `SVWS_BACKUP_PATH` der `.env`).
 *
 * Dazu Host und Port der MariaDB (ohne Benutzer und Kennwort) und die Adresse des SVWS-Servers für die SQLite-Sicherung (ADR 0006; in der Entwicklung vorbelegt aus
 * `VITE_SVWS_URL`) und die Freigabe eines selbst signierten Zertifikats, gebunden an genau diese Serveradresse.
 *
 * @param {string} datei Pfad der JSON-Datei
 * @param {{voreinstellung?: string | null}} [optionen]
 */
function erzeugeEinstellungen(datei, { voreinstellung = null, serverVoreinstellung = null } = {}) {
  function lesen() {
    try {
      const roh = JSON.parse(fs.readFileSync(datei, 'utf8'));
      return roh !== null && typeof roh === 'object' ? roh : {};
    } catch {
      return {};
    }
  }

  function schreiben(werte) {
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    fs.writeFileSync(datei, JSON.stringify(werte, null, 2), { mode: 0o600 });
  }

  /** Gespeicherte Wahl, sonst Voreinstellung, sonst `null`. */
  function sicherungsordner() {
    const gespeichert = lesen().zielordner;
    if (typeof gespeichert === 'string' && gespeichert !== '') return gespeichert;
    return voreinstellung;
  }

  return {
    zielordner: sicherungsordner,
    /** `true`, wenn der Ordner nicht gewählt, sondern die Voreinstellung ist. */
    istVoreinstellung: () => {
      const gespeichert = lesen().zielordner;
      return !(typeof gespeichert === 'string' && gespeichert !== '') && voreinstellung !== null;
    },
    setzeZielordner: (ordner) => schreiben({ ...lesen(), zielordner: String(ordner) }),
    /** Manuell gewähltes Verzeichnis der MariaDB-Programme; `null`, solange keines gewählt ist. */
    mariadbVerzeichnis: () => {
      const wert = lesen().mariadbVerzeichnis;
      return typeof wert === 'string' && wert !== '' ? wert : null;
    },
    setzeMariadbVerzeichnis: (verzeichnis) => {
      const werte = lesen();
      if (verzeichnis) werte.mariadbVerzeichnis = String(verzeichnis);
      else delete werte.mariadbVerzeichnis;
      schreiben(werte);
    },
    /** Host und Port der MariaDB, mit denen die Anmeldemaske vorbelegt wird; `null`, solange nichts gespeichert ist. */
    datenbankServer: () => {
      const roh = lesen().datenbankServer;
      if (typeof roh?.host !== 'string' || roh.host === '') return null;
      const port = Number.isInteger(roh.port) && roh.port >= 1 && roh.port <= 65535 ? roh.port : 3306;
      return { host: roh.host, port };
    },
    /** Erwartet geprüfte Werte (`pruefeDatenbankServer`). */
    setzeDatenbankServer: ({ host, port }) => schreiben({ ...lesen(), datenbankServer: { host: String(host), port } }),
    /**
     * TLS zur MariaDB: `auto` (lokal ohne, sonst mit TLS), `ein` oder `aus`, dazu die Freigabe eines selbst
     * signierten Zertifikats der Datenbank. Gilt für die Anmeldung, die Maske hat keine eigene Auswahl.
     */
    datenbankTls: () => {
      const roh = lesen().datenbankTls;
      const modus = roh?.modus === 'ein' || roh?.modus === 'aus' ? roh.modus : 'auto';
      return { modus, zertifikatVertrauen: modus !== 'aus' && roh?.zertifikatVertrauen === true };
    },
    setzeDatenbankTls: ({ modus, zertifikatVertrauen }) =>
      schreiben({
        ...lesen(),
        datenbankTls: {
          modus: modus === 'ein' || modus === 'aus' ? modus : 'auto',
          zertifikatVertrauen: zertifikatVertrauen === true,
        },
      }),
    /** Gespeicherte Serveradresse, sonst Voreinstellung, sonst `null`. */
    serverUrl: () => {
      const gespeichert = lesen().serverUrl;
      return typeof gespeichert === 'string' && gespeichert !== '' ? gespeichert : serverVoreinstellung;
    },
    istServerVoreinstellung: () => {
      const gespeichert = lesen().serverUrl;
      return !(typeof gespeichert === 'string' && gespeichert !== '') && serverVoreinstellung !== null;
    },
    /** Das selbst signierte Zertifikat gilt nur für die Adresse (Origin), für die es freigegeben wurde. */
    selbstsigniertFuer: () => {
      const wert = lesen().selbstsigniertFuer;
      return typeof wert === 'string' && wert !== '' ? wert : null;
    },
    setzeServer: ({ url, selbstsigniertFuer }) => {
      const werte = { ...lesen(), serverUrl: String(url) };
      if (selbstsigniertFuer) werte.selbstsigniertFuer = String(selbstsigniertFuer);
      else delete werte.selbstsigniertFuer;
      schreiben(werte);
    },
  };
}

module.exports = { erzeugeEinstellungen };
