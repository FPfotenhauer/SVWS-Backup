'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

/** Kandidaten je Werkzeug, in Reihenfolge der Bevorzugung (ADR 0003, ADR 0008). */
const KANDIDATEN = {
  dump: ['mariadb-dump', 'mysqldump'],
  client: ['mariadb', 'mysql'],
};

/**
 * Programmverzeichnis des SVWS-Servers aus der Registry (`HKLM\\SOFTWARE\\SVWSServer\\ProgrammVerzeichnis`), das dessen Installer schreibt.
 * `null`, wenn der Eintrag fehlt oder `reg` nicht läuft.
 */
function leseSvwsProgrammverzeichnis() {
  for (const sicht of ['/reg:64', '/reg:32']) {
    try {
      const text = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\SVWSServer', '/v', 'ProgrammVerzeichnis', sicht], {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const treffer = /ProgrammVerzeichnis\s+REG_SZ\s+(.+)/i.exec(text);
      if (treffer && treffer[1].trim() !== '') return treffer[1].trim();
    } catch {
      /* nächste Sicht */
    }
  }
  return null;
}

/**
 * MariaDB, die der Installer des SVWS-Servers mitbringt: `<Programmverzeichnis>\db\mariadb\bin`.
 * Das Verzeichnis steht in der Registry, sonst gilt der Standardort unter `Program Files`.
 */
function svwsServerVerzeichnisse(env, leser) {
  const w = path.win32;
  const basen = [leser(), w.join(env.ProgramFiles ?? 'C:\\Program Files', 'SVWS-Server')].filter(Boolean);
  return [...new Set(basen)].map((basis) => w.join(basis, 'db', 'mariadb', 'bin'));
}

/** Übliche Installationsorte unter Windows: MariaDB des SVWS-Servers, dann das MariaDB-MSI. */
function windowsVerzeichnisse(env, leser = leseSvwsProgrammverzeichnis) {
  return [...svwsServerVerzeichnisse(env, leser), ...msiVerzeichnisse(env)];
}

/** Installationsorte des offiziellen MariaDB-Pakets (MSI). */
function msiVerzeichnisse(env) {
  const programme = env.ProgramFiles ?? 'C:\\Program Files';
  const basis = path.join(programme, 'MariaDB');
  try {
    return fs
      .readdirSync(basis)
      .sort()
      .reverse()
      .map((eintrag) => path.join(basis, eintrag, 'bin'));
  } catch {
    return [];
  }
}

/**
 * Sucht ein Programm im `PATH` und an üblichen Orten.
 *
 * @param {string[]} namen Kandidaten ohne Endung, in Reihenfolge der Bevorzugung
 * @param {object} [optionen]
 * @param {string} [optionen.platform] Standard: `process.platform`
 * @param {Record<string, string|undefined>} [optionen.env] Standard: `process.env`
 * @param {string[]} [optionen.zusatzVerzeichnisse] weitere Verzeichnisse (z. B. aus den Einstellungen)
 * @param {(pfad: string) => boolean} [optionen.istDatei] Standard: Prüfung im Dateisystem
 * @param {() => string | null} [optionen.svwsVerzeichnis] Programmverzeichnis des SVWS-Servers; Standard: Registry
 * @returns {string | null} absoluter Pfad oder `null`
 */
function findeProgramm(namen, optionen = {}) {
  const platform = optionen.platform ?? process.platform;
  const env = optionen.env ?? process.env;
  const istDatei =
    optionen.istDatei ??
    ((pfad) => {
      try {
        return fs.statSync(pfad).isFile();
      } catch {
        return false;
      }
    });
  const windows = platform === 'win32';
  const trenner = windows ? ';' : ':';
  const pfadListe = (env.PATH ?? env.Path ?? '').split(trenner).filter(Boolean);
  const verzeichnisse = [
    ...(optionen.zusatzVerzeichnisse ?? []),
    ...pfadListe,
    ...(windows ? windowsVerzeichnisse(env, optionen.svwsVerzeichnis) : []),
  ];
  const endung = windows ? '.exe' : '';

  for (const name of namen) {
    for (const verzeichnis of verzeichnisse) {
      const kandidat = (windows ? path.win32 : path).join(verzeichnis, name + endung);
      if (istDatei(kandidat)) return kandidat;
    }
  }
  return null;
}

/** Ermittelt Dump- und Client-Programm; `null`, wenn nicht gefunden. */
function sucheWerkzeuge(optionen = {}) {
  return {
    dump: findeProgramm(KANDIDATEN.dump, optionen),
    client: findeProgramm(KANDIDATEN.client, optionen),
  };
}

module.exports = { KANDIDATEN, findeProgramm, sucheWerkzeuge };
