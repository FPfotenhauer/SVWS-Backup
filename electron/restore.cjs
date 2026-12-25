'use strict';

/**
 * Wiederherstellen eines SQL-Dumps mit dem Client `mariadb` (ADR 0008).
 *
 * Schutzmaßnahmen:
 * - Die Quelle wird vor jeder Änderung geprüft (Endung, gzip lesbar, Schlusszeile `-- Dump completed`).
 * - Standardziel ist ein NEUES Schema. Ein vorhandenes Schema wird nur ersetzt, wenn sein Name bestätigt wurde
 *   (die Prüfung steht hier im Hauptprozess, nicht nur in der Oberfläche), und vorher wird standardmäßig eine
 *   Sicherheitssicherung angelegt. Schlägt sie fehl, wird nichts verändert.
 * - Ersetzen heißt `DROP DATABASE` + `CREATE DATABASE`, damit kein Mischstand aus alten und neuen Tabellen entsteht.
 * - Systemschemas sind als Ziel gesperrt.
 * - Das Kennwort geht über eine temporäre Optionsdatei, nie über die Kommandozeile.
 */

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { Transform, Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { spawn: echterSpawn } = require('node:child_process');
const { erzeugeOptionsdatei } = require('./optionsdatei.cjs');
const { istErlaubtesZielschema } = require('./verbindung.cjs');
const { istVollstaendig } = require('./dump.cjs');
const zip = require('./zip.cjs');

const ENDE_BYTES = 4096;
const STDERR_MAX = 8192;
const FORTSCHRITT_INTERVALL_MS = 250;

/** Dateien, die ein Restore lesen kann. */
function istSicherungsdatei(name) {
  return /\.sql(\.gz)?$/i.test(name);
}

const fehler = (text, extra = {}) => ({ ok: false, fehler: text, ...extra });

/** Längste Zeile, die für die Suche zusammengesetzt wird (längere sind Daten, keine Definitionen). */
const ZEILE_MAX = 256 * 1024;
/** Die `INSERT`-Zeile von `Schema_Status` ist kurz; längere Zeilen gehören zu anderen Tabellen. */
const STATUS_ZEILE_MAX = 300;

/**
 * Sucht im SQL-Text nach Definitionen (Trigger, Routinen, Ansichten …), die das Quellschema ausdrücklich nennen
 * (`quelle`.`tabelle`). MariaDB speichert solche Namen so, wie sie geschrieben wurden; ein Dump schreibt sie nicht um.
 * Beim Einspielen unter anderem Namen würden diese Anweisungen das **Quellschema** verändern.
 *
 * `INSERT`-Zeilen (die Daten) und Kommentare werden übersprungen. Arbeitet auf Datenblöcken, ohne die Datei im
 * Speicher zu halten.
 */
function erzeugeSchemaSuche() {
  /** Revision des SVWS-Schemas: erster Wert der einzigen Zeile von `Schema_Status`. */
  let revision = null;
  let statusZeile = false;
  let rest = '';
  let ueberspringen = false;
  let zeilenNr = 0;
  let quelle = null;
  let muster = null;
  let treffer = false;

  function zeile(text) {
    zeilenNr++;
    if (quelle === null && zeilenNr < 40) {
      const kopf = /^-- Host:.*\sDatabase:\s+`?([^`\s]+)`?\s*$/.exec(text);
      if (kopf) {
        quelle = kopf[1];
        const roh = quelle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        muster = new RegExp(`(^|[^A-Za-z0-9_$\`])\`?${roh}\`?\\s*\\.\\s*\`?[A-Za-z0-9_$]`, 'i');
      }
      return;
    }
    if (treffer || muster === null || text.startsWith('--')) return;
    if (muster.test(text)) treffer = true;
  }

  return {
    verarbeite(chunk) {
      const text = rest + chunk.toString('latin1');
      const teile = text.split('\n');
      rest = teile.pop() ?? '';
      for (const z of teile) {
        if (ueberspringen) {
          ueberspringen = false;
          continue;
        }
        // Neuere Versionen von mariadb-dump setzen die Werte in die Zeile nach `VALUES`.
        const status = statusZeile || /^INSERT INTO `?Schema_Status`?[ (]/i.test(z);
        if (status) {
          const wert = (statusZeile ? /^\s*\((\d+)/ : /VALUES\s*\((\d+)/i).exec(z);
          if (wert && revision === null) revision = Number(wert[1]);
          statusZeile = !statusZeile && !wert && /VALUES\s*$/i.test(z);
          continue;
        }
        if (z.startsWith('INSERT INTO') || z.startsWith('REPLACE INTO')) continue;
        zeile(z);
      }
      // Kurze Anfänge aufheben: Erst mit dem Tabellennamen steht fest, ob es die Zeile mit der Revision ist.
      if (((rest.startsWith('INSERT INTO') || rest.startsWith('REPLACE INTO')) && rest.length > STATUS_ZEILE_MAX) || rest.length > ZEILE_MAX) {
        ueberspringen = true;
        rest = '';
      }
    },
    ergebnis() {
      if (rest !== '' && !ueberspringen && !/^(INSERT|REPLACE) INTO/.test(rest)) zeile(rest);
      return { quellschema: quelle, qualifiziertFuer: treffer ? quelle : null, revision };
    },
  };
}

/**
 * Öffnet eine SQL-Sicherung (`.sql`, `.sql.gz` oder ein ZIP mit einer davon): Strom der gespeicherten Bytes, deren
 * Anzahl und die Stufen zum Entpacken.
 */
async function oeffneQuelle(pfad) {
  if (/\.zip$/i.test(pfad)) {
    const r = await zip.findeSicherung(pfad);
    if (!r.ok) return r;
    if (r.daten.art !== 'sql') return fehler('Das ZIP-Archiv enthält eine SQLite-Sicherung und keinen SQL-Dump.');
    const { strom, stufen } = await zip.oeffneEintrag(pfad, r.daten.eintrag);
    if (/\.gz$/i.test(r.daten.eintrag.name)) stufen.push(zlib.createGunzip());
    return { ok: true, daten: { strom, stufen, bytes: r.daten.eintrag.gepackt } };
  }
  const { size } = await fsp.stat(pfad);
  return { ok: true, daten: { strom: fs.createReadStream(pfad), stufen: /\.gz$/i.test(pfad) ? [zlib.createGunzip()] : [], bytes: size } };
}

/**
 * Prüft eine Sicherungsdatei, ohne etwas zu verändern.
 *
 * @returns {Promise<{ok: true, daten: {pfad: string, bytes: number, komprimiert: boolean}} | {ok: false, fehler: string}>}
 */
async function pruefeDatei(pfad) {
  if (typeof pfad !== 'string' || pfad === '') return fehler('Keine Datei angegeben.');
  let stat;
  try {
    stat = await fsp.stat(pfad);
  } catch {
    return fehler('Die Datei wurde nicht gefunden.');
  }
  if (!stat.isFile()) return fehler('Das ist keine Datei.');
  const istZip = /\.zip$/i.test(pfad);
  if (!istSicherungsdatei(pfad) && !istZip) return fehler('Es werden nur .sql- und .sql.gz-Dateien sowie ZIP-Archive damit unterstützt.');
  const komprimiert = istZip || /\.gz$/i.test(pfad);

  let ende = Buffer.alloc(0);
  const suche = erzeugeSchemaSuche();
  const sammler = new Writable({
    write(chunk, _kodierung, weiter) {
      ende = Buffer.concat([ende, chunk]).subarray(-ENDE_BYTES);
      suche.verarbeite(chunk);
      weiter();
    },
  });
  let bytes;
  try {
    const quelle = await oeffneQuelle(pfad);
    if (!quelle.ok) return quelle;
    bytes = quelle.daten.bytes;
    await pipeline(quelle.daten.strom, ...quelle.daten.stufen, sammler);
  } catch (e) {
    return fehler(
      komprimiert && String(e.code ?? '').startsWith('Z_')
        ? 'Die komprimierte Datei ist beschädigt oder unvollständig.'
        : `Die Datei konnte nicht gelesen werden: ${e.message}`,
    );
  }
  if (!istVollstaendig(ende.toString('utf8'))) {
    return fehler('Die Datei ist unvollständig (Schlusszeile „-- Dump completed“ fehlt) und wird nicht eingespielt.');
  }
  const ergebnis = suche.ergebnis();
  return { ok: true, daten: { pfad, bytes, komprimiert, ...ergebnis } };
}

/** Sicherungsdateien im Ordner (nicht rekursiv), neueste zuerst. */
async function listeSicherungsdateien(ordner) {
  if (!ordner) return [];
  let eintraege;
  try {
    eintraege = await fsp.readdir(ordner, { withFileTypes: true });
  } catch {
    return [];
  }
  const dateien = [];
  for (const eintrag of eintraege) {
    if (!eintrag.isFile() || !(istSicherungsdatei(eintrag.name) || /\.(sqlite3?|db|zip)$/i.test(eintrag.name))) continue;
    const pfad = path.join(ordner, eintrag.name);
    try {
      const stat = await fsp.stat(pfad);
      dateien.push({ name: eintrag.name, pfad, bytes: stat.size, geaendert: stat.mtimeMs });
    } catch {
      /* verschwunden: ignorieren */
    }
  }
  return dateien.sort((a, b) => b.geaendert - a.geaendert);
}

/** Aus `svws_schule_2026-12-25_090507.sql.gz` den Schemanamen `svws_schule` ableiten (sonst `null`). */
function schemaAusDateiname(name) {
  const treffer = /^(.+?)_\d{4}-\d{2}-\d{2}_\d{6}(?:-\d+)?\.sql(?:\.gz)?$/i.exec(name);
  return treffer ? treffer[1] : null;
}

/** Verständliche Meldung aus der Fehlerausgabe von `mariadb`. */
function uebersetzeRestoreFehler(stderr, kennwort) {
  const text = kennwort ? stderr.split(kennwort).join('***') : stderr;
  const zeile = /\bat line (\d+)\b/i.exec(text);
  const ort = zeile ? ` (Zeile ${zeile[1]} der Datei)` : '';
  if (/\b1045\b|Access denied for user/i.test(text) && !/to database|command denied/i.test(text)) {
    return 'Benutzer oder Kennwort sind falsch.';
  }
  if (/\b(1044|1142|1227|1370|1143|1146)\b.*(denied)|command denied|to database/i.test(text)) {
    return `Dem Benutzer fehlen Rechte zum Einspielen (nötig: CREATE, ALTER, DROP, INSERT, INDEX, REFERENCES, CREATE VIEW, CREATE ROUTINE, ALTER ROUTINE, TRIGGER, EVENT)${ort}.`;
  }
  if (/\b1153\b|max_allowed_packet/i.test(text)) {
    return `Ein Datensatz ist größer als max_allowed_packet des Servers${ort}. Bitte den Wert am Server erhöhen.`;
  }
  if (/\b1049\b|Unknown database/i.test(text)) return 'Das Zielschema existiert nicht.';
  if (/\b(2002|2003|2013)\b|Can't connect|Lost connection/i.test(text)) return 'Keine Verbindung zur MariaDB.';
  if (/SSL|TLS|certificate/i.test(text)) return 'Die verschlüsselte Verbindung ist fehlgeschlagen (TLS-Zertifikat). Ein selbst signiertes Zertifikat kann in den Einstellungen freigegeben werden.';
  const zeilen = text.split('\n').map((z) => z.trim()).filter(Boolean);
  return zeilen.length > 0 ? `mariadb: ${zeilen[zeilen.length - 1]}` : 'Das Einspielen ist fehlgeschlagen.';
}

/**
 * Erzeugt den Restore-Dienst.
 *
 * @param {object} abhaengigkeiten
 * @param {() => object | null} abhaengigkeiten.sitzung Zugangsdaten (nur im Hauptprozess)
 * @param {() => {client: string | null}} abhaengigkeiten.werkzeuge
 * @param {object} abhaengigkeiten.verbindung Verbindungsdienst (schemaInfo, schemaAnlegen, schemaLeeren, schemaLoeschen)
 * @param {{starten: Function, abbrechen: Function}} abhaengigkeiten.dump Dump-Dienst für die Sicherheitssicherung
 * @param {() => boolean} [abhaengigkeiten.istAnderesBeschaeftigt]
 * @param {typeof echterSpawn} [abhaengigkeiten.spawn]
 * @param {string} [abhaengigkeiten.tempVerzeichnis]
 */
function erzeugeRestoredienst({
  sitzung,
  werkzeuge,
  verbindung,
  dump,
  istAnderesBeschaeftigt = () => false,
  spawn = echterSpawn,
  tempVerzeichnis = os.tmpdir(),
}) {
  /** @type {{abbrechen: () => void} | null} */
  let laufend = null;
  /** Schemas, die dieser Dienst in dieser Sitzung neu angelegt hat und nicht erfolgreich befüllen konnte. */
  const angelegt = new Set();

  async function starten({ quelle, art, schema, bestaetigung, sicherheitssicherung = true, onFortschritt = () => undefined }) {
    if (laufend !== null || istAnderesBeschaeftigt()) return fehler('Es läuft bereits ein Vorgang.');
    const zugang = sitzung();
    if (zugang === null) return fehler('Nicht angemeldet.');
    if (art !== 'neu' && art !== 'ersetzen') return fehler('Unbekannte Art der Wiederherstellung.');
    if (!istErlaubtesZielschema(schema)) return fehler('Ungültiger oder gesperrter Schemaname.');
    const programm = werkzeuge().client;
    if (programm === null) return fehler('mariadb wurde nicht gefunden. Bitte den MariaDB-Client installieren.');
    // Die Bestätigung wird hier erzwungen, nicht nur in der Oberfläche.
    if (art === 'ersetzen' && bestaetigung !== schema) {
      return fehler('Zum Ersetzen muss der Name des Schemas zur Bestätigung eingegeben werden.');
    }

    let abgebrochen = false;
    let kind = null;
    laufend = {
      abbrechen: () => {
        abgebrochen = true;
        dump.abbrechen();
        kind?.kill();
      },
    };

    const beginn = Date.now();
    let optionen = null;
    let sicherung = null;
    let veraendert = false;
    try {
      const melde = (phase, extra = {}) => onFortschritt({ phase, dauerMs: Date.now() - beginn, ...extra });

      melde('pruefen');
      const geprueft = await pruefeDatei(quelle);
      if (!geprueft.ok) return fehler(geprueft.fehler);
      if (geprueft.daten.qualifiziertFuer && geprueft.daten.qualifiziertFuer !== schema) {
        return fehler(`Diese Sicherung enthält Objekte (z. B. Trigger oder Routinen), die das Schema „${geprueft.daten.qualifiziertFuer}“ ausdrücklich nennen. Unter dem Namen „${schema}“ würden sie das Schema „${geprueft.daten.qualifiziertFuer}“ verändern. Bitte unter dem ursprünglichen Namen wiederherstellen.`);
      }
      const gesamt = geprueft.daten.bytes;

      const info = await verbindung.schemaInfo(schema);
      if (!info.ok) return fehler(info.fehler);
      if (art === 'neu' && info.daten.existiert) {
        return fehler('Das Schema existiert bereits. Zum Überschreiben „Vorhandenes Schema ersetzen“ wählen.');
      }
      if (art === 'ersetzen' && !info.daten.existiert) return fehler('Das Schema existiert nicht.');

      if (art === 'ersetzen' && sicherheitssicherung) {
        melde('sicherheitssicherung');
        const dumpErgebnis = await dump.starten({
          schema,
          komprimieren: true,
          art: 'sicherheitssicherung',
          onFortschritt: (p) => melde('sicherheitssicherung', { bytesGelesen: p.bytesGelesen }),
        });
        if (!dumpErgebnis.ok) {
          return fehler(`Die Sicherheitssicherung ist fehlgeschlagen. Das Schema wurde nicht verändert. ${dumpErgebnis.fehler}`, {
            abgebrochen: dumpErgebnis.abgebrochen === true,
          });
        }
        sicherung = dumpErgebnis.daten.datei;
      }
      if (abgebrochen) return fehler('Abgebrochen. Das Schema wurde nicht verändert.', { abgebrochen: true, sicherung });

      melde('vorbereiten');
      const vorbereitet = art === 'neu' ? await verbindung.schemaAnlegen(schema) : await verbindung.schemaLeeren(schema);
      if (!vorbereitet.ok) return fehler(vorbereitet.fehler);
      veraendert = true;
      if (art === 'neu') angelegt.add(schema);

      // Ab hier ist das Zielschema leer bzw. neu und wird befüllt.
      optionen = await erzeugeOptionsdatei(zugang, tempVerzeichnis);
      let gelesen = 0;
      let letzteMeldung = 0;
      const zaehler = new Transform({
        transform(chunk, _kodierung, weiter) {
          gelesen += chunk.length;
          const t = Date.now();
          if (t - letzteMeldung >= FORTSCHRITT_INTERVALL_MS) {
            letzteMeldung = t;
            melde('einspielen', { bytesGelesen: gelesen, bytesGesamt: gesamt });
          }
          weiter(null, chunk);
        },
      });
      const quelldaten = await oeffneQuelle(geprueft.daten.pfad);
      if (!quelldaten.ok) return fehler(quelldaten.fehler, { schemaUnvollstaendig: true, schema, neuAngelegt: art === 'neu', sicherung });
      melde('einspielen', { bytesGelesen: 0, bytesGesamt: gesamt });

      kind = spawn(
        programm,
        [
          `--defaults-extra-file=${optionen.pfad}`,
          '--default-character-set=utf8mb4',
          '--max-allowed-packet=256M',
          `--database=${schema}`,
        ],
        { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true, shell: false },
      );
      let stderr = '';
      kind.stderr.on('data', (daten) => {
        if (stderr.length < STDERR_MAX) stderr += daten.toString('utf8');
      });
      const kindEnde = new Promise((aufloesen) => {
        kind.once('error', (e) => aufloesen({ startFehler: e }));
        kind.once('close', (code, signal) => aufloesen({ code, signal }));
      });
      const streamEnde = pipeline(quelldaten.daten.strom, zaehler, ...quelldaten.daten.stufen, kind.stdin).then(
        () => null,
        (e) => {
          kind.kill();
          return e;
        },
      );
      if (abgebrochen) kind.kill();

      const [prozess, streamFehler] = await Promise.all([kindEnde, streamEnde]);
      await optionen.loeschen();
      melde('einspielen', { bytesGelesen: gelesen, bytesGesamt: gesamt });

      const unvollstaendig = { schemaUnvollstaendig: true, schema, neuAngelegt: art === 'neu', sicherung };
      if (abgebrochen) return fehler('Abgebrochen. Das Zielschema ist unvollständig.', { abgebrochen: true, ...unvollstaendig });
      if (prozess.startFehler) return fehler(`mariadb konnte nicht gestartet werden: ${prozess.startFehler.message}`, unvollstaendig);
      if (streamFehler && String(streamFehler.code ?? '').startsWith('Z_')) {
        return fehler('Die komprimierte Datei ist beschädigt. Das Zielschema ist unvollständig.', unvollstaendig);
      }
      if (prozess.code !== 0) return fehler(uebersetzeRestoreFehler(stderr, zugang.kennwort), unvollstaendig);
      if (streamFehler && streamFehler.code !== 'EPIPE' && streamFehler.code !== 'ERR_STREAM_PREMATURE_CLOSE') {
        return fehler(`Lesen der Sicherung fehlgeschlagen: ${streamFehler.message}`, unvollstaendig);
      }

      angelegt.delete(schema);
      return {
        ok: true,
        daten: { schema, art, bytes: gesamt, dauerMs: Date.now() - beginn, sicherung },
      };
    } catch (e) {
      return fehler(`Die Wiederherstellung ist fehlgeschlagen: ${e.message}`, veraendert ? { schemaUnvollstaendig: true, schema, neuAngelegt: art === 'neu', sicherung } : {});
    } finally {
      await optionen?.loeschen();
      laufend = null;
    }
  }

  /** Löscht ein Schema, das dieser Dienst neu angelegt, aber nicht vollständig befüllt hat. Sonst nichts. */
  async function loescheAngelegtesSchema(schema) {
    if (laufend !== null) return fehler('Es läuft bereits ein Vorgang.');
    if (typeof schema !== 'string' || !angelegt.has(schema)) {
      return fehler('Dieses Schema wurde nicht von diesem Vorgang angelegt und wird deshalb nicht gelöscht.');
    }
    const r = await verbindung.schemaLoeschen(schema);
    if (r.ok) angelegt.delete(schema);
    return r.ok ? { ok: true, daten: { schema } } : r;
  }

  function abbrechen() {
    laufend?.abbrechen();
  }

  return { starten, abbrechen, loescheAngelegtesSchema, istBeschaeftigt: () => laufend !== null };
}

module.exports = {
  istSicherungsdatei,
  pruefeDatei,
  listeSicherungsdateien,
  schemaAusDateiname,
  uebersetzeRestoreFehler,
  erzeugeRestoredienst,
};
