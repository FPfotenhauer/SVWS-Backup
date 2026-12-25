# ADR 0007: Auslieferung als Desktop-Installer

## Status

Proposed

## Kontext

Die SVWS-Tools bündeln Web-App-ZIPs, die der SVWS-Server unter `/app/<werkzeug>/` ausliefert
(SVWS-Tools ADR 001). SVWS-Backup braucht nach [ADR 0002](0002-electron-mit-node-hauptprozess.md) Zugriff auf
Kindprozesse, Dateisystem und das MariaDB-Protokoll und kann deshalb nicht im Browser laufen.

## Entscheidung

* Auslieferung wie SVWS-Import ADR 0016: **electron-builder** mit
  * Windows: NSIS-Installer (`oneClick`, Desktop- und Startmenü-Verknüpfung, Menügruppe **SVWS**)
  * Linux: **AppImage**
  * kein macOS-Paket, solange dafür kein Bedarf besteht
* `appId`: `de.skinwalker.svws-backup`, Produktname **SVWS Backup**; eigenes Icon (`build/icon.svg` und
  `build/icon.png`, 256×256) nach der Vorlage in SVWS-Import ADR 0016, in Emerald
  ([ADR 0009](0009-design-system.md)) und mit eigenem Motiv (Datenbank mit Haken).
* Artefakte: `SVWS-Backup-Setup-<version>.exe`, `SVWS-Backup-<version>.AppImage`; Release über GitHub wie bei
  den anderen Tools (`npm run release`).
* **Signatur:** Steckt beim Bauen des Releases ein SafeNet-eToken, wird der Windows-Installer signiert, sonst
  entsteht er mit einem deutlichen Hinweis unsigniert. Das Signieren übernimmt `winsign` aus dem Repository
  `svws-sign-linux` (jsign, Zeitstempel, Prüfung); `scripts/signieren.mjs` erkennt nur den Token und ruft es auf.
  Schlägt das Signieren fehl, bricht das Release ab. Signiert wird nur der Installer, nicht die installierte
  `SVWS Backup.exe` und nicht das Deinstallationsprogramm.
* Keine Auto-Update-Metadaten (`"publish": null`): Es gibt keine Update-Funktion, und die Prüfsummen darin wären
  nach dem Signieren falsch.
* **Keine Web-App-Variante** und kein ZIP für `/app/`. Die Aufnahme in die Kachelübersicht der SVWS-Tools
  geschieht als Verweis auf den Download, nicht als eingebettete Web-App (Eintrag in `tools.json` im Repository
  der SVWS-Tools, noch zu klären).
* **Nicht mitgeliefert:** `mariadb-dump` ([ADR 0003](0003-mariadb-dump-als-kindprozess.md)). Installer und
  Handbuch weisen darauf hin.
* Der Build lässt alle Pakete der Oberfläche in `devDependencies`; nur der Hauptprozess-Treiber steht in
  `dependencies` und wird mit ausgeliefert (anders als SVWS-Foto, wo `node_modules` ganz draußen bleibt).

## Begründung

* Gleicher Ablauf wie bei SVWS-Import und SVWS-Foto: bekannte Skripte, bekanntes Verhalten für Betreiber.
* Eine Web-App-Variante würde Funktionen versprechen, die sie nicht liefern kann.

## Alternativen

* Web-App unter `/app/backup/` mit serverseitigem Teil im SVWS-Server → Eingriff in den Server, anderer
  Release-Zyklus, nicht in unserer Hand
* `mariadb-dump` im Installer bündeln → siehe ADR 0003
* Docker-Image → schulische Windows-Rechner, unnötige Hürde

## Konsequenzen

* Betreiber installieren die App auf einem Rechner mit Netzzugang zur Datenbank (häufig der Server selbst).
* Auf Linux-Servern ohne Oberfläche ist die App nicht nutzbar; dafür bleiben die dokumentierten
  Skriptwege (`cron`, `curl`).
* Updates erfolgen durch Neuinstallation; eine Auto-Update-Funktion ist nicht vorgesehen.
