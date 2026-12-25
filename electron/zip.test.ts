import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { baueZip } from './testzip';

const require = createRequire(import.meta.url);
const { findeSicherung, entpacke } = require('./zip.cjs');
const { pruefeDatei } = require('./restore.cjs');
const { pruefeSqliteZip } = require('./svwsApi.cjs');

const DUMP = Buffer.from("-- Host: db    Database: svws_quelle\nINSERT INTO `Schema_Status` VALUES (90,0);\n-- Dump completed\n");

describe('ZIP-Archive', () => {
  let ordner: string;
  beforeEach(() => (ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-zip-'))));
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));
  const schreibe = (inhalt: Buffer, name = 'a.zip') => {
    const p = path.join(ordner, name);
    fs.writeFileSync(p, inhalt);
    return p;
  };

  it.each([
    ['gepackt', { name: 'a.sql', inhalt: DUMP }],
    ['gespeichert', { name: 'a.sql', inhalt: DUMP, gespeichert: true }],
    ['als .sql.gz im Unterordner', { name: 'x/a.sql.gz', inhalt: zlib.gzipSync(DUMP) }],
  ])('liest einen SQL-Dump: %s', async (_text, datei) => {
    const pfad = schreibe(baueZip([{ name: 'x/', inhalt: Buffer.alloc(0) }, { name: '__MACOSX/a.sql', inhalt: DUMP }, { name: 'liesmich.txt', inhalt: DUMP }, datei]));
    expect((await findeSicherung(pfad)).daten).toMatchObject({ art: 'sql' });
    expect(await pruefeDatei(pfad)).toMatchObject({ ok: true, daten: { quellschema: 'svws_quelle', revision: 90, komprimiert: true } });
  });

  it('liest eine SQLite-Datenbank samt Revision', async () => {
    const { DatabaseSync } = require('node:sqlite');
    const quelle = path.join(ordner, 'q.db');
    const db = new DatabaseSync(quelle);
    db.exec('CREATE TABLE Schema_Status (Revision INT); INSERT INTO Schema_Status VALUES (77)');
    db.close();
    const pfad = schreibe(baueZip([{ name: 'q.db', inhalt: fs.readFileSync(quelle) }]));
    expect(await pruefeSqliteZip(pfad)).toMatchObject({ ok: true, daten: { art: 'zip', revision: 77 } });
    expect((await pruefeDatei(pfad)).fehler).toMatch(/SQLite-Sicherung/);
  });

  it.each([
    ['keine Sicherung', baueZip([{ name: 'a.txt', inhalt: DUMP }]), /keine Sicherung/],
    ['mehrere Sicherungen', baueZip([{ name: 'a.sql', inhalt: DUMP }, { name: 'b.sqlite', inhalt: DUMP }]), /mehrere/],
    ['Kennwortschutz', baueZip([{ name: 'a.sql', inhalt: DUMP, flags: 1 }]), /Kennwort/],
    ['abgeschnitten', baueZip([{ name: 'a.sql', inhalt: DUMP }]).subarray(0, 60), /kein vollständiges/],
  ])('lehnt ab: %s', async (_text, inhalt, muster) => {
    expect((await findeSicherung(schreibe(inhalt))).fehler).toMatch(muster);
  });

  it('erkennt beschädigten Inhalt und lässt nichts Entpacktes liegen', async () => {
    const pfad = schreibe(baueZip([{ name: 'a.sql', inhalt: DUMP, falscheCrc: true }]));
    expect((await pruefeDatei(pfad)).fehler).toMatch(/beschädigt/);
    const { eintrag } = (await findeSicherung(pfad)).daten;
    await expect(entpacke(pfad, eintrag, { tempVerzeichnis: ordner })).rejects.toMatchObject({ code: 'Z_ZIP' });
    expect(fs.readdirSync(ordner)).toEqual(['a.zip']);
  });

  it('liest ein mit dem Programm zip erzeugtes ZIP64-Archiv', async ({ skip }) => {
    fs.writeFileSync(path.join(ordner, 'a.sql'), DUMP);
    try {
      execFileSync('zip', ['-q', '-fz', 'a.zip', 'a.sql'], { cwd: ordner, stdio: 'ignore' });
    } catch {
      return skip(); // Das Programm fehlt.
    }
    expect(await pruefeDatei(path.join(ordner, 'a.zip'))).toMatchObject({ ok: true, daten: { revision: 90 } });
  });
});
