# ADR 0001: Ziel, Umfang und Phasen

## Status

Accepted

## Kontext

Der SVWS-Server speichert die Daten jeder Schule in einem eigenen Schema der MariaDB. Für Sicherungen gibt es
bisher nur Kommandozeilenwerkzeuge (`mysqldump`, `mariabackup`, `curl` gegen die API) und den SQLite-Export im
AdminClient ([SVWS-Dokumentation, Datensicherung](../../../SVWS-Dokumentation/deployment/Datensicherung/index.md)).
Schul-IT und Dienstleister wünschen sich ein kleines Werkzeug mit Oberfläche, das nach dem Vorbild von
SVWS-Import und den übrigen SVWS-Tools ohne Skriptkenntnisse Sicherungen eines Schemas anlegt.

## Entscheidung

SVWS-Backup sichert und stellt **einzelne SVWS-Schemas** wieder her, in zwei Phasen:

1. **Phase 1 – MariaDB-Dump:** Anmeldung mit einem MariaDB-Benutzer, Auswahl eines Schemas, Erzeugen eines
   SQL-Dumps in eine Datei ([ADR 0003](0003-mariadb-dump-als-kindprozess.md)) **und Wiederherstellen**
   eines solchen Dumps ([ADR 0008](0008-restore.md)).
2. **Phase 2 – SQLite-Backup:** Anmeldung mit demselben MariaDB-Benutzer am SVWS-Server, Herunterladen des
   SQLite-Exports über die API des Servers ([ADR 0006](0006-sqlite-backup-ueber-svws-api.md)). Ein Restore
   des SQLite-Formats folgt dem Stand der Server-API ([ADR 0008](0008-restore.md)).

Nicht im Umfang (bewusst, bis es dafür einen eigenen ADR gibt):

* **Zeitplanung und Automatisierung.** Dafür bleiben `cron` und die Windows-Aufgabenplanung zuständig.
* **Sicherung der ganzen MariaDB-Instanz** (alle Schemas, Benutzer, Rechte) und physische Sicherung
  (`mariabackup`).
* **Rotation und automatisches Löschen alter Sicherungen** ([ADR 0005](0005-ablage-und-dateien.md)).

## Begründung

* Zwei Phasen halten Phase 1 klein: Der Dump braucht nur die Datenbank, kein SVWS-Server-Wissen.
* Beide Wege sichern dasselbe Schema, aber mit unterschiedlichem Zweck: Der SQL-Dump ist die vollständige,
  serverunabhängige Sicherung; das SQLite-Backup ist das vom SVWS-Server selbst unterstützte Format
  (Import über den AdminClient).
* Ein Backup ist erst durch einen Restore belegt. Weil ein Restore Echtdaten überschreiben kann, bekommt er
  eigene Schutzmaßnahmen ([ADR 0008](0008-restore.md)).

## Alternativen

* Beide Formate sofort umsetzen → größere erste Auslieferung, mehr ungeklärte Punkte (Server-URL, TLS)
* Nur die vorhandenen Skripte dokumentieren → löst das Problem für Anwender ohne Skripterfahrung nicht

## Konsequenzen

* Die Oberfläche muss in Phase 1 keine Server-URL kennen, in Phase 2 kommt sie hinzu.
* Die App setzt neben `mariadb-dump` auch den Client `mariadb` voraus.
* Restore braucht weitergehende Datenbankrechte als Backup ([ADR 0004](0004-anmeldung-und-zugangsdaten.md)).
