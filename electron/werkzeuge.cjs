'use strict';

const fs = require('node:fs');
const path = require('node:path');

/** Kandidaten je Werkzeug, in Reihenfolge der Bevorzugung (ADR 0003, ADR 0008). */
const KANDIDATEN = {
  dump: ['mariadb-dump', 'mysqldump'],
  client: ['mariadb', 'mysql'],
};

/** Übliche Installationsorte unter Windows (MariaDB-MSI). */
function windowsVerzeichnisse(env) {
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
    ...(windows ? windowsVerzeichnisse(env) : []),
  ];
  const endung = windows ? '.exe' : '';

  for (const name of namen) {
    for (const verzeichnis of verzeichnisse) {
      const kandidat = path.join(verzeichnis, name + endung);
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
