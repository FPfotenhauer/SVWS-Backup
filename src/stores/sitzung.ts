import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { Anmeldedaten, SchemaEintrag, SvwsBackupBridge, Verbindungsinfo } from '@/types/bridge';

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

  const angemeldet = computed(() => verbindung.value !== null);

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

  async function schemataLaden(): Promise<void> {
    const antwort = await bruecke().schemata();
    if (antwort.ok) {
      schemata.value = antwort.daten;
      fehler.value = null;
    } else {
      schemata.value = [];
      fehler.value = antwort.fehler;
    }
  }

  async function abmelden(): Promise<void> {
    await bruecke().abmelden();
    verbindung.value = null;
    schemata.value = [];
    fehler.value = null;
  }

  return { verbindung, schemata, fehler, beschaeftigt, angemeldet, anmelden, schemataLaden, abmelden };
});
