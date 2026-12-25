import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useLaeufeStore } from './laeufe';
import { useMehrfachRestoreStore } from './mehrfachRestore';
import { useSicherungStore } from './sicherung';
import { useUmgebungStore } from './umgebung';
import type { SicherungsDatei, SvwsBackupBridge } from '@/types/bridge';

function datei(schema: string, tag: number, format = 'sqlite'): SicherungsDatei {
  const zeit = new Date(2026, 11, tag, 10).toISOString();
  return { name: `${schema}_${tag}.${format}`, pfad: `/b/${schema}/${tag}.${format}`, bytes: 1, geaendert: 0, schema, format, meta: { zeitpunkt: zeit, revision: 80 } as SicherungsDatei['meta'] };
}
const DATEIEN = [datei('a', 20), datei('a', 24), datei('b', 22, 'sql.gz'), datei('b', 24, 'sql.gz')];

function aufbau(extra: Record<string, unknown> = {}) {
  const b = {
    restoreDateien: vi.fn().mockResolvedValue(DATEIEN),
    restorePruefen: vi.fn().mockResolvedValue({ ok: true, daten: { pfad: '', bytes: 1, komprimiert: false, revision: 80, serverRevision: 80 } }),
    restoreStarten: vi.fn().mockImplementation(async (e: { schema: string }) => ({ ok: true, daten: { schema: e.schema, art: 'ersetzen', bytes: 1, dauerMs: 1, sicherung: null } })),
    restoreRevision: vi.fn().mockResolvedValue({ ok: false, fehler: 'x' }),
    restoreAbbrechen: vi.fn().mockResolvedValue(undefined),
    beiRestoreFortschritt: vi.fn(() => () => undefined),
    ...extra,
  };
  (globalThis as unknown as { window: { svwsBackup: unknown } }).window = { svwsBackup: b as unknown as SvwsBackupBridge };
  const sicherung = useSicherungStore();
  sicherung.serverUrl = 'https://svws.example';
  sicherung.zielordner = '/b';
  useUmgebungStore().werkzeuge = { dump: '/usr/bin/mariadb-dump', client: '/usr/bin/mariadb' };
  return { b, store: useMehrfachRestoreStore(), laeufe: useLaeufeStore() };
}

describe('Mehrfach-Wiederherstellung', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('wählt je Schema die neueste Sicherung aus dem eigenen Ordner und prüft sie', async () => {
    const { b, store } = aufbau();
    await store.oeffnen(['a', 'b']);
    expect(store.zeilen.map((z) => z.datei?.pfad)).toEqual(['/b/a/24.sqlite', '/b/b/24.sql.gz']);
    expect(store.zeilen.every((z) => z.status === 'ok')).toBe(true);
    expect(b.restorePruefen).toHaveBeenCalledTimes(2);
  });

  it('wählt bei einem Zeitpunkt die letzte Sicherung bis dahin und überspringt Schemas ohne passende', async () => {
    const { store } = aufbau();
    await store.oeffnen(['a', 'b']);
    store.modus = 'zeitpunkt';
    store.zeitpunkt = '2026-12-21T12:00';
    await store.planen();
    expect(store.zeilen[0].datei?.pfad).toBe('/b/a/20.sqlite');
    expect(store.zeilen[1]).toMatchObject({ datei: null, status: 'ohne', fehler: 'Keine Sicherung bis zu diesem Zeitpunkt.' });
    expect(store.geplant.map((z) => z.schema)).toEqual(['a']);
  });

  it('verlangt die Anzahl der Schemas als Bestätigung', async () => {
    const { store } = aufbau();
    await store.oeffnen(['a', 'b']);
    expect(store.startbar).toBe(false);
    store.bestaetigung = '1';
    expect(store.startbar).toBe(false);
    store.bestaetigung = ' 2 ';
    expect(store.startbar).toBe(true);
  });

  it('nimmt Schemas mit fehlerhafter Sicherung aus der Anzahl', async () => {
    const { store } = aufbau({
      restorePruefen: vi.fn().mockImplementation(async (pfad: string) => (pfad.includes('/b/b/') ? { ok: false, fehler: 'beschädigt' } : { ok: true, daten: { revision: 80, serverRevision: 80 } })),
    });
    await store.oeffnen(['a', 'b']);
    expect(store.zeilen[1]).toMatchObject({ status: 'fehler', fehler: 'beschädigt' });
    expect(store.geplant).toHaveLength(1);
    store.bestaetigung = '2';
    expect(store.startbar).toBe(false);
    store.bestaetigung = '1';
    expect(store.startbar).toBe(true);
  });

  it('sperrt SQLite-Sicherungen, die neuer sind als der Server', async () => {
    const { store } = aufbau({ restorePruefen: vi.fn().mockResolvedValue({ ok: true, daten: { revision: 82, serverRevision: 80 } }) });
    await store.oeffnen(['a']);
    expect(store.zeilen[0].status).toBe('fehler');
    expect(store.zeilen[0].fehler).toMatch(/Revision 82/);
  });

  it('spielt nacheinander ohne Zugangsdaten ein und meldet jedes Schema in der Statusliste', async () => {
    const { b, store, laeufe } = aufbau();
    await store.oeffnen(['a', 'b']);
    store.bestaetigung = '2';
    await store.starten();
    expect(b.restoreStarten).toHaveBeenCalledTimes(2);
    expect(b.restoreStarten.mock.calls[0][0]).toEqual({ quelle: '/b/a/24.sqlite', art: 'ersetzen', schema: 'a', bestaetigung: 'a', sicherheitssicherung: true });
    expect(laeufe.liste).toHaveLength(2);
    expect(store.zeilen.map((z) => z.ausgang)).toEqual(['ok', 'ok']);
    expect(store.offen).toBe(false);
  });

  it('macht nach einem Fehler weiter und lässt den Dialog zum Nachlesen offen', async () => {
    let n = 0;
    const { b, store, laeufe } = aufbau({
      restoreStarten: vi.fn().mockImplementation(async (e: { schema: string }) =>
        n++ === 0 ? { ok: false, fehler: 'kaputt', schema: e.schema, schemaUnvollstaendig: true } : { ok: true, daten: { schema: e.schema, art: 'ersetzen', bytes: 1, dauerMs: 1, sicherung: null } },
      ),
    });
    await store.oeffnen(['a', 'b']);
    store.bestaetigung = '2';
    await store.starten();
    expect(b.restoreStarten).toHaveBeenCalledTimes(2);
    expect(store.zeilen.map((z) => z.ausgang)).toEqual(['fehler', 'ok']);
    expect(store.zeilen[0].meldung).toBe('kaputt');
    expect(laeufe.liste).toHaveLength(2);
    expect(store.offen).toBe(true);
    expect(store.fertig).toBe(true);
  });

  it('stoppt nach einem Abbruch und lässt die übrigen Schemas unverändert', async () => {
    const { b, store } = aufbau({ restoreStarten: vi.fn().mockResolvedValue({ ok: false, fehler: 'Abgebrochen.', abgebrochen: true }) });
    await store.oeffnen(['a', 'b']);
    store.bestaetigung = '2';
    await store.starten();
    expect(b.restoreStarten).toHaveBeenCalledTimes(1);
    expect(store.zeilen.map((z) => z.ausgang)).toEqual(['abgebrochen', 'nicht-gestartet']);
  });

  it('verlangt Serveradresse für SQLite und den mariadb-Client für SQL', async () => {
    const { store } = aufbau();
    await store.oeffnen(['a', 'b']);
    useSicherungStore().serverUrl = null;
    expect(store.voraussetzung).toMatch(/Adresse des SVWS-Servers/);
    useSicherungStore().serverUrl = 'https://s';
    useUmgebungStore().werkzeuge = { dump: null, client: null } as never;
    expect(store.voraussetzung).toMatch(/mariadb/);
  });
});
