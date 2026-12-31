/** Gefundene MariaDB-Programme (ADR 0003, ADR 0008); `null`, wenn nicht gefunden. */
export interface Werkzeuge {
  dump: string | null;
  client: string | null;
  /** Manuell gewähltes Verzeichnis (Einstellungen); `null`, wenn automatisch gesucht wird. */
  verzeichnis?: string | null;
}

export interface AppInfo {
  name: string;
  version: string;
}

/** Eingabe der Anmeldemaske (ADR 0004). Das Kennwort geht nur in den Hauptprozess und kommt nie zurück. */
export interface Anmeldedaten {
  host: string;
  port: number;
  benutzer: string;
  kennwort: string;
  /** Nur für Tests und Sonderfälle; die Anmeldemaske sendet nichts (lokal ohne TLS, sonst TLS). */
  tls?: boolean;
  zertifikatVertrauen?: boolean;
}

/** Angemeldete Verbindung ohne Zugangsdaten. */
export interface Verbindungsinfo {
  host: string;
  port: number;
  benutzer: string;
  serverVersion: string;
  /** `true`, wenn das Kennwort unverschlüsselt zu einem fremden Host geht. */
  unverschluesselt: boolean;
}

export interface SchemaEintrag {
  name: string;
  /** Größe in Bytes; `null`, solange sie noch ermittelt wird. */
  bytes: number | null;
  /** ISO-Zeitpunkt der letzten Änderung einer Tabelle, falls bekannt. */
  geaendert: string | null;
  /** Standard-Sortierung des Schemas, z. B. `utf8mb4_bin`. */
  kollation: string | null;
}

/** Größe und letzte Änderung eines Schemas; kommt getrennt, weil die Abfrage langsam ist. */
export interface SchemaGroesse {
  name: string;
  bytes: number;
  geaendert: string | null;
}

/** `auto`: lokal ohne TLS, sonst mit TLS; `ein`: immer TLS; `aus`: nie TLS. */
export interface DatenbankTls {
  modus: 'auto' | 'ein' | 'aus';
  /** Selbst signiertes Zertifikat der Datenbank akzeptieren (nur mit TLS). */
  zertifikatVertrauen: boolean;
}

/** Host und Port der MariaDB (ohne Zugangsdaten). */
export interface DatenbankServer {
  host: string;
  port: number;
}

export interface Einstellungen {
  /** Sicherungsordner der gesamten App (Ziel der Sicherungen, Quelle beim Wiederherstellen). */
  zielordner: string | null;
  /** `true`, wenn der Ordner nicht gewählt, sondern die Voreinstellung (Entwicklung, `.env`) ist. */
  voreinstellung: boolean;
  /** Adresse des SVWS-Servers für die SQLite-Sicherung (ADR 0006). */
  serverUrl: string | null;
  /** `true`, wenn die Adresse die Voreinstellung der Entwicklungsumgebung (`.env`) ist. */
  serverVoreinstellung: boolean;
  /** Selbst signiertes Zertifikat ist für genau diese Adresse freigegeben. */
  selbstsigniert: boolean;
  /** Gemerkter Datenbankserver für die Anmeldung; `null`, solange keiner gespeichert ist. */
  datenbankServer: DatenbankServer | null;
  /** TLS zur MariaDB (gilt ab der nächsten Anmeldung). */
  datenbankTls: DatenbankTls;
}

/** Eine Sicherungsdatei im Sicherungsordner oder per Dateidialog gewählt. */
export interface SicherungsDatei {
  name: string;
  pfad: string;
  bytes: number;
  /** Änderungszeit in Millisekunden seit 1970. */
  geaendert: number;
  /** Aus dem Dateinamen abgeleiteter Schemaname, sonst `null`. */
  schema: string | null;
  /** Format der Datei: SQL-Dump (ggf. gzip oder ZIP) oder SQLite-Datenbank bzw. ZIP (über die API des SVWS-Servers). */
  format: SicherungsFormat;
  /** Metadaten aus der Datei `<Sicherung>.meta.json`; `null` bei älteren oder fremden Sicherungen. */
  meta: SicherungsMeta | null;
}

export type SicherungsFormat = 'sql' | 'sql.gz' | 'sql.zip' | 'sqlite' | 'zip';

/** Metadaten einer Sicherung (ADR 0012); enthalten nie Zugangsdaten. */
export interface SicherungsMeta {
  schema: string | null;
  /** ISO-Zeitpunkt der Sicherung. */
  zeitpunkt: string;
  format: SicherungsFormat | null;
  /** `sicherheitssicherung`: automatisch vor dem Ersetzen eines Schemas angelegt. */
  art: 'sicherung' | 'sicherheitssicherung';
  /** Revision des SVWS-Schemas (laut SVWS-Server), falls bekannt. */
  revision: number | null;
  /** Datenbankbenutzer, mit dem gesichert wurde. */
  benutzer: string | null;
  /** `host:port` der MariaDB. */
  datenbank: string | null;
  /** Adresse des SVWS-Servers (SQLite-Sicherung). */
  server: string | null;
  bytes: number | null;
  sha256: string | null;
  app: string | null;
}

export interface DateiPruefung {
  pfad: string;
  bytes: number;
  /** Aus der Datei gelesene Revision des SVWS-Schemas; `null`, wenn nicht lesbar (z. B. ZIP). */
  revision?: number | null;
  /** Neueste Revision, die der SVWS-Server kennt; `null`, wenn er nicht erreichbar ist. */
  serverRevision?: number | null;
  /** Prüfsumme gegen die Metadaten: `ok`, `unbekannt` (keine Metadaten). Eine Abweichung ist ein Fehler. */
  pruefsumme?: 'ok' | 'unbekannt';
  /** Schema, aus dem der SQL-Dump stammt (Kopfzeile `-- Database:`), falls erkennbar. */
  quellschema?: string | null;
  /**
   * Gesetzt, wenn der Dump Definitionen enthält, die das Quellschema ausdrücklich nennen (`quelle`.`tabelle`); sie
   * würden beim Einspielen unter anderem Namen das Quellschema verändern, daher nur unter diesem Namen möglich.
   */
  qualifiziertFuer?: string | null;
  komprimiert: boolean;
}

/** Revision eines wiederhergestellten Schemas im Vergleich zum SVWS-Server. */
export interface RevisionsStand {
  /** `null`: kein SVWS-Schema. */
  revision: number | null;
  verdorben: boolean;
  /** Neueste Revision, die der SVWS-Server kennt; `null`, wenn er nicht erreichbar ist. */
  serverRevision: number | null;
  /** Steht das Schema in der Konfiguration des SVWS-Servers? `null`, wenn das nicht feststellbar ist. */
  eingerichtet: boolean | null;
}

export interface Anhebung {
  schema: string;
  von: number;
  auf: number;
}

/** Woraus ein neues Schema entsteht: leer mit Schulnummer, SQLite-Backup oder MariaDB-Dump. */
export type AnlegeWeg = 'schulnummer' | 'sqlite' | 'dump';

export interface SchemaAnlage {
  weg: AnlegeWeg;
  schema: string;
  benutzer: string;
  kennwort: string;
  schulnummer?: string;
  /** Pfad der Sicherung; nur Dateien, die der Hauptprozess selbst angeboten hat. */
  quelle?: string;
}

export type SchemaAnlageErgebnis =
  | { weg: 'schulnummer'; schema: string; revision: number; schulnummer: string; /** Name laut Schulkatalog. */ schule: string | null }
  | { weg: 'sqlite' | 'dump'; ergebnis: RestoreErgebnis; /** Eingespielt, aber nicht am SVWS-Server eingerichtet. */ einrichtenFehler: string | null };

/** Fortschritt beim Löschen eines Schemas: erst die Sicherung (falls gewünscht), dann das Löschen. */
export interface SchemaFortschritt {
  phase: 'sichern' | 'loeschen';
  bytesGelesen?: number;
}

export interface SchemaLoeschung {
  schema: string;
  /** Pfad der vor dem Löschen angelegten Sicherung, sonst `null`. */
  sicherung: string | null;
  /** Was am SVWS-Server noch zu tun ist, sonst `null`. */
  hinweis: string | null;
}

export interface ZielInfo {
  existiert: boolean;
  tabellen: number;
  bytes: number;
  /** ISO-Zeitpunkt der letzten Änderung einer Tabelle, falls bekannt. */
  geaendert: string | null;
}

/** `serverImport`: Die Datei ist beim SVWS-Server, der das Schema anlegt und die Daten übernimmt. */
export type RestorePhase = 'pruefen' | 'sicherheitssicherung' | 'vorbereiten' | 'einspielen' | 'serverImport' | 'einrichten';

export interface RestoreFortschritt {
  phase: RestorePhase;
  dauerMs: number;
  bytesGelesen?: number;
  bytesGesamt?: number;
}

export interface RestoreErgebnis {
  schema: string;
  art: 'neu' | 'ersetzen';
  bytes: number;
  dauerMs: number;
  /** Pfad der Sicherheitssicherung des ersetzten Schemas, sonst `null`. */
  sicherung: string | null;
}

/** Zusatzangaben bei einem fehlgeschlagenen Restore. */
export interface RestoreFehlerDetails {
  /** Das Zielschema wurde schon verändert und ist unvollständig. */
  schemaUnvollstaendig?: boolean;
  schema?: string;
  /** Das Zielschema hat dieser Vorgang neu angelegt (und darf deshalb wieder gelöscht werden). */
  neuAngelegt?: boolean;
  sicherung?: string | null;
}

export interface DumpFortschritt {
  bytesGelesen: number;
  bytesGeschrieben: number;
  /** Nur beim SQLite-Export und nur, wenn der Server die Größe vorab nennt. */
  bytesGesamt?: number;
  dauerMs: number;
}

export interface DumpErgebnis {
  datei: string;
  bytes: number;
  bytesUnkomprimiert: number;
  sha256: string;
  komprimiert: boolean;
  dauerMs: number;
  /** Die Sicherung ist gültig, aber die Metadaten konnten nicht gespeichert werden. */
  warnung?: string;
}

/** Ein SVWS-Schema laut SVWS-Server (nur SVWS-Schemas stehen in der Liste). */
export interface SvwsSchemaInfo {
  name: string;
  /** Revision der Datenbank; `null`, wenn der Server keine nennt. */
  revision: number | null;
  /** Als „verdorben“ markiert, nicht mehr für den produktiven Einsatz gedacht. */
  verdorben: boolean;
  inKonfiguration: boolean;
  deaktiviert: boolean;
}

export interface SqliteErgebnis {
  datei: string;
  bytes: number;
  sha256: string;
  dauerMs: number;
  warnung?: string;
}

export type Ergebnis<T, F = object> = { ok: true; daten: T } | ({ ok: false; fehler: string; abgebrochen?: boolean } & F);

/** Die vom Electron-Preload bereitgestellte Brücke (`electron/preload.cjs`). */
export interface SvwsBackupBridge {
  appInfo(): Promise<AppInfo>;
  werkzeugeSuchen(): Promise<Werkzeuge>;
  mariadbVerzeichnisWaehlen(): Promise<Ergebnis<Werkzeuge>>;
  mariadbVerzeichnisZuruecksetzen(): Promise<Ergebnis<Werkzeuge>>;
  verbinden(eingabe: Anmeldedaten): Promise<Ergebnis<Verbindungsinfo>>;
  schemata(): Promise<Ergebnis<Omit<SchemaEintrag, 'bytes' | 'geaendert'>[]>>;
  schemaGroessen(): Promise<Ergebnis<SchemaGroesse[]>>;
  abmelden(): Promise<void>;
  einstellungen(): Promise<Einstellungen>;
  zielordnerWaehlen(): Promise<Einstellungen>;
  dumpStarten(eingabe: { schema: string; komprimieren: boolean }): Promise<Ergebnis<DumpErgebnis>>;
  dumpAbbrechen(): Promise<void>;
  beiDumpFortschritt(rueckruf: (fortschritt: DumpFortschritt) => void): () => void;
  datenbankServerSetzen(eingabe: DatenbankServer): Promise<Ergebnis<Einstellungen>>;
  datenbankSetzen(eingabe: DatenbankTls): Promise<Ergebnis<Einstellungen>>;
  serverSetzen(eingabe: { url: string; selbstsigniert: boolean }): Promise<Ergebnis<Einstellungen>>;
  sqliteStarten(eingabe: { schema: string; zip: boolean }): Promise<Ergebnis<SqliteErgebnis>>;
  sqliteAbbrechen(): Promise<void>;
  svwsSchemata(): Promise<Ergebnis<SvwsSchemaInfo[], { keineAdresse?: boolean }>>;
  beiSqliteFortschritt(rueckruf: (fortschritt: DumpFortschritt) => void): () => void;
  /** Sicherungen im Sicherungsordner (Schemaordner und ältere lose Dateien). */
  restoreDateien(): Promise<SicherungsDatei[]>;
  sicherungLoeschen(pfad: string): Promise<Ergebnis<object>>;
  sicherungAnzeigen(pfad: string): Promise<Ergebnis<object>>;
  restoreDateiWaehlen(): Promise<SicherungsDatei | null>;
  restorePruefen(pfad: string): Promise<Ergebnis<DateiPruefung>>;
  restoreZielInfo(schema: string): Promise<Ergebnis<ZielInfo>>;
  restoreStarten(eingabe: {
    quelle: string;
    art: 'neu' | 'ersetzen';
    schema: string;
    bestaetigung?: string;
    sicherheitssicherung: boolean;
    /** Nur SQLite: Administrator-Benutzer, den der SVWS-Server für das Schema anlegt (Kennwort nur im Hauptprozess). */
    schemaBenutzer?: string;
    schemaKennwort?: string;
  }): Promise<Ergebnis<RestoreErgebnis, RestoreFehlerDetails>>;
  restoreRevision(schema: string): Promise<Ergebnis<RevisionsStand>>;
  /** Hebt ein in dieser Sitzung wiederhergestelltes Schema über den SVWS-Server auf dessen neueste Revision an. */
  restoreAnheben(schema: string): Promise<Ergebnis<Anhebung>>;
  /** Nimmt ein in dieser Sitzung wiederhergestelltes Schema in die Konfiguration des SVWS-Servers auf. */
  restoreEinrichten(eingabe: { schema: string; benutzer: string; kennwort: string }): Promise<Ergebnis<{ schema: string }>>;
  /** Dateiauswahl für ein neues Schema aus einer Sicherung; `null`, wenn abgebrochen. */
  schemaDateiWaehlen(weg: AnlegeWeg): Promise<SicherungsDatei | null>;
  /** Legt ein neues Schema an und richtet es am SVWS-Server ein. Fortschritt über `beiRestoreFortschritt`. */
  schemaAnlegen(eingabe: SchemaAnlage): Promise<Ergebnis<SchemaAnlageErgebnis, RestoreFehlerDetails>>;
  /** Löscht ein Schema aus der Datenbank; Sicherungsdateien bleiben. `bestaetigung` muss der Schemaname sein. */
  schemaLoeschen(eingabe: { schema: string; bestaetigung: string; sicherung: boolean }): Promise<Ergebnis<SchemaLoeschung, { sicherung?: string | null }>>;
  /** Bricht das Anlegen aus einer Sicherung oder die Sicherung vor dem Löschen ab. */
  schemaAbbrechen(): Promise<void>;
  beiSchemaFortschritt(rueckruf: (fortschritt: SchemaFortschritt) => void): () => void;
  restoreAbbrechen(): Promise<void>;
  restoreNeuesSchemaLoeschen(schema: string): Promise<Ergebnis<{ schema: string }>>;
  beiRestoreFortschritt(rueckruf: (fortschritt: RestoreFortschritt) => void): () => void;
}

declare global {
  interface Window {
    /** Nur in der Electron-App vorhanden; im reinen Browser (`npm run dev`) `undefined`. */
    svwsBackup?: SvwsBackupBridge;
  }
}
