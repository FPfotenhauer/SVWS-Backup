'use strict';

const { contextBridge, ipcRenderer } = require('electron');

/** Brücke gemäß `SvwsBackupBridge` (src/types/bridge.ts). Nur feste Operationen (ADR 0002). */
contextBridge.exposeInMainWorld('svwsBackup', {
  appInfo: () => ipcRenderer.invoke('app:info'),
  werkzeugeSuchen: () => ipcRenderer.invoke('werkzeuge:suchen'),
});
