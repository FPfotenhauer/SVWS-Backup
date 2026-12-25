import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { SicherungsDatei, SvwsBackupBridge } from '@/types/bridge';

/** Zeitpunkt einer Sicherung: aus den Metadaten, sonst die Änderungszeit der Datei. */
export function zeitpunktVon(datei: SicherungsDatei): number {
  return datei.meta ? Date.parse(datei.meta.zeitpunkt) : datei.geaendert;
}

/** Verwaltung der vorhandenen Sicherungen (ADR 0012): auflisten, filtern, löschen, im Ordner zeigen. */
export const useSicherungenStore = defineStore('sicherungen', () => {
  const offen = ref(false);
  const liste = ref<SicherungsDatei[]>([]);
  const laedt = ref(false);
  /** `true`, sobald der Sicherungsordner einmal gelesen wurde. */
  const geladen = ref(false);
  const fehler = ref<string | null>(null);
  /** Nur Sicherungen dieses Schemas zeigen (`null`: alle). */
  const filterSchema = ref<string | null>(null);

  function bruecke(): SvwsBackupBridge {
    if (!window.svwsBackup) throw new Error('Nur in der Desktop-App verfügbar.');
    return window.svwsBackup;
  }

  /** Schemas, für die es Sicherungen gibt (für den Filter). */
  const schemas = computed(() => [...new Set(liste.value.map((d) => d.schema).filter((s): s is string => s !== null))].sort());
  const gefiltert = computed(() =>
    (filterSchema.value === null ? liste.value : liste.value.filter((d) => d.schema === filterSchema.value)).toSorted(
      (a, b) => zeitpunktVon(b) - zeitpunktVon(a),
    ),
  );
  const gesamtBytes = computed(() => gefiltert.value.reduce((summe, d) => summe + d.bytes, 0));

  async function laden(): Promise<void> {
    laedt.value = true;
    fehler.value = null;
    try {
      liste.value = await bruecke().restoreDateien();
      geladen.value = true;
      if (filterSchema.value !== null && !schemas.value.includes(filterSchema.value)) filterSchema.value = null;
    } catch (e) {
      fehler.value = e instanceof Error ? e.message : String(e);
    } finally {
      laedt.value = false;
    }
  }

  async function oeffnen(schema: string | null = null): Promise<void> {
    filterSchema.value = schema;
    offen.value = true;
    await laden();
  }

  function schliessen(): void {
    offen.value = false;
  }

  /** Löscht eine Sicherung; gibt eine Fehlermeldung zurück oder `null`. */
  async function loeschen(datei: SicherungsDatei): Promise<string | null> {
    const antwort = await bruecke().sicherungLoeschen(datei.pfad);
    if (!antwort.ok) return antwort.fehler;
    liste.value = liste.value.filter((d) => d.pfad !== datei.pfad);
    if (filterSchema.value !== null && !schemas.value.includes(filterSchema.value)) filterSchema.value = null;
    return null;
  }

  async function anzeigen(datei: SicherungsDatei): Promise<void> {
    await bruecke().sicherungAnzeigen(datei.pfad);
  }

  return { offen, liste, laedt, geladen, fehler, filterSchema, schemas, gefiltert, gesamtBytes, laden, oeffnen, schliessen, loeschen, anzeigen };
});
