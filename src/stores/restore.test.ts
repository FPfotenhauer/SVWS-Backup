import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useRestoreStore } from './restore';
import { useSicherungStore } from './sicherung';
import { useUmgebungStore } from './umgebung';
import type { SicherungsDatei, SvwsBackupBridge } from '@/types/bridge';

const SQL: SicherungsDatei = { name: 'svws_a_2026-12-25_090000.sql.gz', pfad: '/b/a.sql.gz', bytes: 1, geaendert: 0, schema: 'svws_a', format: 'sql.gz', meta: null };
const SQLITE: SicherungsDatei = { name: 'svws_a_2026-12-25_090000.sqlite', pfad: '/b/a.sqlite', bytes: 1, geaendert: 0, schema: 'svws_a', format: 'sqlite', meta: null };

function aufbau(extra: Record<string, unknown> = {}) {
  const b = {
    restoreDateien: vi.fn().mockResolvedValue([SQL, SQLITE]),
    restorePruefen: vi.fn().mockResolvedValue({ ok: true, daten: { pfad: '', bytes: 1, komprimiert: false } }),
    restoreStarten: vi.fn().mockResolvedValue({ ok: true, daten: { schema: 'neu_1', art: 'neu', bytes: 1, dauerMs: 1, sicherung: null } }),
    beiRestoreFortschritt: vi.fn(() => () => undefined),
    ...extra,
  };
  (globalThis as unknown as { window: { svwsBackup: unknown } }).window = { svwsBackup: b as unknown as SvwsBackupBridge };
  const sicherung = useSicherungStore();
  sicherung.serverUrl = 'https://svws.example';
  sicherung.zielordner = '/b';
  useUmgebungStore().werkzeuge = { dump: '/usr/bin/mariadb-dump', client: '/usr/bin/mariadb' };
  return { b, store: useRestoreStore(), sicherung };
}

describe('Restore-Store: SQLite über die API', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('verlangt für SQLite Administrator und Kennwort, für SQL nicht', async () => {
    const { store } = aufbau();
    await store.oeffnen(['x'], []);
    store.neuerName = 'neu_1';
    await store.quelleWaehlen(SQL);
    expect(store.istSqlite).toBe(false);
    expect(store.startbar).toBe(true);
    await store.quelleWaehlen(SQLITE);
    expect(store.istSqlite).toBe(true);
    expect(store.startbar).toBe(false);
    store.schemaBenutzer = 'SVWSAdmin';
    expect(store.startbar).toBe(false);
    store.schemaKennwort = 'geheim';
    expect(store.startbar).toBe(true);
  });

  it('meldet fehlende Voraussetzungen je Format', async () => {
    const { store, sicherung } = aufbau();
    await store.oeffnen(['x'], []);
    await store.quelleWaehlen(SQLITE);
    sicherung.serverUrl = null;
    expect(store.voraussetzung).toMatch(/Adresse des SVWS-Servers/);
    sicherung.serverUrl = 'https://s';
    expect(store.voraussetzung).toBeNull();
    store.art = 'ersetzen';
    sicherung.zielordner = null;
    expect(store.voraussetzung).toMatch(/Sicherungsordner/);
    store.sicherheitssicherung = false;
    expect(store.voraussetzung).toBeNull();
    await store.quelleWaehlen(SQL);
    useUmgebungStore().werkzeuge = { dump: null, client: null };
    expect(store.voraussetzung).toMatch(/mariadb/);
  });

  it('sendet die Zugangsdaten nur für SQLite und löscht das Kennwort danach', async () => {
    const { b, store } = aufbau();
    await store.oeffnen(['x'], []);
    store.neuerName = 'neu_1';
    await store.quelleWaehlen(SQLITE);
    store.schemaBenutzer = ' SVWSAdmin ';
    store.schemaKennwort = 'geheim';
    expect(await store.starten()).toBe(true);
    expect(b.restoreStarten).toHaveBeenCalledWith(expect.objectContaining({ quelle: '/b/a.sqlite', schemaBenutzer: 'SVWSAdmin', schemaKennwort: 'geheim' }));
    expect(store.schemaKennwort).toBe('');

    await store.oeffnen(['x'], []);
    store.neuerName = 'neu_2';
    await store.quelleWaehlen(SQL);
    await store.starten();
    const aufruf = b.restoreStarten.mock.calls.at(-1)![0];
    expect(aufruf).not.toHaveProperty('schemaKennwort');
  });

  it('löscht das Kennwort auch nach einem Fehler und beim Schließen', async () => {
    const { store } = aufbau({ restoreStarten: vi.fn().mockResolvedValue({ ok: false, fehler: 'kaputt' }) });
    await store.oeffnen(['x'], []);
    store.neuerName = 'neu_1';
    await store.quelleWaehlen(SQLITE);
    store.schemaBenutzer = 'a';
    store.schemaKennwort = 'geheim';
    expect(await store.starten()).toBe(false);
    expect(store.schemaKennwort).toBe('');
    store.schemaKennwort = 'noch';
    store.schliessen();
    expect(store.schemaKennwort).toBe('');
  });
});
