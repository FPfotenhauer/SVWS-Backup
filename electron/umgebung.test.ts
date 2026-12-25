import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { leseEnvWert, leseEnvDatei } = require('./umgebung.cjs');

describe('leseEnvWert', () => {
  const inhalt = `VITE_SVWS_URL=https://localhost:8443
# Pfad zu den SVWS-Backup Files (z.B. /var/svws/backups)
SVWS_BACKUP_PATH=/home/user/backup
LEER=
MIT_ANFUEHRUNG="/pfad mit leerzeichen"
EINFACH='/x/y'
  EINGERUECKT = /a/b
#AUSKOMMENTIERT=/nein
`;

  it.each([
    ['SVWS_BACKUP_PATH', '/home/user/backup'],
    ['MIT_ANFUEHRUNG', '/pfad mit leerzeichen'],
    ['EINFACH', '/x/y'],
    ['EINGERUECKT', '/a/b'],
    ['LEER', null],
    ['AUSKOMMENTIERT', null],
    ['GIBT_ES_NICHT', null],
  ])('%s → %s', (schluessel, erwartet) => {
    expect(leseEnvWert(inhalt, schluessel)).toBe(erwartet);
  });

  it('kommt mit Windows-Zeilenenden zurecht', () => {
    expect(leseEnvWert('A=1\r\nSVWS_BACKUP_PATH=C:\\backup\r\n', 'SVWS_BACKUP_PATH')).toBe('C:\\backup');
  });

  it('liefert null für nicht lesbare Dateien', () => {
    expect(leseEnvDatei('/gibt/es/nicht/.env', 'X')).toBeNull();
  });
});
