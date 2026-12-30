import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { erzeugeEinstellungen } = require('./einstellungen.cjs');

describe('Einstellungen', () => {
  let ordner: string;
  let datei: string;
  beforeEach(() => {
    ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'svws-backup-test-einst-'));
    datei = path.join(ordner, 'unter', 'einstellungen.json');
  });
  afterEach(() => fs.rmSync(ordner, { recursive: true, force: true }));

  it('hat ohne Wahl und Voreinstellung keinen Ordner', () => {
    const e = erzeugeEinstellungen(datei);
    expect(e.zielordner()).toBeNull();
    expect(e.istVoreinstellung()).toBe(false);
  });

  it('nutzt die Voreinstellung, bis ein Ordner gewählt wurde', () => {
    const e = erzeugeEinstellungen(datei, { voreinstellung: '/dev/backup' });
    expect(e.zielordner()).toBe('/dev/backup');
    expect(e.istVoreinstellung()).toBe(true);
    e.setzeZielordner('/gewaehlt');
    expect(e.zielordner()).toBe('/gewaehlt');
    expect(e.istVoreinstellung()).toBe(false);
  });

  it('speichert die Wahl dauerhaft und mit Rechten 0600', () => {
    erzeugeEinstellungen(datei).setzeZielordner('/gewaehlt');
    expect(erzeugeEinstellungen(datei).zielordner()).toBe('/gewaehlt');
    if (process.platform !== 'win32') expect(fs.statSync(datei).mode & 0o777).toBe(0o600);
  });

  it('merkt sich das manuell gewählte MariaDB-Verzeichnis und setzt es zurück', () => {
    const e = erzeugeEinstellungen(datei);
    expect(e.mariadbVerzeichnis()).toBeNull();
    e.setzeMariadbVerzeichnis('/opt/mariadb/bin');
    expect(erzeugeEinstellungen(datei).mariadbVerzeichnis()).toBe('/opt/mariadb/bin');
    e.setzeMariadbVerzeichnis(null);
    expect(e.mariadbVerzeichnis()).toBeNull();
  });

  it('übersteht eine kaputte Datei', () => {
    fs.mkdirSync(path.dirname(datei), { recursive: true });
    fs.writeFileSync(datei, '{kaputt');
    expect(erzeugeEinstellungen(datei, { voreinstellung: '/dev' }).zielordner()).toBe('/dev');
  });

  it('speichert die TLS-Einstellung der Datenbank; ohne TLS gibt es keine Zertifikatsfreigabe', () => {
    const e = erzeugeEinstellungen(datei);
    expect(e.datenbankTls()).toEqual({ modus: 'auto', zertifikatVertrauen: false });
    e.setzeDatenbankTls({ modus: 'ein', zertifikatVertrauen: true });
    expect(erzeugeEinstellungen(datei).datenbankTls()).toEqual({ modus: 'ein', zertifikatVertrauen: true });
    e.setzeDatenbankTls({ modus: 'aus', zertifikatVertrauen: true });
    expect(e.datenbankTls()).toEqual({ modus: 'aus', zertifikatVertrauen: false });
    e.setzeDatenbankTls({ modus: 'quatsch', zertifikatVertrauen: 'ja' });
    expect(e.datenbankTls()).toEqual({ modus: 'auto', zertifikatVertrauen: false });
  });

  it('merkt sich Host und Port der MariaDB, ohne andere Einstellungen zu verlieren', () => {
    const e = erzeugeEinstellungen(datei);
    expect(e.datenbankServer()).toBeNull();
    e.setzeZielordner('/gewaehlt');
    e.setzeDatenbankServer({ host: 'db.example.de', port: 3307 });
    expect(erzeugeEinstellungen(datei).datenbankServer()).toEqual({ host: 'db.example.de', port: 3307 });
    expect(e.zielordner()).toBe('/gewaehlt');
  });
});
