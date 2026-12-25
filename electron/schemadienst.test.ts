import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { erzeugeSchemadienst } = require('./schemadienst.cjs');

const eintrag = (inKonfiguration: boolean) => ({ ok: true, daten: [{ name: 'svws_a', inKonfiguration }] });
const LEER = { ok: true, daten: [] };

function aufbau(extra: { verbindung?: object; dump?: object; svws?: object } = {}) {
  const ablauf: string[] = [];
  const verbindung = {
    schemaInfo: vi.fn().mockResolvedValue({ ok: true, daten: { existiert: true } }),
    schemaLoeschen: vi.fn(async () => (ablauf.push('loeschen'), { ok: true })),
    ...extra.verbindung,
  };
  const dump = { starten: vi.fn(async () => (ablauf.push('sichern'), { ok: true, daten: { datei: '/b/svws_a.sql.gz' } })), abbrechen: vi.fn(), ...extra.dump };
  const svws = {
    svwsSchemata: vi.fn().mockResolvedValueOnce(eintrag(true)).mockResolvedValue(LEER),
    ausKonfigurationEntfernen: vi.fn(async () => (ablauf.push('konfiguration'), { ok: true })),
    ...extra.svws,
  };
  return { ablauf, verbindung, dump, svws, dienst: erzeugeSchemadienst({ verbindung, dump, svws }) };
}
const AUFTRAG = { schema: 'svws_a', bestaetigung: 'svws_a' };

describe('Schema löschen', () => {
  it('sichert zuerst, löscht dann und räumt die Serverkonfiguration auf', async () => {
    const { dienst, ablauf, dump } = aufbau();
    expect(await dienst.loeschen(AUFTRAG)).toEqual({ ok: true, daten: { schema: 'svws_a', sicherung: '/b/svws_a.sql.gz', hinweis: null } });
    expect(ablauf).toEqual(['sichern', 'loeschen', 'konfiguration']);
    expect(dump.starten).toHaveBeenCalledWith(expect.objectContaining({ schema: 'svws_a', art: 'sicherheitssicherung' }));
  });

  it.each([
    ['ohne Bestätigung', { schema: 'svws_a' }],
    ['mit falscher Bestätigung', { schema: 'svws_a', bestaetigung: 'SVWS_A' }],
    ['für ein Systemschema', { schema: 'mysql', bestaetigung: 'mysql' }],
  ])('löscht nicht %s', async (_text, eingabe) => {
    const { dienst, ablauf } = aufbau();
    expect((await dienst.loeschen(eingabe)).ok).toBe(false);
    expect(ablauf).toEqual([]);
  });

  it('löscht nicht, wenn die Sicherung misslingt', async () => {
    const { dienst, ablauf } = aufbau({ dump: { starten: vi.fn().mockResolvedValue({ ok: false, fehler: 'Platte voll.' }) } });
    expect((await dienst.loeschen(AUFTRAG)).fehler).toMatch(/nicht gelöscht.*Platte voll/);
    expect(ablauf).toEqual([]);
  });

  it('löscht nicht nach einem Abbruch, auch wenn die Sicherung noch fertig wurde', async () => {
    let fertig: (wert: unknown) => void = () => undefined;
    const { dienst, ablauf, dump } = aufbau({ dump: { starten: vi.fn(() => new Promise((r) => (fertig = r))) } });
    const lauf = dienst.loeschen(AUFTRAG);
    await vi.waitFor(() => expect(dump.starten).toHaveBeenCalled());
    expect(dienst.istBeschaeftigt()).toBe(true);
    dienst.abbrechen();
    fertig({ ok: true, daten: { datei: '/b/x.sql.gz' } });
    expect(await lauf).toMatchObject({ ok: false, abgebrochen: true, sicherung: '/b/x.sql.gz' });
    expect(ablauf).toEqual([]);
    expect(dienst.istBeschaeftigt()).toBe(false);
  });

  it('verzichtet nur auf ausdrücklichen Wunsch auf die Sicherung', async () => {
    const { dienst, ablauf } = aufbau();
    expect((await dienst.loeschen({ ...AUFTRAG, sicherung: false })).daten.sicherung).toBeNull();
    expect(ablauf).toEqual(['loeschen', 'konfiguration']);
  });

  it('nennt die Sicherung, wenn das Löschen scheitert', async () => {
    const { dienst, svws } = aufbau({ verbindung: { schemaLoeschen: vi.fn().mockResolvedValue({ ok: false, fehler: 'Zugriff verweigert.' }) } });
    expect(await dienst.loeschen(AUFTRAG)).toMatchObject({ ok: false, sicherung: '/b/svws_a.sql.gz' });
    expect(svws.ausKonfigurationEntfernen).not.toHaveBeenCalled();
  });

  it('rührt die Konfiguration nicht an, wenn der Server eine andere Datenbank nutzt', async () => {
    const { dienst, svws } = aufbau({ svws: { svwsSchemata: vi.fn().mockResolvedValue(eintrag(true)) } });
    expect((await dienst.loeschen(AUFTRAG)).daten.hinweis).toMatch(/andere Datenbank/);
    expect(svws.ausKonfigurationEntfernen).not.toHaveBeenCalled();
  });

  it('gibt nur dann einen Hinweis, wenn ein Server eingestellt ist', async () => {
    const mit = (antwort: object) => aufbau({ svws: { svwsSchemata: vi.fn().mockResolvedValue({ ok: false, fehler: 'x', ...antwort }) } }).dienst.loeschen(AUFTRAG);
    expect((await mit({ keineAdresse: true })).daten.hinweis).toBeNull();
    expect((await mit({})).daten.hinweis).toMatch(/AdminClient/);
  });
});

describe('Schema anlegen', () => {
  const ERGEBNIS = { schema: 'svws_a', art: 'neu', bytes: 1, dauerMs: 5, sicherung: null };
  function anlage(art: 'sql' | 'sqlite', extra: object = {}) {
    const svws = {
      anlegen: vi.fn().mockResolvedValue({ ok: true, daten: { schema: 'svws_a', revision: 94 } }),
      pruefeNeuanlage: vi.fn().mockResolvedValue({ ok: true, daten: {} }),
      importieren: vi.fn().mockResolvedValue({ ok: true, daten: ERGEBNIS }),
      einrichten: vi.fn().mockResolvedValue({ ok: true, daten: {} }),
      abbrechen: vi.fn(),
      ...extra,
    };
    const restore = { starten: vi.fn().mockResolvedValue({ ok: true, daten: ERGEBNIS }), abbrechen: vi.fn() };
    const dienst = erzeugeSchemadienst({ verbindung: {}, dump: {}, svws, restore, quellArt: async () => ({ ok: true, daten: art }) });
    return { svws, restore, dienst };
  }
  const BASIS = { schema: 'svws_a', benutzer: 'Admin', kennwort: 'k', quelle: '/b/x.zip' };

  it('reicht die Schulnummer weiter', async () => {
    const { dienst, svws } = anlage('sql');
    expect((await dienst.anlegen({ ...BASIS, weg: 'schulnummer', schulnummer: '100001' })).daten).toMatchObject({ weg: 'schulnummer', revision: 94 });
    expect(svws.anlegen).toHaveBeenCalledWith(expect.objectContaining({ schulnummer: '100001' }));
  });

  it('spielt einen Dump als neues Schema ein und richtet es ein', async () => {
    const { dienst, svws, restore } = anlage('sql');
    expect(await dienst.anlegen({ ...BASIS, weg: 'dump' })).toEqual({ ok: true, daten: { weg: 'dump', ergebnis: ERGEBNIS, einrichtenFehler: null } });
    expect(restore.starten).toHaveBeenCalledWith(expect.objectContaining({ art: 'neu', schema: 'svws_a' }));
    expect(svws.einrichten).toHaveBeenCalledWith({ schema: 'svws_a', benutzer: 'Admin', kennwort: 'k' });
  });

  it('behält das Schema, wenn nur das Einrichten scheitert', async () => {
    const { dienst } = anlage('sql', { einrichten: vi.fn().mockResolvedValue({ ok: false, fehler: 'weg' }) });
    expect(await dienst.anlegen({ ...BASIS, weg: 'dump' })).toMatchObject({ ok: true, daten: { einrichtenFehler: 'weg' } });
  });

  it('importiert SQLite über den Server, immer als neues Schema', async () => {
    const { dienst, svws, restore } = anlage('sqlite');
    expect((await dienst.anlegen({ ...BASIS, weg: 'sqlite' })).ok).toBe(true);
    expect(svws.importieren).toHaveBeenCalledWith(expect.objectContaining({ art: 'neu', schemaBenutzer: 'Admin' }));
    expect(restore.starten).not.toHaveBeenCalled();
  });

  it('verändert nichts bei falscher Dateiart oder misslungener Vorprüfung', async () => {
    const a = anlage('sqlite');
    expect((await a.dienst.anlegen({ ...BASIS, weg: 'dump' })).fehler).toMatch(/passt nicht/);
    const b = anlage('sql', { pruefeNeuanlage: vi.fn().mockResolvedValue({ ok: false, fehler: 'Kennwort falsch' }) });
    expect((await b.dienst.anlegen({ ...BASIS, weg: 'dump' })).fehler).toBe('Kennwort falsch');
    for (const { restore } of [a, b]) expect(restore.starten).not.toHaveBeenCalled();
    expect((await a.dienst.anlegen({ ...BASIS, weg: 'x' })).ok).toBe(false);
  });
});
