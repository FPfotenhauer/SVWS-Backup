'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require('electron');
const mariadb = require('mariadb');
const { sucheWerkzeuge } = require('./werkzeuge.cjs');
const { erzeugeVerbindungsdienst, pruefeDatenbankServer } = require('./verbindung.cjs');
const { erzeugeDumpdienst } = require('./dump.cjs');
const { erzeugeSqlitedienst, pruefeServerUrl, istSqliteSicherung, pruefeSqliteDatei, schemaAusSqliteDateiname } = require('./svwsApi.cjs');
const { erzeugeEinstellungen } = require('./einstellungen.cjs');
const ablage = require('./ablage.cjs');
const { erzeugeRestoredienst, pruefeDatei } = require('./restore.cjs');
const { leseEnvDatei } = require('./umgebung.cjs');
const { MINDEST, erzeugeFensterzustand } = require('./fenster.cjs');

const verbindung = erzeugeVerbindungsdienst({ driver: mariadb });
/** Einstellungen werden erst nach `app.whenReady()` angelegt (Pfad des Benutzerverzeichnisses). */
let einstellungen = null;
const dump = erzeugeDumpdienst({
  sitzung: () => verbindung.aktuelleSitzung(),
  werkzeuge: () => sucheWerkzeuge(),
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
  werkzeuge: () => sucheWerkzeuge(),
  verbindung,
  dump,
  istAnderesBeschaeftigt: () => dump.istBeschaeftigt() || sqlite.istBeschaeftigt(),
});

/**
 * Quelldateien für den Restore, die der Hauptprozess selbst angeboten (Liste des Sicherungsordners) oder per
 * Dateidialog bekommen hat. Die Oberfläche kann keinen beliebigen Pfad zum Einlesen vorgeben.
 */
const erlaubteQuellen = new Set();
const FEHLER_QUELLE = { ok: false, fehler: 'Die Datei wurde nicht über die Auswahl angeboten.' };
const FEHLER_BELEGT = { ok: false, fehler: 'Es läuft bereits ein Vorgang.' };

/** Beschreibung einer Sicherungsdatei für die Oberfläche; merkt sich den Pfad als erlaubte Quelle. */
async function dateiBeschreibung(pfad) {
  const stat = await fs.promises.stat(pfad);
  erlaubteQuellen.add(pfad);
  const name = path.basename(pfad);
  const format = ablage.formatAusName(name);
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
  'werkzeuge:suchen': () => sucheWerkzeuge(),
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
    if (dump.istBeschaeftigt() || sqlite.istBeschaeftigt() || restore.istBeschaeftigt()) return FEHLER_BELEGT;
    const gepr = pruefeDatenbankServer(eingabe);
    if (!gepr.ok) return gepr;
    einstellungen.setzeDatenbankServer(gepr.daten);
    return { ok: true, daten: aktuelleEinstellungen() };
  },
  'einstellungen:datenbankSetzen': (_event, eingabe) => {
    if (dump.istBeschaeftigt() || sqlite.istBeschaeftigt() || restore.istBeschaeftigt()) return FEHLER_BELEGT;
    einstellungen.setzeDatenbankTls({ modus: eingabe?.modus, zertifikatVertrauen: eingabe?.zertifikatVertrauen });
    return { ok: true, daten: aktuelleEinstellungen() };
  },
  'verbindung:schemata': () => verbindung.schemata(),
  'verbindung:abmelden': () => verbindung.abmelden(),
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
    if (dump.istBeschaeftigt() || sqlite.istBeschaeftigt() || restore.istBeschaeftigt()) return FEHLER_BELEGT;
    const gepr = pruefeServerUrl(eingabe?.url);
    if (!gepr.ok) return gepr;
    einstellungen.setzeServer({ url: gepr.daten.url, selbstsigniertFuer: eingabe?.selbstsigniert === true ? gepr.daten.origin : null });
    return { ok: true, daten: aktuelleEinstellungen() };
  },
  'dump:starten': (event, eingabe) => {
    if (restore.istBeschaeftigt() || sqlite.istBeschaeftigt()) return FEHLER_BELEGT;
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
    if (restore.istBeschaeftigt() || dump.istBeschaeftigt()) return FEHLER_BELEGT;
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
    for (const datei of liste) erlaubteQuellen.add(datei.pfad);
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
    if (dump.istBeschaeftigt() || sqlite.istBeschaeftigt() || restore.istBeschaeftigt()) return FEHLER_BELEGT;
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
    const r = istSqliteSicherung(pfad) ? await pruefeSqliteDatei(pfad) : await pruefeDatei(pfad);
    if (!r.ok) return r;
    // Prüfsumme aus den Metadaten (ADR 0012): erkennt Beschädigungen und Veränderungen.
    const pruefsumme = await ablage.pruefePruefsumme(pfad).catch(() => 'unbekannt');
    if (pruefsumme === 'abweichend') {
      return { ok: false, fehler: 'Die Prüfsumme der Datei stimmt nicht mit den Metadaten der Sicherung überein. Die Datei wurde verändert oder ist beschädigt und wird nicht eingespielt.' };
    }
    return { ok: true, daten: { pfad, bytes: r.daten.bytes, komprimiert: r.daten.komprimiert ?? false, pruefsumme, quellschema: r.daten.quellschema ?? null, qualifiziertFuer: r.daten.qualifiziertFuer ?? null } };
  },
  'restore:zielInfo': (_event, schema) => verbindung.schemaInfo(schema),
  'restore:starten': (event, eingabe) => {
    if (!erlaubteQuellen.has(eingabe?.quelle)) return FEHLER_QUELLE;
    const onFortschritt = (fortschritt) => {
      if (!event.sender.isDestroyed()) event.sender.send('restore:fortschritt', fortschritt);
    };
    if (istSqliteSicherung(eingabe.quelle)) {
      // SQLite-Restore über die API des SVWS-Servers (ADR 0008): braucht den `mariadb`-Client nicht.
      if (dump.istBeschaeftigt() || restore.istBeschaeftigt()) return FEHLER_BELEGT;
      return sqlite.importieren({
        quelle: eingabe.quelle,
        art: eingabe.art,
        schema: eingabe.schema,
        bestaetigung: eingabe.bestaetigung,
        sicherheitssicherung: eingabe.sicherheitssicherung !== false,
        schemaBenutzer: eingabe.schemaBenutzer,
        schemaKennwort: eingabe.schemaKennwort,
        onFortschritt,
      });
    }
    if (sqlite.istBeschaeftigt()) return FEHLER_BELEGT;
    return restore.starten({
      quelle: eingabe.quelle,
      art: eingabe.art,
      schema: eingabe.schema,
      bestaetigung: eingabe.bestaetigung,
      sicherheitssicherung: eingabe.sicherheitssicherung !== false,
      onFortschritt: (fortschritt) => {
        if (!event.sender.isDestroyed()) event.sender.send('restore:fortschritt', fortschritt);
      },
    });
  },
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
  dump.abbrechen();
  sqlite.abbrechen();
  restore.abbrechen();
  verbindung.abmelden();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
