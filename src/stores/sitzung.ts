import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { Anmeldedaten, SchemaEintrag, SvwsBackupBridge, SvwsSchemaInfo, Verbindungsinfo } from '@/types/bridge';

/** Stand der Abfrage der SVWS-Schemas beim SVWS-Server (ADR 0006). */
export type SvwsStatus = 'offen' | 'laedt' | 'ok' | 'fehler' | 'ohneAdresse';

const SPEICHER_SCHLUESSEL = 'svws-backup.verbindung';

/** Was gemerkt wird: nie das Kennwort (ADR 0004). */
export type GemerkteVerbindung = Pick<Anmeldedaten, 'host' | 'port' | 'benutzer'>;

export const STANDARD_VERBINDUNG: GemerkteVerbindung = { host: 'localhost', port: 3306, benutzer: '' };

export function ladeGemerkteVerbindung(speicher: Pick<Storage, 'getItem'> = localStorage): GemerkteVerbindung {
  try {
    const roh = JSON.parse(speicher.getItem(SPEICHER_SCHLUESSEL) ?? 'null') as Partial<GemerkteVerbindung> | null;
    if (roh === null || typeof roh !== 'object') return { ...STANDARD_VERBINDUNG };
    return {
      host: typeof roh.host === 'string' && roh.host !== '' ? roh.host : STANDARD_VERBINDUNG.host,
      port: Number.isInteger(roh.port) ? (roh.port as number) : STANDARD_VERBINDUNG.port,
      benutzer: typeof roh.benutzer === 'string' ? roh.benutzer : '',
    };
  } catch {
    return { ...STANDARD_VERBINDUNG };
  }
}

export function speichereVerbindung(daten: Anmeldedaten, speicher: Pick<Storage, 'setItem'> = localStorage): void {
  const gemerkt: GemerkteVerbindung = { host: daten.host, port: daten.port, benutzer: daten.benutzer };
  speicher.setItem(SPEICHER_SCHLUESSEL, JSON.stringify(gemerkt));
}

/** Anmeldung und Schemaliste. Das Kennwort wird nach dem Absenden nicht im Store gehalten. */
export const useSitzungStore = defineStore('sitzung', () => {
  const verbindung = ref<Verbindungsinfo | null>(null);
  const schemata = ref<SchemaEintrag[]>([]);
  const fehler = ref<string | null>(null);
  const beschaeftigt = ref(false);
  /** SVWS-Schemas laut SVWS-Server, nach kleingeschriebenem Namen (der Server kann die Schreibweise anpassen). */
  const svwsInfos = ref<Record<string, SvwsSchemaInfo>>({});
  const svwsStatus = ref<SvwsStatus>('offen');
  const svwsFehler = ref<string | null>(null);
  /** Nur SVWS-Schemas anzeigen (Voreinstellung); wirkt nur, wenn die SVWS-Schemas bekannt sind. */
  const nurSvws = ref(true);

  const angemeldet = computed(() => verbindung.value !== null);

  function svwsInfo(name: string): SvwsSchemaInfo | null {
    return svwsInfos.value[name.toLowerCase()] ?? null;
  }
  /** Die Liste ist nur dann ein Filter, wenn der Server sie geliefert hat. */
  const filterAktiv = computed(() => nurSvws.value && svwsStatus.value === 'ok');
  const sichtbareSchemata = computed(() => (filterAktiv.value ? schemata.value.filter((s) => svwsInfo(s.name) !== null) : schemata.value));

  function bruecke(): SvwsBackupBridge {
    if (!window.svwsBackup) throw new Error('Nur in der Desktop-App verfügbar.');
    return window.svwsBackup;
  }

  async function anmelden(eingabe: Anmeldedaten): Promise<boolean> {
    beschaeftigt.value = true;
    fehler.value = null;
    try {
      const antwort = await bruecke().verbinden(eingabe);
      if (!antwort.ok) {
        fehler.value = antwort.fehler;
        return false;
      }
      speichereVerbindung(eingabe);
      verbindung.value = antwort.daten;
      await schemataLaden();
      return true;
    } finally {
      beschaeftigt.value = false;
    }
  }

  /** Fragt beim SVWS-Server die SVWS-Schemas samt Revision ab; Fehler sind nicht schlimm (dann werden alle gezeigt). */
  async function svwsSchemataLaden(): Promise<void> {
    svwsStatus.value = 'laedt';
    svwsFehler.value = null;
    try {
      const antwort = await bruecke().svwsSchemata();
      if (antwort.ok) {
        svwsInfos.value = Object.fromEntries(antwort.daten.map((e) => [e.name.toLowerCase(), e]));
        svwsStatus.value = 'ok';
      } else {
        svwsInfos.value = {};
        svwsStatus.value = antwort.keineAdresse ? 'ohneAdresse' : 'fehler';
        svwsFehler.value = antwort.fehler;
      }
    } catch (e) {
      svwsInfos.value = {};
      svwsStatus.value = 'fehler';
      svwsFehler.value = e instanceof Error ? e.message : String(e);
    }
  }

  async function schemataLaden(): Promise<void> {
    // Die Abfrage beim SVWS-Server kann dauern; die Liste erscheint sofort und wird danach gefiltert.
    void svwsSchemataLaden();
    await schemataEinlesen();
  }

  async function schemataEinlesen(): Promise<void> {
    const start = performance.now();
    const antwort = await bruecke().schemata();
    console.info(`[Zeit] Schemaliste im Fenster: ${Math.round(performance.now() - start)} ms`);
    if (antwort.ok) {
      schemata.value = antwort.daten.map((s) => ({ ...s, bytes: null, geaendert: null }));
      fehler.value = null;
      void groessenLaden();
    } else {
      schemata.value = [];
      fehler.value = antwort.fehler;
    }
  }

  /** Ergänzt Größe und letzte Änderung, sobald die (langsame) Abfrage fertig ist; Fehler lassen die Größe offen. */
  async function groessenLaden(): Promise<void> {
    const start = performance.now();
    try {
      const antwort = await bruecke().schemaGroessen();
      console.info(`[Zeit] Schemagrößen im Fenster: ${Math.round(performance.now() - start)} ms`);
      if (!antwort.ok) return;
      const je = new Map(antwort.daten.map((g) => [g.name, g]));
      schemata.value = schemata.value.map((s) => {
        const g = je.get(s.name);
        // Ein Schema ohne Tabellen fehlt in der Antwort: Größe 0.
        return { ...s, bytes: g?.bytes ?? 0, geaendert: g?.geaendert ?? null };
      });
    } catch {
      // Die Größe ist nur eine Zugabe.
    }
  }

  async function abmelden(): Promise<void> {
    await bruecke().abmelden();
    verbindung.value = null;
    schemata.value = [];
    fehler.value = null;
    svwsInfos.value = {};
    svwsStatus.value = 'offen';
    svwsFehler.value = null;
  }

  return {
    verbindung,
    schemata,
    fehler,
    beschaeftigt,
    angemeldet,
    svwsInfos,
    svwsStatus,
    svwsFehler,
    nurSvws,
    filterAktiv,
    sichtbareSchemata,
    svwsInfo,
    anmelden,
    schemataLaden,
    svwsSchemataLaden,
    abmelden,
  };
});
