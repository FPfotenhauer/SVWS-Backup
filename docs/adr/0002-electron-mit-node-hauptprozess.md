# ADR 0002: Electron-App mit Node-Hauptprozess statt reiner Browser-SPA

## Status

Accepted

## Kontext

SVWS-Import und die meisten SVWS-Tools sind reine SPAs (Vue 3 + TypeScript), die im Browser direkt per REST mit
dem SVWS-Server sprechen und zusätzlich als Electron-Hülle ausgeliefert werden.

SVWS-Backup unterscheidet sich in einem Punkt grundlegend: Ein SQL-Dump braucht eine Verbindung zur **MariaDB
über das MariaDB-Protokoll** (TCP, i. d. R. Port 3306). Ein Browser kann weder diese Verbindung aufbauen noch
einen Prozess wie `mariadb-dump` starten. Auch das Schreiben großer Dateien in ein gewähltes Verzeichnis ist im
Browser nur eingeschränkt möglich. Ein reines SPA-Konzept wie in SVWS-Import (ADR 0001/0002 dort: „keine
Backend-Middleware“) trägt hier deshalb nicht.

## Entscheidung

* SVWS-Backup ist eine **Electron-App**. Die Oberfläche ist weiterhin eine SPA mit **Vue 3 + TypeScript**
  (Vite, Pinia, wie SVWS-Import). Es gibt **keine** Web-App-Variante und keinen eigenen Server.
* Alles, was der Browser nicht kann, liegt im **Electron-Hauptprozess** (`electron/`, CommonJS wie in den
  anderen Tools):
  * Verbindungstest und Schemaliste gegen die MariaDB
  * Start und Überwachung von `mariadb-dump` ([ADR 0003](0003-mariadb-dump-als-kindprozess.md)) und `mariadb` für den Restore ([ADR 0008](0008-restore.md))
  * Schreiben der Dateien ([ADR 0005](0005-ablage-und-dateien.md))
  * Herunterladen des SQLite-Backups in Phase 2 ([ADR 0006](0006-sqlite-backup-ueber-svws-api.md))
* Die Oberfläche greift **nur über einen schmalen Preload** (`contextBridge`, `window.svwsBackup`) darauf zu.
  `contextIsolation` ist aktiv, `nodeIntegration` aus. IPC-Aufrufe werden nur aus der eigenen Oberfläche
  beantwortet. Die Schnittstelle kennt feste Operationen (`verbinden`, `schemata`, `dumpStarten`, `abbrechen`, …),
  keine freie Befehlsausführung.
* Der Hauptprozess lädt nur Node- und Electron-Module sowie ggf. einen MariaDB-Treiber; Pakete der Oberfläche
  stehen in `devDependencies` und werden von Vite gebündelt, wie in SVWS-Foto.

## Begründung

* Electron ist die in den SVWS-Tools etablierte Hülle (Build, Installer, Icons: SVWS-Import ADR 0016);
  Wartung und Release-Ablauf bleiben einheitlich.
* Ein Node-Hauptprozess erlaubt Kindprozesse, Streams und Dateizugriff ohne zusätzliche Laufzeit.
* Die Trennung Oberfläche ↔ Hauptprozess über feste IPC-Operationen hält die Angriffsfläche klein: Die Anwendung
  hält Datenbankkennwörter, die nie in den Renderer-Prozess gehören.

## Alternativen

* **Reine SPA** → technisch nicht möglich (siehe Kontext)
* **Kleiner Webserver (Node/Quarkus) mit Browser-Oberfläche** → zusätzlich zu betreibender Dienst mit
  Netzwerkzugang und eigener Authentifizierung; für ein Werkzeug, das ein Administrator lokal startet, zu viel
  Betriebsaufwand
* **Tauri** → in SVWS-Foto bereits verworfen (WebKitGTK-Unterschiede, getrennte Codepfade; SVWS-Foto ADR 0002)
* **Reines CLI** → deckt den gewünschten Komfort nicht ab; kann später auf demselben Hauptprozess-Code aufsetzen

## Konsequenzen

* Das Werkzeug läuft nur als Desktop-App (Windows-Installer, AppImage) und **nicht** unter `/app/…` des
  SVWS-Servers ([ADR 0007](0007-auslieferung.md)).
* Die Datenbank muss vom Rechner der App über das Netz erreichbar sein (Port 3306 bzw. Tunnel), oder die App
  läuft auf dem Server selbst. Das muss das Handbuch erklären.
* Der Hauptprozess enthält Sicherheitslogik und braucht eigene Tests (Kommandozeilenbau, Kennwortbehandlung).
* Dateizugriff und CORS sind im Hauptprozess unkritisch; die CORS-Probleme anderer SVWS-Tools entfallen für
  Phase 2, weil der Aufruf nicht aus dem Renderer kommt.
