'use strict';

/**
 * Temporäre Optionsdatei für `mariadb-dump` und `mariadb` (`--defaults-extra-file`, ADR 0003).
 * Das Kennwort geht nie über die Kommandozeile: Verzeichnis 0700, Datei 0600, wird nach Gebrauch gelöscht.
 */

const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

/** Wert für eine Optionsdatei: in Anführungszeichen, Sonderzeichen maskiert. */
function optionsWert(wert) {
  const maskiert = String(wert)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
  return `"${maskiert}"`;
}

/** Inhalt der Optionsdatei für `--defaults-extra-file`. */
function baueOptionsdatei(sitzung) {
  const zeilen = [
    '[client]',
    `host=${optionsWert(sitzung.host)}`,
    `port=${Number(sitzung.port)}`,
    // Immer TCP: bei `localhost` würde der Client sonst den Unix-Socket (und damit womöglich einen anderen Server
    // als den angemeldeten) nutzen und den Port ignorieren.
    'protocol=tcp',
    `user=${optionsWert(sitzung.benutzer)}`,
    `password=${optionsWert(sitzung.kennwort)}`,
  ];
  if (sitzung.tls) {
    zeilen.push('ssl=1', `ssl-verify-server-cert=${sitzung.zertifikatVertrauen ? 0 : 1}`);
  } else {
    zeilen.push('skip-ssl');
  }
  return `${zeilen.join('\n')}\n`;
}

/**
 * Legt die Optionsdatei an.
 *
 * @returns {Promise<{pfad: string, loeschen: () => Promise<void>}>} `loeschen` ist mehrfach aufrufbar
 */
async function erzeugeOptionsdatei(sitzung, tempVerzeichnis = os.tmpdir()) {
  const ordner = await fsp.mkdtemp(path.join(tempVerzeichnis, 'svws-backup-'));
  await fsp.chmod(ordner, 0o700);
  const pfad = path.join(ordner, 'client.cnf');
  await fsp.writeFile(pfad, baueOptionsdatei(sitzung), { mode: 0o600, flag: 'wx' });
  let loeschung = null;
  return {
    pfad,
    /** Löscht Datei und Verzeichnis (einmalig); das Promise kann abgewartet werden. */
    loeschen: () => {
      loeschung ??= fsp.rm(ordner, { recursive: true, force: true }).catch(() => undefined);
      return loeschung;
    },
  };
}

module.exports = { optionsWert, baueOptionsdatei, erzeugeOptionsdatei };
