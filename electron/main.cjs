'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require('electron');
const mariadb = require('mariadb');
const { sucheWerkzeuge } = require('./werkzeuge.cjs');
const { erzeugeVerbindungsdienst, pruefeDatenbankServer } = require('./verbindung.cjs');
const { erzeugeDumpdienst } = require('./dump.cjs');
const { erzeugeSqlitedienst, pruefeServerUrl, istSqliteSicherung, pruefeSqliteDatei, pruefeSqliteZip } = require('./svwsApi.cjs');
const { erzeugeEinstellungen } = require('./einstellungen.cjs');
const ablage = require('./ablage.cjs');
const { erzeugeRestoredienst, pruefeDatei } = require('./restore.cjs');
const { erzeugeSchemadienst } = require('./schemadienst.cjs');
const { findeSicherung } = require('./zip.cjs');
const { leseEnvDatei } = require('./umgebung.cjs');
const { MINDEST, erzeugeFensterzustand } = require('./fenster.cjs');

const verbindung = erzeugeVerbindungsdienst({ driver: mariadb });
/** Einstellungen werden erst nach `app.whenReady()` angelegt (Pfad des Benutzerverzeichnisses). */
let einstellungen = null;
/** Sucht die MariaDB-Programme; ein manuell gewähltes Verzeichnis (Einstellungen) hat Vorrang. */
function sucheWerkzeugeMitEinstellung() {
  const manuell = einstellungen?.mariadbVerzeichnis() ?? null;
  const zusatzVerzeichnisse = manuell ? [manuell, path.join(manuell, 'bin')] : [];
  return { ...sucheWerkzeuge({ zusatzVerzeichnisse }), verzeichnis: manuell };
}
const dump = erzeugeDumpdienst({
  sitzung: () => verbindung.aktuelleSitzung(),
  werkzeuge: sucheWerkzeugeMitEinstellung,
  zielordner: () => einstellungen?.zielordner() ?? null,
  revision: (schema) => sqlite.revisionFuer(schema),
  appVersion: app.getVersion(),
});
/** Serveradresse und Zertifikatsfreigabe; die Freigabe gilt nur für die Adresse, für die sie erteilt wurde. */
function serverEinstellung() {
  const url = einstellungen?.serverUrl() ?? null;
  const gepr = pruefeServerUrl(url);
  const selbstsigniert = gepr.ok && einstellungen?.selbstsigniertFuer() === gepr.daten.origin;
  return { url, selbstsigniert };
}
const sqlite = erzeugeSqlitedienst({
  sitzung: () => verbindung.aktuelleSitzung(),
  zielordner: () => einstellungen?.zielordner() ?? null,
  server: serverEinstellung,
  verbindung,
  appVersion: app.getVersion(),
});
const restore = erzeugeRestoredienst({
  sitzung: () => verbindung.aktuelleSitzung(),
  werkzeuge: sucheWerkzeugeMitEinstellung,
  verbindung,
  dump,
  istAnderesBeschaeftigt: () => dump.istBeschaeftigt() || sqlite.istBeschaeftigt(),
});
const schemadienst = erzeugeSchemadienst({ verbindung, dump, svws: sqlite, restore, quellArt });

/** Es läuft immer nur ein Vorgang. */
const istBeschaeftigt = () => dump.istBeschaeftigt() || sqlite.istBeschaeftigt() || restore.istBeschaeftigt() || schemadienst.istBeschaeftigt();

/**
 * Quelldateien für den Restore, die der Hauptprozess selbst angeboten (Liste des Sicherungsordners) oder per
 * Dateidialog bekommen hat. Die Oberfläche kann keinen beliebigen Pfad zum Einlesen vorgeben.
 */
const erlaubteQuellen = new Set();
/** In dieser Sitzung wiederhergestellte Schemas: Nur sie hebt die App an oder richtet sie am SVWS-Server ein. */
const wiederhergestellt = new Set();
function merkeWiederhergestellt(antwort) {
  if (antwort.ok) wiederhergestellt.add(antwort.daten.schema);
  return antwort;
}
/** Womit eine Sicherung eingespielt wird: `sql` (Client `mariadb`) oder `sqlite` (SVWS-Server). Bei ZIP zählt der Inhalt. */
async function quellArt(pfad) {
  if (!/\.zip$/i.test(pfad)) return { ok: true, daten: istSqliteSicherung(pfad) ? 'sqlite' : 'sql' };
  const r = await findeSicherung(pfad);
  return r.ok ? { ok: true, daten: r.daten.art } : r;
}
const FEHLER_QUELLE = { ok: false, fehler: 'Die Datei wurde nicht über die Auswahl angeboten.' };
const FEHLER_BELEGT = { ok: false, fehler: 'Es läuft bereits ein Vorgang.' };

/** Ein ZIP kann auch einen SQL-Dump enthalten (`sql.zip`); das zeigt nur sein Inhalt. */
async function formatVon(pfad, format) {
  if (format !== 'zip') return format;
  const art = await quellArt(pfad);
  return art.ok && art.daten === 'sql' ? 'sql.zip' : 'zip';
}

/** Beschreibung einer Sicherungsdatei für die Oberfläche; merkt sich den Pfad als erlaubte Quelle. */
async function dateiBeschreibung(pfad) {
  const stat = await fs.promises.stat(pfad);
  erlaubteQuellen.add(pfad);
  const name = path.basename(pfad);
  const format = await formatVon(pfad, ablage.formatAusName(name));
  const meta = await ablage.leseMetadaten(pfad);
  const ausName = /^(.+?)_\d{4}-\d{2}-\d{2}_\d{6}(?:-\d+)?\./i.exec(name)?.[1] ?? null;
  return { name, pfad, bytes: stat.size, geaendert: stat.mtimeMs, format: format ?? 'sql', schema: meta?.schema ?? ausName, meta };
}

/** Einstellungen für die Oberfläche (ohne Zugangsdaten). */
function aktuelleEinstellungen() {
  const server = serverEinstellung();
  return {
    zielordner: einstellungen?.zielordner() ?? null,
    voreinstellung: einstellungen?.istVoreinstellung() ?? false,
    serverUrl: server.url,
    serverVoreinstellung: einstellungen?.istServerVoreinstellung() ?? false,
    selbstsigniert: server.selbstsigniert,
    datenbankServer: einstellungen?.datenbankServer() ?? null,
    datenbankTls: einstellungen?.datenbankTls() ?? { modus: 'auto', zertifikatVertrauen: false },
  };
}

/** Vite-Dev-Server (Port wie in vite.config.ts). */
const DEV_URL = 'http://localhost:1420';
const isDev = !app.isPackaged && process.env.SVWS_BACKUP_DEV === '1';

/** `true`, wenn die URL zur eigenen Oberfläche gehört. */
function isAppUrl(url) {
  if (isDev) {
    try {
      return new URL(url).origin === DEV_URL;
    } catch {
      return false;
    }
  }
  return url.startsWith('file://');
}

/**
 * Die IPC-Operationen der Oberfläche (ADR 0002). Feste Operationen, keine freie Befehlsausführung.
 * Jeder Handler bekommt das IPC-Ereignis und danach die Argumente der Oberfläche.
 */
const IPC_HANDLERS = {
  'app:info': () => ({ name: app.getName(), version: app.getVersion() }),
  'werkzeuge:suchen': () => sucheWerkzeugeMitEinstellung(),
  'werkzeuge:verzeichnisWaehlen': async (event) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    const fenster = BrowserWindow.fromWebContents(event.sender);
    const auswahl = await dialog.showOpenDialog(fenster, {
      title: 'Ordner der MariaDB-Programme (bin)',
      defaultPath: einstellungen?.mariadbVerzeichnis() ?? undefined,
      properties: ['openDirectory'],
    });
    if (auswahl.canceled || auswahl.filePaths.length === 0) return { ok: false, fehler: 'Abgebrochen.', abgebrochen: true };
    const ordner = auswahl.filePaths[0];
    const treffer = sucheWerkzeuge({ zusatzVerzeichnisse: [ordner, path.join(ordner, 'bin')], env: {} });
    if (!treffer.dump && !treffer.client) {
      return { ok: false, fehler: 'In diesem Ordner wurde weder mariadb-dump noch mariadb gefunden. Wählen Sie den Ordner „bin“ der MariaDB-Installation.' };
    }
    einstellungen.setzeMariadbVerzeichnis(ordner);
    return { ok: true, daten: sucheWerkzeugeMitEinstellung() };
  },
  'werkzeuge:verzeichnisZuruecksetzen': () => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    einstellungen.setzeMariadbVerzeichnis(null);
    return { ok: true, daten: sucheWerkzeugeMitEinstellung() };
  },
  'verbindung:verbinden': async (_event, eingabe) => {
    // TLS kommt ausschließlich aus den gespeicherten Einstellungen, nicht aus der Oberfläche.
    const tls = einstellungen?.datenbankTls() ?? { modus: 'auto', zertifikatVertrauen: false };
    const { tls: _ignoriert, zertifikatVertrauen: _ignoriert2, ...rest } = eingabe ?? {};
    const antwort = await verbindung.verbinden({
      ...rest,
      ...(tls.modus === 'auto' ? {} : { tls: tls.modus === 'ein' }),
      zertifikatVertrauen: tls.zertifikatVertrauen,
    });
    // Es gibt nur einen gemerkten Datenbankserver: Was in der Anmeldemaske funktioniert hat, steht auch in den Einstellungen.
    if (antwort.ok) {
      const server = pruefeDatenbankServer(antwort.daten);
      if (server.ok) einstellungen.setzeDatenbankServer(server.daten);
    }
    return antwort;
  },
  'einstellungen:datenbankServerSetzen': (_event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    const gepr = pruefeDatenbankServer(eingabe);
    if (!gepr.ok) return gepr;
    einstellungen.setzeDatenbankServer(gepr.daten);
    return { ok: true, daten: aktuelleEinstellungen() };
  },
  'einstellungen:datenbankSetzen': (_event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    einstellungen.setzeDatenbankTls({ modus: eingabe?.modus, zertifikatVertrauen: eingabe?.zertifikatVertrauen });
    return { ok: true, daten: aktuelleEinstellungen() };
  },
  'verbindung:schemata': () => verbindung.schemata(),
  'verbindung:schemaGroessen': () => verbindung.schemaGroessen(),
  'verbindung:abmelden': () => {
    wiederhergestellt.clear();
    verbindung.abmelden();
  },
  'einstellungen:lesen': () => aktuelleEinstellungen(),
  'einstellungen:zielordnerWaehlen': async (event) => {
    const fenster = BrowserWindow.fromWebContents(event.sender);
    const auswahl = await dialog.showOpenDialog(fenster, {
      title: 'Sicherungsordner',
      defaultPath: einstellungen?.zielordner() ?? undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!auswahl.canceled && auswahl.filePaths.length > 0) einstellungen.setzeZielordner(auswahl.filePaths[0]);
    return aktuelleEinstellungen();
  },
  'einstellungen:serverSetzen': (_event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    const gepr = pruefeServerUrl(eingabe?.url);
    if (!gepr.ok) return gepr;
    einstellungen.setzeServer({ url: gepr.daten.url, selbstsigniertFuer: eingabe?.selbstsigniert === true ? gepr.daten.origin : null });
    return { ok: true, daten: aktuelleEinstellungen() };
  },
  'dump:starten': (event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    return dump.starten({
      schema: eingabe?.schema,
      komprimieren: eingabe?.komprimieren !== false,
      onFortschritt: (fortschritt) => {
        if (!event.sender.isDestroyed()) event.sender.send('dump:fortschritt', fortschritt);
      },
    });
  },
  'dump:abbrechen': () => dump.abbrechen(),
  'sqlite:starten': (event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    return sqlite.starten({
      schema: eingabe?.schema,
      zip: eingabe?.zip === true,
      onFortschritt: (fortschritt) => {
        if (!event.sender.isDestroyed()) event.sender.send('sqlite:fortschritt', fortschritt);
      },
    });
  },
  'sqlite:abbrechen': () => sqlite.abbrechen(),
  'svws:schemata': () => sqlite.svwsSchemata(),
  'restore:dateien': async () => {
    const liste = await ablage.listeSicherungen(einstellungen?.zielordner() ?? null);
    for (const datei of liste) {
      erlaubteQuellen.add(datei.pfad);
      if (datei.meta === null) datei.format = await formatVon(datei.pfad, datei.format);
    }
    return liste;
  },
  'restore:dateiWaehlen': async (event) => {
    const fenster = BrowserWindow.fromWebContents(event.sender);
    const auswahl = await dialog.showOpenDialog(fenster, {
      title: 'Sicherung auswählen',
      defaultPath: einstellungen?.zielordner() ?? undefined,
      properties: ['openFile'],
      filters: [
        { name: 'Sicherungen (SQL, SQLite)', extensions: ['sql', 'gz', 'sqlite', 'sqlite3', 'db', 'zip'] },
        { name: 'Alle Dateien', extensions: ['*'] },
      ],
    });
    if (auswahl.canceled || auswahl.filePaths.length === 0) return null;
    return dateiBeschreibung(auswahl.filePaths[0]);
  },
  'sicherungen:loeschen': async (_event, pfad) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    if (!erlaubteQuellen.has(pfad)) return FEHLER_QUELLE;
    const r = await ablage.loescheSicherung(einstellungen?.zielordner() ?? null, pfad);
    if (r.ok) erlaubteQuellen.delete(pfad);
    return r;
  },
  'sicherungen:anzeigen': (_event, pfad) => {
    if (!erlaubteQuellen.has(pfad)) return FEHLER_QUELLE;
    shell.showItemInFolder(pfad);
    return { ok: true, daten: {} };
  },
  'restore:pruefen': async (_event, pfad) => {
    if (!erlaubteQuellen.has(pfad)) return FEHLER_QUELLE;
    const art = await quellArt(pfad);
    if (!art.ok) return art;
    const r = art.daten === 'sql' ? await pruefeDatei(pfad) : /\.zip$/i.test(pfad) ? await pruefeSqliteZip(pfad) : await pruefeSqliteDatei(pfad);
    if (!r.ok) return r;
    // Prüfsumme aus den Metadaten (ADR 0012): erkennt Beschädigungen und Veränderungen.
    const pruefsumme = await ablage.pruefePruefsumme(pfad).catch(() => 'unbekannt');
    if (pruefsumme === 'abweichend') {
      return { ok: false, fehler: 'Die Prüfsumme der Datei stimmt nicht mit den Metadaten der Sicherung überein. Die Datei wurde verändert oder ist beschädigt und wird nicht eingespielt.' };
    }
    const serverRevision = await sqlite.serverRevision();
    return { ok: true, daten: { pfad, revision: r.daten.revision ?? null, serverRevision, bytes: r.daten.bytes, komprimiert: r.daten.komprimiert ?? false, pruefsumme, quellschema: r.daten.quellschema ?? null, qualifiziertFuer: r.daten.qualifiziertFuer ?? null } };
  },
  'restore:zielInfo': (_event, schema) => verbindung.schemaInfo(schema),
  'restore:starten': async (event, eingabe) => {
    if (!erlaubteQuellen.has(eingabe?.quelle)) return FEHLER_QUELLE;
    const onFortschritt = (fortschritt) => {
      if (!event.sender.isDestroyed()) event.sender.send('restore:fortschritt', fortschritt);
    };
    const quelle = await quellArt(eingabe.quelle);
    if (!quelle.ok) return quelle;
    if (quelle.daten === 'sqlite') {
      // SQLite-Restore über die API des SVWS-Servers (ADR 0008): braucht den `mariadb`-Client nicht.
      if (istBeschaeftigt()) return FEHLER_BELEGT;
      return merkeWiederhergestellt(await sqlite.importieren({
        quelle: eingabe.quelle,
        art: eingabe.art,
        schema: eingabe.schema,
        bestaetigung: eingabe.bestaetigung,
        sicherheitssicherung: eingabe.sicherheitssicherung !== false,
        schemaBenutzer: eingabe.schemaBenutzer,
        schemaKennwort: eingabe.schemaKennwort,
        onFortschritt,
      }));
    }
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    return merkeWiederhergestellt(await restore.starten({
      quelle: eingabe.quelle,
      art: eingabe.art,
      schema: eingabe.schema,
      bestaetigung: eingabe.bestaetigung,
      sicherheitssicherung: eingabe.sicherheitssicherung !== false,
      onFortschritt: (fortschritt) => {
        if (!event.sender.isDestroyed()) event.sender.send('restore:fortschritt', fortschritt);
      },
    }));
  },
  'restore:revision': async (_event, schema) => {
    const [stand, serverRevision, liste] = await Promise.all([verbindung.schemaRevision(schema), sqlite.serverRevision(), sqlite.svwsSchemata()]);
    if (!stand.ok) return stand;
    const eintrag = liste.ok ? liste.daten.find((e) => e.name.toLowerCase() === String(schema).toLowerCase()) : undefined;
    return { ok: true, daten: { ...stand.daten, serverRevision, eingerichtet: eintrag?.inKonfiguration ?? null } };
  },
  'restore:anheben': (_event, schema) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    if (!wiederhergestellt.has(schema)) return { ok: false, fehler: 'Angehoben werden nur Schemas, die in dieser Sitzung wiederhergestellt wurden.' };
    return sqlite.anheben(schema);
  },
  'restore:einrichten': (_event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    if (!wiederhergestellt.has(eingabe?.schema)) return { ok: false, fehler: 'Eingerichtet werden nur Schemas, die in dieser Sitzung wiederhergestellt wurden.' };
    return sqlite.einrichten({ schema: eingabe.schema, benutzer: eingabe.benutzer, kennwort: eingabe.kennwort });
  },
  'schema:dateiWaehlen': async (event, weg) => {
    const dump = weg === 'dump';
    const auswahl = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender), {
      title: dump ? 'MariaDB-Dump auswählen' : 'SQLite-Backup auswählen',
      defaultPath: einstellungen?.zielordner() ?? undefined,
      properties: ['openFile'],
      filters: [
        dump ? { name: 'MariaDB-Dump (.sql, .sql.gz, .zip)', extensions: ['sql', 'gz', 'zip'] } : { name: 'SQLite-Backup (.sqlite, .db, .zip)', extensions: ['sqlite', 'sqlite3', 'db', 'zip'] },
        { name: 'Alle Dateien', extensions: ['*'] },
      ],
    });
    return auswahl.canceled || auswahl.filePaths.length === 0 ? null : dateiBeschreibung(auswahl.filePaths[0]);
  },
  'schema:anlegen': async (event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    if (eingabe?.weg !== 'schulnummer' && !erlaubteQuellen.has(eingabe?.quelle)) return FEHLER_QUELLE;
    const r = await schemadienst.anlegen({
      weg: eingabe.weg,
      schema: eingabe.schema,
      benutzer: eingabe.benutzer,
      kennwort: eingabe.kennwort,
      schulnummer: eingabe.schulnummer,
      quelle: eingabe.quelle,
      onFortschritt: (fortschritt) => {
        if (!event.sender.isDestroyed()) event.sender.send('restore:fortschritt', fortschritt);
      },
    });
    if (r.ok && r.daten.ergebnis) wiederhergestellt.add(r.daten.ergebnis.schema);
    return r;
  },
  'schema:loeschen': async (event, eingabe) => {
    if (istBeschaeftigt()) return FEHLER_BELEGT;
    const r = await schemadienst.loeschen({
      schema: eingabe?.schema,
      bestaetigung: eingabe?.bestaetigung,
      sicherung: eingabe?.sicherung !== false,
      onFortschritt: (fortschritt) => {
        if (!event.sender.isDestroyed()) event.sender.send('schema:fortschritt', fortschritt);
      },
    });
    if (r.ok) wiederhergestellt.delete(r.daten.schema);
    return r;
  },
  'schema:abbrechen': () => schemadienst.abbrechen(),
  'restore:abbrechen': () => {
    restore.abbrechen();
    sqlite.abbrechen();
  },
  'restore:neuesSchemaLoeschen': async (_event, schema) => {
    const r = await restore.loescheAngelegtesSchema(schema);
    return r.ok ? r : sqlite.loescheAngelegtesSchema(schema);
  },
};

function registerIpc() {
  for (const [channel, handler] of Object.entries(IPC_HANDLERS)) {
    // Nur Aufrufe aus der eigenen Oberfläche beantworten.
    ipcMain.handle(channel, (event, ...args) => {
      if (!isAppUrl(event.senderFrame?.url ?? '')) throw new Error('Nicht erlaubt');
      return handler(event, ...args);
    });
  }
}

function createWindow() {
  const fensterzustand = erzeugeFensterzustand(path.join(app.getPath('userData'), 'fenster.json'));
  const primaer = screen.getPrimaryDisplay();
  const bildschirme = [primaer, ...screen.getAllDisplays().filter((d) => d.id !== primaer.id)];
  const { grenzen, maximiert } = fensterzustand.laden(bildschirme.map((d) => d.workArea));
  const win = new BrowserWindow({
    ...grenzen,
    minWidth: MINDEST.width,
    minHeight: MINDEST.height,
    title: 'SVWS Backup',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  if (maximiert) win.maximize();
  fensterzustand.beobachten(win);

  // Externe Links im Standardbrowser, keine weiteren Electron-Fenster.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });

  if (isDev) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => {
  // Voreinstellung des Sicherungsordners nur in der Entwicklung aus der `.env` (SVWS_BACKUP_PATH).
  const envDatei = path.join(__dirname, '..', '.env');
  const voreinstellung = app.isPackaged ? null : leseEnvDatei(envDatei, 'SVWS_BACKUP_PATH');
  // Ebenfalls nur Entwicklung: Adresse des SVWS-Servers aus `VITE_SVWS_URL` (nur gültige Adressen).
  const envServer = app.isPackaged ? null : leseEnvDatei(envDatei, 'VITE_SVWS_URL');
  const serverVoreinstellung = envServer && pruefeServerUrl(envServer).ok ? pruefeServerUrl(envServer).daten.url : null;
  if (voreinstellung) fs.mkdirSync(voreinstellung, { recursive: true });
  einstellungen = erzeugeEinstellungen(path.join(app.getPath('userData'), 'einstellungen.json'), { voreinstellung, serverVoreinstellung });
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  schemadienst.abbrechen();
  dump.abbrechen();
  sqlite.abbrechen();
  restore.abbrechen();
  verbindung.abmelden();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
