/** Gefundene MariaDB-Programme (ADR 0003, ADR 0008); `null`, wenn nicht gefunden. */
export interface Werkzeuge {
  dump: string | null;
  client: string | null;
}

export interface AppInfo {
  name: string;
  version: string;
}

/** Die vom Electron-Preload bereitgestellte Brücke (`electron/preload.cjs`). */
export interface SvwsBackupBridge {
  appInfo(): Promise<AppInfo>;
  werkzeugeSuchen(): Promise<Werkzeuge>;
}

declare global {
  interface Window {
    /** Nur in der Electron-App vorhanden; im reinen Browser (`npm run dev`) `undefined`. */
    svwsBackup?: SvwsBackupBridge;
  }
}
