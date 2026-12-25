import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { PassThrough, Writable } from 'node:stream';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const {
  pruefeDatei,
  listeSicherungsdateien,
  schemaAusDateiname,
  uebersetzeRestoreFehler,
  erzeugeRestoredienst,
} = require('./restore.cjs');

const ZUGANG = { host: 'db', port: 3306, benutzer: 'u', kennwort: 'geheim', tls: false, zertifikatVertrauen: false };
const DUMP = '-- MariaDB dump\nCREATE TABLE a (id int);\nINSERT INTO a VALUES (1);\n-- Dump completed\n';


const KOPF = '-- MariaDB dump 10.19  Distrib 11.2.6-MariaDB\n--\n-- Host: db    Database: svws_quelle\n-- ------------------------------------------------------\n';
const DUMP_UNQUALIFIZIERT = `${KOPF}CREATE TABLE \`t\` (id int);\nINSERT INTO \`t\` VALUES (1,'svws_quelle.t');\n/*!50003 CREATE*/ /*!50017 DEFINER=\`u\`@\`h\`*/ /*!50003 TRIGGER tg BEFORE INSERT ON t FOR EACH ROW SET NEW.s=1 */;;\n-- Dump completed\n`;
const DUMP_QUALIFIZIERT = `${KOPF}CREATE TABLE \`t\` (id int);\n/*!50003 CREATE*/ /*!50017 DEFINER=\`u\`@\`h\`*/ /*!50003 trigger svws_quelle.tg before insert on svws_quelle.t for each row set new.s=1 */;;\n-- Dump completed\n`;

describe('Dump nennt das Quellschema ausdrücklich', () => {
  let ordner: string;
  beforeEach(() => (ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-qual-'))));
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));
  const schreibe = (name: string, inhalt: string | Buffer) => {
    const p = path.join(ordner, name);
    fs.writeFileSync(p, inhalt);
    return p;
  };

  it('erkennt das Quellschema und lässt Daten und Kommentare unbeachtet', async () => {
    const r = await pruefeDatei(schreibe('a.sql', DUMP_UNQUALIFIZIERT));
    expect(r.daten).toMatchObject({ quellschema: 'svws_quelle', qualifiziertFuer: null });
  });

  it.each([
    ['unkomprimiert', (t: string) => Buffer.from(t), 'a.sql'],
    ['gzip', (t: string) => zlib.gzipSync(t), 'a.sql.gz'],
  ])('findet qualifizierte Definitionen (%s)', async (_n, packe, name) => {
    const r = await pruefeDatei(schreibe(name, packe(DUMP_QUALIFIZIERT)));
    expect(r.daten).toMatchObject({ quellschema: 'svws_quelle', qualifiziertFuer: 'svws_quelle' });
  });

  it('findet Treffer über Blockgrenzen und überspringt riesige INSERT-Zeilen', async () => {
    const riesig = `INSERT INTO t VALUES ${'(1,\'x\'),'.repeat(200_000)}(2,'svws_quelle.t');\n`;
    const text = KOPF + riesig + DUMP_QUALIFIZIERT.slice(KOPF.length);
    const r = await pruefeDatei(schreibe('b.sql', text));
    expect(r.daten.qualifiziertFuer).toBe('svws_quelle');
    const ohne = await pruefeDatei(schreibe('c.sql', KOPF + riesig + '-- Dump completed\n'));
    expect(ohne.daten.qualifiziertFuer).toBeNull();
  });

  it('kennt kein Quellschema ohne Kopfzeile und sucht dann nicht', async () => {
    const r = await pruefeDatei(schreibe('d.sql', DUMP.replace('CREATE TABLE a', 'CREATE TABLE svws_quelle.a')));
    expect(r.daten).toMatchObject({ quellschema: null, qualifiziertFuer: null });
  });
});

describe('Revision im Dump', () => {
  let ordner: string;
  beforeEach(() => (ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-rev-'))));
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));
  const ENDE = '-- Dump completed\n';
  it.each([
    ['eine Zeile', 'INSERT INTO `Schema_Status` VALUES (90,0);\n', 90],
    ['Werte in der Folgezeile', 'INSERT INTO `Schema_Status` VALUES\n(91,0);\n', 91],
    ['mit Spaltennamen', 'INSERT INTO `Schema_Status` (`Revision`, `IsTainted`) VALUES (92,1);\n', 92],
    ['andere Tabelle', 'INSERT INTO `Schema_Status_Alt` VALUES (5,0);\n', null],
    ['leer', '', null],
  ])('%s', async (_n, zeile, erwartet) => {
    const p = path.join(ordner, 'a.sql');
    // Vorlauf in mehreren Längen, damit die Zeile auch auf eine Blockgrenze (64 KiB) fällt.
    for (const rand of [0, 65536 - KOPF.length - 20, 65536 - KOPF.length - 45]) {
      fs.writeFileSync(p, `${KOPF}${rand > 0 ? `-- ${'x'.repeat(rand - 4)}\n` : ''}${zeile}INSERT INTO \`t\` VALUES (7,0);\n${ENDE}`);
      expect((await pruefeDatei(p)).daten.revision).toBe(erwartet);
    }
  });
});

describe('Hilfsfunktionen', () => {
  it.each([
    ['svws_schule_2026-12-25_090507.sql.gz', 'svws_schule'],
    ['svws_schule_2026-12-25_090507-2.sql', 'svws_schule'],
    ['a_b_c_2026-01-02_000000.sql', 'a_b_c'],
    ['db1.sql', null],
    ['irgendwas.txt', null],
  ])('schemaAusDateiname(%s) → %s', (name, erwartet) => {
    expect(schemaAusDateiname(name)).toBe(erwartet);
  });

  it.each([
    ["ERROR 1045 (28000): Access denied for user 'u'@'h' (using password: YES)", 'Benutzer oder Kennwort sind falsch.'],
    ["ERROR 1044 (42000) at line 12: Access denied for user 'u'@'%' to database 'x'", 'Rechte'],
    ["ERROR 1142 (42000) at line 30: CREATE command denied to user 'u'@'h' for table `t`", 'Zeile 30'],
    ["ERROR 1153 (08S01) at line 77: Got a packet bigger than 'max_allowed_packet' bytes", 'max_allowed_packet'],
    ["ERROR 2002 (HY000): Can't connect to server", 'Keine Verbindung'],
    ["ERROR 1064 (42000) at line 5: You have an error in your SQL syntax", 'mariadb: ERROR 1064'],
  ])('übersetzt: %s', (stderr, teil) => {
    expect(uebersetzeRestoreFehler(stderr, 'geheim')).toContain(teil);
  });

  it('entfernt das Kennwort aus durchgereichten Fehlertexten', () => {
    expect(uebersetzeRestoreFehler('ERROR 1064: komisch geheim', 'geheim')).not.toContain('geheim');
  });
});

describe('Dateien', () => {
  let ordner: string;
  beforeEach(() => void (ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-quelle-'))));
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));
  const schreibe = (name: string, inhalt: string | Buffer) => {
    const pfad = path.join(ordner, name);
    fs.writeFileSync(pfad, inhalt);
    return pfad;
  };

  it('akzeptiert vollständige .sql- und .sql.gz-Dateien', async () => {
    const a = await pruefeDatei(schreibe('a.sql', DUMP));
    expect(a).toEqual({
      ok: true,
      daten: { pfad: path.join(ordner, 'a.sql'), bytes: Buffer.byteLength(DUMP), komprimiert: false, quellschema: null, qualifiziertFuer: null, revision: null },
    });
    const b = await pruefeDatei(schreibe('b.sql.gz', zlib.gzipSync(DUMP)));
    expect(b.ok).toBe(true);
    expect(b.daten.komprimiert).toBe(true);
  });

  it('lehnt unvollständige Dumps ab', async () => {
    const r = await pruefeDatei(schreibe('x.sql', '-- MariaDB dump\nCREATE TABLE a (id int);\n'));
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain('unvollständig');
  });

  it('lehnt abgeschnittene und beschädigte gzip-Dateien ab', async () => {
    const gz = zlib.gzipSync(DUMP.repeat(50));
    const abgeschnitten = await pruefeDatei(schreibe('t.sql.gz', gz.subarray(0, gz.length - 20)));
    expect(abgeschnitten).toMatchObject({ ok: false });
    const kaputt = await pruefeDatei(schreibe('k.sql.gz', Buffer.from('das ist kein gzip')));
    expect(kaputt).toMatchObject({ ok: false });
    expect(kaputt.fehler).toContain('beschädigt');
  });

  it('lehnt fremde Endungen, Ordner und fehlende Dateien ab', async () => {
    expect((await pruefeDatei(schreibe('a.txt', DUMP))).fehler).toContain('.sql');
    expect((await pruefeDatei(ordner)).ok).toBe(false);
    expect((await pruefeDatei(path.join(ordner, 'gibt-es-nicht.sql'))).fehler).toContain('nicht gefunden');
    expect((await pruefeDatei('')).ok).toBe(false);
  });

  it('listet nur Sicherungsdateien, neueste zuerst', async () => {
    const alt = schreibe('alt.sql', DUMP);
    const neu = schreibe('neu.sql.gz', 'x');
    schreibe('notiz.txt', 'x');
    fs.mkdirSync(path.join(ordner, 'unter.sql'));
    fs.utimesSync(alt, new Date(2026, 0, 1), new Date(2026, 0, 1));
    fs.utimesSync(neu, new Date(2026, 5, 1), new Date(2026, 5, 1));
    const liste = await listeSicherungsdateien(ordner);
    expect(liste.map((d: { name: string }) => d.name)).toEqual(['neu.sql.gz', 'alt.sql']);
    expect(await listeSicherungsdateien(null)).toEqual([]);
    expect(await listeSicherungsdateien('/gibt/es/nicht')).toEqual([]);
  });
});

class FakeClient extends EventEmitter {
  stdin: Writable;
  stderr = new PassThrough();
  empfangen: Buffer[] = [];
  gekillt = false;
  constructor() {
    super();
    this.stdin = new Writable({
      write: (chunk, _k, weiter) => {
        this.empfangen.push(Buffer.from(chunk));
        weiter();
      },
    });
  }
  kill() {
    this.gekillt = true;
    this.stdin.destroy();
    queueMicrotask(() => this.emit('close', null, 'SIGTERM'));
    return true;
  }
}

describe('erzeugeRestoredienst', () => {
  let ordner: string;
  let temp: string;
  let quelle: string;
  let quelleGz: string;
  let aufrufe: { programm: string; args: string[] }[];
  let client: FakeClient;
  let schritte: string[];

  beforeEach(() => {
    ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-quelle-'));
    temp = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-temp-'));
    quelle = path.join(ordner, 'svws_schule_2026-12-25_090507.sql');
    quelleGz = path.join(ordner, 'svws_schule_2026-12-25_090507.sql.gz');
    fs.writeFileSync(quelle, DUMP);
    fs.writeFileSync(quelleGz, zlib.gzipSync(DUMP));
    aufrufe = [];
    schritte = [];
  });
  afterEach(() => {
    fs.rmSync(ordner, { recursive: true, force: true });
    fs.rmSync(temp, { recursive: true, force: true });
  });

  type Optionen = Partial<{
    sitzung: unknown;
    client: string | null;
    existiert: boolean;
    dump: (a: { schema: string }) => Promise<unknown>;
    nachEingabe: (c: FakeClient) => void;
    anderesBeschaeftigt: boolean;
    anlegenFehler: string;
  }>;

  function dienst(optionen: Optionen = {}) {
    const verbindung = {
      schemaInfo: vi.fn(async () => {
        schritte.push('info');
        return { ok: true, daten: { existiert: optionen.existiert ?? false, tabellen: 3, bytes: 100, geaendert: null } };
      }),
      schemaAnlegen: vi.fn(async () => {
        schritte.push('anlegen');
        return optionen.anlegenFehler ? { ok: false, fehler: optionen.anlegenFehler } : { ok: true, daten: undefined };
      }),
      schemaLeeren: vi.fn(async () => {
        schritte.push('leeren');
        return { ok: true, daten: undefined };
      }),
      schemaLoeschen: vi.fn(async () => {
        schritte.push('loeschen');
        return { ok: true, daten: undefined };
      }),
    };
    const dump = {
      starten: vi.fn(
        optionen.dump ??
          (async () => {
            schritte.push('sicherung');
            return { ok: true, daten: { datei: '/ziel/svws_schule_vor.sql.gz' } };
          }),
      ),
      abbrechen: vi.fn(),
    };
    const d = erzeugeRestoredienst({
      sitzung: () => ('sitzung' in optionen ? optionen.sitzung : ZUGANG),
      werkzeuge: () => ({ client: 'client' in optionen ? optionen.client : '/usr/bin/mariadb' }),
      verbindung,
      dump,
      istAnderesBeschaeftigt: () => optionen.anderesBeschaeftigt === true,
      tempVerzeichnis: temp,
      spawn: (programm: string, args: string[]) => {
        aufrufe.push({ programm, args });
        client = new FakeClient();
        client.stdin.on('finish', () => setImmediate(() => (optionen.nachEingabe ?? ((c) => c.emit('close', 0, null)))(client)));
        return client;
      },
    });
    return { d, verbindung, dump };
  }

  it('spielt in ein neues Schema ein: prüft, legt an, übergibt die Datei per stdin', async () => {
    const { d, verbindung } = dienst();
    const r = await d.starten({ quelle, art: 'neu', schema: 'svws_restore' });
    expect(r).toMatchObject({ ok: true, daten: { schema: 'svws_restore', art: 'neu' } });
    expect(schritte).toEqual(['info', 'anlegen']);
    expect(verbindung.schemaLeeren).not.toHaveBeenCalled();
    expect(Buffer.concat(client.empfangen).toString('utf8')).toBe(DUMP);
    expect(aufrufe[0].args[0]).toMatch(/^--defaults-extra-file=/);
    expect(aufrufe[0].args).toContain('--database=svws_restore');
    expect(aufrufe[0].args.join(' ')).not.toContain('geheim');
    expect(fs.readdirSync(temp)).toEqual([]);
  });

  it('entpackt .sql.gz vor der Übergabe', async () => {
    const { d } = dienst();
    const r = await d.starten({ quelle: quelleGz, art: 'neu', schema: 'svws_restore' });
    expect(r.ok).toBe(true);
    expect(Buffer.concat(client.empfangen).toString('utf8')).toBe(DUMP);
  });

  it('spielt einen Dump mit ausdrücklich genanntem Quellschema nur unter diesem Namen ein', async () => {
    const q = path.join(ordner, 'svws_quelle_2026-12-25_090507.sql');
    fs.writeFileSync(q, DUMP_QUALIFIZIERT);
    const { d, verbindung } = dienst();
    const r = await d.starten({ quelle: q, art: 'neu', schema: 'svws_andere' });
    expect(r.ok).toBe(false);
    expect(r.fehler).toMatch(/„svws_quelle“ verändern/);
    expect(aufrufe).toEqual([]);
    expect(verbindung.schemaAnlegen).not.toHaveBeenCalled();
    const gleich = await dienst({ existiert: true }).d.starten({ quelle: q, art: 'ersetzen', schema: 'svws_quelle', bestaetigung: 'svws_quelle', sicherheitssicherung: false });
    expect(gleich.ok).toBe(true);
  });

  it('ersetzt ein Schema nur nach Bestätigung des Namens', async () => {
    const { d, verbindung } = dienst({ existiert: true });
    for (const bestaetigung of [undefined, '', 'anderes', 'SVWS_SCHULE']) {
      const r = await d.starten({ quelle, art: 'ersetzen', schema: 'svws_schule', bestaetigung });
      expect(r.ok).toBe(false);
      expect(r.fehler).toContain('Bestätigung');
    }
    expect(aufrufe).toEqual([]);
    expect(verbindung.schemaLeeren).not.toHaveBeenCalled();
  });

  it('legt beim Ersetzen zuerst eine Sicherheitssicherung an, leert dann und spielt ein', async () => {
    const { d, dump } = dienst({ existiert: true });
    const r = await d.starten({ quelle, art: 'ersetzen', schema: 'svws_schule', bestaetigung: 'svws_schule' });
    expect(r).toMatchObject({ ok: true, daten: { sicherung: '/ziel/svws_schule_vor.sql.gz' } });
    expect(schritte).toEqual(['info', 'sicherung', 'leeren']);
    expect(dump.starten).toHaveBeenCalledWith(expect.objectContaining({ schema: 'svws_schule', komprimieren: true }));
  });

  it('verändert nichts, wenn die Sicherheitssicherung fehlschlägt', async () => {
    const { d, verbindung } = dienst({ existiert: true, dump: async () => ({ ok: false, fehler: 'Platte voll' }) });
    const r = await d.starten({ quelle, art: 'ersetzen', schema: 'svws_schule', bestaetigung: 'svws_schule' });
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain('nicht verändert');
    expect(r.fehler).toContain('Platte voll');
    expect(verbindung.schemaLeeren).not.toHaveBeenCalled();
    expect(aufrufe).toEqual([]);
  });

  it('kann die Sicherheitssicherung ausdrücklich abwählen', async () => {
    const { d, dump } = dienst({ existiert: true });
    await d.starten({ quelle, art: 'ersetzen', schema: 'svws_schule', bestaetigung: 'svws_schule', sicherheitssicherung: false });
    expect(dump.starten).not.toHaveBeenCalled();
    expect(schritte).toEqual(['info', 'leeren']);
  });

  it('legt kein neues Schema über ein vorhandenes und ersetzt kein fehlendes', async () => {
    const neu = await dienst({ existiert: true }).d.starten({ quelle, art: 'neu', schema: 'svws_schule' });
    expect(neu.fehler).toContain('existiert bereits');
    const ersetzen = await dienst({ existiert: false }).d.starten({ quelle, art: 'ersetzen', schema: 'x', bestaetigung: 'x' });
    expect(ersetzen.fehler).toContain('existiert nicht');
    expect(schritte.filter((s) => s !== 'info')).toEqual([]);
  });

  it('lehnt eine unvollständige Quelle ab, bevor etwas verändert wird', async () => {
    fs.writeFileSync(quelle, '-- MariaDB dump\nCREATE TABLE a (id int);\n');
    const { d } = dienst();
    const r = await d.starten({ quelle, art: 'neu', schema: 'svws_restore' });
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain('unvollständig');
    expect(schritte).toEqual([]);
    expect(aufrufe).toEqual([]);
  });

  it.each([
    ['ein Systemschema', { schema: 'mysql' }, {}, 'gesperrt'],
    ['ein Optionsargument', { schema: '--all-databases' }, {}, 'gesperrt'],
    ['eine unbekannte Art', { art: 'loeschen' }, {}, 'Unbekannte'],
    ['fehlende Anmeldung', {}, { sitzung: null }, 'Nicht angemeldet'],
    ['fehlenden Client', {}, { client: null }, 'nicht gefunden'],
    ['einen laufenden Dump', {}, { anderesBeschaeftigt: true }, 'läuft bereits'],
  ])('lehnt %s ab, ohne etwas zu verändern', async (_name, eingabe, optionen, teil) => {
    const { d } = dienst(optionen as Optionen);
    const r = await d.starten({ quelle, art: 'neu', schema: 'svws_restore', ...eingabe });
    expect(r.ok).toBe(false);
    expect(r.fehler).toContain(teil);
    expect(schritte).toEqual([]);
    expect(aufrufe).toEqual([]);
  });

  it('meldet Fehler des Clients, kennzeichnet das Schema als unvollständig und erlaubt das Löschen des neuen Schemas', async () => {
    const { d, verbindung } = dienst({
      nachEingabe: (c) => {
        c.stderr.write("ERROR 1142 (42000) at line 30: CREATE command denied to user 'u'@'h' for table `t`\n");
        c.emit('close', 1, null);
      },
    });
    const r = await d.starten({ quelle, art: 'neu', schema: 'svws_restore' });
    expect(r).toMatchObject({ ok: false, schemaUnvollstaendig: true, schema: 'svws_restore', neuAngelegt: true });
    expect(r.fehler).toContain('Zeile 30');
    expect(fs.readdirSync(temp)).toEqual([]);

    expect((await d.loescheAngelegtesSchema('svws_restore')).ok).toBe(true);
    expect(verbindung.schemaLoeschen).toHaveBeenCalledWith('svws_restore');
    // nur einmal: danach ist das Schema nicht mehr „von diesem Vorgang angelegt“
    expect((await d.loescheAngelegtesSchema('svws_restore')).ok).toBe(false);
  });

  it('löscht nie ein Schema, das nicht dieser Dienst angelegt hat', async () => {
    const { d, verbindung } = dienst();
    for (const name of ['svws_schule', 'mysql', '', undefined]) {
      expect((await d.loescheAngelegtesSchema(name)).ok).toBe(false);
    }
    expect(verbindung.schemaLoeschen).not.toHaveBeenCalled();
  });

  it('löscht ein erfolgreich befülltes Schema nicht mehr über die Aufräumfunktion', async () => {
    const { d, verbindung } = dienst();
    await d.starten({ quelle, art: 'neu', schema: 'svws_restore' });
    expect((await d.loescheAngelegtesSchema('svws_restore')).ok).toBe(false);
    expect(verbindung.schemaLoeschen).not.toHaveBeenCalled();
  });

  it('bricht ab, beendet den Client und meldet das Schema als unvollständig', async () => {
    const { d, dump } = dienst({ nachEingabe: () => undefined });
    fs.writeFileSync(quelle, DUMP.repeat(200000));
    // Der Client „hängt“: stdin wird nie fertig gelesen, bis abgebrochen wird.
    const lauf = d.starten({ quelle, art: 'neu', schema: 'svws_restore' });
    await new Promise((r) => setTimeout(r, 100));
    expect(d.istBeschaeftigt()).toBe(true);
    d.abbrechen();
    const r = await lauf;
    expect(r).toMatchObject({ ok: false, abgebrochen: true });
    expect(dump.abbrechen).toHaveBeenCalled();
    expect(d.istBeschaeftigt()).toBe(false);
    expect(fs.readdirSync(temp)).toEqual([]);
  });

  it('meldet den Fortschritt mit Phasen', async () => {
    const phasen: string[] = [];
    const { d } = dienst({ existiert: true });
    await d.starten({
      quelle,
      art: 'ersetzen',
      schema: 'svws_schule',
      bestaetigung: 'svws_schule',
      onFortschritt: (p: { phase: string }) => phasen.push(p.phase),
    });
    expect([...new Set(phasen)]).toEqual(['pruefen', 'sicherheitssicherung', 'vorbereiten', 'einspielen']);
  });
});
