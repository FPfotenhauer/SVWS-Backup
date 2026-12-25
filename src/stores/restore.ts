import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type {
  Ergebnis,
  RestoreErgebnis,
  RestoreFehlerDetails,
  RestoreFortschritt,
  RevisionsStand,
  SicherungsDatei,
  SvwsBackupBridge,
  ZielInfo,
} from '@/types/bridge';
import { istAnhebbar, istEinrichtbar, useLaeufeStore, type RestoreLauf } from '@/stores/laeufe';
import { useSicherungStore } from '@/stores/sicherung';
import { useUmgebungStore } from '@/stores/umgebung';
import { istSqliteFormat } from '@/utils/format';
import type { GeloeschtesSchema } from '@/utils/schemaUebersicht';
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

  /** Revision der gewählten Sicherung und des SVWS-Servers; `null`, wenn unbekannt. */
  const quellRevision = ref<number | null>(null);
  const serverRevision = ref<number | null>(null);
  /** Nur Sicherungen dieses gelöschten Schemas anbieten (`null`: alle). */
  const geloeschtes = ref<string | null>(null);
  /** Angeboten werden nur die Sicherungen dieses Schemas (genau ein Schema gewählt); `null`: alle. */
  const filterSchema = ref<string | null>(null);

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

  /** Offene Rückfrage nach dem Wiederherstellen, ob das Schema angehoben werden soll. */
  const anhebenFrage = ref<{ laufId: number; schema: string; von: number; auf: number } | null>(null);
  const hebtAn = ref(false);
  const anhebenFehler = ref<string | null>(null);
  /** Danach zu stellende Rückfrage zum Einrichten (Kennung des Vorgangs); nur im Ablauf direkt nach dem Wiederherstellen. */
  let danachEinrichten: number | null = null;

  /** Offene Rückfrage, ob das Schema am SVWS-Server eingerichtet werden soll. */
  const einrichtenFrage = ref<{ laufId: number; schema: string } | null>(null);
  const einrichtenBenutzer = ref('');
  const einrichtenKennwort = ref('');
  const richtetEin = ref(false);
  const einrichtenFehler = ref<string | null>(null);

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
  /** Die Sicherung stammt von einem neueren SVWS-Server. */
  const zuNeu = computed(() => quellRevision.value !== null && serverRevision.value !== null && quellRevision.value > serverRevision.value);
  const angeboteneDateien = computed(() => {
    const schema = geloeschtes.value ?? filterSchema.value;
    return schema === null ? dateien.value : dateien.value.filter((d) => d.schema === schema);
  });
  /** Was dem Start im Weg steht (Hinweis für die Oberfläche), sonst `null`. */
  const voraussetzung = computed<string | null>(() => {
    if (quelle.value === null) return null;
    if (nurUnterName.value !== null && nurUnterName.value !== zielName.value) {
      return `Diese Sicherung nennt das Schema „${nurUnterName.value}“ ausdrücklich (Trigger oder Routinen) und kann nur unter diesem Namen eingespielt werden – sonst würde „${nurUnterName.value}“ verändert. Bitte als Namen „${nurUnterName.value}“ verwenden bzw. dieses Schema ersetzen.`;
    }
    if (istSqlite.value) {
      if (zuNeu.value) {
        return `Die Sicherung hat Revision ${quellRevision.value}, der SVWS-Server kennt nur Revision ${serverRevision.value}. Er kann sie nicht vollständig einspielen; bitte zuerst den SVWS-Server aktualisieren.`;
      }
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
  async function oeffnen(schemas: string[], ausgewaehlt: string[], filter: string | null = ausgewaehlt.length === 1 ? ausgewaehlt[0] : null): Promise<void> {
    vorhandeneSchemas.value = schemas;
    filterSchema.value = filter;
    art.value = 'neu';
    ersetzenSchema.value = ausgewaehlt.length === 1 ? ausgewaehlt[0] : null;
    quelle.value = null;
    pruefStatus.value = 'offen';
    pruefFehler.value = null;
    nurUnterName.value = null;
    quellRevision.value = null;
    serverRevision.value = null;
    geloeschtes.value = null;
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
    await oeffnen(schemas, datei.schema && schemas.includes(datei.schema) ? [datei.schema] : [], datei.schema);
    await quelleWaehlen(datei);
  }

  /** Öffnet den Dialog für ein gelöschtes Schema: neueste Sicherung, neu anlegen unter dem ursprünglichen Namen. */
  async function oeffnenGeloeschtes(schemas: string[], schema: GeloeschtesSchema): Promise<void> {
    await oeffnen(schemas, []);
    geloeschtes.value = schema.name;
    neuerName.value = schema.name;
    await quelleWaehlen(schema.letzte);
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
    quellRevision.value = datei.meta?.revision ?? null;
    serverRevision.value = null;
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
      // Die Revision in der Datei geht vor; die Metadaten können von einer früheren Abfrage stammen.
      quellRevision.value = antwort.daten.revision ?? datei.meta?.revision ?? null;
      serverRevision.value = antwort.daten.serverRevision ?? null;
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
        const laufId = laeufe.hinzufuegen({ ...lauf, daten: antwort.daten });
        // Den Erfolg zeigt die Statuskarte im Arbeitsbereich; bei einem Fehler bleibt der Dialog zum Korrigieren offen.
        offen.value = false;
        void revisionPruefen(laufId, antwort.daten.schema);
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

  /** Vergleicht das wiederhergestellte Schema mit dem SVWS-Server und fragt bei älterer Revision, ob es angehoben werden soll. */
  async function revisionPruefen(laufId: number, schema: string, fragen = true): Promise<void> {
    let antwort: Ergebnis<RevisionsStand>;
    try {
      antwort = await bruecke().restoreRevision(schema);
    } catch {
      return; // Das Einspielen ist gelungen; die Revision steht dann als „nicht bekannt“ in den Einzelheiten.
    }
    if (!antwort.ok) return;
    laeufe.ergaenzeRestore(laufId, { stand: antwort.daten });
    const lauf = laeufe.liste.find((l) => l.id === laufId);
    if (lauf?.art !== 'restore' || !fragen) return; // abgemeldet, oder bei mehreren Schemas später aus den Einzelheiten
    if (istAnhebbar(lauf)) {
      anhebenFragen(lauf);
      danachEinrichten = laufId;
    } else einrichtenFragen(lauf);
  }

  /** Stellt die Rückfrage (auch später aus den Einzelheiten der Statusmeldung). */
  function anhebenFragen(lauf: RestoreLauf): void {
    if (hebtAn.value || !istAnhebbar(lauf)) return;
    anhebenFehler.value = null;
    anhebenFrage.value = { laufId: lauf.id, schema: lauf.schema, von: lauf.stand!.revision!, auf: lauf.stand!.serverRevision! };
  }

  function anhebenSchliessen(): void {
    if (hebtAn.value) return;
    const gescheitert = anhebenFehler.value !== null;
    anhebenFrage.value = null;
    // Ein womöglich halb angehobenes Schema wird nicht noch zum Einrichten angeboten.
    if (gescheitert) danachEinrichten = null;
    weiterMitEinrichten();
  }

  function weiterMitEinrichten(): void {
    const lauf = laeufe.liste.find((l) => l.id === danachEinrichten);
    danachEinrichten = null;
    if (lauf?.art === 'restore') einrichtenFragen(lauf);
  }

  /** Stellt die Rückfrage zum Einrichten am SVWS-Server (auch später aus den Einzelheiten der Statusmeldung). */
  function einrichtenFragen(lauf: RestoreLauf): void {
    if (richtetEin.value || !istEinrichtbar(lauf)) return;
    einrichtenFehler.value = lauf.einrichtenFehler ?? null;
    einrichtenKennwort.value = '';
    einrichtenFrage.value = { laufId: lauf.id, schema: lauf.schema };
  }

  function einrichtenSchliessen(): void {
    if (richtetEin.value) return;
    einrichtenKennwort.value = '';
    einrichtenFrage.value = null;
  }

  async function einrichten(): Promise<boolean> {
    const frage = einrichtenFrage.value;
    if (frage === null || richtetEin.value) return false;
    richtetEin.value = true;
    einrichtenFehler.value = null;
    try {
      const antwort = await bruecke().restoreEinrichten({ schema: frage.schema, benutzer: einrichtenBenutzer.value.trim(), kennwort: einrichtenKennwort.value });
      if (!antwort.ok) {
        einrichtenFehler.value = antwort.fehler;
        return false;
      }
      const lauf = laeufe.liste.find((l) => l.id === frage.laufId);
      if (lauf?.art === 'restore' && lauf.stand) laeufe.ergaenzeRestore(frage.laufId, { stand: { ...lauf.stand, eingerichtet: true }, einrichtenFehler: undefined });
      einrichtenFrage.value = null;
      return true;
    } finally {
      einrichtenKennwort.value = ''; // Das Kennwort bleibt nicht in der Oberfläche.
      richtetEin.value = false;
    }
  }

  /** Verwirft offene Rückfragen (beim Abmelden). */
  function rueckfragenVerwerfen(): void {
    danachEinrichten = null;
    anhebenSchliessen();
    einrichtenSchliessen();
  }

  async function anheben(): Promise<boolean> {
    const frage = anhebenFrage.value;
    if (frage === null || hebtAn.value) return false;
    hebtAn.value = true;
    anhebenFehler.value = null;
    try {
      const antwort = await bruecke().restoreAnheben(frage.schema);
      if (antwort.ok) {
        laeufe.ergaenzeRestore(frage.laufId, { angehoben: antwort.daten, anhebenFehler: undefined });
        anhebenFrage.value = null;
        weiterMitEinrichten();
        return true;
      }
      anhebenFehler.value = antwort.fehler;
      laeufe.ergaenzeRestore(frage.laufId, { anhebenFehler: antwort.fehler });
      return false;
    } finally {
      hebtAn.value = false;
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
      if (fehlerLauf !== null) laeufe.ergaenzeRestore(fehlerLauf, { fehler: fehler.value });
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
    quellRevision,
    serverRevision,
    zuNeu,
    geloeschtes,
    filterSchema,
    angeboteneDateien,
    anhebenFrage,
    hebtAn,
    anhebenFehler,
    anhebenFragen,
    revisionPruefen,
    anhebenSchliessen,
    anheben,
    einrichtenFrage,
    einrichtenBenutzer,
    einrichtenKennwort,
    richtetEin,
    einrichtenFehler,
    einrichtenFragen,
    einrichtenSchliessen,
    einrichten,
    rueckfragenVerwerfen,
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
    oeffnenGeloeschtes,
    schliessen,
    quelleWaehlen,
    dateiDialog,
    zielInfoLaden,
    starten,
    abbrechen,
    neuesSchemaLoeschen,
  };
});
