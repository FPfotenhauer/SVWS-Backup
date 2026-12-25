import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const ablage = require('./ablage.cjs');

const SHA = 'a'.repeat(64);
const meta = (extra: object = {}) =>
  ablage.baueMetadaten({
    schema: 'svws_a',
    zeitpunkt: new Date('2026-12-25T10:00:00Z'),
    format: 'sql.gz',
    revision: 42,
    benutzer: 'sicherung',
    datenbank: 'db:3306',
    bytes: 5,
    sha256: SHA,
    app: '1.0.0',
    ...extra,
  });

describe('Ablage', () => {
  let basis: string;
  beforeEach(() => (basis = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-ablage-'))));
  afterEach(() => fs.rmSync(basis, { recursive: true, force: true }));

  const lege = (rel: string, inhalt: string | Buffer = 'x') => {
    const p = path.join(basis, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, inhalt);
    return p;
  };

  it('erkennt Formate und lehnt ungültige Schemanamen für Ordner ab', () => {
    expect(ablage.formatAusName('a.sql.gz')).toBe('sql.gz');
    expect(ablage.formatAusName('a.SQL')).toBe('sql');
    expect(ablage.formatAusName('a.sqlite')).toBe('sqlite');
    expect(ablage.formatAusName('a.zip')).toBe('zip');
    expect(ablage.formatAusName('a.sql.meta.json')).toBeNull();
    expect(ablage.schemaOrdner(basis, 'svws_a')).toBe(path.join(basis, 'svws_a'));
    for (const schlecht of ['..', '.', 'a/b', '../x', '', 'a b']) expect(() => ablage.schemaOrdner(basis, schlecht)).toThrow();
  });

  it('legt den Schemaordner an (0700) und räumt leere wieder auf', async () => {
    const o = await ablage.legeSchemaOrdnerAn(basis, 'svws_a');
    expect(fs.existsSync(o)).toBe(true);
    if (process.platform !== 'win32') expect(fs.statSync(o).mode & 0o777).toBe(0o700);
    await ablage.raeumeAuf(o);
    expect(fs.existsSync(o)).toBe(false);
    const o2 = await ablage.legeSchemaOrdnerAn(basis, 'svws_a');
    fs.writeFileSync(path.join(o2, 'x'), '1');
    await ablage.raeumeAuf(o2);
    expect(fs.existsSync(o2)).toBe(true);
  });

  it('schreibt und liest Metadaten (0600) ohne Zugangsdaten', async () => {
    const datei = lege('svws_a/svws_a_2026-12-25_100000.sql.gz');
    await ablage.schreibeMetadaten(datei, meta());
    if (process.platform !== 'win32') expect(fs.statSync(`${datei}.meta.json`).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(path.dirname(datei)).some((n) => n.endsWith('.part'))).toBe(false);
    const m = await ablage.leseMetadaten(datei);
    expect(m).toMatchObject({ schema: 'svws_a', zeitpunkt: '2026-12-25T10:00:00.000Z', revision: 42, benutzer: 'sicherung', sha256: SHA, art: 'sicherung' });
  });

  it('bereinigt unbrauchbare Metadaten', async () => {
    const datei = lege('svws_a/a_2026-12-25_100000.sql');
    fs.writeFileSync(`${datei}.meta.json`, 'kein json');
    expect(await ablage.leseMetadaten(datei)).toBeNull();
    fs.writeFileSync(`${datei}.meta.json`, JSON.stringify({ zeitpunkt: 'gestern' }));
    expect(await ablage.leseMetadaten(datei)).toBeNull();
    fs.writeFileSync(
      `${datei}.meta.json`,
      JSON.stringify({ zeitpunkt: '2026-01-01T00:00:00Z', schema: '../boese', revision: -3, sha256: 'xyz', benutzer: 'x'.repeat(1000), format: 'exe' }),
    );
    const m = await ablage.leseMetadaten(datei);
    expect(m).toMatchObject({ schema: null, revision: null, sha256: null, format: null });
    expect(m.benutzer).toHaveLength(300);
    expect(await ablage.leseMetadaten(path.join(basis, 'fehlt.sql'))).toBeNull();
  });

  it('listet Schemaordner und lose ältere Dateien, neueste zuerst', async () => {
    const neu = lege('svws_a/svws_a_2026-12-25_100000.sql.gz');
    await ablage.schreibeMetadaten(neu, meta());
    const mittel = lege('svws_b/svws_b_2026-12-20_080000.sqlite');
    fs.utimesSync(mittel, new Date('2026-12-20'), new Date('2026-12-20'));
    const alt = lege('svws_a_2026-01-01_000000.sql');
    fs.utimesSync(alt, new Date('2026-01-01'), new Date('2026-01-01'));
    lege('svws_a/notizen.txt');
    lege('kein ordner!/x.sql');
    lege('svws_a/svws_a_2026-12-25_100000.sql.gz.meta.json.part');
    const liste = await ablage.listeSicherungen(basis);
    expect(liste.map((d: { name: string }) => d.name)).toEqual(['svws_a_2026-12-25_100000.sql.gz', 'svws_b_2026-12-20_080000.sqlite', 'svws_a_2026-01-01_000000.sql']);
    expect(liste[0]).toMatchObject({ schema: 'svws_a', format: 'sql.gz', meta: { revision: 42 } });
    expect(liste[1]).toMatchObject({ schema: 'svws_b', format: 'sqlite', meta: null });
    expect(liste[2]).toMatchObject({ schema: 'svws_a', meta: null });
    expect(await ablage.listeSicherungen(path.join(basis, 'fehlt'))).toEqual([]);
    expect(await ablage.listeSicherungen(null)).toEqual([]);
  });

  it('prüft die Prüfsumme gegen die Metadaten', async () => {
    const datei = lege('svws_a/a_2026-12-25_100000.sql', 'inhalt');
    expect(await ablage.pruefePruefsumme(datei)).toBe('unbekannt');
    const sha = await ablage.sha256Datei(datei);
    await ablage.schreibeMetadaten(datei, meta({ sha256: sha }));
    expect(await ablage.pruefePruefsumme(datei)).toBe('ok');
    fs.writeFileSync(datei, 'verändert');
    expect(await ablage.pruefePruefsumme(datei)).toBe('abweichend');
  });

  it('löscht Sicherung und Metadaten, nur innerhalb der Ablage', async () => {
    const datei = lege('svws_a/a_2026-12-25_100000.sql');
    await ablage.schreibeMetadaten(datei, meta());
    expect(await ablage.loescheSicherung(basis, datei)).toEqual({ ok: true });
    expect(fs.existsSync(datei)).toBe(false);
    expect(fs.existsSync(path.join(basis, 'svws_a'))).toBe(false); // leerer Schemaordner verschwindet

    const lose = lege('lose_2026-12-25_100000.sql');
    expect((await ablage.loescheSicherung(basis, lose)).ok).toBe(true);

    const ausserhalb = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-aussen-'));
    const fremd = path.join(ausserhalb, 'x.sql');
    fs.writeFileSync(fremd, 'x');
    const tief = lege('svws_a/unter/x.sql');
    const keineSicherung = lege('svws_a/notizen.txt');
    const traversal = path.join(basis, 'svws_a', '..', '..', path.basename(ausserhalb), 'x.sql');
    for (const p of [fremd, tief, keineSicherung, traversal, path.join(basis, 'fehlt.sql'), '']) {
      expect((await ablage.loescheSicherung(basis, p)).ok).toBe(false);
    }
    expect(fs.existsSync(fremd)).toBe(true);
    expect(fs.existsSync(tief)).toBe(true);
    expect(fs.existsSync(keineSicherung)).toBe(true);
    expect((await ablage.loescheSicherung(null, lose)).ok).toBe(false);
    fs.rmSync(ausserhalb, { recursive: true, force: true });
  });
});
