import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { erzeugeSqlitedienst, pruefeSqliteDatei, pruefeSchemaBenutzer, istSqliteSicherung, schemaAusSqliteDateiname, importPfad, uebersetzeImportFehler } =
  require('./svwsApi.cjs');

const SQLITE = Buffer.concat([Buffer.from('SQLite format 3\0', 'latin1'), crypto.randomBytes(150_000)]);
const KENNWORT = 'root-Kennwort-123';
const SCHEMA_KENNWORT = 'Schema-Geheim-456';

interface Anfrage {
  method?: string;
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
}

describe('Hilfsfunktionen', () => {
  it('erkennt Importdateien und leitet den Schemanamen ab', () => {
    expect(istSqliteSicherung('a.sqlite')).toBe(true);
    expect(istSqliteSicherung('a.ZIP')).toBe(true);
    expect(istSqliteSicherung('a.sql.gz')).toBe(false);
    expect(schemaAusSqliteDateiname('svws_a_2026-12-25_090507.sqlite')).toBe('svws_a');
    expect(schemaAusSqliteDateiname('irgendwas.sqlite')).toBeNull();
    expect(importPfad('a/b')).toBe('/api/schema/root/import/sqlite/a%2Fb');
  });
  it('prüft den Schema-Administrator', () => {
    expect(pruefeSchemaBenutzer('SVWSAdmin', 'x').ok).toBe(true);
    expect(pruefeSchemaBenutzer('root', 'x').ok).toBe(false);
    expect(pruefeSchemaBenutzer('ROOT', 'x').ok).toBe(false);
    expect(pruefeSchemaBenutzer('', 'x').ok).toBe(false);
    expect(pruefeSchemaBenutzer('a b', 'x').ok).toBe(false);
    expect(pruefeSchemaBenutzer('admin', '').ok).toBe(false);
    expect(pruefeSchemaBenutzer('admin', 'a\nb').ok).toBe(false);
  });
  it('übersetzt Importfehler und entfernt Kennwörter', () => {
    const log = { erfolg: false, log: [`-> Import fehlgeschlagen! (Zugang ${KENNWORT} ${SCHEMA_KENNWORT})`] };
    const text = uebersetzeImportFehler(500, log, KENNWORT, SCHEMA_KENNWORT);
    expect(text).toMatch(/fehlgeschlagen/);
    expect(text).not.toContain(KENNWORT);
    expect(text).not.toContain(SCHEMA_KENNWORT);
    expect(uebersetzeImportFehler(403, { log: [] }, KENNWORT)).toMatch(/root-Rechte/);
    expect(uebersetzeImportFehler(400, { log: [] }, KENNWORT)).toMatch(/nichts verändert/);
  });
});

describe('Dateiprüfung', () => {
  let ordner: string;
  beforeEach(() => (ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-imp-'))));
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));
  const schreibe = (name: string, inhalt: Buffer | string) => {
    const p = path.join(ordner, name);
    fs.writeFileSync(p, inhalt);
    return p;
  };

  it('akzeptiert SQLite und ZIP, lehnt anderes ab', async () => {
    expect((await pruefeSqliteDatei(schreibe('a.sqlite', SQLITE))).daten.art).toBe('sqlite');
    expect((await pruefeSqliteDatei(schreibe('b.zip', Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(100)])))).daten.art).toBe('zip');
    expect((await pruefeSqliteDatei(schreibe('c.sqlite', 'kein sqlite'))).ok).toBe(false);
    expect((await pruefeSqliteDatei(schreibe('d.sqlite', ''))).ok).toBe(false);
    expect((await pruefeSqliteDatei(schreibe('e.txt', SQLITE))).ok).toBe(false);
    expect((await pruefeSqliteDatei(path.join(ordner, 'fehlt.sqlite'))).ok).toBe(false);
  });
});

describe('SQLite-Restore über die API', () => {
  let ordner: string;
  let server: http.Server;
  let basis: string;
  let anfragen: Anfrage[];
  let verhalten: (a: Anfrage, res: http.ServerResponse, req: http.IncomingMessage) => void;
  let existiert: boolean;
  let geloescht: string[];
  let quelle: string;

  beforeEach(async () => {
    ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-imp-'));
    quelle = path.join(ordner, 'quelle.sqlite');
    fs.writeFileSync(quelle, SQLITE);
    anfragen = [];
    existiert = false;
    geloescht = [];
    verhalten = (a, res) => {
      if (a.method === 'GET') {
        res.writeHead(200, { 'Content-Length': SQLITE.length });
        res.end(SQLITE);
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, log: ['Import abgeschlossen.'] }));
      }
    };
    server = http.createServer((req, res) => {
      const teile: Buffer[] = [];
      req.on('data', (t) => teile.push(t));
      req.on('end', () => {
        const a = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(teile) };
        anfragen.push(a);
        verhalten(a, res, req);
      });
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
      sitzung: () => ({ benutzer: 'root', kennwort: KENNWORT }),
      zielordner: () => path.join(ordner, 'ablage'),
      server: () => ({ url: basis, selbstsigniert: false }),
      verbindung: {
        schemaInfo: async () => ({ ok: true, daten: { existiert, tabellen: 3, bytes: 1, geaendert: null } }),
        schemaLoeschen: async (s: string) => {
          geloescht.push(s);
          return { ok: true, daten: {} };
        },
      },
      jetzt: () => new Date(2026, 11, 25, 10, 0, 0),
      ...extra,
    });
  const eingabe = (extra: object = {}) => ({
    quelle,
    art: 'neu',
    schema: 'svws_neu',
    schemaBenutzer: 'SVWSAdmin',
    schemaKennwort: SCHEMA_KENNWORT,
    ...extra,
  });
  beforeEach(() => fs.mkdirSync(path.join(ordner, 'ablage')));

  /** Zerlegt den multipart-Körper in Felder und Dateiinhalt. */
  function zerlege(a: Anfrage) {
    const boundary = /boundary=(.+)$/.exec(String(a.headers['content-type']))![1];
    const teile = a.body.toString('latin1').split(`--${boundary}`).slice(1, -1);
    const felder: Record<string, string> = {};
    let datei: Buffer | null = null;
    for (const t of teile) {
      const name = /name="([^"]+)"/.exec(t)![1];
      const start = t.indexOf('\r\n\r\n') + 4;
      const inhalt = t.slice(start, t.length - 2);
      if (name === 'database') datei = Buffer.from(inhalt, 'latin1');
      else felder[name] = Buffer.from(inhalt, 'latin1').toString('utf8');
    }
    return { felder, datei, boundary };
  }

  it('lädt die Datei als multipart hoch und meldet Erfolg', async () => {
    const phasen: string[] = [];
    const e = await dienst().importieren(eingabe({ onFortschritt: (f: { phase: string }) => phasen.push(f.phase) }));
    expect(e).toMatchObject({ ok: true, daten: { schema: 'svws_neu', art: 'neu', bytes: SQLITE.length, sicherung: null } });
    expect(anfragen).toHaveLength(1);
    const a = anfragen[0];
    expect(a.method).toBe('POST');
    expect(a.url).toBe('/api/schema/root/import/sqlite/svws_neu');
    expect(a.headers.authorization).toBe(`Basic ${Buffer.from(`root:${KENNWORT}`).toString('base64')}`);
    expect(Number(a.headers['content-length'])).toBe(a.body.length);
    const { felder, datei } = zerlege(a);
    expect(felder).toEqual({ schemaUsername: 'SVWSAdmin', schemaUserPassword: SCHEMA_KENNWORT });
    expect(datei!.equals(SQLITE)).toBe(true);
    expect(phasen).toContain('pruefen');
    expect(phasen).toContain('einspielen');
  });

  it('nimmt auch ein ZIP an', async () => {
    const zip = path.join(ordner, 'b.zip');
    const inhalt = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), crypto.randomBytes(5000)]);
    fs.writeFileSync(zip, inhalt);
    const e = await dienst().importieren(eingabe({ quelle: zip }));
    expect(e.ok).toBe(true);
    expect(zerlege(anfragen[0]).datei!.equals(inhalt)).toBe(true);
  });

  it('verweigert ein neues Schema mit vorhandenem Namen, ohne den Server zu rufen', async () => {
    existiert = true;
    const e = await dienst().importieren(eingabe());
    expect(e.ok).toBe(false);
    expect(e.fehler).toMatch(/existiert bereits/);
    expect(anfragen).toHaveLength(0);
  });

  it('verlangt zum Ersetzen die Bestätigung und ein vorhandenes Schema', async () => {
    existiert = true;
    expect((await dienst().importieren(eingabe({ art: 'ersetzen', bestaetigung: 'falsch' }))).fehler).toMatch(/Bestätigung/);
    existiert = false;
    expect((await dienst().importieren(eingabe({ art: 'ersetzen', bestaetigung: 'svws_neu' }))).fehler).toMatch(/existiert nicht/);
    expect(anfragen).toHaveLength(0);
  });

  it('legt beim Ersetzen zuerst eine Sicherheitssicherung an', async () => {
    existiert = true;
    const e = await dienst().importieren(eingabe({ art: 'ersetzen', bestaetigung: 'svws_neu' }));
    expect(e.ok).toBe(true);
    expect(anfragen.filter((a) => a.url !== '/api/schema/liste/svws').map((a) => a.method)).toEqual(['GET', 'POST']);
    expect(anfragen[0].url).toBe('/api/schema/export/svws_neu/sqlite');
    expect(path.dirname(e.daten.sicherung)).toBe(path.join(ordner, 'ablage', 'svws_neu'));
    expect(JSON.parse(fs.readFileSync(`${e.daten.sicherung}.meta.json`, 'utf8')).art).toBe('sicherheitssicherung');
    expect(path.basename(e.daten.sicherung)).toBe('svws_neu_2026-12-25_100000.sqlite');
    expect(fs.readFileSync(e.daten.sicherung).equals(SQLITE)).toBe(true);
  });

  it('ersetzt nicht, wenn die Sicherheitssicherung fehlschlägt', async () => {
    existiert = true;
    verhalten = (_a, res) => {
      res.writeHead(500);
      res.end('kaputt');
    };
    const e = await dienst().importieren(eingabe({ art: 'ersetzen', bestaetigung: 'svws_neu' }));
    expect(e.ok).toBe(false);
    expect(e.fehler).toMatch(/Sicherheitssicherung.*nichts verändert/);
    expect(e.schemaUnvollstaendig).toBeUndefined();
    expect(anfragen.map((a) => a.method)).toEqual(['GET']);
  });

  it('kann die Sicherheitssicherung auf Wunsch weglassen', async () => {
    existiert = true;
    const e = await dienst().importieren(eingabe({ art: 'ersetzen', bestaetigung: 'svws_neu', sicherheitssicherung: false }));
    expect(e.ok).toBe(true);
    expect(anfragen.map((a) => a.method)).toEqual(['POST']);
  });

  it('meldet einen Importfehler des Servers mit Log, ohne Kennwörter', async () => {
    verhalten = (_a, res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, log: ['Importiere ...', `-> Import fehlgeschlagen! (Fehler beim Anlegen, ${SCHEMA_KENNWORT} ${KENNWORT})`] }));
    };
    const d = dienst();
    const e = await d.importieren(eingabe());
    expect(e.ok).toBe(false);
    expect(e.fehler).toMatch(/Import fehlgeschlagen/);
    expect(e.fehler).not.toContain(KENNWORT);
    expect(e.fehler).not.toContain(SCHEMA_KENNWORT);
    expect(e).toMatchObject({ schemaUnvollstaendig: true, schema: 'svws_neu', neuAngelegt: true });
    // das neu angelegte Schema darf gelöscht werden, ein fremdes nicht
    expect((await d.loescheAngelegtesSchema('anderes')).ok).toBe(false);
    expect((await d.loescheAngelegtesSchema('svws_neu')).ok).toBe(true);
    expect(geloescht).toEqual(['svws_neu']);
    expect((await d.loescheAngelegtesSchema('svws_neu')).ok).toBe(false);
  });

  it.each([
    [400, /Schemanamen ab/],
    [403, /root-Rechte/],
    [401, /Anmeldung abgelehnt/],
  ])('Status %i: nichts verändert, kein unvollständiges Schema', async (status, muster) => {
    verhalten = (_a, res) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, log: [] }));
    };
    const e = await dienst().importieren(eingabe());
    expect(e.fehler).toMatch(muster);
    expect(e.schemaUnvollstaendig).toBeUndefined();
  });

  it('markiert beim Ersetzen das Schema als unvollständig und nennt die Sicherung', async () => {
    existiert = true;
    verhalten = (a, res) => {
      if (a.method === 'GET') {
        res.writeHead(200, { 'Content-Length': SQLITE.length });
        res.end(SQLITE);
      } else {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, log: ['-> Import fehlgeschlagen! (x)'] }));
      }
    };
    const e = await dienst().importieren(eingabe({ art: 'ersetzen', bestaetigung: 'svws_neu' }));
    expect(e).toMatchObject({ ok: false, schemaUnvollstaendig: true, neuAngelegt: false });
    expect(e.sicherung).toMatch(/svws_neu_2026-12-25_100000\.sqlite$/);
  });

  it('lehnt unzulässige Eingaben vor jedem Netzzugriff ab', async () => {
    const d = dienst();
    expect((await d.importieren(eingabe({ schemaBenutzer: 'root' }))).fehler).toMatch(/root/);
    expect((await d.importieren(eingabe({ schemaKennwort: '' }))).fehler).toMatch(/Kennwort/);
    expect((await d.importieren(eingabe({ schema: 'mysql' }))).fehler).toMatch(/Schemaname/);
    expect((await d.importieren(eingabe({ schema: '../x' }))).fehler).toMatch(/Schemaname/);
    expect((await d.importieren(eingabe({ art: 'x' }))).fehler).toMatch(/Art/);
    const text = path.join(ordner, 'x.sqlite');
    fs.writeFileSync(text, 'kein sqlite');
    expect((await d.importieren(eingabe({ quelle: text }))).fehler).toMatch(/keine SQLite/);
    expect((await dienst({ sitzung: () => null }).importieren(eingabe())).fehler).toMatch(/Nicht angemeldet/);
    expect((await dienst({ server: () => ({ url: null, selbstsigniert: false }) }).importieren(eingabe())).fehler).toMatch(/Adresse/);
    expect(anfragen).toHaveLength(0);
  });

  it('bricht beim Warten auf den Server ab und weist auf den unklaren Zustand hin', async () => {
    verhalten = () => undefined;
    const d = dienst();
    const lauf = d.importieren(eingabe());
    await new Promise((r) => setTimeout(r, 400));
    expect(d.istBeschaeftigt()).toBe(true);
    d.abbrechen();
    const e = await lauf;
    expect(e).toMatchObject({ ok: false, abgebrochen: true, schemaUnvollstaendig: true });
    expect(e.fehler).toMatch(/unklar/);
    expect(d.istBeschaeftigt()).toBe(false);
  });

  it('meldet einen Zeitablauf, während der Server arbeitet', async () => {
    verhalten = () => undefined;
    const e = await dienst({ importLeerlaufMs: 300 }).importieren(eingabe());
    expect(e.fehler).toMatch(/Zeitüberschreitung/);
    expect(e.schemaUnvollstaendig).toBe(true);
  });

  it('meldet einen nicht erreichbaren Server als „nichts verändert“', async () => {
    const e = await dienst({ server: () => ({ url: 'http://127.0.0.1:1', selbstsigniert: false }) }).importieren(eingabe());
    expect(e.fehler).toMatch(/nicht erreichbar.*nichts verändert/);
    expect(e.schemaUnvollstaendig).toBeUndefined();
  });

  it('lässt nur einen Vorgang gleichzeitig zu', async () => {
    verhalten = () => undefined;
    const d = dienst();
    const erster = d.importieren(eingabe());
    await new Promise((r) => setTimeout(r, 300));
    expect((await d.importieren(eingabe({ schema: 'svws_b' }))).fehler).toMatch(/bereits ein Vorgang/);
    d.abbrechen();
    await erster;
  });
});
