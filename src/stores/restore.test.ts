import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useLaeufeStore } from './laeufe';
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

describe('Restore-Store: angebotene Sicherungen', () => {
  beforeEach(() => setActivePinia(createPinia()));
  const ANDERE: SicherungsDatei = { ...SQL, name: 'svws_b_2026-12-25_090000.sql.gz', pfad: '/b/b.sql.gz', schema: 'svws_b' };

  it('bietet bei genau einem gewählten Schema nur dessen Sicherungen an', async () => {
    const { store } = aufbau({ restoreDateien: vi.fn().mockResolvedValue([SQL, ANDERE, SQLITE]) });
    await store.oeffnen(['svws_a', 'svws_b'], ['svws_a']);
    expect(store.angeboteneDateien.map((d) => d.pfad)).toEqual(['/b/a.sql.gz', '/b/a.sqlite']);
  });

  it('bietet ohne Auswahl oder bei mehreren Schemas alle an', async () => {
    const { store } = aufbau({ restoreDateien: vi.fn().mockResolvedValue([SQL, ANDERE]) });
    await store.oeffnen(['svws_a', 'svws_b'], []);
    expect(store.angeboteneDateien).toHaveLength(2);
    await store.oeffnen(['svws_a', 'svws_b'], ['svws_a', 'svws_b']);
    expect(store.angeboteneDateien).toHaveLength(2);
  });

  it('filtert beim Öffnen aus der Verwaltung nach dem Schema der Sicherung, auch wenn es gelöscht ist', async () => {
    const { store } = aufbau({ restoreDateien: vi.fn().mockResolvedValue([SQL, ANDERE]) });
    await store.oeffnenMit(['svws_b'], SQL);
    expect(store.angeboteneDateien.map((d) => d.pfad)).toEqual(['/b/a.sql.gz']);
  });
});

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

  it('schließt den Dialog bei Erfolg und meldet das Ergebnis in der Statusliste', async () => {
    const { store } = aufbau();
    await store.oeffnen(['x'], []);
    store.neuerName = 'neu_1';
    await store.quelleWaehlen(SQL);
    expect(await store.starten()).toBe(true);
    expect(store.offen).toBe(false);
    expect(useLaeufeStore().liste).toMatchObject([{ art: 'restore', schema: 'neu_1', quelle: SQL.name, daten: { schema: 'neu_1' } }]);
  });

  it('lässt den Dialog bei einem Fehler offen und führt den Eintrag nach dem Aufräumen nach', async () => {
    const { store } = aufbau({
      restoreStarten: vi.fn().mockResolvedValue({ ok: false, fehler: 'kaputt', schema: 'neu_1', schemaUnvollstaendig: true, neuAngelegt: true }),
      restoreNeuesSchemaLoeschen: vi.fn().mockResolvedValue({ ok: true, daten: { schema: 'neu_1' } }),
    });
    await store.oeffnen(['x'], []);
    store.neuerName = 'neu_1';
    await store.quelleWaehlen(SQL);
    expect(await store.starten()).toBe(false);
    expect(store.offen).toBe(true);
    expect(useLaeufeStore().liste).toMatchObject([{ fehler: { schemaUnvollstaendig: true } }]);
    await store.neuesSchemaLoeschen();
    expect(useLaeufeStore().liste).toMatchObject([{ fehler: { schemaUnvollstaendig: false, fehler: expect.stringContaining('gelöscht') } }]);
  });
});

describe('Gelöschtes Schema und Revision', () => {
  beforeEach(() => setActivePinia(createPinia()));
  const mitRevision = (extra: Record<string, unknown> = {}) =>
    aufbau({
      restorePruefen: vi.fn().mockResolvedValue({ ok: true, daten: { pfad: '', bytes: 1, komprimiert: false, revision: 90, serverRevision: 94 } }),
      restoreStarten: vi.fn(async ({ schema }: { schema: string }) => ({ ok: true, daten: { schema, art: 'neu', bytes: 1, dauerMs: 1, sicherung: null } })),
      restoreRevision: vi.fn().mockResolvedValue({ ok: true, daten: { revision: 90, verdorben: false, serverRevision: 94 } }),
      restoreAnheben: vi.fn().mockResolvedValue({ ok: true, daten: { schema: 'svws_a', von: 90, auf: 94 } }),
      ...extra,
    });
  const starteGeloeschtes = async (store: ReturnType<typeof useRestoreStore>) => {
    await store.oeffnenGeloeschtes(['x'], { name: 'svws_a', letzte: SQL, anzahl: 2 });
    return store.starten();
  };

  it('legt unter dem ursprünglichen Namen neu an und behält ihn beim Wechsel der Sicherung', async () => {
    const { store } = mitRevision();
    await store.oeffnenGeloeschtes(['x'], { name: 'svws_a', letzte: SQL, anzahl: 2 });
    expect([store.art, store.zielName, store.quelle?.pfad, store.startbar]).toEqual(['neu', 'svws_a', SQL.pfad, true]);
    expect([store.quellRevision, store.serverRevision]).toEqual([90, 94]);
    await store.quelleWaehlen(SQLITE);
    expect(store.zielName).toBe('svws_a');
  });

  it('fragt bei älterer Revision und hebt erst nach Zustimmung an', async () => {
    const { b, store } = mitRevision();
    await starteGeloeschtes(store);
    await vi.waitFor(() => expect(store.anhebenFrage).toMatchObject({ schema: 'svws_a', von: 90, auf: 94 }));
    const anhebenAufruf = (b as unknown as { restoreAnheben: ReturnType<typeof vi.fn> }).restoreAnheben;
    expect(anhebenAufruf).not.toHaveBeenCalled();
    expect(await store.anheben()).toBe(true);
    expect(anhebenAufruf).toHaveBeenCalledWith('svws_a');
    expect(store.anhebenFrage).toBeNull();
    expect(useLaeufeStore().liste).toMatchObject([{ angehoben: { von: 90, auf: 94 } }]);
  });

  it('lässt sich nach „Nicht anheben“ später erneut fragen', async () => {
    const { store } = mitRevision();
    await starteGeloeschtes(store);
    await vi.waitFor(() => expect(store.anhebenFrage).not.toBeNull());
    store.anhebenSchliessen();
    expect(store.anhebenFrage).toBeNull();
    const [lauf] = useLaeufeStore().liste;
    if (lauf.art === 'restore') store.anhebenFragen(lauf);
    expect(store.anhebenFrage).not.toBeNull();
  });

  it.each([
    ['gleich', 94, 94],
    ['neuer als der Server', 95, 94],
    ['Server nicht erreichbar', 90, null],
    ['kein SVWS-Schema', null, 94],
  ])('fragt nicht: %s', async (_n, revision, serverRevision) => {
    const { store } = mitRevision({ restoreRevision: vi.fn().mockResolvedValue({ ok: true, daten: { revision, verdorben: false, serverRevision } }) });
    await starteGeloeschtes(store);
    await vi.waitFor(() => expect(useLaeufeStore().liste).toMatchObject([{ stand: { revision } }]));
    expect(store.anhebenFrage).toBeNull();
  });

  it('zeigt einen Fehler beim Anheben und vermerkt ihn', async () => {
    const { store } = mitRevision({ restoreAnheben: vi.fn().mockResolvedValue({ ok: false, fehler: 'kaputt' }) });
    await starteGeloeschtes(store);
    await vi.waitFor(() => expect(store.anhebenFrage).not.toBeNull());
    expect(await store.anheben()).toBe(false);
    expect([store.anhebenFehler, store.hebtAn]).toEqual(['kaputt', false]);
    expect(useLaeufeStore().liste).toMatchObject([{ anhebenFehler: 'kaputt' }]);
  });

  it('sperrt eine SQLite-Sicherung, die neuer als der Server ist, einen SQL-Dump nicht', async () => {
    const { store } = mitRevision({ restorePruefen: vi.fn().mockResolvedValue({ ok: true, daten: { pfad: '', bytes: 1, komprimiert: false, revision: 95, serverRevision: 94 } }) });
    await store.oeffnen(['x'], []);
    await store.quelleWaehlen(SQLITE);
    expect(store.voraussetzung).toMatch(/Revision 95/);
    await store.quelleWaehlen(SQL);
    expect(store.voraussetzung).toBeNull();
  });

  describe('Einrichten am SVWS-Server', () => {
    const stand = (revision: number, eingerichtet: boolean | null) =>
      vi.fn().mockResolvedValue({ ok: true, daten: { revision, verdorben: false, serverRevision: 94, eingerichtet } });
    const einrichtenOk = () => vi.fn().mockResolvedValue({ ok: true, daten: { schema: 'svws_a' } });

    it('fragt erst nach dem Anheben, auch wenn das abgelehnt wird', async () => {
      const { store } = mitRevision({ restoreRevision: stand(90, false) });
      await starteGeloeschtes(store);
      await vi.waitFor(() => expect(store.anhebenFrage).not.toBeNull());
      expect(store.einrichtenFrage).toBeNull();
      store.anhebenSchliessen();
      expect(store.einrichtenFrage).toMatchObject({ schema: 'svws_a' });
    });

    it('fragt nach erfolgreichem, aber nicht nach gescheitertem Anheben', async () => {
      const a = mitRevision({ restoreRevision: stand(90, false) }).store;
      await starteGeloeschtes(a);
      await vi.waitFor(() => expect(a.anhebenFrage).not.toBeNull());
      await a.anheben();
      expect(a.einrichtenFrage).not.toBeNull();

      setActivePinia(createPinia());
      const b = mitRevision({ restoreRevision: stand(90, false), restoreAnheben: vi.fn().mockResolvedValue({ ok: false, fehler: 'kaputt' }) }).store;
      await starteGeloeschtes(b);
      await vi.waitFor(() => expect(b.anhebenFrage).not.toBeNull());
      await b.anheben();
      b.anhebenSchliessen();
      expect(b.einrichtenFrage).toBeNull();
    });

    it('richtet ein, vermerkt es und behält das Kennwort nicht', async () => {
      const einrichten = einrichtenOk();
      const { store } = mitRevision({ restoreRevision: stand(94, false), restoreEinrichten: einrichten });
      await starteGeloeschtes(store);
      await vi.waitFor(() => expect(store.einrichtenFrage).not.toBeNull());
      store.einrichtenBenutzer = ' SVWSAdmin ';
      store.einrichtenKennwort = 'geheim';
      expect(await store.einrichten()).toBe(true);
      expect(einrichten).toHaveBeenCalledWith({ schema: 'svws_a', benutzer: 'SVWSAdmin', kennwort: 'geheim' });
      expect([store.einrichtenKennwort, store.einrichtenFrage]).toEqual(['', null]);
      expect(useLaeufeStore().liste).toMatchObject([{ stand: { eingerichtet: true } }]);
      expect(JSON.stringify(useLaeufeStore().liste)).not.toContain('geheim');
    });

    it('bleibt bei einem Fehler offen und löscht das Kennwort trotzdem', async () => {
      const { store } = mitRevision({ restoreRevision: stand(94, false), restoreEinrichten: vi.fn().mockResolvedValue({ ok: false, fehler: 'falsch' }) });
      await starteGeloeschtes(store);
      await vi.waitFor(() => expect(store.einrichtenFrage).not.toBeNull());
      store.einrichtenKennwort = 'geheim';
      expect(await store.einrichten()).toBe(false);
      expect([store.einrichtenFehler, store.einrichtenKennwort]).toEqual(['falsch', '']);
      expect(store.einrichtenFrage).not.toBeNull();
    });

    it.each([true, null])('fragt nicht, wenn eingerichtet = %s', async (eingerichtet) => {
      const { store } = mitRevision({ restoreRevision: stand(94, eingerichtet) });
      await starteGeloeschtes(store);
      await vi.waitFor(() => expect(useLaeufeStore().liste).toMatchObject([{ stand: { eingerichtet } }]));
      expect(store.einrichtenFrage).toBeNull();
    });

    it('stellt beim Abmelden keine weitere Rückfrage', async () => {
      const { store } = mitRevision({ restoreRevision: stand(90, false) });
      await starteGeloeschtes(store);
      await vi.waitFor(() => expect(store.anhebenFrage).not.toBeNull());
      store.rueckfragenVerwerfen();
      expect([store.anhebenFrage, store.einrichtenFrage]).toEqual([null, null]);
    });
  });
});
