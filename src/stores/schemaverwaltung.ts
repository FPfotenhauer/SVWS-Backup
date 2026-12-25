import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { useLaeufeStore } from '@/stores/laeufe';
import { useRestoreStore, type PruefStatus, type RestoreFehler } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useSitzungStore } from '@/stores/sitzung';
import { useUmgebungStore } from '@/stores/umgebung';
import type { AnlegeWeg, DateiPruefung, RestoreFortschritt, SchemaFortschritt, SicherungsDatei, SvwsBackupBridge } from '@/types/bridge';
import { istSqliteFormat } from '@/utils/format';
import { pruefeNeuenSchemanamen } from '@/utils/schema';

/** Schemas neu anlegen und löschen (ADR 0013). */
export const useSchemaverwaltungStore = defineStore('schemaverwaltung', () => {
  const laeufe = useLaeufeStore();
  const restore = useRestoreStore();
  const sicherung = useSicherungStore();
  const sitzung = useSitzungStore();
  const umgebung = useUmgebungStore();

  const offen = ref<'anlegen' | 'loeschen' | null>(null);
  const laeuft = ref(false);
  const fehler = ref<string | null>(null);

  // Anlegen
  const name = ref('');
  const benutzer = ref('');
  const kennwort = ref('');
  const nameFehler = computed(() =>
    pruefeNeuenSchemanamen(
      name.value.trim(),
      sitzung.schemata.map((s) => s.name),
    ),
  );
  const weg = ref<AnlegeWeg>('schulnummer');
  const schulnummer = ref('');
  const schulnummerFehler = computed(() => (/^\d{6}$/.test(schulnummer.value.trim()) ? null : 'Die Schulnummer besteht aus sechs Ziffern.'));
  const datei = ref<SicherungsDatei | null>(null);
  const dateiStatus = ref<PruefStatus>('offen');
  const dateiFehler = ref<string | null>(null);
  const pruefung = ref<DateiPruefung | null>(null);
  const anlegeFortschritt = ref<RestoreFortschritt | null>(null);
  /** Rest eines gescheiterten Einspielens, den der Anwender hier wieder löschen kann. */
  const unvollstaendig = ref<string | null>(null);

  /** Was außer den Eingaben dem Anlegen im Weg steht. */
  const anlegeHindernis = computed<string | null>(() => {
    if (weg.value === 'schulnummer') return null;
    if (weg.value === 'dump' && !umgebung.clientVerfuegbar) return 'Für MariaDB-Dumps wird der Client „mariadb“ gebraucht; er wurde nicht gefunden.';
    const p = pruefung.value;
    if (p?.qualifiziertFuer && p.qualifiziertFuer !== name.value.trim()) {
      return `Dieser Dump nennt das Schema „${p.qualifiziertFuer}“ ausdrücklich und lässt sich nur unter diesem Namen einspielen.`;
    }
    const { revision = null, serverRevision = null } = p ?? {};
    if (weg.value === 'sqlite' && revision !== null && serverRevision !== null && revision > serverRevision) {
      return `Die Sicherung hat Revision ${revision}, der SVWS-Server kennt nur Revision ${serverRevision}. Bitte zuerst den SVWS-Server aktualisieren.`;
    }
    return null;
  });
  const anlegbar = computed(
    () =>
      !laeuft.value &&
      nameFehler.value === null &&
      benutzer.value.trim() !== '' &&
      kennwort.value !== '' &&
      anlegeHindernis.value === null &&
      (weg.value === 'schulnummer' ? schulnummerFehler.value === null : dateiStatus.value === 'ok'),
  );

  // Löschen
  const zuLoeschen = ref<string | null>(null);
  const bestaetigung = ref('');
  const vorherSichern = ref(true);
  const fortschritt = ref<SchemaFortschritt | null>(null);
  /** Was für die Sicherung vor dem Löschen fehlt. */
  const sicherungFehlt = computed(() => {
    if (!vorherSichern.value) return null;
    if (sicherung.zielordner === null) return 'Für die Sicherung ist noch kein Sicherungsordner gewählt.';
    return umgebung.dumpVerfuegbar ? null : 'Für die Sicherung fehlt das Programm mariadb-dump.';
  });
  const loeschbar = computed(
    () => !laeuft.value && zuLoeschen.value !== null && bestaetigung.value === zuLoeschen.value && sicherungFehlt.value === null,
  );

  function bruecke(): SvwsBackupBridge {
    if (!window.svwsBackup) throw new Error('Nur in der Desktop-App verfügbar.');
    return window.svwsBackup;
  }

  function dateiVerwerfen(): void {
    datei.value = null;
    dateiStatus.value = 'offen';
    dateiFehler.value = null;
    pruefung.value = null;
  }

  function anlegenOeffnen(): void {
    weg.value = 'schulnummer';
    name.value = '';
    kennwort.value = '';
    schulnummer.value = '';
    dateiVerwerfen();
    fehler.value = null;
    unvollstaendig.value = null;
    offen.value = 'anlegen';
  }

  function wegWaehlen(neu: AnlegeWeg): void {
    if (laeuft.value || neu === weg.value) return;
    weg.value = neu;
    fehler.value = null;
    dateiVerwerfen();
  }

  async function dateiWaehlen(): Promise<void> {
    const gewaehlt = await bruecke().schemaDateiWaehlen(weg.value);
    if (gewaehlt === null) return;
    dateiVerwerfen();
    fehler.value = null;
    datei.value = gewaehlt;
    if (istSqliteFormat(gewaehlt.format) !== (weg.value === 'sqlite') && gewaehlt.format !== 'zip') {
      dateiStatus.value = 'fehler';
      dateiFehler.value = weg.value === 'sqlite' ? 'Das ist ein MariaDB-Dump. Bitte oben „MariaDB-Dump einlesen“ wählen.' : 'Das ist ein SQLite-Backup. Bitte oben „SQLite-Backup einlesen“ wählen.';
      return;
    }
    dateiStatus.value = 'laeuft';
    const antwort = await bruecke().restorePruefen(gewaehlt.pfad);
    if (datei.value?.pfad !== gewaehlt.pfad) return; // inzwischen anders gewählt
    if (!antwort.ok) {
      dateiStatus.value = 'fehler';
      dateiFehler.value = antwort.fehler;
      return;
    }
    if (weg.value === 'dump' && istSqliteFormat(gewaehlt.format)) {
      dateiStatus.value = 'fehler';
      dateiFehler.value = 'Das ZIP-Archiv enthält ein SQLite-Backup. Bitte oben „SQLite-Backup einlesen“ wählen.';
      return;
    }
    pruefung.value = antwort.daten;
    dateiStatus.value = 'ok';
    if (name.value.trim() === '') name.value = antwort.daten.qualifiziertFuer ?? gewaehlt.schema ?? antwort.daten.quellschema ?? '';
  }

  function loeschenOeffnen(schema: string): void {
    zuLoeschen.value = schema;
    bestaetigung.value = '';
    vorherSichern.value = true;
    fehler.value = null;
    offen.value = 'loeschen';
  }

  function schliessen(): void {
    if (laeuft.value) return;
    kennwort.value = '';
    offen.value = null;
  }

  async function anlegen(): Promise<boolean> {
    if (!anlegbar.value) return false;
    laeuft.value = true;
    fehler.value = null;
    unvollstaendig.value = null;
    anlegeFortschritt.value = null;
    const quelle = weg.value === 'schulnummer' ? null : datei.value;
    const abmelden = bruecke().beiRestoreFortschritt((f) => (anlegeFortschritt.value = f));
    try {
      const antwort = await bruecke().schemaAnlegen({
        weg: weg.value,
        schema: name.value.trim(),
        benutzer: benutzer.value.trim(),
        kennwort: kennwort.value,
        ...(quelle ? { quelle: quelle.pfad } : { schulnummer: schulnummer.value.trim() }),
      });
      if (antwort.ok) {
        offen.value = null;
        const d = antwort.daten;
        if (d.weg === 'schulnummer') {
          const { weg: _weg, ...rest } = d;
          void _weg;
          laeufe.hinzufuegen({ art: 'schema', vorgang: 'anlegen', benutzer: benutzer.value.trim(), ...rest });
        } else {
          // Ab hier wie beim Wiederherstellen: Revision vergleichen, ggf. nach Anheben und Einrichten fragen.
          const id = laeufe.hinzufuegen({
            art: 'restore',
            schema: d.ergebnis.schema,
            quelle: quelle?.name ?? '',
            daten: d.ergebnis,
            ...(d.einrichtenFehler ? { einrichtenFehler: d.einrichtenFehler } : {}),
          });
          restore.einrichtenBenutzer = benutzer.value.trim();
          void restore.revisionPruefen(id, d.ergebnis.schema);
        }
      } else {
        const details: RestoreFehler = antwort;
        fehler.value = antwort.fehler;
        if (details.schemaUnvollstaendig && details.neuAngelegt) unvollstaendig.value = details.schema ?? null;
      }
      // Auch nach einem Fehler: Das Schema kann unvollständig angelegt sein.
      await sitzung.schemataLaden();
      return antwort.ok;
    } finally {
      abmelden();
      kennwort.value = ''; // Das Kennwort bleibt nicht in der Oberfläche.
      laeuft.value = false;
    }
  }

  /** Löscht den Rest eines gescheiterten Einspielens (nur, was dieser Vorgang selbst angelegt hat). */
  async function restLoeschen(): Promise<void> {
    if (unvollstaendig.value === null || laeuft.value) return;
    const antwort = await bruecke().restoreNeuesSchemaLoeschen(unvollstaendig.value);
    fehler.value = antwort.ok ? null : antwort.fehler;
    if (antwort.ok) unvollstaendig.value = null;
    await sitzung.schemataLaden();
  }

  async function loeschen(): Promise<boolean> {
    const schema = zuLoeschen.value;
    if (!loeschbar.value || schema === null) return false;
    laeuft.value = true;
    fehler.value = null;
    fortschritt.value = null;
    const abmelden = bruecke().beiSchemaFortschritt((f) => (fortschritt.value = f));
    try {
      const antwort = await bruecke().schemaLoeschen({ schema, bestaetigung: bestaetigung.value, sicherung: vorherSichern.value });
      if (antwort.ok) {
        // Ein gelöschtes Schema lässt sich nicht mehr anheben oder einrichten.
        for (const l of laeufe.liste) if (l.art === 'restore' && l.schema === schema) laeufe.ergaenzeRestore(l.id, { stand: undefined });
        laeufe.hinzufuegen({ art: 'schema', vorgang: 'loeschen', ...antwort.daten });
        offen.value = null;
      } else {
        fehler.value = antwort.sicherung ? `${antwort.fehler} Die Sicherung liegt unter ${antwort.sicherung}.` : antwort.fehler;
      }
      await sitzung.schemataLaden();
      return antwort.ok;
    } finally {
      abmelden();
      laeuft.value = false;
    }
  }

  async function abbrechen(): Promise<void> {
    await bruecke().schemaAbbrechen();
  }

  return {
    offen, laeuft, fehler,
    weg, name, benutzer, kennwort, schulnummer, schulnummerFehler, nameFehler, anlegeHindernis, anlegbar,
    datei, dateiStatus, dateiFehler, pruefung, anlegeFortschritt, unvollstaendig, wegWaehlen, dateiWaehlen, restLoeschen,
    zuLoeschen, bestaetigung, vorherSichern, fortschritt, sicherungFehlt, loeschbar,
    anlegenOeffnen, loeschenOeffnen, schliessen, anlegen, loeschen, abbrechen,
  };
});
