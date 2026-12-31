import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useSitzungStore } from './sitzung';
import type { SvwsBackupBridge } from '@/types/bridge';

const SCHEMEN = [
  { name: 'svws_a' },
  { name: 'Fremd' },
  { name: 'svws_b' },
];

function aufbau(svws: unknown) {
  const b = {
    schemata: vi.fn().mockResolvedValue({ ok: true, daten: SCHEMEN }),
    schemaGroessen: vi.fn().mockResolvedValue({ ok: true, daten: [] }),
    svwsSchemata: vi.fn().mockResolvedValue(svws),
  };
  (globalThis as unknown as { window: { svwsBackup: unknown } }).window = { svwsBackup: b as unknown as SvwsBackupBridge };
  return useSitzungStore();
}

describe('SVWS-Schemas in der Schemaliste', () => {
  beforeEach(() => setActivePinia(createPinia()));

  it('zeigt nur SVWS-Schemas (Voreinstellung) und kennt die Revision, unabhängig von der Schreibweise', async () => {
    const s = aufbau({
      ok: true,
      daten: [
        { name: 'SVWS_A', revision: 42, verdorben: false, inKonfiguration: true, deaktiviert: false },
        { name: 'svws_b', revision: null, verdorben: true, inKonfiguration: false, deaktiviert: false },
      ],
    });
    expect(s.nurSvws).toBe(true);
    await s.schemataLaden();
    await vi.waitFor(() => expect(s.svwsStatus).toBe('ok'));
    expect(s.sichtbareSchemata.map((x) => x.name)).toEqual(['svws_a', 'svws_b']);
    expect(s.svwsInfo('svws_a')?.revision).toBe(42);
    expect(s.svwsInfo('Fremd')).toBeNull();
    s.nurSvws = false;
    expect(s.sichtbareSchemata).toHaveLength(3);
  });

  it('zeigt alle Schemas, solange die SVWS-Schemas unbekannt sind', async () => {
    const s = aufbau({ ok: false, fehler: 'Zeitüberschreitung' });
    await s.schemataLaden();
    await vi.waitFor(() => expect(s.svwsStatus).toBe('fehler'));
    expect(s.filterAktiv).toBe(false);
    expect(s.sichtbareSchemata).toHaveLength(3);
    expect(s.svwsFehler).toBe('Zeitüberschreitung');
  });

  it('unterscheidet eine fehlende Serveradresse und überlebt Ausnahmen der Brücke', async () => {
    const s = aufbau({ ok: false, fehler: 'x', keineAdresse: true });
    await s.schemataLaden();
    await vi.waitFor(() => expect(s.svwsStatus).toBe('ohneAdresse'));
    (window.svwsBackup as unknown as { svwsSchemata: () => never }).svwsSchemata = () => {
      throw new Error('kaputt');
    };
    await s.svwsSchemataLaden();
    expect(s.svwsStatus).toBe('fehler');
    expect(s.sichtbareSchemata).toHaveLength(3);
  });

  it('vergisst beim Abmelden alles', async () => {
    const s = aufbau({ ok: true, daten: [{ name: 'svws_a', revision: 1, verdorben: false, inKonfiguration: false, deaktiviert: false }] });
    (window.svwsBackup as unknown as { abmelden: () => Promise<void> }).abmelden = () => Promise.resolve();
    await s.schemataLaden();
    await vi.waitFor(() => expect(s.svwsStatus).toBe('ok'));
    await s.abmelden();
    expect(s.svwsStatus).toBe('offen');
    expect(s.svwsInfos).toEqual({});
  });
});
