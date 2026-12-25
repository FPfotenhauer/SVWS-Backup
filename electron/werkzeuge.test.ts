import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { findeProgramm } = require('./werkzeuge.cjs') as {
  findeProgramm: (
    namen: string[],
    optionen?: {
      platform?: string;
      env?: Record<string, string | undefined>;
      zusatzVerzeichnisse?: string[];
      istDatei?: (pfad: string) => boolean;
    },
  ) => string | null;
};

describe('findeProgramm', () => {
  it('findet das Programm im PATH (Linux)', () => {
    const pfad = findeProgramm(['mariadb-dump', 'mysqldump'], {
      platform: 'linux',
      env: { PATH: '/usr/local/bin:/usr/bin' },
      istDatei: (p) => p === '/usr/bin/mariadb-dump',
    });
    expect(pfad).toBe('/usr/bin/mariadb-dump');
  });

  it('bevorzugt mariadb-dump vor mysqldump', () => {
    const pfad = findeProgramm(['mariadb-dump', 'mysqldump'], {
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      istDatei: () => true,
    });
    expect(pfad).toBe('/usr/bin/mariadb-dump');
  });

  it('fällt auf mysqldump zurück', () => {
    const pfad = findeProgramm(['mariadb-dump', 'mysqldump'], {
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      istDatei: (p) => p === '/usr/bin/mysqldump',
    });
    expect(pfad).toBe('/usr/bin/mysqldump');
  });

  it('liefert null, wenn nichts gefunden wird', () => {
    expect(
      findeProgramm(['mariadb'], { platform: 'linux', env: { PATH: '/usr/bin' }, istDatei: () => false }),
    ).toBeNull();
  });

  it('hängt unter Windows .exe an', () => {
    const pfad = findeProgramm(['mariadb'], {
      platform: 'win32',
      env: { PATH: 'C:\\Tools', ProgramFiles: 'C:\\NichtVorhanden' },
      istDatei: (p) => p.endsWith('mariadb.exe'),
    });
    expect(pfad).toMatch(/mariadb\.exe$/);
  });

  it('durchsucht zusätzliche Verzeichnisse zuerst', () => {
    const pfad = findeProgramm(['mariadb'], {
      platform: 'linux',
      env: { PATH: '/usr/bin' },
      zusatzVerzeichnisse: ['/opt/mariadb/bin'],
      istDatei: () => true,
    });
    expect(pfad).toBe('/opt/mariadb/bin/mariadb');
  });
});

describe('findeProgramm: MariaDB des SVWS-Servers (Windows)', () => {
  const dump = ['mariadb-dump', 'mysqldump'];
  const gefunden = (vorhanden: string[], extra: object = {}) =>
    findeProgramm(dump, {
      platform: 'win32',
      env: { PATH: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' },
      svwsVerzeichnis: () => null,
      istDatei: (p: string) => vorhanden.includes(p),
      ...extra,
    } as never);

  it('findet die mitgelieferte MariaDB am Standardort', () => {
    expect(gefunden(['C:\\Program Files\\SVWS-Server\\db\\mariadb\\bin\\mariadb-dump.exe'])).toBe(
      'C:\\Program Files\\SVWS-Server\\db\\mariadb\\bin\\mariadb-dump.exe',
    );
  });

  it('nimmt das Verzeichnis aus der Registry, wenn der Server woanders liegt', () => {
    const exe = 'D:\\Schule\\SVWS\\db\\mariadb\\bin\\mariadb-dump.exe';
    expect(gefunden([exe], { svwsVerzeichnis: () => 'D:\\Schule\\SVWS' })).toBe(exe);
  });

  it('bevorzugt den PATH, dann den SVWS-Server, dann das MariaDB-Paket', () => {
    const svws = 'C:\\Program Files\\SVWS-Server\\db\\mariadb\\bin\\mariadb-dump.exe';
    expect(gefunden([svws, 'C:\\Windows\\mariadb-dump.exe'])).toBe('C:\\Windows\\mariadb-dump.exe');
    const mitMsi = gefunden([svws], { istDatei: (p: string) => [svws].includes(p) });
    expect(mitMsi).toBe(svws);
  });

  it('liefert null, wenn nichts vorhanden ist', () => {
    expect(gefunden([])).toBeNull();
  });
});
