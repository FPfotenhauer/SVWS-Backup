import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useSicherungenStore, zeitpunktVon } from './sicherungen';
import type { SicherungsDatei, SvwsBackupBridge } from '@/types/bridge';

const datei = (name: string, schema: string | null, zeit: string | null, geaendert = 0, bytes = 10): SicherungsDatei => ({
  name,
  pfad: `/b/${name}`,
  bytes,
  geaendert,
  schema,
  format: 'sql.gz',
  meta: zeit
    ? { schema, zeitpunkt: zeit, format: 'sql.gz', art: 'sicherung', revision: 1, benutzer: 'u', datenbank: null, server: null, bytes, sha256: null, app: null }
    : null,
});

const LISTE = [
  datei('a1', 'svws_a', '2026-12-01T10:00:00Z'),
  datei('b1', 'svws_b', '2026-12-03T10:00:00Z'),
  datei('a2', 'svws_a', '2026-12-02T10:00:00Z'),
  datei('alt', null, null, Date.parse('2026-12-04T10:00:00Z')),
];

function aufbau(loeschen: unknown = { ok: true, daten: {} }) {
  const b = {
    restoreDateien: vi.fn().mockResolvedValue(LISTE),
    sicherungLoeschen: vi.fn().mockResolvedValue(loeschen),
    sicherungAnzeigen: vi.fn().mockResolvedValue({ ok: true, daten: {} }),
  };
  (globalThis as unknown as { window: { svwsBackup: unknown } }).window = { svwsBackup: b as unknown as SvwsBackupBridge };
  return { b, store: useSicherungenStore() };
}

describe('Verwaltung der Sicherungen', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('nimmt den Zeitpunkt aus den Metadaten, sonst die Dateizeit', () => {
    expect(zeitpunktVon(LISTE[0])).toBe(Date.parse('2026-12-01T10:00:00Z'));
    expect(zeitpunktVon(LISTE[3])).toBe(Date.parse('2026-12-04T10:00:00Z'));
  });

  it('sortiert neueste zuerst und filtert nach Schema', async () => {
    const { store } = aufbau();
    await store.oeffnen();
    expect(store.gefiltert.map((d) => d.name)).toEqual(['alt', 'b1', 'a2', 'a1']);
    expect(store.schemas).toEqual(['svws_a', 'svws_b']);
    store.filterSchema = 'svws_a';
    expect(store.gefiltert.map((d) => d.name)).toEqual(['a2', 'a1']);
    expect(store.gesamtBytes).toBe(20);
  });

  it('öffnet mit vorgewähltem Schema', async () => {
    const { store } = aufbau();
    await store.oeffnen('svws_b');
    expect(store.filterSchema).toBe('svws_b');
    expect(store.offen).toBe(true);
  });

  it('entfernt gelöschte Sicherungen und setzt einen leer gewordenen Filter zurück', async () => {
    const { store, b } = aufbau();
    await store.oeffnen('svws_b');
    expect(await store.loeschen(LISTE[1])).toBeNull();
    expect(b.sicherungLoeschen).toHaveBeenCalledWith('/b/b1');
    expect(store.liste.map((d) => d.name)).not.toContain('b1');
    expect(store.filterSchema).toBeNull();
  });

  it('gibt Fehler beim Löschen zurück und behält die Sicherung', async () => {
    const { store } = aufbau({ ok: false, fehler: 'nicht erlaubt' });
    await store.oeffnen();
    expect(await store.loeschen(LISTE[0])).toBe('nicht erlaubt');
    expect(store.liste).toHaveLength(4);
  });
});

describe('Mehrere Sicherungen löschen', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('löscht nacheinander, sammelt Fehler und liest die Liste neu', async () => {
    const { b, store } = aufbau();
    b.sicherungLoeschen.mockImplementation(async (pfad: string) => (pfad === '/b/a2' ? { ok: false, fehler: 'gesperrt' } : { ok: true, daten: {} }));
    const stand: number[] = [];
    const e = await store.loeschenMehrere([LISTE[0], LISTE[2], LISTE[1]], (n) => stand.push(n));
    expect(e).toEqual({ geloescht: 2, bytes: 20, fehler: [{ name: 'a2', fehler: 'gesperrt' }] });
    expect(stand).toEqual([1, 2, 3]);
    expect(b.restoreDateien).toHaveBeenCalledTimes(1);
  });
});
