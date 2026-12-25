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
