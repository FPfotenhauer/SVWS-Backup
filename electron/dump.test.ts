import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { PassThrough } from 'node:stream';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  baueOptionsdatei,
  baueArgumente,
  dateiname,
  istVollstaendig,
  uebersetzeDumpFehler,
  erzeugeDumpdienst,
} = require('./dump.cjs');

const ZUGANG = { host: 'db.example.de', port: 3306, benutzer: 'sicherung', kennwort: 'ge"he\\im#1', tls: false, zertifikatVertrauen: false };
const ZEIT = new Date(2026, 11, 25, 9, 5, 7);
const VOLLSTAENDIG = '-- MariaDB dump\nCREATE TABLE a (id int);\nINSERT INTO a VALUES (1);\n-- Dump completed\n';

class FakeKind extends EventEmitter {
  stdout = new PassThrough();
  stderr = new PassThrough();
  gekillt = false;
  kill() {
    this.gekillt = true;
    this.stdout.end();
    queueMicrotask(() => this.emit('close', null, 'SIGTERM'));
    return true;
  }
}

type Skript = (kind: FakeKind, args: string[]) => void | Promise<void>;

describe('Optionsdatei und Argumente', () => {
  it('maskiert Sonderzeichen im Kennwort', () => {
    const text = baueOptionsdatei({ ...ZUGANG, kennwort: 'a"b\\c\nd' });
    expect(text).toContain('password="a\\"b\\\\c\\nd"');
  });

  it('erzwingt TCP, damit localhost nicht über den Unix-Socket zu einem anderen Server führt', () => {
    expect(baueOptionsdatei(ZUGANG)).toContain('protocol=tcp');
  });

  it('schaltet TLS je nach Freigabe des Zertifikats', () => {
    expect(baueOptionsdatei(ZUGANG)).toContain('skip-ssl');
    expect(baueOptionsdatei({ ...ZUGANG, tls: true })).toContain('ssl-verify-server-cert=1');
    expect(baueOptionsdatei({ ...ZUGANG, tls: true, zertifikatVertrauen: true })).toContain('ssl-verify-server-cert=0');
  });

  it('setzt --defaults-extra-file zuerst, das Schema hinter `--`, und kein Kennwort', () => {
    const args: string[] = baueArgumente('/tmp/x/client.cnf', 'svws_schule');
    expect(args[0]).toBe('--defaults-extra-file=/tmp/x/client.cnf');
    expect(args.slice(-2)).toEqual(['--', 'svws_schule']);
    expect(args).toEqual(expect.arrayContaining(['--single-transaction', '--routines', '--triggers', '--events', '--hex-blob']));
    expect(args.join(' ')).not.toMatch(/password|kennwort/i);
  });
});

describe('Hilfsfunktionen', () => {
  it('bildet den Dateinamen', () => {
    expect(dateiname('svws_schule', ZEIT, true)).toBe('svws_schule_2026-12-25_090507.sql.gz');
    expect(dateiname('svws_schule', ZEIT, false)).toBe('svws_schule_2026-12-25_090507.sql');
  });

  it('erkennt vollständige Dumps nur an der letzten Zeile', () => {
    expect(istVollstaendig('x\n-- Dump completed\n')).toBe(true);
    expect(istVollstaendig('x\n-- Dump completed on 2026-12-25 09:00:00\n\n')).toBe(true);
    expect(istVollstaendig('-- Dump completed\nINSERT INTO a VALUES (1);\n')).toBe(false);
    expect(istVollstaendig('')).toBe(false);
  });

  it.each([
    ["mariadb-dump: Got error: 1045: Access denied for user 'x'@'h' (using password: YES) when trying to connect", 'Benutzer oder Kennwort sind falsch.'],
    ["mariadb-dump: Got error: 1044: Access denied for user 'x'@'%' to database 'svws'", 'Rechte'],
    ["mariadb-dump: Got error: 1049: Unknown database 'svws'", 'existiert nicht'],
    ["mariadb-dump: Got error: 2002: Can't connect to server", 'Keine Verbindung'],
    ['mariadb-dump: etwas anderes', 'mariadb-dump: etwas anderes'],
  ])('übersetzt Fehler: %s', (stderr, teil) => {
    expect(uebersetzeDumpFehler(stderr, 'geheim')).toContain(teil);
  });

  it('entfernt das Kennwort aus durchgereichten Fehlertexten', () => {
    expect(uebersetzeDumpFehler('mariadb-dump: komisch geheim', 'geheim')).not.toContain('geheim');
  });
});

describe('erzeugeDumpdienst.starten', () => {
  let ziel: string;
  let temp: string;
  let aufrufe: { programm: string; args: string[] }[];

  beforeEach(() => {
    ziel = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-ziel-'));
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-temp-'));
    aufrufe = [];
  });
  afterEach(() => {
    fs.rmSync(ziel, { recursive: true, force: true });
    fs.rmSync(temp, { recursive: true, force: true });
  });

  function dienst(skript: Skript, optionen: Partial<{ sitzung: unknown; dump: string | null; ordner: string | null }> = {}) {
    return erzeugeDumpdienst({
      sitzung: () => ('sitzung' in optionen ? optionen.sitzung : ZUGANG),
      werkzeuge: () => ({ dump: 'dump' in optionen ? optionen.dump : '/usr/bin/mariadb-dump' }),
      zielordner: () => ('ordner' in optionen ? optionen.ordner : ziel),
      jetzt: () => ZEIT,
      revision: async () => 42,
      appVersion: '1.2.3',
      tempVerzeichnis: temp,
      spawn: (programm: string, args: string[]) => {
        aufrufe.push({ programm, args });
        const kind = new FakeKind();
        setImmediate(() => void skript(kind, args));
        return kind;
      },
    });
  }

  const liefert =
    (text: string, code = 0): Skript =>
    (kind) => {
      kind.stdout.write(text);
      kind.stdout.end();
      setImmediate(() => kind.emit('close', code, null));
    };

  it('schreibt einen unkomprimierten Dump atomar und prüft ihn', async () => {
    const r = await dienst(liefert(VOLLSTAENDIG)).starten({ schema: 'svws_schule', komprimieren: false });
    expect(r.ok).toBe(true);
    const datei = path.join(ziel, 'svws_schule', 'svws_schule_2026-12-25_090507.sql');
    expect(r.daten.datei).toBe(datei);
    expect(fs.readFileSync(datei, 'utf8')).toBe(VOLLSTAENDIG);
    expect(r.daten.bytes).toBe(Buffer.byteLength(VOLLSTAENDIG));
    expect(r.daten.sha256).toBe(crypto.createHash('sha256').update(VOLLSTAENDIG).digest('hex'));
    expect(fs.readdirSync(ziel)).toEqual(['svws_schule']);
    expect(fs.readdirSync(path.join(ziel, 'svws_schule')).sort()).toEqual(['svws_schule_2026-12-25_090507.sql', 'svws_schule_2026-12-25_090507.sql.meta.json']);
    const meta = JSON.parse(fs.readFileSync(`${datei}.meta.json`, 'utf8'));
    expect(meta).toMatchObject({
      version: 1,
      schema: 'svws_schule',
      zeitpunkt: ZEIT.toISOString(),
      format: 'sql',
      art: 'sicherung',
      revision: 42,
      benutzer: 'sicherung',
      datenbank: 'db.example.de:3306',
      bytes: Buffer.byteLength(VOLLSTAENDIG),
      sha256: r.daten.sha256,
    });
    expect(JSON.stringify(meta)).not.toContain(ZUGANG.kennwort);
    if (process.platform !== 'win32') expect(fs.statSync(datei).mode & 0o777).toBe(0o600);
  });

  it('komprimiert mit gzip; Prüfsumme gilt für die Datei', async () => {
    const r = await dienst(liefert(VOLLSTAENDIG)).starten({ schema: 'svws_schule', komprimieren: true });
    expect(r.ok).toBe(true);
    const roh = fs.readFileSync(r.daten.datei);
    expect(r.daten.datei.endsWith('.sql.gz')).toBe(true);
    expect(zlib.gunzipSync(roh).toString('utf8')).toBe(VOLLSTAENDIG);
    expect(r.daten.sha256).toBe(crypto.createHash('sha256').update(roh).digest('hex'));
    expect(r.daten.bytes).toBe(roh.length);
    expect(r.daten.bytesUnkomprimiert).toBe(Buffer.byteLength(VOLLSTAENDIG));
  });

  it('übergibt das Kennwort nur über die Optionsdatei und löscht sie danach', async () => {
    let inhalt = '';
    const r = await dienst((kind, args) => {
      const datei = args[0].replace('--defaults-extra-file=', '');
      inhalt = fs.readFileSync(datei, 'utf8');
      return liefert(VOLLSTAENDIG)(kind, args);
    }).starten({ schema: 'svws_schule' });
    expect(r.ok).toBe(true);
    expect(inhalt).toContain('password="ge\\"he\\\\im#1"');
    expect(aufrufe[0].args.join(' ')).not.toContain(ZUGANG.kennwort);
    expect(aufrufe[0].args.join(' ')).not.toContain('im#1');
    expect(fs.readdirSync(temp)).toEqual([]);
  });

  it('verwirft einen Dump ohne Schlusszeile, auch bei Exitcode 0', async () => {
    const r = await dienst(liefert('-- MariaDB dump\nCREATE TABLE a (id int);\n')).starten({ schema: 'svws_schule' });
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain('unvollständig');
    expect(fs.readdirSync(ziel)).toEqual([]);
    expect(fs.readdirSync(temp)).toEqual([]);
  });

  it('meldet Fehler des Programms ohne Kennwort und hinterlässt keine Datei', async () => {
    const r = await dienst((kind) => {
      kind.stderr.write("mariadb-dump: Got error: 1045: Access denied for user 'sicherung'@'h' (using password: YES)\n");
      kind.stdout.end();
      setImmediate(() => kind.emit('close', 2, null));
    }).starten({ schema: 'svws_schule' });
    expect(r).toEqual({ ok: false, fehler: 'Benutzer oder Kennwort sind falsch.' });
    expect(fs.readdirSync(ziel)).toEqual([]);
    expect(fs.readdirSync(temp)).toEqual([]);
  });

  it('bricht ab und entfernt die Teildatei', async () => {
    const d = dienst((kind) => {
      kind.stdout.write('-- MariaDB dump\n');
      // läuft weiter, bis abgebrochen wird
    });
    const lauf = d.starten({ schema: 'svws_schule' });
    await new Promise((r) => setTimeout(r, 50));
    expect(d.istBeschaeftigt()).toBe(true);
    d.abbrechen();
    const r = await lauf;
    expect(r).toMatchObject({ ok: false, abgebrochen: true });
    expect(fs.readdirSync(ziel)).toEqual([]);
    expect(fs.readdirSync(temp)).toEqual([]);
    expect(d.istBeschaeftigt()).toBe(false);
  });

  it('überschreibt nie eine vorhandene Datei', async () => {
    const vorhanden = path.join(ziel, 'svws_schule', 'svws_schule_2026-12-25_090507.sql');
    fs.mkdirSync(path.dirname(vorhanden));
    fs.writeFileSync(vorhanden, 'ALT');
    const r = await dienst(liefert(VOLLSTAENDIG)).starten({ schema: 'svws_schule', komprimieren: false });
    expect(r.ok).toBe(true);
    expect(r.daten.datei).toBe(path.join(ziel, 'svws_schule', 'svws_schule_2026-12-25_090507-2.sql'));
    expect(fs.readFileSync(vorhanden, 'utf8')).toBe('ALT');
  });

  it('lässt keinen zweiten Vorgang gleichzeitig zu', async () => {
    const d = dienst(() => undefined);
    const erster = d.starten({ schema: 'svws_schule' });
    await new Promise((r) => setTimeout(r, 20));
    expect(await d.starten({ schema: 'svws_schule' })).toEqual({ ok: false, fehler: 'Es läuft bereits ein Vorgang.' });
    d.abbrechen();
    await erster;
  });

  it('meldet einen nicht startbaren Prozess', async () => {
    const r = await dienst((kind) => {
      kind.stdout.destroy();
      kind.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }));
    }).starten({ schema: 'svws_schule' });
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain('konnte nicht gestartet werden');
    expect(fs.readdirSync(ziel)).toEqual([]);
  });

  it.each([
    ['ein Optionsargument als Schema', { schema: '--all-databases' }, {}, 'Ungültiger Schemaname.'],
    ['ein Schema mit Pfadanteil', { schema: '../x' }, {}, 'Ungültiger Schemaname.'],
    ['fehlende Anmeldung', { schema: 'svws_schule' }, { sitzung: null }, 'Nicht angemeldet.'],
    ['fehlendes mariadb-dump', { schema: 'svws_schule' }, { dump: null }, 'nicht gefunden'],
    ['fehlenden Zielordner', { schema: 'svws_schule' }, { ordner: null }, 'Zielordner'],
    ['nicht vorhandenen Zielordner', { schema: 'svws_schule' }, { ordner: '/gibt/es/nicht' }, 'Zielordner'],
  ])('lehnt %s ab, ohne einen Prozess zu starten', async (_name, eingabe, optionen, teil) => {
    const r = await dienst(liefert(VOLLSTAENDIG), optionen).starten(eingabe);
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain(teil);
    expect(aufrufe).toEqual([]);
  });

  it('meldet Fortschritt', async () => {
    const meldungen: { bytesGelesen: number }[] = [];
    await dienst(liefert(VOLLSTAENDIG)).starten({ schema: 'svws_schule', onFortschritt: (p: { bytesGelesen: number }) => meldungen.push(p) });
    expect(meldungen.at(-1)?.bytesGelesen).toBe(Buffer.byteLength(VOLLSTAENDIG));
  });
});
