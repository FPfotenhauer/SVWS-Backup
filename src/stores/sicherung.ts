import { defineStore } from 'pinia';
import { ref } from 'vue';
import type { DatenbankTls, Ergebnis, DumpErgebnis, DumpFortschritt, SqliteErgebnis, SvwsBackupBridge } from '@/types/bridge';

/** Art der Sicherung: SQL-Dump über `mariadb-dump` (ADR 0003) oder SQLite über die API (ADR 0006). */
export type Format = 'SQL-Dump' | 'SQLite';

/** Eine Zeile des Verlaufs (ADR 0005): ohne Zugangsdaten, nur für die Dauer der Sitzung. */
export interface VerlaufEintrag {
  zeit: Date;
  schema: string;
  format: Format;
  datei: string | null;
  bytes: number | null;
  ergebnis: string;
  ok: boolean;
}

/** Ergebnis eines Schemas im aktuellen Sicherungslauf. */
export interface SchemaErgebnis {
  schema: string;
  ok: boolean;
  daten?: DumpErgebnis | SqliteErgebnis;
  format?: Format;
  fehler?: string;
  /** Wegen Abbruch nicht gestartet bzw. abgebrochen. */
  abgebrochen?: boolean;
}

/** SQL-Dump (ADR 0003, ADR 0005): Zielordner, Ablauf über mehrere Schemas, Verlauf (ADR 0010). */
export const useSicherungStore = defineStore('sicherung', () => {
  /** Sicherungsordner der gesamten App (ADR 0011); gewählt wird er in den Einstellungen. */
  const zielordner = ref<string | null>(null);
  /** `true`, wenn der Ordner die Voreinstellung der Entwicklungsumgebung (`.env`) ist. */
  const voreinstellung = ref(false);
  const komprimieren = ref(true);
  /** SQLite-Sicherung als ZIP-Archiv (`/api/schema/export/{schema}/zip`) statt als reine SQLite-Datei. */
  const zipArchiv = ref(false);
  const laufend = ref(false);
  /** Adresse des SVWS-Servers (SQLite-Sicherung), gewählt in den Einstellungen. */
  const serverUrl = ref<string | null>(null);
  const serverVoreinstellung = ref(false);
  const selbstsigniert = ref(false);
  /** TLS zur MariaDB; gilt ab der nächsten Anmeldung. */
  const datenbankTls = ref<DatenbankTls>({ modus: 'auto', zertifikatVertrauen: false });
  /** Format des laufenden bzw. zuletzt abgeschlossenen Laufs. */
  const format = ref<Format>('SQL-Dump');
  /** Schema, das gerade gesichert wird. */
  const schema = ref<string | null>(null);
  /** Position im Lauf (1-basiert) und Gesamtzahl. */
  const position = ref(0);
  const gesamt = ref(0);
  const fortschritt = ref<DumpFortschritt | null>(null);
  const ergebnisse = ref<SchemaErgebnis[]>([]);
  const verlauf = ref<VerlaufEintrag[]>([]);

  let abbruchAngefordert = false;

  function bruecke(): SvwsBackupBridge {
    if (!window.svwsBackup) throw new Error('Nur in der Desktop-App verfügbar.');
    return window.svwsBackup;
  }

  function uebernehme(e: { zielordner: string | null; voreinstellung: boolean; serverUrl: string | null; serverVoreinstellung: boolean; selbstsigniert: boolean; datenbankTls?: DatenbankTls }): void {
    zielordner.value = e.zielordner;
    voreinstellung.value = e.voreinstellung;
    serverUrl.value = e.serverUrl;
    serverVoreinstellung.value = e.serverVoreinstellung;
    selbstsigniert.value = e.selbstsigniert;
    if (e.datenbankTls) datenbankTls.value = e.datenbankTls;
  }

  async function laden(): Promise<void> {
    uebernehme(await bruecke().einstellungen());
  }

  async function zielordnerWaehlen(): Promise<void> {
    uebernehme(await bruecke().zielordnerWaehlen());
  }

  /** Speichert die TLS-Einstellung der Datenbank. */
  async function datenbankTlsSetzen(einstellung: DatenbankTls): Promise<string | null> {
    const antwort = await bruecke().datenbankSetzen(einstellung);
    if (!antwort.ok) return antwort.fehler;
    uebernehme(antwort.daten);
    return null;
  }

  /** Speichert die Serveradresse; gibt eine Fehlermeldung zurück oder `null`. */
  async function serverSetzen(url: string, zertifikatFreigeben: boolean): Promise<string | null> {
    const antwort = await bruecke().serverSetzen({ url, selbstsigniert: zertifikatFreigeben });
    if (!antwort.ok) return antwort.fehler;
    uebernehme(antwort.daten);
    return null;
  }

  function protokolliere(eintrag: Omit<VerlaufEintrag, 'zeit' | 'format'>): void {
    verlauf.value.unshift({ zeit: new Date(), format: format.value, ...eintrag });
  }

  /**
   * Sichert die Schemas nacheinander. Ein Fehler bei einem Schema stoppt den Lauf nicht; „Abbrechen“ beendet das
   * laufende Schema und startet die übrigen nicht mehr.
   */
  async function sichern(namen: string[], art: Format = 'SQL-Dump'): Promise<void> {
    if (laufend.value || namen.length === 0) return;
    format.value = art;
    const liste = [...namen];
    laufend.value = true;
    abbruchAngefordert = false;
    ergebnisse.value = [];
    gesamt.value = liste.length;
    position.value = 0;
    const b = bruecke();
    const meldungAbmelden = (art === 'SQLite' ? b.beiSqliteFortschritt : b.beiDumpFortschritt)((f) => (fortschritt.value = f));
    try {
      for (const [index, name] of liste.entries()) {
        if (abbruchAngefordert) {
          ergebnisse.value.push({ schema: name, ok: false, abgebrochen: true, fehler: 'Nicht gestartet (abgebrochen).' });
          continue;
        }
        position.value = index + 1;
        schema.value = name;
        fortschritt.value = null;
        const antwort: Ergebnis<DumpErgebnis | SqliteErgebnis> =
          art === 'SQLite' ? await b.sqliteStarten({ schema: name, zip: zipArchiv.value }) : await b.dumpStarten({ schema: name, komprimieren: komprimieren.value });
        if (antwort.ok) {
          ergebnisse.value.push({ schema: name, ok: true, daten: antwort.daten });
          protokolliere({ schema: name, datei: antwort.daten.datei, bytes: antwort.daten.bytes, ergebnis: 'erfolgreich', ok: true });
        } else {
          const abgebrochen = antwort.abgebrochen === true;
          ergebnisse.value.push({ schema: name, ok: false, fehler: antwort.fehler, abgebrochen });
          protokolliere({
            schema: name,
            datei: null,
            bytes: null,
            ergebnis: abgebrochen ? 'abgebrochen' : antwort.fehler,
            ok: false,
          });
        }
      }
    } finally {
      meldungAbmelden();
      laufend.value = false;
      schema.value = null;
    }
  }

  async function abbrechen(): Promise<void> {
    abbruchAngefordert = true;
    await (format.value === 'SQLite' ? bruecke().sqliteAbbrechen() : bruecke().dumpAbbrechen());
  }

  function zuruecksetzen(): void {
    ergebnisse.value = [];
    fortschritt.value = null;
    verlauf.value = [];
  }

  return {
    zielordner,
    voreinstellung,
    serverUrl,
    serverVoreinstellung,
    selbstsigniert,
    datenbankTls,
    datenbankTlsSetzen,
    format,
    komprimieren,
    zipArchiv,
    laufend,
    schema,
    position,
    gesamt,
    fortschritt,
    ergebnisse,
    verlauf,
    laden,
    zielordnerWaehlen,
    serverSetzen,
    sichern,
    abbrechen,
    zuruecksetzen,
  };
});
