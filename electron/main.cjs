'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, shell } = require('electron');
const { sucheWerkzeuge } = require('./werkzeuge.cjs');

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
 * Verbinden, Schemaliste, Dump und Restore folgen mit den jeweiligen Umsetzungen.
 */
const IPC_HANDLERS = {
  'app:info': () => ({ name: app.getName(), version: app.getVersion() }),
  'werkzeuge:suchen': () => sucheWerkzeuge(),
};

function registerIpc() {
  for (const [channel, handler] of Object.entries(IPC_HANDLERS)) {
    // Nur Aufrufe aus der eigenen Oberfläche beantworten.
    ipcMain.handle(channel, (event, ...args) => {
      if (!isAppUrl(event.senderFrame?.url ?? '')) throw new Error('Nicht erlaubt');
      return handler(...args);
    });
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 860,
    minHeight: 560,
    title: 'SVWS Backup',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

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
  registerIpc();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
