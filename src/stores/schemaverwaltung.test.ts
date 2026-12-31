import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { laufStatus, laufTitel, useLaeufeStore } from './laeufe';
import { useRestoreStore } from './restore';
import { useSchemaverwaltungStore } from './schemaverwaltung';
import { useSicherungStore } from './sicherung';
import { useSitzungStore } from './sitzung';
import { useUmgebungStore } from './umgebung';
import type { SchemaEintrag } from '@/types/bridge';

function aufbau(extra: Record<string, unknown> = {}) {
  const b = {
    schemata: vi.fn().mockResolvedValue({ ok: true, daten: [] }),
    schemaGroessen: vi.fn().mockResolvedValue({ ok: true, daten: [] }),
    svwsSchemata: vi.fn().mockResolvedValue({ ok: true, daten: [] }),
    schemaAnlegen: vi.fn().mockResolvedValue({ ok: true, daten: { weg: 'schulnummer', schema: 'neu', revision: 94, schulnummer: '100001', schule: 'Schule Eins' } }),
    beiRestoreFortschritt: vi.fn(() => () => undefined),
    restorePruefen: vi.fn().mockResolvedValue({ ok: true, daten: { revision: 90, serverRevision: 94 } }),
    restoreRevision: vi.fn().mockResolvedValue({ ok: true, daten: { revision: 90, verdorben: false, serverRevision: 94, eingerichtet: true } }),
    schemaLoeschen: vi.fn().mockResolvedValue({ ok: true, daten: { schema: 'svws_a', sicherung: '/b/a.sql.gz', hinweis: null } }),
    beiSchemaFortschritt: vi.fn(() => () => undefined),
    ...extra,
  };
  (globalThis as unknown as { window: { svwsBackup: unknown } }).window = { svwsBackup: b };
  useSitzungStore().schemata = [{ name: 'svws_a' } as SchemaEintrag];
  useSicherungStore().zielordner = '/b';
  useUmgebungStore().werkzeuge = { dump: '/usr/bin/mariadb-dump', client: '/usr/bin/mariadb' };
  return { b, store: useSchemaverwaltungStore() };
}

describe('Schemaverwaltung', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('legt an, behält das Kennwort nicht und meldet das Ergebnis', async () => {
    const { b, store } = aufbau();
    store.anlegenOeffnen();
    Object.assign(store, { name: 'SVWS_A', benutzer: ' Admin ', kennwort: 'geheim' });
    expect(store.anlegbar).toBe(false); // gibt es schon
    store.name = 'neu';
    expect(store.anlegbar).toBe(false); // Schulnummer fehlt
    store.schulnummer = '100001';
    expect(await store.anlegen()).toBe(true);
    expect(b.schemaAnlegen).toHaveBeenCalledWith({ weg: 'schulnummer', schulnummer: '100001', schema: 'neu', benutzer: 'Admin', kennwort: 'geheim' });
    expect([store.kennwort, store.offen]).toEqual(['', null]);
    const [lauf] = useLaeufeStore().liste;
    expect([laufTitel(lauf), laufStatus(lauf)]).toEqual(['„neu“ angelegt', 'ok']);
    expect(JSON.stringify(lauf)).not.toContain('geheim');
    expect(b.schemata).toHaveBeenCalled();
  });

  it('löscht erst nach Eingabe des Namens und sichert als Voreinstellung', async () => {
    const { b, store } = aufbau();
    store.loeschenOeffnen('svws_a');
    expect(await store.loeschen()).toBe(false);
    store.bestaetigung = 'svws_a';
    expect(await store.loeschen()).toBe(true);
    expect(b.schemaLoeschen).toHaveBeenCalledExactlyOnceWith({ schema: 'svws_a', bestaetigung: 'svws_a', sicherung: true });
    expect(laufTitel(useLaeufeStore().liste[0])).toBe('„svws_a“ gelöscht');
  });

  it('sperrt das Löschen, wenn die gewünschte Sicherung nicht möglich ist', () => {
    const { store } = aufbau();
    useSicherungStore().zielordner = null;
    store.loeschenOeffnen('svws_a');
    store.bestaetigung = 'svws_a';
    expect(store.loeschbar).toBe(false);
    store.vorherSichern = false;
    expect(store.loeschbar).toBe(true);
    store.loeschenOeffnen('svws_a');
    expect([store.vorherSichern, store.bestaetigung]).toEqual([true, '']);
  });

  it('bleibt bei einem Fehler offen und nennt die Sicherung', async () => {
    const { store } = aufbau({ schemaLoeschen: vi.fn().mockResolvedValue({ ok: false, fehler: 'Nein.', sicherung: '/b/a.sql.gz' }) });
    store.loeschenOeffnen('svws_a');
    store.bestaetigung = 'svws_a';
    expect(await store.loeschen()).toBe(false);
    expect(store.fehler).toContain('/b/a.sql.gz');
    expect(store.offen).toBe('loeschen');
    expect(useLaeufeStore().liste).toEqual([]);
  });

  describe('aus einer Sicherung', () => {
    const datei = (format: string, schema: string | null = 'svws_alt') => vi.fn().mockResolvedValue({ name: `x.${format}`, pfad: `/b/x.${format}`, bytes: 1, format, schema });
    const DUMP_OK = { ok: true, daten: { weg: 'dump', ergebnis: { schema: 'svws_alt', art: 'neu', bytes: 1, dauerMs: 1, sicherung: null }, einrichtenFehler: null } };

    it('übernimmt den Namen, legt an und fragt bei alter Revision nach dem Anheben', async () => {
      const { b, store } = aufbau({ schemaDateiWaehlen: datei('sql.zip'), schemaAnlegen: vi.fn().mockResolvedValue(DUMP_OK) });
      store.anlegenOeffnen();
      store.wegWaehlen('dump');
      await store.dateiWaehlen();
      expect([store.name, store.dateiStatus]).toEqual(['svws_alt', 'ok']);
      Object.assign(store, { benutzer: 'Admin', kennwort: 'geheim' });
      expect(await store.anlegen()).toBe(true);
      expect(b.schemaAnlegen).toHaveBeenCalledWith({ weg: 'dump', quelle: '/b/x.sql.zip', schema: 'svws_alt', benutzer: 'Admin', kennwort: 'geheim' });
      await vi.waitFor(() => expect(useRestoreStore().anhebenFrage).toMatchObject({ schema: 'svws_alt', von: 90, auf: 94 }));
    });

    it('zeigt beim Nachholen, warum das Einrichten gescheitert ist', async () => {
      const { store } = aufbau({
        schemaDateiWaehlen: datei('sql'),
        schemaAnlegen: vi.fn().mockResolvedValue({ ok: true, daten: { ...DUMP_OK.daten, einrichtenFehler: 'Server weg.' } }),
        restoreRevision: vi.fn().mockResolvedValue({ ok: true, daten: { revision: 94, verdorben: false, serverRevision: 94, eingerichtet: false } }),
      });
      store.anlegenOeffnen();
      store.wegWaehlen('dump');
      await store.dateiWaehlen();
      Object.assign(store, { benutzer: 'Admin', kennwort: 'geheim' });
      await store.anlegen();
      expect(laufStatus(useLaeufeStore().liste[0])).toBe('warnung');
      const restore = useRestoreStore();
      await vi.waitFor(() => expect(restore.einrichtenFrage).not.toBeNull());
      expect([restore.einrichtenFehler, restore.einrichtenBenutzer]).toEqual(['Server weg.', 'Admin']);
    });

    it.each([
      ['sqlite', 'sql.gz', /MariaDB-Dump/],
      ['sqlite', 'sql.zip', /MariaDB-Dump/],
      ['dump', 'sqlite', /SQLite-Backup/],
      ['dump', 'zip', /SQLite-Backup/],
    ] as const)('lehnt beim Weg %s die Datei .%s ab', async (weg, format, muster) => {
      const { store } = aufbau({ schemaDateiWaehlen: datei(format) });
      store.anlegenOeffnen();
      store.wegWaehlen(weg);
      await store.dateiWaehlen();
      expect(store.dateiFehler).toMatch(muster);
      expect(store.dateiStatus).toBe('fehler');
    });

    it('sperrt zu neue SQLite-Backups und Dumps unter falschem Namen', async () => {
      const { store } = aufbau({ schemaDateiWaehlen: datei('sqlite'), restorePruefen: vi.fn().mockResolvedValue({ ok: true, daten: { revision: 99, serverRevision: 94, qualifiziertFuer: 'svws_q' } }) });
      store.anlegenOeffnen();
      store.wegWaehlen('sqlite');
      await store.dateiWaehlen();
      expect(store.name).toBe('svws_q');
      expect(store.anlegeHindernis).toMatch(/Revision 99/);
      store.name = 'anders';
      expect(store.anlegeHindernis).toMatch(/nur unter diesem Namen/);
    });

    it('bietet nach einem Abbruch das Löschen des Rests an', async () => {
      const loeschen = vi.fn().mockResolvedValue({ ok: true, daten: {} });
      const { store } = aufbau({
        schemaDateiWaehlen: datei('sql'),
        schemaAnlegen: vi.fn().mockResolvedValue({ ok: false, fehler: 'Abgebrochen.', schemaUnvollstaendig: true, neuAngelegt: true, schema: 'svws_alt' }),
        restoreNeuesSchemaLoeschen: loeschen,
      });
      store.anlegenOeffnen();
      store.wegWaehlen('dump');
      await store.dateiWaehlen();
      Object.assign(store, { benutzer: 'Admin', kennwort: 'geheim' });
      expect(await store.anlegen()).toBe(false);
      expect(store.offen).toBe('anlegen');
      await store.restLoeschen();
      expect(loeschen).toHaveBeenCalledWith('svws_alt');
      expect(store.unvollstaendig).toBeNull();
    });
  });
});
