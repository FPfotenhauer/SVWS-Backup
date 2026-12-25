'use strict';

const fs = require('node:fs');

/**
 * Liest einen Wert aus dem Text einer `.env`-Datei (`SCHLUESSEL=Wert`, `#`-Kommentare, optionale Anführungszeichen).
 *
 * @returns {string | null} der Wert, oder `null`, wenn er fehlt oder leer ist
 */
function leseEnvWert(inhalt, schluessel) {
  for (const zeile of String(inhalt).split(/\r?\n/)) {
    const text = zeile.trim();
    if (text === '' || text.startsWith('#')) continue;
    const gleich = text.indexOf('=');
    if (gleich < 1 || text.slice(0, gleich).trim() !== schluessel) continue;
    let wert = text.slice(gleich + 1).trim();
    if ((wert.startsWith('"') && wert.endsWith('"')) || (wert.startsWith("'") && wert.endsWith("'"))) {
      wert = wert.slice(1, -1);
    }
    return wert === '' ? null : wert;
  }
  return null;
}

/** Wie `leseEnvWert`, liest aber die Datei; `null`, wenn sie nicht lesbar ist. */
function leseEnvDatei(pfad, schluessel) {
  try {
    return leseEnvWert(fs.readFileSync(pfad, 'utf8'), schluessel);
  } catch {
    return null;
  }
}

module.exports = { leseEnvWert, leseEnvDatei };
