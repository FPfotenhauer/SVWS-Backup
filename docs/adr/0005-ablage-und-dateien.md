# ADR 0005: Ablage, Dateinamen und Prüfung der Sicherungsdateien

## Status

Accepted

## Kontext

Sicherungsdateien enthalten die kompletten Schuldaten (Schüler, Lehrkräfte, Noten, ggf. Fotos) und sind damit
hoch sensibel. Sie können mehrere hundert Megabyte groß werden. Ein halb geschriebener oder abgebrochener Dump
darf nicht wie eine gültige Sicherung aussehen.

## Entscheidung

* **Sicherungsordner:** ein Ordner für die gesamte App, gewählt in den Einstellungen über den Dateidialog des
  Betriebssystems und gemerkt ([ADR 0011](0011-einstellungen-und-sicherungsordner.md)). Dumps werden dort abgelegt,
  der Restore bietet die Dateien daraus an. Es gibt keinen Standardordner innerhalb des Programmverzeichnisses. Darin liegt je Schema ein Unterordner mit den
  Sicherungen und ihren Metadaten ([ADR 0012](0012-ablage-je-schema-und-metadaten.md)).
* **Dateiname:** `<schema>_<JJJJ-MM-TT>_<HHMMSS>.sql` bzw. `.sql.gz`
  (Phase 2: `<schema>_<JJJJ-MM-TT>_<HHMMSS>.sqlite`). Zeit in lokaler Zeit; Schemaname wird auf
  Buchstaben, Ziffern, `_`, `-` und `.` bereinigt. Eine vorhandene Datei wird **nie** überschrieben.
* **Atomares Schreiben:** Es wird nach `<name>.part` geschrieben und erst nach erfolgreicher Prüfung in den
  Endnamen umbenannt. Bei Abbruch oder Fehler wird die `.part`-Datei gelöscht.
* **Prüfung:**
  * SQL-Dump: Exitcode 0 und Schlusszeile `-- Dump completed` ([ADR 0003](0003-mariadb-dump-als-kindprozess.md)).
  * SQLite: Dateikopf `SQLite format 3\0` und HTTP-Status 200 mit vollständiger Länge ([ADR 0006](0006-sqlite-backup-ueber-svws-api.md)).
  * Nach dem Schreiben zeigt die App Größe und SHA-256-Prüfsumme der Datei an.
* **Kompression:** gzip für SQL-Dumps als Option, in der Oberfläche sichtbar; Standard: **an** (entschieden;
  Dumps sind textlastig und komprimieren gut). Der Restore liest `.sql` und `.sql.gz`.
* **Dateirechte:** unter Linux `0600`, unter Windows Standardrechte des Zielordners.
* **Keine Rotation:** Die App löscht nie Sicherungen. Aufbewahrung ist Sache des Betreibers.
* **Kein Upload:** Die App überträgt Sicherungen nirgendwohin. Ablage auf Netzlaufwerk oder externem Medium
  geschieht über den gewählten Zielordner.
* **Protokoll:** Je Vorgang wird eine Zeile (Zeit, Schema, Format, Datei, Größe, Ergebnis) in der Statuskarte der
  Oberfläche ([ADR 0010](0010-arbeitsbereich-auswahl-und-aktionen.md)) gehalten, ohne Zugangsdaten. Persistiert wird sie nicht.

## Begründung

* Atomares Schreiben und Prüfung verhindern das gefährlichste Szenario einer Sicherungssoftware: eine
  scheinbar gültige, tatsächlich unvollständige Datei.
* Nie zu überschreiben schützt die letzte gute Sicherung.
* Keine Rotation und kein Upload halten die App klein und ihre Wirkung vorhersehbar; Löschen ist ein Risiko.

## Alternativen

* Direkt in die Zieldatei schreiben → abgebrochene Dumps bleiben unbemerkt liegen
* Automatische Rotation (z. B. letzte 7 behalten) → versehentliches Löschen, bessere Wahl für `cron`
* Verschlüsselung der Datei in der App → sinnvoll, aber eigener ADR (Schlüsselverwaltung)

## Konsequenzen

* Betreiber müssen Zielordner und Zugriffsrechte selbst absichern; das Handbuch muss auf Datenschutz
  hinweisen (Sicherungen enthalten personenbezogene Daten).
* Ein Dump ohne `-- Dump completed` wird als fehlgeschlagen gemeldet, auch wenn der Exitcode 0 war.

## Offene Punkte

* Verschlüsselte Sicherungen (z. B. mit Kennwort oder GPG) als späterer ADR.
