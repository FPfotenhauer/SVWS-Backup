'use strict';

/**
 * Neue Schemas anlegen und Schemas löschen (ADR 0013). Läuft ausschließlich im Hauptprozess.
 *
 * Gelöscht wird über die angemeldete MariaDB-Verbindung und nicht über den SVWS-Server: Der Server könnte eine andere
 * Datenbank mit einem gleichnamigen Schema nutzen. Sicherungsdateien fasst dieser Dienst nicht an.
 */

const { istErlaubtesZielschema } = require('./verbindung.cjs');

const LISTE_ZEITLIMIT_MS = 10 * 1000;

/**
 * @param {object} abhaengigkeiten
 * @param {object} abhaengigkeiten.verbindung Verbindungsdienst (schemaInfo, schemaLoeschen)
 * @param {{starten: Function, abbrechen: Function}} abhaengigkeiten.dump Dump-Dienst für die Sicherung vor dem Löschen
 * @param {object} abhaengigkeiten.svws Adapter zum SVWS-Server
 * @param {{starten: Function, abbrechen: Function}} abhaengigkeiten.restore Einspielen von SQL-Dumps
 * @param {(pfad: string) => Promise<object>} abhaengigkeiten.quellArt `sql` oder `sqlite`, bei ZIP nach dem Inhalt
 */
function erzeugeSchemadienst({ verbindung, dump, svws, restore, quellArt }) {
  /** @type {{abbrechen: () => void} | null} */
  let laufend = null;
  const fehler = (text, extra = {}) => ({ ok: false, fehler: text, ...extra });

  /** Steht das Schema in der Konfiguration des SVWS-Servers? `null`: nicht feststellbar. */
  async function serverEintrag(schema) {
    const liste = await svws.svwsSchemata({ zeitlimitMs: LISTE_ZEITLIMIT_MS });
    if (!liste.ok) return { bekannt: false, ohneServer: liste.keineAdresse === true };
    return { bekannt: true, eintrag: liste.daten.find((e) => e.name.toLowerCase() === schema.toLowerCase()) ?? null };
  }

  /** Räumt nach dem Löschen die Konfiguration des SVWS-Servers auf; liefert einen Hinweis oder `null`. */
  async function serverAufraeumen(schema, vorher) {
    if (!vorher.bekannt) {
      return vorher.ohneServer ? null : 'Ob das Schema noch in der Konfiguration des SVWS-Servers steht, ließ sich nicht feststellen. Bitte im AdminClient prüfen.';
    }
    if (!vorher.eintrag?.inKonfiguration) return null;
    const nachher = await serverEintrag(schema);
    if (nachher.bekannt && nachher.eintrag !== null) {
      return 'Der SVWS-Server kennt weiterhin ein Schema mit diesem Namen. Er nutzt offenbar eine andere Datenbank; dort wurde nichts verändert.';
    }
    const r = nachher.bekannt ? await svws.ausKonfigurationEntfernen(schema) : { ok: false };
    return r.ok ? null : 'Der Eintrag in der Konfiguration des SVWS-Servers konnte nicht entfernt werden. Bitte im AdminClient entfernen.';
  }

  async function loeschen({ schema, bestaetigung, sicherung: mitSicherung = true, onFortschritt = () => undefined }) {
    if (laufend !== null) return fehler('Es läuft bereits ein Vorgang.');
    if (!istErlaubtesZielschema(schema)) return fehler('Ungültiger oder gesperrter Schemaname.');
    // Die Bestätigung wird hier erzwungen, nicht nur in der Oberfläche.
    if (bestaetigung !== schema) return fehler('Zum Löschen muss der Name des Schemas zur Bestätigung eingegeben werden.');

    let abgebrochen = false;
    laufend = {
      abbrechen: () => {
        abgebrochen = true;
        dump.abbrechen();
      },
    };
    let sicherung = null;
    try {
      const info = await verbindung.schemaInfo(schema);
      if (!info.ok) return fehler(info.fehler);
      if (!info.daten.existiert) return fehler('Das Schema existiert nicht mehr.');

      if (mitSicherung) {
        onFortschritt({ phase: 'sichern', bytesGelesen: 0 });
        const r = await dump.starten({
          schema,
          komprimieren: true,
          art: 'sicherheitssicherung',
          onFortschritt: (p) => onFortschritt({ phase: 'sichern', bytesGelesen: p.bytesGelesen }),
        });
        if (!r.ok) {
          return r.abgebrochen === true
            ? fehler('Abgebrochen. Das Schema wurde nicht gelöscht.', { abgebrochen: true })
            : fehler(`Die Sicherung ist fehlgeschlagen. Das Schema wurde nicht gelöscht. ${r.fehler}`);
        }
        sicherung = r.daten.datei;
      }
      const vorher = await serverEintrag(schema);
      if (abgebrochen) return fehler('Abgebrochen. Das Schema wurde nicht gelöscht.', { abgebrochen: true, sicherung });

      onFortschritt({ phase: 'loeschen' });
      const geloescht = await verbindung.schemaLoeschen(schema);
      if (!geloescht.ok) return fehler(`Das Schema konnte nicht gelöscht werden. ${geloescht.fehler}`, { sicherung });
      return { ok: true, daten: { schema, sicherung, hinweis: await serverAufraeumen(schema, vorher) } };
    } finally {
      laufend = null;
    }
  }

  /**
   * Legt ein neues Schema an: mit Schulnummer, aus einer SQLite-Sicherung oder aus einem SQL-Dump. Danach steht es in
   * der Konfiguration des SVWS-Servers. Die Quelldatei muss der Aufrufer freigegeben haben.
   */
  async function anlegen({ weg, schema, benutzer, kennwort, schulnummer, quelle, onFortschritt = () => undefined }) {
    if (laufend !== null) return fehler('Es läuft bereits ein Vorgang.');
    if (!['schulnummer', 'sqlite', 'dump'].includes(weg)) return fehler('Unbekannte Art des Anlegens.');
    let abgebrochen = false;
    laufend = {
      abbrechen: () => {
        abgebrochen = true;
        restore.abbrechen();
        svws.abbrechen();
      },
    };
    try {
      if (weg === 'schulnummer') {
        const r = await svws.anlegen({ schema, benutzer, kennwort, schulnummer });
        return r.ok ? { ok: true, daten: { weg, ...r.daten } } : r;
      }
      onFortschritt({ phase: 'pruefen', dauerMs: 0 });
      const art = await quellArt(quelle);
      if (!art.ok) return art;
      if (art.daten !== (weg === 'dump' ? 'sql' : 'sqlite')) return fehler('Die Datei passt nicht zur gewählten Art der Sicherung.');
      const vorab = await svws.pruefeNeuanlage({ schema, benutzer, kennwort });
      if (!vorab.ok) return vorab;
      if (abgebrochen) return fehler('Abgebrochen. Es wurde nichts verändert.', { abgebrochen: true });

      if (weg === 'sqlite') {
        const r = await svws.importieren({ quelle, art: 'neu', schema, schemaBenutzer: benutzer, schemaKennwort: kennwort, onFortschritt });
        return r.ok ? { ok: true, daten: { weg, ergebnis: r.daten, einrichtenFehler: null } } : r;
      }
      const r = await restore.starten({ quelle, art: 'neu', schema, onFortschritt });
      if (!r.ok) return r;
      // Die Daten sind da: Scheitert nur das Einrichten, bleibt das Schema und es lässt sich nachholen.
      onFortschritt({ phase: 'einrichten', dauerMs: r.daten.dauerMs });
      const eingerichtet = await svws.einrichten({ schema, benutzer, kennwort });
      return { ok: true, daten: { weg, ergebnis: r.daten, einrichtenFehler: eingerichtet.ok ? null : eingerichtet.fehler } };
    } finally {
      laufend = null;
    }
  }

  return { anlegen, loeschen, abbrechen: () => laufend?.abbrechen(), istBeschaeftigt: () => laufend !== null };
}

module.exports = { erzeugeSchemadienst };
