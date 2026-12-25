import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { RestoreFortschritt, SicherungsDatei, SvwsBackupBridge } from '@/types/bridge';
import { useLaeufeStore } from '@/stores/laeufe';
import { useRestoreStore } from '@/stores/restore';
import { useSicherungStore } from '@/stores/sicherung';
import { useUmgebungStore } from '@/stores/umgebung';
import { istSqliteFormat } from '@/utils/format';
import { leseZeitpunkt, sicherungenVon, waehleStand, zeitpunktFeld } from '@/utils/stand';

export type Modus = 'neueste' | 'zeitpunkt';
export type ZeilenStatus = 'offen' | 'pruefe' | 'ok' | 'fehler' | 'ohne';
export type Ausgang = 'ok' | 'fehler' | 'abgebrochen' | 'nicht-gestartet' | 'uebersprungen';

/** Ein Schema der Mehrfach-Wiederherstellung mit der gewählten Sicherung. */
export interface Zeile {
  schema: string;
  datei: SicherungsDatei | null;
  status: ZeilenStatus;
  /** Grund, warum die Zeile nicht eingespielt wird. */
  fehler: string | null;
  revision: number | null;
  serverRevision: number | null;
  ausgang?: Ausgang;
  meldung?: string;
}

/**
 * Stellt mehrere Schemas zugleich aus ihrem Sicherungsordner wieder her (ADR 0014): je Schema die Sicherung zu einem
 * Stand, die das vorhandene Schema ersetzt. SQLite-Sicherungen brauchen keine Zugangsdaten des Schemas.
 */
export const useMehrfachRestoreStore = defineStore('mehrfachRestore', () => {
  const sicherung = useSicherungStore();
  const umgebung = useUmgebungStore();
  const laeufe = useLaeufeStore();
  const restore = useRestoreStore();

  const offen = ref(false);
  const dateien = ref<SicherungsDatei[]>([]);
  const zeilen = ref<Zeile[]>([]);
  const modus = ref<Modus>('neueste');
  const zeitpunkt = ref('');
  const sicherheitssicherung = ref(true);
  const bestaetigung = ref('');
  const laeuft = ref(false);
  const abgebrochen = ref(false);
  const fortschritt = ref<RestoreFortschritt | null>(null);
  /** Schema, das gerade eingespielt wird. */
  const aktuell = ref<string | null>(null);
  const fertig = ref(false);

  let planNummer = 0;

  function bruecke(): SvwsBackupBridge {
    if (!window.svwsBackup) throw new Error('Nur in der Desktop-App verfügbar.');
    return window.svwsBackup;
  }

  const grenze = computed(() => (modus.value === 'zeitpunkt' ? leseZeitpunkt(zeitpunkt.value) : null));
  const zeitpunktFehler = computed(() => (modus.value === 'zeitpunkt' && grenze.value === null ? 'Bitte Datum und Uhrzeit angeben.' : null));
  /** Zeilen, die eingespielt werden. */
  const geplant = computed(() => zeilen.value.filter((z) => z.status === 'ok'));
  const geprueft = computed(() => zeilen.value.every((z) => z.status !== 'offen' && z.status !== 'pruefe'));
  const bestaetigungOk = computed(() => bestaetigung.value.trim() === String(geplant.value.length));

  /** Was dem Start im Weg steht, sonst `null`. */
  const voraussetzung = computed<string | null>(() => {
    const art = geplant.value.map((z) => z.datei).filter((d): d is SicherungsDatei => d !== null);
    if (art.some((d) => istSqliteFormat(d.format)) && !sicherung.serverUrl) return 'Für SQLite-Sicherungen fehlt die Adresse des SVWS-Servers (Einstellungen).';
    if (art.some((d) => !istSqliteFormat(d.format)) && !umgebung.clientVerfuegbar) return 'Für SQL-Sicherungen wird der Client „mariadb“ gebraucht; er wurde nicht gefunden.';
    if (sicherheitssicherung.value && sicherung.zielordner === null) return 'Für die Sicherheitssicherung fehlt der Sicherungsordner (Einstellungen).';
    return null;
  });

  const startbar = computed(
    () => !laeuft.value && !fertig.value && geprueft.value && geplant.value.length > 0 && bestaetigungOk.value && zeitpunktFehler.value === null && voraussetzung.value === null,
  );

  async function oeffnen(schemas: string[]): Promise<void> {
    zeilen.value = schemas.map((schema) => ({ schema, datei: null, status: 'offen', fehler: null, revision: null, serverRevision: null }));
    modus.value = 'neueste';
    zeitpunkt.value = zeitpunktFeld(new Date());
    sicherheitssicherung.value = true;
    bestaetigung.value = '';
    abgebrochen.value = false;
    fortschritt.value = null;
    aktuell.value = null;
    fertig.value = false;
    offen.value = true;
    dateien.value = await bruecke().restoreDateien();
    await planen();
  }

  /** Wählt je Schema die Sicherung zum Stand und prüft sie. */
  async function planen(): Promise<void> {
    const nummer = ++planNummer;
    bestaetigung.value = '';
    for (const z of zeilen.value) {
      z.datei = zeitpunktFehler.value === null ? waehleStand(dateien.value, z.schema, grenze.value) : null;
      z.status = z.datei === null ? 'ohne' : 'offen';
      z.fehler = z.datei === null ? (zeitpunktFehler.value ?? (modus.value === 'neueste' ? 'Keine Sicherung vorhanden.' : 'Keine Sicherung bis zu diesem Zeitpunkt.')) : null;
      z.revision = z.datei?.meta?.revision ?? null;
      z.serverRevision = null;
    }
    for (const z of zeilen.value) {
      if (nummer !== planNummer) return; // inzwischen neu geplant
      if (z.datei !== null) await pruefen(z, nummer);
    }
  }

  /** Prüft die Sicherung einer Zeile; ändert nichts am Schema. */
  async function pruefen(z: Zeile, nummer = planNummer): Promise<void> {
    const datei = z.datei;
    if (datei === null) return;
    z.status = 'pruefe';
    z.fehler = null;
    const antwort = await bruecke().restorePruefen(datei.pfad);
    if (nummer !== planNummer || z.datei?.pfad !== datei.pfad) return;
    if (!antwort.ok) {
      z.status = 'fehler';
      z.fehler = antwort.fehler;
      return;
    }
    z.revision = antwort.daten.revision ?? datei.meta?.revision ?? null;
    z.serverRevision = antwort.daten.serverRevision ?? null;
    const quellname = antwort.daten.qualifiziertFuer ?? null;
    if (quellname !== null && quellname !== z.schema) {
      z.status = 'fehler';
      z.fehler = `Die Sicherung nennt das Schema „${quellname}“ ausdrücklich und kann nur dort eingespielt werden.`;
    } else if (istSqliteFormat(datei.format) && z.revision !== null && z.serverRevision !== null && z.revision > z.serverRevision) {
      z.status = 'fehler';
      z.fehler = `Die Sicherung hat Revision ${z.revision}, der SVWS-Server kennt nur ${z.serverRevision}. Bitte zuerst den Server aktualisieren.`;
    } else {
      z.status = 'ok';
    }
  }

  /** Eine andere Sicherung für ein Schema wählen. */
  async function waehle(schema: string, datei: SicherungsDatei): Promise<void> {
    const z = zeilen.value.find((e) => e.schema === schema);
    if (!z || laeuft.value) return;
    z.datei = datei;
    bestaetigung.value = '';
    await pruefen(z);
  }

  function angebote(schema: string): SicherungsDatei[] {
    return sicherungenVon(dateien.value, schema);
  }

  async function starten(): Promise<void> {
    if (!startbar.value) return;
    laeuft.value = true;
    restore.laeuft = true; // sperrt Abmelden, Sichern und Einstellungen wie ein einzelnes Wiederherstellen
    abgebrochen.value = false;
    const abmelden = bruecke().beiRestoreFortschritt((f) => (fortschritt.value = f));
    const liste = geplant.value.slice();
    for (const z of zeilen.value) if (!liste.includes(z)) z.ausgang = 'uebersprungen';
    try {
      for (const z of liste) {
        const datei = z.datei!;
        if (abgebrochen.value) {
          z.ausgang = 'nicht-gestartet';
          continue;
        }
        aktuell.value = z.schema;
        fortschritt.value = null;
        const lauf = { art: 'restore' as const, schema: z.schema, quelle: datei.name };
        const antwort = await bruecke().restoreStarten({
          quelle: datei.pfad,
          art: 'ersetzen',
          schema: z.schema,
          bestaetigung: z.schema,
          sicherheitssicherung: sicherheitssicherung.value,
        });
        if (antwort.ok) {
          z.ausgang = 'ok';
          const laufId = laeufe.hinzufuegen({ ...lauf, daten: antwort.daten });
          void restore.revisionPruefen(laufId, z.schema, false);
        } else {
          const { ok: _ok, ...rest } = antwort;
          void _ok;
          z.ausgang = rest.abgebrochen ? 'abgebrochen' : 'fehler';
          z.meldung = rest.fehler;
          laeufe.hinzufuegen({ ...lauf, fehler: rest });
          if (rest.abgebrochen) abgebrochen.value = true;
        }
      }
    } finally {
      abmelden();
      aktuell.value = null;
      laeuft.value = false;
      restore.laeuft = false;
      fertig.value = true;
    }
    // Ein ganz gelungener Lauf zeigt sein Ergebnis in der Statuskarte; sonst bleibt die Liste zum Nachlesen offen.
    if (liste.every((z) => z.ausgang === 'ok')) offen.value = false;
  }

  async function abbrechen(): Promise<void> {
    abgebrochen.value = true;
    await bruecke().restoreAbbrechen();
  }

  function schliessen(): void {
    if (laeuft.value) return;
    offen.value = false;
  }

  return {
    offen,
    zeilen,
    modus,
    zeitpunkt,
    sicherheitssicherung,
    bestaetigung,
    laeuft,
    abgebrochen,
    fortschritt,
    aktuell,
    fertig,
    grenze,
    zeitpunktFehler,
    geplant,
    geprueft,
    bestaetigungOk,
    voraussetzung,
    startbar,
    oeffnen,
    planen,
    waehle,
    angebote,
    starten,
    abbrechen,
    schliessen,
  };
});
