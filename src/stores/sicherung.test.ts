import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useLaeufeStore } from './laeufe';
import { useSicherungStore } from './sicherung';
import type { Ergebnis, DumpErgebnis, SvwsBackupBridge } from '@/types/bridge';

const ERGEBNIS = (schema: string): DumpErgebnis => ({
  datei: `/ziel/${schema}.sql.gz`,
  bytes: 100,
  bytesUnkomprimiert: 1000,
  sha256: 'abc',
  komprimiert: true,
  dauerMs: 5,
});

function bruecke(antwort: (schema: string) => Promise<Ergebnis<DumpErgebnis>>) {
  const aufrufe: string[] = [];
  const b = {
    einstellungen: vi.fn().mockResolvedValue({ zielordner: '/ziel', voreinstellung: false }),
    zielordnerWaehlen: vi.fn().mockResolvedValue({ zielordner: '/neu', voreinstellung: false }),
    dumpStarten: vi.fn(async ({ schema }: { schema: string }) => {
      aufrufe.push(schema);
      return antwort(schema);
    }),
    dumpAbbrechen: vi.fn().mockResolvedValue(undefined),
    beiDumpFortschritt: vi.fn(() => () => undefined),
  };
  (globalThis as unknown as { window: { svwsBackup: unknown } }).window = { svwsBackup: b as unknown as SvwsBackupBridge };
  return { b, aufrufe };
}

describe('SQLite-Sicherung über die API', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('ruft sqliteStarten statt dumpStarten auf und protokolliert das Format', async () => {
    const { b } = bruecke(async (s) => ({ ok: true, daten: ERGEBNIS(s) }));
    const sqlite = vi.fn(async ({ schema }: { schema: string }) => ({
      ok: true as const,
      daten: { datei: `/ziel/${schema}.sqlite`, bytes: 5, sha256: 'x', dauerMs: 1 },
    }));
    Object.assign(b, { sqliteStarten: sqlite, sqliteAbbrechen: vi.fn().mockResolvedValue(undefined), beiSqliteFortschritt: vi.fn(() => () => undefined) });
    const store = useSicherungStore();
    await store.sichern(['a', 'b'], 'SQLite');
    expect(sqlite).toHaveBeenCalledTimes(2);
    expect(b.dumpStarten).not.toHaveBeenCalled();
    expect(useLaeufeStore().liste).toMatchObject([{ art: 'sicherung', format: 'SQLite', ergebnisse: [{ schema: 'a' }, { schema: 'b' }] }]);
    await store.abbrechen();
    expect((b as unknown as { sqliteAbbrechen: ReturnType<typeof vi.fn> }).sqliteAbbrechen).toHaveBeenCalled();
  });

  it('speichert die Serveradresse und gibt Fehler weiter', async () => {
    const { b } = bruecke(async (s) => ({ ok: true, daten: ERGEBNIS(s) }));
    const e = { zielordner: '/z', voreinstellung: false, serverUrl: 'https://s', serverVoreinstellung: false, selbstsigniert: true };
    Object.assign(b, { serverSetzen: vi.fn().mockResolvedValueOnce({ ok: true, daten: e }).mockResolvedValueOnce({ ok: false, fehler: 'ungültig' }) });
    const store = useSicherungStore();
    expect(await store.serverSetzen('https://s', true)).toBeNull();
    expect(store.serverUrl).toBe('https://s');
    expect(store.selbstsigniert).toBe(true);
    expect(await store.serverSetzen('x', false)).toBe('ungültig');
    expect(store.serverUrl).toBe('https://s');
  });
});

describe('Sicherung über mehrere Schemas', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('sichert nacheinander und sammelt die Ergebnisse', async () => {
    const { aufrufe } = bruecke(async (s) => ({ ok: true, daten: ERGEBNIS(s) }));
    const store = useSicherungStore();
    await store.sichern(['a', 'b', 'c']);
    expect(aufrufe).toEqual(['a', 'b', 'c']);
    expect(store.ergebnisse.map((e) => [e.schema, e.ok])).toEqual([['a', true], ['b', true], ['c', true]]);
    expect(useLaeufeStore().liste).toHaveLength(1);
    store.zuruecksetzen();
    expect(useLaeufeStore().liste).toEqual([]);
    expect(store.laufend).toBe(false);
  });

  it('macht nach einem Fehler mit dem nächsten Schema weiter', async () => {
    const { aufrufe } = bruecke(async (s) => (s === 'b' ? { ok: false, fehler: 'kaputt' } : { ok: true, daten: ERGEBNIS(s) }));
    const store = useSicherungStore();
    await store.sichern(['a', 'b', 'c']);
    expect(aufrufe).toEqual(['a', 'b', 'c']);
    expect(store.ergebnisse.map((e) => e.ok)).toEqual([true, false, true]);
    expect(store.ergebnisse[1].fehler).toBe('kaputt');
  });

  it('beendet beim Abbrechen den Lauf und startet die übrigen nicht', async () => {
    let freigeben: () => void = () => undefined;
    const { b, aufrufe } = bruecke(
      (s) =>
        new Promise((aufloesen) => {
          freigeben = () => aufloesen({ ok: false, fehler: 'Abgebrochen.', abgebrochen: true });
          void s;
        }),
    );
    const store = useSicherungStore();
    const lauf = store.sichern(['a', 'b', 'c']);
    await new Promise((r) => setTimeout(r, 10));
    expect(store.laufend).toBe(true);
    expect(store.schema).toBe('a');
    const abbruch = store.abbrechen();
    freigeben();
    await abbruch;
    await lauf;
    expect(b.dumpAbbrechen).toHaveBeenCalledOnce();
    expect(aufrufe).toEqual(['a']);
    expect(store.ergebnisse.map((e) => [e.schema, e.abgebrochen])).toEqual([['a', true], ['b', true], ['c', true]]);
    expect(store.laufend).toBe(false);
  });

  it('startet keinen zweiten Lauf gleichzeitig und ignoriert leere Auswahl', async () => {
    const { aufrufe } = bruecke(async (s) => ({ ok: true, daten: ERGEBNIS(s) }));
    const store = useSicherungStore();
    await store.sichern([]);
    expect(aufrufe).toEqual([]);
    const erster = store.sichern(['a']);
    await store.sichern(['b']);
    await erster;
    expect(aufrufe).toEqual(['a']);
  });

  it('übergibt die Wahl für gzip', async () => {
    const { b } = bruecke(async (s) => ({ ok: true, daten: ERGEBNIS(s) }));
    const store = useSicherungStore();
    store.komprimieren = false;
    await store.sichern(['a']);
    expect(b.dumpStarten).toHaveBeenCalledWith({ schema: 'a', komprimieren: false });
  });
});
