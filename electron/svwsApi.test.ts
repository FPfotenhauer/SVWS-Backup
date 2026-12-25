import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const {
  exportPfad,
  pruefeServerUrl,
  uebersetzeHttpFehler,
  uebersetzeNetzfehler,
  istSqliteKopf,
  sqliteDateiname,
  erzeugeSqlitedienst,
} = require('./svwsApi.cjs');
const { erzeugeEinstellungen } = require('./einstellungen.cjs');

const SQLITE = Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), crypto.randomBytes(200_000)]);
const KENNWORT = 'geheim-Kennwort-123';

describe('Serveradresse', () => {
  it('akzeptiert http(s) und entfernt den Schrägstrich am Ende', () => {
    expect(pruefeServerUrl(' https://svws.example.de:8443/ ').daten.url).toBe('https://svws.example.de:8443');
    expect(pruefeServerUrl('http://localhost:8080/svws/').daten.url).toBe('http://localhost:8080/svws');
  });
  it('warnt vor unverschlüsseltem http nur außerhalb von localhost', () => {
    expect(pruefeServerUrl('http://svws.example.de').daten.unverschluesselt).toBe(true);
    expect(pruefeServerUrl('http://localhost:8080').daten.unverschluesselt).toBe(false);
    expect(pruefeServerUrl('https://svws.example.de').daten.unverschluesselt).toBe(false);
  });
  it.each(['', 'svws.example.de', 'ftp://x', 'https://u:p@x', 'https://x?a=1', 'https://x#a', 'javascript:alert(1)'])('lehnt %j ab', (eingabe) => {
    expect(pruefeServerUrl(eingabe).ok).toBe(false);
  });
});

describe('Pfade und Meldungen', () => {
  it('maskiert den Schemanamen im Pfad', () => {
    expect(exportPfad('svws_a')).toBe('/api/schema/export/svws_a/sqlite');
    expect(exportPfad('a/../b')).toBe('/api/schema/export/a%2F..%2Fb/sqlite');
  });
  it('übersetzt Statuscodes', () => {
    expect(uebersetzeHttpFehler(401, '')).toMatch(/Anmeldung abgelehnt/);
    expect(uebersetzeHttpFehler(403, '')).toMatch(/Berechtigung/);
    expect(uebersetzeHttpFehler(404, '')).toMatch(/404/);
    expect(uebersetzeHttpFehler(302, '')).toMatch(/Weiterleitung/);
    expect(uebersetzeHttpFehler(500, 'Boom')).toMatch(/\(Boom\)/);
  });
  it('entfernt das Kennwort und HTML aus Serverantworten', () => {
    expect(uebersetzeHttpFehler(500, `Fehler ${KENNWORT}`, KENNWORT)).not.toContain(KENNWORT);
    expect(uebersetzeHttpFehler(500, '<html>x</html>')).not.toContain('<html>');
  });
  it('übersetzt Netzfehler', () => {
    expect(uebersetzeNetzfehler({ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' })).toMatch(/Zertifikat/);
    expect(uebersetzeNetzfehler({ code: 'ECONNREFUSED' })).toMatch(/nicht erreichbar/);
    expect(uebersetzeNetzfehler({ code: 'ENOTFOUND' })).toMatch(/nicht gefunden/);
  });
  it('erkennt SQLite-Dateien und bildet Dateinamen', () => {
    expect(istSqliteKopf(SQLITE.subarray(0, 16))).toBe(true);
    expect(istSqliteKopf(Buffer.from('{"fehler":true}'))).toBe(false);
    expect(sqliteDateiname('svws_a', new Date(2026, 11, 25, 9, 5, 7))).toBe('svws_a_2026-12-25_090507.sqlite');
  });
});

describe('Einstellungen: Serveradresse', () => {
  let ordner: string;
  beforeEach(() => (ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-srv-'))));
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));

  it('nutzt die Voreinstellung, bis eine Adresse gespeichert wird; die Freigabe hängt an der Adresse', () => {
    const datei = path.join(ordner, 'e.json');
    const e = erzeugeEinstellungen(datei, { serverVoreinstellung: 'https://dev:8443' });
    expect(e.serverUrl()).toBe('https://dev:8443');
    expect(e.istServerVoreinstellung()).toBe(true);
    e.setzeServer({ url: 'https://prod:8443', selbstsigniertFuer: 'https://prod:8443' });
    expect(e.serverUrl()).toBe('https://prod:8443');
    expect(e.istServerVoreinstellung()).toBe(false);
    expect(e.selbstsigniertFuer()).toBe('https://prod:8443');
    e.setzeServer({ url: 'https://prod:8443', selbstsigniertFuer: null });
    expect(e.selbstsigniertFuer()).toBeNull();
  });
});

describe('SQLite-Sicherung', () => {
  let ordner: string;
  let server: http.Server;
  let basis: string;
  let verhalten: (req: http.IncomingMessage, res: http.ServerResponse) => void;
  let anfragen: http.IncomingMessage[];

  beforeEach(async () => {
    ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-sqlite-'));
    anfragen = [];
    verhalten = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/vnd.sqlite3', 'Content-Length': SQLITE.length });
      res.end(SQLITE);
    };
    server = http.createServer((req, res) => {
      anfragen.push(req);
      verhalten(req, res);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(ordner, { recursive: true, force: true });
  });

  const dienst = (extra: object = {}) =>
    erzeugeSqlitedienst({
      sitzung: () => ({ benutzer: 'sichern', kennwort: KENNWORT }),
      zielordner: () => ordner,
      server: () => ({ url: basis, selbstsigniert: false }),
      jetzt: () => new Date(2026, 11, 25, 10, 0, 0),
      ...extra,
    });
  const dateien = () => fs.readdirSync(ordner);

  it('lädt die Sicherung, prüft sie und legt sie ab', async () => {
    const meldungen: number[] = [];
    const e = await dienst().starten({ schema: 'svws_a', onFortschritt: (f: { bytesGelesen: number }) => meldungen.push(f.bytesGelesen) });
    expect(e.ok).toBe(true);
    expect(path.basename(e.daten.datei)).toBe('svws_a_2026-12-25_100000.sqlite');
    expect(fs.readFileSync(e.daten.datei).equals(SQLITE)).toBe(true);
    expect(e.daten.bytes).toBe(SQLITE.length);
    expect(e.daten.sha256).toBe(crypto.createHash('sha256').update(SQLITE).digest('hex'));
    expect(dateien()).toEqual(['svws_a']);
    expect(fs.readdirSync(path.join(ordner, 'svws_a')).sort()).toEqual(['svws_a_2026-12-25_100000.sqlite', 'svws_a_2026-12-25_100000.sqlite.meta.json']);
    const meta = JSON.parse(fs.readFileSync(`${e.daten.datei}.meta.json`, 'utf8'));
    expect(meta).toMatchObject({ schema: 'svws_a', format: 'sqlite', art: 'sicherung', benutzer: 'sichern', server: basis, bytes: SQLITE.length, sha256: e.daten.sha256 });
    expect(JSON.stringify(meta)).not.toContain(KENNWORT);
    expect(meldungen.at(-1)).toBe(SQLITE.length);
    if (process.platform !== 'win32') expect(fs.statSync(e.daten.datei).mode & 0o777).toBe(0o600);
  });

  it('sendet Basic-Auth und Accept und ruft den richtigen Pfad auf', async () => {
    await dienst().starten({ schema: 'svws_a' });
    const req = anfragen[0];
    expect(req.method).toBe('GET');
    expect(req.url).toBe('/api/schema/export/svws_a/sqlite');
    expect(req.headers.accept).toBe('application/vnd.sqlite3');
    expect(req.headers.authorization).toBe(`Basic ${Buffer.from(`sichern:${KENNWORT}`).toString('base64')}`);
  });

  it('überschreibt keine vorhandene Datei', async () => {
    const d = dienst();
    await d.starten({ schema: 'svws_a' });
    const zweite = await d.starten({ schema: 'svws_a' });
    expect(path.basename(zweite.daten.datei)).toBe('svws_a_2026-12-25_100000-2.sqlite');
    expect(fs.readdirSync(path.join(ordner, 'svws_a')).filter((n) => !n.endsWith('.meta.json'))).toHaveLength(2);
  });

  it('schreibt die Revision aus der SVWS-Schemaliste in die Metadaten', async () => {
    verhalten = (req, res) => {
      if (req.url === '/api/schema/liste/svws') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ name: 'svws_a', isSVWS: true, revision: 42 }]));
        return;
      }
      res.writeHead(200, { 'Content-Length': SQLITE.length });
      res.end(SQLITE);
    };
    const e = await dienst().starten({ schema: 'svws_a', zip: false });
    expect(JSON.parse(fs.readFileSync(`${e.daten.datei}.meta.json`, 'utf8')).revision).toBe(42);
  });

  it.each([
    [401, /Anmeldung abgelehnt/],
    [403, /Berechtigung/],
    [404, /404/],
    [500, /Fehler \(500\)/],
  ])('übersetzt Status %i und hinterlässt keine Datei', async (status, muster) => {
    verhalten = (_req, res) => {
      res.writeHead(status);
      res.end(`Antwort mit ${KENNWORT}`);
    };
    const e = await dienst().starten({ schema: 'svws_a' });
    expect(e.ok).toBe(false);
    expect(e.fehler).toMatch(muster);
    expect(e.fehler).not.toContain(KENNWORT);
    expect(dateien()).toEqual([]);
  });

  it('folgt keiner Weiterleitung', async () => {
    verhalten = (_req, res) => {
      res.writeHead(302, { Location: 'http://anderer.example/' });
      res.end();
    };
    const e = await dienst().starten({ schema: 'svws_a' });
    expect(e.fehler).toMatch(/Weiterleitung/);
    expect(anfragen).toHaveLength(1);
  });

  it('verwirft eine Antwort, die keine SQLite-Datenbank ist', async () => {
    verhalten = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"fehler":"nein"}');
    };
    const e = await dienst().starten({ schema: 'svws_a' });
    expect(e.fehler).toMatch(/keine SQLite/);
    expect(dateien()).toEqual([]);
  });

  it('verwirft eine abgebrochene Übertragung', async () => {
    verhalten = (req, res) => {
      res.writeHead(200, { 'Content-Length': SQLITE.length });
      res.write(SQLITE.subarray(0, 50_000));
      setTimeout(() => req.socket.destroy(), 20);
    };
    const e = await dienst().starten({ schema: 'svws_a' });
    expect(e.ok).toBe(false);
    expect(e.fehler).toMatch(/unterbrochen|unvollständig/);
    expect(dateien()).toEqual([]);
  });

  it('bricht auf Wunsch ab und räumt auf', async () => {
    verhalten = (_req, res) => {
      res.writeHead(200, { 'Content-Length': SQLITE.length });
      res.write(SQLITE.subarray(0, 1000));
    };
    const d = dienst();
    const lauf = d.starten({ schema: 'svws_a' });
    await new Promise((r) => setTimeout(r, 150));
    expect(d.istBeschaeftigt()).toBe(true);
    d.abbrechen();
    const e = await lauf;
    expect(e).toMatchObject({ ok: false, abgebrochen: true });
    expect(dateien()).toEqual([]);
    expect(d.istBeschaeftigt()).toBe(false);
  });

  it('bricht ab, solange der Server noch nichts sendet', async () => {
    verhalten = () => undefined;
    const d = dienst();
    const lauf = d.starten({ schema: 'svws_a' });
    await new Promise((r) => setTimeout(r, 100));
    d.abbrechen();
    expect(await lauf).toMatchObject({ ok: false, abgebrochen: true });
  });

  it('meldet einen Leerlauf-Timeout', async () => {
    verhalten = () => undefined;
    const e = await dienst({ leerlaufMs: 100 }).starten({ schema: 'svws_a' });
    expect(e.fehler).toMatch(/Zeitüberschreitung/);
  });

  it('meldet einen nicht erreichbaren Server', async () => {
    const e = await dienst({ server: () => ({ url: 'http://127.0.0.1:1', selbstsigniert: false }) }).starten({ schema: 'svws_a' });
    expect(e.fehler).toMatch(/nicht erreichbar/);
  });

  it('lehnt unzulässige Eingaben vor jedem Netzzugriff ab', async () => {
    expect((await dienst().starten({ schema: '../x' })).fehler).toMatch(/Schemaname/);
    expect((await dienst().starten({ schema: 'a b' })).ok).toBe(false);
    expect((await dienst({ sitzung: () => null }).starten({ schema: 'svws_a' })).fehler).toMatch(/Nicht angemeldet/);
    expect((await dienst({ server: () => ({ url: null, selbstsigniert: false }) }).starten({ schema: 'svws_a' })).fehler).toMatch(/Adresse des SVWS-Servers/);
    expect((await dienst({ zielordner: () => null }).starten({ schema: 'svws_a' })).fehler).toMatch(/Sicherungsordner/);
    expect(anfragen).toHaveLength(0);
  });

  it('lässt nur einen Vorgang gleichzeitig zu', async () => {
    verhalten = () => undefined;
    const d = dienst();
    const erster = d.starten({ schema: 'svws_a' });
    await new Promise((r) => setTimeout(r, 50));
    expect((await d.starten({ schema: 'svws_b' })).fehler).toMatch(/bereits ein Vorgang/);
    d.abbrechen();
    await erster;
  });
});

describe('ZIP-Export', () => {
  let ordner: string;
  let server: http.Server;
  let basis: string;
  let anfragen: http.IncomingMessage[];
  let antwort: Buffer;
  beforeEach(async () => {
    ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-zip-'));
    anfragen = [];
    antwort = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), crypto.randomBytes(20_000)]);
    server = http.createServer((req, res) => {
      anfragen.push(req);
      res.writeHead(200, { 'Content-Length': antwort.length });
      res.end(antwort);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(ordner, { recursive: true, force: true });
  });
  const dienst = () =>
    erzeugeSqlitedienst({
      sitzung: () => ({ benutzer: 'u', kennwort: 'k' }),
      zielordner: () => ordner,
      server: () => ({ url: basis, selbstsigniert: false }),
      jetzt: () => new Date(2026, 11, 25, 10, 0, 0),
    });

  it('ruft den ZIP-Endpunkt auf und legt eine .zip-Datei ab', async () => {
    expect(exportPfad('svws_a', true)).toBe('/api/schema/export/svws_a/zip');
    expect(sqliteDateiname('svws_a', new Date(2026, 11, 25, 9, 5, 7), true)).toBe('svws_a_2026-12-25_090507.zip');
    const e = await dienst().starten({ schema: 'svws_a', zip: true });
    expect(e.ok).toBe(true);
    expect(anfragen[0].url).toBe('/api/schema/export/svws_a/zip');
    expect(anfragen[0].headers.accept).toBe('application/zip');
    expect(path.basename(e.daten.datei)).toBe('svws_a_2026-12-25_100000.zip');
    expect(fs.readFileSync(e.daten.datei).equals(antwort)).toBe(true);
  });

  it('verwirft eine Antwort, die kein ZIP ist', async () => {
    antwort = Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), Buffer.alloc(100)]);
    const e = await dienst().starten({ schema: 'svws_a', zip: true });
    expect(e.fehler).toMatch(/kein ZIP/);
    expect(fs.readdirSync(ordner)).toEqual([]);
  });
});

describe('Liste der SVWS-Schemas', () => {
  const { leseSchemaliste } = require('./svwsApi.cjs');
  it('liest Name und Revision und verwirft Unbrauchbares', () => {
    const liste = leseSchemaliste(
      JSON.stringify([
        { name: 'svws_a', username: 'x', isSVWS: true, revision: 42, isTainted: false, isInConfig: true, isDeactivated: false },
        { name: 'svws_b', isSVWS: true, revision: -1, isTainted: true, isInConfig: false, isDeactivated: true },
        { name: 'fremd', isSVWS: false, revision: -1 },
        { isSVWS: true },
        null,
      ]),
    );
    expect(liste).toEqual([
      { name: 'svws_a', revision: 42, verdorben: false, inKonfiguration: true, deaktiviert: false },
      { name: 'svws_b', revision: null, verdorben: true, inKonfiguration: false, deaktiviert: true },
    ]);
    expect(leseSchemaliste('kein json')).toBeNull();
    expect(leseSchemaliste('{"a":1}')).toBeNull();
  });
});

describe('Abfrage der SVWS-Schemas', () => {
  let server: http.Server;
  let basis: string;
  let verhalten: (req: http.IncomingMessage, res: http.ServerResponse) => void;
  let anfragen: http.IncomingMessage[];
  beforeEach(async () => {
    anfragen = [];
    verhalten = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ name: 'svws_a', isSVWS: true, revision: 7 }]));
    };
    server = http.createServer((req, res) => {
      anfragen.push(req);
      verhalten(req, res);
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    basis = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  const dienst = (extra: object = {}) =>
    erzeugeSqlitedienst({
      sitzung: () => ({ benutzer: 'root', kennwort: KENNWORT }),
      zielordner: () => null,
      server: () => ({ url: basis, selbstsigniert: false }),
      ...extra,
    });

  it('ruft die Liste mit Basic Auth ab', async () => {
    const r = await dienst().svwsSchemata();
    expect(r).toEqual({ ok: true, daten: [{ name: 'svws_a', revision: 7, verdorben: false, inKonfiguration: false, deaktiviert: false }] });
    expect(anfragen[0].url).toBe('/api/schema/liste/svws');
    expect(anfragen[0].headers.accept).toBe('application/json');
    expect(anfragen[0].headers.authorization).toBe(`Basic ${Buffer.from(`root:${KENNWORT}`).toString('base64')}`);
  });
  it('meldet 403 verständlich und ohne Kennwort', async () => {
    verhalten = (_req, res) => {
      res.writeHead(403);
      res.end(KENNWORT);
    };
    const r = await dienst().svwsSchemata();
    expect(r.ok).toBe(false);
    expect(r.fehler).toMatch(/root-Rechte/);
    expect(r.fehler).not.toContain(KENNWORT);
  });
  it('kennzeichnet eine fehlende Serveradresse', async () => {
    const r = await dienst({ server: () => ({ url: null, selbstsigniert: false }) }).svwsSchemata();
    expect(r).toMatchObject({ ok: false, keineAdresse: true });
    expect(anfragen).toHaveLength(0);
  });
  it('lehnt Nicht-JSON ab und verlangt eine Anmeldung', async () => {
    verhalten = (_req, res) => {
      res.writeHead(200);
      res.end('<html>');
    };
    expect((await dienst().svwsSchemata()).fehler).toMatch(/keine Schemaliste/);
    expect((await dienst({ sitzung: () => null }).svwsSchemata()).fehler).toMatch(/Nicht angemeldet/);
  });
});
