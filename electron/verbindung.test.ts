import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { erzeugeVerbindungsdienst, pruefeAnmeldedaten, pruefeDatenbankServer, uebersetzeFehler, istLokal, istErlaubtesZielschema, bezeichner } = require('./verbindung.cjs');

const GUELTIG = { host: 'db.example.de', port: 3306, benutzer: 'sicherung', kennwort: 'geheim-123', tls: false };

/** Treiber-Attrappe; `antwort` liefert das Ergebnis der Abfrage. */
function attrappe(antwort: (sql: string, werte?: unknown[]) => unknown, fehlerBeimVerbinden?: unknown) {
  const ende = vi.fn().mockResolvedValue(undefined);
  const optionen: unknown[] = [];
  const driver = {
    createConnection: vi.fn(async (o: unknown) => {
      optionen.push(o);
      if (fehlerBeimVerbinden) throw fehlerBeimVerbinden;
      return { query: vi.fn(async (sql: string, werte?: unknown[]) => antwort(sql, werte)), end: ende };
    }),
  };
  return { driver, ende, optionen };
}

describe('pruefeAnmeldedaten', () => {
  it('übernimmt gültige Eingaben und kürzt Leerraum', () => {
    const r = pruefeAnmeldedaten({ ...GUELTIG, host: '  db.example.de ', benutzer: ' sicherung ' });
    expect(r.ok).toBe(true);
    expect(r.daten).toMatchObject({ host: 'db.example.de', benutzer: 'sicherung', port: 3306 });
  });

  it.each([
    ['kein Objekt', null],
    ['leerer Host', { ...GUELTIG, host: ' ' }],
    ['Host mit Leerzeichen', { ...GUELTIG, host: 'a b' }],
    ['Port 0', { ...GUELTIG, port: 0 }],
    ['Port zu groß', { ...GUELTIG, port: 70000 }],
    ['Port keine Zahl', { ...GUELTIG, port: 'abc' }],
    ['leerer Benutzer', { ...GUELTIG, benutzer: '' }],
  ])('lehnt ab: %s', (_name, eingabe) => {
    expect(pruefeAnmeldedaten(eingabe).ok).toBe(false);
  });

  it('wählt TLS nach dem Host: lokal aus, sonst an mit Zertifikatsprüfung', () => {
    const { tls: _t, ...ohneTls } = GUELTIG;
    expect(pruefeAnmeldedaten({ ...ohneTls, host: 'localhost' }).daten).toMatchObject({ tls: false, zertifikatVertrauen: false });
    expect(pruefeAnmeldedaten({ ...ohneTls, host: 'db.example.de', zertifikatVertrauen: true }).daten).toMatchObject({ tls: true, zertifikatVertrauen: true });
  });

  it('gibt das Zertifikat nur bei aktivem TLS frei', () => {
    expect(pruefeAnmeldedaten({ ...GUELTIG, tls: false, zertifikatVertrauen: true }).daten.zertifikatVertrauen).toBe(false);
    expect(pruefeAnmeldedaten({ ...GUELTIG, tls: true, zertifikatVertrauen: true }).daten.zertifikatVertrauen).toBe(true);
  });
});

describe('istLokal', () => {
  it.each(['localhost', 'LOCALHOST', '127.0.0.1', '::1', '[::1]'])('%s ist lokal', (host) => {
    expect(istLokal(host)).toBe(true);
  });
  it('db.example.de ist nicht lokal', () => expect(istLokal('db.example.de')).toBe(false));
});

describe('verbinden', () => {
  it('liefert Ergebnis ohne Kennwort und schließt die Verbindung', async () => {
    const { driver, ende } = attrappe(() => [{ version: '11.4.2-MariaDB' }]);
    const dienst = erzeugeVerbindungsdienst({ driver });
    const r = await dienst.verbinden(GUELTIG);
    expect(r).toEqual({
      ok: true,
      daten: { host: 'db.example.de', port: 3306, benutzer: 'sicherung', serverVersion: '11.4.2-MariaDB', unverschluesselt: true },
    });
    expect(JSON.stringify(r)).not.toContain('geheim-123');
    expect(ende).toHaveBeenCalledOnce();
  });

  it('meldet auf localhost keine Unverschlüsselt-Warnung', async () => {
    const { driver } = attrappe(() => [{ version: '11' }]);
    const r = await erzeugeVerbindungsdienst({ driver }).verbinden({ ...GUELTIG, host: 'localhost' });
    expect(r.daten.unverschluesselt).toBe(false);
  });

  it('setzt TLS-Optionen nach Freigabe des Zertifikats', async () => {
    const { driver, optionen } = attrappe(() => [{ version: '11' }]);
    const dienst = erzeugeVerbindungsdienst({ driver });
    await dienst.verbinden({ ...GUELTIG, tls: true });
    await dienst.verbinden({ ...GUELTIG, tls: true, zertifikatVertrauen: true });
    expect(optionen[0]).toMatchObject({ ssl: { rejectUnauthorized: true } });
    expect(optionen[1]).toMatchObject({ ssl: { rejectUnauthorized: false } });
  });

  it('übersetzt falsche Zugangsdaten ohne Kennwort in der Meldung', async () => {
    const { driver } = attrappe(() => [], Object.assign(new Error(`Access denied using password 'geheim-123'`), { errno: 1045 }));
    const r = await erzeugeVerbindungsdienst({ driver }).verbinden(GUELTIG);
    expect(r).toEqual({ ok: false, fehler: 'Benutzer oder Kennwort sind falsch.' });
  });

  it('entfernt das Kennwort aus unbekannten Fehlertexten', () => {
    const text = uebersetzeFehler(new Error('Seltsam: geheim-123 im Text'), 'geheim-123');
    expect(text).not.toContain('geheim-123');
    expect(text).toContain('***');
  });

  it('behält bei fehlgeschlagener Anmeldung keine Sitzung', async () => {
    const { driver } = attrappe(() => [], Object.assign(new Error('x'), { errno: 1045 }));
    const dienst = erzeugeVerbindungsdienst({ driver });
    await dienst.verbinden(GUELTIG);
    expect(dienst.aktuelleSitzung()).toBeNull();
  });

  it('lehnt ungültige Eingaben ab, ohne zu verbinden', async () => {
    const { driver } = attrappe(() => []);
    const r = await erzeugeVerbindungsdienst({ driver }).verbinden({ ...GUELTIG, port: 0 });
    expect(r.ok).toBe(false);
    expect(driver.createConnection).not.toHaveBeenCalled();
  });
});

describe('schemata', () => {
  it('verlangt eine Anmeldung', async () => {
    const { driver } = attrappe(() => []);
    expect(await erzeugeVerbindungsdienst({ driver }).schemata()).toEqual({ ok: false, fehler: 'Nicht angemeldet.' });
  });

  it('liefert Schemas (ohne Größen) und übergibt die Systemschemas als Parameter', async () => {
    const abfragen: { sql: string; werte?: unknown[] }[] = [];
    const { driver } = attrappe((sql, werte) => {
      abfragen.push({ sql, werte });
      return sql.includes('VERSION()')
        ? [{ version: '11' }]
        : [
            { name: 'svws_schule', kollation: 'utf8mb4_bin' },
            { name: 'leer', kollation: null },
          ];
    });
    const dienst = erzeugeVerbindungsdienst({ driver });
    await dienst.verbinden(GUELTIG);
    const r = await dienst.schemata();
    expect(r).toEqual({
      ok: true,
      daten: [
        { name: 'svws_schule', kollation: 'utf8mb4_bin' },
        { name: 'leer', kollation: null },
      ],
    });
    const abfrage = abfragen.at(-1)!;
    expect(abfrage.sql).not.toContain('information_schema.TABLES');
    expect(abfrage.werte).toEqual(['information_schema', 'mysql', 'performance_schema', 'sys']);
  });

  it('liefert Größe und letzte Änderung je Schema getrennt', async () => {
    const { driver } = attrappe((sql) =>
      sql.includes('VERSION()') ? [{ version: '11' }] : [{ name: 'svws_schule', bytes: 4096, geaendert: new Date('2026-12-24T10:00:00Z') }],
    );
    const dienst = erzeugeVerbindungsdienst({ driver });
    await dienst.verbinden(GUELTIG);
    expect(await dienst.schemaGroessen()).toEqual({
      ok: true,
      daten: [{ name: 'svws_schule', bytes: 4096, geaendert: '2026-12-24T10:00:00.000Z' }],
    });
  });

  it('nach dem Abmelden ist keine Abfrage mehr möglich', async () => {
    const { driver } = attrappe(() => [{ version: '11' }]);
    const dienst = erzeugeVerbindungsdienst({ driver });
    await dienst.verbinden(GUELTIG);
    dienst.abmelden();
    expect(dienst.aktuelleSitzung()).toBeNull();
    expect((await dienst.schemata()).ok).toBe(false);
  });
});


describe('Zielschemas für den Restore', () => {
  it.each([
    ['svws_schule', true],
    ['svws-schule.2', false],
    ['Schule_1', true],
    ['mysql', false],
    ['MySQL', false],
    ['information_schema', false],
    ['performance_schema', false],
    ['sys', false],
    ['--all-databases', false],
    ['a`; DROP DATABASE x; --', false],
    ['', false],
    ['a'.repeat(65), false],
  ])('%s → %s', (name, erlaubt) => {
    expect(istErlaubtesZielschema(name)).toBe(erlaubt);
  });

  it('maskiert den Namen mit Backticks und wirft bei unzulässigen Namen', () => {
    expect(bezeichner('svws_schule')).toBe('`svws_schule`');
    expect(() => bezeichner('mysql')).toThrow();
    expect(() => bezeichner('x`y')).toThrow();
  });
});

describe('Schema-Operationen', () => {
  async function angemeldet(antwort: (sql: string, werte?: unknown[]) => unknown) {
    const sqls: string[] = [];
    const { driver } = attrappe((sql, werte) => {
      sqls.push(sql);
      return sql.includes('VERSION()') ? [{ version: '11' }] : antwort(sql, werte);
    });
    const dienst = erzeugeVerbindungsdienst({ driver });
    await dienst.verbinden(GUELTIG);
    sqls.length = 0;
    return { dienst, sqls };
  }

  it('verlangen eine Anmeldung', async () => {
    const { driver } = attrappe(() => []);
    const dienst = erzeugeVerbindungsdienst({ driver });
    for (const r of [await dienst.schemaInfo('a'), await dienst.schemaAnlegen('a'), await dienst.schemaLeeren('a'), await dienst.schemaLoeschen('a')]) {
      expect(r).toEqual({ ok: false, fehler: 'Nicht angemeldet.' });
    }
  });

  it('schemaInfo meldet ein nicht vorhandenes Schema', async () => {
    const { dienst } = await angemeldet(() => [{ n: 0 }]);
    expect(await dienst.schemaInfo('neu')).toEqual({ ok: true, daten: { existiert: false, tabellen: 0, bytes: 0, geaendert: null } });
  });

  it('schemaInfo liefert Größe und letzte Änderung', async () => {
    const { dienst } = await angemeldet((sql) =>
      sql.includes('SCHEMATA') ? [{ n: 1 }] : [{ tabellen: 12, bytes: 4096, geaendert: new Date('2026-12-24T10:00:00Z') }],
    );
    expect(await dienst.schemaInfo('svws')).toEqual({
      ok: true,
      daten: { existiert: true, tabellen: 12, bytes: 4096, geaendert: '2026-12-24T10:00:00.000Z' },
    });
  });

  it('schemaAnlegen legt ohne IF NOT EXISTS an (kein stilles Überschreiben)', async () => {
    const { dienst, sqls } = await angemeldet(() => []);
    expect((await dienst.schemaAnlegen('svws_neu')).ok).toBe(true);
    expect(sqls).toEqual(['CREATE DATABASE `svws_neu` CHARACTER SET utf8mb4']);
  });

  it('schemaLeeren löscht und legt neu an', async () => {
    const { dienst, sqls } = await angemeldet(() => []);
    await dienst.schemaLeeren('svws_alt');
    expect(sqls).toEqual(['DROP DATABASE `svws_alt`', 'CREATE DATABASE `svws_alt` CHARACTER SET utf8mb4']);
  });

  it.each(['mysql', 'sys', '--x', 'a`b'])('führt für %s nichts aus', async (name) => {
    const { dienst, sqls } = await angemeldet(() => []);
    for (const r of [await dienst.schemaInfo(name), await dienst.schemaAnlegen(name), await dienst.schemaLeeren(name), await dienst.schemaLoeschen(name)]) {
      expect(r.ok).toBe(false);
    }
    expect(sqls).toEqual([]);
  });
});

describe('pruefeDatenbankServer', () => {
  it.each([
    ['localhost', 3306, 'localhost', 3306],
    [' db.example.de ', 3307, 'db.example.de', 3307],
    ['db.example.de:3310', 3306, 'db.example.de', 3310],
    ['mariadb://db.example.de:3310/svws', 3306, 'db.example.de', 3310],
    ['jdbc:mariadb://db.example.de/svws?x=1', 3307, 'db.example.de', 3307],
    ['::1', 3306, '::1', 3306],
    ['[::1]:3310', 3306, '[::1]', 3310],
  ])('nimmt %s an', (host, port, erwarteterHost, erwarteterPort) => {
    expect(pruefeDatenbankServer({ host, port })).toEqual({ ok: true, daten: { host: erwarteterHost, port: erwarteterPort } });
  });

  it.each([
    ['', 3306],
    ['zwei worte', 3306],
    ['https://svws.example.de', 3306],
    ['mariadb://root:geheim@db', 3306],
    ['db', 0],
    ['db', null],
    ['db:99999', 3306],
  ])('lehnt %s mit Port %s ab', (host, port) => {
    const r = pruefeDatenbankServer({ host, port });
    expect(r.ok).toBe(false);
    expect(r.fehler).not.toContain('geheim');
  });
});
