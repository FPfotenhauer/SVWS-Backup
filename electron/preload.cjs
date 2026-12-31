'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/** Brücke gemäß `SvwsBackupBridge` (src/types/bridge.ts). Nur feste Operationen (ADR 0002). */
contextBridge.exposeInMainWorld('svwsBackup', {
  appInfo: () => ipcRenderer.invoke('app:info'),
  werkzeugeSuchen: () => ipcRenderer.invoke('werkzeuge:suchen'),
  mariadbVerzeichnisWaehlen: () => ipcRenderer.invoke('werkzeuge:verzeichnisWaehlen'),
  mariadbVerzeichnisZuruecksetzen: () => ipcRenderer.invoke('werkzeuge:verzeichnisZuruecksetzen'),
  verbinden: (eingabe) => ipcRenderer.invoke('verbindung:verbinden', eingabe),
  schemata: () => ipcRenderer.invoke('verbindung:schemata'),
  schemaGroessen: () => ipcRenderer.invoke('verbindung:schemaGroessen'),
  abmelden: () => ipcRenderer.invoke('verbindung:abmelden'),
  einstellungen: () => ipcRenderer.invoke('einstellungen:lesen'),
  zielordnerWaehlen: () => ipcRenderer.invoke('einstellungen:zielordnerWaehlen'),
  dumpStarten: (eingabe) => ipcRenderer.invoke('dump:starten', eingabe),
  dumpAbbrechen: () => ipcRenderer.invoke('dump:abbrechen'),
  datenbankServerSetzen: (eingabe) => ipcRenderer.invoke('einstellungen:datenbankServerSetzen', eingabe),
  datenbankSetzen: (eingabe) => ipcRenderer.invoke('einstellungen:datenbankSetzen', eingabe),
  serverSetzen: (eingabe) => ipcRenderer.invoke('einstellungen:serverSetzen', eingabe),
  sqliteStarten: (eingabe) => ipcRenderer.invoke('sqlite:starten', eingabe),
  svwsSchemata: () => ipcRenderer.invoke('svws:schemata'),
  sqliteAbbrechen: () => ipcRenderer.invoke('sqlite:abbrechen'),
  beiSqliteFortschritt: (rueckruf) => {
    const zuhoerer = (_event, fortschritt) => rueckruf(fortschritt);
    ipcRenderer.on('sqlite:fortschritt', zuhoerer);
    return () => ipcRenderer.removeListener('sqlite:fortschritt', zuhoerer);
  },
  sicherungLoeschen: (pfad) => ipcRenderer.invoke('sicherungen:loeschen', pfad),
  sicherungAnzeigen: (pfad) => ipcRenderer.invoke('sicherungen:anzeigen', pfad),
  restoreDateien: () => ipcRenderer.invoke('restore:dateien'),
  restoreDateiWaehlen: () => ipcRenderer.invoke('restore:dateiWaehlen'),
  restorePruefen: (pfad) => ipcRenderer.invoke('restore:pruefen', pfad),
  restoreZielInfo: (schema) => ipcRenderer.invoke('restore:zielInfo', schema),
  restoreStarten: (eingabe) => ipcRenderer.invoke('restore:starten', eingabe),
  restoreRevision: (schema) => ipcRenderer.invoke('restore:revision', schema),
  restoreAnheben: (schema) => ipcRenderer.invoke('restore:anheben', schema),
  restoreEinrichten: (eingabe) => ipcRenderer.invoke('restore:einrichten', eingabe),
  schemaDateiWaehlen: (weg) => ipcRenderer.invoke('schema:dateiWaehlen', weg),
  schemaAnlegen: (eingabe) => ipcRenderer.invoke('schema:anlegen', eingabe),
  schemaLoeschen: (eingabe) => ipcRenderer.invoke('schema:loeschen', eingabe),
  schemaAbbrechen: () => ipcRenderer.invoke('schema:abbrechen'),
  beiSchemaFortschritt: (rueckruf) => {
    const zuhoerer = (_event, fortschritt) => rueckruf(fortschritt);
    ipcRenderer.on('schema:fortschritt', zuhoerer);
    return () => ipcRenderer.removeListener('schema:fortschritt', zuhoerer);
  },
  restoreAbbrechen: () => ipcRenderer.invoke('restore:abbrechen'),
  restoreNeuesSchemaLoeschen: (schema) => ipcRenderer.invoke('restore:neuesSchemaLoeschen', schema),
  beiRestoreFortschritt: (rueckruf) => {
    const zuhoerer = (_event, fortschritt) => rueckruf(fortschritt);
    ipcRenderer.on('restore:fortschritt', zuhoerer);
    return () => ipcRenderer.removeListener('restore:fortschritt', zuhoerer);
  },
  /** Meldet Fortschritt; liefert eine Funktion zum Abmelden des Zuhörers. */
  beiDumpFortschritt: (rueckruf) => {
    const zuhoerer = (_event, fortschritt) => rueckruf(fortschritt);
    ipcRenderer.on('dump:fortschritt', zuhoerer);
    return () => ipcRenderer.removeListener('dump:fortschritt', zuhoerer);
  },
});
