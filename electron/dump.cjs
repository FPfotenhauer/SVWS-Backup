'use strict';

/**
 * SQL-Dump eines Schemas mit `mariadb-dump` (ADR 0003, ADR 0005).
 *
 * - Der Prozess startet ohne Shell; das Kennwort geht nie über die Kommandozeile, sondern über eine
 *   temporäre Optionsdatei (0600), die gelöscht wird, sobald der Prozess Daten liefert oder endet.
 * - Die Ausgabe wird als Stream (optional gzip) nach `<name>.part` geschrieben und erst nach erfolgreicher
 *   Prüfung unter dem Endnamen abgelegt. Eine vorhandene Datei wird nie überschrieben.
 * - Ein Dump gilt nur als erfolgreich, wenn der Prozess mit Exitcode 0 endet UND die Schlusszeile
 *   `-- Dump completed` vorhanden ist.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn: echterSpawn } = require('node:child_process');
const { baueOptionsdatei, erzeugeOptionsdatei } = require('./optionsdatei.cjs');
const { SCHEMA_MUSTER } = require('./verbindung.cjs');
const ablage = require('./ablage.cjs');

const ENDMARKE = /^-- Dump completed/;
const ENDE_BYTES = 4096;
const STDERR_MAX = 8192;
const FORTSCHRITT_INTERVALL_MS = 250;

/** Argumente von `mariadb-dump`; `--defaults-extra-file` muss das erste Argument sein. */
function baueArgumente(optionsdatei, schema) {
  return [
    `--defaults-extra-file=${optionsdatei}`,
    '--single-transaction',
    '--routines',
    '--triggers',
    '--events',
    '--default-character-set=utf8mb4',
    '--hex-blob',
    '--skip-dump-date',
    // Alles nach `--` ist garantiert kein Optionsargument.
    '--',
    schema,
  ];
}

/** `<schema>_<JJJJ-MM-TT>_<HHMMSS>.sql` bzw. `.sql.gz` in lokaler Zeit. */
function dateiname(schema, zeitpunkt, komprimiert) {
  const z = (n) => String(n).padStart(2, '0');
  const datum = `${zeitpunkt.getFullYear()}-${z(zeitpunkt.getMonth() + 1)}-${z(zeitpunkt.getDate())}`;
  const zeit = `${z(zeitpunkt.getHours())}${z(zeitpunkt.getMinutes())}${z(zeitpunkt.getSeconds())}`;
  return `${schema}_${datum}_${zeit}.sql${komprimiert ? '.gz' : ''}`;
}

/** `true`, wenn die letzte nicht leere Zeile die Schlusszeile eines vollständigen Dumps ist. */
function istVollstaendig(ende) {
  const zeilen = ende.split('\n').map((z) => z.trim()).filter((z) => z !== '');
  return zeilen.length > 0 && ENDMARKE.test(zeilen[zeilen.length - 1]);
}

/** Verständliche Meldung aus der Fehlerausgabe von `mariadb-dump`. */
function uebersetzeDumpFehler(stderr, kennwort) {
  const text = kennwort ? stderr.split(kennwort).join('***') : stderr;
  if (/\b1045\b|Access denied for user/i.test(text) && !/to database/i.test(text)) {
    return 'Benutzer oder Kennwort sind falsch.';
  }
  if (/\b(1044|1142|1227|1370|1143)\b|command denied|Access denied for user .* to database/i.test(text)) {
    return 'Dem Benutzer fehlen Rechte für die Sicherung (nötig: SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES, EXECUTE).';
  }
  if (/\b1049\b|Unknown database/i.test(text)) return 'Das Schema existiert nicht.';
  if (/\b(2002|2003|2013)\b|Can't connect|Lost connection/i.test(text)) return 'Keine Verbindung zur MariaDB.';
  if (/SSL|TLS|certificate/i.test(text)) return 'Die verschlüsselte Verbindung ist fehlgeschlagen (TLS-Zertifikat). Ein selbst signiertes Zertifikat kann in den Einstellungen freigegeben werden.';
  const zeilen = text.split('\n').map((z) => z.trim()).filter(Boolean);
  return zeilen.length > 0 ? `mariadb-dump: ${zeilen[zeilen.length - 1]}` : 'mariadb-dump ist fehlgeschlagen.';
}

async function existiert(pfad) {
  try {
    await fsp.access(pfad);
    return true;
  } catch {
    return false;
  }
}

/** Erster freier Endname im Ordner (hängt `-2`, `-3` … an), berücksichtigt auch `.part`. */
async function freierName(ordner, name) {
  const punkt = name.indexOf('.');
  const stamm = name.slice(0, punkt);
  const endung = name.slice(punkt);
  for (let i = 1; i < 1000; i++) {
    const kandidat = i === 1 ? name : `${stamm}-${i}${endung}`;
    if (!(await existiert(path.join(ordner, kandidat))) && !(await existiert(path.join(ordner, `${kandidat}.part`)))) {
      return kandidat;
    }
  }
  throw new Error('Kein freier Dateiname im Zielordner.');
}

/** Legt die Datei unter dem Endnamen ab, ohne eine vorhandene zu überschreiben. */
async function legeAb(teil, ziel) {
  try {
    await fsp.link(teil, ziel);
    await fsp.unlink(teil);
    return;
  } catch (fehler) {
    if (fehler.code === 'EEXIST') throw fehler;
    // Dateisysteme ohne Hardlinks (z. B. FAT, manche Netzlaufwerke): prüfen und umbenennen.
  }
  if (await existiert(ziel)) throw Object.assign(new Error('Zieldatei existiert bereits'), { code: 'EEXIST' });
  await fsp.rename(teil, ziel);
}

/**
 * Erzeugt den Dump-Dienst.
 *
 * @param {object} abhaengigkeiten
 * @param {() => object | null} abhaengigkeiten.sitzung Zugangsdaten der Anmeldung (nur im Hauptprozess)
 * @param {() => {dump: string | null}} abhaengigkeiten.werkzeuge
 * @param {() => string | null} abhaengigkeiten.zielordner Sicherungsordner; die Sicherung kommt in dessen Schemaordner
 * @param {(schema: string) => Promise<number | null>} [abhaengigkeiten.revision] Revision des SVWS-Schemas für die Metadaten
 * @param {string | null} [abhaengigkeiten.appVersion]
 * @param {typeof echterSpawn} [abhaengigkeiten.spawn]
 * @param {() => Date} [abhaengigkeiten.jetzt]
 * @param {string} [abhaengigkeiten.tempVerzeichnis]
 */
function erzeugeDumpdienst({
  sitzung,
  werkzeuge,
  zielordner,
  spawn = echterSpawn,
  jetzt = () => new Date(),
  tempVerzeichnis = os.tmpdir(),
  revision = async () => null,
  appVersion = null,
}) {
  /** @type {{abbrechen: () => void} | null} */
  let laufend = null;

  const fehler = (text, extra = {}) => ({ ok: false, fehler: text, ...extra });

  async function starten({ schema, komprimieren = true, art = 'sicherung', onFortschritt = () => undefined }) {
    if (laufend !== null) return fehler('Es läuft bereits ein Vorgang.');
    const zugang = sitzung();
    if (zugang === null) return fehler('Nicht angemeldet.');
    if (typeof schema !== 'string' || !SCHEMA_MUSTER.test(schema)) return fehler('Ungültiger Schemaname.');
    const programm = werkzeuge().dump;
    if (programm === null) return fehler('mariadb-dump wurde nicht gefunden. Bitte den MariaDB-Client installieren.');
    const ordner = zielordner();
    if (!ordner) return fehler('Bitte zuerst einen Zielordner wählen.');
    try {
      await fsp.access(ordner, fs.constants.W_OK);
    } catch {
      return fehler('Der Zielordner ist nicht beschreibbar oder existiert nicht mehr.');
    }

    let abgebrochen = false;
    let kind = null;
    laufend = {
      abbrechen: () => {
        abgebrochen = true;
        kind?.kill();
      },
    };

    const beginn = Date.now();
    let optionen = null;
    let teil = null;
    let erfolg = false;
    let schemaOrdnerPfad = null;
    try {
      const zeitpunkt = jetzt();
      schemaOrdnerPfad = await ablage.legeSchemaOrdnerAn(ordner, schema);
      const name = await freierName(schemaOrdnerPfad, dateiname(schema, zeitpunkt, komprimieren));
      const ziel = path.join(schemaOrdnerPfad, name);
      teil = `${ziel}.part`;

      // Optionsdatei mit dem Kennwort: eigenes Verzeichnis (0700), Datei 0600.
      optionen = await erzeugeOptionsdatei(zugang, tempVerzeichnis);
      const optionsdatei = optionen.pfad;
      const loescheOptionen = () => optionen?.loeschen();

      let gelesen = 0;
      let geschrieben = 0;
      let ende = Buffer.alloc(0);
      let letzteMeldung = 0;
      const meldeFortschritt = (erzwingen) => {
        const t = Date.now();
        if (!erzwingen && t - letzteMeldung < FORTSCHRITT_INTERVALL_MS) return;
        letzteMeldung = t;
        onFortschritt({ bytesGelesen: gelesen, bytesGeschrieben: geschrieben, dauerMs: t - beginn });
      };

      // Zählt die Ausgabe von mariadb-dump und merkt sich das Ende für die Vollständigkeitsprüfung.
      const eingang = new Transform({
        transform(chunk, _kodierung, weiter) {
          loescheOptionen(); // Der Prozess hat Zugangsdaten gelesen und liefert Daten.
          gelesen += chunk.length;
          ende = Buffer.concat([ende, chunk]).subarray(-ENDE_BYTES);
          meldeFortschritt(false);
          weiter(null, chunk);
        },
      });
      // Zählt und hasht die Bytes, die tatsächlich in der Datei landen.
      const hash = crypto.createHash('sha256');
      const ausgang = new Transform({
        transform(chunk, _kodierung, weiter) {
          geschrieben += chunk.length;
          hash.update(chunk);
          weiter(null, chunk);
        },
      });

      const datei = fs.createWriteStream(teil, { flags: 'wx', mode: 0o600 });
      kind = spawn(programm, baueArgumente(optionsdatei, schema), {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
      });
      let stderr = '';
      kind.stderr.on('data', (daten) => {
        if (stderr.length < STDERR_MAX) stderr += daten.toString('utf8');
      });

      const kindEnde = new Promise((aufloesen) => {
        kind.once('error', (e) => aufloesen({ startFehler: e }));
        kind.once('close', (code, signal) => aufloesen({ code, signal }));
      });
      const stufen = komprimieren ? [kind.stdout, eingang, zlib.createGzip(), ausgang, datei] : [kind.stdout, eingang, ausgang, datei];
      const streamEnde = pipeline(...stufen).then(
        () => null,
        (e) => {
          kind.kill(); // Schreibfehler: den Dump nicht ins Leere weiterlaufen lassen.
          return e;
        },
      );
      if (abgebrochen) kind.kill();

      const [prozess, streamFehler] = await Promise.all([kindEnde, streamEnde]);
      loescheOptionen();
      meldeFortschritt(true);

      if (abgebrochen) {
        await fsp.rm(teil, { force: true });
        return fehler('Abgebrochen.', { abgebrochen: true });
      }
      if (prozess.startFehler) {
        await fsp.rm(teil, { force: true });
        return fehler(`mariadb-dump konnte nicht gestartet werden: ${prozess.startFehler.message}`);
      }
      if (streamFehler && streamFehler.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
        await fsp.rm(teil, { force: true });
        return fehler(`Schreiben der Sicherung fehlgeschlagen: ${streamFehler.message}`);
      }
      if (prozess.code !== 0) {
        await fsp.rm(teil, { force: true });
        return fehler(uebersetzeDumpFehler(stderr, zugang.kennwort));
      }
      if (!istVollstaendig(ende.toString('utf8'))) {
        await fsp.rm(teil, { force: true });
        return fehler('Der Dump ist unvollständig (Schlusszeile „-- Dump completed“ fehlt) und wurde verworfen.');
      }

      try {
        await legeAb(teil, ziel);
      } catch (e) {
        await fsp.rm(teil, { force: true });
        return fehler(`Die Datei konnte nicht abgelegt werden: ${e.message}`);
      }
      erfolg = true;
      const pruefsumme = hash.digest('hex');
      // Metadaten (ADR 0012). Fehlen sie, bleibt die Sicherung trotzdem gültig.
      let warnung = null;
      try {
        const rev = await revision(schema).catch(() => null);
        await ablage.schreibeMetadaten(
          ziel,
          ablage.baueMetadaten({
            schema,
            zeitpunkt,
            format: komprimieren ? 'sql.gz' : 'sql',
            art,
            revision: rev,
            benutzer: zugang.benutzer,
            datenbank: `${zugang.host}:${zugang.port}`,
            bytes: geschrieben,
            sha256: pruefsumme,
            app: appVersion,
          }),
        );
      } catch (e) {
        warnung = `Die Metadaten konnten nicht gespeichert werden: ${e.message}`;
      }
      return {
        ok: true,
        daten: {
          datei: ziel,
          bytes: geschrieben,
          bytesUnkomprimiert: gelesen,
          sha256: pruefsumme,
          komprimiert: komprimieren,
          dauerMs: Date.now() - beginn,
          ...(warnung ? { warnung } : {}),
        },
      };
    } catch (e) {
      if (teil) await fsp.rm(teil, { force: true }).catch(() => undefined);
      return fehler(`Die Sicherung ist fehlgeschlagen: ${e.message}`);
    } finally {
      await optionen?.loeschen();
      if (!erfolg && schemaOrdnerPfad) await ablage.raeumeAuf(schemaOrdnerPfad);
      laufend = null;
    }
  }

  function abbrechen() {
    laufend?.abbrechen();
  }

  return { starten, abbrechen, istBeschaeftigt: () => laufend !== null };
}

module.exports = {
  SCHEMA_MUSTER,
  baueOptionsdatei,
  baueArgumente,
  dateiname,
  istVollstaendig,
  uebersetzeDumpFehler,
  erzeugeDumpdienst,
  freierName,
  legeAb,
};
