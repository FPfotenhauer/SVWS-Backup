import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type {
  Ergebnis,
  RestoreErgebnis,
  RestoreFehlerDetails,
  RestoreFortschritt,
  SicherungsDatei,
  SvwsBackupBridge,
  ZielInfo,
} from '@/types/bridge';
import { useLaeufeStore } from '@/stores/laeufe';
import { useSicherungStore } from '@/stores/sicherung';
import { useUmgebungStore } from '@/stores/umgebung';
import { istSqliteFormat } from '@/utils/format';
import { pruefeNeuenSchemanamen, schlageSchemanamenVor } from '@/utils/schema';

export type Art = 'neu' | 'ersetzen';
export type PruefStatus = 'offen' | 'laeuft' | 'ok' | 'fehler';

/** Fehlgeschlagener Restore samt Angaben zum Zustand des Zielschemas. */
export interface RestoreFehler extends RestoreFehlerDetails {
  fehler: string;
  abgebrochen?: boolean;
}

/** Wiederherstellen eines SQL-Dumps (ADR 0008): Quelle, Ziel, Bestätigungen, Ablauf. */
export const useRestoreStore = defineStore('restore', () => {
  const sicherung = useSicherungStore();
  const umgebung = useUmgebungStore();
  const laeufe = useLaeufeStore();
  const offen = ref(false);
  const dateien = ref<SicherungsDatei[]>([]);
  const dateienGeladen = ref(false);
  const quelle = ref<SicherungsDatei | null>(null);
  const pruefStatus = ref<PruefStatus>('offen');
  const pruefFehler = ref<string | null>(null);
  /** Der Dump nennt dieses Schema ausdrücklich und kann nur unter diesem Namen eingespielt werden. */
  const nurUnterName = ref<string | null>(null);

  const art = ref<Art>('neu');
  const neuerName = ref('');
  const ersetzenSchema = ref<string | null>(null);
  const bestaetigung = ref('');
  const sicherheitssicherung = ref(true);
  const zielInfo = ref<ZielInfo | null>(null);
  /** SQLite-Restore: Administrator, den der SVWS-Server für das Schema anlegt (das Kennwort wird nie gespeichert). */
  const schemaBenutzer = ref('');
  const schemaKennwort = ref('');

  const laeuft = ref(false);
  const fortschritt = ref<RestoreFortschritt | null>(null);
  const ergebnis = ref<RestoreErgebnis | null>(null);
  const fehler = ref<RestoreFehler | null>(null);
  const loescheFehler = ref<string | null>(null);

  /** Namen der Schemas der Anmeldung; die Oberfläche setzt sie beim Öffnen und nach dem Aktualisieren. */
  const vorhandeneSchemas = ref<string[]>([]);

  let vorschlagDatei: string | null = null;
  /** Eintrag des letzten Fehlschlags in der Statusliste. */
  let fehlerLauf: number | null = null;

  function bruecke(): SvwsBackupBridge {
    if (!window.svwsBackup) throw new Error('Nur in der Desktop-App verfügbar.');
    return window.svwsBackup;
  }

  const neuerNameFehler = computed(() => (art.value === 'neu' ? pruefeNeuenSchemanamen(neuerName.value, vorhandeneSchemas.value) : null));
  const bestaetigungOk = computed(() => art.value !== 'ersetzen' || (ersetzenSchema.value !== null && bestaetigung.value === ersetzenSchema.value));
  const zielName = computed(() => (art.value === 'neu' ? neuerName.value : (ersetzenSchema.value ?? '')));

  const istSqlite = computed(() => quelle.value !== null && istSqliteFormat(quelle.value.format));
  /** Was dem Start im Weg steht (Hinweis für die Oberfläche), sonst `null`. */
  const voraussetzung = computed<string | null>(() => {
    if (quelle.value === null) return null;
    if (nurUnterName.value !== null && nurUnterName.value !== zielName.value) {
      return `Diese Sicherung nennt das Schema „${nurUnterName.value}“ ausdrücklich (Trigger oder Routinen) und kann nur unter diesem Namen eingespielt werden – sonst würde „${nurUnterName.value}“ verändert. Bitte als Namen „${nurUnterName.value}“ verwenden bzw. dieses Schema ersetzen.`;
    }
    if (istSqlite.value) {
      if (!sicherung.serverUrl) return 'Für den SQLite-Restore fehlt die Adresse des SVWS-Servers (Einstellungen).';
      if (art.value === 'ersetzen' && sicherheitssicherung.value && sicherung.zielordner === null) {
        return 'Für die Sicherheitssicherung fehlt der Sicherungsordner (Einstellungen).';
      }
      return null;
    }
    return umgebung.clientVerfuegbar ? null : 'Für SQL-Sicherungen wird der Client „mariadb“ gebraucht; er wurde nicht gefunden.';
  });
  const zugangOk = computed(() => !istSqlite.value || (schemaBenutzer.value.trim() !== '' && schemaKennwort.value !== ''));

  const startbar = computed(
    () =>
      !laeuft.value &&
      ergebnis.value === null &&
      quelle.value !== null &&
      pruefStatus.value === 'ok' &&
      voraussetzung.value === null &&
      zugangOk.value &&
      (art.value === 'neu' ? neuerNameFehler.value === null : ersetzenSchema.value !== null && bestaetigungOk.value),
  );

  async function dateienLaden(): Promise<void> {
    dateien.value = await bruecke().restoreDateien();
    dateienGeladen.value = true;
  }

  /**
   * Öffnet den Dialog. Standardziel ist immer ein neues Schema (ADR 0008); ein genau einmal ausgewähltes Schema
   * wird nur als Vorauswahl für „Vorhandenes Schema ersetzen“ gemerkt.
   */
  async function oeffnen(schemas: string[], ausgewaehlt: string[]): Promise<void> {
    vorhandeneSchemas.value = schemas;
    art.value = 'neu';
    ersetzenSchema.value = ausgewaehlt.length === 1 ? ausgewaehlt[0] : null;
    quelle.value = null;
    pruefStatus.value = 'offen';
    pruefFehler.value = null;
    bestaetigung.value = '';
    sicherheitssicherung.value = true;
    schemaKennwort.value = '';
    zielInfo.value = null;
    fortschritt.value = null;
    ergebnis.value = null;
    fehler.value = null;
    loescheFehler.value = null;
    vorschlagDatei = null;
    neuerName.value = schlageSchemanamenVor(null, schemas, new Date());
    offen.value = true;
    await dateienLaden();
  }

  /** Öffnet den Dialog mit schon gewählter Sicherung (aus der Verwaltung). */
  async function oeffnenMit(schemas: string[], datei: SicherungsDatei): Promise<void> {
    await oeffnen(schemas, datei.schema && schemas.includes(datei.schema) ? [datei.schema] : []);
    await quelleWaehlen(datei);
  }

  function schliessen(): void {
    if (laeuft.value) return;
    schemaKennwort.value = '';
    offen.value = false;
  }

  async function quelleWaehlen(datei: SicherungsDatei): Promise<void> {
    quelle.value = datei;
    pruefStatus.value = 'laeuft';
    pruefFehler.value = null;
    nurUnterName.value = null;
    // Den Namensvorschlag nur nachführen, solange der Anwender ihn nicht selbst geändert hat.
    const alterVorschlag = schlageSchemanamenVor(vorschlagDatei, vorhandeneSchemas.value, new Date());
    if (neuerName.value === alterVorschlag || neuerName.value === '') {
      neuerName.value = schlageSchemanamenVor(datei.schema, vorhandeneSchemas.value, new Date());
    }
    vorschlagDatei = datei.schema;
    const antwort = await bruecke().restorePruefen(datei.pfad);
    if (quelle.value?.pfad !== datei.pfad) return; // inzwischen andere Datei gewählt
    if (antwort.ok) {
      pruefStatus.value = 'ok';
      nurUnterName.value = antwort.daten.qualifiziertFuer ?? null;
    } else {
      pruefStatus.value = 'fehler';
      pruefFehler.value = antwort.fehler;
    }
  }

  async function dateiDialog(): Promise<void> {
    const datei = await bruecke().restoreDateiWaehlen();
    if (datei) await quelleWaehlen(datei);
  }

  /** Lädt Größe und Zeitpunkt des Ersetzen-Ziels für die Bestätigung. */
  async function zielInfoLaden(): Promise<void> {
    zielInfo.value = null;
    bestaetigung.value = '';
    if (ersetzenSchema.value === null) return;
    const name = ersetzenSchema.value;
    const antwort: Ergebnis<ZielInfo> = await bruecke().restoreZielInfo(name);
    if (ersetzenSchema.value === name && antwort.ok) zielInfo.value = antwort.daten;
  }

  async function starten(): Promise<boolean> {
    if (!startbar.value || quelle.value === null) return false;
    laeuft.value = true;
    fortschritt.value = null;
    fehler.value = null;
    loescheFehler.value = null;
    const lauf = { art: 'restore' as const, schema: zielName.value, quelle: quelle.value.name };
    const abmelden = bruecke().beiRestoreFortschritt((f) => (fortschritt.value = f));
    try {
      const antwort = await bruecke().restoreStarten({
        quelle: quelle.value.pfad,
        art: art.value,
        schema: zielName.value,
        bestaetigung: art.value === 'ersetzen' ? bestaetigung.value : undefined,
        sicherheitssicherung: sicherheitssicherung.value,
        ...(istSqlite.value ? { schemaBenutzer: schemaBenutzer.value.trim(), schemaKennwort: schemaKennwort.value } : {}),
      });
      if (antwort.ok) {
        ergebnis.value = antwort.daten;
        laeufe.hinzufuegen({ ...lauf, daten: antwort.daten });
        // Den Erfolg zeigt die Statuskarte im Arbeitsbereich; bei einem Fehler bleibt der Dialog zum Korrigieren offen.
        offen.value = false;
        return true;
      }
      const { ok: _ok, ...rest } = antwort;
      void _ok;
      fehler.value = rest;
      fehlerLauf = laeufe.hinzufuegen({ ...lauf, fehler: rest });
      return false;
    } finally {
      abmelden();
      schemaKennwort.value = ''; // Das Kennwort bleibt nicht in der Oberfläche.
      laeuft.value = false;
    }
  }

  async function abbrechen(): Promise<void> {
    await bruecke().restoreAbbrechen();
  }

  /** Löscht das Schema, das der fehlgeschlagene Vorgang neu angelegt hat. */
  async function neuesSchemaLoeschen(): Promise<boolean> {
    const name = fehler.value?.schema;
    if (!name || !fehler.value?.neuAngelegt) return false;
    const antwort = await bruecke().restoreNeuesSchemaLoeschen(name);
    if (antwort.ok) {
      fehler.value = { ...fehler.value, schemaUnvollstaendig: false, neuAngelegt: false, fehler: `${fehler.value.fehler} (Das neu angelegte Schema „${name}“ wurde wieder gelöscht.)` };
      if (fehlerLauf !== null) laeufe.setzeRestoreFehler(fehlerLauf, fehler.value);
      loescheFehler.value = null;
      return true;
    }
    loescheFehler.value = antwort.fehler;
    return false;
  }

  return {
    offen,
    dateien,
    dateienGeladen,
    quelle,
    pruefStatus,
    pruefFehler,
    nurUnterName,
    art,
    neuerName,
    ersetzenSchema,
    bestaetigung,
    sicherheitssicherung,
    zielInfo,
    schemaBenutzer,
    schemaKennwort,
    istSqlite,
    voraussetzung,
    laeuft,
    fortschritt,
    ergebnis,
    fehler,
    loescheFehler,
    vorhandeneSchemas,
    neuerNameFehler,
    bestaetigungOk,
    zielName,
    startbar,
    dateienLaden,
    oeffnen,
    oeffnenMit,
    schliessen,
    quelleWaehlen,
    dateiDialog,
    zielInfoLaden,
    starten,
    abbrechen,
    neuesSchemaLoeschen,
  };
});
